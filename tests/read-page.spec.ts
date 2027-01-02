import type { AddressInfo } from 'node:net'
import type { Locator, Page } from '@playwright/test'

import { expect, test as base } from '@playwright/test'
import { createReadStream, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, extname, join, relative, resolve } from 'node:path'
import { crc32, deflateSync } from 'node:zlib'
import { build } from 'vite-plus'

import { drawMontserrat } from './montserrat'
import { expectNoSocialErrors } from './social-errors'
import { EMAIL, loggedIn, NAME, USER_ID } from './unit/sources/tapas/made-pages'
import { websitePrompts } from './website-prompts'
import { workerFakes } from './worker-fakes'

// Stub's reader, built and served as tests/title-page.spec.ts serves the title page, every request leaving this origin
// refused. The book is Omniscient Reader (anilist:119257), its chapter lists and ten chapters' pages on WEBTOON as
// recorded (tests/fake-fetch.ts); a chapter's page WEBTOON never answered is made here and answered through the page's
// `specWebtoon`. Every picture loads from WEBTOON's second picture host, which answers here with a box of one colour.
// Tapas's chapters are Solo Leveling's (anilist:105398), at the end of this file, FKN's window and tapas.io's page on
// the viewer's session made here (tests/read-page-window.ts, tests/read-page-sessions.ts), and the FKN extension where a
// spec says it is there (tests/read-page-lib.ts). Social answers from this browser's storage (tests/fake-social.ts).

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
    const dir = mkdtempSync(join(tmpdir(), 'stub-read-'))
    const plugins = join(ROOT, 'src', 'plugins')
    const fetch = join(ROOT, 'src', 'utils', 'fetch')
    const readerPage = join(ROOT, 'src', 'router', 'read', 'index.tsx')
    const sessions = join(ROOT, 'src', 'tracking', 'session-frames')
    const siteSessions = join(ROOT, 'src', 'tracking', 'site-sessions.ts')
    const loginWindow = join(ROOT, 'src', 'sources', 'login-window')
    const backend = join(ROOT, 'src', 'utils', 'fkn-backend.ts')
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
          return path === plugins ? join(ROOT, 'tests', 'fake-plugins.ts')
            : path === fetch ? join(ROOT, 'tests', 'read-continue-fetch.ts')
            : source === '../../worker' && importer === readerPage ? join(ROOT, 'tests', 'read-page-chapters.ts')
            // site-sessions.ts's frames alone: the page function the fake runs reads the real module's names
            : path === sessions && importer === siteSessions ? join(ROOT, 'tests', 'read-page-sessions.ts')
            : path === loginWindow ? join(ROOT, 'tests', 'read-page-window.ts')
            : source === '@fkn/lib' && (importer === siteSessions || importer === backend) ? join(ROOT, 'tests', 'read-page-lib.ts')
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
const PICTURES = /^https:\/\/swebtoon-phinf\.pstatic\.net\//
const WEBTOON = 'https://www.webtoons.com'
/** The address a chapter's page is asked at, built from its id (src/sources/webtoon/address.ts). */
const built = (language: string, title: number, episode: number) => `${WEBTOON}/${language}/x/x/x/viewer?title_no=${title}&episode_no=${episode}`
const reader = (chapter: string) => `${origin}/read/${BOOK}/${chapter}`
const EN_313 = 'webtoon:en.2154-315'
const EN_312 = 'webtoon:en.2154-314'

/** A chapter's page WEBTOON never answered, made here: a picture of each of `sizes`, width by height, on its first picture host. */
const sizedPage = (title: number, episode: number, sizes: readonly (readonly [number, number])[]) => [
  '<div id="_imageList">',
  ...sizes.map(([width, height], index) => `<img class="_images" data-url="https://webtoon-phinf.pstatic.net/made/${episode}/${index + 1}.jpg?type=q90" width="${width}" height="${height}.0">`),
  '</div>',
  `<script>window.__viewerState__ = { viewerParam: { titleNo: ${title}, episodeNo: ${episode}, } }</script>`,
].join('\n')
/** A chapter's page WEBTOON never answered, made here: `count` pictures of 800 by `height` on its first picture host. */
const madePage = (title: number, episode: number, count: number, height = 1280) =>
  sizedPage(title, episode, Array.from({ length: count }, () => [800, height] as const))

/** Has WEBTOON answer `answers` by address, from the next load on, over its recorded answers (tests/fake-fetch.ts). */
const answerWebtoon = (page: Page, answers: Record<string, { status: number, body?: string }>) =>
  page.addInitScript(answers => Object.assign(window, { specWebtoon: answers }), answers)
/** English chapter 312, made with 30 pictures, whose next is the recorded 313. */
const madeChapter312 = (page: Page) => answerWebtoon(page, { [built('en', 2154, 314)]: { status: 200, body: madePage(2154, 314, 30) } })

/** Every address the page asked through the relay since it loaded (tests/fake-fetch.ts). */
const relayed = (page: Page) => page.evaluate(() => (window as unknown as { specRelayed?: string[] }).specRelayed ?? [])

/** Every picture the page asked for, from WEBTOON's two hosts, in order. */
const pictureRequests = (page: Page) => {
  const asked: string[] = []
  page.on('request', request => { if (/pstatic\.net\//.test(request.url())) asked.push(request.url()) })
  return asked
}

const boxSvg = (url: string) => {
  const hue = url.split('').reduce((sum, char) => sum + char.charCodeAt(0), 0) % 360
  return `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="200" preserveAspectRatio="none"><rect width="300" height="200" fill="hsl(${hue} 35% 45%)"/></svg>`
}

/**
 * An animated GIF of one pixel, red for 100 ms then blue for 100 ms, looping: a 2 colour table, Netscape's loop, and two
 * frames whose LZW data are a clear code, the colour's index and the end code, 3 bits each.
 */
const MOVING_GIF = Buffer.from([
  ...Buffer.from('GIF89a'), 0x01, 0x00, 0x01, 0x00, 0x80, 0x00, 0x00, 0xff, 0x00, 0x00, 0x00, 0x00, 0xff,
  0x21, 0xff, 0x0b, ...Buffer.from('NETSCAPE2.0'), 0x03, 0x01, 0x00, 0x00, 0x00,
  ...[0x44, 0x4c].flatMap(data => [0x21, 0xf9, 0x04, 0x00, 0x0a, 0x00, 0x00, 0x00, 0x2c, 0x00, 0x00, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00, 0x02, 0x02, data, 0x01, 0x00]),
  0x3b,
])
const TAPAS_PICTURES = /^https:\/\/us-a\.tapas\.io\//
/** Tapas's picture host, as each test answers it: a GIF that moves for a .gif address, else a box of one colour. */
const tapasPicture = (url: string) => /\.gif\?/.test(url) ? { contentType: 'image/gif', body: MOVING_GIF } : { contentType: 'image/svg+xml', body: boxSvg(url) }

// The reader alone exceeds one CI shard's budget. Each worker has its own build, port and browser contexts.
test.describe.configure({ mode: 'parallel' })

test.beforeEach(async ({ page }) => {
  await page.route(url => !url.href.startsWith(origin), route => route.abort())
  await page.route(PICTURES, route => route.fulfill({ contentType: 'image/svg+xml', body: boxSvg(route.request().url()) }))
  await page.route(TAPAS_PICTURES, route => route.fulfill(tapasPicture(route.request().url())))
  await page.context().route(/^https:\/\/(www\.webtoons\.com|shonenjumpplus\.com|comic\.naver\.com|tapas\.io)\//, route => route.fulfill({ contentType: 'text/html', body: '<title>chapter</title>' }))
  await drawMontserrat(page)
})

const strip = (page: Page) => page.locator('ol.strip')
const boxes = (page: Page) => strip(page).locator('> li')
const topBar = (page: Page) => page.locator('.bar.top')
const bottomBar = (page: Page) => page.locator('.bar.bottom')
const place = (page: Page) => page.locator('.bar.top .place, .side .place')
const line = (page: Page) => page.locator('.line')
const overflowX = (page: Page) => page.evaluate(() => {
  // With a stable gutter and hidden overflow, Linux Chromium includes the gutter in clientWidth
  // but excludes it from scrollWidth. Measure against the actual space left for the page.
  const root = document.documentElement
  return root.scrollWidth - Math.min(root.clientWidth, Math.round(root.getBoundingClientRect().width))
})

test('the overflow check detects two extra pixels even inside a reserved scrollbar gutter', async ({ page }) => {
  await page.setContent('<!doctype html><style>html{overflow:hidden;scrollbar-gutter:stable}body{margin:0}</style><main>Chapter</main>')
  expect(await overflowX(page)).toBe(0)
  await page.locator('main').evaluate(box => { box.style.width = 'calc(100% + 2px)' })
  expect(await overflowX(page)).toBe(2)
})

/** Opens `chapter` in the reader and waits for its boxes, `count` of them. */
const openChapter = async (page: Page, chapter: string, count: number) => {
  await page.goto(reader(chapter))
  await expect(boxes(page)).toHaveCount(count, { timeout: 30_000 })
}

/**
 * Where the window is with the reader `percent` down its strip by picture, as its top bar counts it
 * (src/components/reader/strip.ts): the picture `percent` of the way through the chapter's count at the screen's top, as
 * far into it, and for 100 the strip's end at the screen's bottom.
 */
const windowAt = (page: Page, percent: number) => page.evaluate(percent => {
  const strip = document.querySelector('ol.strip')!
  if (percent >= 100) return scrollY + strip.getBoundingClientRect().bottom - innerHeight
  const pictures = strip.children
  const index = Math.floor(percent / 100 * pictures.length)
  const { top, height } = pictures[index]!.getBoundingClientRect()
  return scrollY + top + (percent / 100 * pictures.length - index) * height
}, percent)

/** Scrolls the window at once so the reader is `percent` down its strip by picture, as its top bar counts it. */
const readTo = async (page: Page, percent: number) => {
  const at = await windowAt(page, percent)
  await page.evaluate(at => scrollTo({ top: at, behavior: 'instant' }), at)
  await expect(place(page)).toHaveText(`${percent}%`)
}

/** Whether a bar is on the screen, rather than moved off it. */
const shown = (bar: ReturnType<typeof topBar>) => bar.evaluate(element => {
  const { top, bottom } = element.getBoundingClientRect()
  return top >= 0 && bottom <= innerHeight
})
/** Whether each bar is on the screen, the top one then the bottom one. */
const barsShown = (page: Page) => Promise.all([shown(topBar(page)), shown(bottomBar(page))])

for (const [size, options] of [
  ['1440 px', { viewport: { width: 1440, height: 900 } }],
  ['a phone', { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }],
  ['360 px', { viewport: { width: 360, height: 740 } }],
] as const) {
  test.describe(size, () => {
    test.use(options)

    test('a WEBTOON row and a Shonen Jump+ icon open their chapters in Stub in this tab, and Back returns to the list where it was', async ({ page }) => {
      await page.goto(`${origin}/title/${BOOK}`)
      const row = page.locator('[data-chapters] .chapter').nth(6)
      await expect(row.locator('.label')).toHaveText('Ch 313', { timeout: 30_000 })
      // Naver draws its Korean row first. Wait for WEBTOON's English edition before clicking.
      await expect(row.locator('a.open')).toHaveAttribute('href', `/read/${BOOK}/${EN_313}`)
      await expect(row.locator('.platform'), 'each platform once').toHaveCount(2)
      await row.scrollIntoViewIfNeeded()
      await page.evaluate(() => scrollBy(0, 120))
      const where = await page.evaluate(() => scrollY)
      // at its start, where no icon is over it
      await row.locator('a.open').click({ position: { x: 4, y: 4 } })
      await expect(page).toHaveURL(reader(EN_313))
      await expect(boxes(page)).toHaveCount(146, { timeout: 30_000 })
      expect(page.context().pages(), 'no other tab').toHaveLength(1)
      await page.goBack()
      await expect(row.locator('.label')).toHaveText('Ch 313', { timeout: 30_000 })
      await expect.poll(() => page.evaluate(() => scrollY), 'the list where it was').toBe(where)

      await row.locator('a.platform').first().click()
      await expect(page, 'its English WEBTOON icon too, the book named as the page names it').toHaveURL(new RegExp(`/read/ag:\\([^/]*anilist:119257[^/]*\\)/${EN_313}$`))
      await page.goBack()

      await page.goto(`${origin}/title/ag:(anilist:105778)`)
      const newest = page.locator('[data-chapters] .chapter').first()
      await expect(newest.locator('.label')).toHaveText('Ch 232', { timeout: 30_000 })
      const chapter = '/read/ag:(anilist:105778)/jumpplus:ja.e3270375685341574016-17107094915254021268'
      const icon = newest.locator('a.platform')
      await expect(icon).toHaveAttribute('href', chapter)
      await expect(icon).not.toHaveAttribute('target', '_blank')
      await icon.click()
      await expect(page).toHaveURL(origin + chapter)
      expect(page.context().pages(), 'Shonen Jump+ stays in this tab too').toHaveLength(1)
    })

    test('Back from the reader to a book\'s preview finds the preview where it was left, the chapter\'s row on screen', async ({ page }) => {
      await page.goto(`${origin}/media/${BOOK}`)
      const preview = page.locator('[data-party-scroll]')
      const row = preview.locator('[data-chapters] .chapter').nth(6)
      await expect(row.locator('.label')).toHaveText('Ch 313', { timeout: 30_000 })
      // Naver draws its Korean row first. Wait for WEBTOON's English edition before clicking.
      await expect(row.locator('a.open')).toHaveAttribute('href', `/read/${BOOK}/${EN_313}`)
      await expect(row.locator('.platform'), 'each platform once').toHaveCount(2)
      await row.scrollIntoViewIfNeeded()
      const where = await preview.evaluate(box => box.scrollTop)
      expect(where, 'the preview scrolled to it').toBeGreaterThan(0)
      // at its start, where no icon is over it
      await row.locator('a.open').click({ position: { x: 4, y: 4 } })
      await expect(page).toHaveURL(reader(EN_313))
      await expect(boxes(page)).toHaveCount(146, { timeout: 30_000 })
      await page.goBack()
      await expect(row.locator('.label')).toHaveText('Ch 313', { timeout: 30_000 })
      await expect.poll(() => preview.evaluate(box => box.scrollTop), 'the preview where it was').toBe(where)
      await expect(row, 'its row on screen').toBeInViewport()
    })
  })
}

test('Continue opens the chapter after the one the viewer tracks in the reader, in this tab', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto(`${origin}/title/${BOOK}`)
  const row = page.locator('.actions .tracking-compact')
  await expect(row.locator('[data-chip]:not(.loading)')).toHaveCount(3, { timeout: 30_000 })
  await row.locator('.row > .edit .more').click()
  await row.locator('input[name="compact-progress"]').fill('312')
  await row.locator('input[name="compact-progress"]').press('Enter')
  await expect(row.getByRole('status')).toHaveText('Saved to Stub')
  const read = page.locator('.actions a.play.read')
  await expect(read).toHaveText('Continue', { timeout: 30_000 })
  await expect(read).toHaveAttribute('href', `/read/${BOOK}/${EN_313}`)
  await read.click()
  await expect(page).toHaveURL(reader(EN_313))
  await expect(boxes(page)).toHaveCount(146, { timeout: 30_000 })
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Ch 313')
})

test('each picture\'s box is drawn at its size before it loads, every picture at the column\'s width, and none is asked of WEBTOON\'s first picture host', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  const asked = pictureRequests(page)
  let release = () => {}
  const held = new Promise<void>(resolve => { release = resolve })
  await page.route(PICTURES, async route => {
    await held
    await route.fulfill({ contentType: 'image/svg+xml', body: boxSvg(route.request().url()) })
  })
  // the Indonesian edition: an 800 by 880 notice, then 700 px pictures
  await openChapter(page, 'webtoon:id.2109-315', 165)
  const sizes = () => boxes(page).evaluateAll(boxes => boxes.slice(0, 3).map(box => {
    const { width, height } = box.getBoundingClientRect()
    return [Math.round(width), Math.round(height)]
  }))
  expect(await sizes(), 'the notice and the pictures after it, 700 wide').toEqual([[700, 770], [700, 1000], [700, 1000]])
  await expect(strip(page).locator('img').first()).toHaveJSProperty('naturalWidth', 0)
  await expect(strip(page).locator('img').first(), 'the first picture first').toHaveAttribute('fetchpriority', 'high')
  // the strip's own height: what is under it (the next chapter's card, the book's row) draws when its own answers come
  const tall = () => strip(page).evaluate(strip => strip.getBoundingClientRect().height)
  const height = await tall()
  release()
  await expect.poll(() => strip(page).locator('img').first().evaluate(image => (image as HTMLImageElement).naturalWidth)).toBeGreaterThan(0)
  expect(await sizes(), 'loaded, at the same sizes').toEqual([[700, 770], [700, 1000], [700, 1000]])
  expect(await tall(), 'nothing moved').toBe(height)
  await page.setViewportSize({ width: 390, height: 844 })
  await expect.poll(sizes, 'the screen\'s width on a phone').toEqual([[390, 429], [390, 557], [390, 557]])
  expect(asked.filter(url => url.startsWith('https://webtoon-phinf.pstatic.net/')), 'none of WEBTOON\'s first host').toEqual([])
  expect(asked.filter(url => PICTURES.test(url)).length, 'the control: its second host').toBeGreaterThan(0)
})

test('in a chapter of 239 pictures only a few are on the page wherever the reader is, at 390 and 1440 px', async ({ page }) => {
  test.setTimeout(120_000)
  for (const [width, height, most] of [[390, 844, 14], [1440, 900, 8]] as const) {
    await page.setViewportSize({ width, height })
    await openChapter(page, 'webtoon:zh.2089-315', 239)
    const length = await page.evaluate(() => document.documentElement.scrollHeight)
    const counts: number[] = []
    for (let y = 0; y < length; y += height * 2) {
      await page.evaluate(y => scrollTo({ top: y, behavior: 'instant' }), y)
      await page.waitForTimeout(50)
      counts.push(await strip(page).locator('img').count())
    }
    expect(Math.max(...counts), `${width} px: the most at once`).toBeLessThanOrEqual(most)
    expect(Math.min(...counts.slice(0, -1)), `${width} px: the control, pictures drawn`).toBeGreaterThan(0)
    await expect(boxes(page), `${width} px: every box still on the page`).toHaveCount(239)
  }
})

test('read to 95 percent, a chapter\'s next one is read ahead, and Next, then Back lands at 95 percent again', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await madeChapter312(page)
  await openChapter(page, EN_312, 30)
  expect((await relayed(page)).filter(url => url.includes('episode_no=315')), 'nothing read ahead yet').toEqual([])
  await readTo(page, 95)
  await expect.poll(async () => (await relayed(page)).filter(url => url.includes('episode_no=315')), 'the next chapter read ahead').toEqual([built('en', 2154, 315), `${WEBTOON}/en/action/omniscient-reader/s2-ep-313-chapter-51-colossal-story-2/viewer?title_no=2154&episode_no=315`])
  await page.mouse.click(720, 450)
  await expect.poll(() => shown(bottomBar(page)), 'a click on the strip brings the bars back').toBe(true)
  await expect(place(page), 'where it stays').toHaveText('95%')
  await bottomBar(page).getByRole('link', { name: /Next chapter/ }).click()
  await expect(page).toHaveURL(reader(EN_313))
  await expect(boxes(page), 'read ahead, its boxes at once').toHaveCount(146)
  await expect(place(page)).toHaveText('0%')
  await page.goBack()
  await expect(page).toHaveURL(reader(EN_312))
  await expect(place(page), 'where it was left').toHaveText('95%')
  await page.goForward()
  await expect(place(page), 'and 313 at its top').toHaveText('0%')
})

test('the end of a chapter: Previous chapter beside a card for the next one, its picture, number and title, then the book\'s tracking row', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await madeChapter312(page)
  await openChapter(page, EN_312, 30)
  const end = page.locator('.end')
  await end.scrollIntoViewIfNeeded()
  const previous = end.locator('.next-row > .step')
  await expect(previous).toHaveText('Previous chapterSpecial')
  await expect(previous).toHaveAttribute('href', `/read/${BOOK}/webtoon:en.2154-313`)
  const card = end.locator('.card')
  await expect(card).toHaveAttribute('href', `/read/${BOOK}/${EN_313}`)
  await expect(card.locator('.label')).toHaveText('Next chapter')
  await expect(card.locator('.number')).toHaveText('Ch 313')
  await expect(card.locator('.title')).toHaveText('(S2) Ep. 313 - Chapter 51, Colossal Story (2)')
  await expect(card.locator('img')).toHaveAttribute('src', /^https:\/\/swebtoon-phinf\.pstatic\.net\/20261114_118\//)
  await expect.poll(() => card.locator('img').evaluate(image => (image as HTMLImageElement).naturalWidth)).toBeGreaterThan(0)
  const [step, picture] = await Promise.all([previous.boundingBox(), card.boundingBox()])
  expect(step!.x + step!.width, 'Previous at the start, beside the card').toBeLessThanOrEqual(picture!.x)
  expect(Math.abs(step!.y - picture!.y), 'on one line').toBeLessThan(2)
  const tracking = page.locator('.tracking .tracking-compact')
  await expect(tracking).toBeVisible()
  expect((await tracking.boundingBox())!.y, 'the tracking row under them').toBeGreaterThan(picture!.y + picture!.height)
  await expect(bottomBar(page).getByRole('link')).toHaveText(['Previous chapter Special', 'Next chapter Ch 313'], { useInnerText: true })
  await card.click()
  await expect(page).toHaveURL(reader(EN_313))
})

// The same choices must fit on a phone. Check their destinations too, so a duplicate
// language cannot take the place of the Korean Naver edition.
const expectOtherEditions = async (page: Page) => {
  const others = page.locator('.end .others > .step')
  await expect(others).toHaveText([
    'Next chapter in KoreanCh 311', 'Next chapter in EnglishCh 311', 'Next chapter in SpanishCh 311', 'Next chapter in FrenchCh 312',
    'Next chapter in IndonesianCh 311', 'Next chapter in ThaiCh 311', 'Next chapter in ChineseCh 311',
  ])
  expect(await others.evaluateAll(links => links.map(link => link.getAttribute('href')))).toEqual([
    '/read/' + BOOK + '/naver:ko.747269-312',
    ...['en.2154-312', 'es.2208-312', 'fr.2175-314', 'id.2109-312', 'th.2106-312', 'zh.2089-312'].map(id => '/read/' + BOOK + '/webtoon:' + id),
  ])
}

test('at the newest German chapter there is no Next: the end offers the next chapter in each other language the reader opens, named in full, and Read on WEBTOON', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await openChapter(page, 'webtoon:de.2582-309', 105)
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Ch 308Ep.308')
  await page.evaluate(() => scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }))
  await expect(bottomBar(page).getByRole('link')).toHaveText(['Previous chapter Ch 307'], { useInnerText: true })
  await expectOtherEditions(page)
  const out = page.locator('.end > .out')
  await expect(out).toHaveText('Read on WEBTOON')
  await expect(out).toHaveAttribute('href', `/read/${BOOK}/webtoon:de.2582-309?viewer=publisher`)
  await expect(out).not.toHaveAttribute('target', '_blank')
  await expect(page.locator('.end .card'), 'no card').toHaveCount(0)
  expect(page.url(), 'nothing changes language by itself').toBe(reader('webtoon:de.2582-309'))
  const previous = page.locator('.end > .step')
  await expect(previous).toHaveText('Previous chapterCh 307')
  expect(await previous.evaluate(step => {
    const { width } = step.getBoundingClientRect()
    step.style.width = 'max-content'
    return Math.round(width) - Math.round(step.getBoundingClientRect().width)
  }), 'Previous as wide as its words').toBe(0)
})

test('a missing or mismatched WEBTOON chapter offers its own publisher viewer inside Stub, even if no row names it', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await answerWebtoon(page, { [built('en', 2154, 314)]: { status: 200, body: madePage(2154, 999, 3) } })
  // episode 317, a Fast Pass chapter, recorded answering 404, and on no row
  await page.goto(reader('webtoon:en.2154-317'))
  await expect(line(page).locator('p')).toHaveText('WEBTOON did not open this chapter', { timeout: 30_000 })
  const out = line(page).getByRole('link', { name: 'Read on WEBTOON' })
  await expect(out).toHaveAttribute('href', `/read/${BOOK}/webtoon:en.2154-317?viewer=publisher`)
  await expect(out).not.toHaveAttribute('target', '_blank')
  await expect(line(page).getByRole('button'), 'no Retry').toHaveCount(0)
  await expect(topBar(page).getByRole('link', { name: 'Read on WEBTOON' }), 'the line\'s alone').toHaveCount(0)
  await page.goto(reader(EN_312))
  await expect(line(page).locator('p'), 'a page of another chapter').toHaveText('WEBTOON did not open this chapter', { timeout: 30_000 })
  await expect(line(page).getByRole('link', { name: 'Read on WEBTOON' }), 'the requested chapter, never the one returned').toHaveAttribute('href', `/read/${BOOK}/${EN_312}?viewer=publisher`)
})

/** Whether each of `urls` carries the throwaway parameter that asks WEBTOON afresh. */
const afresh = (urls: readonly string[]) => urls.map(url => new URL(url).searchParams.has('_'))

// episode 999 is on no row and WEBTOON has no answer for it, so its fetch fails (tests/fake-fetch.ts)
for (const [failure, episode, answer] of [['a 500', 315, { status: 500 }], ['a 503', 315, { status: 503 }], ['a fetch that fails', 999, undefined]] as const) {
  test(`${failure} every time: the read is asked four times, plainly then afresh 1, 3 and 6 s apart, the box kept, then its line at about 10 s`, async ({ page }) => {
    test.setTimeout(90_000)
    await page.setViewportSize({ width: 1440, height: 900 })
    if (answer) await answerWebtoon(page, { [built('en', 2154, episode)]: answer })
    await page.goto(reader(`webtoon:en.2154-${episode}`))
    await expect(page.locator('.waiting')).toBeVisible({ timeout: 30_000 })
    const waiting = Date.now()
    await page.waitForTimeout(5_000)
    await expect(page.locator('.waiting'), 'still the box, five seconds on').toBeVisible()
    await expect(line(page).locator('p')).toHaveText('Could not load this chapter', { timeout: 30_000 })
    expect(Date.now() - waiting, 'after the three waits').toBeGreaterThan(9_000)
    expect(Date.now() - waiting, 'and nothing more').toBeLessThan(13_000)
    expect(afresh((await relayed(page)).filter(url => url.startsWith(built('en', 2154, episode)))), 'once, then three times afresh').toEqual([false, true, true, true])
    await expect(line(page).getByRole('link', { name: 'Read on WEBTOON' })).toHaveAttribute('href', `/read/${BOOK}/webtoon:en.2154-${episode}?viewer=publisher`)
    await expect(topBar(page).getByRole('link', { name: 'Read on WEBTOON' }), 'the line\'s alone').toHaveCount(0)
  })
}

test('one failure, then an answer: the second try asks afresh, and the chapter shows with no line', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.addInitScript(address => {
    let failed = false
    Object.assign(window, { specWebtoon: { get [address]() { return failed ? undefined : (failed = true, { status: 503 }) } } })
  }, built('en', 2154, 315))
  await openChapter(page, EN_313, 146)
  expect(afresh((await relayed(page)).filter(url => url.includes('episode_no=315'))), 'plainly, then afresh, its redirect too').toEqual([false, true, true])
  await expect(line(page)).toHaveCount(0)
})

test('Retry reads the chapter afresh, and a chapter opened after it is read as any first read is', async ({ page }) => {
  test.setTimeout(90_000)
  await page.setViewportSize({ width: 1440, height: 900 })
  await answerWebtoon(page, { [built('en', 2154, 314)]: { status: 500 } })
  await page.goto(reader(EN_312))
  await expect(line(page).locator('p')).toHaveText('Could not load this chapter', { timeout: 30_000 })
  await page.evaluate(([address, body]) => Object.assign((window as unknown as { specWebtoon: object }).specWebtoon, { [address!]: { status: 200, body } }), [built('en', 2154, 314), madePage(2154, 314, 30)])
  await line(page).getByRole('button', { name: 'Retry' }).click()
  await expect(boxes(page)).toHaveCount(30, { timeout: 30_000 })
  expect(afresh((await relayed(page)).filter(url => url.startsWith(built('en', 2154, 314)))).at(-1), 'Retry, afresh').toBe(true)
  await bottomBar(page).getByRole('link', { name: /Next chapter/ }).click()
  await expect(page).toHaveURL(reader(EN_313))
  await expect(boxes(page)).toHaveCount(146, { timeout: 30_000 })
  expect(afresh((await relayed(page)).filter(url => url.includes('episode_no=315'))), 'the next chapter, plainly').toEqual([false, false])
})

test('a picture that fails is loaded again three times, then its box offers Retry; three in a row failing show the chapter\'s line', async ({ page }) => {
  test.setTimeout(90_000)
  await page.setViewportSize({ width: 1440, height: 900 })
  const failing = new Set<string>()
  const tries = new Map<string, number>()
  await page.route(PICTURES, route => {
    const url = route.request().url()
    tries.set(url, (tries.get(url) ?? 0) + 1)
    return failing.has(url) ? route.abort() : route.fulfill({ contentType: 'image/svg+xml', body: boxSvg(url) })
  })
  await madeChapter312(page)
  const picture = (index: number) => `https://swebtoon-phinf.pstatic.net/made/314/${index}.jpg?type=q90`
  failing.add(picture(2))
  await openChapter(page, EN_312, 30)
  const second = boxes(page).nth(1)
  await expect(second.getByRole('button', { name: 'Retry' })).toBeVisible({ timeout: 20_000 })
  expect(tries.get(picture(2)), 'once, then three more').toBe(4)
  await expect.poll(() => boxes(page).nth(0).locator('img').evaluate(image => (image as HTMLImageElement).naturalWidth), 'the control: the first one').toBeGreaterThan(0)
  failing.delete(picture(2))
  await second.getByRole('button', { name: 'Retry' }).click()
  await expect.poll(() => second.locator('img').evaluate(image => (image as HTMLImageElement).naturalWidth), 'Retry loads it').toBeGreaterThan(0)

  for (const index of [1, 2, 3]) failing.add(picture(index))
  await page.reload()
  await expect(line(page).locator('p'), 'three in a row').toHaveText('Could not load this chapter', { timeout: 30_000 })
  const read = async () => (await relayed(page)).filter(url => url.startsWith(built('en', 2154, 314)))
  expect(await read(), 'the chapter\'s page, read once').toHaveLength(1)
  for (const index of [1, 2, 3]) failing.delete(picture(index))
  await line(page).getByRole('button', { name: 'Retry' }).click()
  await expect(boxes(page)).toHaveCount(30, { timeout: 30_000 })
  await expect.poll(() => boxes(page).nth(0).locator('img').evaluate(image => (image as HTMLImageElement).naturalWidth)).toBeGreaterThan(0)
  expect(await read(), 'Retry draws the pictures listed, asking WEBTOON for no page').toHaveLength(1)
})

test('WEBTOON turned off in another tab stops the chapter at once, its pictures with it, and turned on brings it back', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  const asked = pictureRequests(page)
  await openChapter(page, EN_313, 146)
  await expect.poll(() => asked.length).toBeGreaterThan(0)
  await readTo(page, 40)
  const other = await page.context().newPage()
  await other.goto(`${origin}/settings`)
  await other.evaluate(() => localStorage.setItem('stub.sources.disabled', '["webtoon"]'))
  await expect(line(page).locator('p')).toHaveText('WEBTOON is off')
  await expect(line(page).getByRole('link', { name: 'Settings' })).toHaveAttribute('href', '/settings#sources')
  await expect(page.getByRole('link', { name: 'Read on WEBTOON' }), 'no Read on WEBTOON anywhere').toHaveCount(0)
  await expect.poll(async () => [await shown(topBar(page)), await shown(bottomBar(page))], 'the bars, gone while reading, back with the line').toEqual([true, true])
  await expect(strip(page), 'the pictures gone').toHaveCount(0)
  const before = asked.length
  await page.mouse.wheel(0, 5_000)
  await page.waitForTimeout(1_500)
  expect(asked.length, 'none asked since').toBe(before)
  await other.evaluate(() => localStorage.removeItem('stub.sources.disabled'))
  await expect(boxes(page), 'turned on again').toHaveCount(146)
  await expect(place(page), 'where the reader was').toHaveText('40%')
  await other.close()
})

test('the single reading bar has separate home and book links, search, My list and Settings', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await openChapter(page, EN_313, 146)
  const bar = topBar(page)
  const home = bar.getByRole('link', { name: 'stub', exact: true })
  const field = bar.getByRole('textbox', { name: 'Search' })
  await expect(home).toHaveAttribute('href', '/')
  await expect(home.locator('svg')).toBeVisible()
  await expect(bar.getByRole('link', { name: 'Omniscient Reader' })).toHaveAttribute('href', /^\/title\//)
  await expect(bar.getByRole('link', { name: 'My list' })).toHaveAttribute('href', '/list')
  await expect(bar.getByRole('link', { name: 'Settings' })).toHaveAttribute('href', '/settings')
  await expect(bar.getByRole('link', { name: 'Read on WEBTOON' }), 'no Read on WEBTOON').toHaveCount(0)
  await expect(field).toBeVisible()
  await expect(bar.locator('button.picture')).toBeVisible()
  await expect(page.locator('header')).toHaveCount(0)
  expect((await bar.boundingBox())!.height).toBe(64)
  await field.fill('One Piece')
  await field.press('ArrowLeft')
  await expect(page).toHaveURL(reader(EN_313))
  await field.press('Enter')
  await expect.poll(() => new URL(page.url()).searchParams.get('q')).toBe('One Piece')
  await page.goBack()
  await expect(page).toHaveURL(reader(EN_313))
  await home.click()
  await expect(page).toHaveURL(`${origin}/`)
})

test('no Read on WEBTOON in the bars at any width, in the sidebar or on a phone, while the end of the newest chapter keeps it', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 })
  await madeChapter312(page)
  await openChapter(page, EN_312, 30)
  await expect(bottomBar(page).locator('a.step.next')).toHaveAttribute('href', `/read/${BOOK}/${EN_313}`, { timeout: 30_000 })
  const readOn = page.getByRole('link', { name: 'Read on WEBTOON' })
  for (const width of [1920, 1440, 1280, 1100, 1024, 820, 390, 320]) {
    await page.setViewportSize({ width, height: 900 })
    await expect(topBar(page).locator('a.out'), `${width} px`).toHaveCount(0)
  }
  await page.setViewportSize({ width: 1440, height: 900 })
  await bottomBar(page).getByRole('button', { name: 'Show sidebar' }).click()
  await expect(page.locator('.side')).toBeVisible()
  await expect(readOn, 'the sidebar').toHaveCount(0)
  await openChapter(page, 'webtoon:de.2582-309', 105)
  await page.evaluate(() => scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }))
  await expect(readOn, 'the end of the newest chapter, its one way on').toHaveCount(1)
  await expect(page.locator('.end > .out')).toHaveText('Read on WEBTOON')
})

// Check the longer French labels and the mirrored order in Arabic.
for (const language of ['en', 'fr', 'ar']) {
  test(`in ${language}, from 1100 px the one bar's search field is in the window's middle, the chapter's name cut shorter to leave it there`, async ({ page }) => {
    await page.addInitScript(language => localStorage.setItem('stub.language', language), language)
    await page.setViewportSize({ width: 1920, height: 1080 })
    await openChapter(page, EN_313, 146)
    const bar = topBar(page)
    await expect(bar.locator('a.book')).toBeVisible({ timeout: 30_000 })
    await expect(bar.locator('.place')).toBeVisible()
    // The pictures and book link can arrive before WEBTOON's chapter list supplies the text we measure.
    await expect(bar.locator('h1 > .chapter')).toContainText('(S2) Ep. 313 - Chapter 51, Colossal Story (2)', { timeout: 30_000 })
    for (const width of [1920, 1440, 1280, 1100]) {
      await page.setViewportSize({ width, height: 900 })
      const row = await bar.evaluate(bar => {
        const box = (selector: string) => bar.querySelector(selector)!.getBoundingClientRect()
        const chapter = bar.querySelector('h1 > .chapter')!
        return {
          middle: document.documentElement.clientWidth / 2,
          parts: ['.start', 'h1', '.place', 'form', '.actions'].map(box).map(({ left, right }) => [left, right]),
          cut: chapter.scrollWidth > chapter.clientWidth,
          sideways: bar.scrollWidth - bar.clientWidth,
        }
      })
      const [field] = row.parts.slice(3)
      expect(Math.abs((field![0]! + field![1]!) / 2 - row.middle), `${width} px: the field's middle`).toBeLessThan(1)
      if (language === 'ar') row.parts.reverse()
      for (let index = 1; index < row.parts.length; index++) {
        expect(row.parts[index - 1]![1], `${width} px: each part before the next, none over another`).toBeLessThanOrEqual(row.parts[index]![0]!)
      }
      if (width === 1100) expect(row.cut, '1100 px: the chapter\'s name cut').toBe(true)
      expect(row.sideways, `${width} px: nothing sideways in the bar`).toBe(0)
      expect(await overflowX(page), `${width} px`).toBe(0)
    }
  })
}

test('reader search takes over the one bar on small screens, closes with Escape and never moves the chapter', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await openChapter(page, EN_313, 146)
  const bar = topBar(page)
  const search = bar.getByRole('button', { name: 'Search', exact: true })
  const input = bar.getByRole('textbox', { name: 'Search' })
  const start = await strip(page).boundingBox()
  await search.click()
  await expect(input).toBeFocused()
  // Closing before the button was fully hidden masked a lost focus return after a longer search.
  await expect(bar.locator('button.search-toggle')).toHaveCSS('visibility', 'hidden')
  await input.fill('hello')
  await input.press('Escape')
  await expect(input).toBeHidden()
  await expect(search).toBeFocused()
  await search.click()
  await bar.getByRole('button', { name: 'Close search' }).click()
  expect(await strip(page).boundingBox()).toEqual(start)
  await expect(page).toHaveURL(reader(EN_313))
  for (const width of [320, 360, 390, 768, 769, 1024, 1280, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    await expect(bar.locator('a.logo')).toBeVisible()
    await expect(bar.locator('a.book')).toBeVisible()
    await expect(bar.locator('a.list-link')).toBeVisible()
    await expect(bar.locator('a[href="/settings"]')).toBeVisible()
    const numberFits = await bar.locator('h1 .chapter').evaluate(chapter =>
      chapter.querySelector('.number')!.getBoundingClientRect().right <= chapter.getBoundingClientRect().right)
    expect(numberFits, `${width} px: the chapter number fits`).toBe(true)
    expect(await bar.evaluate(el => el.scrollWidth - el.clientWidth), String(width)).toBe(0)
    expect(await overflowX(page)).toBe(0)
  }
})

test('the arrows on the reader\'s search buttons leave the chapter and the words typed, below 1100 px and beside a wide field', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await openChapter(page, EN_313, 146)
  const bar = topBar(page)
  const input = bar.getByRole('textbox', { name: 'Search' })
  await bar.getByRole('button', { name: 'Search', exact: true }).click()
  await input.fill('one piece')
  for (const name of ['Search by picture', 'Close search']) {
    await bar.getByRole('button', { name }).focus()
    await page.keyboard.press('ArrowLeft')
    await page.keyboard.press('ArrowRight')
    await page.waitForTimeout(300)
    expect(page.url(), name).toBe(reader(EN_313))
    await expect(input, `${name}: the words kept`).toHaveValue('one piece')
  }
  await page.setViewportSize({ width: 1440, height: 900 })
  await bar.getByRole('button', { name: 'Search by picture' }).focus()
  await page.keyboard.press('ArrowLeft')
  await page.waitForTimeout(300)
  expect(page.url(), 'beside the wide field').toBe(reader(EN_313))
})

test('from 1100 px, where the field stays in the bar, Escape empties it and leaves the focus in it', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await openChapter(page, EN_313, 146)
  const input = topBar(page).getByRole('textbox', { name: 'Search' })
  for (const width of [1440, 1100]) {
    await page.setViewportSize({ width, height: 900 })
    await input.fill('one piece')
    await input.press('Escape')
    await expect(input, `${width}: emptied`).toHaveValue('')
    await expect(input, `${width}: focused still`).toBeFocused()
    await page.waitForTimeout(100)
    await expect(input, `${width}: and after the next frame`).toBeFocused()
  }
  await page.setViewportSize({ width: 1099, height: 900 })
  const toggle = topBar(page).getByRole('button', { name: 'Search', exact: true })
  await toggle.click()
  await input.fill('one piece')
  await input.press('Escape')
  await expect(toggle, 'the control: below 1100 px, the button that opened it').toBeFocused()
})

test('the top bar stays over the picture while the reader\'s field has the focus, and both bars while a menu of theirs is open', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await madeChapter312(page)
  await openChapter(page, EN_312, 30)
  await rowsAnswered(page, 'webtoon:en.2154-313')
  await page.mouse.move(720, 450)
  await expect.poll(() => bars(page), 'the mouse over the picture hides them').toEqual([false, false])
  await topBar(page).getByRole('textbox', { name: 'Search' }).focus()
  await page.mouse.move(700, 460)
  await expect.poll(() => bars(page), 'the field focused, the top bar back').toEqual([true, false])
  await page.waitForTimeout(300)
  expect(await bars(page), 'and kept').toEqual([true, false])
  await page.mouse.move(100, 450)
  await expect.poll(() => bars(page), 'leaving the picture shows them').toEqual([true, true])
  await widthControl(page).click()
  await expect(page.getByRole('menu')).toBeVisible()
  await page.mouse.move(720, 450)
  await page.mouse.move(700, 460)
  await page.waitForTimeout(300)
  expect(await bars(page), 'Width\'s menu open, both over the picture').toEqual([true, true])
  await expect(page.locator('.bars-gone'), 'the control: the mouse has hidden them').toHaveCount(1)
})

test('the bars go scrolling down and come back scrolling up, and stub\'s own header and footer are not drawn', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await madeChapter312(page)
  await openChapter(page, EN_312, 30)
  await expect(page.locator('header'), 'no header').toHaveCount(0)
  await expect(page.locator('footer'), 'no footer').toHaveCount(0)
  expect([await shown(topBar(page)), await shown(bottomBar(page))], 'at the chapter\'s top').toEqual([true, true])
  await page.mouse.move(700, 450)
  await page.mouse.wheel(0, 3_000)
  await expect.poll(async () => [await shown(topBar(page)), await shown(bottomBar(page))], 'scrolling down').toEqual([false, false])
  await page.mouse.wheel(0, -200)
  await expect.poll(async () => [await shown(topBar(page)), await shown(bottomBar(page))], 'scrolling up').toEqual([true, true])
  // a scroll bar dragged tells the page of no wheel, key or press: the window moves alone, long after the last input
  await page.mouse.wheel(0, 3_000)
  await expect.poll(async () => [await shown(topBar(page)), await shown(bottomBar(page))], 'scrolling down again').toEqual([false, false])
  await page.waitForTimeout(1_200)
  await page.evaluate(() => scrollBy({ top: -400, behavior: 'instant' }))
  await expect.poll(async () => [await shown(topBar(page)), await shown(bottomBar(page))], 'the window moved up with no input, as a scroll bar drags it').toEqual([true, true])
  await page.goto(`${origin}/title/${BOOK}`)
  await expect(page.locator('header'), 'the control: a book\'s page').toHaveCount(1)
})

test('a mouse crossing the picture hides and reveals the bars, while a click or upward scroll keeps them until another gesture', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await madeChapter312(page)
  await openChapter(page, EN_312, 30)
  await expect(bottomBar(page).locator('.step.next')).toHaveAttribute('href', `/read/${BOOK}/${EN_313}`, { timeout: 30_000 })
  const bars = (visible: boolean, why: string) => expect.poll(async () => [
    await shown(topBar(page)), await shown(bottomBar(page)),
  ], why).toEqual([visible, visible])
  await page.mouse.move(150, 440)
  await page.mouse.move(500, 440)
  await bars(false, 'inside the picture')
  await page.mouse.click(500, 440)
  await page.mouse.move(570, 420)
  await bars(true, 'moving inside the picture does not undo the click')
  await page.mouse.click(570, 420)
  await bars(false, 'second click')
  await page.mouse.move(1350, 450)
  await bars(true, 'outside the picture')
  await page.mouse.move(960, 450)
  await bars(false, 'enter again')
  await page.mouse.wheel(0, 2200)
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(1000)
  await page.mouse.wheel(0, -180)
  await bars(true, 'scrolling up')
  await page.mouse.move(660, 480)
  await bars(true, 'still over the picture')
  await page.mouse.wheel(0, 180)
  await bars(false, 'scrolling down')
  await page.mouse.move(100, 450)
  await bars(true, 'in the margin')
  const from = await page.evaluate(() => scrollY)
  await page.mouse.wheel(0, 400)
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(from + 200)
  await page.waitForTimeout(300)
  expect(await barsShown(page), 'a wheel down in the margin keeps them').toEqual([true, true])
  await widthControl(page).click()
  await expect(page.getByRole('menu')).toBeVisible()
  await page.mouse.move(720, 450)
  await page.waitForTimeout(500)
  expect(await barsShown(page), 'a menu of theirs open, the mouse over the picture').toEqual([true, true])
  await expect(page.getByRole('menu'), 'the menu still open').toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('menu')).toHaveCount(0)
  await page.mouse.move(100, 450)
  await chaptersControl(page).click()
  await page.mouse.move(480, 430)
  await bars(true, 'keep controls available while the chapter list is open')
  await page.keyboard.press('Escape')
  await expect(chaptersControl(page), 'Escape returns to Chapters').toBeFocused()
  await bars(true, 'the bars still there once the list is closed')
})

test('a drag with the mouse button held, from the margin onto the picture, leaves the bars as they were until the next move', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await madeChapter312(page)
  await openChapter(page, EN_312, 30)
  await page.mouse.move(100, 450)
  await expect.poll(() => barsShown(page)).toEqual([true, true])
  await page.mouse.down()
  await page.mouse.move(400, 450, { steps: 4 })
  await page.mouse.move(720, 450)
  await page.waitForTimeout(500)
  expect(await barsShown(page), 'the button held').toEqual([true, true])
  await page.mouse.up()
  await page.mouse.move(721, 450)
  await expect.poll(() => barsShown(page), 'the next move over the picture').toEqual([false, false])
})

test('a picture\'s Retry at the window\'s bottom keeps the bars away as the mouse reaches it, so a click on it loads the picture again', async ({ page }) => {
  test.setTimeout(90_000)
  await page.setViewportSize({ width: 1440, height: 900 })
  const failing = new Set<string>()
  const tries = new Map<string, number>()
  await page.route(PICTURES, route => {
    const url = route.request().url()
    tries.set(url, (tries.get(url) ?? 0) + 1)
    return failing.has(url) ? route.abort() : route.fulfill({ contentType: 'image/svg+xml', body: boxSvg(url) })
  })
  await madeChapter312(page)
  const second = 'https://swebtoon-phinf.pstatic.net/made/314/2.jpg?type=q90'
  failing.add(second)
  await openChapter(page, EN_312, 30)
  const retry = boxes(page).nth(1).getByRole('button', { name: 'Retry' })
  await expect(retry).toBeVisible({ timeout: 20_000 })
  failing.delete(second)
  await retry.evaluate(button => {
    const { top, height } = button.getBoundingClientRect()
    scrollBy({ top: top + height / 2 - innerHeight + 40, behavior: 'instant' })
  })
  await page.mouse.move(100, 300)
  await page.mouse.move(720, 300)
  await expect.poll(() => barsShown(page), 'over the picture').toEqual([false, false])
  const box = (await retry.boundingBox())!
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2]
  expect(y, 'under where the bottom bar comes back').toBeGreaterThan(900 - (await bottomBar(page).boundingBox())!.height)
  // A bar already moving off screen can still receive this move and come straight back over Retry.
  await expect.poll(() => retry.evaluate((button, { x, y }) => button.contains(document.elementFromPoint(x, y)), { x, y }), 'Retry receives the move').toBe(true)
  await page.mouse.move(x, y)
  await page.waitForTimeout(500)
  expect(await barsShown(page), 'still away with the mouse on Retry').toEqual([false, false])
  const asked = tries.get(second)!
  await page.mouse.click(x, y)
  await expect.poll(() => boxes(page).nth(1).locator('img').evaluate(image => (image as HTMLImageElement).naturalWidth), 'Retry loads it').toBeGreaterThan(0)
  expect(tries.get(second), 'asked once more').toBe(asked + 1)
})

test('after Next by a click the bars still go scrolling down, the heading focused, and a bar comes back for a control the keyboard reaches', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await madeChapter312(page)
  await openChapter(page, EN_312, 30)
  await bottomBar(page).getByRole('link', { name: /Next chapter/ }).click()
  await expect(page).toHaveURL(reader(EN_313))
  await expect(boxes(page)).toHaveCount(146, { timeout: 30_000 })
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused()
  await page.mouse.move(700, 450)
  await page.mouse.wheel(0, 3_000)
  await expect.poll(async () => [await shown(topBar(page)), await shown(bottomBar(page))], 'scrolling down').toEqual([false, false])
  await page.keyboard.press('Tab')
  await expect(topBar(page).getByRole('link', { name: 'Omniscient Reader' })).toBeFocused()
  await expect.poll(() => shown(topBar(page)), 'the bar the keyboard reached').toBe(true)
})

test('after Next by a click a wheel down with the mouse still on Next keeps the bars, as before the change of chapter', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await madeChapter312(page)
  await openChapter(page, EN_312, 30)
  const next = bottomBar(page).getByRole('link', { name: /Next chapter/ })
  await expect(next).toHaveAttribute('href', `/read/${BOOK}/${EN_313}`, { timeout: 30_000 })
  const box = (await next.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  const wheelDown = async (why: string) => {
    const from = await page.evaluate(() => scrollY)
    await page.mouse.wheel(0, 600)
    await expect.poll(() => page.evaluate(() => scrollY), why).toBeGreaterThan(from + 300)
    await page.waitForTimeout(300)
    expect(await barsShown(page), why).toEqual([true, true])
  }
  await wheelDown('the control: before the change of chapter')
  await page.mouse.down()
  await page.mouse.up()
  await expect(page).toHaveURL(reader(EN_313))
  await expect(boxes(page)).toHaveCount(146, { timeout: 30_000 })
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused()
  await wheelDown('after it, the mouse still on Next')
})

test('a read ahead that finishes on the next chapter’s first draw fills its strip without another request', async ({ page }) => {
  await madeChapter312(page)
  await openChapter(page, EN_312, 30)
  await page.evaluate(next => {
    Object.assign(window, {
      holdReadAhead: async (uri: string) => {
        if (uri !== next) return
        const root = document.documentElement
        root.dataset.ahead = 'held'
        await new Promise<void>(resolve => {
          const observer = new MutationObserver(() => {
            if (!location.pathname.endsWith('/' + next) || !document.querySelector('.waiting')) return
            observer.disconnect()
            root.dataset.ahead = 'delivered'
            resolve()
          })
          observer.observe(document.body, { childList: true, subtree: true })
        })
      },
    })
  }, EN_313)
  await readTo(page, 95)
  await expect(page.locator('html')).toHaveAttribute('data-ahead', 'held')
  await page.locator('.end .card').click()
  await expect(page).toHaveURL(reader(EN_313))
  await expect(page.locator('html')).toHaveAttribute('data-ahead', 'delivered')
  await expect(boxes(page)).toHaveCount(146)
  expect((await relayed(page)).filter(url => url.includes('episode_no=315'))).toHaveLength(2)
})

test('the next chapter\'s card clicked, a wheel down with the mouse now over that chapter\'s picture hides the bars', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await madeChapter312(page)
  await openChapter(page, EN_312, 30)
  await expect(bottomBar(page).getByRole('link', { name: /Next chapter/ })).toHaveAttribute('href', `/read/${BOOK}/${EN_313}`, { timeout: 30_000 })
  const card = page.locator('.end .card')
  await card.scrollIntoViewIfNeeded()
  const box = (await card.boundingBox())!
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2]
  await page.mouse.move(x, y)
  await expect.poll(() => barsShown(page), 'on the card, off the picture').toEqual([true, true])
  await page.mouse.down()
  await page.mouse.up()
  await expect(page).toHaveURL(reader(EN_313))
  await expect(boxes(page)).toHaveCount(146, { timeout: 30_000 })
  expect(await page.evaluate(([x, y]) => Boolean(document.elementFromPoint(x!, y!)?.closest('ol.strip')), [x, y]), 'the mouse now over its picture').toBe(true)
  await page.mouse.wheel(0, 600)
  await expect.poll(() => barsShown(page), 'a wheel down').toEqual([false, false])
})

test('the focus goes to the heading on every change of chapter, back to the one first opened too', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await madeChapter312(page)
  await openChapter(page, EN_312, 30)
  const heading = page.getByRole('heading', { level: 1 })
  await expect(heading, 'not on the first draw').not.toBeFocused()
  await bottomBar(page).getByRole('link', { name: /Next chapter/ }).click()
  await expect(page).toHaveURL(reader(EN_313))
  await expect(heading).toBeFocused()
  await bottomBar(page).getByRole('link', { name: /Previous chapter/ }).click()
  await expect(page).toHaveURL(reader(EN_312))
  await expect(heading).toContainText('Ch 312')
  await expect(heading, 'back to the first').toBeFocused()
})

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })

  test('a tap on the strip shows and hides the bars, and scrolling down hides them', async ({ page }) => {
    await madeChapter312(page)
    await openChapter(page, EN_312, 30)
    expect([await shown(topBar(page)), await shown(bottomBar(page))]).toEqual([true, true])
    await page.tap('ol.strip', { position: { x: 200, y: 400 } })
    await expect.poll(async () => [await shown(topBar(page)), await shown(bottomBar(page))], 'a tap hides them').toEqual([false, false])
    await page.tap('ol.strip', { position: { x: 200, y: 400 } })
    await expect.poll(async () => [await shown(topBar(page)), await shown(bottomBar(page))], 'another shows them').toEqual([true, true])
    await page.evaluate(() => scrollBy(0, 2_000))
    await expect.poll(async () => [await shown(topBar(page)), await shown(bottomBar(page))], 'scrolling down').toEqual([false, false])
    await expect(topBar(page).getByRole('link', { name: 'Omniscient Reader' }), 'the book\'s link, an arrow').toBeAttached()
    await expect(topBar(page).locator('.out'), 'no Read on WEBTOON in the bar').toHaveCount(0)
  })

  test('the bottom bar is tabs of an icon over one word, Previous at the start and Next at the end, each at least 44 px and named in full', async ({ page }) => {
    await madeChapter312(page)
    await openChapter(page, EN_312, 30)
    const tabs = bottomBar(page).getByRole('link')
    await expect(tabs).toHaveCount(2)
    const [previous, next] = await tabs.all()
    // the words drawn, past those a screen reader alone reads, each kept in a box of 1 px
    const drawn = (tab: typeof previous) => tab!.evaluate(tab => [...tab.querySelectorAll('span')].filter(span => !span.childElementCount && span.getBoundingClientRect().width > 1).map(span => span.textContent))
    expect(await Promise.all([drawn(previous), drawn(next)]), 'one word each').toEqual([['Previous'], ['Next']])
    await expect(previous!).toHaveAccessibleName('Previous chapter Special')
    await expect(next!).toHaveAccessibleName('Next chapter Ch 313')
    const [start, end] = await Promise.all([previous!.boundingBox(), next!.boundingBox()])
    expect(start!.x, 'Previous at the start').toBeLessThan(16)
    expect(end!.x + end!.width, 'Next at the end').toBeGreaterThan(390 - 16)
    for (const tab of [previous!, next!]) {
      const box = (await tab.boundingBox())!
      expect(Math.min(box.width, box.height), 'a target of 44 px').toBeGreaterThanOrEqual(44)
      expect(await tab.evaluate(tab => getComputedStyle(tab).borderTopStyle), 'borderless').toBe('none')
      expect(await tab.evaluate(tab => {
        const word = [...tab.querySelectorAll('span')].find(span => !span.childElementCount && span.getBoundingClientRect().width > 1)!
        return tab.querySelector('svg')!.getBoundingClientRect().bottom <= word.getBoundingClientRect().top
      }), 'its icon over its word').toBe(true)
    }
  })
})

test.describe('with a mouse and a touch screen', () => {
  test.use({ viewport: { width: 1440, height: 900 }, hasTouch: true })

  test('a touch scrolling down hides the bars as it did, wherever the mouse was left', async ({ page }) => {
    await madeChapter312(page)
    await openChapter(page, EN_312, 30)
    await page.mouse.move(100, 450)
    await page.mouse.wheel(0, 400)
    await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(200)
    await page.waitForTimeout(300)
    expect(await barsShown(page), 'the control: a wheel down in the margin keeps them').toEqual([true, true])
    // page.touchscreen has only a whole tap, so the swipe goes through Chrome's own input
    const touch = await page.context().newCDPSession(page)
    const at = (type: 'touchStart' | 'touchMove' | 'touchEnd', y = 0) => touch.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: 100, y }] })
    await at('touchStart', 600)
    for (let step = 1; step <= 10; step++) await at('touchMove', 600 - step * 30)
    await at('touchEnd')
    await expect.poll(() => barsShown(page), 'a touch scrolling down in the margin').toEqual([false, false])
  })
})

test('by keyboard: the page keys scroll the strip, each control is reached in order with its ring, a bar reached comes back, and after Previous the focus is on the new chapter\'s heading', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await answerWebtoon(page, { [built('en', 2154, 314)]: { status: 200, body: madePage(2154, 314, 30) } })
  await openChapter(page, EN_313, 146)
  // The pictures can arrive before AniList names the book. Until then the second Tab reaches Search.
  await expect(topBar(page).getByRole('link', { name: 'Omniscient Reader' })).toBeVisible({ timeout: 30_000 })
  await rowsAnswered(page, EN_312)
  await page.keyboard.press('Tab')
  await expect(topBar(page).getByRole('link', { name: 'stub', exact: true })).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(topBar(page).getByRole('link', { name: 'Omniscient Reader' })).toBeFocused()
  expect(await page.evaluate(() => [getComputedStyle(document.activeElement!).outlineStyle, getComputedStyle(document.activeElement!).outlineWidth]), 'its ring').toEqual(['solid', '2px'])
  // Chromium can report the final offset before it finishes the keyboard scroll.
  // A second PageDown in that gap can leave the strip at the first offset.
  for (let step = 0; step < 2; step++) {
    const movement = await page.evaluateHandle(() => {
      const from = scrollY
      const result = { distance: 0 }
      document.addEventListener('scrollend', () => { result.distance = scrollY - from }, { once: true })
      return result
    })
    await page.keyboard.press('PageDown')
    await expect.poll(() => movement.evaluate(result => result.distance), `PageDown ${step + 1} scrolls the strip`).toBeGreaterThan(500)
    await movement.dispose()
  }
  await expect.poll(() => shown(bottomBar(page)), 'the bars go').toBe(false)
  for (const control of ['input[type="text"]', '.picture', '.list-link', '.calendar-link', 'a[href="/settings"]']) {
    await page.keyboard.press('Tab')
    await expect(topBar(page).locator(control)).toBeFocused()
  }
  const previous = bottomBar(page).getByRole('link', { name: /Previous chapter/ })
  const order: string[] = []
  for (let step = 0; step < 40 && !await previous.evaluate(link => link === document.activeElement); step++) {
    await page.keyboard.press('Tab')
    order.push(await page.evaluate(() => document.activeElement?.closest('[data-discussion]') ? 'comments'
      : document.activeElement?.closest('.bar, .end, .tracking, ol')?.className.split(' ').find(name => !name.startsWith('css-')) ?? ''))
  }
  await expect(previous, 'the bottom bar, reached by Tab').toBeFocused()
  expect([...new Set(order)], 'the end, the book\'s tracking row, comments, then the bottom bar').toEqual(['end', 'tracking', 'comments', 'bar'])
  await expect.poll(() => shown(bottomBar(page)), 'a bar reached comes back').toBe(true)
  const tools = [...readerTools(bottomBar(page)), showSidebar(page)]
  for (const control of tools) {
    await page.keyboard.press('Tab')
    await expect(control).toBeFocused()
  }
  for (let step = 0; step < tools.length; step++) await page.keyboard.press('Shift+Tab')
  await expect(previous).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(reader(EN_312))
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused()
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Ch 312')
})

test('a page key scrolling down hides the bars wherever the mouse rests, the focus on the page\'s body too', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await madeChapter312(page)
  await openChapter(page, EN_312, 30)
  await page.mouse.move(100, 450)
  await page.mouse.wheel(0, 600)
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(300)
  await page.waitForTimeout(300)
  expect(await barsShown(page), 'the control: a wheel down with the mouse in the margin keeps them').toEqual([true, true])
  expect(await page.evaluate(() => document.activeElement === document.body), 'the focus on the body').toBe(true)
  await page.keyboard.press('PageDown')
  await expect.poll(() => barsShown(page), 'PageDown').toEqual([false, false])
})

const chaptersControl = (page: Page) => bottomBar(page).getByRole('button', { name: /^(Chapters|الفصول)$/ })
const panel = (page: Page) => page.getByRole('dialog', { name: /^(Chapters|الفصول)$/ })
/** The panel's row of the chapter read, as a screen reader hears it. */
const reading = (page: Page) => panel(page).locator('.chapter > a.open[aria-current="page"]')
/** Waits for the rows of every WEBTOON edition, past Naver Webtoon's, which answers first. */
const rowsAnswered = (page: Page, previous: string) =>
  expect(bottomBar(page).getByRole('link', { name: /Previous chapter/ })).toHaveAttribute('href', `/read/${BOOK}/${previous}`, { timeout: 30_000 })
const BOOK_ROWS = ['Ch 319', 'Ch 318', 'Ch 317', 'Ch 316', 'Ch 315', 'Ch 314', 'Ch 313', 'Ch 312', 'Special', 'Ch 311', 'Ch 308', 'Ch 307']

test('at 1440 px Chapters opens over the edge of the centred strip, between the bars, the chapter read marked, in sight and focused; a row opens its chapter in this tab, episodes opening in a new tab or not, and closes it', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.addInitScript(() => localStorage.setItem('stub.episodes.open-in-new-tab', 'on'))
  await madeChapter312(page)
  await openChapter(page, EN_313, 146)
  await rowsAnswered(page, EN_312)
  await readTo(page, 40)
  await page.mouse.click(400, 450)
  await expect.poll(() => shown(bottomBar(page)), 'a click on the strip brings the bars back').toBe(true)
  await expect(chaptersControl(page)).toHaveAttribute('aria-expanded', 'false')
  const original = await strip(page).boundingBox()
  await chaptersControl(page).click()
  await expect(chaptersControl(page)).toHaveAttribute('aria-expanded', 'true')
  await expect(panel(page).locator('.chapter .label'), 'the list the book\'s page draws, on the page holding 313').toHaveText(BOOK_ROWS)
  await expect(panel(page).getByRole('heading', { level: 2 })).toHaveText('Chapters')
  await expect(panel(page), 'the desktop panel leaves the other controls available').not.toHaveAttribute('aria-modal', /./)
  await expect(reading(page)).toHaveCount(1)
  await expect(reading(page)).toHaveAttribute('aria-label', 'Ch 313, (S2) Ep. 313 - Chapter 51, Colossal Story (2)')
  await expect(reading(page), 'the focus on it').toBeFocused()
  const [box, row, heading, column, top, bottom] = await Promise.all([
    panel(page), reading(page), panel(page).locator('.heading'), strip(page), topBar(page), bottomBar(page),
  ].map(part => part.boundingBox()))
  expect([row!.y >= heading!.y + heading!.height, row!.y + row!.height <= box!.y + box!.height], 'in sight, under the panel\'s heading').toEqual([true, true])
  expect([Math.abs(box!.y - top!.y - top!.height) <= 1, Math.abs(box!.y + box!.height - bottom!.y) <= 1], 'between the two bars').toEqual([true, true])
  expect(box!.x + box!.width, 'at the end side').toBe(await page.evaluate(() => document.documentElement.clientWidth))
  expect(column, 'opening the panel keeps the picture in place').toEqual(original)
  expect([box!.width, column!.width]).toEqual([500, 800])
  expect(column!.x + column!.width, 'the list covers the edge').toBeGreaterThan(box!.x)
  await expect(place(page), 'where the reader was').toHaveText('40%')
  expect(await overflowX(page)).toBe(0)
  await page.mouse.move(400, 450)
  await page.mouse.wheel(0, 3_000)
  await page.waitForTimeout(500)
  expect([await shown(topBar(page)), await shown(bottomBar(page))], 'the bars stay while it is open').toEqual([true, true])

  await expect(panel(page).locator('.chapter a[href^="/read/"]'), 'the reader\'s own links').not.toHaveCount(0)
  await expect(panel(page).locator('.chapter a[href^="/read/"][target]'), 'none opening a new tab').toHaveCount(0)
  await panel(page).locator('.chapter').nth(7).locator('a.open').click({ position: { x: 4, y: 4 } })
  await expect(page).toHaveURL(reader(EN_312))
  expect(page.context().pages(), 'in this tab').toHaveLength(1)
  await expect(panel(page), 'closed').toHaveCount(0)
  await expect(boxes(page)).toHaveCount(30, { timeout: 30_000 })
  await expect(page.getByRole('heading', { level: 1 }), 'the focus on the new chapter, as after Next').toBeFocused()
  await page.goBack()
  await expect(page, 'a step of history').toHaveURL(reader(EN_313))
})

test('the chapter panel closes on Escape, its close button and a click on the chapter read, which stays where it was with no step of history, the focus back on Chapters, and the arrows inside it open no chapter', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await openChapter(page, EN_313, 146)
  await rowsAnswered(page, EN_312)
  await chaptersControl(page).click()
  await expect(reading(page)).toBeFocused()
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('ArrowRight')
  await page.waitForTimeout(500)
  expect(page.url(), 'no chapter opened from inside the panel').toBe(reader(EN_313))
  await page.keyboard.press('Escape')
  await expect(panel(page)).toHaveCount(0)
  await expect(chaptersControl(page)).toBeFocused()
  await expect(chaptersControl(page)).toHaveAttribute('aria-expanded', 'false')

  await chaptersControl(page).click()
  await panel(page).getByRole('button', { name: 'Close' }).click()
  await expect(panel(page)).toHaveCount(0)
  await expect(chaptersControl(page)).toBeFocused()

  await readTo(page, 40)
  await page.mouse.click(400, 450)
  await expect.poll(() => shown(bottomBar(page))).toBe(true)
  await chaptersControl(page).click()
  const [steps, first] = [await page.evaluate(() => history.length), await topPicture(page)]
  await reading(page).click({ position: { x: 4, y: 4 } })
  await expect(panel(page)).toHaveCount(0)
  expect(page.url(), 'the chapter read stays').toBe(reader(EN_313))
  await expect(chaptersControl(page)).toBeFocused()
  await page.waitForTimeout(500)
  expect(await page.evaluate(() => history.length), 'no step of history').toBe(steps)
  expect(await topPicture(page), 'the same picture at the screen\'s top').toBe(first)
  await expect(place(page), 'where the reader was').toHaveText('40%')
})

for (const [width, height] of [[390, 844], [360, 740]] as const) {
  test(`at ${width} px Chapters is the second tab and opens a sheet over two thirds of the screen above a flat scrim, the chapter read in sight, nothing sideways; the scrim closes it`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await openChapter(page, EN_313, 146)
    await rowsAnswered(page, EN_312)
    const tab = (await chaptersControl(page).boundingBox())!
    const [previousTab, languageTab] = await Promise.all([bottomBar(page).locator('a.step:not(.next)').boundingBox(), bottomBar(page).locator('.tools > .language').boundingBox()])
    expect([tab.x >= previousTab!.x + previousTab!.width, tab.x + tab.width <= languageTab!.x], 'the second tab, after Previous, before the language').toEqual([true, true])
    expect(Math.min(tab.width, tab.height), 'a target of 44 px').toBeGreaterThanOrEqual(44)
    await chaptersControl(page).click()
    await expect(reading(page)).toBeFocused()
    await expect(panel(page).locator('.chapter .label')).toHaveText(BOOK_ROWS)
    const sheet = (await panel(page).boundingBox())!
    expect([sheet.x, sheet.width, Math.round(sheet.y + sheet.height)], 'from the bottom, the screen\'s width').toEqual([0, width, height])
    expect(Math.abs(sheet.height - height * 0.66), 'about two thirds of the screen').toBeLessThan(2)
    const scrim = page.locator('.scrim')
    expect(await scrim.evaluate(scrim => [getComputedStyle(scrim).backgroundColor, getComputedStyle(scrim).backdropFilter])).toEqual(['rgba(0, 0, 0, 0.6)', 'none'])
    const [row, heading] = await Promise.all([reading(page).boundingBox(), panel(page).locator('.heading').boundingBox()])
    expect([row!.y >= heading!.y + heading!.height, row!.y + row!.height <= height], 'in sight').toEqual([true, true])
    expect(await overflowX(page)).toBe(0)
    await page.mouse.click(width / 2, 80)
    await expect(panel(page)).toHaveCount(0)
    await expect(chaptersControl(page)).toBeFocused()
  })
}

/** Whether a screen reader finds a link named by `name` on the page, as Chromium's accessibility tree holds it. */
const heard = async (page: Page, name: RegExp) => {
  const session = await page.context().newCDPSession(page)
  const { nodes } = await session.send('Accessibility.getFullAXTree')
  await session.detach()
  return nodes.some(node => !node.ignored && node.role?.value === 'link' && name.test(String(node.name?.value ?? '')))
}

test('at 390 px the chapter sheet is modal: Tab and Shift+Tab stay in it, the page under its scrim can be neither focused nor heard, and once it closes it can again', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await madeChapter312(page)
  await openChapter(page, EN_312, 30)
  const next = bottomBar(page).locator('a.step.next')
  await expect(next).toHaveAttribute('href', `/read/${BOOK}/${EN_313}`, { timeout: 30_000 })
  expect(await heard(page, /^Next chapter/), 'the control: Next, heard before').toBe(true)
  await chaptersControl(page).click()
  await expect(reading(page)).toBeFocused()
  await expect(panel(page)).toHaveAttribute('aria-modal', 'true')
  const inSheet = () => page.evaluate(() => Boolean(document.activeElement?.closest('[role="dialog"]')))
  const controls = 'a[href], button:not([disabled]), input'
  await panel(page).evaluate((dialog, controls) => [...dialog.querySelectorAll<HTMLElement>(controls)].at(-1)!.focus(), controls)
  // the focus goes round through a guard at the sheet's end, which hands it on a frame later
  await page.keyboard.press('Tab')
  await expect.poll(inSheet, 'Tab from its last control').toBe(true)
  await panel(page).evaluate((dialog, controls) => dialog.querySelector<HTMLElement>(controls)!.focus(), controls)
  await page.keyboard.press('Shift+Tab')
  await expect.poll(inSheet, 'Shift+Tab from its first').toBe(true)
  for (let step = 0; step < 40; step++) {
    await page.keyboard.press('Tab')
    await expect.poll(inSheet, `Tab ${step + 1}`).toBe(true)
  }
  expect(await next.evaluate(link => { link.focus(); return document.activeElement === link }), 'Next, under the scrim, takes no focus').toBe(false)
  expect(await heard(page, /^Next chapter/), 'nor is heard').toBe(false)
  await page.keyboard.press('Escape')
  await expect(panel(page)).toHaveCount(0)
  await expect(chaptersControl(page), 'the focus back on Chapters').toBeFocused()
  expect(await heard(page, /^Next chapter/), 'Next heard again').toBe(true)
  await next.focus()
  await expect(next).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page, 'and pressed').toHaveURL(reader(EN_313))
})

for (const move of [false, true]) {
  test(`a late chapter list ${move ? 'leaves the chosen control focused' : 'focuses the chapter being read'}`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.addInitScript(() => Object.assign(window, { specWebtoonLists: { held: true } }))
    await openChapter(page, EN_313, 146)
    await chaptersControl(page).click()
    const dialog = panel(page)
    await expect(dialog.locator('.close')).toBeFocused()
    await expect(reading(page)).toHaveCount(0)
    const layout = dialog.locator('.views button').last()
    if (move) {
      await page.keyboard.press('Shift+Tab')
      await expect(layout).toBeFocused()
    }
    await page.evaluate(() => Object.assign((window as unknown as { specWebtoonLists: object }).specWebtoonLists, { held: false }))
    await expect(reading(page)).toBeVisible()
    // Focus can still move in the effect after the new row is painted.
    if (move) await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => setTimeout(resolve, 0))))
    await expect(move ? layout : reading(page)).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(chaptersControl(page)).toBeFocused()
  })
}

test('the chapter keeps focus when a second edition joins the list', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.addInitScript(() => Object.assign(window, { specWebtoonLists: { holdNaver: true } }))
  await openChapter(page, EN_313, 146)
  await rowsAnswered(page, EN_312)
  await chaptersControl(page).click()
  await expect(reading(page)).toBeFocused()
  const korean = panel(page).locator('.chapter:has(.open[aria-current]) a.platform[href*="naver:"]')
  await expect(korean).toHaveCount(0)
  await page.evaluate(() => Object.assign((window as unknown as { specWebtoonLists: object }).specWebtoonLists, { holdNaver: false }))
  await expect(korean).toHaveCount(1)
  await expect(reading(page)).toBeFocused()
})

test('at 390 px the focus is back on Chapters each time the sheet closes, one close after another: Escape, Enter on its close button, Escape again, a click on its close button', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await openChapter(page, EN_313, 146)
  await expect(chaptersControl(page)).toBeVisible({ timeout: 30_000 })
  for (const how of ['Escape', 'Enter on its close button', 'Escape again', 'a click on its close button']) {
    await chaptersControl(page).click()
    await expect(reading(page)).toBeFocused()
    const close = panel(page).locator('.close')
    if (how.startsWith('Escape')) await page.keyboard.press('Escape')
    else if (how.startsWith('Enter')) {
      await close.focus()
      await page.keyboard.press('Enter')
    } else await close.click()
    await expect(panel(page)).toHaveCount(0)
    await expect(chaptersControl(page), how).toBeFocused()
  }
})

const languageControl = (page: Page, name: string) => bottomBar(page).getByRole('button', { name: `Language: ${name}` })
const MENU_313 = ['English', 'Korean', 'Spanish', 'French', 'Indonesian', 'Thai', 'Chinese']

for (const [width, height] of [[1440, 900], [390, 844]] as const) {
  test(`at ${width} px the language control shows the edition read by its two letters, and opens above it a menu naming in full each edition of the chapter the reader opens, the one read checked and focused, including Naver Webtoon's Korean`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await openChapter(page, EN_313, 146)
    await rowsAnswered(page, EN_312)
    const control = languageControl(page, 'English')
    await expect(control).toHaveText('EN', { useInnerText: true })
    await expect(control, 'its name holding the letters it draws').toHaveAccessibleName('Language: English (EN)')
    await expect(control).toHaveAttribute('title', 'Language: English (EN)')
    await expect(control).toHaveAttribute('aria-haspopup', 'menu')
    await expect(control).toHaveAttribute('aria-expanded', 'false')
    await control.click()
    const menu = page.getByRole('menu')
    const items = menu.getByRole('menuitemradio')
    await expect(items).toHaveCount(MENU_313.length)
    for (const [index, name] of MENU_313.entries()) await expect(items.nth(index)).toHaveAccessibleName(name)
    await expect(items.nth(1), 'its two letters drawn at its end').toHaveText('KoreanKO')
    expect(await items.evaluateAll(items => items.map(item => item.getAttribute('aria-checked'))), 'English checked').toEqual(MENU_313.map(name => String(name === 'English')))
    await expect(items.first(), 'the focus on it').toBeFocused()
    await page.mouse.move(1, 1)
    await expect(control, 'lit while its menu is open').toHaveCSS('background-color', 'rgba(255, 255, 255, 0.14)')
    const [box, button] = await Promise.all([menu.boundingBox(), control.boundingBox()])
    expect(box!.y + box!.height, 'above the control').toBeLessThanOrEqual(button!.y)
    expect([box!.x >= 0, box!.x + box!.width <= width], 'inside the screen').toEqual([true, true])
    expect(await overflowX(page)).toBe(0)
    await page.keyboard.press('ArrowDown')
    await expect(items.nth(1), 'the arrows move along the menu').toBeFocused()
    await page.keyboard.press('ArrowRight')
    await page.keyboard.press('ArrowLeft')
    await page.waitForTimeout(500)
    expect(page.url(), 'and open no chapter').toBe(reader(EN_313))
    await page.keyboard.press('Escape')
    await expect(menu).toHaveCount(0)
    await expect(control).toBeFocused()
    await expect(control, 'and no more once it closes').not.toHaveCSS('background-color', 'rgba(255, 255, 255, 0.14)')
  })
}

test('picking a language opens that edition\'s chapter at the same place by picture, in place of the chapter in history, so Back leaves the chapter', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto(`${origin}/title/${BOOK}`)
  const row = page.locator('[data-chapters] .chapter').nth(6)
  await expect(row.locator('a.open')).toHaveAttribute('href', `/read/${BOOK}/${EN_313}`, { timeout: 30_000 })
  await row.locator('a.open').click({ position: { x: 4, y: 4 } })
  await expect(boxes(page)).toHaveCount(146, { timeout: 30_000 })
  await rowsAnswered(page, EN_312)
  await readTo(page, 40)
  await page.mouse.click(720, 450)
  await expect.poll(() => shown(bottomBar(page))).toBe(true)
  await languageControl(page, 'English').click()
  await page.getByRole('menuitemradio', { name: 'Thai' }).click()
  await expect(page).toHaveURL(reader('webtoon:th.2106-315'))
  await expect(boxes(page), 'Thai\'s 187 pictures').toHaveCount(187, { timeout: 30_000 })
  await expect(place(page), 'the same place by picture, though Thai has 187 pictures to English\'s 146').toHaveText(/^(39|40|41)%$/)
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Ch 313')
  await expect(languageControl(page, 'Thai'), 'the focus back on the control, which says Thai').toBeFocused()
  await expect(languageControl(page, 'Thai')).toHaveText('TH', { useInnerText: true })
  await expect(languageControl(page, 'Thai')).toHaveAccessibleName('Language: Thai (TH)')
  await page.goBack()
  await expect(page, 'Back leaves the chapter').toHaveURL(new RegExp(`/title/ag:\\([^/]*anilist:119257`))
})

test('where no other edition has the chapter, the language control is drawn and cannot open, disabled for a screen reader', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  // the afterword, a special English alone lists
  await answerWebtoon(page, { [built('en', 2154, 313)]: { status: 200, body: madePage(2154, 313, 12) } })
  await openChapter(page, 'webtoon:en.2154-313', 12)
  await expect(bottomBar(page).getByRole('link', { name: /Next chapter/ })).toHaveAttribute('href', `/read/${BOOK}/${EN_312}`, { timeout: 30_000 })
  const control = bottomBar(page).getByRole('button', { name: 'Language: English (EN)', disabled: true })
  await expect(control).toHaveText('EN', { useInnerText: true })
  await expect(control).not.toHaveAttribute('aria-haspopup', /./)
  await expect(control).not.toHaveAttribute('aria-expanded', /./)
  await control.click({ force: true })
  await page.keyboard.press('ArrowDown')
  await page.waitForTimeout(500)
  await expect(page.getByRole('menu'), 'no menu').toHaveCount(0)
  await openChapter(page, EN_313, 146)
  await expect(bottomBar(page).getByRole('button', { name: 'Language: English', disabled: false }), 'the control: one with seven editions').toHaveAttribute('aria-haspopup', 'menu', { timeout: 30_000 })
})

test('the right arrow opens the next chapter and the left the previous one, never with a modifier held, and right to left they swap, as the chevrons do', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await madeChapter312(page)
  await openChapter(page, EN_312, 30)
  await expect(bottomBar(page).getByRole('link', { name: /Next chapter/ })).toHaveAttribute('href', `/read/${BOOK}/${EN_313}`, { timeout: 30_000 })
  for (const held of ['Shift', 'Control', 'Meta']) await page.keyboard.press(`${held}+ArrowRight`)
  await page.waitForTimeout(500)
  expect(page.url(), 'a modifier held, nothing').toBe(reader(EN_312))
  await page.keyboard.press('ArrowRight')
  await expect(page).toHaveURL(reader(EN_313))
  await expect(boxes(page)).toHaveCount(146, { timeout: 30_000 })
  await expect(page.getByRole('heading', { level: 1 }), 'the focus on its heading, as after Next').toBeFocused()
  await page.keyboard.press('ArrowLeft')
  await expect(page).toHaveURL(reader(EN_312))
  await page.goBack()
  await expect(page, 'each a step of history, as a click on Next and Previous').toHaveURL(reader(EN_313))

  await page.evaluate(() => localStorage.setItem('stub.language', 'ar'))
  await openChapter(page, EN_312, 30)
  expect(await page.evaluate(() => document.documentElement.dir)).toBe('rtl')
  await expect(bottomBar(page).getByRole('link')).toHaveCount(2, { timeout: 30_000 })
  await page.keyboard.press('ArrowRight')
  await expect(page, 'right to left, the right arrow opens Previous, the special').toHaveURL(reader('webtoon:en.2154-313'))
  await page.goBack()
  await expect(page).toHaveURL(reader(EN_312))
  await page.keyboard.press('ArrowLeft')
  await expect(page, 'and the left arrow at Next').toHaveURL(reader(EN_313))
})

test('at 360 px nothing scrolls sideways: the bars, the strip, the end, the caught-up end and a line', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 })
  await madeChapter312(page)
  await openChapter(page, EN_312, 30)
  await expect(bottomBar(page).getByRole('link'), 'the bars, and the end with them').toHaveCount(2)
  expect(await overflowX(page), 'the top').toBe(0)
  await page.evaluate(() => scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }))
  expect(await overflowX(page), 'the end').toBe(0)
  const [previous, card] = await Promise.all([page.locator('.end .next-row > .step').boundingBox(), page.locator('.end .card').boundingBox()])
  expect(card!.x + card!.width, 'the card inside the screen').toBeLessThanOrEqual(360)
  expect(previous!.width, 'Previous beside it').toBeGreaterThan(0)
  await openChapter(page, 'webtoon:de.2582-309', 105)
  await expectOtherEditions(page)
  await page.evaluate(() => scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }))
  expect(await overflowX(page), 'the caught-up end').toBe(0)
  await page.goto(reader('webtoon:en.2154-317'))
  await expect(line(page)).toBeVisible({ timeout: 30_000 })
  expect(await overflowX(page), 'a line').toBe(0)
  for (const control of await page.locator('.bar a, .bar button').all()) {
    const box = await control.boundingBox()
    if (box) expect(Math.min(box.width, box.height), 'a target of 44 px').toBeGreaterThanOrEqual(44)
  }
})

test('the place is kept across a change of width, 360 to 640 px and back', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 })
  await openChapter(page, EN_313, 146)
  await readTo(page, 40)
  const first = await page.evaluate(() => [...document.querySelectorAll('ol.strip > li')].findIndex(box => box.getBoundingClientRect().bottom > 0))
  await page.setViewportSize({ width: 640, height: 740 })
  await expect.poll(() => page.evaluate(() => [...document.querySelectorAll('ol.strip > li')].findIndex(box => box.getBoundingClientRect().bottom > 0)), 'the same picture at the top').toBe(first)
  await expect(place(page), 'the same place, by picture at any width').toHaveText('40%')
  await page.setViewportSize({ width: 360, height: 740 })
  await expect.poll(() => page.evaluate(() => [...document.querySelectorAll('ol.strip > li')].findIndex(box => box.getBoundingClientRect().bottom > 0)), 'and back').toBe(first)
  await expect(place(page)).toHaveText('40%')
})

const widthControl = (page: Page) => bottomBar(page).getByRole('button', { name: /^Width: / })
/** The first picture whose box reaches under the screen's top. */
const topPicture = (page: Page) => page.evaluate(() => [...document.querySelectorAll('ol.strip > li')].findIndex(box => box.getBoundingClientRect().bottom > 0))
const stripWide = (page: Page) => strip(page).evaluate(strip => strip.getBoundingClientRect().width)

test('the Width control opens above it a menu of three steps under its heading, the one in use checked; each draws the strip at its width with the place kept, and the one picked is kept across a reload', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await openChapter(page, EN_313, 146)
  await rowsAnswered(page, EN_312)
  await readTo(page, 40)
  await page.mouse.click(720, 450)
  await expect.poll(() => shown(bottomBar(page))).toBe(true)
  const first = await topPicture(page)
  const window = await page.evaluate(() => document.documentElement.clientWidth)
  const control = widthControl(page)
  await expect(control).toHaveText('Width')
  await expect(control).toHaveAttribute('aria-haspopup', 'menu')
  expect(await stripWide(page), 'the chapter\'s own width').toBe(800)
  let checked = 'Chapter width'
  for (const [step, wide] of [['Narrow', 600], ['Full width', window], ['Chapter width', 800]] as const) {
    await expect(control, 'named by the step in use').toHaveAccessibleName(`Width: ${checked}`)
    await control.click()
    const menu = page.getByRole('menu')
    await expect(menu.locator('.head'), 'under its heading').toHaveText('Width')
    const items = menu.getByRole('menuitemradio')
    await expect(items).toHaveText(['Narrow', 'Chapter width', 'Full width'])
    await expect(menu.getByRole('menuitemradio', { checked: true }), 'the one in use checked').toHaveAccessibleName(checked)
    await expect(menu.getByRole('menuitemradio', { checked: true }), 'and focused').toBeFocused()
    const [box, button] = await Promise.all([menu.boundingBox(), control.boundingBox()])
    expect(box!.y + box!.height, 'above the control').toBeLessThanOrEqual(button!.y)
    await menu.getByRole('menuitemradio', { name: step }).click()
    await expect(menu).toHaveCount(0)
    await expect.poll(() => stripWide(page), step).toBe(wide)
    await expect.poll(() => topPicture(page), `${step}: the same picture at the screen's top`).toBe(first)
    await expect(place(page), `${step}: the same place, by picture at any width`).toHaveText('40%')
    await expect(control, 'the focus back on the control').toBeFocused()
    expect(await overflowX(page)).toBe(0)
    checked = step
  }
  expect(await page.evaluate(() => localStorage.getItem('stub.reader.width')), 'the chapter\'s width keeps nothing').toBe(null)
  await control.click()
  await page.getByRole('menuitemradio', { name: 'Full width' }).click()
  await page.reload()
  await expect(boxes(page)).toHaveCount(146, { timeout: 30_000 })
  await rowsAnswered(page, EN_312)
  await expect.poll(() => stripWide(page), 'kept across a reload').toBe(window)
  await expect(widthControl(page)).toHaveAccessibleName('Width: Full width')
})

test('on a phone the strip is the screen\'s width whatever the width picked, and no Width control is drawn', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.addInitScript(() => localStorage.setItem('stub.reader.width', 'narrow'))
  await openChapter(page, EN_313, 146)
  await rowsAnswered(page, EN_312)
  expect(await stripWide(page)).toBe(390)
  await expect(bottomBar(page).getByRole('button', { name: /^Width/ })).toHaveCount(0)
  await page.setViewportSize({ width: 1440, height: 900 })
  await expect.poll(() => stripWide(page), 'the control: narrow at 1440 px').toBe(600)
  await expect(widthControl(page)).toHaveAccessibleName('Width: Narrow')
})

const fullScreen = (page: Page) => page.evaluate(() => document.fullscreenElement?.localName ?? null)

test('Full screen is asked of the whole page, which the window still scrolls, the place kept, and the button says Exit full screen while it is on', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await openChapter(page, EN_313, 146)
  await rowsAnswered(page, EN_312)
  await readTo(page, 40)
  await page.mouse.click(720, 450)
  await expect.poll(() => shown(bottomBar(page))).toBe(true)
  const first = await topPicture(page)
  await bottomBar(page).getByRole('button', { name: 'Full screen' }).click()
  await expect.poll(() => fullScreen(page), 'the whole page').toBe('html')
  const exit = bottomBar(page).getByRole('button', { name: 'Exit full screen' })
  await expect(exit, 'named for what it does now, the focus kept on it').toBeFocused()
  await expect(exit).toHaveText('Exit full screen')
  expect(await topPicture(page), 'the same picture at the screen\'s top').toBe(first)
  await expect(place(page), 'the same place').toHaveText('40%')
  const before = await page.evaluate(() => scrollY)
  await page.mouse.wheel(0, 2_000)
  await expect.poll(() => page.evaluate(() => scrollY), 'the window scrolls the strip').toBeGreaterThan(before)
  await page.mouse.wheel(0, -100)
  await expect.poll(() => shown(bottomBar(page))).toBe(true)
  const at = await topPicture(page)
  await exit.click()
  await expect.poll(() => fullScreen(page), 'off').toBe(null)
  await expect(bottomBar(page).getByRole('button', { name: 'Full screen' })).toBeFocused()
  expect(await topPicture(page), 'the place kept on leaving it').toBe(at)
  expect(await overflowX(page)).toBe(0)
})

const expectPhoneTools = async (page: Page) => {
  const bar = bottomBar(page)
  const labels = ['Chapters', 'Comments', 'Language: English (EN)', 'Reading: Scroll']
  await expect(bar.getByRole('button'), 'only the four phone controls').toHaveCount(labels.length)
  for (const name of labels) await expect(bar.getByRole('button', { name, exact: true })).toBeVisible()
  await expect(bar.getByRole('switch', { name: 'Ambient mode' })).toHaveCount(0)
}

test('Full screen is not drawn where the browser offers none, nor on a phone, where hiding the bars is the full screen', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.addInitScript(() => Object.defineProperty(Document.prototype, 'fullscreenEnabled', { get: () => false }))
  await openChapter(page, EN_313, 146)
  await rowsAnswered(page, EN_312)
  await expect(widthControl(page), 'the control beside it').toBeVisible()
  await expect(bottomBar(page).getByRole('button', { name: 'Full screen' })).toHaveCount(0)
  const phone = await page.context().newPage()
  await phone.setViewportSize({ width: 390, height: 844 })
  await phone.goto(reader(EN_313))
  await expect(boxes(phone)).toHaveCount(146, { timeout: 30_000 })
  await rowsAnswered(phone, EN_312)
  expect(await phone.evaluate(() => document.fullscreenEnabled), 'a browser that offers it').toBe(true)
  await expectPhoneTools(phone)
  await phone.setViewportSize({ width: 1440, height: 900 })
  await expect(bottomBar(phone).getByRole('button', { name: 'Full screen' }), 'the control: wide').toBeVisible()
})

// The controls a phone's bar has no room for are dropped by script, which answers a resize in the first frame at the
// new width: read as the window takes the width, before that answer, the bar has its height all the same
test('from 1440 to 768 px, to 769 and back to 768, the bottom bar has its height in the first frame at each width', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.addInitScript(() => addEventListener('resize', () => {
    const bar = document.querySelector('.bar.bottom')?.getBoundingClientRect()
    Object.assign(window, { specResized: [innerWidth, bar?.top, bar?.height] })
  }))
  const resized = () => page.evaluate(() => (window as unknown as { specResized?: number[] }).specResized)
  await madeChapter312(page)
  await openChapter(page, EN_312, 30)
  await expect(bottomBar(page).locator('a.step.next')).toHaveAttribute('href', `/read/${BOOK}/${EN_313}`, { timeout: 30_000 })
  await expect(showSidebar(page), 'the control: every tool of a wide bar').toBeVisible()
  for (const width of [768, 769, 768]) {
    await page.setViewportSize({ width, height: 900 })
    await expect.poll(async () => (await resized())?.[0], 'the first frame at that width').toBe(width)
    const [, top, height] = (await resized())!
    expect([top, height], `at ${width} px`).toEqual(await bottomBar(page).evaluate(bar => [bar.getBoundingClientRect().top, bar.getBoundingClientRect().height]))
  }
})

for (const width of [1100, 800]) {
  test(`at ${width} px Width and Full screen are their icons alone, named for a screen reader and in a tooltip, and the bottom bar holds every control inside the screen`, async ({ page }) => {
    await page.setViewportSize({ width, height: 700 })
    await madeChapter312(page)
    await openChapter(page, EN_312, 30)
    await expect(bottomBar(page).getByRole('link', { name: /Next chapter/ })).toHaveAttribute('href', `/read/${BOOK}/${EN_313}`, { timeout: 30_000 })
    for (const [control, name] of [[widthControl(page), 'Width: Chapter width'], [bottomBar(page).getByRole('button', { name: 'Full screen' }), 'Full screen']] as const) {
      await expect(control).toHaveAccessibleName(name)
      await expect(control).toHaveAttribute('title', name)
      expect((await control.boundingBox())!.width, `${name}: an icon`).toBeLessThan(56)
    }
    const bar = (await bottomBar(page).boundingBox())!
    for (const control of await bottomBar(page).locator('a, button').all()) {
      const box = (await control.boundingBox())!
      expect([box.x >= 0, box.x + box.width <= width, box.y >= bar.y, box.y + box.height <= bar.y + bar.height], 'inside the bar').toEqual([true, true, true, true])
    }
    expect(await overflowX(page)).toBe(0)
  })
}

const sidebar = (page: Page) => page.locator('.side')
const showSidebar = (page: Page) => bottomBar(page).getByRole('button', { name: 'Show sidebar' })
const hideSidebar = (page: Page) => sidebar(page).getByRole('button', { name: 'Hide sidebar' })
/** Tool order in both layouts on a desktop, in the English edition. */
const readerTools = (bar: Locator) => [
  bar.getByRole('button', { name: 'Chapters' }),
  bar.getByRole('button', { name: 'Comments' }),
  bar.getByRole('button', { name: 'Language: English (EN)' }),
  bar.getByRole('button', { name: 'Width: Chapter width' }),
  bar.getByRole('button', { name: 'Reading: Scroll' }),
  bar.getByRole('button', { name: 'Full screen' }),
  bar.getByRole('switch', { name: 'Ambient mode' }),
]
/** Every control the bars hold, in the sidebar, on English chapter 312. */
const sidebarControls = (page: Page) => [
  sidebar(page).getByRole('link', { name: 'Omniscient Reader' }),
  sidebar(page).getByRole('heading', { level: 1, name: /^Ch 312/ }),
  sidebar(page).locator('.place'),
  sidebar(page).getByRole('link', { name: 'Previous chapter Special' }),
  sidebar(page).getByRole('link', { name: 'Next chapter Ch 313' }),
  ...readerTools(sidebar(page)),
  hideSidebar(page),
]
/** Waits for the sidebar's rows of every WEBTOON edition, past Naver Webtoon's, which answers first. */
const sidebarAnswered = (page: Page, next: string) =>
  expect(sidebar(page).locator('a.step.next')).toHaveAttribute('href', `/read/${BOOK}/${next}`, { timeout: 30_000 })
const keepSidebar = (page: Page) => page.addInitScript(() => localStorage.setItem('stub.reader.display', 'sidebar'))

test('at 1440 px the display button, an icon, puts every control in a sidebar beside the strip under stub\'s header, in sight as the strip scrolls, and back to the bars; the place kept, the strip not drawn again, the choice kept across a reload', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await madeChapter312(page)
  await openChapter(page, EN_312, 30)
  await expect(bottomBar(page).getByRole('link', { name: /Next chapter/ })).toHaveAttribute('href', `/read/${BOOK}/${EN_313}`, { timeout: 30_000 })
  // Right on a picture boundary, even a small shift can bring the preceding picture back.
  await readTo(page, 40)
  await page.mouse.click(720, 450)
  await expect.poll(() => shown(bottomBar(page))).toBe(true)
  await expect(showSidebar(page)).toHaveAttribute('title', 'Show sidebar')
  expect((await showSidebar(page).boundingBox())!.width, 'an icon').toBeLessThan(56)
  await expect(page.locator('header'), 'no header with the bars').toHaveCount(0)
  await strip(page).evaluate(strip => { strip.dataset.spec = 'kept' })
  const first = await topPicture(page)
  const edge = () => boxes(page).nth(first).evaluate(picture => picture.getBoundingClientRect().top)
  expect(first).toBe(12)
  expect(Math.abs(await edge())).toBeLessThanOrEqual(1)

  await showSidebar(page).click()
  await expect(sidebar(page)).toBeVisible()
  await expect(hideSidebar(page), 'the focus on the button, in its new place').toBeFocused()
  await expect(topBar(page)).toHaveCount(0)
  await expect(bottomBar(page)).toHaveCount(0)
  await expect(page.locator('header'), 'stub\'s header above, as on the watch page').toHaveClass(/docked/)
  expect(await strip(page).getAttribute('data-spec'), 'the strip not drawn again').toBe('kept')
  expect(await topPicture(page), 'the same picture at the screen\'s top').toBe(first)
  expect(Math.abs(await edge()), 'same edge after showing the sidebar').toBeLessThanOrEqual(1)
  await expect(place(page), 'the same place').toHaveText('40%')
  for (const control of sidebarControls(page)) await expect(control).toBeVisible()
  const [side, column, header] = await Promise.all([sidebar(page).boundingBox(), strip(page).boundingBox(), page.locator('header').boundingBox()])
  expect([side!.x >= 0, side!.x + side!.width <= column!.x, side!.y >= header!.y + header!.height], 'beside the strip, at its start side, under the header').toEqual([true, true, true])
  expect(column!.width, 'the strip as wide').toBe(800)
  expect(await overflowX(page)).toBe(0)
  await page.mouse.move(720, 450)
  await page.mouse.wheel(0, 4_000)
  await expect.poll(() => place(page).textContent()).not.toBe('40%')
  for (const control of sidebarControls(page)) await expect(control, 'in sight as the strip scrolls').toBeInViewport({ ratio: 1 })
  expect((await sidebar(page).boundingBox())!.y, 'where it was').toBe(side!.y)
  expect(await page.evaluate(() => localStorage.getItem('stub.reader.display')), 'kept').toBe('sidebar')

  await page.reload()
  await expect(boxes(page)).toHaveCount(30, { timeout: 30_000 })
  await sidebarAnswered(page, EN_313)
  await expect(topBar(page), 'the sidebar again after a reload').toHaveCount(0)
  await readTo(page, 40)
  await hideSidebar(page).click()
  await expect(sidebar(page)).toHaveCount(0)
  await expect(showSidebar(page), 'the bars back, the focus on the button').toBeFocused()
  await expect(page.locator('header')).toHaveCount(0)
  expect(await topPicture(page)).toBe(first)
  expect(Math.abs(await edge()), 'same edge after hiding the sidebar').toBeLessThanOrEqual(1)
  expect(await page.evaluate(() => localStorage.getItem('stub.reader.display')), 'the bars keep nothing').toBe(null)
})

test('from the sidebar Next, Chapters, the language and Width work as from the bars, and a width with no room for it brings the bars', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await keepSidebar(page)
  await madeChapter312(page)
  await openChapter(page, EN_312, 30)
  await sidebarAnswered(page, EN_313)
  await sidebar(page).getByRole('link', { name: /Next chapter/ }).click()
  await expect(page).toHaveURL(reader(EN_313))
  await expect(boxes(page)).toHaveCount(146, { timeout: 30_000 })
  await expect(page.getByRole('heading', { level: 1 }), 'the focus on the new chapter\'s heading').toBeFocused()

  const chapters = sidebar(page).getByRole('button', { name: 'Chapters' })
  const beforePanel = await strip(page).boundingBox()
  await chapters.click()
  await expect(reading(page)).toBeFocused()
  expect(await strip(page).boundingBox(), 'opening Chapters from the sidebar').toEqual(beforePanel)
  const [box, side, header] = await Promise.all([panel(page).boundingBox(), sidebar(page).boundingBox(), page.locator('header').boundingBox()])
  expect([Math.abs(box!.y - header!.y - header!.height) <= 1, Math.round(box!.y + box!.height), box!.x + box!.width], 'under the header, to the window\'s bottom, at the end side').toEqual([true, 900, 1440])
  expect(side!.x + side!.width, 'the sidebar uncovered').toBeLessThanOrEqual(box!.x)
  expect(await overflowX(page)).toBe(0)
  await page.keyboard.press('Escape')
  await expect(panel(page)).toHaveCount(0)
  await expect(chapters).toBeFocused()
  expect(await strip(page).boundingBox(), 'closing Chapters again').toEqual(beforePanel)

  await readTo(page, 40)
  const language = sidebar(page).getByRole('button', { name: 'Language: English (EN)' })
  expect(await language.innerText(), 'its word and the edition\'s letters').toMatch(/^Language\s*EN$/)
  await language.click()
  const menu = page.getByRole('menu')
  const [opened, control] = await Promise.all([menu.boundingBox(), language.boundingBox()])
  expect(opened!.x, 'beside the sidebar').toBeGreaterThanOrEqual(control!.x + control!.width)
  await menu.getByRole('menuitemradio', { name: 'Thai' }).click()
  await expect(page).toHaveURL(reader('webtoon:th.2106-315'))
  await expect(boxes(page)).toHaveCount(187, { timeout: 30_000 })
  await expect(place(page), 'the same place by picture, though Thai has 187 pictures to English\'s 146').toHaveText(/^(39|40|41)%$/)
  await expect(sidebar(page).getByRole('button', { name: 'Language: Thai (TH)' })).toBeFocused()

  await sidebar(page).getByRole('button', { name: /^Width: / }).click()
  await page.getByRole('menuitemradio', { name: 'Narrow' }).click()
  await expect.poll(() => stripWide(page)).toBe(600)
  await expect(sidebar(page), 'room for it beside the narrow strip').toBeVisible()
  await expect(sidebar(page).getByRole('button', { name: 'Width: Narrow' })).toBeFocused()
  await sidebar(page).getByRole('button', { name: /^Width: / }).click()
  await page.getByRole('menuitemradio', { name: 'Full width' }).click()
  await expect(sidebar(page), 'none beside the full width').toHaveCount(0)
  await expect(widthControl(page), 'the bars, the focus on Width in its new place').toBeFocused()
  await expect(bottomBar(page).getByRole('button', { name: /sidebar/ }), 'no display button').toHaveCount(0)
  await widthControl(page).click()
  await page.getByRole('menuitemradio', { name: 'Chapter width' }).click()
  await expect(sidebar(page), 'the sidebar again, as kept').toBeVisible()
  await expect(sidebar(page).getByRole('button', { name: 'Width: Chapter width' })).toBeFocused()
})

test('where the window has no room for the sidebar beside the strip the bars are drawn whatever the setting, and no display button: 1280 px beside 800, 1100 px beside 600, a phone', async ({ page }) => {
  await keepSidebar(page)
  await page.setViewportSize({ width: 1280, height: 800 })
  await openChapter(page, EN_313, 146)
  await rowsAnswered(page, EN_312)
  await expect(topBar(page)).toBeVisible()
  await expect(sidebar(page)).toHaveCount(0)
  await expect(page.locator('header')).toHaveCount(0)
  await expect(page.getByRole('button', { name: /sidebar/ })).toHaveCount(0)
  await widthControl(page).click()
  await page.getByRole('menuitemradio', { name: 'Narrow' }).click()
  await expect(sidebar(page), 'the control: beside the narrow strip it fits').toBeVisible()
  expect(await overflowX(page)).toBe(0)
  await page.setViewportSize({ width: 1100, height: 800 })
  await expect(sidebar(page)).toHaveCount(0)
  await expect(page.getByRole('button', { name: /sidebar/ })).toHaveCount(0)
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(sidebar(page)).toHaveCount(0)
  await expectPhoneTools(page)
  expect(await overflowX(page)).toBe(0)
})

test('the controls back in the bars from the sidebar, a wheel down with the mouse resting over the picture hides them', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await madeChapter312(page)
  await openChapter(page, EN_312, 30)
  await showSidebar(page).click()
  await expect(sidebar(page)).toBeVisible()
  await page.mouse.move(720, 450)
  await page.setViewportSize({ width: 1280, height: 900 })
  await expect(bottomBar(page), 'no room for the sidebar: the bars').toBeVisible()
  expect(await page.evaluate(() => Boolean(document.elementFromPoint(720, 450)?.closest('ol.strip'))), 'the mouse over the picture').toBe(true)
  await page.mouse.wheel(0, 600)
  await expect.poll(() => barsShown(page), 'a wheel down').toEqual([false, false])
})

test('in a window too short for the sidebar\'s whole column the bars are drawn whatever the setting, and no display button: 1440 by 500, and back at 1440 by 900', async ({ page }) => {
  await keepSidebar(page)
  await page.setViewportSize({ width: 1440, height: 900 })
  await madeChapter312(page)
  await openChapter(page, EN_312, 30)
  await sidebarAnswered(page, EN_313)
  await page.setViewportSize({ width: 1440, height: 500 })
  await expect(sidebar(page)).toHaveCount(0)
  await expect(page.locator('header')).toHaveCount(0)
  await expect(page.getByRole('button', { name: /sidebar/ })).toHaveCount(0)
  await expect(topBar(page).getByRole('textbox', { name: 'Search' })).toBeVisible()
  await expect(topBar(page).getByRole('button', { name: 'Close search', includeHidden: true })).toBeHidden()
  for (const control of await page.locator('.bar').locator('a:visible, button:visible, input:visible').all()) {
    await expect(control, 'each visible control fits in the short viewport').toBeInViewport({ ratio: 1 })
  }
  // chapter 312's column, the tallest the rig has: its title on three lines, both steps
  await page.setViewportSize({ width: 1440, height: 700 })
  await expect(sidebar(page), 'the control: 700 px tall').toBeVisible()
  expect(await sidebar(page).evaluate(side => side.scrollHeight - side.clientHeight), 'its column whole').toBe(0)
  for (const control of sidebarControls(page)) await expect(control).toBeInViewport({ ratio: 1 })
  await page.setViewportSize({ width: 1440, height: 699 })
  await expect(sidebar(page)).toHaveCount(0)
  await page.setViewportSize({ width: 1440, height: 900 })
  await expect(sidebar(page), 'the sidebar again, as kept').toBeVisible()
  expect(await page.evaluate(() => localStorage.getItem('stub.reader.display'))).toBe('sidebar')
})

test('the control the focus is on keeps it as a resize moves the controls between the sidebar and the bars: 1440 to 1300 px wide and back, and to 500 px tall and back', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await keepSidebar(page)
  await madeChapter312(page)
  await openChapter(page, EN_312, 30)
  await sidebarAnswered(page, EN_313)
  const sideWidth = sidebar(page).getByRole('button', { name: /^Width: / })
  await sideWidth.focus()
  await page.setViewportSize({ width: 1300, height: 900 })
  await expect(sidebar(page)).toHaveCount(0)
  await expect(widthControl(page), 'Width, in the bottom bar').toBeFocused()
  await page.setViewportSize({ width: 1440, height: 900 })
  await expect(sideWidth, 'and back in the sidebar').toBeFocused()
  const sideNext = sidebar(page).getByRole('link', { name: /^Next chapter/ })
  await sideNext.focus()
  await page.setViewportSize({ width: 1440, height: 500 })
  await expect(sidebar(page)).toHaveCount(0)
  await expect(bottomBar(page).getByRole('link', { name: /^Next chapter/ }), 'Next, in the bottom bar').toBeFocused()
  await page.setViewportSize({ width: 1440, height: 900 })
  await expect(sideNext, 'and back in the sidebar').toBeFocused()
})

/** The names of the buttons `root` holds, in order. */
const buttonNames = (root: ReturnType<typeof bottomBar>) => root.getByRole('button').evaluateAll(buttons => buttons.map(button => button.getAttribute('aria-label') ?? button.textContent))

test('on a book that lists no row, Width, Full screen and the display button are drawn all the same, Chapters and the language not, and the sidebar gives the bars back', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  // Mushoku Tensei's light novel, which no reading platform lists
  const novel = `${origin}/read/ag:(anilist:85470)/${EN_313}`
  await page.goto(novel)
  await expect(boxes(page)).toHaveCount(146, { timeout: 30_000 })
  await expect(topBar(page).getByRole('link', { name: 'Mushoku Tensei: Jobless Reincarnation' }), 'the book answered').toBeVisible({ timeout: 30_000 })
  await expect.poll(() => buttonNames(bottomBar(page))).toEqual(['Width: Chapter width', 'Reading: Scroll', 'Full screen', 'Show sidebar'])
  await showSidebar(page).click()
  await expect(hideSidebar(page)).toBeFocused()
  expect(await buttonNames(sidebar(page))).toEqual(['Width: Chapter width', 'Reading: Scroll', 'Full screen', 'Hide sidebar'])
  await page.reload()
  await expect(boxes(page)).toHaveCount(146, { timeout: 30_000 })
  await hideSidebar(page).click()
  await expect(sidebar(page)).toHaveCount(0)
  await expect(showSidebar(page), 'the bars back').toBeFocused()
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(bottomBar(page), 'a phone, which has no tab to draw').toHaveCount(0)
  await expect(topBar(page)).toBeVisible()
  expect(await overflowX(page)).toBe(0)
})

test('by keyboard through the sidebar: after stub\'s header, each control in order with its ring, then the end; the arrows still open a chapter', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await keepSidebar(page)
  await madeChapter312(page)
  await openChapter(page, EN_312, 30)
  await sidebarAnswered(page, EN_313)
  await page.getByRole('heading', { level: 1 }).focus()
  await page.keyboard.press('Shift+Tab')
  expect(await page.evaluate(() => Boolean(document.activeElement?.closest('header'))), 'stub\'s header before it').toBe(true)
  await page.keyboard.press('Tab')
  const order: string[] = []
  for (let step = 0; step < 12; step++) {
    order.push(await page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? (document.activeElement as HTMLElement | null)?.innerText.replace(/\s+/g, ' ') ?? ''))
    expect(await page.evaluate(() => [getComputedStyle(document.activeElement!).outlineStyle, getComputedStyle(document.activeElement!).outlineWidth]), `${order.at(-1)}: its ring`).toEqual(['solid', '2px'])
    await page.keyboard.press('Tab')
  }
  expect(order).toEqual([
    'Omniscient Reader', 'Previous chapter Special', 'Next chapter Ch 313', 'Chapters', 'Comments', 'Language: English (EN)', 'Width: Chapter width',
    'Reading: Scroll', 'Full screen', 'Ambient mode', 'Hide sidebar', order[11],
  ])
  expect(await page.evaluate(() => document.activeElement?.closest('.end, ol')?.className.split(' ').find(name => !name.startsWith('css-'))), 'then the end').toBe('end')
  await sidebar(page).getByRole('button', { name: 'Chapters' }).focus()
  await page.keyboard.press('ArrowRight')
  await expect(page, 'the right arrow on a control of the sidebar').toHaveURL(reader(EN_313))
})

test('right to left, the sidebar is at the strip\'s right, its icon turned, its menus opening to its left, nothing sideways', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await keepSidebar(page)
  await page.addInitScript(() => localStorage.setItem('stub.language', 'ar'))
  await madeChapter312(page)
  await openChapter(page, EN_312, 30)
  await sidebarAnswered(page, EN_313)
  expect(await page.evaluate(() => document.documentElement.dir)).toBe('rtl')
  const [side, column] = await Promise.all([sidebar(page).boundingBox(), strip(page).boundingBox()])
  expect([side!.x >= column!.x + column!.width, side!.x + side!.width <= 1440], 'at the strip\'s right').toEqual([true, true])
  expect(await sidebar(page).locator('.display svg').evaluate(icon => getComputedStyle(icon).scale), 'its icon turned').toBe('-1 1')
  const language = sidebar(page).locator('.tools > .language')
  await language.click()
  const [menu, control] = await Promise.all([page.getByRole('menu').boundingBox(), language.boundingBox()])
  expect(menu!.x + menu!.width, 'its menu to its left').toBeLessThanOrEqual(control!.x)
  expect(await overflowX(page)).toBe(0)
})

/** How many lines `element`'s text is drawn on. */
const lines = (element: Locator) => element.evaluate(element => {
  const range = document.createRange()
  range.selectNodeContents(element)
  return new Set([...range.getClientRects()].map(line => Math.round(line.top))).size
})

// At the first desktop width a narrow strip leaves room for both Comments and Ambient mode.
// In Greek, Previous used to wrap to four lines and extend beyond both edges of the bar.
test('at 769 px a narrow strip leaves both steps and every tool inside the bar in Greek', async ({ page }) => {
  await page.setViewportSize({ width: 769, height: 700 })
  await page.addInitScript(() => {
    localStorage.setItem('stub.language', 'el')
    localStorage.setItem('stub.reader.width', 'narrow')
  })
  await madeChapter312(page)
  await openChapter(page, EN_312, 30)
  const bar = bottomBar(page)
  await expect(bar.locator('a.step')).toHaveCount(2, { timeout: 30_000 })
  await expect(bar.locator('.discuss')).toBeVisible()
  await expect(bar.getByRole('switch')).toBeVisible()
  const bounds = (await bar.boundingBox())!
  for (const control of await bar.locator('a, button').all()) {
    const box = (await control.boundingBox())!
    expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44)
    expect(box.y).toBeGreaterThanOrEqual(bounds.y)
    expect(box.y + box.height).toBeLessThanOrEqual(bounds.y + bounds.height)
  }
  // the bar grows for a third line, which the wider fallback the runner draws Greek in takes, and no more
  for (const label of await bar.locator('a.step .label').all()) expect(await lines(label), 'a step\'s name on three lines at most').toBeLessThanOrEqual(3)
  expect(await overflowX(page)).toBe(0)
})

for (const language of ['en', 'ru', 'pl']) {
  test(`at 769 px in ${language}, which Montserrat draws, a narrow strip's bar keeps its height and holds both steps and every tool`, async ({ page }) => {
    await page.setViewportSize({ width: 769, height: 700 })
    await page.addInitScript(language => {
      localStorage.setItem('stub.language', language)
      localStorage.setItem('stub.reader.width', 'narrow')
    }, language)
    await madeChapter312(page)
    await openChapter(page, EN_312, 30)
    const bar = bottomBar(page)
    await expect(bar.locator('a.step.next')).toHaveAttribute('href', `/read/${BOOK}/${EN_313}`, { timeout: 30_000 })
    await expect(bar.locator('.discuss')).toBeVisible()
    await expect(bar.getByRole('switch')).toBeVisible()
    const bounds = (await bar.boundingBox())!
    expect([bounds.y, bounds.height], 'the bar at its own height, 76 px under its border').toEqual([623, 77])
    for (const control of await bar.locator('a, button').all()) {
      const box = (await control.boundingBox())!
      expect([box.y >= bounds.y, box.y + box.height <= bounds.y + bounds.height], 'inside the bar').toEqual([true, true])
    }
    expect(await overflowX(page)).toBe(0)
  })
}

// A step's name long enough takes a third line at 769 px: a long name in Montserrat, such as the pseudo-language's, or
// Greek, which Montserrat has no glyph for, in DejaVu Sans on GitHub's runner, whose wider letters put Previous's step
// 3 px over the bar there. Letters spaced wider do the same on any machine.
test('at 769 px a step whose name takes three lines in a wider font grows the bar, which holds it and every tool', async ({ page }) => {
  await page.setViewportSize({ width: 769, height: 700 })
  await page.addInitScript(() => {
    localStorage.setItem('stub.language', 'el')
    localStorage.setItem('stub.reader.width', 'narrow')
  })
  await madeChapter312(page)
  await openChapter(page, EN_312, 30)
  const bar = bottomBar(page)
  await expect(bar.locator('a.step')).toHaveCount(2, { timeout: 30_000 })
  await expect(bar.getByRole('switch')).toBeVisible()
  await page.addStyleTag({ content: '.bar.bottom .step .label { letter-spacing: 0.12em }' })
  const previous = bar.locator('a.step:not(.next)')
  expect((await previous.boundingBox())!.height, 'the control: a step taller than the bar is').toBeGreaterThan(76)
  const bounds = (await bar.boundingBox())!
  expect(bounds.y + bounds.height, 'the bar still at the window\'s bottom').toBe(700)
  for (const control of await bar.locator('a, button').all()) {
    const box = (await control.boundingBox())!
    expect([box.y >= bounds.y, box.y + box.height <= bounds.y + bounds.height], 'inside the bar').toEqual([true, true])
  }
  expect(await overflowX(page)).toBe(0)
  // what the bar's height places follows it: the strip's end leaves it room, and the Chapters panel ends at it
  const row = (await bar.locator(':scope > div').boundingBox())!
  await expect.poll(() => page.locator('div.with-bottom').evaluate(reader => Number.parseFloat(getComputedStyle(reader).paddingBottom)), 'room at the strip\'s end')
    .toBeCloseTo(row.height, 0)
  await bar.locator('.tools > .chapters').click()
  const sheet = (await page.getByRole('dialog').boundingBox())!
  expect(sheet.y + sheet.height, 'the Chapters panel down to the bar, not over it').toBeCloseTo(row.y, 0)
})

for (const language of ['ru', 'pl', 'el']) {
  test(`in ${language}, the controls' longest words, Exit full screen among them, stay inside the bar and wrap inside the sidebar, at 1440 px`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.addInitScript(language => localStorage.setItem('stub.language', language), language)
    await madeChapter312(page)
    await openChapter(page, EN_312, 30)
    await expect(bottomBar(page).locator('a.step.next')).toHaveAttribute('href', `/read/${BOOK}/${EN_313}`, { timeout: 30_000 })
    await bottomBar(page).locator('.tools > .full').click()
    await expect.poll(() => fullScreen(page)).toBe('html')
    const bar = (await bottomBar(page).boundingBox())!
    for (const control of await bottomBar(page).locator('a, button').all()) {
      const box = (await control.boundingBox())!
      expect([box.x >= 0, box.x + box.width <= 1440, box.y >= bar.y, box.y + box.height <= bar.y + bar.height], 'inside the bar').toEqual([true, true, true, true])
    }
    await bottomBar(page).locator('.tools > .display').click()
    await expect(sidebar(page)).toBeVisible()
    expect(await sidebar(page).evaluate(side => side.scrollWidth - side.clientWidth), 'nothing sideways inside the sidebar').toBe(0)
    expect(new Set(await sidebar(page).evaluate(side => [...side.querySelectorAll('svg')].map(icon => icon.getBoundingClientRect().width).filter(Boolean))), 'every icon whole beside its words').toEqual(new Set([20]))
    const side = (await sidebar(page).boundingBox())!
    for (const control of await sidebar(page).locator('a, button').all()) {
      const box = (await control.boundingBox())!
      expect([box.x >= side.x, box.x + box.width <= side.x + side.width], 'inside the sidebar').toEqual([true, true])
    }
    expect(await overflowX(page)).toBe(0)
  })
}

test('right to left, the bars mirror: Previous at the start, the right, Next at the end, the chevrons turned, nothing sideways', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.addInitScript(() => localStorage.setItem('stub.language', 'ar'))
  await madeChapter312(page)
  await openChapter(page, EN_312, 30)
  expect(await page.evaluate(() => document.documentElement.dir)).toBe('rtl')
  const steps = bottomBar(page).getByRole('link')
  await expect(steps).toHaveCount(2, { timeout: 30_000 })
  const [previous, next] = await steps.all()
  const [start, end] = await Promise.all([previous!.boundingBox(), next!.boundingBox()])
  expect(start!.x, 'Previous on the right').toBeGreaterThan(end!.x)
  expect(await previous!.locator('svg').evaluate(icon => getComputedStyle(icon).scale), 'its chevron turned').toBe('-1 1')
  await expect(previous!).toContainText('الفصل السابق')
  expect(await overflowX(page)).toBe(0)
  const tools = (await bottomBar(page).locator('.tools').boundingBox())!
  expect([tools.x < start!.x, tools.x > end!.x + end!.width], 'Chapters and the language between them').toEqual([true, true])
  const before = await strip(page).boundingBox()
  await chaptersControl(page).click()
  const [box, column] = await Promise.all([panel(page).boundingBox(), strip(page).boundingBox()])
  expect(column, 'the strip stays centred in Arabic too').toEqual(before)
  expect([box!.x, box!.width, column!.x < box!.x + box!.width], 'the panel covers the left edge').toEqual([0, 500, true])
  expect(await overflowX(page)).toBe(0)
  await page.keyboard.press('Escape')
  await page.setViewportSize({ width: 390, height: 844 })
  expect(await topBar(page).locator('.book svg').evaluate(icon => getComputedStyle(icon).scale), '390 px: the back arrow turned').toBe('-1 1')
  expect(await overflowX(page)).toBe(0)
})

test('with reduced motion the bars come and go with no transition', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await openChapter(page, EN_313, 146)
  expect(await topBar(page).evaluate(bar => getComputedStyle(bar).transitionDuration)).toBe('0s')
  await chaptersControl(page).click()
  expect(await panel(page).evaluate(box => [getComputedStyle(box).transitionDuration, getComputedStyle(box).animationName]), 'the panel comes with no motion').toEqual(['0s', 'none'])
  await page.keyboard.press('Escape')
  await showSidebar(page).click()
  expect(await sidebar(page).evaluate(side => [getComputedStyle(side).transitionDuration, getComputedStyle(side).animationName]), 'the sidebar comes with no motion').toEqual(['0s', 'none'])
  await hideSidebar(page).click()
  expect(await topBar(page).evaluate(bar => getComputedStyle(bar).transitionDuration), 'nor the bars coming back').toBe('0s')
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  expect(await topBar(page).evaluate(bar => getComputedStyle(bar).transitionDuration), 'the control').not.toBe('0s')
})

test('a screen reader hears the book and the chapter as the heading, and each picture of the list by its page, those not drawn too', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await openChapter(page, EN_313, 146)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Ch 313(S2) Ep. 313 - Chapter 51, Colossal Story (2)Omniscient Reader')
  await expect(page, 'the tab names the chapter and the book').toHaveTitle('Ch 313 - Omniscient Reader - Stub')
  await expect(page.getByRole('list').filter({ has: page.getByRole('img', { name: 'Page 1 of 146' }) }).getByRole('listitem')).toHaveCount(146)
  await expect(page.getByRole('img', { name: 'Page 1 of 146' })).toBeVisible()
  await expect(page.getByRole('img', { name: 'Page 146 of 146' }), 'a box not drawn').toBeAttached()
  await expect(strip(page).locator('li').last().locator('img'), 'the control: no picture there').toHaveCount(0)
  await expect(bottomBar(page).getByRole('link', { name: 'Previous chapter Ch 312' })).toBeVisible()
  await expect(bottomBar(page).getByRole('button', { name: 'Chapters', expanded: false })).toBeVisible()
  await expect(chaptersControl(page), 'it opens a dialog').toHaveAttribute('aria-haspopup', 'dialog')
  await chaptersControl(page).click()
  await expect(page.getByRole('dialog', { name: 'Chapters' }).getByRole('link', { name: 'Ch 313, (S2) Ep. 313 - Chapter 51, Colossal Story (2)' }), 'the chapter read, the current page').toHaveAttribute('aria-current', 'page')
  await expect(page.getByRole('dialog', { name: 'Chapters' }).locator('.chapter [aria-current]'), 'it alone').toHaveCount(1)
  await expect(page.getByRole('dialog', { name: 'Chapters' }).getByRole('button', { name: 'Close' })).toBeVisible()
})


// What reading reports (src/router/read/progress.ts): the stub list's count through the book's row at the chapter's end,
// the place kept under stub.reader.positions, and the card Social shares

const titleRow = (page: Page) => page.locator('.actions .tracking-compact')
/** The chapters read on the book's row at the chapter's end, and its status. */
const count = (page: Page) => page.locator('.tracking input[name="compact-progress"]')
const status = (page: Page) => page.locator('.tracking select[name="compact-status"]')
/** What this browser keeps of each chapter read, oldest first: its place in thousandths, or that it was finished. */
const keptPlaces = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('stub.reader.positions') ?? '[]') as unknown[])

/** Sets the chapters read of `book` on stub's own list to `progress`, through the row of the book's page. */
const track = async (page: Page, progress: number, book = BOOK) => {
  await page.goto(`${origin}/title/${book}`)
  const row = titleRow(page)
  await expect(row.locator('[data-chip]:not(.loading)')).toHaveCount(3, { timeout: 30_000 })
  await row.locator('.row > .edit .more').click()
  await row.locator('input[name="compact-progress"]').fill(String(progress))
  await row.locator('input[name="compact-progress"]').press('Enter')
  await expect(row.getByRole('status')).toHaveText('Saved to Stub')
}

/** Moves the book on stub's own list to Plan to read, through the row of the book's page. */
const plan = async (page: Page) => {
  await page.goto(`${origin}/title/${BOOK}`)
  const row = titleRow(page)
  await expect(row.locator('[data-chip]:not(.loading)')).toHaveCount(3, { timeout: 30_000 })
  await row.locator('select[name="compact-status"]').selectOption('PLANNING')
  await expect(row.getByRole('status')).toHaveText('Saved to Stub')
}

/**
 * Scrolls the window as the viewer does, a screen a step and two frames apart, so no move is more than two screens, which
 * the reader takes for a jump, until the reader is `percent` down its strip by picture (`windowAt`); then, `then` given,
 * at once, within the second a scroll takes to be reported, clicks what it names or hides the page, and answers the
 * places kept right after.
 */
const readOn = async (page: Page, percent: number, then?: string) => {
  const at = await windowAt(page, percent)
  const kept = await page.evaluate(async ([at, then]) => {
    const frame = () => new Promise(requestAnimationFrame)
    for (let step = 0; step < 1_000; step++) {
      const left = at! - scrollY
      if (Math.abs(left) < 1) break
      scrollBy({ top: Math.sign(left) * Math.min(innerHeight, Math.abs(left)), behavior: 'instant' })
      await frame()
      await frame()
    }
    if (then === 'hide') {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' })
      document.dispatchEvent(new Event('visibilitychange'))
    } else if (then) document.querySelector<HTMLElement>(then)!.click()
    return localStorage.getItem('stub.reader.positions')
  }, [at, then] as const)
  if (!then) await expect(place(page)).toHaveText(`${percent}%`)
  return JSON.parse(kept ?? '[]') as unknown[]
}

test('reading a chapter moves Plan to read to Reading from 3 percent and raises stub\'s list by its own number past 85 percent, not at 84', async ({ page }) => {
  test.setTimeout(90_000)
  await page.setViewportSize({ width: 1440, height: 900 })
  await track(page, 311)
  await plan(page)
  await madeChapter312(page)
  await openChapter(page, EN_312, 30)
  await expect(status(page)).toHaveValue('PLANNING', { timeout: 30_000 })
  await expect(count(page)).toHaveValue('311')
  await readOn(page, 2)
  await page.waitForTimeout(1_500)
  await expect(status(page), 'the control: 2 percent').toHaveValue('PLANNING')
  await readOn(page, 4)
  await expect(status(page), 'Reading from 3 percent').toHaveValue('WATCHING')
  await readOn(page, 84)
  await page.waitForTimeout(1_500)
  await expect(count(page), 'the control: 84 percent').toHaveValue('311')
  await readOn(page, 86)
  await expect(count(page), 'chapter 312 read').toHaveValue('312')
})

/** Tower of God's first chapter on Naver Webtoon, as the design measured it: five pictures 690 wide, of uneven heights. */
const TOWER = [[690, 8280], [690, 6348], [690, 14_300], [690, 10_819], [690, 11_500]] as const
/** English chapter 312, made with a picture of each of `sizes` (`sizedPage`). */
const sizedChapter312 = (page: Page, sizes: readonly (readonly [number, number])[]) =>
  answerWebtoon(page, { [built('en', 2154, 314)]: { status: 200, body: sizedPage(2154, 314, sizes) } })
/** The picture at the screen's top, and how far into it in px. */
const pictureAtTop = (page: Page) => page.evaluate(() => {
  const pictures = [...document.querySelectorAll('ol.strip > li')]
  const index = pictures.findIndex(picture => picture.getBoundingClientRect().bottom > 0)
  return [index, -pictures[index]!.getBoundingClientRect().top] as const
})

test('a chapter of pictures of uneven heights is read past 85 percent of its pictures, not at 84, either well under 85 percent of its length', async ({ page }) => {
  test.setTimeout(90_000)
  await page.setViewportSize({ width: 1440, height: 900 })
  await track(page, 311)
  // six pictures 800 by 1280 and a last one ten times as tall: 85 percent of the seven is 37 percent of the strip
  await sizedChapter312(page, [...Array.from({ length: 6 }, () => [800, 1280] as const), [800, 12_800]])
  await openChapter(page, EN_312, 7)
  await expect(count(page)).toHaveValue('311', { timeout: 30_000 })
  await readOn(page, 84)
  await page.waitForTimeout(1_500)
  await expect(count(page), 'the control: 84 percent of its pictures').toHaveValue('311')
  await readOn(page, 86)
  await expect(count(page), '86 percent of its pictures, 39 percent of its length').toHaveValue('312')
})

test('a chapter under seven screens, where 85 percent of its pictures is past its last screen, is read once its end is on the screen, not a pixel before', async ({ page }) => {
  test.setTimeout(90_000)
  await page.setViewportSize({ width: 1440, height: 900 })
  await track(page, 311)
  // four pictures, 5120 px: its last screen starts 4220 px down, 82 percent of its pictures, and 85 percent is 4352 px down
  await answerWebtoon(page, { [built('en', 2154, 314)]: { status: 200, body: madePage(2154, 314, 4) } })
  await openChapter(page, EN_312, 4)
  await expect(count(page)).toHaveValue('311', { timeout: 30_000 })
  await readOn(page, 82)
  await page.evaluate(() => scrollBy({ top: document.querySelector('ol.strip')!.getBoundingClientRect().bottom - innerHeight - 1, behavior: 'instant' }))
  await expect.poll(() => strip(page).evaluate(strip => strip.getBoundingClientRect().bottom - innerHeight), 'its end a pixel under the screen').toBe(1)
  await expect(place(page), 'still in its last picture').toHaveText('82%')
  await page.waitForTimeout(1_500)
  await expect(count(page), 'the control: its end a pixel under the screen').toHaveValue('311')
  await page.evaluate(() => scrollBy({ top: 1, behavior: 'instant' }))
  await expect(place(page), 'its end at the screen\'s bottom').toHaveText('100%')
  await expect(count(page), 'chapter 312 read').toHaveValue('312')
})

// a chapter of 30 pictures (about 43 screens) and one of 4 (about 5), which End crosses in frames of under two screens
for (const pictures of [30, 4]) {
  test(`End then Next on a chapter of ${pictures} pictures raise nothing and keep the place from before End, which Back to its end and a visit later keep too`, async ({ page }) => {
    test.setTimeout(120_000)
    await page.setViewportSize({ width: 1440, height: 900 })
    await track(page, 311)
    await answerWebtoon(page, { [built('en', 2154, 314)]: { status: 200, body: madePage(2154, 314, pictures) } })
    await openChapter(page, EN_312, pictures)
    await expect(count(page)).toHaveValue('311', { timeout: 30_000 })
    await expect(page.locator('.end .card')).toHaveAttribute('href', `/read/${BOOK}/${EN_313}`, { timeout: 30_000 })
    await readOn(page, 40)
    await expect.poll(() => keptPlaces(page), 'the control: the place read to, kept').toEqual([[EN_312, 400, 1000, expect.any(Number)]])
    const first = await topPicture(page)
    await page.keyboard.press('End')
    await expect(place(page)).toHaveText('100%')
    await page.locator('.end .card').click()
    await expect(page).toHaveURL(reader(EN_313))
    await page.waitForTimeout(1_500)
    await expect(count(page), 'nothing raised').toHaveValue('311')

    await page.goBack()
    await expect(page).toHaveURL(reader(EN_312))
    await expect(place(page), 'Back, at its end').toHaveText('100%')
    await page.waitForTimeout(1_500)
    await topBar(page).getByRole('link', { name: 'Omniscient Reader' }).click()
    await expect(page).toHaveURL(new RegExp(`/title/ag:\\([^/]*anilist:119257`))
    await page.goBack()
    await expect(place(page), 'Back again, at its end').toHaveText('100%')
    await page.waitForTimeout(1_500)
    await expect(count(page), 'still nothing raised').toHaveValue('311')
    expect(await keptPlaces(page), 'the place before End').toEqual([[EN_312, 400, 1000, expect.any(Number)]])

    await openChapter(page, EN_312, pictures)
    await expect(place(page), 'the next visit, where it was before End').toHaveText('40%')
    expect(await topPicture(page)).toBe(first)
  })
}

test('the window the browser moves up as the book\'s row gets shorter at the page\'s end, the row back before the next frame, is no scroll of the viewer\'s after End', async ({ page }) => {
  test.setTimeout(90_000)
  await page.setViewportSize({ width: 1440, height: 900 })
  await track(page, 311)
  await madeChapter312(page)
  await openChapter(page, EN_312, 30)
  await expect(count(page)).toHaveValue('311', { timeout: 30_000 })
  await expect(page.locator('.end .card')).toHaveAttribute('href', `/read/${BOOK}/${EN_313}`, { timeout: 30_000 })
  await readOn(page, 40)
  await expect.poll(() => keptPlaces(page)).toEqual([[EN_312, 400, 1000, expect.any(Number)]])
  await page.keyboard.press('End')
  await expect(place(page)).toHaveText('100%')
  await page.waitForTimeout(1_800)
  const [end, shorter, held, back] = await page.locator('.tracking').evaluate(row => {
    const most = () => document.documentElement.scrollHeight - document.documentElement.clientHeight
    const end = scrollY
    row.style.display = 'none'
    const shorter = most()
    const held = scrollY
    row.style.display = ''
    return [end, shorter, held, most()]
  })
  expect([held < end, held], 'the control: the browser held the window at the shorter page\'s end').toEqual([true, shorter])
  expect(back, 'the row back within the task').toBe(end)
  await page.waitForTimeout(1_500)
  await expect(count(page), 'nothing raised').toHaveValue('311')
  expect(await keptPlaces(page), 'nothing kept finished').toEqual([[EN_312, 400, 1000, expect.any(Number)]])
})

test('Back to a chapter at its end after End and the book\'s page: a tap and Next there raise nothing and keep the place from before End', async ({ page }) => {
  test.setTimeout(120_000)
  await page.setViewportSize({ width: 1440, height: 900 })
  await track(page, 311)
  await madeChapter312(page)
  await openChapter(page, EN_312, 30)
  await expect(count(page)).toHaveValue('311', { timeout: 30_000 })
  await expect(page.locator('.end .card')).toHaveAttribute('href', `/read/${BOOK}/${EN_313}`, { timeout: 30_000 })
  await readOn(page, 40)
  await expect.poll(() => keptPlaces(page)).toEqual([[EN_312, 400, 1000, expect.any(Number)]])
  await page.keyboard.press('End')
  await expect(place(page)).toHaveText('100%')
  await page.waitForTimeout(1_500)
  // the top bar went with End's scroll down
  await topBar(page).locator('a.book').evaluate(link => (link as HTMLElement).click())
  await expect(page).toHaveURL(new RegExp(`/title/ag:\\([^/]*anilist:119257`))
  await page.goBack()
  await expect(place(page), 'Back, at its end').toHaveText('100%')
  await expect(count(page)).toHaveValue('311', { timeout: 30_000 })
  await expect(page.locator('.end .card')).toHaveAttribute('href', `/read/${BOOK}/${EN_313}`, { timeout: 30_000 })
  await page.mouse.click(720, 200)
  await page.waitForTimeout(1_500)
  await expect(count(page), 'a tap').toHaveValue('311')
  await page.locator('.end .card').evaluate(card => (card as HTMLElement).click())
  await expect(page).toHaveURL(reader(EN_313))
  await page.waitForTimeout(1_500)
  await expect(count(page), 'Next').toHaveValue('311')
  expect(await keptPlaces(page), 'the place before End').toEqual([[EN_312, 400, 1000, expect.any(Number)]])
})

test('another language picked at a chapter\'s end after End opens there, and a key in it raises nothing and keeps nothing', async ({ page }) => {
  test.setTimeout(120_000)
  await page.setViewportSize({ width: 1440, height: 900 })
  const THAI = 'webtoon:th.2106-315'
  await track(page, 312)
  await openChapter(page, EN_313, 146)
  await rowsAnswered(page, EN_312)
  await expect(count(page)).toHaveValue('312', { timeout: 30_000 })
  await page.keyboard.press('End')
  await expect(place(page)).toHaveText('100%')
  await page.waitForTimeout(1_500)
  // a click on the strip brings back the bars End's scroll took away
  await page.mouse.click(720, 200)
  await expect.poll(() => shown(bottomBar(page))).toBe(true)
  await languageControl(page, 'English').click()
  await page.getByRole('menuitemradio', { name: 'Thai' }).click()
  await expect(page).toHaveURL(reader(THAI))
  await expect(boxes(page)).toHaveCount(187, { timeout: 30_000 })
  await expect(place(page), 'Thai, at its end').toHaveText('100%')
  await page.keyboard.press('Tab')
  await page.waitForTimeout(1_500)
  await expect(count(page)).toHaveValue('312')
  expect(await keptPlaces(page)).toEqual([])
})

test('a scroll to 86 percent still moving when End is pressed counts the chapter read, and Next after it raises stub\'s list', async ({ page }) => {
  test.setTimeout(90_000)
  await page.setViewportSize({ width: 1440, height: 900 })
  await track(page, 311)
  await madeChapter312(page)
  await openChapter(page, EN_312, 30)
  await expect(count(page)).toHaveValue('311', { timeout: 30_000 })
  await readOn(page, 84)
  await page.waitForTimeout(1_500)
  await expect(count(page), 'the control: 84 percent').toHaveValue('311')
  await readOn(page, 86)
  await page.keyboard.press('End')
  await expect(place(page)).toHaveText('100%')
  await page.locator('.end .card').click()
  await expect(page).toHaveURL(reader(EN_313))
  await expect(count(page)).toHaveValue('312')
})

test('a chapter read to its end and Next pressed at once count it read while the next chapter\'s pictures are held back, the book\'s row the same element through the wait', async ({ page }) => {
  test.setTimeout(90_000)
  await page.setViewportSize({ width: 1440, height: 900 })
  await track(page, 311)
  // chapter 313's page answers 503 until the spec lets it through
  await page.addInitScript(([made, body, held]) => Object.assign(window, {
    specWebtoon: { [made!]: { status: 200, body }, get [held!]() { return (window as unknown as { specHeld?: boolean }).specHeld === false ? undefined : { status: 503 } } },
  }), [built('en', 2154, 314), madePage(2154, 314, 30), built('en', 2154, 315)])
  await openChapter(page, EN_312, 30)
  await expect(count(page)).toHaveValue('311', { timeout: 30_000 })
  await expect(page.locator('.end .card')).toHaveAttribute('href', `/read/${BOOK}/${EN_313}`, { timeout: 30_000 })
  await page.locator('.tracking').evaluate(row => { row.dataset.spec = 'kept' })
  await readOn(page, 100, '.end .card')
  await expect(page).toHaveURL(reader(EN_313))
  await expect(page.locator('.waiting'), 'its pictures held back').toBeVisible()
  await expect(count(page), 'read, through the wait').toHaveValue('312')
  await expect(page.locator('.tracking'), 'the same row').toHaveAttribute('data-spec', 'kept')
  await page.evaluate(() => Object.assign(window, { specHeld: false }))
  await expect(boxes(page)).toHaveCount(146, { timeout: 30_000 })
  await expect(page.locator('.tracking'), 'the same row once they come').toHaveAttribute('data-spec', 'kept')
  await expect(page.locator('.tracking .tracking-compact')).toBeAttached()
})

test('a chapter read to its end and Previous pressed at once count it read, the previous one still loading', async ({ page }) => {
  test.setTimeout(90_000)
  await page.setViewportSize({ width: 1440, height: 900 })
  await track(page, 311)
  await madeChapter312(page)
  await openChapter(page, EN_312, 30)
  await expect(count(page)).toHaveValue('311', { timeout: 30_000 })
  await expect(page.locator('.end .next-row > .step')).toHaveAttribute('href', `/read/${BOOK}/webtoon:en.2154-313`, { timeout: 30_000 })
  await readOn(page, 100, '.end .next-row > .step')
  await expect(page).toHaveURL(reader('webtoon:en.2154-313'))
  await expect(page.locator('.waiting'), 'the special, WEBTOON answering nothing for it').toBeVisible()
  await expect(count(page)).toHaveValue('312')
})

test('a chapter read past 85 percent and its page hidden within the second counts it read, kept finished at once', async ({ page }) => {
  test.setTimeout(90_000)
  await page.setViewportSize({ width: 1440, height: 900 })
  await track(page, 311)
  await madeChapter312(page)
  await openChapter(page, EN_312, 30)
  await expect(count(page)).toHaveValue('311', { timeout: 30_000 })
  expect(await readOn(page, 90, 'hide'), 'kept finished as the page hides').toEqual([[EN_312, expect.any(Number)]])
  await expect(count(page)).toHaveValue('312')
})

test('a chapter read past 85 percent and left at once for the book\'s page keeps its finished mark', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await madeChapter312(page)
  await openChapter(page, EN_312, 30)
  await expect(topBar(page).getByRole('link', { name: 'Omniscient Reader' })).toBeVisible({ timeout: 30_000 })
  await readOn(page, 90, '.bar.top a.book')
  await expect(page).toHaveURL(new RegExp(`/title/ag:\\([^/]*anilist:119257`))
  expect(await keptPlaces(page)).toEqual([[EN_312, expect.any(Number)]])
})

test('a chapter opens again where it was read to after a reload and from its row on the book\'s page, the same picture on screen, and nothing counts until the viewer scrolls on', async ({ page }) => {
  test.setTimeout(120_000)
  await page.setViewportSize({ width: 1440, height: 900 })
  await madeChapter312(page)
  await openChapter(page, EN_312, 30)
  await readOn(page, 40)
  await page.waitForTimeout(1_500)
  const first = await topPicture(page)
  await page.reload()
  await expect(boxes(page)).toHaveCount(30, { timeout: 30_000 })
  await expect(place(page), 'a reload').toHaveText('40%')
  expect(await topPicture(page)).toBe(first)

  await plan(page)
  const row = page.locator('[data-chapters] .chapter').nth(7)
  await expect(row.locator('a.open')).toHaveAttribute('href', `/read/${BOOK}/${EN_312}`, { timeout: 30_000 })
  await row.locator('a.open').click({ position: { x: 4, y: 4 } })
  await expect(page).toHaveURL(reader(EN_312))
  await expect(place(page), 'from its row').toHaveText('40%', { timeout: 30_000 })
  expect(await topPicture(page)).toBe(first)
  await expect(status(page)).toHaveValue('PLANNING', { timeout: 30_000 })
  await page.waitForTimeout(1_500)
  await expect(status(page), 'opened at its place, nothing started').toHaveValue('PLANNING')
  await readOn(page, 42)
  await expect(status(page), 'the control: the viewer\'s scroll').toHaveValue('WATCHING')
})

test('a chapter of pictures of uneven heights is kept by picture, and opens again on the same picture as far into it, after a reload and from its row', async ({ page }) => {
  test.setTimeout(120_000)
  await page.setViewportSize({ width: 1440, height: 900 })
  await sizedChapter312(page, TOWER)
  await openChapter(page, EN_312, 5)
  // 37 percent of five pictures is 85 percent into the second, 27 percent of the strip's length. It is a whole
  // thousandth, as the link keeps places, so it opens again within 1 px: a place between two opens up to half of one off
  await readOn(page, 37)
  await expect.poll(() => keptPlaces(page), 'kept by picture').toEqual([[EN_312, 370, 1000, expect.any(Number)]])
  const [index, into] = await pictureAtTop(page)
  expect([index, Math.abs(into - 0.85 * 6348) <= 1], 'the second picture, 85 percent into it').toEqual([1, true])
  const same = async (how: string) => {
    const [again, intoAgain] = await pictureAtTop(page)
    expect(again, `${how}: the same picture`).toBe(index)
    expect(Math.abs(intoAgain - into), `${how}: as far into it`).toBeLessThanOrEqual(1)
  }
  await page.reload()
  await expect(boxes(page)).toHaveCount(5, { timeout: 30_000 })
  await expect(place(page), 'a reload').toHaveText('37%')
  await same('a reload')

  await plan(page)
  const row = page.locator('[data-chapters] .chapter').nth(7)
  await expect(row.locator('a.open')).toHaveAttribute('href', `/read/${BOOK}/${EN_312}`, { timeout: 30_000 })
  await row.locator('a.open').click({ position: { x: 4, y: 4 } })
  await expect(page).toHaveURL(reader(EN_312))
  await expect(place(page), 'from its row').toHaveText('37%', { timeout: 30_000 })
  await same('from its row')
})

test('a place kept on a window 1440 px wide opens on the same picture, as far into it, on one 390 px wide, as a place by picture names no width', async ({ page }) => {
  test.setTimeout(90_000)
  await page.setViewportSize({ width: 1440, height: 900 })
  await sizedChapter312(page, TOWER)
  await openChapter(page, EN_312, 5)
  // a whole thousandth, as the link keeps places, so the 1 px below is the width's rounding alone
  await readOn(page, 37)
  await expect.poll(() => keptPlaces(page)).toEqual([[EN_312, 370, 1000, expect.any(Number)]])
  const [index, into] = await pictureAtTop(page)
  await page.setViewportSize({ width: 390, height: 844 })
  await openChapter(page, EN_312, 5)
  await expect(place(page), 'at its kept place').toHaveText('37%')
  const [again, intoAgain] = await pictureAtTop(page)
  expect(again, 'the same picture').toBe(index)
  expect(Math.abs(intoAgain - into * 390 / 690), 'as far into it, drawn 390 px wide of its 690').toBeLessThanOrEqual(1)
})

test('the percent in the bar never goes down while the window only goes down, through pictures of uneven heights, at 1440 and 390 px', async ({ page }) => {
  test.setTimeout(90_000)
  await sizedChapter312(page, TOWER)
  for (const [width, height] of [[1440, 900], [390, 844]] as const) {
    await page.setViewportSize({ width, height })
    await openChapter(page, EN_312, 5)
    const read = await page.evaluate(async () => {
      const frame = () => new Promise(requestAnimationFrame)
      const percent = () => document.querySelector('.bar.top .place, .side .place')?.textContent
      const read = [percent()]
      // 300 px a step, under the two screens the reader takes for a jump, to the page's end
      for (let step = 0; step < 1_000 && scrollY + innerHeight < document.documentElement.scrollHeight - 1; step++) {
        scrollBy({ top: 300, behavior: 'instant' })
        await frame()
        await frame()
        read.push(percent())
      }
      return read
    })
    const percents = read.map(text => Number.parseInt(text ?? ''))
    expect(percents.filter((percent, step) => step > 0 && !(percent >= percents[step - 1]!)), `${width} px: none under the one before`).toEqual([])
    expect([percents[0], percents.at(-1)], `${width} px: from its top to its end`).toEqual([0, 100])
    expect(new Set(percents).size, `${width} px: the control, the percent moved all the way`).toBeGreaterThan(50)
  }
})

test('Next to a chapter read ahead opens it at its kept place', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.addInitScript(chapter => localStorage.setItem('stub.reader.positions', JSON.stringify([[chapter, 500, 1000, Date.now()]])), EN_313)
  await madeChapter312(page)
  await openChapter(page, EN_312, 30)
  await expect(page.locator('.end .card')).toHaveAttribute('href', `/read/${BOOK}/${EN_313}`, { timeout: 30_000 })
  await readOn(page, 90)
  await expect.poll(async () => (await relayed(page)).filter(url => url.includes('episode_no=315')), 'read ahead').toHaveLength(2)
  await page.locator('.end .card').click()
  await expect(page).toHaveURL(reader(EN_313))
  await expect(boxes(page), 'its boxes at once').toHaveCount(146)
  await expect(place(page), 'at its kept place').toHaveText('50%')
})

test('a language picked opens the other edition at the place handed over, not at the one that edition kept, near the top too', async ({ page }) => {
  test.setTimeout(90_000)
  await page.setViewportSize({ width: 1440, height: 900 })
  const THAI = 'webtoon:th.2106-315'
  await page.addInitScript(chapters => localStorage.setItem('stub.reader.positions', JSON.stringify(chapters.map(chapter => [chapter, 100, 1000, Date.now()]))), [EN_313, THAI])
  await openChapter(page, EN_313, 146)
  await expect(place(page), 'the control: English opened at its kept place').toHaveText('10%')
  await rowsAnswered(page, EN_312)
  for (const [percent, from, to, uri, pictures] of [[40, 'English', 'Thai', THAI, 187], [2, 'Thai', 'English', EN_313, 146]] as const) {
    await readTo(page, percent)
    // a click on the strip brings back the bars a scroll down took away
    if (await page.locator('.bars-gone').count()) await page.mouse.click(720, 450)
    await expect.poll(() => shown(bottomBar(page))).toBe(true)
    await languageControl(page, from).click()
    await page.getByRole('menuitemradio', { name: to }).click()
    await expect(page).toHaveURL(reader(uri))
    await expect(boxes(page)).toHaveCount(pictures, { timeout: 30_000 })
    await page.waitForTimeout(500)
    await expect(place(page), `${to}, at ${percent} percent`).toHaveText(`${percent}%`)
  }
})

for (const how of ['a key', 'a click on Next']) {
  test(`a chapter that fits on one screen counts nothing and keeps nothing on opening or when left, and is read once the viewer acts in it: ${how}`, async ({ page }) => {
    test.setTimeout(120_000)
    await page.setViewportSize({ width: 1440, height: 900 })
    await track(page, 311)
    await answerWebtoon(page, { [built('en', 2154, 314)]: { status: 200, body: madePage(2154, 314, 1, 400) } })
    await openChapter(page, EN_312, 1)
    await expect(count(page)).toHaveValue('311', { timeout: 30_000 })
    const next = bottomBar(page).getByRole('link', { name: /Next chapter/ })
    await expect(next).toHaveAttribute('href', `/read/${BOOK}/${EN_313}`, { timeout: 30_000 })
    await page.waitForTimeout(1_500)
    await topBar(page).getByRole('link', { name: 'Omniscient Reader' }).click()
    await expect(titleRow(page).locator('input[name="compact-progress"]'), 'nothing counted').toHaveValue('311', { timeout: 30_000 })
    expect(await keptPlaces(page), 'nothing kept').toEqual([])
    // opened afresh, as on a first visit: the arrows are listened to before the link is, so the chapter changes before
    // the link hears the key
    await openChapter(page, EN_312, 1)
    await expect(next).toHaveAttribute('href', `/read/${BOOK}/${EN_313}`, { timeout: 30_000 })
    await expect(count(page), 'the row answered again').toHaveValue('311', { timeout: 30_000 })
    if (how === 'a key') await page.keyboard.press('ArrowRight')
    else await next.click()
    await expect(page).toHaveURL(reader(EN_313))
    await expect(count(page)).toHaveValue('312')
    expect(await keptPlaces(page), 'kept finished').toEqual([[EN_312, expect.any(Number)]])
  })
}

/** What Social showed since the page loaded: each live activity, and nothing as null (tests/fake-social.ts). */
const activities = (page: Page) => page.evaluate(() => (window as unknown as { specActivities?: unknown[] }).specActivities ?? [])

const seedSocial = (page: Page, access: object = { ready: true, posts: [], activity: true, asked: [] }) =>
  page.addInitScript(access => {
    if (window !== window.top) return
    localStorage.setItem('spec.social', JSON.stringify(access))
    localStorage.setItem('stub.social.categories', JSON.stringify({ manga: true, webtoons: true }))
  }, access)

test('the card friends see on Social: nothing on opening or at a key, one reading card at the viewer\'s first scroll with no clock, paused as the page hides, cleared as the chapter is left', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await seedSocial(page)
  await madeChapter312(page)
  await openChapter(page, EN_312, 30)
  await expect(bottomBar(page).getByRole('link', { name: /Next chapter/ })).toHaveAttribute('href', `/read/${BOOK}/${EN_313}`, { timeout: 30_000 })
  await expect(topBar(page).getByRole('link', { name: 'Omniscient Reader' })).toBeVisible()
  await page.keyboard.press('Tab')
  await page.waitForTimeout(1_500)
  expect(await activities(page), 'opening and a key').toEqual([])
  await readOn(page, 5)
  await expect.poll(() => activities(page)).toHaveLength(1)
  const [card] = await activities(page) as Record<string, unknown>[]
  // its links and Read on Stub are https alone (src/social/activity.ts), which this rig's http origin is not
  expect(card).toMatchObject({ kind: 'reading', title: 'Omniscient Reader', detail: 'Chapter 312' })
  expect(card, 'no clock').not.toHaveProperty('playback')
  await readOn(page, 6, 'hide')
  await expect.poll(() => activities(page)).toHaveLength(2)
  expect((await activities(page))[1], 'paused, with no place').toMatchObject({ kind: 'reading', detail: 'Chapter 312', playback: { position: 0, paused: 'Paused' } })
  await page.keyboard.press('ArrowLeft')
  await expect.poll(() => activities(page), 'cleared').toHaveLength(3)
  expect((await activities(page))[2]).toBeNull()
  await expectNoSocialErrors(page)
})

// Social tells the open page each answer given there (@banou/social 0.1.2), so a card held back until Social allows it
// shows once it does, from the chapter as it is read then. Social out of reach, its package not connected, is the
// library's to try again each 30 s (tests/unit/social/live-activity-library.test.ts)
for (const [how, first] of [
  ['asked there', { ready: true, posts: [], activity: false, asked: ['activity'] }],
  ['answering unavailable', { ready: false, reason: 'unavailable' }],
] as const) {
  test(`the card friends see on Social, with Social ${how} at the first scroll: none until Social allows it, then one at once, with no scroll`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await seedSocial(page, first)
    await madeChapter312(page)
    await openChapter(page, EN_312, 30)
    await expect(bottomBar(page).getByRole('link', { name: /Next chapter/ })).toHaveAttribute('href', `/read/${BOOK}/${EN_313}`, { timeout: 30_000 })
    await readOn(page, 5)
    await page.waitForTimeout(1_500)
    expect(await activities(page), 'held back').toEqual([])
    await page.evaluate(() => localStorage.setItem('spec.social', JSON.stringify({ ready: true, posts: [], activity: true, asked: [] })))
    await expect.poll(() => activities(page)).toHaveLength(1)
    const [card] = await activities(page) as Record<string, unknown>[]
    expect(card).toMatchObject({ kind: 'reading', title: 'Omniscient Reader', detail: 'Chapter 312' })
    expect(card, 'no clock').not.toHaveProperty('playback')
    await expectNoSocialErrors(page)
  })
}

test('WEBTOON turned off and on again in another tab sends no card and keeps nothing anew, the strip drawn again where it was and not moved to a whole thousandth', async ({ page }) => {
  test.setTimeout(90_000)
  await page.setViewportSize({ width: 1440, height: 900 })
  await seedSocial(page)
  // Resume one percent before the test scroll. Rendering 64 pictures on the way here can exhaust the test on a busy runner.
  await page.addInitScript(chapter => {
    if (window === window.top) localStorage.setItem('stub.reader.positions', JSON.stringify([[chapter, 430, 1000, Date.now()]]))
  }, EN_313)
  await openChapter(page, EN_313, 146)
  await expect(place(page)).toHaveText('43%')
  await rowsAnswered(page, EN_312)
  await readOn(page, 44)
  // 443.7 thousandths by picture: three tenths of a thousandth of 146 pictures, about 56 px of a 1280 px one, above 444
  const at = await windowAt(page, 44.37)
  await page.evaluate(at => scrollTo({ top: at, behavior: 'instant' }), at)
  await expect.poll(() => keptPlaces(page)).toEqual([[EN_313, 444, 1000, expect.any(Number)]])
  await expect.poll(() => activities(page)).toHaveLength(1)
  const kept = await keptPlaces(page)
  const other = await page.context().newPage()
  await other.goto(`${origin}/settings`)
  await other.evaluate(() => localStorage.setItem('stub.sources.disabled', '["webtoon"]'))
  await expect(line(page).locator('p')).toHaveText('WEBTOON is off')
  await expect.poll(() => activities(page), 'cleared').toHaveLength(2)
  await other.evaluate(() => localStorage.removeItem('stub.sources.disabled'))
  await expect(boxes(page)).toHaveCount(146)
  await expect(place(page)).toHaveText('44%')
  await page.waitForTimeout(1_500)
  expect(await activities(page), 'no card since the clear').toEqual([expect.objectContaining({ kind: 'reading' }), null])
  expect(await keptPlaces(page), 'nothing kept anew').toEqual(kept)
  await other.close()
  await expectNoSocialErrors(page)
})

test('a chapter opened at its kept place keeps its bars, by its address and by Next, the focus on a heading in sight, and the viewer\'s scroll down still takes them', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.addInitScript(chapters => localStorage.setItem('stub.reader.positions', JSON.stringify(chapters.map(chapter => [chapter, 400, 1000, Date.now()]))), [EN_312, EN_313])
  await madeChapter312(page)
  await openChapter(page, EN_312, 30)
  await expect(place(page), 'by its address, at its kept place').toHaveText('40%')
  await page.waitForTimeout(500)
  expect([await shown(topBar(page)), await shown(bottomBar(page))], 'its bars').toEqual([true, true])
  const next = bottomBar(page).getByRole('link', { name: /Next chapter/ })
  await expect(next).toHaveAttribute('href', `/read/${BOOK}/${EN_313}`, { timeout: 30_000 })
  await next.click()
  await expect(page).toHaveURL(reader(EN_313))
  await expect(boxes(page)).toHaveCount(146, { timeout: 30_000 })
  await expect(place(page), 'by Next, at its kept place').toHaveText('40%')
  await page.waitForTimeout(500)
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused()
  expect([await shown(topBar(page)), await shown(bottomBar(page))], 'its bars').toEqual([true, true])
  await page.mouse.move(700, 450)
  await page.mouse.wheel(0, 3_000)
  await expect.poll(async () => [await shown(topBar(page)), await shown(bottomBar(page))], 'the control: scrolling down').toEqual([false, false])
})

const PLATFORM_PICTURES = /^https:\/\/(swebtoon-phinf|shared-comic)\.pstatic\.net\//
/** How many of the pictures `selector` finds are drawn. */
const drawnOf = (page: Page, selector: string) => page.locator(selector).evaluateAll(images => images.filter(image => (image as HTMLImageElement).naturalWidth > 0).length)

// While a page has a route, Playwright turns the browser's cache off and Chromium keeps no picture over a reload, so the
// routes go before each reload: the pictures are then drawn again from the browser's memory, as on the live site, each
// host having answered with the max-age WEBTOON's and Naver's did (2026-12-11). With no route, no Referer reads ''.
test('no picture of a reading platform is asked with a Referer, on a book\'s page and in the reader, before or after a reload', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  const servePictures = () => page.route(PLATFORM_PICTURES, route => route.fulfill({ contentType: 'image/svg+xml', headers: { 'cache-control': 'max-age=2592000' }, body: boxSvg(route.request().url()) }))
  const reloadUnrouted = async () => {
    await page.unrouteAll({ behavior: 'wait' })
    await page.context().unrouteAll({ behavior: 'wait' })
    await page.reload()
  }
  let step = ''
  const asked: Promise<[string, string, string | undefined]>[] = []
  page.on('request', request => {
    const at = step
    if (PLATFORM_PICTURES.test(request.url())) asked.push(request.allHeaders().then(headers => [at, request.url(), headers.referer || undefined]))
  })
  await servePictures()
  const rows = '[data-chapters] .chapter .picture img'
  for (step of ['the book', 'the book reloaded']) {
    if (step === 'the book') await page.goto(`${origin}/title/${BOOK}`)
    else await reloadUnrouted()
    const row = page.locator('[data-chapters] .chapter').nth(6)
    await expect(row.locator('.label')).toHaveText('Ch 313', { timeout: 30_000 })
    await expect(row.locator('.platform'), 'WEBTOON\'s rows too').toHaveCount(2)
    await row.scrollIntoViewIfNeeded()
    await expect.poll(() => drawnOf(page, rows), `${step}: its rows' pictures`).toBeGreaterThan(6)
  }
  await page.route(url => !url.href.startsWith(origin), route => route.abort())
  await servePictures()
  await madeChapter312(page)
  for (step of ['the reader', 'the reader reloaded']) {
    if (step === 'the reader') await openChapter(page, EN_312, 30)
    else {
      await reloadUnrouted()
      await expect(boxes(page)).toHaveCount(30, { timeout: 30_000 })
    }
    await expect.poll(() => drawnOf(page, 'ol.strip img'), `${step}: the strip's pictures`).toBeGreaterThan(0)
    await expect(page.locator('.end .card img'), 'the next chapter\'s card').toHaveAttribute('src', /^https:\/\/swebtoon-phinf\.pstatic\.net\//, { timeout: 30_000 })
    await expect.poll(() => drawnOf(page, '.end .card img'), `${step}: its picture`).toBe(1)
  }
  const pictures = await Promise.all(asked)
  for (const at of ['the book', 'the book reloaded', 'the reader', 'the reader reloaded']) {
    expect(pictures.filter(([step]) => step === at).length, `the control: pictures asked on ${at}`).toBeGreaterThan(0)
  }
  expect(pictures.filter(([, , referer]) => referer !== undefined), 'none with a Referer').toEqual([])
})

// Tapas: Solo Leveling (anilist:105398), its two windows of rows as recorded and the pages of its Episode 0, its wait or
// pay Episode 4 and its bought Special Episode 21 (tests/fixtures/tapas); an episode Tapas never answered is made here
// from Episode 0's page and answered through the page's `specTapas`. Its rows: five specials, then Episodes 19, 4, 3, 2,
// 1 and 0, of which 0 to 3 are free.

const SOLO_LEVELING = 'ag:(anilist:105398)'
const EPISODES = { 0: 2095753, 1: 2099900, 2: 2099901, 3: 2099907, 4: 2099909, 19: 2100125 } as const
const episode = (id: number) => `tapas:en.solo_leveling_comic-${id}`
const tapasReader = (id: number) => `${origin}/read/${SOLO_LEVELING}/${episode(id)}`
const tapasAt = (id: number) => `https://tapas.io/episode/${id}`
const EPISODE_0_PAGE = readFileSync(join(ROOT, 'tests', 'fixtures', 'tapas', 'pages', 'solo-leveling-2095753.html'), 'utf-8')

/** An answer of Tapas's for an episode's address (tests/fake-fetch.ts): its status, and a recorded page by its file's name or a page of its own. */
type TapasAnswer = { status: number, page?: string, body?: string }

/** Has Tapas answer `answers` by episode address, from the next load on, over its recorded answers. */
const answerTapas = (page: Page, answers: Record<string, TapasAnswer>) =>
  page.addInitScript(answers => Object.assign(window, { specTapas: answers }), answers)

/** An episode's page Tapas never answered, made from Episode 0's, its 31 pictures: `id`, `title`, and its neighbours, -1 for none. */
const madeEpisode = (id: number, title: string, previous: number, next: number) => [
  ['id="episode-2095753"', `id="episode-${id}"`], ['data-ep-id="2095753"', `data-ep-id="${id}"`], ['data-ep-title="Episode 0"', `data-ep-title="${title}"`],
  ['data-prev-id="-1"', `data-prev-id="${previous}"`], ['data-next-id="2099900"', `data-next-id="${next}"`],
].reduce((made, [from, to]) => {
  if (!made.includes(from!)) throw new Error(`Episode 0's page has no ${from}`)
  return made.replace(from!, to!)
}, EPISODE_0_PAGE)
/** Episodes 1, 2 and 3 as Tapas orders them, between Episode 0 and the wait or pay Episode 4. */
const madeFreeEpisodes = (page: Page) => answerTapas(page, {
  [tapasAt(EPISODES[1])]: { status: 200, body: madeEpisode(EPISODES[1], 'Episode 1', EPISODES[0], EPISODES[2]) },
  [tapasAt(EPISODES[2])]: { status: 200, body: madeEpisode(EPISODES[2], 'Episode 2', EPISODES[1], EPISODES[3]) },
  [tapasAt(EPISODES[3])]: { status: 200, body: madeEpisode(EPISODES[3], 'Episode 3', EPISODES[2], EPISODES[4]) },
})

/** Every read of episode `id`'s page the page asked through the relay since it loaded. */
const episodeReads = async (page: Page, id: number) => (await relayed(page)).filter(url => url.startsWith(`${tapasAt(id)}?`))

/** Opens Tapas's episode `id` in the reader and waits for its boxes, `count` of them. */
const openEpisode = async (page: Page, id: number, count: number) => {
  await page.goto(tapasReader(id))
  await expect(boxes(page)).toHaveCount(count, { timeout: 30_000 })
}
/** Waits for the rows of the book, which answer after a chapter's page, by the step they draw. */
const stepTo = (page: Page, which: 'Previous' | 'Next', id: number) =>
  expect(bottomBar(page).getByRole('link', { name: new RegExp(`${which} chapter`) })).toHaveAttribute('href', `/read/${SOLO_LEVELING}/${episode(id)}`, { timeout: 30_000 })

const boxSizes = (page: Page, count = 3) => boxes(page).evaluateAll((boxes, count) => boxes.slice(0, count).map(box => {
  const { width, height } = box.getBoundingClientRect()
  return [Math.round(width), Math.round(height)]
}), count)
const drawn = (page: Page, index: number) => boxes(page).nth(index).locator('img').evaluate(image => (image as HTMLImageElement).naturalWidth)

test('Solo Leveling\'s Episode 0 opens with its 31 boxes at their sizes, 940 wide, every picture asked of us-a.tapas.io alone, with no Referer', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  const asked: Promise<[string, string | undefined]>[] = []
  page.on('request', request => {
    if (request.resourceType() === 'image' && !request.url().startsWith(origin)) asked.push(request.allHeaders().then(headers => [request.url(), headers.referer]))
  })
  await openEpisode(page, EPISODES[0], 31)
  expect(await boxSizes(page), 'its own sizes, at its own width').toEqual([[940, 1372], [940, 1874], [940, 1874]])
  expect(await strip(page).evaluate(strip => strip.getBoundingClientRect().width)).toBe(940)
  await expect.poll(() => drawn(page, 0)).toBeGreaterThan(0)
  await expect(strip(page).locator('img').first(), 'the address the page gives').toHaveAttribute('src', 'https://us-a.tapas.io/pc/5a/9e434306-ddfd-4d59-b772-2dde73767494.jpg?__token__=exp=1797007553~acl=/pc/5a/9e434306-ddfd-4d59-b772-2dde73767494.jpg*~hmac=644434cc9903527a6adce9fc57faf6cda3f122eb83cbcb94a8a57d68d29ad252&version=v4')
  expect(await strip(page).locator('img').evaluateAll(images => images.every(image => (image as HTMLImageElement).src.startsWith('https://us-a.tapas.io/pc/'))), 'every picture drawn on us-a.tapas.io').toBe(true)
  expect(await episodeReads(page, EPISODES[0]), 'its page, read once and afresh').toEqual([expect.stringMatching(/^https:\/\/tapas\.io\/episode\/2095753\?_=\w+$/)])
  await page.setViewportSize({ width: 390, height: 844 })
  await expect.poll(() => boxSizes(page), 'the screen\'s width on a phone').toEqual([[390, 569], [390, 778], [390, 778]])
  const pictures = (await Promise.all(asked)).filter(([url]) => url.includes('/pc/'))
  expect(pictures.length, 'the control: pictures asked').toBeGreaterThan(2)
  expect(pictures.filter(([url]) => !TAPAS_PICTURES.test(url)), 'none of another host').toEqual([])
  expect(pictures.filter(([, referer]) => referer !== undefined), 'none with a Referer').toEqual([])
})

test('the Villains\' Prologue\'s GIFs are drawn at the addresses its page gives, moving with reduced motion on too', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  // a link to an episode of another series than the book's: no row names it, and its page is read all the same
  await page.goto(`${origin}/read/${SOLO_LEVELING}/tapas:en.villains_are_destined_to_die-1901076`)
  await expect(boxes(page)).toHaveCount(62, { timeout: 30_000 })
  const first = strip(page).locator('img').first()
  await expect(first, 'its first picture, a GIF').toHaveAttribute('src', 'https://us-a.tapas.io/pc/bb/50650042-0a19-4d23-8152-b377ba9ecfb0.gif?__token__=exp=1797011805~acl=/pc/bb/50650042-0a19-4d23-8152-b377ba9ecfb0.gif*~hmac=fbf082fc1d0a133f281c10149648e18282827adf1e46c83d3d06027d770f87a2&version=v4')
  expect(await boxSizes(page, 2), 'each at its size, 940 wide').toEqual([[940, 792], [940, 484]])
  await expect.poll(() => drawn(page, 0)).toBeGreaterThan(0)
  const box = (await boxes(page).first().boundingBox())!
  const frames = new Set<string>()
  for (let shot = 0; shot < 8 && frames.size < 2; shot++) {
    frames.add((await page.screenshot({ clip: { x: box.x + box.width / 2, y: box.y + box.height / 2, width: 4, height: 4 } })).toString('base64'))
    await page.waitForTimeout(70)
  }
  expect(frames.size, 'it moves, as Tapas draws it').toBe(2)
  expect(await strip(page).locator('img').evaluateAll(images => images.filter(image => /\.gif\?/.test((image as HTMLImageElement).src)).length), 'the control: GIFs among the pictures on the page').toBeGreaterThan(1)
})

for (const [size, options] of [
  ['1440 px', { viewport: { width: 1440, height: 900 } }],
  ['a phone', { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }],
] as const) {
  test.describe(size, () => {
    test.use(options)

    // Read on Tapas, a link to the episode's page in a new tab, became Log in to Tapas, the owner's words of 2026-12-12:
    // on a device stub has not found logged in to Tapas, a locked episode offers its log in and no link
    test('a wait or pay Tapas row, its icon and the reader\'s panel open the reader in this tab, on Tapas did not open this chapter and Log in to Tapas', async ({ page }) => {
      const lineShown = async (how: string) => {
        // the icon names the book as the page names it
        await expect(page, how).toHaveURL(new RegExp(`/read/ag:\\([^/]*anilist:105398[^/]*\\)/${episode(EPISODES[4]).replaceAll('.', '\\.')}$`))
        await expect(line(page).locator('p'), how).toHaveText('Tapas did not open this chapter', { timeout: 30_000 })
        await expect(line(page).getByRole('button', { name: 'Log in to Tapas' }), how).toHaveClass(/primary/)
        await expect(line(page).getByRole('link'), `${how}: no Read on Tapas`).toHaveCount(0)
        expect(page.context().pages(), `${how}: no other tab`).toHaveLength(1)
        expect(await overflowX(page), `${how}: nothing sideways`).toBe(0)
      }
      await page.goto(`${origin}/title/${SOLO_LEVELING}`)
      const row = page.locator('[data-chapters] .chapter').nth(6)
      await expect(row.locator('.label')).toHaveText('Ch 4', { timeout: 30_000 })
      await expect(row.locator('.platform .lock'), 'the control: a row that needs an account').toHaveCount(1)
      await row.locator('a.open').click({ position: { x: 4, y: 4 } })
      await lineShown('its row')
      await page.goBack()
      await expect(row.locator('.label')).toHaveText('Ch 4', { timeout: 30_000 })
      await row.locator('a.platform').click()
      await lineShown('its icon')

      await openEpisode(page, EPISODES[0], 31)
      await stepTo(page, 'Next', EPISODES[1])
      await bottomBar(page).getByRole('button', { name: 'Chapters' }).click()
      await panel(page).locator('.chapter').filter({ has: page.locator('.label', { hasText: /^Ch 4$/ }) }).locator('a.open').click({ position: { x: 4, y: 4 } })
      await lineShown('the panel\'s row')
      expect(await episodeReads(page, EPISODES[4]), 'its page, read once').toHaveLength(1)
    })
  })
}

// its line's Read on Tapas became Log in to Tapas (the owner's words of 2026-12-12), so the line is read by that button
test('Next from the last free episode opens the wait or pay one\'s page inside stub, as its card does; read ahead at 85 percent asks nothing for it, and nothing is read twice', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await madeFreeEpisodes(page)
  await openEpisode(page, EPISODES[3], 31)
  await stepTo(page, 'Next', EPISODES[4])
  const card = page.locator('.end .card')
  await expect(card, 'the next chapter\'s card').toHaveAttribute('href', `/read/${SOLO_LEVELING}/${episode(EPISODES[4])}`)
  await expect(card.locator('.number')).toHaveText('Ch 4')
  await readTo(page, 90)
  await page.waitForTimeout(1_500)
  expect(await episodeReads(page, EPISODES[4]), 'nothing read ahead').toEqual([])
  await page.mouse.click(720, 450)
  await expect.poll(() => shown(bottomBar(page))).toBe(true)
  await bottomBar(page).getByRole('link', { name: /Next chapter/ }).click()
  await expect(page).toHaveURL(tapasReader(EPISODES[4]))
  await expect(line(page).locator('p')).toHaveText('Tapas did not open this chapter', { timeout: 30_000 })
  await expect(line(page).getByRole('button', { name: 'Log in to Tapas' })).toBeVisible()
  await page.goBack()
  await expect(page).toHaveURL(tapasReader(EPISODES[3]))
  await expect(boxes(page)).toHaveCount(31)
  await card.click()
  await expect(page).toHaveURL(tapasReader(EPISODES[4]))
  await expect(line(page).locator('p')).toHaveText('Tapas did not open this chapter')
  await page.waitForTimeout(1_500)
  expect(await episodeReads(page, EPISODES[4]), 'its page read once, by Next, and never again').toHaveLength(1)
})

test('Previous and Next follow the episodes Tapas\'s page names where a row holds them, never across the gap between the list\'s windows; WEBTOON keeps its rows\' order', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  // Episode 1 naming Episode 3 after it, where the rows have Episode 2
  await answerTapas(page, {
    [tapasAt(EPISODES[1])]: { status: 200, body: madeEpisode(EPISODES[1], 'Episode 1', EPISODES[0], EPISODES[3]) },
    [tapasAt(EPISODES[3])]: { status: 200, body: madeEpisode(EPISODES[3], 'Episode 3', EPISODES[2], EPISODES[4]) },
    // the last row of the first window, named here free, between two episodes no row holds
    [tapasAt(EPISODES[19])]: { status: 200, body: madeEpisode(EPISODES[19], 'Episode 19', 2100124, 2100126) },
  })
  await openEpisode(page, EPISODES[1], 31)
  await stepTo(page, 'Next', EPISODES[3])
  await stepTo(page, 'Previous', EPISODES[0])
  await page.keyboard.press('ArrowRight')
  await expect(page, 'the arrow too').toHaveURL(tapasReader(EPISODES[3]))

  await openEpisode(page, EPISODES[19], 31)
  // the rows answer after the pictures: the panel's rows drawn, the steps had their chance
  await expect(bottomBar(page).getByRole('button', { name: 'Chapters' })).toBeVisible({ timeout: 30_000 })
  await expect(page.locator('.end > .out'), 'the end as at the newest chapter').toHaveText('Read on Tapas', { timeout: 30_000 })
  await expect(page.getByRole('link', { name: 'Read on Tapas' }), 'the end\'s alone, none in the bar').toHaveCount(1)
  await expect(bottomBar(page).getByRole('link', { name: /(Previous|Next) chapter/ }), 'no step across the gap, where the rows have Episode 4 and Special Episode 2').toHaveCount(0)
  await expect(page.locator('.end .card'), 'no card').toHaveCount(0)
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowLeft')
  await page.waitForTimeout(500)
  expect(page.url(), 'the arrows open nothing').toBe(tapasReader(EPISODES[19]))

  // Episode 4 as recorded: Tapas filters it, and names Episode 3 before it and Episode 5, which no row holds, after it
  await page.goto(tapasReader(EPISODES[4]))
  await stepTo(page, 'Previous', EPISODES[3])
  await expect(line(page).locator('p')).toHaveText('Tapas did not open this chapter')
  await expect(bottomBar(page).getByRole('link', { name: /Next chapter/ }), 'not Episode 19, the next row').toHaveCount(0)
})

test('a Tapas episode no row names shows Tapas did not open this chapter and Read on Tapas inside Stub, asked once', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto(tapasReader(999999999))
  await expect(line(page).locator('p')).toHaveText('Tapas did not open this chapter', { timeout: 30_000 })
  await expect(line(page).getByRole('link', { name: 'Read on Tapas' }), 'the requested edition and episode').toHaveAttribute('href', `/read/${SOLO_LEVELING}/${episode(999999999)}?viewer=publisher`)
  await expect(line(page).getByRole('button'), 'no Retry').toHaveCount(0)
  await page.waitForTimeout(1_500)
  expect(await episodeReads(page, 999999999), 'asked once').toHaveLength(1)
})

test('a Tapas episode read to 40 percent opens there again after a reload', async ({ page }) => {
  test.setTimeout(90_000)
  await page.setViewportSize({ width: 1440, height: 900 })
  await openEpisode(page, EPISODES[0], 31)
  await readOn(page, 40)
  await expect.poll(() => keptPlaces(page), 'kept by its address').toEqual([[episode(EPISODES[0]), 400, 1000, expect.any(Number)]])
  const first = await pictureAtTop(page)
  await page.reload()
  await expect(boxes(page)).toHaveCount(31, { timeout: 30_000 })
  await expect(place(page), 'a reload').toHaveText('40%')
  const again = await pictureAtTop(page)
  expect(again[0], 'the same picture').toBe(first[0])
  expect(Math.abs(again[1] - first[1]), 'as far into it').toBeLessThanOrEqual(1)
})

test('reading a Tapas episode past 85 percent raises stub\'s list by its own number, not at 84', async ({ page }) => {
  test.setTimeout(90_000)
  await page.setViewportSize({ width: 1440, height: 900 })
  await track(page, 1, SOLO_LEVELING)
  await madeFreeEpisodes(page)
  await openEpisode(page, EPISODES[2], 31)
  await expect(count(page)).toHaveValue('1', { timeout: 30_000 })
  await readOn(page, 84)
  await page.waitForTimeout(1_500)
  await expect(count(page), 'the control: 84 percent').toHaveValue('1')
  await readOn(page, 86)
  await expect(count(page), 'Episode 2 read').toHaveValue('2')
})

// A Tapas picture's address answers until the `exp` in it, an hour after its page was read, and 403 past it (the
// design's requests 23 to 25): here past `clock.now`, which each test moves. Episode 0's first read gives addresses
// signed until EXP_1, its read again (recorded) EXP_2, and a third, made from it, EXP_3
const [EXP_1, EXP_2, EXP_3] = [1797007553, 1797008049, 1797011649]
const EPISODE_0_AGAIN = readFileSync(join(ROOT, 'tests', 'fixtures', 'tapas', 'pages', 'solo-leveling-2095753-again.html'), 'utf-8')
const READ_AGAIN = { status: 200, page: 'solo-leveling-2095753-again.html' }
const READ_THIRD = { status: 200, body: EPISODE_0_AGAIN.replaceAll(`exp=${EXP_2}`, `exp=${EXP_3}`) }
/** Answers Tapas's pictures as Tapas does at the time `clock.now`, in seconds, and keeps every address asked. */
const expiringPictures = async (page: Page, clock: { now: number }) => {
  const asked: string[] = []
  await page.route(TAPAS_PICTURES, route => {
    const url = route.request().url()
    asked.push(url)
    return Number(/exp=(\d+)/.exec(url)?.[1]) > clock.now ? route.fulfill(tapasPicture(url)) : route.fulfill({ status: 403, body: '' })
  })
  return asked
}
type Spec = { specAnswers: unknown[], specRelease?: () => void }
/**
 * Has Episode 0's reads take the page's `specAnswers` in turn, the last answering every read after: its page as
 * recorded, then `answers`. A spec adds to them as it goes, a held read too (`holdRead`).
 */
const episode0Reads = (page: Page, answers: TapasAnswer[]) => page.addInitScript(([address, answers]) => {
  let reads = 0
  const spec = window as unknown as Spec
  spec.specAnswers = [{ status: 200, page: 'solo-leveling-2095753.html' }, ...answers]
  Object.assign(window, { specTapas: { get [address]() { return spec.specAnswers[Math.min(reads++, spec.specAnswers.length - 1)] } } })
}, [tapasAt(EPISODES[0]), answers] as const)
/** Has Episode 0's next read wait until the page's `specRelease`, then answer `answer`. */
const holdRead = (page: Page, answer: TapasAnswer) => page.evaluate(answer => {
  const spec = window as unknown as Spec
  spec.specAnswers.push(new Promise(resolve => { spec.specRelease = () => resolve(answer) }))
}, answer)
/** Opens Episode 0 within its hour, its first three pictures drawn, then moves the time past it. */
const expired = async (page: Page, clock: { now: number }) => {
  clock.now = EXP_1 - 1_800
  await openEpisode(page, EPISODES[0], 31)
  for (const index of [0, 1, 2]) await expect.poll(() => drawn(page, index), `picture ${index + 1}, in its hour`).toBeGreaterThan(0)
  clock.now = EXP_1 + 40
}
/** The path of each picture's address, which a read again keeps. */
const pathOf = (url: string) => new URL(url).pathname
/** Episode 0's pictures' paths, in order. */
const EPISODE_0_PATHS = [...EPISODE_0_PAGE.matchAll(/data-src="https:\/\/us-a\.tapas\.io(\/pc\/[^?"]+)\?/g)].map(([, path]) => path!)
/** The hour of each address picture `index` was asked at, by its `exp`, in order. */
const hours = (asked: readonly string[], index: number) => asked.filter(url => pathOf(url) === EPISODE_0_PATHS[index]).map(url => Number(/exp=(\d+)/.exec(url)?.[1]))
const topOf = (page: Page, index: number) => page.evaluate(index => [scrollY, document.querySelectorAll('ol.strip > li')[index]!.getBoundingClientRect().top], index)

test('past its hour a Tapas picture fails, and one fresh read of its page gives the strip new addresses: it draws, the place unmoved, the pictures drawn not asked again, and an hour later again', async ({ page }) => {
  test.setTimeout(90_000)
  await page.setViewportSize({ width: 1440, height: 900 })
  const clock = { now: 0 }
  const asked = await expiringPictures(page, clock)
  await episode0Reads(page, [READ_AGAIN, READ_THIRD])
  await expired(page, clock)
  const drawnPaths = await strip(page).locator('img').evaluateAll(images => images.map(image => new URL((image as HTMLImageElement).src).pathname))
  expect(drawnPaths.length, 'the control: pictures drawn in the hour').toBeGreaterThanOrEqual(3)
  // pictures 4 and 5 come on the page at once, past the hour, and fail together
  await page.evaluate(() => scrollTo({ top: 3_600, behavior: 'instant' }))
  const before = await topOf(page, 2)
  for (const index of [3, 4]) {
    await expect.poll(() => drawn(page, index), `picture ${index + 1}, drawn`).toBeGreaterThan(0)
    expect(hours(asked, index), `picture ${index + 1}: refused past the hour, then asked at its new address`).toEqual([EXP_1, EXP_2])
  }
  expect(await episodeReads(page, EPISODES[0]), 'its page read again once, for both').toHaveLength(2)
  const after = await topOf(page, 2)
  expect(Math.abs(after[0]! - before[0]!), 'the window unmoved').toBeLessThanOrEqual(1)
  expect(Math.abs(after[1]! - before[1]!), 'picture 3 unmoved').toBeLessThanOrEqual(1)
  for (const path of drawnPaths) expect(asked.filter(url => pathOf(url) === path), `${path}: asked once`).toHaveLength(1)

  // an hour on, pictures further down fail past the second read's hour, and the page is read once more
  clock.now = EXP_2 + 40
  await page.evaluate(() => scrollTo({ top: 9_000, behavior: 'instant' }))
  await expect.poll(() => drawn(page, 5), 'picture 6, drawn').toBeGreaterThan(0)
  expect(hours(asked, 5), 'picture 6: refused past the second hour, then asked at its third address').toEqual([EXP_2, EXP_3])
  expect(await episodeReads(page, EPISODES[0]), 'its page read a third time').toHaveLength(3)
})

test('a Tapas picture that gave up before the fresh read answers loads at its new address once it does, with no press', async ({ page }) => {
  test.setTimeout(90_000)
  await page.setViewportSize({ width: 1440, height: 900 })
  const clock = { now: 0 }
  const asked = await expiringPictures(page, clock)
  await episode0Reads(page, [])
  await expired(page, clock)
  await holdRead(page, READ_AGAIN)
  await page.evaluate(() => scrollTo({ top: 1_800, behavior: 'instant' }))
  const fourth = boxes(page).nth(3)
  await expect(fourth.getByRole('button', { name: 'Retry' }), 'picture 4, while its page is read').toBeVisible({ timeout: 20_000 })
  expect(hours(asked, 3), 'once, then three more').toEqual([EXP_1, EXP_1, EXP_1, EXP_1])
  await page.evaluate(() => (window as unknown as Spec).specRelease!())
  await expect.poll(() => drawn(page, 3), 'drawn').toBeGreaterThan(0)
  expect(hours(asked, 3).at(-1), 'at its new address').toBe(EXP_2)
  expect(await episodeReads(page, EPISODES[0]), 'read afresh once').toHaveLength(2)
})

// the fresh read gives the strip nothing new: the same addresses, as with no fresh read, a failure, or another list
for (const [how, again] of [
  ['a fresh read giving the same addresses', { status: 200, page: 'solo-leveling-2095753.html' }],
  ['a fresh read that fails', { status: 500 }],
  ['a fresh read listing a picture of another height', { status: 200, body: EPISODE_0_AGAIN.replace(' height="1372"', ' height="1373"') }],
] as const) {
  test(`past its hour, with ${how}, a Tapas picture retries as any other and ends on Retry, the page read afresh once; Retry pressed reads it afresh again`, async ({ page }) => {
    test.setTimeout(90_000)
    await page.setViewportSize({ width: 1440, height: 900 })
    const clock = { now: 0 }
    const asked = await expiringPictures(page, clock)
    await episode0Reads(page, [again])
    await expired(page, clock)
    await page.evaluate(() => scrollTo({ top: 1_800, behavior: 'instant' }))
    const fourth = boxes(page).nth(3)
    await expect(fourth.getByRole('button', { name: 'Retry' }), 'picture 4').toBeVisible({ timeout: 20_000 })
    expect(hours(asked, 3), 'once, then three more, each refused').toEqual([EXP_1, EXP_1, EXP_1, EXP_1])
    await page.waitForTimeout(1_000)
    expect(await episodeReads(page, EPISODES[0]), 'read afresh once, not once a try').toHaveLength(2)

    await page.evaluate(answer => (window as unknown as Spec).specAnswers.push(answer), READ_AGAIN)
    await fourth.getByRole('button', { name: 'Retry' }).click()
    // where the press scrolled the button to
    const before = await topOf(page, 3)
    await expect.poll(() => drawn(page, 3), 'Retry pressed: its page read afresh, and it draws').toBeGreaterThan(0)
    expect(hours(asked, 3).at(-1), 'at its new address').toBe(EXP_2)
    expect(await episodeReads(page, EPISODES[0])).toHaveLength(3)
    const after = await topOf(page, 3)
    expect([Math.abs(after[0]! - before[0]!), Math.abs(after[1]! - before[1]!)], 'the window and picture 4 unmoved').toEqual([0, 0])
  })
}

/** Scrolls the window back over the first pictures, drawn, on to new ones far down, then to picture 4, a pause at each. */
const scrollAbout = async (page: Page) => {
  for (const top of [0, 9_000, 1_800]) {
    await page.evaluate(top => scrollTo({ top, behavior: 'instant' }), top)
    await page.waitForTimeout(400)
  }
}
/** Has picture `index` of Episode 0 refused at every address, the others answered as any, and keeps every address asked. */
const failingPicture = async (page: Page, index: number) => {
  const asked: string[] = []
  await page.route(TAPAS_PICTURES, route => {
    const url = route.request().url()
    asked.push(url)
    return route.fulfill(pathOf(url) === EPISODE_0_PATHS[index] ? { status: 500, body: '' } : tapasPicture(url))
  })
  return asked
}

// a picture drawn again, back on the page, and a new one drawn are no sign that new addresses would help
for (const [how, again] of [
  ['new addresses', READ_AGAIN],
  ['the same addresses', { status: 200, page: 'solo-leveling-2095753.html' }],
  ['a failure', { status: 500 }],
] as const) {
  test(`within its hour, a Tapas picture refused at every address reads its page afresh once, the read giving ${how}, however the viewer scrolls back over the pictures drawn and on to new ones`, async ({ page }) => {
    test.setTimeout(90_000)
    await page.setViewportSize({ width: 1440, height: 900 })
    await failingPicture(page, 3)
    await episode0Reads(page, [again])
    await openEpisode(page, EPISODES[0], 31)
    for (const index of [0, 1, 2]) await expect.poll(() => drawn(page, index), `picture ${index + 1}`).toBeGreaterThan(0)
    await page.evaluate(() => scrollTo({ top: 1_800, behavior: 'instant' }))
    await expect.poll(() => episodeReads(page, EPISODES[0]), 'picture 4 refused: its page read afresh').toHaveLength(2)
    const retry = boxes(page).nth(3).getByRole('button', { name: 'Retry' })
    for (let round = 0; round < 20 && !await retry.isVisible(); round++) await scrollAbout(page)
    await expect(retry, 'picture 4, after its tries').toBeVisible()
    for (let round = 0; round < 3; round++) await scrollAbout(page)
    expect(await episodeReads(page, EPISODES[0]), 'read afresh once').toHaveLength(2)
  })
}

test('past its hour, a Tapas picture that gave up before a fresh read giving the same addresses answers stays on Retry, not asked again', async ({ page }) => {
  test.setTimeout(90_000)
  await page.setViewportSize({ width: 1440, height: 900 })
  const clock = { now: 0 }
  const asked = await expiringPictures(page, clock)
  await episode0Reads(page, [])
  await expired(page, clock)
  await holdRead(page, { status: 200, page: 'solo-leveling-2095753.html' })
  await page.evaluate(() => scrollTo({ top: 1_800, behavior: 'instant' }))
  const retry = boxes(page).nth(3).getByRole('button', { name: 'Retry' })
  await expect(retry, 'picture 4, while its page is read').toBeVisible({ timeout: 20_000 })
  await page.evaluate(() => (window as unknown as Spec).specRelease!())
  await page.waitForTimeout(2_500)
  await expect(retry, 'the same addresses').toBeVisible()
  expect(hours(asked, 3), 'once, then three more, and no more').toEqual([EXP_1, EXP_1, EXP_1, EXP_1])
  expect(await episodeReads(page, EPISODES[0])).toHaveLength(2)
})

test('past its hour, a Tapas picture\'s Retry pressed while its page is read afresh, the viewer scrolling about, reads it no second time; it draws once the read answers', async ({ page }) => {
  test.setTimeout(90_000)
  await page.setViewportSize({ width: 1440, height: 900 })
  const clock = { now: 0 }
  const asked = await expiringPictures(page, clock)
  await episode0Reads(page, [])
  await expired(page, clock)
  await holdRead(page, READ_AGAIN)
  await page.evaluate(() => scrollTo({ top: 1_800, behavior: 'instant' }))
  const retry = boxes(page).nth(3).getByRole('button', { name: 'Retry' })
  await expect(retry, 'picture 4, while its page is read').toBeVisible({ timeout: 20_000 })
  await retry.click()
  await expect.poll(() => hours(asked, 3), 'Retry pressed: asked again, refused').toHaveLength(5)
  for (let round = 0; round < 3; round++) await scrollAbout(page)
  expect(await episodeReads(page, EPISODES[0]), 'while its page is read').toHaveLength(2)
  await page.evaluate(() => (window as unknown as Spec).specRelease!())
  await expect.poll(() => drawn(page, 3), 'drawn').toBeGreaterThan(0)
  expect(hours(asked, 3).at(-1), 'at its new address').toBe(EXP_2)
  expect(await episodeReads(page, EPISODES[0]), 'read afresh once').toHaveLength(2)
})

test.describe('a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })

  /** Each box of the strip: R where it gave up and offers Retry, else a dot. */
  const gaveUp = (page: Page) => boxes(page).evaluateAll(boxes => boxes.map(box => box.classList.contains('failed') ? 'R' : '.').join(''))

  for (const [how, again] of [['answers new addresses', READ_AGAIN], ['fails', { status: 500 }]] as const) {
    test(`past its hour, Tapas pictures that give up three in a row while their page is read afresh keep the strip; the read ${how}`, async ({ page }) => {
      test.setTimeout(90_000)
      const clock = { now: 0 }
      const asked = await expiringPictures(page, clock)
      await episode0Reads(page, [])
      await expired(page, clock)
      await holdRead(page, again)
      await page.evaluate(() => scrollTo({ top: 6_000, behavior: 'instant' }))
      await expect.poll(() => gaveUp(page), { message: 'three in a row gave up, while the page is read', timeout: 30_000 }).toMatch(/RRR/)
      await page.waitForTimeout(1_000)
      await expect(line(page), 'the strip kept').toHaveCount(0)
      await expect(strip(page)).toBeVisible()
      const given = [...(await gaveUp(page)).matchAll(/R/g)].map(({ index }) => index)
      await page.evaluate(() => (window as unknown as Spec).specRelease!())
      if (again === READ_AGAIN) {
        for (const index of given) await expect.poll(() => drawn(page, index), `picture ${index + 1}, drawn`).toBeGreaterThan(0)
        expect(hours(asked, given[0]!).at(-1), 'at its new address').toBe(EXP_2)
        await expect(line(page)).toHaveCount(0)
      } else {
        await expect(line(page).locator('p'), 'then as any other platform\'s').toHaveText('Could not load this chapter')
      }
      expect(await episodeReads(page, EPISODES[0]), 'read afresh once').toHaveLength(2)
    })
  }
})

test('a WEBTOON picture that fails reads no page: it retries, then offers Retry', async ({ page }) => {
  test.setTimeout(90_000)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.route(PICTURES, route => route.request().url().endsWith('/2.jpg?type=q90') ? route.abort() : route.fulfill({ contentType: 'image/svg+xml', body: boxSvg(route.request().url()) }))
  await madeChapter312(page)
  await openChapter(page, EN_312, 30)
  await expect(boxes(page).nth(1).getByRole('button', { name: 'Retry' })).toBeVisible({ timeout: 20_000 })
  expect((await relayed(page)).filter(url => url.startsWith(built('en', 2154, 314))), 'its page, read once').toHaveLength(1)
})

// Log in to Tapas. FKN's window is made here (tests/read-page-window.ts), and so is tapas.io's page on the viewer's own
// session (tests/read-page-sessions.ts), which answers the page recorded signed out unless a spec gives it a page made
// logged in from a recorded one (tests/unit/sources/tapas/made-pages.ts), carrying a made email, user id and name.

const EPISODE_4_RECORDED = readFileSync(join(ROOT, 'tests', 'fixtures', 'tapas', 'pages', 'solo-leveling-2099909.html'), 'utf-8')
/** Episode 4 as an account gets it logged in before unlocking it: filtered, naming itself. */
const LOCKED_4 = loggedIn(EPISODE_4_RECORDED)
/** Episode 4 once the account unlocked it: Episode 0's 31 pictures under Episode 4's id and neighbours. */
const UNLOCKED_4 = loggedIn(madeEpisode(EPISODES[4], 'Episode 4', EPISODES[3], 2099910), { rental: true })
/** Episode 3 as Tapas filters it signed out, made from Episode 4's recorded page, and as the account unlocked it. */
const FILTERED_3 = [
  ['id="episode-2099909"', `id="episode-${EPISODES[3]}"`], ['data-ep-id="2099909"', `data-ep-id="${EPISODES[3]}"`],
  ['data-ep-title="Episode 4"', 'data-ep-title="Episode 3"'], ['data-prev-id="2099907"', `data-prev-id="${EPISODES[2]}"`],
  ['data-next-id="2099910"', `data-next-id="${EPISODES[4]}"`],
].reduce((made, [from, to]) => {
  if (!made.includes(from!)) throw new Error(`Episode 4's page has no ${from}`)
  return made.replace(from!, to!)
}, EPISODE_4_RECORDED)
const UNLOCKED_3 = loggedIn(madeEpisode(EPISODES[3], 'Episode 3', EPISODES[2], EPISODES[4]), { rental: true })
const LOG_IN_URL = 'https://tapas.io/account/signin?from=https://tapas.io/episode/2099909'
const WINDOW_DOMAINS = ['tapas.io', 'www.facebook.com', 'accounts.google.com']

type SessionAnswer = { status: number, body: string } | 'redirect'
type WindowSpec = { outcome?: string, held?: boolean, session?: Record<number, SessionAnswer> }
type WindowsSpec = { specWindow?: WindowSpec, specWindows?: unknown[], specTapasSessionAsked?: { url: string }[], specTapasFrames?: number }

/** Has the session answer `answers` by episode, from the next load on. */
const answerSession = (page: Page, answers: Record<number, SessionAnswer>) =>
  page.addInitScript(answers => Object.assign(window, { specTapasSession: answers }), answers)
/**
 * Tapas connected on this device, as by a log in on an earlier visit: by the top document alone, as an init script runs
 * in every frame too, and a frame of stub's origin loaded later (a sign out's) would connect it again.
 */
const connected = (page: Page) => page.addInitScript(() => { if (window === window.top) localStorage.setItem('stub.sessions', JSON.stringify(['tapas'])) })
/** FKN's window from the next load on: the outcome it ends on, held until `release`, and what the session answers after it. */
const windowEnds = (page: Page, spec: WindowSpec) => page.addInitScript(spec => Object.assign(window, { specWindow: spec }), spec)
const release = (page: Page, spec: WindowSpec = {}) => page.evaluate(spec => {
  const windows = window as unknown as WindowsSpec
  windows.specWindow = { ...windows.specWindow, held: false, ...spec }
}, spec)
/** Each window opened since the page loaded. */
const windowsOpened = (page: Page) => page.evaluate(() => (window as unknown as WindowsSpec).specWindows ?? [])
/** Each read on the session since the page loaded, of episode `id` or of any. */
const sessionReads = (page: Page, id?: number) => page.evaluate(id => ((window as unknown as WindowsSpec).specTapasSessionAsked ?? [])
  .filter(({ url }) => id === undefined || url.startsWith(`https://tapas.io/episode/${id}?`)), id)
/** How many times tapas.io's page loaded for the session. */
const framesLoaded = (page: Page) => page.evaluate(() => (window as unknown as WindowsSpec).specTapasFrames ?? 0)
/** The chapter's heading, in the top bar or the sidebar. */
const heading = (page: Page) => page.locator('.bar.top h1, .side h1')
/** Every key and value this page keeps in either storage, as one string each. */
const storedText = (page: Page) => page.evaluate(() => [localStorage, sessionStorage].flatMap(storage =>
  Object.keys(storage).map(key => `${key}=${storage.getItem(key)}`)))
/** Opens `path` in this tab with no load, as a link in the page does. */
const inPage = (page: Page, path: string) => page.evaluate(path => {
  history.pushState(null, '', path)
  dispatchEvent(new PopStateEvent('popstate'))
}, path)
/** Opens episode `id` in this tab with no load. */
const goInPage = (page: Page, id: number) => inPage(page, `/read/${SOLO_LEVELING}/${episode(id)}`)

for (const [size, options] of [
  ['1440 px', { viewport: { width: 1440, height: 900 } }],
  ['a phone', { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }],
] as const) {
  test.describe(`Log in to Tapas, ${size}`, () => {
    test.use(options)

    test('a locked episode offers Log in to Tapas alone; its window opens on Tapas\'s own log in, the button Logging in while it is open, then the episode is read on the session and drawn, nothing of the account kept', async ({ page }) => {
      await windowEnds(page, { outcome: 'authed', held: true, session: { [EPISODES[4]]: { status: 200, body: UNLOCKED_4 } } })
      await page.goto(tapasReader(EPISODES[4]))
      await expect(line(page).locator('p')).toHaveText('Tapas did not open this chapter', { timeout: 30_000 })
      const logIn = line(page).getByRole('button', { name: 'Log in to Tapas' })
      await expect(logIn).toHaveClass(/primary/)
      await expect(line(page).getByRole('button'), 'one button').toHaveCount(1)
      await expect(line(page).getByRole('link'), 'no Read on Tapas').toHaveCount(0)
      expect(await sessionReads(page), 'nothing asked of a session not connected').toEqual([])

      await logIn.click()
      const busy = line(page).getByRole('button', { name: 'Logging in' })
      await expect(busy).toHaveAttribute('aria-busy', 'true')
      await expect(busy).toBeDisabled()
      await expect(line(page).locator('p'), 'the same line').toHaveText('Tapas did not open this chapter')
      expect(await windowsOpened(page)).toEqual([{ id: 'tapas-login', url: LOG_IN_URL, domains: WINDOW_DOMAINS }])
      await busy.click({ force: true })
      expect(await windowsOpened(page), 'a press while it is open opens nothing').toHaveLength(1)
      expect(await sessionReads(page), 'nothing read while it is open').toEqual([])

      await release(page)
      await expect(boxes(page)).toHaveCount(31, { timeout: 30_000 })
      await expect(strip(page).locator('img').first()).toHaveAttribute('src', /^https:\/\/us-a\.tapas\.io\/pc\//)
      expect(await sessionReads(page, EPISODES[4]), 'read once on the session, with its cookies and no redirect followed').toEqual([
        { url: expect.stringMatching(/^https:\/\/tapas\.io\/episode\/2099909\?_=[\w-]+$/), credentials: 'include', redirect: 'manual' },
      ])
      expect(await framesLoaded(page), 'tapas.io\'s page loaded for it').toBe(1)
      expect(await page.evaluate(() => JSON.parse(localStorage.getItem('stub.sessions') ?? '[]')), 'connected on this device').toContain('tapas')
      const kept = await storedText(page)
      expect(kept.some(entry => entry.startsWith('stub.site-status=')), 'the control: the log in is remembered').toBe(true)
      expect(kept.filter(entry => entry.includes(EMAIL) || entry.includes(NAME) || new RegExp(`(?<!\\d)${USER_ID}(?!\\d)`).test(entry)), 'nothing of the account').toEqual([])
      expect(await overflowX(page)).toBe(0)
    })

    test('a window the browser blocked says so and offers Log in to Tapas again; one closed with the session logged out offers it again too', async ({ page }) => {
      await windowEnds(page, { outcome: 'blocked' })
      await page.goto(tapasReader(EPISODES[4]))
      await line(page).getByRole('button', { name: 'Log in to Tapas' }).click({ timeout: 30_000 })
      await expect(line(page).locator('p')).toHaveText('The browser blocked the sign-in window: allow pop-ups, then press Log in again.')
      await expect(line(page).getByRole('button', { name: 'Log in to Tapas' })).toBeEnabled()
      expect(await page.evaluate(() => localStorage.getItem('stub.sessions')), 'nothing connected').toBeNull()
      expect(await sessionReads(page)).toEqual([])

      await release(page, { outcome: 'closed' })
      await line(page).getByRole('button', { name: 'Log in to Tapas' }).click()
      await expect.poll(() => sessionReads(page, EPISODES[4]), { message: 'read on the session it connected', timeout: 30_000 }).toHaveLength(1)
      await expect(line(page).locator('p')).toHaveText('Tapas did not open this chapter')
      await expect(line(page).getByRole('button', { name: 'Log in to Tapas' }), 'logged out there: Log in again').toBeVisible()
      expect(await windowsOpened(page)).toHaveLength(2)
      expect(await overflowX(page)).toBe(0)
    })

    test('logged in and still not opened, Read on Tapas opens the episode\'s own Tapas page in the same window: closed with nothing unlocked the line stays, unlocked there it draws', async ({ page }) => {
      await connected(page)
      await answerSession(page, { [EPISODES[4]]: { status: 200, body: LOCKED_4 } })
      await windowEnds(page, { outcome: 'closed', held: true })
      await page.goto(tapasReader(EPISODES[4]))
      const readOn = line(page).getByRole('button', { name: 'Read on Tapas' })
      await expect(readOn, 'read on the session before any window').toBeVisible({ timeout: 30_000 })
      await expect(line(page).locator('p')).toHaveText('Tapas did not open this chapter')
      await expect(line(page).getByRole('button', { name: 'Log in to Tapas' })).toHaveCount(0)
      await expect(line(page).getByRole('link'), 'no new tab').toHaveCount(0)
      expect(await windowsOpened(page), 'no window opened by itself').toEqual([])
      expect(await sessionReads(page, EPISODES[4])).toHaveLength(1)

      await readOn.click()
      await expect(readOn).toHaveAttribute('aria-busy', 'true')
      await expect(readOn).toBeDisabled()
      expect(await windowsOpened(page)).toEqual([{ id: 'tapas-unlock', url: tapasAt(EPISODES[4]), domains: WINDOW_DOMAINS }])
      await release(page)
      await expect.poll(() => sessionReads(page, EPISODES[4]), { message: 'read again once it closed', timeout: 30_000 }).toHaveLength(2)
      await expect(line(page).locator('p')).toHaveText('Tapas did not open this chapter')
      await expect(line(page).getByRole('button', { name: 'Read on Tapas' }), 'nothing unlocked: as it was').toBeEnabled()

      await release(page, { outcome: 'authed', session: { [EPISODES[4]]: { status: 200, body: UNLOCKED_4 } } })
      await line(page).getByRole('button', { name: 'Read on Tapas' }).click()
      await expect(boxes(page)).toHaveCount(31, { timeout: 30_000 })
      expect(await sessionReads(page, EPISODES[4])).toHaveLength(3)
      expect(await windowsOpened(page)).toHaveLength(2)
    })

    test('a log in that did not hold offers Read on Tapas inside Stub for the rest of the visit and Log in again on the next visit', async ({ page }) => {
      // the session still answers as recorded signed out
      await windowEnds(page, { outcome: 'authed' })
      await page.goto(tapasReader(EPISODES[4]))
      await line(page).getByRole('button', { name: 'Log in to Tapas' }).click({ timeout: 30_000 })
      const out = line(page).getByRole('link', { name: 'Read on Tapas' })
      await expect(out).toHaveAttribute('href', `/read/${SOLO_LEVELING}/${episode(EPISODES[4])}?viewer=publisher`, { timeout: 30_000 })
      await expect(out).not.toHaveAttribute('target', '_blank')
      await expect(line(page).getByRole('button'), 'no Log in again').toHaveCount(0)
      expect(await sessionReads(page, EPISODES[4])).toHaveLength(1)

      await goInPage(page, 2860622)
      await expect(line(page).getByRole('link', { name: 'Read on Tapas' }), 'another locked episode this visit').toHaveAttribute('href', `/read/${SOLO_LEVELING}/${episode(2860622)}?viewer=publisher`, { timeout: 30_000 })
      await expect(line(page).getByRole('button')).toHaveCount(0)
      expect(await sessionReads(page, 2860622), 'read on the session all the same').toHaveLength(1)
      expect(await windowsOpened(page), 'no second window').toHaveLength(1)

      await page.reload()
      await expect(line(page).getByRole('button', { name: 'Log in to Tapas' }), 'the control: a new visit').toBeVisible({ timeout: 30_000 })
    })

    test('Tapas turned off: the page says so with Settings, no Log in, and nothing is read on the session; turned on, the episode is read afresh', async ({ page }) => {
      test.setTimeout(90_000)
      await connected(page)
      await answerSession(page, { [EPISODES[4]]: { status: 200, body: LOCKED_4 } })
      await page.goto(tapasReader(EPISODES[4]))
      await expect(line(page).getByRole('button', { name: 'Read on Tapas' })).toBeVisible({ timeout: 30_000 })
      const other = await page.context().newPage()
      await other.route(url => !url.href.startsWith(origin), route => route.abort())
      await other.goto(`${origin}/settings`)
      await other.evaluate(() => localStorage.setItem('stub.sources.disabled', '["tapas"]'))
      await expect(line(page).locator('p')).toHaveText('Tapas is off')
      await expect(line(page).getByRole('link', { name: 'Settings' })).toBeVisible()
      await expect(line(page).getByRole('button')).toHaveCount(0)
      // what this tab read before it was off is not drawn again: it is asked again, on the session it reads now
      await other.evaluate(() => localStorage.removeItem('stub.sources.disabled'))
      await expect.poll(() => sessionReads(page, EPISODES[4]), { message: 'read afresh once on again', timeout: 30_000 }).toHaveLength(2)
      await expect(line(page).getByRole('button', { name: 'Read on Tapas' })).toBeVisible({ timeout: 30_000 })
      await other.evaluate(() => localStorage.setItem('stub.sources.disabled', '["tapas"]'))
      await expect(line(page).locator('p')).toHaveText('Tapas is off', { timeout: 30_000 })
      await page.reload()
      await expect(line(page).locator('p')).toHaveText('Tapas is off', { timeout: 30_000 })
      await page.waitForTimeout(1_500)
      expect(await sessionReads(page), 'nothing read on the session once off').toEqual([])
      expect(await framesLoaded(page), 'no page of tapas.io loaded').toBe(0)
      await other.evaluate(() => localStorage.removeItem('stub.sources.disabled'))
      await other.close()
    })

    test('an episode unlocked on the account and read on the session counts and keeps its place as any chapter', async ({ page }) => {
      test.setTimeout(90_000)
      await track(page, 3, SOLO_LEVELING)
      await connected(page)
      await answerSession(page, { [EPISODES[4]]: { status: 200, body: UNLOCKED_4 } })
      await openEpisode(page, EPISODES[4], 31)
      await expect(count(page)).toHaveValue('3', { timeout: 30_000 })
      await readOn(page, 40)
      await expect.poll(() => keptPlaces(page), 'kept by its address').toEqual([[episode(EPISODES[4]), 400, 1000, expect.any(Number)]])
      const first = await pictureAtTop(page)
      await page.reload()
      await expect(boxes(page)).toHaveCount(31, { timeout: 30_000 })
      await expect(place(page), 'a reload, read on the session again by itself').toHaveText('40%')
      const again = await pictureAtTop(page)
      expect([again[0], Math.abs(again[1] - first[1]) <= 1], 'the same picture, as far into it').toEqual([first[0], true])
      await readOn(page, 86)
      await expect(count(page), 'Episode 4 read').toHaveValue('4')
    })

    test('with the FKN extension, Log in to Tapas opens a plain popup on Tapas\'s own log in, Logging in until the viewer closes it, then the episode is read in stub\'s page on the browser\'s session', async ({ page }) => {
      await page.addInitScript(() => Object.assign(window, { specExtension: true }))
      await answerSession(page, { [EPISODES[4]]: { status: 200, body: UNLOCKED_4 } })
      await page.goto(tapasReader(EPISODES[4]))
      const logIn = line(page).getByRole('button', { name: 'Log in to Tapas' })
      await expect(logIn).toBeVisible({ timeout: 30_000 })
      const [popup] = await Promise.all([page.waitForEvent('popup'), logIn.click()])
      await expect.poll(() => popup.url(), 'Tapas\'s own log in, back to the episode').toBe(LOG_IN_URL)
      await expect(line(page).getByRole('button', { name: 'Logging in' })).toHaveAttribute('aria-busy', 'true')
      await page.waitForTimeout(1_000)
      await expect(line(page).getByRole('button', { name: 'Logging in' }), 'busy until it is closed').toBeVisible()
      expect(await sessionReads(page), 'nothing read while it is open').toEqual([])
      expect(await windowsOpened(page), 'no FKN window').toEqual([])

      await popup.close()
      await expect(boxes(page)).toHaveCount(31, { timeout: 30_000 })
      expect(await sessionReads(page, EPISODES[4]), 'read once, through the lib\'s fetch on the browser\'s cookies, with stub\'s reason').toEqual([{
        url: expect.stringMatching(/^https:\/\/tapas\.io\/episode\/2099909\?_=[\w-]+$/),
        credentials: 'include',
        redirect: 'manual',
        reason: 'Read the Tapas chapters your account can open, with your own tapas.io session',
      }])
      expect(await framesLoaded(page), 'no frame of tapas.io').toBe(0)
      expect(page.context().pages(), 'the popup gone, no other tab').toHaveLength(1)
    })

    test('a Tapas sign-in window stays the only one when the reader changes chapters', async ({ page }) => {
      await windowEnds(page, { outcome: 'closed', held: true })
      await page.goto(tapasReader(EPISODES[4]))
      await line(page).getByRole('button', { name: 'Log in to Tapas' }).click({ timeout: 30_000 })
      await expect(line(page).getByRole('button', { name: 'Logging in' })).toBeDisabled()
      await goInPage(page, 2860622)
      const button = line(page).getByRole('button')
      await expect(button).toBeVisible({ timeout: 30_000 })
      await expect(button, 'the same sign-in is still in progress').toBeDisabled()
      await expect(button).toHaveAttribute('aria-busy', 'true')
      await button.click({ force: true })
      expect(await windowsOpened(page)).toHaveLength(1)
      await release(page)
      await expect(line(page).getByRole('button', { name: 'Log in to Tapas' })).toBeEnabled({ timeout: 30_000 })
      expect(page.url()).toBe(tapasReader(2860622))
      await line(page).getByRole('button').click()
      await expect.poll(() => windowsOpened(page)).toHaveLength(2)
    })

    test('the Tapas settings card signs in through FKN and asks before signing out', async ({ page }) => {
      await windowEnds(page, { outcome: 'authed' })
      await page.goto(origin + '/settings#sources')
      const card = page.locator('[data-account="tapas"]')
      await expect(card).toContainText('Not connected', { timeout: 30_000 })
      await card.getByRole('button', { name: 'Sign in', exact: true }).click()
      await expect(card.getByRole('button', { name: 'Sign out of Tapas' })).toBeVisible()
      expect(await windowsOpened(page)).toEqual([{
        id: 'tapas-login', domains: WINDOW_DOMAINS, url: 'https://tapas.io/account/signin?from=https://tapas.io/episode/2095753',
      }])
      await card.getByRole('button', { name: 'Sign out of Tapas' }).click()
      await expect(card).toContainText('Sign out of Tapas in every fkn.app app?')
      await expect(card.getByRole('button', { name: 'Sign in', exact: true })).toHaveCount(0)
      await card.getByRole('button', { name: 'Yes, sign out' }).click()
      await expect(card).toContainText('Not connected')
      await expect(card.getByRole('button', { name: 'Sign in', exact: true })).toBeEnabled()
      expect(await overflowX(page)).toBe(0)
    })

    test('with the extension, Settings connects Tapas on this device, offers the site when signed out and disconnects here only', async ({ page }) => {
      await page.addInitScript(() => Object.assign(window, { specExtension: true }))
      await windowEnds(page, { outcome: 'unsupported' })
      await page.goto(origin + '/settings#sources')
      const card = page.locator('[data-account="tapas"]')
      await card.getByRole('button', { name: 'Connect', exact: true }).click({ timeout: 30_000 })
      await expect(card.getByRole('button', { name: 'Disconnect Tapas' })).toBeVisible()
      await expect(card.getByRole('button', { name: 'Sign out of Tapas' })).toHaveCount(0)
      await card.getByRole('button', { name: 'Disconnect Tapas' }).click()
      await expect(card).toContainText('Disconnect Tapas on this device?')
      await card.getByRole('button', { name: 'Yes, disconnect' }).click()
      await expect(card).toContainText('Not connected')
      await expect(card.getByRole('button', { name: 'Connect', exact: true })).toBeEnabled()
      await card.getByRole('button', { name: 'Connect', exact: true }).click()
      await expect(card.getByRole('button', { name: 'Disconnect Tapas' })).toBeVisible()
      await goInPage(page, EPISODES[4])
      await expect(line(page).getByRole('button', { name: 'Log in to Tapas' })).toBeVisible({ timeout: 30_000 })
      await page.goBack()
      await expect(card.getByRole('link', { name: 'Open tapas.io' })).toHaveAttribute('href', 'https://tapas.io')
      await expect(card).toContainText('Signed out')
      await expect(card.locator('.actions button')).toHaveCount(0)
      expect(await overflowX(page)).toBe(0)
    })
  })
}

test('the keyboard reaches Log in to Tapas, Enter opens its window, the focus stays on it while busy and lands on each state\'s own control after', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await windowEnds(page, { outcome: 'closed', held: true })
  await answerSession(page, { [EPISODES[4]]: { status: 200, body: LOCKED_4 } })
  await page.goto(tapasReader(EPISODES[4]))
  const logIn = line(page).getByRole('button', { name: 'Log in to Tapas' })
  await expect(logIn).toBeVisible({ timeout: 30_000 })
  for (let press = 0; press < 40 && !(await logIn.evaluate(button => button === document.activeElement)); press++) await page.keyboard.press('Tab')
  await expect(logIn, 'reached by Tab').toBeFocused()
  await page.keyboard.press('Enter')
  const busy = line(page).getByRole('button', { name: 'Logging in' })
  await expect(busy, 'focused, busy').toBeFocused()
  await expect(busy).toHaveAttribute('aria-busy', 'true')
  expect(await busy.evaluate(button => button.closest('[role="alert"]') !== null), 'inside the line\'s alert, so its change is announced').toBe(true)
  await page.keyboard.press('Enter')
  expect(await windowsOpened(page), 'Enter while busy opens nothing').toHaveLength(1)

  // closed, the session logged in: Read on Tapas, focused
  await release(page)
  const readOn = line(page).getByRole('button', { name: 'Read on Tapas' })
  await expect(readOn).toBeFocused({ timeout: 30_000 })
  await page.evaluate(unlocked => {
    const windows = window as unknown as WindowsSpec
    windows.specWindow = { outcome: 'authed', session: { 2099909: unlocked } }
  }, { status: 200, body: UNLOCKED_4 })
  await page.keyboard.press('Enter')
  await expect(boxes(page)).toHaveCount(31, { timeout: 30_000 })
  await expect(heading(page), 'drawn: the chapter\'s heading').toBeFocused()
})

for (const [language, words] of [
  ['ja', { line: 'Tapas でこの話を開けませんでした', logIn: 'Tapas にサインイン', busy: 'サインイン中' }],
  // right to left, the name goes in bidi isolates, as react-intl puts a value in
  ['ar', { line: '\u2068Tapas\u2069: لم يُفتح هذا الفصل', logIn: 'تسجيل الدخول إلى \u2068Tapas\u2069', busy: 'جارٍ تسجيل الدخول' }],
] as const) {
  test(`in ${language} at 360 px, the box and its button stay whole on the screen, idle and busy`, async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 })
    await page.addInitScript(language => localStorage.setItem('stub.language', language), language)
    await windowEnds(page, { held: true })
    await page.goto(tapasReader(EPISODES[4]))
    await expect(line(page).locator('p')).toHaveText(words.line, { timeout: 30_000 })
    const inside = async (name: string) => {
      const [box, button] = await Promise.all([line(page).boundingBox(), line(page).getByRole('button', { name }).boundingBox()])
      expect([box!.x >= 0, box!.x + box!.width <= 360, button!.x >= box!.x, button!.x + button!.width <= box!.x + box!.width], `${name}: inside the box and the screen`).toEqual([true, true, true, true])
      expect(await overflowX(page)).toBe(0)
    }
    await inside(words.logIn)
    await line(page).getByRole('button', { name: words.logIn }).click()
    await expect(line(page).getByRole('button', { name: words.busy })).toHaveAttribute('aria-busy', 'true')
    await inside(words.busy)
  })
}

test('signed out of Tapas in Settings, Back to an episode read on the session offers Log in to Tapas, and reads it on no session', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await connected(page)
  await answerSession(page, { [EPISODES[4]]: { status: 200, body: UNLOCKED_4 } })
  await openEpisode(page, EPISODES[4], 31)
  expect(await sessionReads(page, EPISODES[4])).toHaveLength(1)

  await inPage(page, '/settings#sources')
  const card = page.locator('[data-account="tapas"]')
  await card.getByRole('button', { name: 'Sign out of Tapas', exact: true }).click({ timeout: 30_000 })
  await card.getByRole('button', { name: 'Yes, sign out' }).click()
  await expect(card).toContainText('Not connected')
  await page.goBack()
  await expect(line(page).getByRole('button', { name: 'Log in to Tapas' }), 'the episode read again, on no session').toBeVisible({ timeout: 30_000 })
  await expect(line(page).locator('p')).toHaveText('Tapas did not open this chapter')
  await expect(boxes(page), 'nothing drawn from the read on the session').toHaveCount(0)
  expect(await sessionReads(page, EPISODES[4]), 'nothing asked of the session signed out of').toHaveLength(1)
})

test('a log in made in another tab reads the locked episode open here on the session, with no window here; a sign out there offers Log in here again', async ({ page }) => {
  test.setTimeout(90_000)
  await page.setViewportSize({ width: 1440, height: 900 })
  const other = await page.context().newPage()
  await other.route(url => !url.href.startsWith(origin), route => route.abort())
  await other.route(TAPAS_PICTURES, route => route.fulfill(tapasPicture(route.request().url())))
  for (const tab of [page, other]) await answerSession(tab, { [EPISODES[4]]: { status: 200, body: UNLOCKED_4 } })
  await windowEnds(other, { outcome: 'authed' })
  await page.goto(tapasReader(EPISODES[4]))
  await expect(line(page).getByRole('button', { name: 'Log in to Tapas' })).toBeVisible({ timeout: 30_000 })

  await other.goto(tapasReader(EPISODES[4]))
  await line(other).getByRole('button', { name: 'Log in to Tapas' }).click({ timeout: 30_000 })
  await expect(boxes(other)).toHaveCount(31, { timeout: 30_000 })
  await expect(boxes(page), 'read here too, on the session the other tab connected').toHaveCount(31, { timeout: 30_000 })
  expect(await windowsOpened(page), 'no window here').toEqual([])
  expect(await sessionReads(page, EPISODES[4])).toHaveLength(1)

  await inPage(other, '/settings#sources')
  const card = other.locator('[data-account="tapas"]')
  await card.getByRole('button', { name: 'Sign out of Tapas', exact: true }).click({ timeout: 30_000 })
  await card.getByRole('button', { name: 'Yes, sign out' }).click()
  await expect(line(page).getByRole('button', { name: 'Log in to Tapas' }), 'read again here, on no session').toBeVisible({ timeout: 30_000 })
  await expect(boxes(page)).toHaveCount(0)
  expect(await sessionReads(page, EPISODES[4]), 'nothing asked of the session signed out of').toHaveLength(1)
  await other.close()
})

test('a log in window FKN did not open says to sign in to Tapas in this browser, beside Log in to Tapas, once the episode is read again', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await windowEnds(page, { outcome: 'unsupported' })
  await page.goto(tapasReader(EPISODES[4]))
  await line(page).getByRole('button', { name: 'Log in to Tapas' }).click({ timeout: 30_000 })
  await expect.poll(() => sessionReads(page, EPISODES[4]), { message: 'read on the session it connected, as a tracker\'s', timeout: 30_000 }).toHaveLength(1)
  await expect(line(page).locator('p')).toHaveText('Sign in to Tapas in this browser, then press Log in again.', { timeout: 30_000 })
  const logIn = line(page).getByRole('button', { name: 'Log in to Tapas' })
  await expect(logIn).toBeEnabled()
  await expect(logIn, 'the focus on it again').toBeFocused()

  // the control: a window that opens and closes says the plain line again
  await release(page, { outcome: 'closed', held: true })
  await logIn.click()
  await expect(line(page).getByRole('button', { name: 'Logging in' })).toHaveAttribute('aria-busy', 'true')
  await expect(line(page).locator('p'), 'pressed again').toHaveText('Tapas did not open this chapter')
  await release(page)
  await expect.poll(() => sessionReads(page, EPISODES[4]), { timeout: 30_000 }).toHaveLength(2)
  await expect(line(page).locator('p')).toHaveText('Tapas did not open this chapter')
})

test('read ahead asks nothing of the session; Next opens the episode it found not opened on the session, and Next from there a locked one\'s Read on Tapas', async ({ page }) => {
  test.setTimeout(90_000)
  await page.setViewportSize({ width: 1440, height: 900 })
  await connected(page)
  await answerTapas(page, {
    [tapasAt(EPISODES[2])]: { status: 200, body: madeEpisode(EPISODES[2], 'Episode 2', EPISODES[1], EPISODES[3]) },
    [tapasAt(EPISODES[3])]: { status: 200, body: FILTERED_3 },
  })
  await answerSession(page, { [EPISODES[3]]: { status: 200, body: UNLOCKED_3 }, [EPISODES[4]]: { status: 200, body: LOCKED_4 } })
  await openEpisode(page, EPISODES[2], 31)
  await stepTo(page, 'Next', EPISODES[3])
  await readTo(page, 90)
  await expect.poll(() => episodeReads(page, EPISODES[3]), { message: 'read ahead, signed out', timeout: 30_000 }).toHaveLength(1)
  await page.waitForTimeout(1_500)
  expect(await sessionReads(page), 'nothing asked of the session, for the episode opened free nor the one read ahead').toEqual([])

  await page.mouse.click(720, 450)
  await expect.poll(() => shown(bottomBar(page))).toBe(true)
  await bottomBar(page).getByRole('link', { name: /Next chapter/ }).click()
  await expect(page).toHaveURL(tapasReader(EPISODES[3]))
  await expect(boxes(page)).toHaveCount(31, { timeout: 30_000 })
  expect(await episodeReads(page, EPISODES[3]), 'opened, read again signed out').toHaveLength(2)
  expect(await sessionReads(page, EPISODES[3]), 'then on the session, once').toHaveLength(1)

  // a chapter opened shows its bars
  await stepTo(page, 'Next', EPISODES[4])
  await expect.poll(() => shown(bottomBar(page))).toBe(true)
  await bottomBar(page).getByRole('link', { name: /Next chapter/ }).click()
  await expect(page).toHaveURL(tapasReader(EPISODES[4]))
  await expect(line(page).getByRole('button', { name: 'Read on Tapas' })).toBeVisible({ timeout: 30_000 })
  expect(await sessionReads(page)).toHaveLength(2)
})

test('an episode read on the session past its hour reads its page afresh on the session, once, and draws at the new addresses', async ({ page }) => {
  test.setTimeout(90_000)
  await page.setViewportSize({ width: 1440, height: 900 })
  const clock = { now: EXP_1 - 1_800 }
  const asked = await expiringPictures(page, clock)
  await connected(page)
  await page.addInitScript(([id, answers]) => {
    let reads = 0
    Object.assign(window, { specTapasSession: { get [id]() { return answers[Math.min(reads++, answers.length - 1)] } } })
  }, [String(EPISODES[4]), [{ status: 200, body: UNLOCKED_4 }, { status: 200, body: UNLOCKED_4.replaceAll(`exp=${EXP_1}`, `exp=${EXP_2}`) }]] as const)
  await openEpisode(page, EPISODES[4], 31)
  for (const index of [0, 1, 2]) await expect.poll(() => drawn(page, index), `picture ${index + 1}, in its hour`).toBeGreaterThan(0)
  clock.now = EXP_1 + 40
  await page.evaluate(() => scrollTo({ top: 3_600, behavior: 'instant' }))
  for (const index of [3, 4]) {
    await expect.poll(() => drawn(page, index), { message: `picture ${index + 1}, drawn`, timeout: 30_000 }).toBeGreaterThan(0)
    expect(hours(asked, index), `picture ${index + 1}: refused past the hour, then asked at its new address`).toEqual([EXP_1, EXP_2])
  }
  expect(await sessionReads(page, EPISODES[4]), 'read on the session when opened, then afresh once').toHaveLength(2)
  expect(await episodeReads(page, EPISODES[4]), 'each after a signed out read that does not open it').toHaveLength(2)
})

// A made title with two English editions and a French one (tests/fake-fetch.ts).
const BOTH = 'ag:(anilist:900161)'
const both = (chapter: string) => `/read/${BOTH}/${chapter}`
const copy = (number: number) => `webtoon:en.900161-${number + 1}`
const secondSite = (page: Page, missing?: number) => answerWebtoon(page, Object.fromEntries(
  [1, 2, 3, 4, 5].map(number => [built('en', 900161, number + 1), number === missing
    ? { status: 404 }
    : { status: 200, body: madePage(900161, number + 1, 30) }]),
))
const readsOf = async (page: Page, number: number) => (await relayed(page)).filter(url => url === built('en', 900161, number + 1))

test.describe('two English sources', () => {
  test.setTimeout(90_000)
  for (const width of [1440, 390]) {
    test(`at ${width} px, stay on Tapas for a free episode, then read ahead and open the free copy on WEBTOON`, async ({ page }) => {
      await page.setViewportSize({ width, height: 844 })
      await madeFreeEpisodes(page)
      await secondSite(page)
      await page.goto(origin + both(episode(EPISODES[3])))
      await expect(boxes(page)).toHaveCount(31, { timeout: 30_000 })
      const next = bottomBar(page).locator('.step.next')
      await expect(next).toHaveAttribute('href', both(copy(4)), { timeout: 30_000 })
      await expect(page.locator('.end .card')).toHaveAttribute('href', both(copy(4)))
      await expect(bottomBar(page).locator('.step:not(.next)')).toHaveAttribute('href', both(episode(EPISODES[2])))
      expect(await readsOf(page, 3), 'never asks for a second copy of an open episode').toEqual([])
      await languageControl(page, 'English').click()
      const languages = page.getByRole('menuitemradio')
      await expect(languages).toHaveCount(2)
      await expect(page.getByRole('menuitemradio', { name: 'English' })).toHaveAttribute('aria-checked', 'true')
      await expect(page.getByRole('menuitemradio', { name: 'French' })).toHaveAttribute('aria-checked', 'false')
      await page.keyboard.press('Escape')
      // Cross the read-ahead threshold with a normal scroll, without animating all 31 pictures first.
      await readTo(page, 84)
      expect(await readsOf(page, 4), 'the next copy is not requested before 85 percent').toEqual([])
      await readOn(page, 86)
      await expect.poll(() => readsOf(page, 4)).toHaveLength(1)
      expect(await episodeReads(page, EPISODES[4]), 'no prefetch of a paid episode').toEqual([])
      await page.keyboard.press('ArrowRight')
      await expect(page).toHaveURL(origin + both(copy(4)))
      await expect(boxes(page)).toHaveCount(30)
      await expect(page.getByRole('heading', { level: 1 })).toContainText('Ch 4')
      await expect(bottomBar(page).locator('.step:not(.next)')).toHaveAttribute('href', both(copy(3)))
      await expect(next).toHaveAttribute('href', both(copy(5)))
      expect(await episodeReads(page, EPISODES[4])).toEqual([])
      expect(page.context().pages()).toHaveLength(1)
    })
  }

  test('a direct link replaces the locked copy in history and resumes the other English copy', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await secondSite(page)
    await page.addInitScript(([en, fr]) => {
      if (window !== window.top) return
      localStorage.setItem('stub.reader.positions', JSON.stringify([[en, 430, 1000, Date.now() - 1], [fr, 770, 1000, Date.now()]]))
    }, [episode(EPISODES[4]), 'webtoon:fr.900162-5'])
    await page.goto(`${origin}/title/${BOTH}`)
    await expect(page.locator(`a.platform[href="${both(episode(EPISODES[4]))}"]`).first()).toBeAttached({ timeout: 30_000 })
    await expect(page).toHaveURL(/\/title\/ag:\(anilist:900161,.*\)\/spec-two-readers$/)
    const title = page.url()
    await inPage(page, both(episode(EPISODES[4])))
    await expect(page).toHaveURL(origin + both(copy(4)), { timeout: 30_000 })
    await expect(place(page)).toHaveText('43%', { timeout: 30_000 })
    await expect(topBar(page).getByRole('link', { name: 'Read on WEBTOON' }), 'none in the bar').toHaveCount(0)
    await readOn(page, 54)
    await expect.poll(async () => (await keptPlaces(page)).at(-1)).toEqual([copy(4), 540, 1000, expect.any(Number)])
    await page.goBack()
    await expect(page).toHaveURL(title)
  })

  test('when a free copy is gone, use the other free copy once', async ({ page }) => {
    await secondSite(page, 3)
    await madeFreeEpisodes(page)
    await page.goto(origin + both(copy(3)))
    await expect(page).toHaveURL(origin + both(episode(EPISODES[3])), { timeout: 30_000 })
    await expect(boxes(page)).toHaveCount(31)
    expect(await readsOf(page, 3)).toHaveLength(1)
    expect(await episodeReads(page, EPISODES[3])).toHaveLength(1)
    await expect(bottomBar(page).locator('.step.next')).toHaveAttribute('href', both(copy(4)))
  })

  test('a failed request offers Retry on the current source, even if another copy exists', async ({ page }) => {
    await answerWebtoon(page, { [built('en', 900161, 4)]: { status: 503 } })
    await madeFreeEpisodes(page)
    await page.goto(origin + both(copy(3)))
    await expect(line(page).getByRole('button', { name: 'Retry' })).toBeVisible({ timeout: 30_000 })
    await expect(page).toHaveURL(origin + both(copy(3)))
    const attempts = (await relayed(page)).filter(url => url.startsWith(built('en', 900161, 4)))
    expect(afresh(attempts)).toEqual([false, true, true, true])
    expect(await episodeReads(page, EPISODES[3])).toEqual([])
  })

  test('when both free copies have gone, stop after one switch without changing language', async ({ page }) => {
    await secondSite(page, 3)
    await answerTapas(page, { [tapasAt(EPISODES[3])]: { status: 404 } })
    await page.goto(origin + both(copy(3)))
    await expect(page).toHaveURL(origin + both(episode(EPISODES[3])), { timeout: 30_000 })
    // The address changes before Tapas answers. Wait for that second request as for the first.
    await expect(line(page).getByRole('link', { name: 'Read on Tapas' })).toBeVisible({ timeout: 30_000 })
    expect(await readsOf(page, 3)).toHaveLength(1)
    expect(await episodeReads(page, EPISODES[3])).toHaveLength(1)
    expect((await relayed(page)).filter(url => url.startsWith(`${WEBTOON}/fr/`))).toEqual([])
    expect(page.context().pages()).toHaveLength(1)
  })

  test('a late chapter list leaves a sign-in in progress alone and waits for the chosen site to answer', async ({ page }) => {
    await secondSite(page)
    await page.addInitScript(() => Object.assign(window, { specWebtoonLists: { held: true } }))
    await windowEnds(page, { outcome: 'authed', held: true, session: { [EPISODES[4]]: { status: 200, body: UNLOCKED_4 } } })
    await page.goto(origin + both(episode(EPISODES[4])))
    const logIn = line(page).getByRole('button', { name: 'Log in to Tapas' })
    await logIn.click({ timeout: 30_000 })
    await expect.poll(() => windowsOpened(page)).toHaveLength(1)
    await page.evaluate(() => Object.assign((window as unknown as { specWebtoonLists: object }).specWebtoonLists, { held: false }))
    // The French choice confirms that WEBTOON's rows have arrived while the window is still open.
    await languageControl(page, 'English').click()
    await expect(page.getByRole('menuitemradio', { name: 'French' })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(line(page).getByRole('button', { name: 'Logging in' })).toBeDisabled()
    await release(page)
    await expect(boxes(page)).toHaveCount(31, { timeout: 30_000 })
    await expect(page).toHaveURL(origin + both(episode(EPISODES[4])))
    expect(await sessionReads(page, EPISODES[4])).toHaveLength(1)
    expect(await readsOf(page, 4)).toEqual([])
  })

  test('turning WEBTOON off leaves a locked episode with its own sign-in offer', async ({ page }) => {
    await page.addInitScript(() => { if (window === window.top) localStorage.setItem('stub.sources.disabled', '["webtoon"]') })
    await secondSite(page)
    await page.goto(origin + both(episode(EPISODES[4])))
    await expect(line(page).getByRole('button', { name: 'Log in to Tapas' })).toBeVisible({ timeout: 30_000 })
    await expect(page).toHaveURL(origin + both(episode(EPISODES[4])))
    expect(await readsOf(page, 4)).toEqual([])
  })
})

// Naver Webtoon lists the pictures without sizes. Only the images themselves tell the reader how tall the boxes are.
const naverAt = (no: number) => `https://comic.naver.com/webtoon/detail?titleId=747269&no=${no}`
const korean = (no: number) => `naver:ko.747269-${no}`
// Chapter thumbnails share the same folder as the strip. Leave them out of the counts and waits.
const NAVER_PICTURES = /^https:\/\/shared-comic\.pstatic\.net\/thumb\/webtoon\/747269\/\d+\/(?!thumbnail_)/
const naverSvg = (height: number) => ({
  contentType: 'image/svg+xml',
  body: `<svg xmlns="http://www.w3.org/2000/svg" width="690" height="${height}"><rect width="100%" height="100%" fill="#609"/></svg>`,
})

const madeNaver = (no: number, count: number) => [
  '<script>',
  'titleId: 747269,',
  `article: {"no":${no},"subtitle":"A chapter"},`,
  `prevArticle: {no: '${no - 1}'}, nextArticle: {no: '${no + 1}'},`,
  '</script>',
  ...Array.from({ length: count }, (_, index) => `<img id="content_image_${index}" src="https://image-comic.pstatic.net/webtoon/747269/${no}/${index}.jpg">`),
].join('\n')

for (const [width, height] of [[1440, 900], [390, 844]] as const) {
  test(`at ${width} px a Naver Webtoon chapter opens from the chapter panel in this tab, with its own order and no read ahead into the locked next chapter`, async ({ page }) => {
    test.setTimeout(90_000)
    await page.setViewportSize({ width, height })
    const asked: string[] = []
    const referers: string[] = []
    const pictures = pictureRequests(page)
    await page.route(NAVER_PICTURES, async route => {
      asked.push(route.request().url())
      const referer = await route.request().headerValue('referer')
      if (referer) referers.push(referer)
      await route.fulfill(naverSvg(1600))
    })
    await answerWebtoon(page, { [naverAt(317)]: { status: 302 } })
    await openChapter(page, EN_313, 146)
    await rowsAnswered(page, EN_312)
    await chaptersControl(page).click()
    const icon = panel(page).locator(`a.platform[href="/read/${BOOK}/${korean(316)}"]`)
    await expect(icon).not.toHaveAttribute('target', '_blank')
    await icon.click()
    await expect(page).toHaveURL(reader(korean(316)))
    await expect(panel(page)).toHaveCount(0)
    await expect(boxes(page)).toHaveCount(100, { timeout: 30_000 })
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Ch 314')
    await expect(page.getByRole('link', { name: 'Read on Naver Webtoon' }), 'none in the bar').toHaveCount(0)
    await expect(bottomBar(page).getByRole('link', { name: /Previous chapter/ })).toHaveAttribute('href', `/read/${BOOK}/${korean(315)}`)
    await expect(page.locator('.end .card')).toHaveAttribute('href', `/read/${BOOK}/${korean(317)}`)
    await expect.poll(() => drawn(page, 0)).toBe(690)
    expect(asked.length, 'only pictures near the screen').toBeLessThan(10)
    expect(asked[0]).toContain('/webtoon/747269/316/')
    expect(asked[0]).not.toContain('?')
    expect(await overflowX(page)).toBe(0)
    await readTo(page, 90)
    await expect.poll(() => drawn(page, 90)).toBe(690)
    expect(pictures.filter(url => url.startsWith('https://image-comic.pstatic.net/')), 'never the first host').toEqual([])
    expect(referers, 'the image host never receives the page address').toEqual([])
    expect((await relayed(page)).filter(url => url.startsWith(naverAt(317)))).toEqual([])
    await page.locator('.end .card').click()
    await expect(page).toHaveURL(reader(korean(317)))
    await expect(line(page).locator('p')).toHaveText('Naver Webtoon did not open this chapter')
    await expect(line(page).getByRole('link', { name: 'Read on Naver Webtoon' })).toHaveAttribute('href', `/read/${BOOK}/${korean(317)}?viewer=publisher`)
    expect((await relayed(page)).filter(url => url.startsWith(naverAt(317)))).toHaveLength(1)
    expect(page.context().pages()).toHaveLength(1)
  })

  test(`at ${width} px a Naver Webtoon chapter holds the same part of a picture as its height and a height above arrive, through resizing and Back`, async ({ page }) => {
    test.setTimeout(90_000)
    await page.setViewportSize({ width, height })
    // The heights of Tower of God's first chapter on a row of the recorded book, learned out of order.
    const held = TOWER.map(() => Promise.withResolvers<void>())
    await answerWebtoon(page, {
      [naverAt(314)]: { status: 200, body: madeNaver(314, held.length) },
      [naverAt(315)]: { status: 302 },
    })
    await page.route(NAVER_PICTURES, async route => {
      const index = Number(/\/(\d+)\.jpg$/.exec(route.request().url())![1])
      await held[index]!.promise
      await route.fulfill(naverSvg(TOWER[index]![1]))
    })
    await track(page, 311)
    await page.goto(reader(korean(314)), { waitUntil: 'domcontentloaded' })
    await expect(boxes(page)).toHaveCount(held.length, { timeout: 30_000 })
    await expect(count(page)).toHaveValue('311', { timeout: 30_000 })
    const boxHeight = (index: number) => boxes(page).nth(index).evaluate(box => box.getBoundingClientRect().height)
    const atWidth = (height: number) => height * Math.min(width, 690) / 690
    const still = async (expected: number) => {
      await expect.poll(async () => {
        const [index, offset] = await pictureAtTop(page)
        return index === 2 ? Math.abs(offset - expected) : Infinity
      }, 'one fifth of the way into the third picture').toBeLessThanOrEqual(2)
      await expect(place(page)).toHaveText('44%')
    }
    try {
      expect(await boxHeight(0)).toBeCloseTo(atWidth(1600), 1)
      await readOn(page, 44)
      await expect.poll(() => keptPlaces(page)).toEqual([[korean(314), 440, 1000, expect.any(Number)]])
      await still(atWidth(1600) / 5)
      // At 390 px the fifth lands between two screen pixels. Keep the fraction the browser reached.
      const fraction = (await pictureAtTop(page))[1] / await boxHeight(2)
      for (const index of [1, 2]) {
        held[index]!.resolve()
        await expect.poll(() => boxHeight(index)).toBeCloseTo(atWidth(TOWER[index]![1]), 1)
        await still(atWidth(index === 1 ? 1600 : TOWER[2][1]) * fraction)
      }
      await page.setViewportSize({ width: 360, height: 740 })
      await expect.poll(() => boxHeight(2)).toBeCloseTo(TOWER[2][1] * 360 / 690, 1)
      await still(TOWER[2][1] * 360 / 690 * fraction)
      await page.setViewportSize({ width, height })
      await expect.poll(() => boxHeight(2)).toBeCloseTo(atWidth(TOWER[2][1]), 1)
      await still(atWidth(TOWER[2][1]) * fraction)
      await page.locator('.end .card').evaluate((a: HTMLAnchorElement) => a.click())
      await expect(page).toHaveURL(reader(korean(315)))
      await expect(line(page).locator('p')).toHaveText('Naver Webtoon did not open this chapter')
      await page.goBack()
      await expect(page).toHaveURL(reader(korean(314)))
      await expect(boxes(page)).toHaveCount(held.length, { timeout: 30_000 })
      await still(atWidth(TOWER[2][1]) * fraction)
      expect(await boxHeight(1), 'the learned size above the window, kept for Back').toBeCloseTo(atWidth(TOWER[1][1]), 1)
      await expect(count(page), 'a layout change is no reading').toHaveValue('311')
      expect(await keptPlaces(page)).toEqual([[korean(314), 440, 1000, expect.any(Number)]])
    } finally {
      for (const answer of held) answer.resolve()
    }
  })
}

test('Continue in Korean crosses the gap between Naver’s first and latest 20 rows, counts the printed chapter and resumes inside it', async ({ page }) => {
  test.setTimeout(90_000)
  await page.setViewportSize({ width: 1440, height: 900 })
  // Naver includes the earlier entries as well. The overlap lets the reader verify where numbering starts.
  const list = [1, 2, 20, 21, 22, 23].map(no => ({ no, subtitle: `${no - 1}. A chapter`, charge: false }))
  const listed = (no: number) => `${madeNaver(no, 5)}\narticleList: ${JSON.stringify(list)},`
  await answerWebtoon(page, {
    [naverAt(21)]: { status: 200, body: listed(21) },
    [naverAt(22)]: { status: 200, body: listed(22) },
  })
  await page.route(NAVER_PICTURES, route => route.fulfill(naverSvg(1600)))
  await track(page, 19)
  await page.evaluate(() => localStorage.setItem('stub.language', 'ko'))
  await page.reload()
  const button = page.locator('.actions a.play.read')
  await expect(button).toHaveText('이어 읽기', { timeout: 30_000 })
  await expect(button).toHaveAttribute('href', /^\/read\/ag:\(anilist:119257,[^/]*naver:ko\.747269[^/]*\)$/)
  const read = (await button.getAttribute('href'))!
  expect((await relayed(page)).filter(url => url.startsWith(naverAt(316))), 'drawing the button asks for no chapter').toEqual([])
  await button.click()
  await expect(page).toHaveURL(`${origin}${read}/${korean(21)}`, { timeout: 30_000 })
  await expect(boxes(page)).toHaveCount(5, { timeout: 30_000 })
  await expect(page.getByRole('heading', { level: 1 }).locator('.number')).toContainText('20')
  await expect(bottomBar(page).locator('.step.next')).toHaveAttribute('href', `${read}/${korean(22)}`)
  await expect(bottomBar(page).locator('.step:not(.next)')).toHaveAttribute('href', `${read}/${korean(20)}`)
  await expect.poll(() => drawn(page, 0)).toBe(690)
  expect((await relayed(page)).filter(url => url.startsWith(naverAt(316)))).toHaveLength(1)
  await readOn(page, 44)
  await expect.poll(() => keptPlaces(page)).toEqual([[korean(21), 440, 1000, expect.any(Number)]])
  await page.goto(`${origin}/read/${BOOK}`)
  await expect(page).toHaveURL(reader(korean(21)), { timeout: 30_000 })
  await expect(place(page)).toHaveText('44%', { timeout: 30_000 })
  await expect(page.getByRole('heading', { level: 1 }).locator('.number')).toContainText('20')
  await expect(count(page)).toHaveValue('19', { timeout: 30_000 })
  await readOn(page, 86)
  await expect.poll(() => keptPlaces(page)).toEqual([[korean(21), expect.any(Number)]])
  await expect(count(page)).toHaveValue('20')
  await page.locator('.end .card').click()
  await expect(page).toHaveURL(reader(korean(22)))
  await expect(boxes(page)).toHaveCount(5)
  await expect(page.getByRole('heading', { level: 1 }).locator('.number')).toContainText('21')
})

test('a Naver Webtoon placeholder can fit on screen without counting the chapter as finished', async ({ page }) => {
  test.setTimeout(90_000)
  await page.setViewportSize({ width: 1440, height: 900 })
  const last = Promise.withResolvers<void>()
  await answerWebtoon(page, { [naverAt(314)]: { status: 200, body: madeNaver(314, 2) } })
  await page.route(NAVER_PICTURES, async route => {
    const second = route.request().url().endsWith('/1.jpg')
    if (second) await last.promise
    await route.fulfill(naverSvg(second ? 8280 : 1600))
  })
  await track(page, 311)
  try {
    await page.goto(reader(korean(314)), { waitUntil: 'domcontentloaded' })
    await expect(boxes(page)).toHaveCount(2, { timeout: 30_000 })
    await expect(count(page)).toHaveValue('311', { timeout: 30_000 })
    await expect.poll(() => drawn(page, 0)).toBe(690)
    await readOn(page, 74)
    expect(await strip(page).evaluate(s => s.getBoundingClientRect().bottom), 'the apparent end is in sight').toBeLessThan(900)
    await expect.poll(() => keptPlaces(page)).toEqual([[korean(314), 740, 1000, expect.any(Number)]])
    last.resolve()
    await expect.poll(() => boxes(page).last().evaluate(el => el.getBoundingClientRect().height)).toBe(8280)
    await expect(place(page)).toHaveText('74%')
    await expect(count(page)).toHaveValue('311')
    await readOn(page, 86)
    await expect(count(page), 'the reader scrolled on').toHaveValue('312')
  } finally {
    last.resolve()
  }
})

// The reader's pages (src/components/reader/pages.tsx): a reading mode kept as the Reading menu keeps it, English chapter
// 312 made with 30 pictures of 800 by 1280, a strip 38,400 px long, its first page at the window's top, 64 px over the
// strip's, on a window 900 px tall.
const keepMode = (page: Page, mode: 'gaps' | 'overlap' | 'image') => page.addInitScript(mode => localStorage.setItem('stub.reader.mode', mode), mode)
/** Picks the reading mode `mode` as another tab of this browser does, which the reader follows at once. */
const modeFromAnotherTab = (page: Page, mode: 'scroll' | 'gaps' | 'overlap' | 'image') => page.evaluate(mode => {
  if (mode === 'scroll') localStorage.removeItem('stub.reader.mode')
  else localStorage.setItem('stub.reader.mode', mode)
  dispatchEvent(new StorageEvent('storage', { key: 'stub.reader.mode', newValue: mode === 'scroll' ? null : mode, storageArea: localStorage }))
}, mode)
/** Where the page shown starts down the strip: how far the strip's top is over the window's. */
const pageStart = (page: Page) => strip(page).evaluate(strip => -strip.getBoundingClientRect().top)
/** Waits for the page shown to start `at` down the strip, to a pixel. */
const startsAt = (page: Page, at: number, why?: string) => expect.poll(async () => Math.abs(await pageStart(page) - at), why).toBeLessThanOrEqual(1)
const pageCover = (page: Page) => page.locator('.page-cover')
/** Where the cover starts down the window, or null where none is drawn. */
const coverTop = (page: Page) => pageCover(page).evaluate(cover => (cover as HTMLElement).hidden ? null : cover.getBoundingClientRect().top)
const bars = (page: Page) => Promise.all([shown(topBar(page)), shown(bottomBar(page))])
const SCREEN = 900
const STEP = 792
const LAST = 30 * 1280 - SCREEN
/**
 * A trackpad's flick at `x`, `y`, down for 1 and up for -1: wheel events 16 ms apart by the time each carries, as a
 * trackpad stamps its own, all sent at once. page.mouse.wheel waits for the page to handle each event, and the browser
 * stamps the next when it is sent, so on a busy runner they were 200 to 700 ms apart, each a gesture of its own (Linux
 * Chromium, measured 2026-12-18).
 *
 * Each event still goes in as one of its own: every one can be cancelled, and Chromium merges the 13 into 7 or 8
 * (measured 2026-12-18). A trackpad's own gesture has phases, and when its first event was not cancelled Chromium sends
 * the rest as not cancelable, which `phasedFlick` shows.
 */
const trackpadFlick = async (page: Page, [x, y]: readonly [number, number], direction: 1 | -1) => {
  const client = await page.context().newCDPSession(page)
  const start = Date.now() / 1000
  await Promise.all([4, 20, 60, 90, 70, 40, 25, 12, 6, 3, 2, 1, 1].map((step, index) => client.send('Input.dispatchMouseEvent', {
    type: 'mouseWheel', x, y, deltaX: 0, deltaY: direction * step, timestamp: start + index * 0.016,
  })))
  await client.detach()
}
/**
 * A trackpad's flick as Chromium makes one, in phases: `down` px at `x`, `y`, at 2,000 px a second, up where it is less
 * than 0. Only its first event can be cancelled where that one is not (measured 2026-12-19).
 */
const phasedFlick = async (page: Page, [x, y]: readonly [number, number], down: number) => {
  const client = await page.context().newCDPSession(page)
  await client.send('Input.synthesizeScrollGesture', { x, y, xDistance: 0, yDistance: -down, speed: 2_000, gestureSourceType: 'mouse' })
  await client.detach()
}
/**
 * A mouse wheel's `count` notches down at `x`, `y`, stamped `apart` ms after the one before, each sent once the one
 * before was handled, so none is merged.
 */
const notches = async (page: Page, [x, y]: readonly [number, number], count: number, apart: number) => {
  const client = await page.context().newCDPSession(page)
  const start = Date.now() / 1000
  for (let index = 0; index < count; index++) {
    await client.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x, y, deltaX: 0, deltaY: 100, timestamp: start + index * apart / 1000 })
  }
  await client.detach()
}

test('overlapping pages: the window no longer scrolls; a click on the end third turns to the next page, 88 percent of a screen down, on the start third back, the middle third shows or hides the bars', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: SCREEN })
  await keepMode(page, 'overlap')
  await madeChapter312(page)
  await openChapter(page, EN_312, 30)
  await rowsAnswered(page, 'webtoon:en.2154-313')
  await startsAt(page, -64, 'the first page at the window\'s top, as the strip opens')
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).overflowY), 'the window scrolls no more').toBe('hidden')
  expect(await coverTop(page), 'every page shows the strip to the screen\'s bottom').toBe(null)
  // over the picture, in the end third: the mouse over it hides the bars
  await page.mouse.move(1000, 450)
  await expect.poll(() => bars(page)).toEqual([false, false])
  await page.mouse.click(720, 450)
  await expect.poll(() => bars(page), 'the middle third shows them').toEqual([true, true])
  await startsAt(page, -64, 'and turns no page')
  await page.mouse.click(1000, 450)
  await startsAt(page, -64 + STEP, 'the end third: the next page')
  await expect.poll(() => bars(page), 'a turn forward hides the bars').toEqual([false, false])
  // the mouse in the margin shows the bars and keeps them through the turn: the page starts so the overlap is in sight
  // under the top bar
  await page.mouse.click(1300, 450)
  await startsAt(page, -64 + 2 * STEP - 64, 'in the margin too')
  await page.mouse.click(720, 450)
  await expect.poll(() => bars(page)).toEqual([true, true])
  await page.mouse.click(400, 450)
  await startsAt(page, -64 + STEP, 'the start third: the page before')
  expect(await bars(page), 'a turn back leaves the bars as they are').toEqual([true, true])
  await page.mouse.click(1000, 450)
  await expect.poll(() => bars(page)).toEqual([false, false])
  await page.mouse.click(400, 450)
  await startsAt(page, -64 + STEP)
  await page.waitForTimeout(300)
  expect(await bars(page), 'gone, and still gone').toEqual([false, false])
  // the mouse in the margin shows them again: the page before starts as low as shows the rows the bottom bar would hide
  // on the first page, which comes next
  const room = await bottomBar(page).evaluate(bar => (bar as HTMLElement).offsetHeight)
  await page.mouse.click(100, 450)
  await startsAt(page, -64 + STEP + 64 - SCREEN + room, 'the bars shown again')
  await page.mouse.click(100, 450)
  await startsAt(page, -64)
  await page.mouse.click(100, 450)
  await page.waitForTimeout(300)
  await startsAt(page, -64, 'none before the first page')
  expect(page.url(), 'and a click opens no chapter').toBe(reader(EN_312))
  expect(await overflowX(page)).toBe(0)
})

test('overlapping pages by keyboard: the arrows, Page Down and Up, Space and Shift with Space turn a page, Home and End go to the first and the last, the end is a page of its own, and the arrows past either end open the chapter beside', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: SCREEN })
  await keepMode(page, 'overlap')
  await madeChapter312(page)
  await openChapter(page, EN_312, 30)
  await rowsAnswered(page, 'webtoon:en.2154-313')
  for (const [key, at] of [
    ['ArrowRight', -64 + STEP], ['PageDown', -64 + 2 * STEP], ['Space', -64 + 3 * STEP], ['Shift+Space', -64 + 2 * STEP],
    ['PageUp', -64 + STEP], ['ArrowLeft', -64], ['End', LAST], ['Home', -64], ['End', LAST],
  ] as const) {
    await page.keyboard.press(key)
    await startsAt(page, at, key)
  }
  await expect(page.locator('.end .card'), 'the end under the last page').not.toBeInViewport()
  await page.keyboard.press('ArrowRight')
  await startsAt(page, LAST + SCREEN, 'after the last page, the end')
  await expect(page.locator('.end .card'), 'the next chapter\'s card on it').toBeInViewport()
  await expect(boxes(page).last(), 'and no picture').not.toBeInViewport()
  await page.keyboard.press('ArrowLeft')
  await startsAt(page, LAST, 'back to the last page')
  await page.keyboard.press('ArrowRight')
  await startsAt(page, LAST + SCREEN)
  await page.keyboard.press('PageDown')
  await page.keyboard.press('Space')
  await page.waitForTimeout(300)
  expect(page.url(), 'Page Down and Space open no chapter').toBe(reader(EN_312))
  await page.keyboard.press('ArrowRight')
  await expect(page, 'the arrow past the end, the next chapter').toHaveURL(reader(EN_313))
  await expect(boxes(page)).toHaveCount(146, { timeout: 30_000 })
  await startsAt(page, -64, 'on its first page')
  await page.keyboard.press('ArrowLeft')
  await expect(page, 'the arrow before the first page, the chapter before').toHaveURL(reader(EN_312))
})

test('overlapping pages: a wheel turns one page a gesture, down the next and up the one before, however long a trackpad\'s flick goes on', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: SCREEN })
  await keepMode(page, 'overlap')
  await madeChapter312(page)
  await openChapter(page, EN_312, 30)
  await page.mouse.move(720, 450)
  const flick = async (direction: 1 | -1) => {
    await trackpadFlick(page, [720, 450], direction)
    await page.waitForTimeout(400)
  }
  await flick(1)
  await startsAt(page, -64 + STEP, 'one flick down, one page')
  await flick(1)
  await startsAt(page, -64 + 2 * STEP, 'another, another page')
  await flick(-1)
  await startsAt(page, -64 + STEP, 'up, the page before')
  await page.mouse.wheel(0, 100)
  await startsAt(page, -64 + 2 * STEP, 'a mouse wheel\'s notch')
})

test('in a short window a trackpad\'s flick forward from the last page turns to the end\'s page and scrolls none of it; the next flick does', async ({ page }) => {
  await page.setViewportSize({ width: 720, height: 450 })
  await keepMode(page, 'overlap')
  await madeChapter312(page)
  await openChapter(page, EN_312, 30)
  await rowsAnswered(page, 'webtoon:en.2154-313')
  const length = await strip(page).evaluate(strip => strip.getBoundingClientRect().height)
  await page.mouse.move(360, 225)
  await page.keyboard.press('End')
  await expect.poll(() => pageStart(page), 'the last page').toBeLessThan(length - 1)
  await page.waitForTimeout(300)
  await phasedFlick(page, [360, 225], 300)
  await page.waitForTimeout(400)
  await startsAt(page, length, 'one page: the end\'s, at its top')
  await phasedFlick(page, [360, 225], 300)
  await expect.poll(() => pageStart(page), 'the control: a flick on the end\'s page scrolls it').toBeGreaterThan(length + 100)
})

test('in a short window a mouse wheel spun forward from the last page turns to the end\'s page and scrolls none of it; a notch after a rest does', async ({ page }) => {
  await page.setViewportSize({ width: 720, height: 450 })
  await keepMode(page, 'overlap')
  await madeChapter312(page)
  await openChapter(page, EN_312, 30)
  await rowsAnswered(page, 'webtoon:en.2154-313')
  const length = await strip(page).evaluate(strip => strip.getBoundingClientRect().height)
  await page.mouse.move(360, 225)
  await page.keyboard.press('End')
  await expect.poll(() => pageStart(page), 'the last page').toBeLessThan(length - 1)
  await page.waitForTimeout(300)
  await notches(page, [360, 225], 3, 60)
  await page.waitForTimeout(400)
  await startsAt(page, length, 'one page: the end\'s, at its top')
  await notches(page, [360, 225], 1, 0)
  await startsAt(page, length + 100, 'the control: a notch after a rest scrolls it')
})

test('on a page a pinch zoomed, a trackpad\'s flick pans the view and turns no page', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: SCREEN })
  await keepMode(page, 'overlap')
  await madeChapter312(page)
  await openChapter(page, EN_312, 30)
  await page.mouse.move(720, 450)
  await page.keyboard.press('PageDown')
  await startsAt(page, -64 + STEP)
  const client = await page.context().newCDPSession(page)
  await client.send('Input.synthesizePinchGesture', { x: 720, y: 450, scaleFactor: 2, gestureSourceType: 'mouse' })
  await client.detach()
  const view = () => page.evaluate(() => [visualViewport!.scale, visualViewport!.offsetTop] as const)
  await expect.poll(async () => (await view())[0], 'the control: zoomed').toBeGreaterThan(1.5)
  for (const down of [300, -300]) {
    const [, from] = await view()
    // Chromium multiplies where a gesture is by the zoom it last knew of: the screen's middle at 2, and over the strip
    // at 1, before it knows (at the point 720, 450 it refused 5 runs of 10 as out of the screen, measured 2026-12-19)
    await phasedFlick(page, [360, 225], down)
    await expect.poll(async () => Math.sign(down) * ((await view())[1] - from), `${down}: the view panned`).toBeGreaterThan(100)
    await page.waitForTimeout(400)
    // a zoomed view rounds the strip's place by a pixel or two a pan (2 px on GitHub's Linux runner, 2026-12-19), where
    // a turn moves it a whole page
    expect(Math.abs(await pageStart(page) - (-64 + STEP)), `${down}: no page turned`).toBeLessThan(STEP / 4)
  }
})

test('right to left, the thirds and the arrows mirror: the left third and the left arrow turn to the next page, and the left arrow past the end opens the next chapter', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: SCREEN })
  await keepMode(page, 'overlap')
  await page.addInitScript(() => localStorage.setItem('stub.language', 'ar'))
  await madeChapter312(page)
  await openChapter(page, EN_312, 30)
  // the chapter the arrow past the end opens, once the book's rows name it
  await expect(bottomBar(page).locator('a.step.next')).toHaveAttribute('href', `/read/${BOOK}/${EN_313}`, { timeout: 30_000 })
  expect(await page.evaluate(() => document.documentElement.dir)).toBe('rtl')
  // on the picture, which the mouse over it keeps the bars off
  await page.mouse.click(400, 450)
  await startsAt(page, -64 + STEP, 'the left third, the end side')
  await page.mouse.click(1040, 450)
  await startsAt(page, -64, 'the right third, the start side')
  await page.keyboard.press('ArrowLeft')
  await startsAt(page, -64 + STEP, 'the left arrow, the next page')
  await page.keyboard.press('ArrowRight')
  await startsAt(page, -64, 'the right arrow, the one before')
  await page.keyboard.press('End')
  await page.keyboard.press('ArrowLeft')
  await startsAt(page, LAST + SCREEN, 'the end')
  await page.keyboard.press('ArrowLeft')
  await expect(page, 'the left arrow past it, the next chapter').toHaveURL(reader(EN_313))
  expect(await overflowX(page)).toBe(0)
})

test.describe('pages on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })

  test('a tap on the end third turns to the next page, on the start third back, and on the middle third shows or hides the bars', async ({ page }) => {
    await keepMode(page, 'overlap')
    await madeChapter312(page)
    await openChapter(page, EN_312, 30)
    // 30 pictures 390 wide, a strip 18,720 px long
    const step = 844 * 0.88
    await startsAt(page, -64)
    expect(await bars(page)).toEqual([true, true])
    await page.tap('ol.strip', { position: { x: 195, y: 300 } })
    await expect.poll(() => bars(page), 'the middle third hides them').toEqual([false, false])
    await page.tap('ol.strip', { position: { x: 195, y: 300 } })
    await expect.poll(() => bars(page), 'and shows them').toEqual([true, true])
    await page.touchscreen.tap(360, 400)
    await startsAt(page, -64 + step, 'the end third')
    await expect.poll(() => bars(page), 'a turn forward hides them').toEqual([false, false])
    await page.touchscreen.tap(360, 400)
    await startsAt(page, -64 + 2 * step)
    await page.touchscreen.tap(30, 400)
    await startsAt(page, -64 + step, 'the start third')
    expect(await bars(page), 'gone still').toEqual([false, false])
    expect(await overflowX(page)).toBe(0)
  })
})

test('two buttons a keyboard reaches turn the pages, Previous page and Next page, hidden until focused and then in sight with their ring', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: SCREEN })
  await keepMode(page, 'overlap')
  await madeChapter312(page)
  await openChapter(page, EN_312, 30)
  const [previous, next] = [page.getByRole('button', { name: 'Previous page' }), page.getByRole('button', { name: 'Next page' })]
  expect(await next.evaluate(button => button.getBoundingClientRect().width), 'hidden').toBeLessThanOrEqual(1)
  await expect(previous, 'none before the first page').toHaveAttribute('aria-disabled', 'true')
  await page.getByRole('heading', { level: 1 }).focus()
  for (let step = 0; step < 30 && !await next.evaluate(button => button === document.activeElement); step++) await page.keyboard.press('Tab')
  await expect(next).toBeFocused()
  expect((await next.boundingBox())!.width, 'in sight once focused').toBeGreaterThan(44)
  await expect(next).toBeInViewport({ ratio: 1 })
  expect(await page.evaluate(() => [getComputedStyle(document.activeElement!).outlineStyle, getComputedStyle(document.activeElement!).outlineWidth]), 'its ring').toEqual(['solid', '2px'])
  await page.keyboard.press('Enter')
  await startsAt(page, -64 + STEP, 'Enter')
  await page.keyboard.press('Space')
  await startsAt(page, -64 + 2 * STEP, 'Space presses it, one page')
  await expect(next, 'the focus kept on it').toBeFocused()
  await page.keyboard.press('Shift+Tab')
  await expect(previous).toBeFocused()
  await expect(previous).not.toHaveAttribute('aria-disabled')
  await page.keyboard.press('Enter')
  await startsAt(page, -64 + STEP)
  await page.keyboard.press('End')
  await next.focus()
  await page.keyboard.press('Enter')
  await startsAt(page, LAST + SCREEN, 'to the end')
  await expect(next, 'none after the end').toHaveAttribute('aria-disabled', 'true')
  await page.keyboard.press('Enter')
  await page.waitForTimeout(300)
  expect(page.url(), 'and it opens no chapter').toBe(reader(EN_312))
})

test('with reduced motion a page turns at once, and the bars come and go with no transition', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: SCREEN })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await keepMode(page, 'overlap')
  await madeChapter312(page)
  await openChapter(page, EN_312, 30)
  const moves = await page.evaluate(async () => {
    const seen: number[] = []
    const watch = () => seen.push(scrollY)
    addEventListener('scroll', watch)
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'PageDown', bubbles: true }))
    for (let frame = 0; frame < 10; frame++) await new Promise(requestAnimationFrame)
    removeEventListener('scroll', watch)
    return [...new Set(seen)]
  })
  expect(moves, 'one move, straight to the next page').toEqual([-64 + STEP + 64])
  expect(await topBar(page).evaluate(bar => getComputedStyle(bar).transitionDuration)).toBe('0s')
})

/** Turns pages forward with Page Down until the bar reads `percent` or more, a turn at a time, and answers how many it took. */
const turnTo = async (page: Page, percent: number) => {
  for (let turns = 0; turns < 200; turns++) {
    if (Number.parseInt(await place(page).textContent() ?? '0') >= percent) return turns
    const at = await pageStart(page)
    await page.keyboard.press('PageDown')
    await expect.poll(() => pageStart(page)).not.toBe(at)
    // the bar reads the page the frame after the window moved
    await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))))
  }
  throw new Error(`never ${percent}%`)
}

test('reading a chapter page by page counts it once its last page is shown and raises stub\'s list once; the control, End to the last page, counts nothing', async ({ page }) => {
  test.setTimeout(120_000)
  await page.setViewportSize({ width: 1440, height: SCREEN })
  await keepMode(page, 'overlap')
  await track(page, 311)
  await madeChapter312(page)
  await openChapter(page, EN_312, 30)
  await expect(count(page)).toHaveValue('311', { timeout: 30_000 })
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).overflowY), 'pages, not a scroll').toBe('hidden')
  await page.keyboard.press('End')
  const bottom = await bottomBar(page).evaluate(bar => (bar as HTMLElement).offsetHeight)
  await startsAt(page, LAST + bottom, 'End: the last page, the strip\'s end over the bottom bar shown as the chapter opens')
  await expect(place(page)).toHaveText('100%')
  await page.waitForTimeout(1_500)
  await expect(count(page), 'the control: End to the last page').toHaveValue('311')
  expect(await keptPlaces(page), 'and nothing kept').toEqual([])

  await openChapter(page, EN_312, 30)
  await expect(count(page)).toHaveValue('311', { timeout: 30_000 })
  await turnTo(page, 84)
  await page.waitForTimeout(1_500)
  await expect(count(page), 'the control: 84 percent').toHaveValue('311')
  expect(await turnTo(page, 100), 'turned to the last page').toBeGreaterThan(0)
  await startsAt(page, LAST, 'the last page')
  await expect(count(page), 'chapter 312 read').toHaveValue('312')
  await expect.poll(() => keptPlaces(page), 'kept finished').toEqual([[EN_312, expect.any(Number)]])
  await page.keyboard.press('PageDown')
  await page.keyboard.press('PageUp')
  await page.keyboard.press('PageDown')
  await page.waitForTimeout(1_500)
  await expect(count(page), 'once').toHaveValue('312')
})

test('in a page mode the next chapter is read ahead past 85 percent, as when the strip scrolls', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: SCREEN })
  await keepMode(page, 'overlap')
  await madeChapter312(page)
  await openChapter(page, EN_312, 30)
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).overflowY), 'pages, not a scroll').toBe('hidden')
  await turnTo(page, 70)
  await page.waitForTimeout(500)
  expect((await relayed(page)).filter(url => url.includes('episode_no=315')), 'nothing read ahead yet').toEqual([])
  await turnTo(page, 86)
  await expect.poll(async () => (await relayed(page)).filter(url => url.includes('episode_no=315')), 'the next chapter read ahead').toEqual([built('en', 2154, 315), `${WEBTOON}/en/action/omniscient-reader/s2-ep-313-chapter-51-colossal-story-2/viewer?title_no=2154&episode_no=315`])
  await page.keyboard.press('End')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowRight')
  await expect(page).toHaveURL(reader(EN_313))
  await expect(boxes(page), 'read ahead, its boxes at once').toHaveCount(146)
})

test('the percent and the place kept are the same in Scroll and in each page mode at the same picture, a kept place opens on a page starting there, and a change of mode keeps the picture at the top', async ({ page }) => {
  test.setTimeout(120_000)
  await page.setViewportSize({ width: 1440, height: SCREEN })
  await madeChapter312(page)
  await openChapter(page, EN_312, 30)
  await readOn(page, 40)
  await expect.poll(() => keptPlaces(page), 'scrolled to 40 percent, kept').toEqual([[EN_312, 400, 1000, expect.any(Number)]])
  const edge = () => boxes(page).nth(12).evaluate(box => box.getBoundingClientRect().top)
  expect(await topPicture(page)).toBe(12)
  const before = await edge()
  // how far the window scrolls in Scroll once the chapter's end is drawn and stays as it is, which a page mode leaves
  // as it was
  await rowsAnswered(page, 'webtoon:en.2154-313')
  const range = () => page.evaluate(() => document.documentElement.scrollHeight - innerHeight)
  let scrolls: number | undefined
  await expect.poll(async () => {
    const now = await range()
    const same = now === scrolls
    scrolls = now
    return same
  }, { intervals: [500] }).toBe(true)
  for (const mode of ['overlap', 'gaps', 'scroll', 'gaps', 'overlap'] as const) {
    await modeFromAnotherTab(page, mode)
    await expect.poll(() => page.evaluate(() => document.querySelector('.paged') !== null), mode).toBe(mode !== 'scroll')
    expect(Math.abs(await edge() - before), `${mode}: the picture at the top, within a pixel`).toBeLessThanOrEqual(1)
    await expect(place(page), `${mode}: the same percent`).toHaveText('40%')
    if (mode === 'scroll') {
      expect(await strip(page).evaluate(strip => (strip.parentElement as HTMLElement).style.minBlockSize), 'Scroll: the reader no taller than what it draws').toBe('')
      expect(await range(), 'Scroll: the window scrolls as far as before the pages').toBe(scrolls)
    }
  }
  for (const mode of ['overlap', 'gaps', 'image'] as const) {
    await keepMode(page, mode)
    await openChapter(page, EN_312, 30)
    await expect(place(page), `${mode}: the place kept, the same percent`).toHaveText('40%', { timeout: 30_000 })
    await expect.poll(() => topPicture(page), `${mode}: the same picture`).toBe(12)
    await expect.poll(() => edge(), `${mode}: a page starting at it`).toBe(0)
    await page.keyboard.press('PageDown')
    await expect(place(page)).not.toHaveText('40%')
    await page.keyboard.press('PageUp')
    await expect(place(page), `${mode}: back on it`).toHaveText('40%')
    await expect.poll(() => edge()).toBe(0)
  }
  await page.addInitScript(() => localStorage.removeItem('stub.reader.mode'))
  await openChapter(page, EN_312, 30)
  await expect(place(page), 'and in Scroll again').toHaveText('40%', { timeout: 30_000 })
  await expect.poll(() => edge()).toBe(0)
})

for (const [width, height] of [[320, 640], [360, 740], [390, 844], [768, 1024], [1440, 900]] as const) {
  test(`at ${width} px a page mode scrolls nothing sideways: a page, the end's page, and in each mode`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await keepMode(page, 'overlap')
    await madeChapter312(page)
    await openChapter(page, EN_312, 30)
    for (const mode of ['overlap', 'gaps', 'image'] as const) {
      await modeFromAnotherTab(page, mode)
      await expect(page.locator('.paged'), mode).toHaveCount(1)
      await page.keyboard.press('Home')
      await page.keyboard.press('PageDown')
      expect(await overflowX(page), `${mode}: a page`).toBe(0)
      await page.keyboard.press('End')
      await page.keyboard.press('PageDown')
      await expect(page.locator('.end .card')).toBeInViewport()
      expect(await overflowX(page), `${mode}: the end`).toBe(0)
    }
  })
}

test('in a page mode Chapters, Width, Full screen and the sidebar work as when the strip scrolls, the page kept', async ({ page }) => {
  test.setTimeout(90_000)
  await page.setViewportSize({ width: 1440, height: SCREEN })
  await keepMode(page, 'overlap')
  await madeChapter312(page)
  await openChapter(page, EN_312, 30)
  await rowsAnswered(page, 'webtoon:en.2154-313')
  for (let turn = 0; turn < 3; turn++) await page.keyboard.press('PageDown')
  await startsAt(page, -64 + 3 * STEP)
  const [first, edge] = await pictureAtTop(page)
  const kept = async (why: string) => {
    await expect.poll(async () => {
      const [index, offset] = await pictureAtTop(page)
      return index === first ? Math.abs(offset / await boxes(page).nth(index).evaluate(box => box.getBoundingClientRect().height) - edge / 1280) : Infinity
    }, why).toBeLessThanOrEqual(0.002)
  }
  await page.mouse.click(720, 450)
  await expect.poll(() => shown(bottomBar(page))).toBe(true)

  await chaptersControl(page).click()
  await expect(reading(page)).toBeFocused()
  await page.mouse.click(1000, 450)
  await expect(panel(page), 'a click outside closes the list').toHaveCount(0)
  await startsAt(page, -64 + 3 * STEP, 'and turns no page')
  await chaptersControl(page).click()
  await page.keyboard.press('PageDown')
  await startsAt(page, -64 + 3 * STEP, 'Page Down in the list turns no page')
  await page.keyboard.press('Escape')
  await expect(chaptersControl(page)).toBeFocused()

  await widthControl(page).click()
  await page.getByRole('menuitemradio', { name: 'Narrow' }).click()
  await expect.poll(() => stripWide(page)).toBe(600)
  await kept('narrow: the same place at the page\'s top')
  await page.keyboard.press('PageDown')
  await page.keyboard.press('PageUp')
  await kept('narrow: a page turned and back')
  await widthControl(page).click()
  await page.getByRole('menuitemradio', { name: 'Chapter width' }).click()
  await expect.poll(() => stripWide(page)).toBe(800)
  await kept('chapter width')

  await bottomBar(page).getByRole('button', { name: 'Full screen' }).click()
  await expect.poll(() => fullScreen(page)).toBe('html')
  await kept('in full screen')
  const at = await pageStart(page)
  await page.keyboard.press('PageDown')
  await startsAt(page, at + await page.evaluate(() => innerHeight) * 0.88, 'a page of the full screen')
  await page.keyboard.press('PageUp')
  await bottomBar(page).getByRole('button', { name: 'Exit full screen' }).click()
  await expect.poll(() => fullScreen(page)).toBe(null)
  await kept('out of it')

  await showSidebar(page).click()
  await expect(sidebar(page)).toBeVisible()
  const header = (await page.locator('header').boundingBox())!
  await expect.poll(async () => (await pictureAtTop(page))[0], 'beside the sidebar, a page starts under stub\'s header').toBeGreaterThanOrEqual(first)
  const under = () => strip(page).evaluate((strip, line) => line - strip.getBoundingClientRect().top, header.y + header.height)
  const start = await under()
  await page.keyboard.press('PageDown')
  await expect.poll(async () => Math.abs(await under() - start - (SCREEN - header.height) * 0.88), 'a page the window\'s height under the header').toBeLessThanOrEqual(1)
  await page.mouse.click(1300, 450)
  await expect.poll(async () => Math.abs(await under() - start - 2 * (SCREEN - header.height) * 0.88), 'a click on the end third').toBeLessThanOrEqual(1)
  await sidebar(page).getByRole('button', { name: 'Chapters' }).click()
  await expect(reading(page)).toBeFocused()
  await page.keyboard.press('Escape')
  await hideSidebar(page).click()
  await expect(sidebar(page)).toHaveCount(0)
  expect(await overflowX(page)).toBe(0)
})

test('in a page mode a Naver Webtoon chapter keeps the page under the reader still as its heights arrive, and a turn back lands on the page turned from', async ({ page }) => {
  test.setTimeout(90_000)
  await page.setViewportSize({ width: 1440, height: SCREEN })
  await keepMode(page, 'overlap')
  const held = TOWER.map(() => Promise.withResolvers<void>())
  await answerWebtoon(page, { [naverAt(314)]: { status: 200, body: madeNaver(314, held.length) }, [naverAt(315)]: { status: 302 } })
  await page.route(NAVER_PICTURES, async route => {
    const index = Number(/\/(\d+)\.jpg$/.exec(route.request().url())![1])
    await held[index]!.promise
    await route.fulfill(naverSvg(TOWER[index]![1]))
  })
  try {
    await page.goto(reader(korean(314)), { waitUntil: 'domcontentloaded' })
    await expect(boxes(page)).toHaveCount(held.length, { timeout: 30_000 })
    // five stand-ins 1600 tall at 690 wide: a page into the third picture
    for (let turn = 0; turn < 5; turn++) await page.keyboard.press('PageDown')
    await startsAt(page, -64 + 5 * STEP)
    const [index, offset] = await pictureAtTop(page)
    expect(index).toBe(2)
    const share = offset / 1600
    await expect(place(page)).toHaveText('49%')
    // the first picture is a screen and more over the window, where no picture is drawn
    for (const learned of [1, 2]) {
      held[learned]!.resolve()
      await expect.poll(() => boxes(page).nth(learned).evaluate(box => box.getBoundingClientRect().height)).toBeCloseTo(TOWER[learned]![1], 0)
      await expect.poll(async () => {
        const [at, into] = await pictureAtTop(page)
        return at === 2 ? Math.abs(into / await boxes(page).nth(2).evaluate(box => box.getBoundingClientRect().height) - share) : Infinity
      }, `picture ${learned} learned: the same part of the third at the top`).toBeLessThanOrEqual(0.001)
      await expect(place(page)).toHaveText('49%')
    }
    await page.keyboard.press('PageUp')
    await expect.poll(async () => (await pictureAtTop(page))[0], 'a turn back after the heights').toBeLessThanOrEqual(2)
    await page.keyboard.press('PageDown')
    await expect(place(page), 'and forward, the same page').toHaveText('49%')
  } finally {
    for (const answer of held) answer.resolve()
  }
})

/** English chapter 312 made with a picture of each of `sizes`, each drawn at its own size wherever it is asked. */
const sizedPictures312 = async (page: Page, sizes: readonly (readonly [number, number])[]) => {
  await sizedChapter312(page, sizes)
  await page.route(/^https:\/\/swebtoon-phinf\.pstatic\.net\/made\/314\/(\d+)\.jpg/, route => {
    const [width, height] = sizes[Number(/\/(\d+)\.jpg/.exec(route.request().url())![1]) - 1]!
    return route.fulfill({ contentType: 'image/svg+xml', body: `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="#469"/></svg>` })
  })
}

/**
 * How the picture of box `index` is drawn: its box, and the picture's own rectangle inside it, as `object-fit: contain`
 * draws it in the picture's content box.
 */
const drawnPicture = (page: Page, index: number) => boxes(page).nth(index).evaluate(box => {
  const img = box.querySelector('img')
  if (!img?.naturalWidth) return 'not drawn'
  const { left, top, width, height } = box.getBoundingClientRect()
  const own = img.getBoundingClientRect()
  const style = getComputedStyle(img)
  const [x, y] = [own.left + Number.parseFloat(style.paddingLeft), own.top + Number.parseFloat(style.paddingTop)]
  const [wide, tall] = [own.width - Number.parseFloat(style.paddingLeft) - Number.parseFloat(style.paddingRight), own.height - Number.parseFloat(style.paddingTop) - Number.parseFloat(style.paddingBottom)]
  const scale = Math.min(wide / img.naturalWidth, tall / img.naturalHeight)
  const [drawnWidth, drawnHeight] = [img.naturalWidth * scale, img.naturalHeight * scale]
  return {
    box: [left, top, width, height].map(Math.round),
    fit: style.objectFit,
    picture: [x + (wide - drawnWidth) / 2, y + (tall - drawnHeight) / 2, drawnWidth, drawnHeight].map(Math.round),
  }
})

test('one picture each: each picture is a page, whole, as large as the strip\'s width and the screen let it, centred; the pages turn by picture, the end after the last', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: SCREEN })
  await keepMode(page, 'image')
  // a page, a long strip's picture and a picture wider than the strip
  await sizedPictures312(page, [[800, 1280], [800, 8000], [1600, 800], [800, 1280], [800, 1280]])
  await openChapter(page, EN_312, 5)
  await expect.poll(() => drawn(page, 0)).toBe(800)
  // A classic scrollbar reserves part of the 1440 px viewport. The strip centres in the space left.
  const available = await page.evaluate(() => document.documentElement.getBoundingClientRect().width)
  const left = (width: number) => Math.round((available - width) / 2)
  // the bars shown as the chapter opens, 64 px over the picture and 76 under it: the picture as tall as the room between
  expect(await drawnPicture(page, 0), 'a page, as tall as the screen between the bars').toEqual({ box: [left(800), 0, 800, SCREEN], fit: 'contain', picture: [left(475), 64, 475, SCREEN - 64 - 76] })
  await expect(place(page)).toHaveText('0%')
  await page.mouse.click(1300, 450)
  await startsAt(page, SCREEN, 'the next picture')
  await expect.poll(() => drawn(page, 1)).toBe(800)
  expect(await drawnPicture(page, 1), 'the long one shrunk to the screen, between the bars the mouse in the margin keeps').toEqual({ box: [left(800), 0, 800, SCREEN], fit: 'contain', picture: [left(76), 64, 76, SCREEN - 64 - 76] })
  await expect(place(page), 'the place by picture').toHaveText('20%')
  await page.keyboard.press('PageDown')
  await startsAt(page, 2 * SCREEN)
  await expect.poll(() => drawn(page, 2)).toBe(1600)
  expect(await drawnPicture(page, 2), 'the wide one to the strip\'s width, centred down the screen').toEqual({ box: [left(800), 0, 800, SCREEN], fit: 'contain', picture: [left(800), 250, 800, 400] })
  await expect(boxes(page).nth(1), 'and nothing of the one before').not.toBeInViewport()
  await expect(boxes(page).nth(3), 'nor of the one after').not.toBeInViewport()
  expect(await coverTop(page), 'no cover: a box is a page').toBe(null)
  await page.keyboard.press('End')
  await startsAt(page, 4 * SCREEN, 'End: the last picture')
  await expect(place(page)).toHaveText('100%')
  await page.keyboard.press('ArrowRight')
  await startsAt(page, 5 * SCREEN, 'then the end')
  await expect(page.locator('.end .card')).toBeInViewport()
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('Home')
  await startsAt(page, 0, 'Home: the first')
  await expect.poll(() => drawn(page, 0)).toBe(800)
  await page.setViewportSize({ width: 1440, height: 700 })
  await expect.poll(() => drawnPicture(page, 0), 'a window less tall, a page less tall').toEqual({ box: [left(800), 0, 800, 700], fit: 'contain', picture: [left(700 * 800 / 1280), 0, 438, 700] })
  await page.keyboard.press('PageDown')
  await startsAt(page, 700)
  expect(await overflowX(page)).toBe(0)
})

test('one picture each: a change of mode shows the picture at the top of the screen, and back in the strip it is at the screen\'s top; beside the sidebar each page is under stub\'s header', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: SCREEN })
  await madeChapter312(page)
  await openChapter(page, EN_312, 30)
  await rowsAnswered(page, 'webtoon:en.2154-313')
  await readOn(page, 41)
  expect(await pictureAtTop(page), 'scrolled a third into picture 12').toEqual([12, expect.closeTo(1280 * 0.3, 0)])
  await modeFromAnotherTab(page, 'image')
  await expect.poll(() => pageStart(page), 'its box the page shown').toBe(12 * SCREEN)
  await expect(place(page)).toHaveText('40%')
  await page.keyboard.press('PageDown')
  await expect(place(page)).toHaveText('43%')
  await modeFromAnotherTab(page, 'overlap')
  await expect.poll(async () => (await pictureAtTop(page)).map(value => Math.round(value) + 0), 'picture 13 at the top of the strip again').toEqual([13, 0])
  await expect(place(page)).toHaveText('43%')

  await modeFromAnotherTab(page, 'image')
  await page.mouse.click(720, 450)
  await showSidebar(page).click()
  await expect(sidebar(page)).toBeVisible()
  const header = (await page.locator('header').boundingBox())!
  await expect.poll(() => boxes(page).nth(13).evaluate(box => [Math.round(box.getBoundingClientRect().top), Math.round(box.getBoundingClientRect().height)]), 'under the header, as tall as the room under it').toEqual([Math.round(header.y + header.height), Math.round(SCREEN - header.y - header.height)])
  await expect(place(page)).toHaveText('43%')
  await page.keyboard.press('PageDown')
  await expect.poll(() => boxes(page).nth(14).evaluate(box => Math.round(box.getBoundingClientRect().top))).toBe(Math.round(header.y + header.height))
  await expect(place(page)).toHaveText('47%')
})

/** A PNG `width` by `height`, each pixel the colour `paint(x, y)` gives. */
const png = (width: number, height: number, paint: (x: number, y: number) => readonly [number, number, number]) => {
  const row = width * 3 + 1
  const raw = Buffer.alloc(row * height)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) raw.set(paint(x, y), y * row + 1 + x * 3)
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data])
    const length = Buffer.alloc(4)
    length.writeUInt32BE(data.length)
    const sum = Buffer.alloc(4)
    sum.writeUInt32BE(crc32(body))
    return Buffer.concat([length, body, sum])
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header.set([8, 2], 8)
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))])
}
// art: a figure's colours, changing across a row and down the picture, never a whole row of one tone
const art = (x: number, y: number) => [(x * 7 + y * 3) % 200 + 30, (x * 3 + y * 5) % 180 + 40, (x + y) % 150 + 60] as const
const WHITE = [255, 255, 255] as const
const BLACK = [0, 0, 0] as const
/** Chapter 312's picture `number`, from 1, on WEBTOON's second picture host. */
const madePicture = (number: number) => `https://swebtoon-phinf.pstatic.net/made/314/${number}.jpg?type=q90`
/**
 * English chapter 312 made with 30 pictures of 800 by 640, the first three drawn here: a white gutter of 30 rows across
 * the first two, 15 rows at the end of the first and 15 at the start of the second, each too short alone (24 rows at
 * 800 px), then a black gutter of 60 rows in the third, 100 rows down it. The strip's first page, at 64 px over its top,
 * searches 536 to 836 px down it and ends at 640.5 px; the second searches 1240.5 to 1540.5 px and ends at about 1410 px,
 * the black gutter's middle; the third ends nowhere and overlaps. Answered through the relay, and at their own addresses
 * as the strip asks them there.
 */
const gutters312 = async (page: Page) => {
  await answerWebtoon(page, { [built('en', 2154, 314)]: { status: 200, body: madePage(2154, 314, 30, 640) } })
  const made = new Map([
    [madePicture(1), png(800, 640, (x, y) => y >= 625 ? WHITE : art(x, y))],
    [madePicture(2), png(800, 640, (x, y) => y < 15 ? WHITE : art(x, y + 640))],
    [madePicture(3), png(800, 640, (x, y) => y >= 100 && y < 160 ? BLACK : art(x, y + 1280))],
  ])
  const bytes = Object.fromEntries([...made].map(([url, picture]) => [url, picture.toString('base64')]))
  await page.addInitScript(bytes => Object.assign(window, { specPictures: { ...(window as unknown as { specPictures?: object }).specPictures, bytes } }), bytes)
  await page.route(/^https:\/\/swebtoon-phinf\.pstatic\.net\/made\/314\//, route => {
    const picture = made.get(route.request().url())
    return picture ? route.fulfill({ contentType: 'image/png', body: picture }) : route.fallback()
  })
}
/** Whether every picture on the screen, and `above` and `below` screens over and under it, is drawn, none of its boxes waiting. */
const pageDrawn = (page: Page, above = 0, below = 0) => strip(page).evaluate((strip, [above, below]) => [...strip.children].filter(box => {
  const { top, bottom } = box.getBoundingClientRect()
  return bottom > -above * innerHeight && top < (1 + below) * innerHeight
}).every(box => (box.querySelector('img') as HTMLImageElement | null)?.complete && box.querySelector('img')!.naturalWidth > 0), [above, below] as const)
/** Has the relay hold the pictures at `urls` from the next load on, or fail every picture. */
const relayPictures = (page: Page, how: { held?: string[], fail?: boolean }) =>
  page.addInitScript(how => Object.assign(window, { specPictures: { ...(window as unknown as { specPictures?: object }).specPictures, ...how } }), how)
/** Every picture of chapter 312 the relay was asked for, in order. */
const relayedPictures = async (page: Page) => (await relayed(page)).filter(url => url.includes('/made/314/'))
/** The object URLs made and not revoked, counted from the page's load (`countObjectUrls`). */
const liveObjectUrls = (page: Page) => page.evaluate(() => (window as unknown as { specObjectUrls: Set<string> }).specObjectUrls.size)
const countObjectUrls = (page: Page) => page.addInitScript(() => {
  const live = new Set<string>()
  Object.assign(window, { specObjectUrls: live })
  const [create, revoke] = [URL.createObjectURL.bind(URL), URL.revokeObjectURL.bind(URL)]
  URL.createObjectURL = object => {
    const url = create(object)
    live.add(url)
    return url
  }
  URL.revokeObjectURL = url => {
    live.delete(url)
    revoke(url)
  }
})

test('cut at gaps: a page whose last third shows a gutter ends on it, the cover hiding the next panel, and the next page starts on it; a gutter across two files too; with none, the page overlaps; back, the same cut', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: SCREEN })
  await keepMode(page, 'gaps')
  await gutters312(page)
  await openChapter(page, EN_312, 30)
  await expect.poll(() => coverTop(page), 'the first page ends at the gutter across its first two pictures').toBeCloseTo(64 + 640.5, 0)
  expect(await page.evaluate(() => {
    const cover = document.elementFromPoint(720, 820)!
    return [cover.className, getComputedStyle(cover).backgroundColor]
  }), 'the next panel under the cover, the page\'s background').toEqual(['page-cover', 'rgb(15, 15, 15)'])
  expect(await page.evaluate(() => document.elementFromPoint(720, 690)?.localName), 'the strip over it').toBe('img')
  const [cover, column] = await Promise.all([pageCover(page).boundingBox(), strip(page).boundingBox()])
  expect([cover!.x, cover!.width, cover!.y + cover!.height], 'as wide as the strip, to the screen\'s bottom').toEqual([column!.x, column!.width, SCREEN])
  await page.keyboard.press('PageDown')
  await startsAt(page, 640.5, 'the next page starts at the gutter')
  await expect.poll(async () => Math.abs((await coverTop(page))! - (1410 - 640.5)) <= 2, 'and ends at the black one').toBe(true)
  await page.keyboard.press('PageDown')
  await expect.poll(async () => Math.abs(await pageStart(page) - 1410) <= 2, 'the third page starts there').toBe(true)
  const third = await pageStart(page)
  await expect.poll(() => coverTop(page), 'and ends nowhere').toBe(null)
  await page.keyboard.press('PageDown')
  await startsAt(page, third + STEP, 'so the fourth overlaps it')
  for (const [at, cut] of [[third, null], [640.5, 1410 - 640.5], [-64, 64 + 640.5]] as const) {
    await page.keyboard.press('PageUp')
    await startsAt(page, at, `back to ${at}`)
    if (cut === null) await expect.poll(() => coverTop(page)).toBe(null)
    else await expect.poll(async () => Math.abs((await coverTop(page))! - cut) <= 2, `${at}: the same cut`).toBe(true)
  }
  await page.keyboard.press('PageDown')
  await startsAt(page, 640.5, 'and the same pages forward')
})

test('cut at gaps: each picture is read once through FKN with no credentials and no Referer, never from its own address, and drawn from those bytes; a page\'s last third stays covered until its pictures arrive; no object URL is left when the chapter closes', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: SCREEN })
  await keepMode(page, 'gaps')
  await countObjectUrls(page)
  await gutters312(page)
  await relayPictures(page, { held: [madePicture(2)] })
  const own: string[] = []
  page.on('request', request => { if (request.url().includes('/made/314/')) own.push(request.url()) })
  await openChapter(page, EN_312, 30)
  await expect.poll(() => drawn(page, 0)).toBe(800)
  await expect.poll(() => coverTop(page), 'the last third covered while its second picture is held').toBe(600)
  await expect(boxes(page).nth(1).locator('img'), 'not drawn').toHaveCount(0)
  await page.waitForTimeout(500)
  expect(await coverTop(page), 'still covered').toBe(600)
  await page.evaluate(() => { (window as unknown as { specPictures: { held: string[] } }).specPictures.held = [] })
  await expect.poll(() => coverTop(page), 'then uncovered down to the cut, never covered back').toBeCloseTo(64 + 640.5, 0)
  for (let turn = 0; turn < 12; turn++) {
    await page.keyboard.press('PageDown')
    await expect.poll(() => pageDrawn(page), `turn ${turn + 1}: the page drawn`).toBe(true)
  }
  const asked = await relayedPictures(page)
  expect(asked.length, 'the control: pictures read').toBeGreaterThan(10)
  expect(new Set(asked).size, 'each once').toBe(asked.length)
  expect(own, 'none from its own address').toEqual([])
  expect(await page.evaluate(() => [...document.querySelectorAll('ol.strip img')].map(img => (img as HTMLImageElement).src.slice(0, 5))), 'each drawn from its bytes').toEqual(expect.arrayContaining(['blob:']))
  expect(new Set(await page.evaluate(() => [...document.querySelectorAll('ol.strip img')].map(img => (img as HTMLImageElement).src.slice(0, 5))))).toEqual(new Set(['blob:']))
  const inits = await page.evaluate(() => (window as unknown as { specPictures: { asked: { headers: string[], credentials?: string, referrer?: string }[] } }).specPictures.asked)
  expect(inits.length, 'every read\'s request').toBeGreaterThanOrEqual(asked.length)
  expect(inits.filter(({ headers, credentials, referrer }) => headers.length || credentials || referrer), 'asked with nothing of the viewer\'s').toEqual([])
  // the pictures the strip reads ahead drawn too, a screen over the page and three under it (src/components/reader/strip.ts),
  // as they are by the next turn: the strip lets go of the bytes of those a turn took out of that window as it reads
  // those the turn brought in, after the next frame, and quick turns on GitHub's runner counted 8 held for 3 drawn
  await expect.poll(() => pageDrawn(page, 1, 3), 'the pictures read ahead drawn').toBe(true)
  expect(await liveObjectUrls(page), 'the drawn pictures\' alone').toBeLessThanOrEqual(await page.locator('ol.strip img').count() + 4)
  await modeFromAnotherTab(page, 'overlap')
  await expect.poll(() => liveObjectUrls(page), 'another mode lets them go').toBe(0)
  await modeFromAnotherTab(page, 'gaps')
  await expect.poll(() => liveObjectUrls(page)).toBeGreaterThan(0)
  await topBar(page).getByRole('link', { name: 'Omniscient Reader' }).evaluate((link: HTMLAnchorElement) => link.click())
  await expect(page).toHaveURL(new RegExp(`/title/ag:\\([^/]*anilist:119257`))
  await expect.poll(() => liveObjectUrls(page), 'none once the chapter closes').toBe(0)
})

test('cut at gaps, the control: with the relay failing, each picture is drawn from its own address, with no Referer, and every page overlaps', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: SCREEN })
  await keepMode(page, 'gaps')
  await gutters312(page)
  await relayPictures(page, { fail: true })
  const own: Promise<[string, string | undefined]>[] = []
  page.on('request', request => { if (request.url().includes('/made/314/')) own.push(request.allHeaders().then(headers => [request.url(), headers.referer])) })
  await openChapter(page, EN_312, 30)
  await expect.poll(() => drawn(page, 1)).toBe(800)
  await expect.poll(() => coverTop(page), 'no cut: the picture cannot be read').toBe(null)
  await page.keyboard.press('PageDown')
  await startsAt(page, -64 + STEP, 'the page overlapped')
  const asked = await Promise.all(own)
  expect(asked.map(([url]) => url), 'from their own addresses').toEqual(expect.arrayContaining([madePicture(1), madePicture(2)]))
  expect(asked.filter(([, referer]) => referer), 'with no Referer').toEqual([])
  expect((await relayedPictures(page)).length, 'after the relay was asked').toBeGreaterThan(0)
})

test('in Scroll the strip asks no picture through FKN, each from its own address once, as it always did', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: SCREEN })
  await gutters312(page)
  const own: string[] = []
  page.on('request', request => { if (request.url().includes('/made/314/')) own.push(request.url()) })
  await openChapter(page, EN_312, 30)
  await readOn(page, 30)
  await expect.poll(() => page.evaluate(() => [...document.querySelectorAll('ol.strip img')].every(img => (img as HTMLImageElement).complete))).toBe(true)
  expect(await relayedPictures(page), 'none through FKN').toEqual([])
  expect(new Set(own).size, 'each once').toBe(own.length)
  expect(own.length, 'the control: pictures asked').toBeGreaterThan(8)
  expect(await page.evaluate(() => [...document.querySelectorAll('ol.strip img')].some(img => (img as HTMLImageElement).src.startsWith('blob:'))), 'none drawn from bytes').toBe(false)
})

const readingControl = (page: Page) => bottomBar(page).getByRole('button', { name: /^Reading: / })
const MODES = ['Scroll', 'Pages, cut at gaps', 'Pages, overlapping', 'Pages, one picture each'] as const

test('the Reading control beside Width opens above it a menu of the four ways under its heading, the one in use checked; each opens from it, the picture at the top kept, and is kept across a reload and in another tab', async ({ page }) => {
  test.setTimeout(90_000)
  await page.setViewportSize({ width: 1440, height: SCREEN })
  await madeChapter312(page)
  await openChapter(page, EN_312, 30)
  await rowsAnswered(page, 'webtoon:en.2154-313')
  await readOn(page, 40)
  await page.mouse.click(720, 450)
  await expect.poll(() => shown(bottomBar(page))).toBe(true)
  const control = readingControl(page)
  await expect(control).toHaveText('Reading')
  await expect(control).toHaveAttribute('aria-haspopup', 'menu')
  expect(await bottomBar(page).locator('.tools > .button').evaluateAll(buttons => buttons.map(button => button.classList[1])), 'beside Width').toEqual(['chapters', 'discuss', 'language', 'width', 'reading', 'full', 'light', 'display'])
  let checked: string = 'Scroll'
  for (const [mode, kept] of [['Pages, overlapping', 'overlap'], ['Pages, cut at gaps', 'gaps'], ['Scroll', null], ['Pages, one picture each', 'image']] as const) {
    await expect(control, 'named by the way in use').toHaveAccessibleName(`Reading: ${checked}`)
    await control.click()
    const menu = page.getByRole('menu')
    await expect(menu.locator('.head'), 'under its heading').toHaveText('Reading')
    await expect(menu.getByRole('menuitemradio')).toHaveText([...MODES])
    await expect(menu.getByRole('menuitemradio', { checked: true }), 'the one in use checked and focused').toHaveAccessibleName(checked)
    await expect(menu.getByRole('menuitemradio', { checked: true })).toBeFocused()
    const [box, button] = await Promise.all([menu.boundingBox(), control.boundingBox()])
    expect(box!.y + box!.height, 'above the control').toBeLessThanOrEqual(button!.y)
    await page.keyboard.press('ArrowDown')
    await menu.getByRole('menuitemradio', { name: mode }).click()
    await expect(menu).toHaveCount(0)
    await expect.poll(() => page.evaluate(() => localStorage.getItem('stub.reader.mode')), mode).toBe(kept)
    await expect.poll(() => topPicture(page), `${mode}: the picture at the top`).toBe(12)
    await expect(place(page), `${mode}: the same place`).toHaveText('40%')
    await expect(control, 'the focus back on the control').toBeFocused()
    expect(await page.evaluate(() => document.querySelector('.paged') !== null), `${mode}: paged`).toBe(kept !== null)
    checked = mode
  }
  await page.reload()
  await expect(boxes(page)).toHaveCount(30, { timeout: 30_000 })
  await expect(readingControl(page), 'kept across a reload').toHaveAccessibleName('Reading: Pages, one picture each')
  await expect(page.locator('.one-each')).toHaveCount(1)
  const other = await page.context().newPage()
  await other.setViewportSize({ width: 1440, height: SCREEN })
  await other.goto(reader(EN_313))
  await expect(boxes(other)).toHaveCount(146, { timeout: 30_000 })
  await expect(readingControl(other), 'and in another tab').toHaveAccessibleName('Reading: Pages, one picture each')
  await readingControl(other).click()
  await other.getByRole('menuitemradio', { name: 'Pages, cut at gaps' }).click()
  await expect(readingControl(other), 'picked there').toHaveAccessibleName('Reading: Pages, cut at gaps')
  await expect(readingControl(page), 'followed here').toHaveAccessibleName('Reading: Pages, cut at gaps', { timeout: 15_000 })
  await expect(page.locator('.one-each')).toHaveCount(0)
  await expect(page.locator('.paged')).toHaveCount(1)
})

for (const [width, height] of [[320, 640], [360, 740], [390, 844]] as const) {
  test(`at ${width} px a phone's bar holds Reading as a tab of its icon alone, named in full, every tab inside the screen and nothing sideways, and its menu picks`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await madeChapter312(page)
    await openChapter(page, EN_312, 30)
    await rowsAnswered(page, 'webtoon:en.2154-313')
    const control = readingControl(page)
    await expect(control).toHaveAccessibleName('Reading: Scroll')
    const bar = (await bottomBar(page).boundingBox())!
    for (const tab of await bottomBar(page).locator('a, button').all()) {
      const box = (await tab.boundingBox())!
      expect([box.x >= 0, box.x + box.width <= width, box.y >= bar.y, box.y + box.height <= bar.y + bar.height], 'inside the bar').toEqual([true, true, true, true])
      expect(Math.min(box.width, box.height), 'a target of 44 px').toBeGreaterThanOrEqual(44)
    }
    expect(await control.evaluate(tab => [tab.querySelector('svg')!.getBoundingClientRect().width, tab.querySelector('span')!.getBoundingClientRect().width]), 'its icon alone, its word for a screen reader').toEqual([24, 1])
    expect(await overflowX(page)).toBe(0)
    await control.click()
    const menu = page.getByRole('menu')
    const box = (await menu.boundingBox())!
    expect([box.x >= 0, box.x + box.width <= width], 'its menu inside the screen').toEqual([true, true])
    await menu.getByRole('menuitemradio', { name: 'Pages, overlapping' }).click()
    await expect(control).toHaveAccessibleName('Reading: Pages, overlapping')
    await expect(page.locator('.paged')).toHaveCount(1)
    expect(await overflowX(page)).toBe(0)
  })
}

test('from the sidebar Reading opens its menu beside it and picks as from the bars', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: SCREEN })
  await keepSidebar(page)
  await madeChapter312(page)
  await openChapter(page, EN_312, 30)
  await sidebarAnswered(page, EN_313)
  const control = sidebar(page).getByRole('button', { name: 'Reading: Scroll' })
  await control.click()
  const [menu, button] = await Promise.all([page.getByRole('menu').boundingBox(), control.boundingBox()])
  expect(menu!.x, 'beside the sidebar').toBeGreaterThanOrEqual(button!.x + button!.width)
  await page.getByRole('menuitemradio', { name: 'Pages, overlapping' }).click()
  await expect(sidebar(page).getByRole('button', { name: 'Reading: Pages, overlapping' })).toBeFocused()
  await expect(page.locator('.paged')).toHaveCount(1)
  expect(await overflowX(page)).toBe(0)
})

test('cut at gaps picked on a page drawn from the pictures\' own addresses finds its cut once their bytes are read, not before', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: SCREEN })
  await keepMode(page, 'overlap')
  await gutters312(page)
  await relayPictures(page, { held: [madePicture(2)] })
  await openChapter(page, EN_312, 30)
  await expect.poll(() => pageDrawn(page), 'drawn from their own addresses').toBe(true)
  await modeFromAnotherTab(page, 'gaps')
  await expect.poll(() => coverTop(page), 'its last third covered while a picture\'s bytes are read').toBe(600)
  expect(await boxes(page).nth(1).getAttribute('data-bytes')).toBe('reading')
  await page.evaluate(() => { (window as unknown as { specPictures: { held: string[] } }).specPictures.held = [] })
  await expect.poll(() => coverTop(page), 'then down to the cut').toBeCloseTo(64 + 640.5, 0)
})

test('the end\'s page draws over no cover: the next chapter\'s card is what is under the mouse there, and a click on it opens that chapter, overlapping, cut at gaps and below a strip shorter than a screen', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: SCREEN })
  const card = page.locator('.end .card')
  const onTop = async (why: string) => {
    await expect(card, why).toBeVisible()
    const box = (await card.boundingBox())!
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2]
    expect(await page.evaluate(([x, y]) => document.elementFromPoint(x!, y!)?.closest('.card') !== null, [x, y]), `${why}: the card on top`).toBe(true)
    expect(await coverTop(page), `${why}: no cover`).toBe(null)
    await page.mouse.click(x, y)
    await expect(page, `${why}: the next chapter`).toHaveURL(reader(EN_313))
  }
  for (const mode of ['overlap', 'gaps'] as const) {
    await keepMode(page, mode)
    await madeChapter312(page)
    await openChapter(page, EN_312, 30)
    await page.keyboard.press('End')
    await page.keyboard.press('PageDown')
    await startsAt(page, 30 * 1280, `${mode}: the end's page`)
    await onTop(mode)
  }
  await sizedPictures312(page, [[800, 500]])
  await openChapter(page, EN_312, 1)
  await onTop('a strip shorter than a screen')
})

test('in a page mode no key turns a page behind the open Chapters, wherever the focus is, and none opens the chapter beside', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: SCREEN })
  await keepMode(page, 'overlap')
  await madeChapter312(page)
  await openChapter(page, EN_312, 30)
  await rowsAnswered(page, 'webtoon:en.2154-313')
  await page.mouse.click(720, 450)
  await expect.poll(() => shown(bottomBar(page))).toBe(true)
  await chaptersControl(page).click()
  await expect(reading(page)).toBeFocused()
  const box = (await panel(page).boundingBox())!
  await page.mouse.click(box.x + 4, box.y + 4)
  await expect(panel(page)).toHaveCount(1)
  expect(await page.evaluate(() => document.activeElement?.closest('[role="dialog"]') ?? null), 'the control: the focus out of the panel').toBe(null)
  for (const key of ['PageDown', 'Space', 'ArrowRight', 'End', 'ArrowLeft']) await page.keyboard.press(key)
  await page.waitForTimeout(300)
  await startsAt(page, -64, 'no page turned')
  expect(page.url(), 'no chapter opened').toBe(reader(EN_312))
  await expect(panel(page), 'the panel open still').toHaveCount(1)
})

test('in a page mode a drag that starts in the margin turns no page, nor does a click with Ctrl, Shift, Alt or Meta held', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: SCREEN })
  await keepMode(page, 'overlap')
  await madeChapter312(page)
  await openChapter(page, EN_312, 30)
  for (const [from, to] of [[100, 1350], [1350, 100]] as const) {
    await page.mouse.move(from, 450)
    await page.mouse.down()
    await page.mouse.move((from + to) / 2, 450, { steps: 5 })
    await page.mouse.move(to, 450, { steps: 5 })
    await page.mouse.up()
  }
  await page.waitForTimeout(200)
  await startsAt(page, -64, 'a drag from the margin to the margin')
  for (const key of ['Control', 'Shift', 'Alt', 'Meta']) {
    await page.keyboard.down(key)
    await page.mouse.click(1350, 450)
    await page.keyboard.up(key)
  }
  await page.waitForTimeout(200)
  await startsAt(page, -64, `a click with a key held`)
  await page.mouse.click(1000, 450)
  await startsAt(page, -64 + STEP, 'the control: a click, on the picture')
})

/**
 * The rows of the strip in sight on the page shown, from and to down the strip: under the top bar and over the bottom one
 * where they show, over the cover, inside the window and the strip.
 */
const inSight = (page: Page) => page.evaluate(() => {
  const strip = document.querySelector('ol.strip')!.getBoundingClientRect()
  const shown = (bar: Element | null) => {
    const box = bar?.getBoundingClientRect()
    return box && box.top >= -0.5 && box.bottom <= innerHeight + 0.5 ? box : undefined
  }
  const cover = document.querySelector<HTMLElement>('.page-cover')
  const from = Math.max(shown(document.querySelector('.bar.top'))?.bottom ?? 0, strip.top, 0)
  const to = Math.min(shown(document.querySelector('.bar.bottom'))?.top ?? innerHeight, cover && !cover.hidden ? cover.getBoundingClientRect().top : innerHeight, strip.bottom, innerHeight)
  return [from - strip.top, to - strip.top] as const
})
/** The rows of a strip `length` long that no band of `seen` shows, to a pixel. */
const unseen = (seen: readonly (readonly [number, number])[], length: number) => {
  const holes: [number, number][] = []
  let reach = 0
  for (const [from, to] of [...seen].sort(([one], [other]) => one - other)) {
    if (from > reach + 1) holes.push([Math.round(reach), Math.round(from)])
    reach = Math.max(reach, to)
  }
  if (reach < length - 1) holes.push([Math.round(reach), Math.round(length)])
  return holes
}
/** Waits for the page shown to be drawn and its cover to stay where it is. */
const settled = async (page: Page) => {
  await expect.poll(() => pageDrawn(page)).toBe(true)
  let last: number | null | undefined
  await expect.poll(async () => {
    const now = await coverTop(page)
    const same = now === last
    last = now
    return same
  }, { intervals: [150] }).toBe(true)
}
/** Turns pages forward with `turn` from the page shown to the end's, and answers the rows in sight on each. */
const walk = async (page: Page, turn: () => Promise<unknown>) => {
  const length = await strip(page).evaluate(strip => strip.getBoundingClientRect().height)
  const seen: (readonly [number, number])[] = []
  for (let pages = 0; pages < 300; pages++) {
    await settled(page)
    seen.push(await inSight(page))
    const at = await pageStart(page)
    await turn()
    await expect.poll(() => pageStart(page)).not.toBe(at)
    if (await pageStart(page) >= length - 1) return { seen, length }
  }
  throw new Error('no end')
}

test('with the bars shown, as the mouse resting in the margin keeps them, every row of the strip is in sight on a page, overlapping and cut at gaps', async ({ page }) => {
  test.setTimeout(120_000)
  await page.setViewportSize({ width: 1440, height: SCREEN })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await gutters312(page)
  for (const mode of ['overlap', 'gaps'] as const) {
    await keepMode(page, mode)
    await openChapter(page, EN_312, 30)
    await page.mouse.move(1340, 450)
    await expect.poll(() => bars(page), `${mode}: the mouse in the margin, the bars shown`).toEqual([true, true])
    const { seen, length } = await walk(page, () => page.mouse.click(1340, 450))
    expect(await bars(page), `${mode}: shown still`).toEqual([true, true])
    expect(unseen(seen, length), `${mode}: no row only ever under the bars`).toEqual([])
  }
})

test('one picture each: while the bars show, the picture shown is whole between them, and with them gone it takes the window\'s height', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: SCREEN })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await keepMode(page, 'image')
  await sizedPictures312(page, [[800, 1280], [800, 8000], [800, 1280]])
  await openChapter(page, EN_312, 3)
  await rowsAnswered(page, 'webtoon:en.2154-313')
  await expect.poll(() => drawn(page, 0)).toBe(800)
  expect(await bars(page), 'the bars shown as the chapter opens').toEqual([true, true])
  const [top, bottom] = await Promise.all([topBar(page).boundingBox(), bottomBar(page).boundingBox()])
  const between = async (index: number, why: string) => {
    const { picture } = await drawnPicture(page, index) as { picture: number[] }
    expect([picture[1]! >= top!.y + top!.height - 1, picture[1]! + picture[3]! <= bottom!.y + 1], why).toEqual([true, true])
  }
  await between(0, 'the first picture between the bars')
  await page.keyboard.press('PageDown')
  await startsAt(page, SCREEN)
  await expect.poll(() => bars(page)).toEqual([false, false])
  await expect.poll(async () => (await drawnPicture(page, 1) as { picture: number[] }).picture[3], 'the bars gone, the window\'s height').toBe(SCREEN)
  await page.mouse.click(720, 450)
  await expect.poll(() => bars(page)).toEqual([true, true])
  await between(1, 'shown again, between them again')
})

test.describe('pages on a phone held sideways', () => {
  test.use({ viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true })

  test('every row of the strip is in sight on a page, the first page\'s under the bars too, overlapping and cut at gaps', async ({ page }) => {
    test.setTimeout(120_000)
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await gutters312(page)
    for (const mode of ['overlap', 'gaps'] as const) {
      await keepMode(page, mode)
      await openChapter(page, EN_312, 30)
      await rowsAnswered(page, 'webtoon:en.2154-313')
      expect(await bars(page), `${mode}: the bars shown as the chapter opens`).toEqual([true, true])
      const { seen, length } = await walk(page, () => page.touchscreen.tap(800, 200))
      expect(unseen(seen, length), mode).toEqual([])
    }
  })
})

/**
 * English chapter 312 made with 30 pictures of 400 by 320, drawn at that width, each with a white gutter of 20 rows at the
 * same place, 150 rows down: a gap in the last third of many a page.
 */
const guttered312 = async (page: Page) => {
  await sizedChapter312(page, Array.from({ length: 30 }, () => [400, 320] as const))
  const picture = png(400, 320, (x, y) => y >= 150 && y < 170 ? WHITE : art(x, y))
  const bytes = Object.fromEntries(Array.from({ length: 30 }, (_, index) => [madePicture(index + 1), picture.toString('base64')]))
  await page.addInitScript(bytes => Object.assign(window, { specPictures: { ...(window as unknown as { specPictures?: object }).specPictures, bytes } }), bytes)
  await page.route(/^https:\/\/swebtoon-phinf\.pstatic\.net\/made\/314\//, route => route.fulfill({ contentType: 'image/png', body: picture }))
}

// 901 and 1080 make a turn's step no whole pixel, which the window's scroll rounds; at 744 the walk back with the bars
// shown comes to the first page from one starting under its cut, found as the chapter opened
for (const [width, height] of [[1440, SCREEN], [1440, 901], [1440, 744], [1920, 1080]] as const) {
  test(`cut at gaps at ${width} by ${height}: turning back from the end, with no turn forward to land on, every row of the strip is in sight on a page, the bars shown or gone`, async ({ page }) => {
    test.setTimeout(120_000)
    await page.setViewportSize({ width, height })
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await keepMode(page, 'gaps')
    await guttered312(page)
    await openChapter(page, EN_312, 30)
    const length = await strip(page).evaluate(strip => strip.getBoundingClientRect().height)
    await settled(page)
    for (const shownBars of [true, false]) {
      await page.keyboard.press('End')
      if (!shownBars) {
        await page.mouse.move(width / 2, height / 2)
        await expect.poll(() => bars(page)).toEqual([false, false])
      }
      expect(await bars(page), 'the control').toEqual([shownBars, shownBars])
      const seen: (readonly [number, number])[] = []
      for (let pages = 0; pages < 300; pages++) {
        await settled(page)
        seen.push(await inSight(page))
        const at = await pageStart(page)
        await page.keyboard.press('PageUp')
        await page.waitForTimeout(50)
        if (Math.abs(await pageStart(page) - at) < 0.5) break
      }
      expect(seen.length, 'the control: pages turned').toBeGreaterThan(8)
      expect(unseen(seen, length), shownBars ? 'the bars shown' : 'the bars gone').toEqual([])
    }
  })
}

test('cut at gaps: a turn while a page\'s last third is still covered starts the next page at the covered line, two thirds down', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: SCREEN })
  await keepMode(page, 'gaps')
  await gutters312(page)
  await relayPictures(page, { held: [madePicture(2)] })
  await openChapter(page, EN_312, 30)
  await expect.poll(() => coverTop(page), 'the last third covered').toBe(600)
  await page.keyboard.press('PageDown')
  await startsAt(page, -64 + SCREEN * 2 / 3, 'the next page at the covered line')
  await page.evaluate(() => { (window as unknown as { specPictures: { held: string[] } }).specPictures.held = [] })
})

test('in a short window the end\'s page scrolls on its own down to its last control, and back up to its top, no further, before a turn back', async ({ page }) => {
  await page.setViewportSize({ width: 720, height: 450 })
  await keepMode(page, 'overlap')
  await madeChapter312(page)
  await openChapter(page, EN_312, 30)
  await rowsAnswered(page, 'webtoon:en.2154-313')
  const length = await strip(page).evaluate(strip => strip.getBoundingClientRect().height)
  await page.keyboard.press('End')
  await page.keyboard.press('PageDown')
  await startsAt(page, length, 'the end\'s page')
  const end = page.locator('.end')
  await expect(end.locator('.card')).toBeVisible()
  expect(await end.evaluate(end => end.getBoundingClientRect().bottom), 'the control: taller than the window').toBeGreaterThan(450)
  // over the end's own room, in its padding, no control under the mouse
  await page.mouse.move(8, 200)
  await expect.poll(() => page.evaluate(() => document.elementFromPoint(8, 200)?.className), 'the control: the end there').toBe('end')
  await page.mouse.wheel(0, 400)
  await expect.poll(() => end.evaluate(end => end.getBoundingClientRect().bottom <= innerHeight), 'scrolled to its last control').toBe(true)
  await page.mouse.wheel(0, -1_000)
  await page.waitForTimeout(400)
  await startsAt(page, length, 'back up to its top, no further')
  await page.mouse.wheel(0, -100)
  await expect.poll(() => pageStart(page), 'then a turn back, to the last page').toBeLessThan(length - 1)
})

/** A swipe on the touch screen from `from` to `to`, as a finger moves. */
const swipe = async (page: Page, from: readonly [number, number], to: readonly [number, number]) => {
  const client = await page.context().newCDPSession(page)
  const at = (step: number) => [{ x: from[0] + (to[0] - from[0]) * step / 6, y: from[1] + (to[1] - from[1]) * step / 6 }]
  await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(0) })
  for (let step = 1; step <= 6; step++) await client.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(step) })
  await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await client.detach()
}

test.describe('swipes on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })

  test('a swipe up turns to the next page and a swipe down back, one page each; a sideways swipe turns none', async ({ page }) => {
    await keepMode(page, 'overlap')
    await madeChapter312(page)
    await openChapter(page, EN_312, 30)
    await rowsAnswered(page, 'webtoon:en.2154-313')
    const step = 844 * 0.88
    await startsAt(page, -64)
    await swipe(page, [195, 600], [195, 300])
    await startsAt(page, -64 + step, 'up: the next page')
    const at = await pageStart(page)
    await swipe(page, [195, 600], [195, 300])
    await expect.poll(() => pageStart(page), 'up again').toBeGreaterThan(at + 100)
    await swipe(page, [195, 300], [195, 600])
    await startsAt(page, at, 'down: back')
    await swipe(page, [60, 400], [330, 420])
    await page.waitForTimeout(300)
    expect(page.url(), 'a sideways swipe stays in the chapter').toBe(reader(EN_312))
    await startsAt(page, at, 'sideways: none')
    expect(await overflowX(page)).toBe(0)
  })
})

test('cut at gaps: turning back reads no picture through FKN again, each drawn from the bytes it read going forward', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: SCREEN })
  await keepMode(page, 'gaps')
  await gutters312(page)
  await openChapter(page, EN_312, 30)
  for (let turn = 0; turn < 12; turn++) {
    await page.keyboard.press('PageDown')
    await expect.poll(() => pageDrawn(page), `forward ${turn + 1}`).toBe(true)
  }
  // the strip's window reaches under the screen, whose pictures are read a moment after it is drawn: the same reads
  // twice, half a second apart
  let forward: string[] = []
  await expect.poll(async () => {
    const now = await relayedPictures(page)
    const same = now.length === forward.length
    forward = now
    return same
  }, { intervals: [500] }).toBe(true)
  for (let turn = 0; turn < 12; turn++) {
    await page.keyboard.press('PageUp')
    await expect.poll(() => pageDrawn(page), `back ${turn + 1}: drawn`).toBe(true)
  }
  await startsAt(page, -64, 'the control: back on the first page')
  const asked = await relayedPictures(page)
  expect(asked.slice(forward.length), 'none read again').toEqual([])
  expect(new Set(asked).size, 'each once').toBe(asked.length)
})

for (const [width, height] of [[320, 640], [360, 740], [390, 844]] as const) {
  test(`at ${width} px every word of a phone's bar is whole in every language, every tab inside the screen, and Reading is its icon alone, named in full`, async ({ page }) => {
    test.setTimeout(240_000)
    await page.setViewportSize({ width, height })
    await madeChapter312(page)
    const languages = readdirSync(join(ROOT, 'src', 'locales')).filter(file => file.endsWith('.json')).map(file => file.slice(0, -5))
    expect(languages.length, 'the control: every language').toBeGreaterThan(20)
    const cut: string[] = []
    for (const language of languages) {
      await page.goto(`${origin}/settings`)
      await page.evaluate(language => localStorage.setItem('stub.language', language), language)
      await openChapter(page, EN_312, 30)
      await expect(bottomBar(page).locator('a.step.next')).toHaveAttribute('href', `/read/${BOOK}/${EN_313}`, { timeout: 30_000 })
      await expect(bottomBar(page).locator('.tools > .language')).toBeVisible()
      for (const tab of await bottomBar(page).locator('a, button').all()) {
        const box = (await tab.boundingBox())!
        if (box.x < 0 || box.x + box.width > width + 0.5 || Math.min(box.width, box.height) < 44) cut.push(`${language}: a tab at ${Math.round(box.x)}, ${Math.round(box.width)} wide`)
      }
      cut.push(...await bottomBar(page).evaluate(bar => [...bar.querySelectorAll<HTMLElement>(':is(.step .word, .tools > .button > span)')]
        .filter(word => word.offsetWidth > 1 && word.scrollWidth > word.clientWidth + 0.5).map(word => word.textContent ?? '')))
      expect(await bottomBar(page).locator('.tools > .reading > span').evaluate(word => word.getBoundingClientRect().width), `${language}: Reading's word for a screen reader alone`).toBeLessThanOrEqual(1)
      expect(await overflowX(page), language).toBe(0)
    }
    expect(cut, 'every word whole').toEqual([])
  })
}

test.describe('pages on a phone, back with the bars shown again', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })

  test('taps forward hide the bars; shown again on the end\'s page, taps back to the first page show every row of the strip, overlapping and cut at gaps', async ({ page }) => {
    test.setTimeout(120_000)
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await gutters312(page)
    for (const mode of ['overlap', 'gaps'] as const) {
      await keepMode(page, mode)
      await openChapter(page, EN_312, 30)
      await rowsAnswered(page, 'webtoon:en.2154-313')
      const { length } = await walk(page, () => page.touchscreen.tap(360, 400))
      expect(await bars(page), `${mode}, the control: gone after the turns forward`).toEqual([false, false])
      // under the end's last row, where nothing is to press
      await page.touchscreen.tap(195, 800)
      await expect.poll(() => bars(page), `${mode}: shown on the end's page`).toEqual([true, true])
      const seen: (readonly [number, number])[] = []
      for (let pages = 0; pages < 300 && await pageStart(page) > -63; pages++) {
        const at = await pageStart(page)
        await page.touchscreen.tap(30, 600)
        await expect.poll(() => pageStart(page), `${mode}: back from ${at}`).not.toBe(at)
        await settled(page)
        seen.push(await inSight(page))
      }
      expect(await bars(page), `${mode}: shown still`).toEqual([true, true])
      expect(unseen(seen, length), `${mode}: no row unseen going back`).toEqual([])
    }
  })
})

test('in a page mode a wheel turns a page over the bars and the sidebar as over the picture, with the mouse still on Next after Next too, and none over an open menu', async ({ page }) => {
  test.setTimeout(90_000)
  await page.setViewportSize({ width: 1440, height: SCREEN })
  await keepMode(page, 'overlap')
  await madeChapter312(page)
  await openChapter(page, EN_312, 30)
  const next = bottomBar(page).getByRole('link', { name: /Next chapter/ })
  await expect(next).toHaveAttribute('href', `/read/${BOOK}/${EN_313}`, { timeout: 30_000 })
  const wheelDown = async (why: string, turns = true) => {
    const from = await pageStart(page)
    await page.mouse.wheel(0, 100)
    if (turns) await expect.poll(() => pageStart(page), why).toBeGreaterThan(from + 300)
    await page.waitForTimeout(400)
    if (!turns) expect(await pageStart(page), why).toBe(from)
  }
  const over = async (target: { boundingBox: () => Promise<{ x: number, y: number, width: number, height: number } | null> }) => {
    const box = (await target.boundingBox())!
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  }
  await over(next)
  await wheelDown('over Next chapter')
  expect(await bars(page), 'the mouse off the picture keeps the bars').toEqual([true, true])
  await page.mouse.down()
  await page.mouse.up()
  await expect(page).toHaveURL(reader(EN_313))
  await expect(boxes(page)).toHaveCount(146, { timeout: 30_000 })
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused()
  await startsAt(page, -64)
  await wheelDown('after it, the mouse still on Next')
  await over(topBar(page).locator('h1 .chapter'))
  await wheelDown('over the top bar, off its controls')
  await over(bottomBar(page).getByRole('button', { name: /^Width: / }))
  await wheelDown('over Width')
  await widthControl(page).click()
  await over(page.getByRole('menu'))
  await wheelDown('over Width\'s open menu', false)
  await page.keyboard.press('Escape')
  await expect(page.getByRole('menu')).toHaveCount(0)
  await showSidebar(page).click()
  await expect(sidebar(page)).toBeVisible()
  await over(sidebar(page).locator('h1'))
  await wheelDown('over the sidebar')
})

test.describe('the end\'s page on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })

  test('where the end fits the window, a swipe up and Space leave it where it is, the next chapter\'s card in sight', async ({ page }) => {
    await keepMode(page, 'overlap')
    await madeChapter312(page)
    await openChapter(page, EN_312, 30)
    await rowsAnswered(page, 'webtoon:en.2154-313')
    const length = await strip(page).evaluate(strip => strip.getBoundingClientRect().height)
    await page.keyboard.press('End')
    await page.keyboard.press('PageDown')
    await startsAt(page, length, 'the end\'s page')
    expect(await page.locator('.tracking').evaluate(row => row.getBoundingClientRect().bottom), 'the control: the end fits the window').toBeLessThan(844 - 68)
    await swipe(page, [195, 700], [195, 200])
    await page.waitForTimeout(400)
    await startsAt(page, length, 'a swipe up moves nothing')
    await page.keyboard.press('Space')
    await page.waitForTimeout(400)
    await startsAt(page, length, 'nor does Space')
    await expect(page.locator('.end .card')).toBeInViewport({ ratio: 1 })
  })
})

test.describe('the end\'s page taller than the window, on a touch screen', () => {
  test.use({ viewport: { width: 720, height: 450 }, isMobile: true, hasTouch: true })

  test('swipes up scroll it down to its last row and no further, and a long swipe down from inside it goes back to its top and turns no page', async ({ page }) => {
    await keepMode(page, 'overlap')
    await madeChapter312(page)
    await openChapter(page, EN_312, 30)
    await rowsAnswered(page, 'webtoon:en.2154-313')
    const length = await strip(page).evaluate(strip => strip.getBoundingClientRect().height)
    await page.keyboard.press('End')
    await page.keyboard.press('PageDown')
    await startsAt(page, length, 'the end\'s page')
    const room = await bottomBar(page).evaluate(bar => (bar as HTMLElement).offsetHeight)
    for (let swipes = 0; swipes < 3; swipes++) await swipe(page, [360, 400], [360, 100])
    await page.waitForTimeout(400)
    expect(await pageStart(page), 'scrolled into it').toBeGreaterThan(length + 10)
    const last = page.locator('section[data-discussion]')
    await expect(last).toContainText('No comments yet')
    expect(await last.evaluate(row => row.getBoundingClientRect().bottom), 'its last row over the bottom bar\'s room, nothing blank under it').toBeGreaterThanOrEqual(450 - room - 1)
    // 100 px into it, a finger put where nothing is to press near the top
    await page.evaluate(over => scrollBy({ top: over, behavior: 'instant' }), length + 100 - await pageStart(page))
    await startsAt(page, length + 100)
    const free = await page.evaluate(() => {
      for (let y = 10; y < 200; y += 5) {
        for (const x of [8, 360, 712]) {
          if (!document.elementFromPoint(x, y)?.closest('a, button, input, select, textarea, label, summary')) return [x, y] as const
        }
      }
      return undefined
    })
    expect(free, 'the control: a place to put a finger').toBeDefined()
    await swipe(page, free!, [free![0], 440])
    await page.waitForTimeout(400)
    await startsAt(page, length, 'back at its top, and no page turned')
  })
})

test('one picture each: a place kept on the eighth of 30 pictures, 233 thousandths, reopens on it, not on the one before', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: SCREEN })
  await keepMode(page, 'image')
  await madeChapter312(page)
  await openChapter(page, EN_312, 30)
  for (let turn = 1; turn <= 7; turn++) {
    await page.keyboard.press('PageDown')
    await startsAt(page, turn * SCREEN)
    // each turn told before the next, as a reader's are: turns quicker than the window is drawn move it by more than two
    // screens at once, which the place keeps as a jump (src/router/read/progress.ts)
    await expect(place(page)).toHaveText(`${Math.round(turn / 30 * 100)}%`)
  }
  await expect(place(page)).toHaveText('23%')
  await expect.poll(() => keptPlaces(page), 'kept').toEqual([[EN_312, 233, 1000, expect.any(Number)]])
  await openChapter(page, EN_312, 30)
  await expect(place(page), 'reopened').toHaveText('23%', { timeout: 30_000 })
  await startsAt(page, 7 * SCREEN, 'on the eighth picture')
})

test('in a page mode a click on the picture that closes Width\'s or Reading\'s open menu, or leaves the reader\'s search field, turns no page; the next one does', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: SCREEN })
  await keepMode(page, 'overlap')
  await madeChapter312(page)
  await openChapter(page, EN_312, 30)
  for (const [control, name] of [[widthControl(page), 'Width'], [readingControl(page), 'Reading']] as const) {
    await page.mouse.move(1340, 450)
    await expect.poll(() => bars(page)).toEqual([true, true])
    await control.click()
    await expect(page.getByRole('menu'), `${name}: open`).toBeVisible()
    await page.mouse.click(1000, 450)
    await expect(page.getByRole('menu'), `${name}: closed by the click`).toHaveCount(0)
    await page.waitForTimeout(300)
    await startsAt(page, -64, `${name}: no page turned`)
  }
  await topBar(page).getByRole('textbox', { name: 'Search' }).focus()
  await page.mouse.click(1000, 450)
  await page.waitForTimeout(300)
  await startsAt(page, -64, 'the field left, no page turned')
  await page.mouse.click(1000, 450)
  await startsAt(page, -64 + STEP, 'the control: the next click turns')
})

test('a wheel up on the end\'s page, a notch or a trackpad\'s flick, turns back to the last page, the strip\'s end in sight, the bars shown or gone, overlapping and cut at gaps', async ({ page }) => {
  test.setTimeout(120_000)
  await page.setViewportSize({ width: 1440, height: SCREEN })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await madeChapter312(page)
  for (const mode of ['overlap', 'gaps'] as const) {
    await keepMode(page, mode)
    await openChapter(page, EN_312, 30)
    await rowsAnswered(page, 'webtoon:en.2154-313')
    const length = await strip(page).evaluate(strip => strip.getBoundingClientRect().height)
    const room = await bottomBar(page).evaluate(bar => (bar as HTMLElement).offsetHeight)
    for (const shownBars of [true, false]) {
      for (const how of ['notch', 'flick'] as const) {
        const why = `${mode}, the bars ${shownBars ? 'shown' : 'gone'}, a ${how}`
        // the mouse in the margin keeps the bars, over the picture takes them away
        const [x, y] = shownBars ? [1340, 450] : [720, 450]
        await page.mouse.move(x, y)
        await page.mouse.move(x + 2, y + 2)
        await expect.poll(() => bars(page), why).toEqual([shownBars, shownBars])
        await page.keyboard.press('End')
        const last = LAST + (shownBars ? room : 0)
        await startsAt(page, last, `${why}: the last page`)
        await page.keyboard.press('PageDown')
        await startsAt(page, length, `${why}: the end's page`)
        // a key's turn takes the bars away, and the mouse moved in the margin brings them back
        if (shownBars) await page.mouse.move(x - 2, y - 2)
        await expect.poll(() => bars(page), why).toEqual([shownBars, shownBars])
        await page.waitForTimeout(300)
        if (how === 'notch') await page.mouse.wheel(0, -150)
        else await trackpadFlick(page, shownBars ? [x - 2, y - 2] : [x + 2, y + 2], -1)
        await page.waitForTimeout(400)
        await startsAt(page, last, `${why}: back on the last page`)
        expect((await inSight(page))[1], `${why}: the strip's end in sight`).toBeGreaterThanOrEqual(length - 1)
      }
    }
  }
})

test.describe('cut at gaps on a phone, the chapter\'s end', () => {
  test.use({ viewport: { width: 390, height: 707 }, isMobile: true, hasTouch: true })

  test('no page but the end\'s shows the chapter\'s end: one that starts at a cut near the strip\'s end covers what is under it, and a tap on its end third turns to the end\'s page', async ({ page }) => {
    test.setTimeout(120_000)
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await keepMode(page, 'gaps')
    await guttered312(page)
    await openChapter(page, EN_312, 30)
    await rowsAnswered(page, 'webtoon:en.2154-313')
    const length = await strip(page).evaluate(strip => strip.getBoundingClientRect().height)
    const card = page.locator('.end .card')
    // whether the middle of the next chapter's card is in the window and the card's to press, under no cover
    const onCard = () => card.evaluate(card => {
      const { left, top, width, height } = card.getBoundingClientRect()
      return document.elementFromPoint(left + width / 2, top + height / 2)?.closest('.card') === card
    })
    // the points of the window under the strip's end where the chapter's end is what a finger would press
    const chapterEnd = () => page.evaluate(() => {
      const hits: [number, number][] = []
      for (let y = Math.ceil(document.querySelector('ol.strip')!.getBoundingClientRect().bottom) + 2; y < innerHeight; y += 20) {
        for (const x of [20, 195, 370]) if (document.elementFromPoint(x, y)?.closest('.end, .tracking')) hits.push([x, y])
      }
      return hits
    })
    let shown = 0
    for (let pages = 0; pages < 100 && await pageStart(page) < length - 1; pages++) {
      await settled(page)
      const at = Math.round(await pageStart(page))
      expect(await onCard(), `${at}: the chapter's end not on this page`).toBe(false)
      expect(await chapterEnd(), `${at}: nothing of it under the strip's end`).toEqual([])
      const box = (await card.boundingBox())!
      // where the strip's end shows, a tap on the end third at the card's height
      if (box.y < 707) shown++
      await page.touchscreen.tap(360, box.y < 707 ? Math.min(box.y + box.height / 2, 690) : 350)
      await expect.poll(async () => Math.round(await pageStart(page)), `${at}: a page turned`).not.toBe(at)
      expect(page.url(), `${at}: no chapter opened`).toBe(reader(EN_312))
    }
    expect(shown, 'the control: a page before the end\'s shows the strip\'s end').toBeGreaterThan(0)
    await startsAt(page, length, 'the end\'s page')
    expect(await onCard(), 'on it, the card is the one to press').toBe(true)
  })
})

test('Ambient mode follows the strip without a second request and keeps the choice across widths and reloads', async ({ page }) => {
  test.setTimeout(90_000)
  const asked = pictureRequests(page)
  await page.setViewportSize({ width: 1440, height: 901 })
  await madeChapter312(page)
  await openChapter(page, EN_312, 30)
  // what the page asks once the book's rows answer, the next chapter's picture on its card, before the count below
  const card = page.locator('.end .card')
  await expect(card).toHaveAttribute('href', `/read/${BOOK}/${EN_313}`, { timeout: 30_000 })
  await expect.poll(() => card.locator('img').evaluate(image => (image as HTMLImageElement).naturalWidth)).toBeGreaterThan(0)
  const light = page.locator('div.ambient')
  const toggle = page.getByRole('switch', { name: 'Ambient mode', exact: true })
  await expect(toggle).toBeChecked()
  await expect(light).toHaveAttribute('aria-hidden', 'true')
  await expect.poll(() => light.locator('canvas').first().evaluate(canvas => (canvas as HTMLCanvasElement).width)).toBe(160)
  expect(await light.evaluate(element => getComputedStyle(element).pointerEvents)).toBe('none')
  await readTo(page, 40)
  const samePlace = () => page.evaluate(() => {
    const index = Array.from(document.querySelectorAll('ol.strip li')).findIndex(box => box.getBoundingClientRect().bottom > 0)
    const art = document.querySelectorAll('ol.strip li')[index]!.getBoundingClientRect()
    const blur = document.querySelectorAll('div.ambient > div > div > div')[index]!.getBoundingClientRect()
    return Math.abs(blur.top - art.top) + Math.abs(blur.height - art.height)
  })
  await expect.poll(samePlace).toBeLessThan(1)
  await page.mouse.click(720, 450)
  await expect.poll(() => shown(bottomBar(page))).toBe(true)
  const start = await page.evaluate(() => scrollY)
  const before = [...asked]
  await toggle.click()
  await expect(toggle).not.toBeChecked()
  await expect(light).toHaveCount(0)
  expect(await page.evaluate(() => localStorage.getItem('stub.reader.ambient'))).toBe('off')
  expect(await page.evaluate(() => scrollY)).toBe(start)
  await toggle.press('Space')
  await expect(toggle).toBeChecked()
  await expect.poll(samePlace).toBeLessThan(1)
  expect(await page.evaluate(() => scrollY)).toBe(start)
  expect(asked).toEqual(before)
  await widthControl(page).click()
  await page.getByRole('menuitemradio', { name: 'Full width' }).click()
  await expect(toggle).toBeDisabled()
  await expect(toggle).toHaveAccessibleDescription('Unavailable at Full width')
  await expect(light).toHaveCount(0)
  expect(await page.evaluate(() => localStorage.getItem('stub.reader.ambient'))).toBe('on')
  await widthControl(page).click()
  await page.getByRole('menuitemradio', { name: 'Chapter width' }).click()
  await expect(toggle).toBeChecked()
  await showSidebar(page).click()
  await expect(sidebar(page).getByRole('switch', { name: 'Ambient mode' })).toBeChecked()
  await toggle.click()
  await page.reload()
  await expect(boxes(page)).toHaveCount(30)
  await expect(toggle).not.toBeChecked()
  await expect(light).toHaveCount(0)
  await toggle.click()
  for (const [width, visible] of [[959, false], [960, true], [390, false], [1920, true]] as const) {
    await page.setViewportSize({ width, height: 900 })
    await expect(toggle).toHaveCount(visible ? 1 : 0)
    await expect(light).toHaveCount(visible ? 1 : 0)
    expect(await overflowX(page)).toBe(0)
  }
})

test('the ambient light keeps its place in each page mode, including when the bars cover the picture edges', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 901 })
  await madeChapter312(page)
  await openChapter(page, EN_312, 30)
  for (const mode of ['Pages, overlapping', 'Pages, cut at gaps', 'Pages, one picture each']) {
    await readingControl(page).click()
    await page.getByRole('menuitemradio', { name: mode }).click()
    const art = boxes(page).first().locator('img')
    const light = page.locator('div.ambient canvas').first()
    await expect.poll(() => light.evaluate(canvas => (canvas as HTMLCanvasElement).width)).toBe(160)
    const at = (element: Locator) => element.evaluate(node => {
      const box = node.getBoundingClientRect()
      const style = getComputedStyle(node)
      return [box.top, box.height, style.paddingTop, style.paddingBottom]
    })
    await expect.poll(async () => JSON.stringify(await at(light)) === JSON.stringify(await at(art)), mode).toBe(true)
    expect(await overflowX(page)).toBe(0)
  }
})

const commentRequests = (page: Page) => page.evaluate(() => (globalThis as { specDiscussions?: string[] }).specDiscussions ?? [])
const openComments = (page: Page) => page.getByRole('button', { name: 'Comments', exact: true })
const discussion = (page: Page) => page.getByRole('dialog', { name: 'Comments' })

test('reader comments open on demand, merge editions, keep spoilers hidden and return to the same picture', async ({ page }) => {
  await page.addInitScript(() => { Object.assign(window, { specComments: true }) })
  await page.setViewportSize({ width: 1440, height: 901 })
  await madeChapter312(page)
  await openChapter(page, EN_312, 30)
  await rowsAnswered(page, 'webtoon:en.2154-313')
  await expect(openComments(page)).toBeVisible()
  expect(await commentRequests(page)).toEqual([])
  const before = await strip(page).boundingBox()
  await openComments(page).click()
  const panel = discussion(page)
  await expect(panel).toBeVisible()
  await expect(panel.getByRole('button', { name: 'Close' })).toBeFocused()
  const list = panel.locator('[data-comments]')
  await expect(list.locator('.comment').first()).toBeVisible()
  const asked = await commentRequests(page)
  expect(asked.length).toBeGreaterThan(1)
  expect(asked).toContain('w_2154_314')
  expect(new Set(asked).size).toBe(asked.length)
  await expect(list.locator('.comment')).toHaveCount(asked.length)
  await expect(list.getByText('The ending explains the title.')).toHaveCount(0)
  await list.getByRole('button', { name: 'Spoiler' }).click()
  await expect(list.getByText('The ending explains the title.')).toBeVisible()
  await page.keyboard.press('ArrowRight')
  expect(page.url()).toBe(reader(EN_312))
  await page.keyboard.press('Escape')
  await expect(panel).toHaveCount(0)
  await expect(openComments(page)).toBeFocused()
  expect(await strip(page).boundingBox()).toEqual(before)
  await page.locator('[data-discussion] .location').scrollIntoViewIfNeeded()
  const inline = page.locator('[data-discussion] [data-comments]')
  await expect(inline.getByText('The ending explains the title.')).toBeVisible()
  expect(await commentRequests(page)).toEqual(asked)
  const move = page.getByRole('button', { name: 'Show in side panel' })
  await move.focus()
  const y = await page.evaluate(() => scrollY)
  await page.keyboard.press('Enter')
  await expect(panel).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(move).toBeFocused()
  expect(await page.evaluate(() => scrollY)).toBe(y)
  expect(await commentRequests(page)).toEqual(asked)
})

test('comments opened in their place before a frame passed since the panel closed keep the page as long, the window at its end where it was', async ({ page }) => {
  await page.addInitScript(() => { Object.assign(window, { specComments: true }) })
  await page.setViewportSize({ width: 1440, height: 901 })
  await madeChapter312(page)
  await openChapter(page, EN_312, 30)
  await rowsAnswered(page, 'webtoon:en.2154-313')
  await openComments(page).click()
  await expect(discussion(page).locator('.comment').first()).toBeVisible()
  // in one task, as a slow machine does between two frames: the panel closed, its rows back under the strip, the window
  // at the page's end, and the panel opened again from there
  const [end, after] = await page.evaluate(async () => {
    document.querySelector<HTMLElement>('[role="dialog"] .close')!.click()
    await Promise.resolve()
    scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' })
    const end = scrollY
    document.querySelector<HTMLElement>('[data-discussion] .location')!.click()
    await Promise.resolve()
    return [end, scrollY]
  })
  expect(end, 'the control: the window at the page\'s end').toBeGreaterThan(30_000)
  expect(after, 'the window where it was').toBe(end)
  await expect(discussion(page)).toBeVisible()
})

test('on a phone comments load at the chapter end, leave the reading count alone and open in a sheet', async ({ page }) => {
  await page.addInitScript(() => { Object.assign(window, { specComments: true }) })
  await page.setViewportSize({ width: 390, height: 844 })
  await madeChapter312(page)
  await openChapter(page, EN_312, 30)
  await rowsAnswered(page, 'webtoon:en.2154-313')
  expect(await commentRequests(page)).toEqual([])
  await page.locator('[data-discussion] .location').scrollIntoViewIfNeeded()
  const inline = page.locator('[data-discussion] [data-comments]')
  await expect(inline.locator('.comment').first()).toBeVisible()
  await expect(place(page)).toHaveText('100%')
  const move = page.getByRole('button', { name: 'Show in side panel' })
  await move.focus()
  await page.keyboard.press('ArrowRight')
  expect(page.url()).toBe(reader(EN_312))
  await move.press('Enter')
  await expect(discussion(page)).toHaveAttribute('aria-modal', 'true')
  expect(await overflowX(page)).toBe(0)
  await page.keyboard.press('Escape')
  await expect(move).toBeFocused()
  expect(await overflowX(page)).toBe(0)

  await openComments(page).press('Enter')
  const close = discussion(page).getByRole('button', { name: 'Close' })
  await expect(close).toBeFocused()
  await close.press('Enter')
  await expect(openComments(page)).toBeFocused()
})

test('the reader keeps its dark controls legible in the light theme', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.addInitScript(() => { if (window === parent) localStorage.setItem('stub.appearance.theme', '{"name":"light"}') })
  await openChapter(page, EN_313, 146)
  await expect(page.locator('html')).toHaveAttribute('data-stub-palette', 'light')
  await expect(page.locator('.reader-nav .icon-button').first()).toHaveCSS('color', 'rgba(255, 255, 255, 0.85)')
})
