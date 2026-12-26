import type { AddressInfo } from 'node:net'
import type { Page } from '@playwright/test'

import { expect, test as base } from '@playwright/test'
import { createReadStream, existsSync, mkdtempSync, rmSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, extname, join, relative, resolve } from 'node:path'
import { build } from 'vite-plus'
import { websitePrompts } from './website-prompts'

import { drawMontserrat } from './montserrat'
import { workerFakes } from './worker-fakes'

// A book's big button names the chapter its own reader address, `/read/<book>`, would open once the page has the rows and
// the count, and opens that address before; home's banner opens the address. The address names the chapter itself and
// takes that chapter's address in its place (src/router/read/book.tsx). Built and served as tests/read-page.spec.ts serves
// the reader, every request leaving this origin refused, the book Omniscient Reader (anilist:119257) with its chapter
// lists and pages on WEBTOON and Naver Webtoon as recorded (tests/fake-fetch.ts). AniList's tracker reads the viewer's
// list through anilist.co's page, answered here from the page's `specAniList` (tests/read-continue-sessions.ts), so a
// spec holds its answer and says the count; WEBTOON's lists are held while the page's `specWebtoonLists.held` is true,
// and the title numbers in its `none` list nothing (tests/read-continue-fetch.ts).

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
      plugins: [websitePrompts, {
        name: 'spec-fake-plugins',
        enforce: 'pre',
        resolveId: (source, importer) => {
          const path = importer && resolve(dirname(importer), source)
          if (source === '@fkn/lib' && importer === join(ROOT, 'src/router/read/publisher.tsx')) return join(ROOT, 'tests/read-continue-publisher.ts')
          return path === plugins ? join(ROOT, 'tests', 'fake-plugins.ts')
            : path === fetch ? join(ROOT, 'tests', 'read-continue-fetch.ts')
            // site-sessions.ts's frames alone: stub's page functions it loads read the real module's names
            : path === sessions && importer === join(ROOT, 'src', 'tracking', 'site-sessions.ts') ? join(ROOT, 'tests', 'read-continue-sessions.ts')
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
// English chapter 313, WEBTOON's newest in English, which Naver Webtoon's Korean 314 to 319 follow, and the first, the
// prologue; Spanish chapter 313
const EN_313 = 'webtoon:en.2154-315'
const EN_0 = 'webtoon:en.2154-1'
const ES_313 = 'webtoon:es.2208-315'
const PICTURES_IN: Record<string, number> = { [EN_313]: 146, [ES_313]: 147 }
// WEBTOON's German edition of the book
const GERMAN = '2582'
const CHAPTER_1 = `/read/${CHAINSAW_MAN}/jumpplus:ja.e10834108156650024834-10834108156650024834`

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

/** WEBTOON's lists held while `held`, those of the title numbers in `none` listing nothing, from the next load on. */
const webtoonLists = (page: Page, lists: { held?: boolean, none?: string[], holdNaver?: boolean }) =>
  page.addInitScript(lists => Object.assign(window, { specWebtoonLists: lists }), lists)
/** Lets WEBTOON's held lists answer. */
const releaseWebtoon = (page: Page) => page.evaluate(() => Object.assign((window as unknown as { specWebtoonLists: object }).specWebtoonLists, { held: false }))
/** Whether the page asked Naver Webtoon's list of the book. */
const naverAsked = (page: Page) => page.evaluate(() => ((window as unknown as { specRelayed?: string[] }).specRelayed ?? []).some(url => url.startsWith('https://comic.naver.com/api/article/list?')))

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

/**
 * From the next load on, `specMoves`: each path the page moved to after its load and when, `performance.now()`, a
 * history entry's state kept on the same path left out; `specPressed`, when the first press landed; and `specWaited`,
 * when a book's own reader address first drew its waiting box.
 */
const watchMoves = (page: Page) => page.addInitScript(() => {
  const spec = window as unknown as { specMoves: [string, number][], specPressed?: number, specWaited?: number }
  spec.specMoves = []
  let at = decodeURIComponent(location.pathname)
  navigation.addEventListener('currententrychange', () => {
    const path = decodeURIComponent(location.pathname)
    if (path !== at) spec.specMoves.push([at = path, performance.now()])
  })
  document.addEventListener('click', () => { spec.specPressed ??= performance.now() }, true)
  new MutationObserver(() => {
    if (spec.specWaited === undefined && /^\/read\/[^/]+$/.test(location.pathname) && document.querySelector('.waiting')) spec.specWaited = performance.now()
  }).observe(document, { subtree: true, childList: true })
})
/** What `watchMoves` saw, the moves since the press alone once there was one. */
const moves = (page: Page) => page.evaluate(() => {
  const spec = window as unknown as { specMoves: [string, number][], specPressed?: number, specWaited?: number }
  const pressed = spec.specPressed
  return { moves: spec.specMoves.filter(([, at]) => pressed === undefined || at >= pressed), pressed, waited: spec.specWaited }
})

// Mutations: wait for the chapters before pointing the button inside; leave it on the book's own address once it can name
// the chapter.
test('a book\'s big button opens its own reader address from its first draw, in this tab, and names the chapter once WEBTOON\'s rows and the count are in; the Japanese publisher opens inside Stub too', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await watchReadButton(page)
  await webtoonLists(page, { held: true })
  await page.goto(`${origin}/title/${BOOK}`)
  await expect(page.locator('[data-chapters] .chapter .label').first(), 'Naver Webtoon\'s chapters listed').toHaveText('Ch 319', { timeout: 30_000 })
  await expect(readButton(page)).toHaveText('Read', { timeout: 30_000 })
  await page.waitForTimeout(1_000)
  expect(await page.evaluate(() => (window as unknown as { readButtonSeen: string[] }).readButtonSeen), 'with WEBTOON\'s rows still to come').toEqual([BOOK_READER])
  await releaseWebtoon(page)
  await expect(readButton(page), 'its first chapter, in English').toHaveAttribute('href', `${BOOK_READER}/${EN_0}`, { timeout: 30_000 })
  expect(await page.evaluate(() => (window as unknown as { readButtonSeen: string[] }).readButtonSeen), 'from its first draw').toEqual([BOOK_READER, `${BOOK_READER}/${EN_0}`])
  await expect(readButton(page)).not.toHaveAttribute('target', /./)

  await browserLanguages(page, ['en-US', 'ja'])
  await page.goto(`${origin}/title/${CHAINSAW_MAN}`)
  await expect(readButton(page), 'the control: Shonen Jump+\'s first chapter').toHaveAttribute('href', CHAPTER_1, { timeout: 30_000 })
  await expect(readButton(page)).not.toHaveAttribute('target', '_blank')
  await readButton(page).click()
  await expect(page).toHaveURL(origin + CHAPTER_1)
  expect(page.context().pages()).toHaveLength(1)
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
      await watchMoves(page)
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
      const seen = await moves(page)
      expect(seen.moves.map(([path]) => path), 'through the book\'s own address').toEqual([BOOK_READER, `${BOOK_READER}/${EN_313}`])
      expect(seen.waited, 'its waiting box drawn').toBeDefined()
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

// Mutations: look for a kept place in the viewer's languages alone; point the button at the book's own address whatever
// it can name.
test('the button names the chapter the book\'s own address opens for the same count, places kept and languages, and a press lands there at once, with no waiting box', async ({ page }) => {
  test.setTimeout(150_000)
  await page.setViewportSize({ width: 1440, height: 900 })
  await aniList(page, { progress: 312 })
  await watchMoves(page)
  for (const [kept, chapter] of [[undefined, EN_313], [ES_313, ES_313]] as const) {
    const where = kept ? 'a place kept at 400 in Spanish 313, for a reader of English' : 'nothing kept'
    if (kept) await page.evaluate(chapter => localStorage.setItem('stub.reader.positions', JSON.stringify([[chapter, 400, 1000, Date.now()]])), kept)
    await page.goto(`${origin}/title/${BOOK}`)
    await expect(readButton(page), where).toHaveAttribute('href', `${BOOK_READER}/${chapter}`, { timeout: 30_000 })
    await readButton(page).click()
    await expect(page, where).toHaveURL(reader(chapter))
    const { moves: moved, pressed, waited } = await moves(page)
    expect(moved.map(([path]) => path), `${where}: straight to the chapter`).toEqual([`${BOOK_READER}/${chapter}`])
    expect(waited, `${where}: no waiting box of the book's own address`).toBeUndefined()
    const took = moved[0]![1] - pressed!
    console.log(`${where}: from the press to the chapter's address, ${Math.round(took)} ms`)
    expect(took, `${where}: within a second`).toBeLessThan(1_000)
    await expect(boxes(page)).toHaveCount(PICTURES_IN[chapter]!, { timeout: 30_000 })
    if (kept) await expect(place(page), `${where}: at its kept place`).toHaveText('40%')

    await page.goto(`${origin}${BOOK_READER}`)
    await expect(page, `${where}: the book's own address typed, the same chapter`).toHaveURL(reader(chapter), { timeout: 30_000 })
    await expect(boxes(page)).toHaveCount(PICTURES_IN[chapter]!, { timeout: 30_000 })
  }
})

/** From the book's own address drawing its waiting box to its replace by the chapter's, and from the page's load to it. */
const resolvedIn = async (page: Page, chapter: string) => {
  const { moves: moved, waited } = await moves(page)
  const [path, at] = moved.at(-1)!
  expect(path).toBe(`${BOOK_READER}/${chapter}`)
  return { drawn: Math.round(at - waited!), loaded: Math.round(at) }
}

// Mutations: wait for the rows to settle whatever they hold; leave the book's links out.
test('typed in the address bar, the book\'s own address opens the chapter after the count as soon as WEBTOON\'s rows and the count are in', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await aniList(page, { progress: 312 })
  await watchMoves(page)
  await page.goto(`${origin}${BOOK_READER}`)
  await expect(page).toHaveURL(reader(EN_313), { timeout: 30_000 })
  const took = await resolvedIn(page, EN_313)
  console.log(`typed: from the waiting box to the chapter's address, ${took.drawn} ms; from the load, ${took.loaded} ms`)
  expect(took.drawn, 'well before the deadline').toBeLessThan(2_000)
  await expect(boxes(page)).toHaveCount(146, { timeout: 30_000 })
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Ch 313')
})

const naverPending = (page: Page) => page.evaluate(() =>
  (window as unknown as { specWebtoonLists: { naverPending?: boolean } }).specWebtoonLists.naverPending)
const releaseNaver = (page: Page) => page.evaluate(() => {
  (window as unknown as { specWebtoonLists: { holdNaver: boolean } }).specWebtoonLists.holdNaver = false
})

// Mutation: open on the rows of some of the editions the book's links name.
test('the control: with WEBTOON\'s German edition listing nothing, the book\'s own address waits for the deadline while Naver is pending', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await aniList(page, { progress: 312 })
  await webtoonLists(page, { none: [GERMAN], holdNaver: true })
  await watchMoves(page)
  await page.goto(`${origin}${BOOK_READER}`)
  await expect.poll(() => naverPending(page), { timeout: 30_000 }).toBe(true)
  await expect(page.locator('.waiting')).toBeVisible()
  await expect(page).toHaveURL(reader(EN_313), { timeout: 30_000 })
  const took = await resolvedIn(page, EN_313)
  console.log(`German listing nothing: from the waiting box to the chapter's address, ${took.drawn} ms; from the load, ${took.loaded} ms`)
  expect(took.drawn, 'the deadline with no answer from Naver').toBeGreaterThan(4_000)
  await releaseNaver(page)
})

// Mutation: hand the button's rule the chapters as settled whatever their list says.
test('the control: with WEBTOON\'s German edition listing nothing, the book\'s button keeps its own reader address once English\'s rows and the count are in', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await aniList(page, { progress: 312 })
  await webtoonLists(page, { none: [GERMAN], holdNaver: true })
  await watchReadButton(page)
  await page.goto(`${origin}/title/${BOOK}`)
  await expect(page.locator('.actions .tracking-compact input[name="compact-progress"]'), 'the count').toHaveValue('312', { timeout: 30_000 })
  await expect(page.locator(`[data-chapters] .chapter a.open[href="${BOOK_READER}/${EN_313}"]`), 'English 313 listed').toHaveCount(1, { timeout: 30_000 })
  await expect.poll(() => naverPending(page), { timeout: 30_000 }).toBe(true)
  expect(await page.evaluate(() => (window as unknown as { readButtonSeen: string[] }).readButtonSeen), 'German missing and Naver pending').toEqual([BOOK_READER])
  await releaseNaver(page)
  await expect(readButton(page), 'every source has now answered').toHaveAttribute('href', `${BOOK_READER}/${EN_313}`, { timeout: 30_000 })
})

// Mutation: open on any row once the count is known.
test('a reader of English is never sent to Korean while WEBTOON\'s rows are still to come, Naver Webtoon\'s in', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await aniList(page, { progress: 312 })
  await webtoonLists(page, { held: true })
  await watchMoves(page)
  await page.goto(`${origin}${BOOK_READER}`)
  await expect.poll(() => naverAsked(page), { message: 'Naver Webtoon\'s list asked', timeout: 30_000 }).toBe(true)
  // under the deadline, past which the address opens with what it has
  await page.waitForTimeout(1_000)
  await expect(page, 'still waiting on WEBTOON').toHaveURL(`${origin}${BOOK_READER}`)
  await expect(page.locator('.waiting')).toBeVisible()
  await releaseWebtoon(page)
  await expect(page, 'English 313').toHaveURL(reader(EN_313), { timeout: 30_000 })
  expect((await moves(page)).moves.map(([path]) => path), 'no other address before it').toEqual([`${BOOK_READER}/${EN_313}`])
})

// Mutation: draw the waiting box whatever the details answer.
test('an address that names no book gets the page found nowhere, as the book\'s page does, where one naming a book no source lists gets the reader\'s line', async ({ page }) => {
  test.setTimeout(150_000)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto(`${origin}/read/not-a-book`)
  await expect(page.getByText('404 No page found')).toBeVisible({ timeout: 30_000 })
  await expect(page.locator('.waiting'), 'no waiting box').toHaveCount(0)
  await expect(page, 'where it was typed').toHaveURL(`${origin}/read/not-a-book`)
  await page.goto(`${origin}/read/ag:(anilist:999999999)`)
  await expect(page.locator('.line p'), 'the control').toHaveText('Could not load this chapter', { timeout: 60_000 })
  await expect(page.getByText('404 No page found')).toHaveCount(0)
})

test('a book no source names draws no link to it in the reading bar, while it resolves and once it failed, on its own address and on a chapter\'s, so no link there goes unnamed', async ({ page }) => {
  test.setTimeout(150_000)
  await page.setViewportSize({ width: 1440, height: 900 })
  const bar = page.locator('.bar.top')
  const unnamed = () => bar.getByRole('link').evaluateAll(links => links.filter(link => !(link.getAttribute('aria-label') ?? link.textContent ?? '').trim()).map(link => link.className))
  await page.goto(`${origin}/read/ag:(anilist:999999999)`)
  await expect(bar.getByRole('link', { name: 'stub', exact: true }), 'the bar drawn').toBeVisible({ timeout: 30_000 })
  expect(await unnamed(), 'while it resolves').toEqual([])
  await expect(page.locator('.line p')).toHaveText('Could not load this chapter', { timeout: 60_000 })
  expect(await unnamed(), 'once it failed').toEqual([])
  await page.goto(`${origin}/read/ag:(anilist:999999999)/${EN_313}`)
  await expect(page.locator('ol.strip > li'), 'the chapter read from its own address').toHaveCount(146, { timeout: 30_000 })
  await page.waitForTimeout(1_000)
  expect(await unnamed(), 'on a chapter\'s').toEqual([])
  await expect(bar.getByRole('link', { name: 'Settings' }), 'the control: the bar\'s other links').toBeVisible()
})

test('a preview opens the first MANGA Plus chapter in Stub and returns to the page left in it', async ({ page }) => {
  test.setTimeout(90_000)
  await page.addInitScript(() => localStorage.setItem('spec.publisher', 'on'))
  await page.goto(`${origin}/media/${CHAINSAW_MAN}`)
  const read = page.locator('.modal a.play.read')
  const frame = page.locator('iframe[title="MANGA Plus"]')
  await expect(read).toBeVisible({ timeout: 30_000 })
  await expect(frame).toHaveCount(0)
  await read.click()
  await expect(page).toHaveURL(/\/read\/.*105778/)
  await expect(frame).toHaveAttribute('data-viewer', 'https://mangaplus.shueisha.co.jp/viewer/1001', { timeout: 30_000 })
  await expect(frame).toHaveAttribute('data-position', '1')
  expect(await keptPlaces(page)).toEqual([])
  await frame.evaluate(el => el.setAttribute('data-moved', '9'))
  await expect.poll(() => keptPlaces(page)).toEqual([['mangaplus:100037-1001', 900, 0, expect.any(Number)]])
  await page.goBack()
  await expect(frame).toHaveCount(0)
  await expect(read).toHaveText('Continue')
  await read.click()
  await expect(frame).toHaveAttribute('data-position', '9', { timeout: 30_000 })
  // A late resize recreates the page containers, briefly showing an earlier page.
  await frame.evaluate(el => el.setAttribute('data-reset', '8'))
  await expect(frame).not.toHaveAttribute('data-reset')
  await expect(frame).toHaveAttribute('data-position', '9')
  expect(await keptPlaces(page)).toEqual([['mangaplus:100037-1001', 900, 0, expect.any(Number)]])
  // A deliberate move backwards must still win.
  await frame.evaluate(el => el.setAttribute('data-moved', '7'))
  await expect.poll(() => keptPlaces(page)).toEqual([['mangaplus:100037-1001', 700, 0, expect.any(Number)]])
  expect(page.context().pages()).toHaveLength(1)
})

test('MANGA Plus uses the listed chapter on the bottom bar, even where the publisher skips chapters', async ({ page }) => {
  test.setTimeout(90_000)
  await page.addInitScript(() => localStorage.setItem('spec.publisher', 'on'))
  await page.goto(`${origin}/read/${CHAINSAW_MAN}`)
  const viewer = page.locator('iframe[title="MANGA Plus"]')
  const chapter = (id: string) => `${origin}/read/${CHAINSAW_MAN}/mangaplus:100037-${id}`
  const bar = page.locator('.bar.bottom')
  await expect(viewer).toHaveAttribute('data-viewer', /\/viewer\/1001$/, { timeout: 30_000 })
  await expect(viewer.contentFrame().getByText('Leave')).toBeHidden()
  await expect(viewer.contentFrame().getByText('Privacy')).toBeVisible()
  await expect(bar.locator('.step.next')).toHaveAttribute('href', new URL(chapter('1002')).pathname)
  await bar.locator('.step.next').click()
  await expect(page).toHaveURL(chapter('1002'))
  await expect(viewer).toHaveAttribute('data-viewer', /\/viewer\/1002$/, { timeout: 20_000 })
  await expect(bar.locator('.step.next')).toHaveCount(0)
  await bar.getByRole('button', { name: 'Chapters' }).click()
  const panel = page.getByRole('dialog', { name: 'Chapters' })
  await expect(panel.locator('[aria-current="page"]')).toHaveAttribute('href', new URL(chapter('1002')).pathname)
  await panel.locator('a.open').first().click()
  await expect(page).toHaveURL(chapter('1051'))
  await expect(viewer).toHaveAttribute('data-viewer', /\/viewer\/1051$/, { timeout: 20_000 })
  await expect(bar.locator('.step')).toHaveCount(0)
  await page.goto(chapter('1003'))
  await expect(page.getByRole('alert')).toContainText('Could not load this chapter', { timeout: 30_000 })
  await expect(viewer).toHaveCount(0)
})

test('Jump+ keeps search above the page, chapter controls below and access prompts inside the publisher frame', async ({ page }) => {
  test.setTimeout(90_000)
  await page.addInitScript(() => localStorage.setItem('spec.publisher', 'on'))
  // the frame's end and the bottom bar's top as the window takes a width, in the first frame at it, before the reader's
  // scripts have answered the width
  await page.addInitScript(() => addEventListener('resize', () => {
    const frame = document.querySelector('iframe[title="Shonen Jump+"]')?.getBoundingClientRect()
    const bar = document.querySelector('.bar.bottom')?.getBoundingClientRect()
    Object.assign(window, { specResized: [innerWidth, frame?.bottom, bar?.top] })
  }))
  const resized = () => page.evaluate(() => (window as unknown as { specResized?: number[] }).specResized)
  const chapter = (id: string) => `${origin}/read/${CHAINSAW_MAN}/jumpplus:ja.e10834108156650024834-${id}`
  await page.goto(chapter('10834108156650024834'))
  const viewer = page.locator('iframe[title="Shonen Jump+"]')
  const inner = viewer.contentFrame()
  const bar = page.locator('.bar.bottom')
  await expect(viewer).toHaveAttribute('data-viewer', /\/episode\/10834108156650024834$/, { timeout: 30_000 })
  await expect(inner.getByText('Controls')).toBeHidden()
  await expect(inner.getByText('Search')).toBeHidden()
  await expect(inner.locator('canvas')).toBeVisible()
  await expect(inner.getByText('Turn page')).toBeVisible()
  await expect(inner.getByText('Unlock')).toBeVisible()
  await expect(inner.getByText('Sign in')).toBeVisible()
  await expect(page.locator('.bar.top').getByRole('textbox', { name: 'Search' })).toBeVisible()
  await expect(bar.locator('.step.next')).toHaveAttribute('href', new URL(chapter('10834108156650038712')).pathname)
  await bar.locator('.step.next').click()
  await expect(viewer).toHaveAttribute('data-viewer', /\/episode\/10834108156650038712$/, { timeout: 20_000 })
  await expect(page.locator('.bar.top .chapter')).toContainText('Ch 2')
  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: 780 })
    await expect(bar.getByRole('button', { name: 'Chapters' })).toBeVisible()
    const top = (await page.locator('.bar.top').boundingBox())!
    const content = (await viewer.boundingBox())!
    const bottom = (await bar.boundingBox())!
    expect(content.y).toBeGreaterThanOrEqual(top.y + top.height - 1)
    expect(content.y + content.height).toBeLessThanOrEqual(bottom.y + 1)
    expect(await bar.evaluate(el => el.scrollWidth - el.clientWidth)).toBe(0)
    // and so from the first frame at that width: the bar's own rules give it its height there
    await expect.poll(async () => (await resized())?.[0], 'the first frame at that width').toBe(width)
    const [, end, start] = (await resized())!
    expect(end, 'the frame ends above the bar in the first frame').toBeLessThanOrEqual(start! + 1)
    expect(start, 'the bar where it rests from the first frame').toBe(await bar.evaluate(el => el.getBoundingClientRect().top))
  }
  const show = bar.getByRole('button', { name: 'Chapters' })
  await show.click()
  const panel = page.getByRole('dialog', { name: 'Chapters' })
  await expect(panel).toHaveAttribute('aria-modal', 'true')
  await expect(panel.locator('.open[aria-current]')).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(show).toBeFocused()
  await bar.locator('.step.next').click()
  await expect(viewer).toHaveAttribute('data-viewer', /\/episode\/10834108156650038630$/, { timeout: 20_000 })
  // The fourth chapter is paid. Its publisher must retain all controls.
  await bar.locator('.step.next').click()
  await expect(viewer).toHaveAttribute('data-viewer', /\/episode\/10834108156724300654$/, { timeout: 20_000 })
  await expect(inner.getByText('Controls')).toBeVisible()
  await expect(inner.getByText('Unlock')).toBeVisible()
  await expect(bar.locator('.step.next')).toHaveCount(0)
  expect(await keptPlaces(page)).toEqual([])
})

test('MANGA Plus remembers a move made before the first page counter appears', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('spec.publisher', 'on')
    localStorage.setItem('spec.firstPage', '3')
  })
  await page.goto(`${origin}/read/${CHAINSAW_MAN}`)
  await expect(page.locator('iframe[title="MANGA Plus"]')).toHaveAttribute('data-position', '3', { timeout: 20_000 })
  await expect.poll(() => keptPlaces(page)).toEqual([['mangaplus:100037-1001', 300, 0, expect.any(Number)]])
})

test('MANGA Plus opens the chapter after the tracked count and never jumps across missing chapters', async ({ page }) => {
  test.setTimeout(90_000)
  await page.addInitScript(() => localStorage.setItem('spec.publisher', 'on'))
  await aniList(page, { progress: 1 })
  await page.goto(`${origin}/read/${CHAINSAW_MAN}`)
  await expect(page.locator('iframe[title="MANGA Plus"]')).toHaveAttribute('data-viewer', 'https://mangaplus.shueisha.co.jp/viewer/1002', { timeout: 30_000 })
  await aniList(page, { progress: 2 })
  await page.reload()
  await expect(page.locator('.line[role="alert"]')).toBeVisible({ timeout: 30_000 })
  await expect(page.locator('iframe[title="MANGA Plus"], a[target="_blank"][href*="shueisha"]')).toHaveCount(0)
  await expect(page).toHaveURL(`${origin}/read/${CHAINSAW_MAN}`)
})

// Mutation: let Retry draw the line again with nothing asked anew.
test('a book with no chapter on a platform stub\'s reader opens gets the reader\'s line, its Retry asking the chapters again', async ({ page }) => {
  test.setTimeout(150_000)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto(`${origin}/read/${CHAINSAW_MAN}`)
  const line = page.locator('.line')
  await expect(line.locator('p')).toHaveText('Could not load this chapter', { timeout: 60_000 })
  await expect(line.getByRole('link', { name: 'More details' })).toHaveAttribute('href', /^\/title\/.*105778/)
  await expect(line.locator('a[target="_blank"]')).toHaveCount(0)
  await expect(page).toHaveURL(`${origin}/read/${CHAINSAW_MAN}`)
  const asked = () => page.evaluate(() => ((window as unknown as { specRelayed?: string[] }).specRelayed ?? []).filter(url => url.startsWith('https://shonenjumpplus.com/api/')).length)
  const before = await asked()
  expect(before, 'the control: Shonen Jump+\'s chapters asked').toBeGreaterThan(0)
  await line.getByRole('button', { name: 'Retry' }).click()
  await expect.poll(asked, 'asked again').toBeGreaterThan(before)
  await expect(line.locator('p')).toHaveText('Could not load this chapter', { timeout: 60_000 })
})

for (const progress of [undefined, 312]) {
  test(`a working AniList connection keeps the book tracker widths with ${progress ? 'a Sync all action' : 'no pending sync'} and no empty line`, async ({ page }) => {
    test.setTimeout(90_000)
    await aniList(page, { held: true, progress })
    // The address already identifies a book. Its format, and so the word Chapters, arrive
    // with the details, sometimes before Playwright sees the first named tracker.
    await page.addInitScript(() => {
      const heights: number[] = []
      Object.assign(window, { bookRowHeights: heights })
      new MutationObserver(() => {
        const row = document.querySelector('.actions .tracking-compact')
        if (row && !row.querySelector('.sync-all')) heights.push(row.getBoundingClientRect().height)
      }).observe(document, { subtree: true, childList: true, attributes: true, characterData: true })
    })
    for (const [width, height] of [[360, 740], [390, 844], [769, 1024]] as const) {
      await page.setViewportSize({ width, height })
      await page.goto(`${origin}/title/ag:(anilist:119257,malmanga:132214)`)
      const row = page.locator('.actions .tracking-compact')
      const chip = row.locator('[data-chip="anilist"]')
      await expect(chip).toHaveClass(/loading/, { timeout: 30_000 })
      await expect.poll(() => aniListAsked(page), { timeout: 30_000 }).not.toHaveLength(0)
      const measure = () => row.evaluate(element => {
        const { height, top } = element.getBoundingClientRect()
        const last = Math.max(...[...element.querySelectorAll('.platforms > *, .row > .edit > *')].map(item => item.getBoundingClientRect().bottom))
        return { height, empty: top + height - last, widths: [...element.querySelectorAll('[data-chip]')].map(item => item.getBoundingClientRect().width) }
      })
      const loading = await measure()
      await page.evaluate(() => Object.assign((window as unknown as { specAniList: object }).specAniList, { held: false }))
      await expect(chip.getByRole('checkbox')).toBeVisible({ timeout: 30_000 })
      await expect(row.locator('[data-chip].loading')).toHaveCount(0)
      await expect(row.locator('.row > .edit .word')).toHaveText('Chapters')
      const ready = await measure()
      // A difference in progress adds a real action beside the chips. It may need another line.
      await expect(row.locator('.sync-all')).toHaveCount(progress ? 1 : 0)
      const heights = await page.evaluate(() => [...new Set((window as unknown as { bookRowHeights: number[] }).bookRowHeights)])
      expect(heights, `${width}: from the very first frame until a new action appears`).toEqual([loading.height])
      if (!progress) expect(ready.height, `${width}: the controls stay the same height`).toBe(loading.height)
      expect(ready.widths, `${width}: the connected control keeps its width`).toEqual(loading.widths)
      expect(ready.empty, `${width}: no empty line`).toBeLessThan(10)
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)
    }
  })
}

// A direct chapter URL can open before the edition list says which other copy holds the saved place.
test.describe('two English sources', () => {
  for (const moved of [false, true]) {
    test(`the second English address arrives after the strip, ${moved ? 'leaving a reader who scrolled alone' : 'resuming an untouched strip'}`, async ({ page }) => {
      await webtoonLists(page, { held: true })
      const address = 'https://www.webtoons.com/en/x/x/x/viewer?title_no=900161&episode_no=4'
      const pictures = Array.from({ length: 30 }, (_, index) =>
        `<img class="_images" data-url="https://webtoon-phinf.pstatic.net/spec/${index}.jpg" width="800" height="1280.0">`)
      const body = `<div id="_imageList">${pictures.join('')}</div><script>window.__viewerState__ = { viewerParam: { titleNo: 900161, episodeNo: 4, } }</script>`
      await page.addInitScript(({ address, body }) => {
        if (window !== window.top) return
        Object.assign(window, { specWebtoon: { [address]: { status: 200, body } } })
        localStorage.setItem('stub.reader.positions', JSON.stringify([
          ['tapas:en.solo_leveling_comic-2099907', 430, 1000, Date.now() - 1],
          ['webtoon:fr.900162-4', 770, 1000, Date.now()],
        ]))
      }, { address, body })
      await page.goto(`${origin}/read/ag:(anilist:900161)/webtoon:en.900161-4`)
      await expect(boxes(page)).toHaveCount(30, { timeout: 30_000 })
      await expect(place(page)).toHaveText('0%')
      if (moved) {
        await boxes(page).nth(6).evaluate((element) => scrollTo({ top: scrollY + element.getBoundingClientRect().top, behavior: 'instant' }))
        await expect(place(page)).toHaveText('20%')
      }
      await releaseWebtoon(page)
      await expect(page.locator('.step.next').first()).toHaveAttribute('href', /webtoon:en\.900161-5$/, { timeout: 30_000 })
      await expect(place(page)).toHaveText(moved ? '20%' : '43%')
    })
  }
})

test('Omoi opens an existing chapter link without any plugin and keeps the publisher sign-in and the Stub chapter bar', async ({ page }) => {
  test.setTimeout(60_000)
  await page.addInitScript(() => localStorage.setItem('spec.publisher', 'on'))
  const book = 'ag:(anilist:900181)'
  const first = '/read/' + book + '/omoi:ec628fdbbacda8068c4c9ef60d93a5a921664509c67b1a837b2d32ef1e3bfa08'
  const viewer = page.locator('iframe[title="Omoi"]')
  const requests = () => page.evaluate(() => ((window as unknown as { specRelayed?: string[] }).specRelayed ?? [])
    .filter(url => url.startsWith('https://www.omoi.com/')))
  await page.goto(origin + '/title/' + book)
  await expect(page.locator('[data-chapters] li.chapter')).toHaveCount(2, { timeout: 15_000 })
  await expect(page.locator('[data-chapters] a.platform').first()).toHaveAttribute('title', 'Read on Omoi, Premium')
  await expect(readButton(page)).toHaveAttribute('href', first)
  expect(await requests()).toEqual(['https://www.omoi.com/series/bird'])
  await expect(viewer).toHaveCount(0)
  await readButton(page).click()
  await expect(page).toHaveURL(origin + first)
  await expect(viewer.contentFrame().getByText('Chapter one')).toBeVisible()
  await page.locator('.bar.bottom .step.next').click()
  await expect(viewer.contentFrame().getByText('Sign in with Premium')).toBeVisible()
  await page.goto(origin + first)
  await expect(viewer.contentFrame().getByText('Chapter one')).toBeVisible()
  await page.evaluate(() => localStorage.setItem('stub.sources.disabled', JSON.stringify(['omoi'])))
  await page.reload()
  await expect(page.getByText('Could not load this chapter')).toBeVisible({ timeout: 15_000 })
  expect(await requests()).toEqual([])
  await expect(viewer).toHaveCount(0)
})
