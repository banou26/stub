import { expect, test } from '@playwright/test'
import preact from '@preact/preset-vite'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { build } from 'vite-plus'

// Whether the host's menu fits its followers needs layout, which linkedom has none of. So this builds
// tests/party-grid.tsx with the app's JSX setup and tests/party-grid-party.ts in place of the party
// module, on a page that carries the app's global box model and type scale (src/index.tsx).

const ROOT = join(import.meta.dirname, '..')
const ORIGIN = 'http://party.test'
const WATCH = '/watch/a/b'
const PAGE = '<!doctype html><html style="font-size: 62.5%"><style>*, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }</style><body style="background: #0f0f0f; color: #fff; font-size: 1.6rem; font-family: sans-serif"><div id="root"></div><script type="module" src="/page.js"></script>'

let dir: string

test.beforeAll(async () => {
  test.setTimeout(120_000)
  dir = mkdtempSync(join(tmpdir(), 'stub-party-grid-'))
  const party = join(ROOT, 'src/party/index.ts')
  await build({
    configFile: false,
    root: ROOT,
    publicDir: false,
    logLevel: 'error',
    plugins: [
      preact({ jsxImportSource: '@emotion/react' }),
      { name: 'party-on-the-page', load: id => id === party ? `export * from ${JSON.stringify(join(ROOT, 'tests/party-grid-party.ts'))}` : undefined },
    ],
    build: { outDir: dir, rollupOptions: { input: join(ROOT, 'tests/party-grid.tsx'), output: { entryFileNames: 'page.js' } } },
  })
})

test.afterAll(() => {
  if (dir) rmSync(dir, { recursive: true, force: true })
})

test.beforeEach(async ({ page }) => {
  await page.route('**/*', route => route.abort())
  await page.route(`${ORIGIN}/**`, route => {
    const { pathname } = new URL(route.request().url())
    return pathname === WATCH
      ? route.fulfill({ contentType: 'text/html', body: PAGE })
      : route.fulfill({ path: join(dir, pathname) })
  })
})

for (const mode of ['embed', 'plugin']) {
  test(`party positions stay above the ${mode} seek target and toggle independently`, async ({ page }) => {
    await page.setViewportSize({ width: 780, height: 520 })
    await page.goto(`${ORIGIN}${WATCH}#${mode}`)
    const marks = page.locator('[data-party-positions]')
    const group = marks.getByRole('button', { name: /Alexandra 1:02:05/ })
    const player = page.getByTitle('Party player', { exact: true }).contentFrame()
    const seek = player.getByRole('button', { name: 'Seek' })
    await expect(group).toHaveText('W+1')
    await expect(marks.locator('button')).toHaveCount(1)
    await group.hover()
    await expect(marks.locator('.positions-tip')).toContainText('Alexandra')
    await expect(marks.locator('.positions-tip')).toBeVisible()
    expect(await marks.locator('.positions-tip bdi').first().evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
    const target = (await seek.boundingBox())!
    const marker = (await group.boundingBox())!
    expect(marker.y + marker.height).toBeLessThan(target.y)
    await seek.click()
    await expect(player.getByRole('button', { name: 'Scrubbed' })).toBeVisible()
    await group.click()
    await page.mouse.move(1, 1)
    await expect(marks.locator('.positions-tip')).toBeVisible()
    await group.press('Escape')
    await expect(marks.locator('.positions-tip')).toBeHidden()
    if (mode === 'embed') {
      await player.locator('.control-bar').evaluate(el => { (el as HTMLElement).style.opacity = '0' })
      await expect(group).toBeHidden()
      await player.locator('.control-bar').evaluate(el => { (el as HTMLElement).style.opacity = '1' })
      await expect(group).toBeVisible()
    }
    await page.getByRole('button', { name: /Hosting/ }).click()
    const toggle = page.getByRole('switch', { name: 'Show party positions' })
    await toggle.click()
    await expect(marks).toHaveCount(0)
    await toggle.click()
    await expect(group).toBeVisible()
  })

  // The FKN extension's permission sheet in the player's frame keeps Allow not ready while any box of this page lies
  // over that frame, an empty one too (measured 2026-12-19), and a player has no duration as it mounts
  test(`in a party of two, no box of the positions lies over the ${mode} player before it has a duration`, async ({ page }) => {
    await page.setViewportSize({ width: 780, height: 520 })
    await page.goto(`${ORIGIN}${WATCH}#${mode}-late`)
    const marks = page.locator('[data-party-positions]')
    const group = marks.getByRole('button', { name: /Alexandra 1:02:05/ })
    const frames = () => page.evaluate(() => (window as unknown as { specFrames: (number | null)[] }).specFrames)
    // a second and a half of frames with the positions in the page, so their own ticks have run
    await expect.poll(async () => (await frames()).filter(area => area !== null).length, { timeout: 10_000 }).toBeGreaterThan(90)
    const drawn = (await frames()).filter(Boolean)
    expect([drawn.length, [...new Set(drawn)]], 'the frames that drew a box of the positions, and its areas in px²').toEqual([0, []])
    await page.evaluate(() => (window as unknown as { specDuration: (seconds: number) => void }).specDuration(7200))
    await expect(group).toBeVisible()
    await expect(group).toHaveText('A')
    const target = (await page.getByTitle('Party player', { exact: true }).contentFrame().getByRole('button', { name: 'Seek' }).boundingBox())!
    const marker = (await group.boundingBox())!
    expect(marker.y + marker.height, 'above the seek target').toBeLessThan(target.y)
    expect(marker.x + marker.width / 2, 'at the peer\'s time on the seek bar').toBeCloseTo(target.x + 3725 / 7200 * target.width, 0)
  })
}

test('the host\'s grid keeps every control in view beside a follower\'s name and time', async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 })
  await page.goto(`${ORIGIN}${WATCH}`)
  await page.getByRole('button', { name: /Hosting/ }).click()
  const grid = page.locator('table').locator('..')
  await expect(grid.getByRole('img', { name: 'Ready' }), 'the control: the followers\' rows are drawn').toBeVisible()
  await expect(grid.getByText('1:02:05')).toHaveCount(2)
  const { inside, gaps } = await grid.evaluate(box => {
    const edge = box.getBoundingClientRect().right
    const rows = [...box.querySelectorAll('tbody tr')]
    return {
      inside: box.scrollWidth <= box.clientWidth && rows.every(row => row.lastElementChild!.getBoundingClientRect().right <= edge),
      gaps: rows.flatMap(row => {
        const time = row.querySelector('.time')
        return time ? [row.querySelector('td')!.getBoundingClientRect().left - time.getBoundingClientRect().right] : []
      }),
    }
  })
  expect(inside, 'no sideways scroll, and the last control ends inside the menu').toBe(true)
  expect(gaps).toHaveLength(2)
  for (const gap of gaps) expect(gap, 'a time stands clear of the first control').toBeGreaterThanOrEqual(4)
})
