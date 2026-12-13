import type { Page } from '@playwright/test'

import { expect, test } from '@playwright/test'
import preact from '@preact/preset-vite'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { build } from 'vite-plus'

// APP-1444 (a release calendar page): its view lays itself out by its own box, not by the window, so a frame of another
// page can hold it. Built from tests/calendar-view.tsx with the app's JSX setup and measured in a 1920 px window.

const ROOT = join(import.meta.dirname, '..')
const ORIGIN = 'http://calendar.test'
// the app's own root font size and reset (src/index.tsx)
const PAGE = `<!doctype html>
<style>
  html { font-size: 62.5%; }
  *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
  body { background: #0f0f0f; color: #fff; font-size: 1.6rem; font-family: sans-serif; }
</style>
<body><div id="app"></div><script type="module" src="/page.js"></script></body>`

let dir: string

test.use({ timezoneId: 'Europe/Paris' })

test.beforeAll(async () => {
  test.setTimeout(120_000)
  dir = mkdtempSync(join(tmpdir(), 'stub-calendar-view-'))
  await build({
    configFile: false,
    root: ROOT,
    publicDir: false,
    logLevel: 'error',
    plugins: [preact({ jsxImportSource: '@emotion/react' })],
    build: { outDir: dir, target: 'esnext', rollupOptions: { input: join(ROOT, 'tests/calendar-view.tsx'), output: { entryFileNames: 'page.js' } } },
  })
})

test.afterAll(() => {
  if (dir) rmSync(dir, { recursive: true, force: true })
})

test.beforeEach(async ({ page }) => {
  await page.route('**/*', route => route.abort())
  await page.route(`${ORIGIN}/**`, route => {
    const { pathname } = new URL(route.request().url())
    return pathname === '/' ? route.fulfill({ contentType: 'text/html', body: PAGE }) : route.fulfill({ path: join(dir, pathname) })
  })
  await page.setViewportSize({ width: 1920, height: 1080 })
  await page.goto(`${ORIGIN}/`)
  await page.waitForFunction(() => 'draw' in window)
})

const draw = async (page: Page, width: number) => {
  await page.evaluate(width => (window as unknown as { draw: (width: number) => void }).draw(width), width)
  await expect(page.locator('section.day')).toHaveCount(7)
}
const placed = (page: Page) => page.locator('section.day').evaluateAll(sections => sections.map(section => {
  const { x, y, width } = section.getBoundingClientRect()
  return { x: Math.round(x), y: Math.round(y), width: Math.round(width) }
}))
// whatever runs past the box: a scroll inside it, or a box of a card's past its edge
const pastBox = (page: Page) => page.locator('#box').evaluate(box => {
  const edge = box.getBoundingClientRect()
  return [...box.querySelectorAll('section, a.card, h2, .title, .episode')].filter(element => {
    const { left, right } = element.getBoundingClientRect()
    return left < edge.left - 0.5 || right > edge.right + 0.5 || element.scrollWidth > element.clientWidth + 1
  }).map(element => element.className || element.tagName)
})

test('in a 360 px box of a 1920 px window the view is one list, and in a 1300 px box seven columns', async ({ page }) => {
  await draw(page, 360)
  const list = await placed(page)
  expect(new Set(list.map(({ x }) => x)).size, 'one under another').toBe(1)
  expect(list.map(({ y }) => y)).toEqual(list.map(({ y }) => y).sort((a, b) => a - b))
  await expect(page.locator('section.day h2').first()).toHaveText('Wednesday, December 16', { useInnerText: true })
  expect(await pastBox(page), 'inside its box').toEqual([])
  expect(await page.locator('a.card').first().evaluate(card => getComputedStyle(card).textDecorationLine), 'a release is no underlined link, with no sheet of the app to say so').toBe('none')

  await draw(page, 1300)
  const columns = await placed(page)
  expect(new Set(columns.map(({ y }) => y)).size, 'side by side').toBe(1)
  expect(columns.map(({ x }) => x)).toEqual(columns.map(({ x }) => x).sort((a, b) => a - b))
  await expect(page.locator('section.day h2').first()).toHaveText('16 Wed', { useInnerText: true })
  expect(await pastBox(page)).toEqual([])
})

test('the list holds in a 280 px box, and the columns start at 1140 px of the box, whatever the window', async ({ page }) => {
  await draw(page, 280)
  expect(await pastBox(page), '280 px: inside its box').toEqual([])
  const title = page.locator('a.card .title').nth(3)
  expect((await title.boundingBox())!.width, 'a title keeps room to be read').toBeGreaterThanOrEqual(150)
  await draw(page, 1139)
  expect(new Set((await placed(page)).map(({ x }) => x)).size, '1139 px: a list').toBe(1)
  await draw(page, 1140)
  expect(new Set((await placed(page)).map(({ y }) => y)).size, '1140 px: columns').toBe(1)
})

test('a day\'s heading holds at the top of the window by default, and where --calendar-sticky-top says', async ({ page }) => {
  await draw(page, 360)
  const saturday = page.locator('section.day').nth(3)
  await saturday.locator('a.card').nth(10).scrollIntoViewIfNeeded()
  await page.evaluate(() => scrollBy(0, 100))
  expect(Math.round((await saturday.locator('h2').boundingBox())!.y), 'at 0 with no page around it').toBe(0)
  await page.locator('#box').evaluate(box => box.style.setProperty('--calendar-sticky-top', '70px'))
  await expect.poll(async () => Math.round((await saturday.locator('h2').boundingBox())!.y)).toBe(70)
})
