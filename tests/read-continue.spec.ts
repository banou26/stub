import type { AddressInfo } from 'node:net'
import type { Page } from '@playwright/test'

import { expect, test as base } from '@playwright/test'
import { createReadStream, existsSync, mkdtempSync, rmSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, extname, join, relative, resolve } from 'node:path'
import { build } from 'vite-plus'

import { drawMontserrat } from './montserrat'
import { workerFakes } from './worker-fakes'

// A book's big button and home's banner open the book at its own reader address, `/read/<book>`, which names the chapter
// itself and takes that chapter's address in its place (src/router/read/book.tsx). Built and served as
// tests/read-page.spec.ts serves the reader, every request leaving this origin refused, the book Omniscient Reader
// (anilist:119257) with its chapter lists and pages on WEBTOON as recorded (tests/fake-fetch.ts). AniList's tracker reads
// the viewer's list through anilist.co's page, answered here from the page's `specAniList`
// (tests/read-continue-sessions.ts), so a spec holds its answer and says the count.

const ROOT = join(import.meta.dirname, '..')
const TYPES: Record<string, string> = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png',
  '.ico': 'image/x-icon', '.svg': 'image/svg+xml',
}
let origin: string

const test = base.extend<object, { app: void }>({
  // oxlint-disable-next-line no-empty-pattern -- Playwright refuses a fixture whose first parameter is not an object pattern
  app: [async ({}, use) => {
    const dir = mkdtempSync(join(tmpdir(), 'stub-read-continue-'))
    const plugins = join(ROOT, 'src', 'plugins')
    const fetch = join(ROOT, 'src', 'utils', 'fetch')
    const sessions = join(ROOT, 'src', 'tracking', 'session-frames')
    await build({
      configFile: join(ROOT, 'vite.config.ts'),
      root: ROOT,
      logLevel: 'error',
      worker: { plugins: workerFakes },
      build: { outDir: dir, emptyOutDir: true },
      plugins: [{
        name: 'spec-fake-plugins',
        enforce: 'pre',
        resolveId: (source, importer) => {
          const path = importer && resolve(dirname(importer), source)
          return path === plugins ? join(ROOT, 'tests', 'fake-plugins.ts')
            : path === fetch ? join(ROOT, 'tests', 'fake-fetch.ts')
            : path === sessions ? join(ROOT, 'tests', 'read-continue-sessions.ts')
            : source === '@fkn/lib/packages' && importer?.includes('/@banou/social/') ? join(ROOT, 'tests', 'fake-social.ts')
            : undefined
        },
      }],
    })
    const server = createServer((request, response) => {
      const path = decodeURIComponent(new URL(request.url ?? '/', 'http://app').pathname)
      const file = join(dir, path)
      const served = !relative(dir, file).startsWith('..') && existsSync(file) && statSync(file).isFile() ? file : join(dir, 'index.html')
      response.writeHead(200, { 'content-type': TYPES[extname(served)] ?? 'application/octet-stream' })
      createReadStream(served).pipe(response)
    })
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
    origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
    await use()
    await new Promise(resolve => server.close(resolve))
    rmSync(dir, { recursive: true, force: true })
  }, { scope: 'worker', auto: true, timeout: 300_000 }],
})

const BOOK = 'ag:(anilist:119257)'
const CHAINSAW_MAN = 'ag:(anilist:105778)'
const PICTURES = /^https:\/\/swebtoon-phinf\.pstatic\.net\//
const reader = (chapter: string) => `${origin}/read/${BOOK}/${chapter}`
const BOOK_READER = `/read/${BOOK}`
// English chapter 313, WEBTOON's newest in English, which Naver Webtoon's Korean 314 to 319 follow
const EN_313 = 'webtoon:en.2154-315'
const CHAPTER_1 = 'https://shonenjumpplus.com/episode/10834108156650024834'

test.beforeEach(async ({ page }) => {
  await page.route(url => !url.href.startsWith(origin), route => route.abort())
  await page.route(PICTURES, route => route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="200"><rect width="300" height="200" fill="#777"/></svg>' }))
  await page.context().route(/^https:\/\/(www\.webtoons\.com|shonenjumpplus\.com|comic\.naver\.com)\//, route => route.fulfill({ contentType: 'text/html', body: '<title>chapter</title>' }))
  await drawMontserrat(page)
})

const boxes = (page: Page) => page.locator('ol.strip > li')
const place = (page: Page) => page.locator('.bar.top .place, .side .place')
const readButton = (page: Page) => page.locator('.body > .actions a.play.read')
/** What this browser keeps of each chapter read, oldest first: its place in thousandths, or that it was finished. */
const keptPlaces = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('stub.reader.positions') ?? '[]') as unknown[])

/** AniList connected, its answers held while `held`, a viewer at `progress` chapters of every book or listing none. */
const aniList = (page: Page, answer: { held?: boolean, progress?: number }) => page.addInitScript(answer => {
  localStorage.setItem('stub.sessions', JSON.stringify(['anilist']))
  Object.assign(window, { specAniList: answer })
}, answer)
/** Every question the AniList tracker asked anilist.co's page since the page loaded. */
const aniListAsked = (page: Page) => page.evaluate(() => (window as unknown as { specAniListAsked?: string[] }).specAniListAsked ?? [])

/** The browser's languages, in order, from the next load on. */
const browserLanguages = (page: Page, languages: string[]) =>
  page.addInitScript(asked => Object.defineProperty(navigator, 'languages', { configurable: true, get: () => asked }), languages)

/** Every address the big button of a book's page had, from its first draw, in order. */
const watchReadButton = (page: Page) => page.addInitScript(() => {
  const seen: (string | null)[] = []
  Object.assign(window, { readButtonSeen: seen })
  new MutationObserver(() => {
    const href = document.querySelector('.body > .actions a.play.read')?.getAttribute('href')
    if (href !== undefined && seen.at(-1) !== href) seen.push(href)
  }).observe(document, { subtree: true, childList: true, attributes: true })
})

// Mutations: wait for the chapters before pointing the button inside; point it at a chapter.
test('a book\'s big button opens its own reader address from its first draw, in this tab; one whose chapters are on the shared Japanese viewer opens the chapter\'s page in a new tab', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await watchReadButton(page)
  await page.goto(`${origin}/title/${BOOK}`)
  await expect(page.locator('[data-chapters] .chapter .label').first(), 'its chapters listed').toHaveText('Ch 319', { timeout: 30_000 })
  expect(await page.evaluate(() => (window as unknown as { readButtonSeen: string[] }).readButtonSeen), 'before and after its chapters answered').toEqual([BOOK_READER])
  await expect(readButton(page)).not.toHaveAttribute('target', /./)

  await browserLanguages(page, ['en-US', 'ja'])
  await page.goto(`${origin}/title/${CHAINSAW_MAN}`)
  await expect(readButton(page), 'the control: Shonen Jump+\'s first chapter').toHaveAttribute('href', CHAPTER_1, { timeout: 30_000 })
  await expect(readButton(page)).toHaveAttribute('target', '_blank')
  const [tab] = await Promise.all([page.context().waitForEvent('page'), readButton(page).click()])
  await expect.poll(() => tab.url(), 'in a new tab').toBe(CHAPTER_1)
  expect(page.url()).toContain('/title/')
})

for (const [size, options] of [
  ['1440 px', { viewport: { width: 1440, height: 900 } }],
  ['390 px', { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }],
] as const) {
  test.describe(size, () => {
    test.use(options)

    // Mutations: resolve on the count the summary has; push the chapter's address; leave the header drawn.
    test('pressed while AniList has not answered, the button\'s address keeps the reader\'s waiting box, then takes the chapter after its count in its place, and Back returns to the book\'s page', async ({ page }) => {
      await aniList(page, { held: true, progress: 312 })
      await page.goto(`${origin}/title/${BOOK}`)
      await expect(readButton(page)).toHaveAttribute('href', BOOK_READER, { timeout: 30_000 })
      await readButton(page).click()
      await expect(page).toHaveURL(`${origin}${BOOK_READER}`)
      await expect(page.locator('.waiting'), 'the waiting box').toBeVisible()
      await expect(page.locator('header'), 'no header').toHaveCount(0)
      await expect(page.locator('footer'), 'no footer').toHaveCount(0)
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 'nothing scrolls sideways').toBe(0)
      await page.waitForTimeout(2_000)
      await expect(page, 'still waiting on AniList').toHaveURL(`${origin}${BOOK_READER}`)
      await page.evaluate(() => Object.assign((window as unknown as { specAniList: object }).specAniList, { held: false }))
      await expect(page, 'chapter 313, after the 312 AniList counts').toHaveURL(reader(EN_313), { timeout: 30_000 })
      await expect(boxes(page)).toHaveCount(146, { timeout: 30_000 })
      expect(page.context().pages(), 'no other tab').toHaveLength(1)
      await page.goBack()
      await expect(page, 'Back, past the book\'s own address').toHaveURL(new RegExp(`/title/ag:\\([^/]*anilist:119257`))
      await expect(readButton(page)).toBeVisible({ timeout: 30_000 })
    })
  })
}

// Mutation: open every chapter the address names at its end.
test('with a place kept at 400 in the chapter after the count, the strip opens there', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await aniList(page, { progress: 312 })
  await page.addInitScript(chapter => localStorage.setItem('stub.reader.positions', JSON.stringify([[chapter, 400, 1000, Date.now()]])), EN_313)
  await page.goto(`${origin}/title/${BOOK}`)
  await readButton(page).click({ timeout: 30_000 })
  await expect(page).toHaveURL(reader(EN_313), { timeout: 30_000 })
  await expect(boxes(page)).toHaveCount(146, { timeout: 30_000 })
  await expect(place(page), 'at its kept place').toHaveText('40%')
})

// Mutations: open the caught up chapter at its top; leave the window's reset a new address asks, which a strip whose
// pictures this tab holds is drawn before.
test('caught up in English with Korean ahead, it opens the last English chapter at its end, its pictures read or held already, and arriving there counts nothing and keeps nothing', async ({ page }) => {
  test.setTimeout(120_000)
  await page.setViewportSize({ width: 1440, height: 900 })
  await aniList(page, { progress: 313 })
  await page.goto(`${origin}/title/${BOOK}`)
  for (const pictures of ['read', 'held already']) {
    await expect(readButton(page), pictures).toHaveText('Continue', { timeout: 30_000 })
    await readButton(page).click()
    await expect(page, pictures).toHaveURL(reader(EN_313), { timeout: 30_000 })
    await expect(boxes(page)).toHaveCount(146, { timeout: 30_000 })
    await expect(place(page), `${pictures}: at its end`).toHaveText('100%')
    await expect(page.locator('.tracking input[name="compact-progress"]')).toHaveValue('313', { timeout: 30_000 })
    await page.waitForTimeout(1_500)
    await expect(place(page), `${pictures}: still at its end`).toHaveText('100%')
    expect(await keptPlaces(page), `${pictures}: nothing kept, finished or not`).toEqual([])
    expect((await aniListAsked(page)).filter(query => query.trimStart().startsWith('mutation')), `${pictures}: nothing written to AniList`).toEqual([])
    await expect(page.locator('.tracking input[name="compact-progress"]'), `${pictures}: nor counted`).toHaveValue('313')
    // the top bar went with the strip's end
    await page.locator('.bar.top a.book').evaluate(link => (link as HTMLElement).click())
    await expect(page).toHaveURL(new RegExp(`/title/ag:\\([^/]*anilist:119257`))
  }
})

// Mutation: leave the book out of the banner's Read.
test('home\'s banner on a book stub\'s reader shows reads Read and opens the book there, in this tab', async ({ page }) => {
  test.setTimeout(120_000)
  await page.setViewportSize({ width: 1440, height: 900 })
  // the Reads tab's last book, the webtoon (tests/sites.spec.ts)
  await page.addInitScript(() => { Math.random = () => 0.99 })
  await page.goto(`${origin}/`)
  await expect(page.locator('.theater .information > .title'), 'the control, a title under All').not.toBeEmpty({ timeout: 60_000 })
  await page.getByRole('button', { name: 'Reads', exact: true }).click()
  await expect(page.locator('.theater .information > .title')).toHaveText('Omniscient Reader', { timeout: 60_000 })
  const read = page.locator('.theater .actions > a.play.read')
  await expect(read).toHaveText('Read', { timeout: 60_000 })
  await expect(read).toHaveAttribute('href', /^\/read\/ag:\([^/]*anilist:119257[^/]*\)$/)
  await expect(read).not.toHaveAttribute('target', /./)
  await read.click()
  await expect.poll(() => decodeURIComponent(new URL(page.url()).pathname), { message: 'its first chapter, in English', timeout: 30_000 }).toMatch(/^\/read\/ag:\([^/]*anilist:119257[^/]*\)\/webtoon:en\.2154-1$/)
  expect(page.context().pages(), 'no other tab').toHaveLength(1)
})

test('a book\'s own reader address typed in the address bar opens the chapter after the count', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await aniList(page, { progress: 312 })
  await page.goto(`${origin}${BOOK_READER}`)
  await expect(page).toHaveURL(reader(EN_313), { timeout: 30_000 })
  await expect(boxes(page)).toHaveCount(146, { timeout: 30_000 })
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Ch 313')
})

// Mutation: let Retry draw the line again with nothing asked anew.
test('a book with no chapter on a platform stub\'s reader opens gets the reader\'s line, its Retry asking the chapters again', async ({ page }) => {
  test.setTimeout(150_000)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto(`${origin}/read/${CHAINSAW_MAN}`)
  const line = page.locator('.line')
  await expect(line.locator('p')).toHaveText('Could not load this chapter', { timeout: 60_000 })
  await expect(line.getByRole('link', { name: 'Read on MANGA Plus' })).toHaveAttribute('href', 'https://mangaplus.shueisha.co.jp/titles/100037')
  await expect(page).toHaveURL(`${origin}/read/${CHAINSAW_MAN}`)
  const asked = () => page.evaluate(() => ((window as unknown as { specRelayed?: string[] }).specRelayed ?? []).filter(url => url.startsWith('https://shonenjumpplus.com/api/')).length)
  const before = await asked()
  expect(before, 'the control: Shonen Jump+\'s chapters asked').toBeGreaterThan(0)
  await line.getByRole('button', { name: 'Retry' }).click()
  await expect.poll(asked, 'asked again').toBeGreaterThan(before)
  await expect(line.locator('p')).toHaveText('Could not load this chapter', { timeout: 60_000 })
})
