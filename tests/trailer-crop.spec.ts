import { expect, test } from '@playwright/test'
import preact from '@preact/preset-vite'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { build } from 'vite-plus'

// How the trailer sits in its box needs layout, which linkedom does not have. So this builds
// tests/trailer-crop.tsx with the app's JSX setup and measures the real player in boxes of several
// shapes, sized here rather than read off the surfaces. Nothing leaves the browser: FTube's embed is
// a stub that answers the handshake, which is what shows the frame.

const ROOT = join(import.meta.dirname, '..')
const ORIGIN = 'http://trailer.test'
// the margin keeps the box apart from the viewport
const MARGIN = 100
const PAGE = `<!doctype html><body style="margin: ${MARGIN}px"><script type="module" src="/page.js"></script>`
const EMBED = `<!doctype html><script>addEventListener('message', event => {
  if (JSON.parse(event.data).event === 'listening') parent.postMessage(JSON.stringify({ event: 'onReady' }), '*')
})</script>`

const BOXES = [
  { name: 'a 16:9 box', width: 1000, height: 562.5 },
  { name: 'a box wider than 16:9', width: 1920, height: 1030 },
  { name: 'a box far wider than 16:9', width: 3440, height: 1390 },
  { name: 'a box narrower than 16:9', width: 1400, height: 850 },
  { name: 'a box taller than wide', width: 390, height: 794 },
  { name: 'a box inside a link', width: 700, height: 392.5, link: true },
]

let dir: string

test.beforeAll(async () => {
  test.setTimeout(120_000)
  dir = mkdtempSync(join(tmpdir(), 'stub-trailer-crop-'))
  await build({
    configFile: false,
    root: ROOT,
    publicDir: false,
    logLevel: 'error',
    plugins: [preact({ jsxImportSource: '@emotion/react' })],
    build: { outDir: dir, rollupOptions: { input: join(ROOT, 'tests/trailer-crop.tsx'), output: { entryFileNames: 'page.js' } } },
  })
})

test.afterAll(() => {
  if (dir) rmSync(dir, { recursive: true, force: true })
})

test.beforeEach(async ({ page }) => {
  // the last route registered is asked first
  await page.route('**/*', route => route.abort())
  await page.route('https://ftube.fkn.app/embed/**', route => route.fulfill({ contentType: 'text/html', body: EMBED }))
  await page.route(`${ORIGIN}/**`, route => {
    const { pathname } = new URL(route.request().url())
    return pathname === '/'
      ? route.fulfill({ contentType: 'text/html', body: PAGE })
      : route.fulfill({ path: join(dir, pathname) })
  })
})

test('FTube can size the opening stream while the trailer is still hidden', async ({ page }) => {
  await page.route('https://ftube.fkn.app/embed/**', route => route.fulfill({
    contentType: 'text/html',
    body: '<!doctype html><video muted style="position:fixed;inset:0;width:100%;height:100%"></video>',
  }))
  await page.goto(`${ORIGIN}/?width=1280&height=720`)
  const iframe = page.locator('iframe[title="Trailer"]')
  const video = iframe.contentFrame().locator('video')
  await video.waitFor({ state: 'attached' })
  await expect(iframe).toBeHidden()
  expect(await video.evaluate(el => [el.clientWidth, el.clientHeight])).toEqual([1280, 720])
  await video.evaluate(() => {
    addEventListener('message', event => {
      if (JSON.parse(event.data).event === 'listening') parent.postMessage({ event: 'onReady' }, event.origin)
    })
  })
  await expect(iframe).toBeVisible()
})

for (const { name, width, height, link } of BOXES) {
  test(`the trailer fills ${name} directly`, async ({ page }) => {
    await page.setViewportSize({ width: Math.ceil(width) + 2 * MARGIN, height: Math.ceil(height) + 2 * MARGIN })
    await page.goto(`${ORIGIN}/?width=${width}&height=${height}${link ? '&link' : ''}`)
    // the page holds FKN's own frame too, which its library starts as it loads
    const iframe = page.locator('iframe[title="Trailer"]')
    await expect(iframe).toBeVisible()
    const src = new URL((await iframe.getAttribute('src'))!)
    expect(src.origin).toBe('https://ftube.fkn.app')
    expect(src.pathname).toBe('/embed/trailer0000')
    expect(Object.fromEntries(src.searchParams)).toEqual({
      enablejsapi: '1',
      ui: '0',
      fit: 'cover',
      preferHighQuality: '1',
      autoplay: '1',
      mute: '1',
      loop: '1',
      playlist: 'trailer0000',
      controls: '0',
      disablekb: '1',
      iv_load_policy: '3',
      rel: '0',
      playsinline: '1',
      origin: ORIGIN,
    })

    const box = (await page.locator('#box').boundingBox())!
    const frame = (await iframe.boundingBox())!
    expect(frame).toEqual({
      x: expect.closeTo(box.x, 0),
      y: expect.closeTo(box.y, 0),
      width: expect.closeTo(box.width, 0),
      height: expect.closeTo(box.height, 0),
    })

    // what shows of the frame is the box alone: an IntersectionObserver's rect is clipped by every
    // ancestor, and the player's own wrapper is the only clip the hero has
    const shown = await iframe.evaluate(element => new Promise<DOMRectInit>(resolve => {
      const observer = new IntersectionObserver(([entry]) => {
        observer.disconnect()
        const { x, y, width, height } = entry!.intersectionRect
        resolve({ x, y, width, height })
      })
      observer.observe(element)
    }))
    expect(shown).toEqual({
      x: expect.closeTo(box.x, 0),
      y: expect.closeTo(box.y, 0),
      width: expect.closeTo(box.width, 0),
      height: expect.closeTo(box.height, 0),
    })

    if (link) {
      // the frame takes no pointer events, so a click on the trailer lands on the link itself
      const href = await page.evaluate(() => document.elementFromPoint(innerWidth / 2, innerHeight / 2)?.getAttribute('href'))
      expect(href).toBe('/media')
    }
  })
}
