import { expect, test } from '@playwright/test'
import preact from '@preact/preset-vite'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { build } from 'vite-plus'

import { widgetCatalogues } from '../scripts/widget-catalogues'

const ORIGIN = 'https://widget.test'
const root = join(import.meta.dirname, '..')
let dir: string

test.beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'stub-recent-'))
  await build({
    root, configFile: false, publicDir: false, logLevel: 'error',
    define: { 'process.env.NODE_ENV': JSON.stringify('production') },
    resolve: { alias: { react: 'preact/compat', 'react-dom': 'preact/compat', 'react/jsx-runtime': 'preact/jsx-runtime' } },
    plugins: [widgetCatalogues, preact({ jsxImportSource: '@emotion/react' })],
    build: { outDir: dir, lib: { entry: join(root, 'src/widget-recent/start.tsx'), formats: ['es'], fileName: () => 'recent.js' } },
  })
})
test.afterAll(() => { if (dir) rmSync(dir, { force: true, recursive: true }) })

const sample = `<!doctype html><meta charset="utf-8"><body><script type="module">
  import { start } from '/recent.js'
  const posts = Array.from({ length: 4 }, (_, i) => ({
    kind: i % 2 ? 'read' : 'watched',
    title: i === 0 ? 'A very long title with several words to test the wrapping on a narrow phone' : 'Fixture ' + i,
    link: 'https://stub.fkn.app/title/ag:(anilist:' + (i + 1) + ')/fixture',
    at: Date.UTC(2026, 11, 20 - i), detail: i % 2 ? 'Chapter 7' : 'Episode 8',
    image: 'https://s4.anilist.co/' + i + '.jpg'
  }))
  window.stopWidget = start({
    watch: async tell => {
      window.show = n => tell({ name: 'person', posts: posts.slice(0, n), theme: {}, editing: false })
      window.show(2)
    },
    resize: async height => document.body.dataset.height = Math.min(640, Math.max(120, height)),
    open: async url => { document.body.dataset.opened = url; return true },
  })
</script>`

for (const locale of ['en-US', 'ar']) {
  test.describe(locale, () => {
    test.use({ locale })
    test('only the current visitor’s covers load and all four titles fit on a phone and desktop', async ({ page }) => {
      const artwork: string[] = []
      const other: string[] = []
      await page.route('**/*', route => {
        const { origin, pathname } = new URL(route.request().url())
        if (origin === ORIGIN) return pathname === '/'
          ? route.fulfill({ contentType: 'text/html', body: sample })
          : route.fulfill({ path: join(dir, pathname) })
        if (origin === 'https://s4.anilist.co') {
          artwork.push(pathname)
          return route.fulfill({ contentType: 'image/svg+xml', headers: { 'Access-Control-Allow-Origin': '*' },
            body: '<svg xmlns="http://www.w3.org/2000/svg" width="150" height="230"><rect width="150" height="230" fill="#415267"/></svg>' })
        }
        other.push(origin)
        return route.abort()
      })
      await page.goto(ORIGIN)
      expect((await page.pageErrors()).map(error => error.message)).toEqual([])
      const cards = page.locator('[data-recent] a')
      const show = (n: number) => page.evaluate(n => (window as unknown as { show: (n: number) => void }).show(n), n)
      await expect(cards).toHaveCount(2)
      await expect.poll(() => artwork.slice().sort()).toEqual(['/0.jpg', '/1.jpg'])
      await expect(page.locator('html')).toHaveAttribute('dir', locale === 'ar' ? 'rtl' : 'ltr')
      await show(4)
      await expect(cards).toHaveCount(4)
      await expect.poll(() => artwork.slice().sort()).toEqual(['/0.jpg', '/1.jpg', '/2.jpg', '/3.jpg'])
      for (const width of [320, 390, 710, 970]) {
        await page.setViewportSize({ width, height: 640 })
        await expect.poll(() => page.locator('[data-recent]').evaluate(el => ({
          width: el.scrollWidth <= el.clientWidth + 1, height: el.getBoundingClientRect().height <= 640,
          reachable: el.scrollHeight <= el.clientHeight + 1 || getComputedStyle(el).overflowY === 'auto',
        }))).toEqual({ width: true, height: true, reachable: true })
      }
      await page.locator('[data-filter="read"]').click()
      await expect(cards).toHaveCount(2)
      await cards.first().focus()
      await page.keyboard.press('Enter')
      await expect(page.locator('body')).toHaveAttribute('data-opened', 'https://stub.fkn.app/title/ag:(anilist:2)')
      await show(1)
      await expect(cards).toHaveCount(1)
      await expect(page.locator('[data-filter="all"]')).toHaveAttribute('aria-pressed', 'true')
      await show(0)
      await expect(page.locator('[data-recent]')).toHaveCount(0)
      expect(await page.locator('body').innerText()).toBe('')
      expect(other).toEqual([])
      expect(await page.pageErrors()).toEqual([])
    })
  })
}
