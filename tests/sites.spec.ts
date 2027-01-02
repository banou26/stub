import type { AddressInfo } from 'node:net'
import type { Locator, Page } from '@playwright/test'

import { expect as baseExpect, test as base } from '@playwright/test'
import { createReadStream, existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, extname, join, relative, resolve } from 'node:path'
import { build } from 'vite-plus'

import SEASONS from '../src/generated/anime-seasons'
import { builtInSources } from '../src/sources/built-in'
import { READING_ORIGINS } from '../src/worker/graph/plugins/origins'
import { seasonKey } from '../src/sources/offline/normalize'
import { mediaSeasonNow } from '../src/sources/season'
import { DISPLAY_MODE_KEY } from '../src/router/search/display'
import { DESKTOP, firstRowTitles } from '../scripts/capture-store'
import { catalogues, english, englishIn, LANGUAGE_KEY, offerEveryLanguage, PSEUDO } from './languages'
import { drawMontserrat } from './montserrat'
import { holdMissingSources, workerFakes } from './worker-fakes'

// One build served under four names, as Pages serves stub.fkn.app, anime.fkn.app, movies.fkn.app and
// series.fkn.app: `*.localhost` stands in for fkn.app, and 127.0.0.1 is any other host, which shows
// everything. Built and served the way tests/title-page.spec.ts does, so JustWatch answers its four most
// popular films and shows (tests/fake-fetch.ts) and every request that leaves the server is refused. Every
// catalogue and the pseudo-language are offered (tests/languages.ts), and a browser in English gets English.

// A site draws nothing, its header included, until its worker has booted (src/worker.ts awaits it): 0.3 s idle,
// up to 3 s at a load average of 67, 13 to 17 s with the browser held to 10% of a CPU. So every check gets 30 s,
// and every test enough for six cold loads, the most one test makes
const expect = baseExpect.configure({ timeout: 30_000 })

const ROOT = join(import.meta.dirname, '..')
const TYPES: Record<string, string> = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png',
  '.ico': 'image/x-icon', '.svg': 'image/svg+xml',
}
let port: string

// In one worker the file took 11 minutes on CI, so it runs in parallel as tests/title-page.spec.ts does, and builds in
// a worker fixture for the reason given there
const test = base.extend<object, { app: void }>({
  // oxlint-disable-next-line no-empty-pattern -- Playwright refuses a fixture whose first parameter is not an object pattern
  app: [async ({}, use) => {
    const dir = mkdtempSync(join(tmpdir(), 'stub-sites-'))
    const plugins = join(ROOT, 'src', 'plugins')
    const fetch = join(ROOT, 'src', 'utils', 'fetch')
    await build({
      configFile: join(ROOT, 'vite.config.ts'),
      root: ROOT,
      logLevel: 'error',
      worker: { plugins: workerFakes },
      build: { outDir: dir, emptyOutDir: true },
      plugins: [offerEveryLanguage(), {
        name: 'spec-fakes',
        enforce: 'pre',
        resolveId: (source, importer) => {
          const path = importer && resolve(dirname(importer), source)
          return path === plugins ? join(ROOT, 'tests', 'fake-plugins.ts')
            : path === fetch ? join(ROOT, 'tests', 'fake-fetch.ts')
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
    port = String((server.address() as AddressInfo).port)
    await use()
    await new Promise(resolve => server.close(resolve))
    rmSync(dir, { recursive: true, force: true })
  }, { scope: 'worker', auto: true, timeout: 300_000 }],
})
test.describe.configure({ mode: 'parallel', timeout: 180_000 })

test.beforeEach(async ({ page }) => {
  await page.route(url => url.port !== port, route => route.abort())
  await drawMontserrat(page)
})

const at = (host: string, path = '/') => `http://${host}:${port}${path}`

const artwork = (width: number, height: number) => ({
  contentType: 'image/svg+xml',
  body: `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="navy"/></svg>`,
})

// Only these tests need the catalogue artwork to decode. Keep the ordinary site's network guard intact.
const carouselArt = (page: Page) => page.route(/^https:\/\/(images\.justwatch\.com|s4\.anilist\.co)\//, route => {
  if (route.request().resourceType() !== 'image') return route.fallback()
  return route.fulfill(/\/(backdrop|banner)[/-]/.test(route.request().url()) ? artwork(1920, 1080) : artwork(460, 667))
})

const row = (page: Page, title: string) => page.locator('.title', { hasText: new RegExp(`^${title}$`) })
const tab = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const cards = (page: Page, title: string) => row(page, title).locator('xpath=..').locator('a[href^="/media/"]')
// a card is two links, its picture and its title
const titles = (page: Page, title: string) =>
  cards(page, title).evaluateAll(links => [...new Set(links.map(link => link.textContent?.trim()).filter(Boolean))])

test('anime.fkn.app lists the current season alone, with no category tabs', async ({ page }) => {
  await page.goto(at('anime.localhost'))
  await expect(row(page, 'Current season')).toBeVisible()
  await expect(page.locator('a[href^="/media/"]').first()).toBeVisible()
  await expect(row(page, 'Popular movies')).toHaveCount(0)
  await expect(row(page, 'Popular shows')).toHaveCount(0)
  await expect(tab(page, 'Movies')).toHaveCount(0)
  await expect(page.getByRole('textbox', { name: 'Search' })).toHaveAttribute('placeholder', 'Search anime…')
})

test('anime.fkn.app shows the studio on a season poster, falling back to the format', async ({ page }) => {
  await page.goto(at('anime.localhost', '/blank'))
  await page.evaluate(async () => {
    localStorage.setItem('stub.sources.disabled', JSON.stringify(['offline', 'mal', 'kitsu', 'livechart']))
    const directory = await (await navigator.storage.getDirectory()).getDirectoryHandle('spec', { create: true })
    const writable = await (await directory.getFileHandle('anilist.json', { create: true })).createWritable()
    const show = { type: 'ANIME', format: 'TV', status: 'RELEASING', isAdult: false, episodes: 12 }
    await writable.write(JSON.stringify({ season: [
      { ...show, id: 990401, title: { english: 'Midnight Rail' }, studios: { nodes: [{ name: 'Studio Bind' }] } },
      { ...show, id: 990402, title: { english: 'Cloud Chasers' }, studios: { nodes: [] } },
    ] }))
    await writable.close()
  })
  await page.goto(at('anime.localhost'))
  const cards = page.locator('[data-shelf=season] .category-item')
  const named = cards.filter({ hasText: 'Midnight Rail' })
  await expect(named.locator('.studio')).toHaveText('Studio Bind')
  await expect(named.locator('.kind-tag')).toHaveCount(0)
  await expect(cards.filter({ hasText: 'Cloud Chasers' }).locator('.kind-tag')).toHaveText('Series')
})

test('the header\'s site links read over a bright trailer: white with the theater title\'s dark outline', async ({ page }) => {
  await page.goto(at('anime.localhost'))
  const links = page.locator('header nav.sites a')
  await expect(links.first()).toBeVisible()
  for (const link of await links.all()) {
    const { color, shadow } = await link.evaluate(element => ({ color: getComputedStyle(element).color, shadow: getComputedStyle(element).textShadow }))
    const [r, g, b, a = 1] = color.match(/[\d.]+/g)!.map(Number)
    expect(Math.min(r!, g!, b!), `${await link.innerText()} is white, not grey`).toBe(255)
    expect(a, `${await link.innerText()} is at least three quarters opaque`).toBeGreaterThanOrEqual(0.75)
    expect(shadow.match(/rgba\(0, 0, 0, 0\.8\)/g)?.length, `${await link.innerText()} has the four-sided outline`).toBe(4)
    if (await link.getAttribute('aria-current') === 'page') expect(a, 'the current site is fully white').toBe(1)
    else expect(a, `${await link.innerText()} is dimmer than the current site`).toBeLessThan(1)
  }
})

test('movies.fkn.app lists JustWatch\'s popular films alone, with no category tabs', async ({ page }) => {
  await page.goto(at('movies.localhost'))
  await expect(row(page, 'Popular movies')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Practical Magic' }).first()).toBeVisible()
  await expect(row(page, 'Current season')).toHaveCount(0)
  await expect(row(page, 'Popular shows')).toHaveCount(0)
  await expect(tab(page, 'Movies')).toHaveCount(0)
  await expect(page.getByRole('textbox', { name: 'Search' })).toHaveAttribute('placeholder', 'Search movies…')
})

test('movies.fkn.app draws each popular film\'s wide still, and the hero shows one of them', async ({ page }) => {
  const films = ['Backrooms', 'Obsession', 'The End of Oak Street', 'Practical Magic']
  await page.goto(at('movies.localhost'))
  await expect.poll(() => page.locator('.category-item').evaluateAll(cards => cards.map(card => card.style.backgroundImage)))
    .toEqual([
      'url("https://images.justwatch.com/backdrop/344090471/s1920/backrooms.jpg")',
      'url("https://images.justwatch.com/backdrop/345890808/s1920/obsession-2026.jpg")',
      'url("https://images.justwatch.com/backdrop/348652491/s1920/flowervale-street.jpg")',
      'url("https://images.justwatch.com/backdrop/11005486/s1920/practical-magic.jpg")',
    ])
  await expect(page.locator('.theater .information > .title'), 'the hero holds THEATER_WAIT_MS for a source above JustWatch')
    .toHaveText(new RegExp(`^(${films.join('|')})$`))
  const first = page.locator('[data-shelf=movies] .category-item').first()
  const poster = (await first.boundingBox())!
  expect(poster.width).toBeGreaterThan(poster.height * 1.6)
  await expect(first.locator('.title-text')).toHaveText(films[0]!)
  await expect(first.locator('.count')).toHaveCount(0)
  const tag = first.locator('.kind-tag')
  await expect(tag).toHaveText('Movie')
  await expect(tag).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  await expect(tag).toHaveCSS('border-top-style', 'solid')
})

// the hero drew JustWatch's 718x1024 poster across the screen and played nothing, as the home row asked for neither
for (const [host, fixture] of [['movies.localhost', 'popular-movies'], ['series.localhost', 'popular-shows']] as const) {
  test(`${host}'s hero plays the title's first JustWatch clip, then its backdrop once refused or on a 2G link`, async ({ page }) => {
    const titles: { title: string, backdrops: { backdropUrl: string }[], clips: { externalId: string }[] }[] =
      JSON.parse(readFileSync(join(ROOT, 'tests', 'fixtures', 'justwatch', `${fixture}.json`), 'utf8')).data.popularTitles.edges.map(({ node }: any) => node.content)
    const shown = async () => {
      const { title, frame, style } = await page.evaluate(() => ({
        title: document.querySelector('.theater .information > .title')?.textContent,
        frame: document.querySelector('.theater iframe')?.getAttribute('src'),
        style: document.querySelector<HTMLElement>('.theater .player-wrapper')?.getAttribute('style') ?? '',
      }))
      const content = titles.find(content => content.title === title)
      const parsed = frame ? new URL(frame) : null
      return {
        content,
        origin: parsed?.origin,
        clip: parsed?.pathname.split('/').pop(),
        ownBackdrop: !!content?.backdrops.some(({ backdropUrl }) => style.includes(`images.justwatch.com${backdropUrl}`)),
      }
    }
    await page.goto(at(host))
    let picked: typeof titles[number] | undefined
    await expect.poll(async () => {
      const { content, origin, clip } = await shown()
      picked = content
      return Boolean(origin === 'https://ftube.fkn.app' && clip && clip === content?.clips[0]?.externalId)
    }, { message: 'the frame is the shown title\'s first clip on FTube' }).toBe(true)
    // every off-origin request, including FTube, is aborted by beforeEach, so the frame fails about 10 s after it loads
    const played = new Set<string>()
    await expect.poll(async () => {
      const { content, clip, ownBackdrop } = await shown()
      if (clip) played.add(clip)
      return content === picked && !clip && ownBackdrop
    }, { message: 'the refused clip gives way to the title\'s own backdrop' }).toBe(true)
    expect([...played].filter(clip => clip !== picked?.clips[0]?.externalId), 'none of the title\'s later clips played').toEqual([])

    await page.addInitScript(() => Object.defineProperty(navigator, 'connection', { value: Object.assign(new EventTarget(), { effectiveType: '2g' }) }))
    await page.goto(at(host))
    await expect.poll(async () => {
      const { clip, ownBackdrop } = await shown()
      return !clip && ownBackdrop
    }, { message: 'a title is shown over its own backdrop, with no frame' }).toBe(true)
  })
}

test('series.fkn.app lists JustWatch\'s popular shows, each a card of its own', async ({ page }) => {
  await page.goto(at('series.localhost'))
  await expect(row(page, 'Popular shows')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Ted Lasso' }).first()).toBeVisible()
  await expect(row(page, 'Current season')).toHaveCount(0)
  await expect(row(page, 'Popular movies')).toHaveCount(0)
})

test('the shows shelf changes focus in place and still opens the selected show', async ({ page }) => {
  await page.goto(at('stub.localhost'))
  const panel = page.locator('[data-focus-shelf]')
  const rail = panel.locator('.virtual-list')
  const featured = panel.locator('[data-featured] a')
  await expect(featured).toHaveText('Lanterns')
  await expect(panel.locator('[data-featured] .kind-tag')).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  await panel.evaluate(node => node.scrollIntoView({ block: 'center' }))
  const first = (await panel.locator('.category-item').first().boundingBox())!
  const second = (await panel.locator('.category-item').nth(1).boundingBox())!
  expect(first.width).toBeGreaterThan(2 * second.width)
  const start = first.x + first.width * .7, y = first.y + first.height / 2
  await page.mouse.move(start, y)
  await expect(featured).toHaveCSS('cursor', 'pointer')
  await page.mouse.down()
  await page.mouse.move(start - 160, y, { steps: 6 })
  await expect(featured).toHaveCSS('cursor', 'grabbing')
  await page.mouse.up()
  await expect(featured).toHaveCSS('cursor', 'pointer')
  await expect.poll(() => rail.evaluate(el => el.scrollLeft)).toBeGreaterThan(100)
  await expect(page).toHaveURL(at('stub.localhost'))
  await page.mouse.move(2, 2)
  await featured.press('ArrowRight')
  await expect(featured).toHaveText('Ted Lasso')
  await expect(featured).toBeFocused()
  await expect(panel.locator('[data-featured]')).toHaveCount(1)
  await featured.press('Enter')
  await expect(page.locator('.modal h2.title')).toContainText('Ted Lasso')
})

for (const host of ['series.localhost', 'stub.localhost']) {
  test(`${host} opens the seasons and episodes of a show from Popular shows`, async ({ page }) => {
    await page.goto(at(host))
    await cards(page, 'Popular shows').and(page.locator('a.card[href$="/ted-lasso"]')).click()
    await page.locator('.modal a.more').click()
    const seasons = page.locator('[data-seasons] a')
    await expect(seasons).toHaveText(['Season 1', 'Season 2', 'Season 3', 'Season 4'])
    await expect(seasons.first()).toHaveAttribute('aria-current', 'page')
    await expect(page.locator('a[href^="/watch/"][href*="jw:4314060"]').first()).toBeVisible()
    await seasons.nth(1).click()
    await expect(seasons.nth(1)).toHaveAttribute('aria-current', 'page')
    await expect(page.locator('a[href^="/watch/"][href*="jw:5119267"]').first()).toBeVisible()
  })
}

test.describe('on the store screenshots\' desktop page', () => {
  test.use(DESKTOP)
  for (const host of ['anime.localhost', 'movies.localhost', 'series.localhost']) {
    test(`${host} shows the first row's card titles whole`, async ({ page }) => {
      await page.goto(at(host))
      await expect(page.locator('.category-item .title-text').first()).toBeVisible()
      const { across, inView } = await page.evaluate(firstRowTitles)
      expect(across).toBeGreaterThan(0)
      expect(inView).toBe(across)
    })
  }
})

test('any other host lists all three rows under the category tabs, and a tab keeps its own row', async ({ page }) => {
  await page.goto(at('127.0.0.1'))
  for (const title of ['Current season', 'Popular movies', 'Popular shows']) await expect(row(page, title)).toBeVisible()
  await expect(page.getByRole('link', { name: 'Practical Magic' }).first()).toBeVisible()
  await tab(page, 'Series').click()
  await expect(row(page, 'Popular shows')).toBeVisible()
  await expect(row(page, 'Popular movies')).toHaveCount(0)
})

test('any other host tags JustWatch\'s films and shows, an anime show among them', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 })
  await page.goto(at('127.0.0.1'))
  const tag = (title: string) => page.locator('.category-item', { hasText: title }).first().locator('.kind-tag')
  await expect(tag('Practical Magic')).toHaveText('Movie')
  await expect(tag('Ted Lasso')).toHaveText('Series')
  await expect(tag('Spec Listed Anime')).toHaveText('Series')
})

test('movies.fkn.app\'s settings leave out the anime catalogues and their sign-ins', async ({ page }) => {
  const animeCatalogues = ['anilist', 'mal', 'kitsu', 'livechart', 'anizip', 'offline', 'cr']
  await page.goto(at('movies.localhost', '/settings#sources'))
  await expect(page.getByRole('switch', { name: / source$/ })).toHaveCount(builtInSources.length - animeCatalogues.length - READING_ORIGINS.size)
  await expect(page.getByRole('switch', { name: 'AniList source', exact: true })).toHaveCount(0)
  await expect(page.getByRole('switch', { name: 'AniList icon', exact: true }), 'its icon is drawn on every site').toBeVisible()
  await expect(page.getByRole('switch', { name: 'JustWatch source', exact: true })).toBeVisible()
  await expect(page.locator('[data-account="netflix"]')).toBeVisible()
  await expect(page.locator('[data-account="prime"]')).toBeVisible()
  await expect(page.locator('[data-account="anilist"], [data-account="mal"], [data-account="crunchyroll"]')).toHaveCount(0)
})

test('Settings lists the reading platforms on stub.fkn.app alone, the one site that lists books', async ({ page }) => {
  const reading = page.locator([...READING_ORIGINS].map(id => `[data-source="${id}"]`).join())
  for (const host of ['anime.localhost', 'movies.localhost', 'series.localhost']) {
    await page.goto(at(host, '/settings#sources'))
    await expect(page.locator('[data-source="tvdb"]'), `${host}: the control, a source it asks`).toBeVisible()
    await expect(reading, host).toHaveCount(0)
  }
  await page.goto(at('stub.localhost', '/settings#sources'))
  await expect(reading, 'stub.fkn.app').toHaveCount(READING_ORIGINS.size)
})

test('search offers Category on stub alone, and Season and Format on anime and stub alone', async ({ page }) => {
  const filters = async (host: string) => {
    await page.goto(at(host, '/search'))
    await expect(page.locator('.filters .label').first()).toHaveText('Search')
    return page.locator('.filters .label').allTextContents()
  }
  expect(await filters('127.0.0.1')).toEqual(['Search', 'Genres & Tags', 'Year', 'Season', 'Format', 'Airing Status', 'Category'])
  expect(await filters('anime.localhost')).toEqual(['Search', 'Genres & Tags', 'Year', 'Season', 'Format', 'Airing Status'])
  expect(await filters('movies.localhost')).toEqual(['Search', 'Genres', 'Year'])
})

const results = (page: Page) => page.locator('.grid a.title-text').allTextContents()

// The owner's answers of 2026-12-07: stub.fkn.app's Format gains Manga and One Shot, which no other site offers, and its
// home a Reads tab after Movies and a Popular reads row. AniList lists Chainsaw Man and Omniscient Reader as manga and
// Mushoku Tensei as a light novel (tests/fake-fetch.ts), which, by the owner's answer of 2026-12-09, no list draws
const BOOK_SITES_ROW = { 'anime.localhost': 'Current season', 'movies.localhost': 'Popular movies', 'series.localhost': 'Popular shows' }
const scrolled = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)

const seasonPoster = async (page: Page, reducedMotion: 'reduce' | 'no-preference' = 'no-preference') => {
  await page.clock.install()
  await page.emulateMedia({ reducedMotion })
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto(at('stub.localhost'))
  const list = row(page, 'Current season').locator('xpath=..').locator('.list-container .virtual-list').first()
  await expect.poll(() => list.evaluate(el => el.scrollWidth - el.clientWidth)).toBeGreaterThan(500)
  const poster = list.locator('.category-item').nth(2)
  await poster.evaluate(el => el.scrollIntoView({ block: 'center', inline: 'nearest' }))
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1200))
  // Follow the same element into the top layer.
  const node = (await poster.elementHandle())!
  const box = async () => (await node.boundingBox())!
  const bounds = await box()
  const left = () => list.evaluate(el => Math.round(el.scrollLeft))
  expect(await left()).toBe(0)
  const centered = (current: typeof bounds, scroll = 0) => {
    expect(current.x + current.width / 2).toBeCloseTo(bounds.x + bounds.width / 2 - scroll, 0)
    expect(current.y + current.height / 2).toBeCloseTo(bounds.y + bounds.height / 2, 0)
  }
  return { poster, box, bounds, centered, left, x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height * 0.4 }
}

test('a home poster waits for a resting mouse and stays centered as it opens and closes', async ({ page }) => {
  const { poster, box, bounds, centered, x, y } = await seasonPoster(page)
  await page.mouse.move(x - 30, y)
  await page.clock.runFor(60)
  await page.mouse.move(x, y)
  await page.clock.runFor(79)
  expect(await page.locator('.title-hovercard').count(), 'skimming cannot open the preview').toBe(0)
  await page.clock.runFor(1)
  await expect(poster).toHaveAttribute('data-expanded', { timeout: 2000 })
  await page.clock.runFor(120)
  const opening = await box()
  expect(opening.width).toBeGreaterThan(bounds.width)
  centered(opening)
  await page.clock.runFor(150)
  const full = await box()
  expect(full.width).toBeGreaterThan(opening.width)
  centered(full)
  await page.mouse.move(4, 8)
  await page.clock.runFor(120)
  const closing = await box()
  expect(closing.width).toBeLessThan(full.width)
  expect(closing.width).toBeGreaterThan(bounds.width)
  centered(closing)
  await page.clock.runFor(160)
  expect(await box()).toEqual(bounds)
  await expect(poster.locator('.title-hovercard')).toHaveCount(0)
})

test('dragging an open home poster folds it into the moving row and preserves the next click', async ({ page }) => {
  const { poster, box, bounds, centered, left, x, y } = await seasonPoster(page)
  const cursor = (x: number) => page.evaluate(({ x, y }) => getComputedStyle(document.elementFromPoint(x, y)!).cursor, { x, y })
  await page.mouse.move(x, y)
  expect(await cursor(x)).toBe('pointer')
  await page.clock.runFor(80 + 270)
  const full = await box()
  const start = bounds.x + bounds.width + 20
  const preview = poster.locator('.title-hovercard')
  await expect(preview).toBeVisible({ timeout: 2000 })
  expect(await poster.evaluate((el, [x, y]) => el.contains(document.elementFromPoint(x!, y!)), [start, y]),
    'the wider preview receives the press outside the poster').toBe(true)
  await page.mouse.move(start, y)
  expect(await cursor(start)).toBe('pointer')
  await page.mouse.down()
  await page.mouse.move(start - 4, y)
  expect(await cursor(start - 4), 'a press below the drag threshold is still a click').toBe('pointer')
  expect(await left()).toBe(0)
  await page.mouse.move(start - 60, y)
  expect(await left(), 'scroll starts on the first move past the threshold').toBe(60)
  expect(await cursor(start - 60), 'the card under the folding preview shows the drag').toBe('grabbing')
  await page.clock.runFor(48)
  const shrinking = await box()
  expect(shrinking.width).toBeGreaterThan(bounds.width)
  expect(shrinking.width).toBeLessThan(full.width)
  centered(shrinking, 60)
  await page.mouse.move(start - 130, y, { steps: 5 })
  await page.clock.runFor(72)
  expect(await left()).toBe(130)
  expect((await box()).width, 'a drag finishes while an ordinary reverse is still moving').toBe(bounds.width)
  expect(Math.abs((await box()).x - (bounds.x - 130))).toBeLessThan(2)
  expect(await cursor(start - 130)).toBe('grabbing')
  await page.mouse.up()
  expect(await cursor(start - 130)).toBe('pointer')
  await page.clock.runFor(400)
  await expect(page.locator('.category-item[data-expanded], .title-hovercard')).toHaveCount(0)
  await expect(page).toHaveURL(at('stub.localhost'))
  await page.mouse.click(x - 130, y)
  await page.clock.resume()
  await expect(page).toHaveURL(/\/media\//)
  await expect(page.locator('.modal')).toBeVisible()
})

test('reduced motion keeps the home poster delay and Escape dismisses it without animation', async ({ page }) => {
  const { poster, box, bounds, centered, x, y } = await seasonPoster(page, 'reduce')
  await page.mouse.move(x, y)
  await page.clock.runFor(79)
  expect((await box()).width).toBe(bounds.width)
  await page.clock.runFor(1)
  const full = await box()
  expect(full.width).toBeGreaterThan(bounds.width)
  centered(full)
  await expect(poster.locator('.title-hovercard')).toBeVisible({ timeout: 2000 })
  await page.keyboard.press('Escape')
  expect(await box()).toEqual(bounds)
  await page.clock.runFor(400)
  await expect(poster.locator('.title-hovercard')).toHaveCount(0)
})

test('stub.fkn.app\'s search finds the manga once Manga is picked in place of TV Show, in publishing words and with no Season, at 1440 and 390 px', async ({ page }) => {
  for (const [width, height] of [[1440, 900], [390, 844]] as const) {
    await page.setViewportSize({ width, height })
    await page.goto(at('stub.localhost', '/search?format=TV'))
    await page.getByRole('combobox', { name: 'Format', exact: true }).click()
    await expect(page.getByRole('option')).toHaveText(['TV Show', 'Movie', 'TV Short', 'Special', 'OVA', 'ONA', 'Manga', 'One Shot'])
    await page.getByRole('option', { name: 'Manga', exact: true }).click()
    await expect(page, `${width} px: a book format takes the video format's place`).toHaveURL(/\/search\?format=MANGA$/)
    await page.keyboard.press('Escape')
    await expect.poll(() => results(page), { message: `${width} px` }).toEqual(['Chainsaw Man', 'Omniscient Reader'])
    await expect(page.locator('.filters .label')).toHaveText(['Search', 'Genres & Tags', 'Year', 'Format', 'Status', 'Category'])
    await page.getByRole('combobox', { name: 'Status', exact: true }).click()
    await expect(page.getByRole('option')).toHaveText(['Publishing', 'Finished', 'Not yet published', 'Cancelled', 'Hiatus'])
    await page.keyboard.press('Escape')
    expect(await scrolled(page), `${width} px: nothing scrolls sideways`).toBe(0)
  }
})

// AniList writes a start as a UTC date string, which the year filter read as `Mon,`
test('stub.fkn.app\'s search lists a manga under the year it started', async ({ page }) => {
  await page.goto(at('stub.localhost', '/search?format=MANGA&year=2018'))
  await expect.poll(() => results(page)).toEqual(['Chainsaw Man'])
})

// The owner's answer of 2026-12-09: novels and light novels are out of stub for now, their pages kept. A search reads the
// titles a page put in the store before its sources answer, and lists the manga opened, not the light novel
test('stub.fkn.app opens a light novel at its address as before, and its search lists it nowhere', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  const search = async (term: string) => {
    await page.locator('header form input:not([type="file"])').fill(term)
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL(/\/search\?q=/)
  }
  const listed = (id: string) => page.locator(`.grid a[href*="${id}"]`)
  await page.goto(at('stub.localhost', '/title/anilist:105778'))
  await expect(page.getByRole('heading', { level: 1, name: 'Chainsaw Man' })).toBeVisible()
  await search('Chainsaw Man')
  await expect(listed('105778').first(), 'the control: the manga its page put in the store').toBeVisible({ timeout: 30_000 })

  await page.goto(at('stub.localhost', '/title/anilist:85470'))
  await expect(page.getByRole('heading', { level: 1, name: 'Mushoku Tensei: Jobless Reincarnation' })).toBeVisible()
  await expect(page.locator('.actions .origins > a.origin[title="Seven Seas Entertainment"]'), 'its page draws as before').toBeVisible({ timeout: 30_000 })
  await search('Mushoku Tensei')
  await expect(page.getByText('No results found.', { exact: true }), 'the search settled on none').toBeVisible({ timeout: 60_000 })
  await expect(listed('85470')).toHaveCount(0)
})

test('anime.fkn.app offers no book format, and an address naming one asks for nothing', async ({ page }) => {
  await openPicker(page, 'anime.localhost', 'Format')
  await expect(page.getByRole('option')).toHaveText(['TV Show', 'Movie', 'TV Short', 'Special', 'OVA', 'ONA'])
  await page.goto(at('anime.localhost', '/search?format=MANGA'))
  await expect(page.getByText('Search by title, or pick a filter.')).toBeVisible()
  await expect(page.locator('.chips > .chip')).toHaveCount(0)
})

test('stub.fkn.app\'s home has a Reads tab after Movies and a Popular reads row, each card tagged by its kind, at 1440 and 390 px', async ({ page }) => {
  for (const [width, height] of [[1440, 900], [390, 844]] as const) {
    await page.setViewportSize({ width, height })
    await page.goto(at('stub.localhost'))
    await expect(row(page, 'Popular reads')).toBeVisible()
    const shelf = row(page, 'Popular reads').locator('xpath=..')
    await expect(shelf.locator('.category-item').first()).toBeVisible()
    const drawn = await shelf.locator('.category-item').evaluateAll(items => items.map(item => [item.querySelector('.title-text')?.textContent, item.querySelector('.kind-tag')?.textContent]))
    const books = [['Chainsaw Man', 'Manga'], ['Omniscient Reader', 'Webtoon']]
    expect(drawn, `${width} px: AniList's most followed first, the cards drawn of them, and no light novel`).toEqual(books.slice(0, drawn.length))
    expect(drawn.length, `${width} px`).toBeGreaterThanOrEqual(width > 768 ? books.length : 1)
    await expect(page.locator('.category-bar .tab')).toHaveText(['All', 'Anime', 'Series', 'Movies', 'Reads'])
    expect(await scrolled(page), `${width} px: nothing scrolls sideways`).toBe(0)

    await tab(page, 'Reads').click()
    await expect(row(page, 'Popular reads')).toBeVisible()
    for (const other of ['Current season', 'Popular movies', 'Popular shows']) await expect(row(page, other), `${width} px, Reads: ${other}`).toHaveCount(0)
    await tab(page, 'Anime').click()
    await expect(row(page, 'Current season')).toBeVisible()
    await expect(row(page, 'Popular reads'), `${width} px, Anime`).toHaveCount(0)
  }
})

// AniList alone lists books: a books answer that failed or came back empty left the row's title over a blank row
test('stub.fkn.app\'s Popular reads row draws nothing once AniList, off, has listed none, under All and under Reads', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('stub.sources.disabled', '["anilist"]'))
  await page.goto(at('stub.localhost'))
  await expect(row(page, 'Popular reads'), 'the control: its places held while AniList may answer').toBeVisible()
  await expect(cards(page, 'Popular movies').first(), 'the control: the other rows fill').toBeVisible()
  await expect(row(page, 'Popular reads')).toHaveCount(0, { timeout: 10_000 })
  await tab(page, 'Reads').click()
  await expect(page.locator('.category-bar .tab.active')).toHaveText('Reads')
  await expect(row(page, 'Popular reads'), 'Reads').toHaveCount(0)
})

// The owner's answer of 2026-12-07: stub.fkn.app's banner mixes the anime, series, movies and books its rows list, and a
// tab keeps to its kind. Math.random is held so the banner lands on the listing and the title a test names
const holdRandom = (page: Page, value: number) => page.addInitScript(value => { Math.random = () => value }, value)
const banner = (page: Page) => page.locator('.theater')
/** Whether `link`, focused by the keyboard, which is when a ring is drawn, draws it, with its style and width. */
const keyboardRing = async (link: Locator) => {
  const page = link.page()
  await link.focus()
  // the Tab stop before Read is the header's FKN frame, another process's and empty here, which Chromium hands the focus
  // to and gets it back from later: a Tab pressed before then started from the body, and the late answer put the focus
  // on Settings (measured on Linux, 2026-12-18)
  await page.keyboard.press('Shift+Tab')
  await expect.poll(() => page.evaluate(() => document.activeElement !== document.body)).toBe(true)
  await page.keyboard.press('Tab')
  await expect(link).toBeFocused()
  return link.evaluate(element => [element.matches(':focus-visible'), getComputedStyle(element).outlineStyle, getComputedStyle(element).outlineWidth])
}

type Box = { x: number, y: number, width: number, height: number }
/** In the page: an element's text colour, and the whole pixels its text is drawn on, inside its box, which clips the lines it clamps. */
const textBox = (element: Element) => {
  const range = document.createRange()
  range.selectNodeContents(element)
  const text = range.getBoundingClientRect()
  const own = element.getBoundingClientRect()
  const x = Math.ceil(Math.max(text.left, own.left))
  const y = Math.ceil(Math.max(text.top, own.top))
  return { color: getComputedStyle(element).color, box: { x, y, width: Math.floor(Math.min(text.right, own.right)) - x, height: Math.floor(Math.min(text.bottom, own.bottom)) - y } }
}
/** The distinct colours of a screenshot, each [r, g, b], decoded in the page. */
const drawnPixels = (page: Page, png: Buffer) => page.evaluate(async base64 => {
  const bitmap = await createImageBitmap(new Blob([Uint8Array.from(atob(base64), char => char.charCodeAt(0))], { type: 'image/png' }))
  const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d')!
  context.drawImage(bitmap, 0, 0)
  const { data } = context.getImageData(0, 0, bitmap.width, bitmap.height)
  const colours = new Set<string>()
  for (let index = 0; index < data.length; index += 4) colours.add(`${data[index]},${data[index + 1]},${data[index + 2]}`)
  return [...colours].map(colour => colour.split(',').map(Number))
}, png.toString('base64'))
/** WCAG 2's contrast of text of a CSS `color` (rgb or rgba) laid over each of `ground`'s colours, the lowest. */
const lowestContrast = (color: string, ground: number[][]) => {
  const [red, green, blue, alpha = 1] = color.match(/[\d.]+/g)!.map(Number)
  const luminance = (rgb: number[]) => {
    const [r, g, b] = rgb.map(value => value / 255).map(value => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4)
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
  }
  return Math.min(...ground.map(under => {
    const text = luminance([red!, green!, blue!].map((value, index) => alpha * value + (1 - alpha) * under[index]!))
    const back = luminance(under)
    return (Math.max(text, back) + 0.05) / (Math.min(text, back) + 0.05)
  }))
}

// AniList's books come with a trailer each, which plays as a show's does; this rig refuses FTube, so its frame fails about
// 10 s after it loads, and the banner turns to the book's own picture
test('stub.fkn.app\'s Reads tab draws a book in the banner, its picture once its trailer is refused, with no pause or mute, and Read as its page has it, at 1440 and 390 px', async ({ page }) => {
  await holdRandom(page, 0)
  for (const [width, height] of [[1440, 900], [390, 844]] as const) {
    await page.setViewportSize({ width, height })
    await page.goto(at('stub.localhost'))
    await expect(banner(page).locator('.information > .title'), `${width} px: the control, a title under All`).not.toBeEmpty()
    const bar = await page.locator('.category-bar').boundingBox()
    await tab(page, 'Reads').click()
    await expect(page.locator('.category-bar .tab.active')).toHaveText('Reads')
    await expect(banner(page).locator('.information > .title'), `${width} px`).toHaveText('Chainsaw Man')
    const read = banner(page).locator('.actions > a.play.read')
    await expect(read, `${width} px`).toHaveText('Read')
    await expect(read, `${width} px: its reader named in its tooltip`).toHaveAttribute('title', 'Read on MANGA Plus')
    await expect(read).toHaveAttribute('href', /^\/read\/ag:\([^/]*anilist:105778[^/]*\)$/)
    await expect(read).not.toHaveAttribute('target', '_blank')
    await expect(banner(page).locator('.player-wrapper'), `${width} px: AniList's banner in the trailer's place`)
      .toHaveAttribute('style', /s4\.anilist\.co\/file\/anilistcdn\/media\/manga\/banner\/105778-/, { timeout: 45_000 })
    await expect(banner(page).locator('.player-controls, iframe'), `${width} px: no pause or mute over a still`).toHaveCount(0)
    expect(await page.locator('.category-bar').boundingBox(), `${width} px: the tabs keep their place as the banner turns to a book`).toEqual(bar)
    expect(await scrolled(page), `${width} px: nothing scrolls sideways`).toBe(0)
    const box = await read.boundingBox()
    expect(box!.x + box!.width, `${width} px: Read inside the screen`).toBeLessThanOrEqual(width)
    expect(await keyboardRing(read), `${width} px: the focus ring the book's page draws`).toEqual([true, 'solid', '2px'])
    expect(await read.locator('svg').evaluate(icon => icon.getBoundingClientRect().width), `${width} px: the book's icon at its size`).toBe(20)
  }
  await page.goto(at('stub.localhost', '/title/anilist:105778'))
  await expect(page.locator('.actions a.play.read'), 'the book\'s page reads Read too').toHaveText('Read')
  await expect(page.locator('.actions a.play.read')).toHaveAttribute('href', '/read/ag:(anilist:105778)')
})

test('stub.fkn.app\'s Reads tab draws no light novel in its banner: its last book is the webtoon', async ({ page }) => {
  await holdRandom(page, 0.99)
  await page.goto(at('stub.localhost'))
  await expect(banner(page).locator('.information > .title'), 'the control, a title under All').not.toBeEmpty()
  await tab(page, 'Reads').click()
  await expect(banner(page).locator('.information > .title')).toHaveText('Omniscient Reader')
  await expect(banner(page).locator('.actions > a.play.read')).toHaveText('Read', { timeout: 90_000 })
})

// The worst still a banner can draw under its white text is a white one, served here for Chainsaw Man's. What is drawn
// under each text is read off a screenshot of its box taken with every text transparent, and the text's computed colour
// is laid over each of its pixels
test('stub.fkn.app\'s banner dims a white still so its title, description and tabs read at 4.5 to 1 or more, at 1440 and 390 px', async ({ page }) => {
  await holdRandom(page, 0)
  await page.route(/s4\.anilist\.co\/file\/anilistcdn\/media\/manga\/banner\/105778-/, route => route.fulfill({
    contentType: 'image/svg+xml',
    body: '<svg xmlns="http://www.w3.org/2000/svg" width="1920" height="1080"><rect width="100%" height="100%" fill="#fff"/></svg>',
  }))
  const texts = (page: Page) => [banner(page).locator('.information > .title'), banner(page).locator('.short-description'), ...[0, 1, 2, 3, 4].map(index => page.locator('.category-bar .tab').nth(index))]
  for (const [width, height] of [[1440, 900], [390, 844]] as const) {
    await page.setViewportSize({ width, height })
    await page.goto(at('stub.localhost'))
    await expect(banner(page).locator('.information > .title'), `${width} px: the control, a title under All`).not.toBeEmpty()
    await tab(page, 'Reads').click()
    await expect(banner(page).locator('.information > .title'), `${width} px`).toHaveText('Chainsaw Man')
    await expect(banner(page).locator('.player-wrapper'), `${width} px: the still in the refused trailer's place`).toHaveAttribute('style', /105778-/, { timeout: 45_000 })
    const read = await Promise.all(texts(page).map(async text => ({ name: (await text.textContent())!.slice(0, 20), ...await text.evaluate(textBox) })))
    await page.addStyleTag({ content: '.theater .information *, .category-bar .tab { color: transparent !important; text-shadow: none !important; transition: none !important; }' })
    const under = (box: Box) => page.screenshot({ clip: box }).then(png => drawnPixels(page, png))
    // the still loads after its address is set, so the title's ground is read until it is the white still, dimmed
    await expect.poll(async () => (await under(read[0]!.box)).map(rgb => rgb.join()), { message: `${width} px: a quarter of white under the title` })
      .toEqual([expect.stringMatching(/^(6[0-8]),\1,\1$/)])
    for (const { name, color, box } of read) {
      expect(lowestContrast(color, await under(box)), `${width} px: ${name}`).toBeGreaterThanOrEqual(4.5)
    }
    await page.addStyleTag({ content: '.player-wrapper.still::before { display: none; }' })
    expect(lowestContrast(read[0]!.color, await under(read[0]!.box)), `${width} px, the control: the title over the still undimmed`).toBeLessThan(1.5)
  }
})

const BOOKS = /^(Chainsaw Man|Omniscient Reader)$/
const seasonTitles = () => (SEASONS.seasons[seasonKey(mediaSeasonNow())] ?? []).map(record => record.t)

test('reduced motion waits for Play trailer and a white frame remains bright away from the words and tabs', async ({ page }) => {
  await holdRandom(page, 0)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  let requests = 0
  await page.route('https://ftube.fkn.app/embed/**', route => {
    requests++
    return route.fulfill({
      contentType: 'text/html',
      body: `<!doctype html><body style="background:white"><script>
        addEventListener('message', event => {
          if (JSON.parse(event.data).event === 'listening') parent.postMessage({ event: 'onReady' }, event.origin)
        })
      </script></body>`,
    })
  })
  for (const [width, height] of [[1440, 900], [390, 844]] as const) {
    const before = requests
    await page.setViewportSize({ width, height })
    await page.goto(at('stub.localhost'))
    const play = banner(page).getByRole('button', { name: 'Play trailer', exact: true })
    await expect(play).toHaveText('Play trailer')
    await expect(banner(page).locator('.player-wrapper')).toHaveAttribute('style', /background-image/)
    expect(requests, 'the player never loaded before the press').toBe(before)
    await expect(banner(page).locator('iframe')).toHaveCount(0)
    expect((await play.boundingBox())!.y).toBeLessThan((await banner(page).locator('h1').boundingBox())!.y)
    await play.click()
    await expect(banner(page).locator('iframe')).toBeVisible()
    expect(requests).toBe(before + 1)
    await expect(banner(page).locator('.short-description')).not.toBeEmpty()
    const texts = [banner(page).locator('h1'), banner(page).locator('.short-description'), ...[0, 1, 2, 3, 4].map(index => page.locator('.category-bar .tab').nth(index))]
    const read = await Promise.all(texts.map(text => text.evaluate(textBox)))
    await page.addStyleTag({ content: '.theater .information *, .category-bar .tab { color: transparent !important; text-shadow: none !important; transition: none !important; }' })
    const under = (box: Box) => page.screenshot({ clip: box }).then(png => drawnPixels(page, png))
    for (const { color, box } of read) expect(lowestContrast(color, await under(box)), `${width} px`).toBeGreaterThanOrEqual(4.5)
    if (width === 1440) expect(await under({ x: 1300, y: 300, width: 40, height: 40 }), 'a bright area away from the words').toEqual([[255, 255, 255]])
    await page.addStyleTag({ content: '.theater .information::before { display: none !important; }' })
    expect(lowestContrast(read[0]!.color, await under(read[0]!.box)), 'control without the shading').toBeLessThan(1.5)
  }
})

test('stub.fkn.app\'s banner under All lands on a book or a film by the load, past the season\'s titles with neither trailer nor banner, the tabs where they were', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  const title = banner(page).locator('.information > .title')
  const bars = new Set<string>()
  // each init script runs on every load in turn, so the last one held is the one Math.random keeps
  await holdRandom(page, 0.99)
  await page.goto(at('stub.localhost'))
  await expect(title, 'a load landing on the books, last of the four rows').toHaveText(BOOKS)
  // a book gets its button once its readers are known, which the rig's refused sources can hold back half a minute
  await expect(banner(page).locator('.actions > a')).toBeVisible({ timeout: 90_000 })
  bars.add(JSON.stringify(await page.locator('.category-bar').boundingBox()))

  await holdRandom(page, 0)
  await page.goto(at('stub.localhost'))
  // the bundled catalogue answers the season here, with a poster and no banner or trailer, so the films come next
  await expect(title, 'one landing on the season').toHaveText(/^(Backrooms|Obsession|The End of Oak Street|Practical Magic)$/)
  await expect(banner(page).locator('.actions > a.play:not(.read)')).toHaveText('Play')
  bars.add(JSON.stringify(await page.locator('.category-bar').boundingBox()))
  expect(bars.size, 'the tabs in one place whatever the banner draws').toBe(1)
  expect(await scrolled(page)).toBe(0)
})

test('stub.fkn.app’s mixed banner opens More details for a series with no episodes', async ({ page }) => {
  // The third listing is Popular shows. Its cards have covers and trailers but no episodes.
  await holdRandom(page, 0.6)
  await page.goto(at('stub.localhost'))
  const title = banner(page).locator('.information > .title')
  await expect(title).toHaveText(/^(Lanterns|Ted Lasso|Slow Horses|Lioness)$/)
  const details = banner(page).getByRole('link', { name: 'More details', exact: true })
  await expect(details).toBeVisible({ timeout: 90_000 })
  const name = (await title.innerText()).trim()
  await expect(details).toHaveAttribute('href', /^\/title\//)
  await details.click()
  await expect(page).toHaveURL(/\/title\//)
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible()
})

test('stub.fkn.app\'s Reads tab with no book listed reads one line in the row\'s place, and its banner draws nothing, at 1440 and 390 px', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('stub.sources.disabled', '["anilist"]'))
  for (const [width, height] of [[1440, 900], [390, 844]] as const) {
    await page.setViewportSize({ width, height })
    await page.goto(at('stub.localhost'))
    await expect(banner(page).locator('.information > .title'), `${width} px: the control, a title under All`).not.toBeEmpty()
    await tab(page, 'Reads').click()
    await expect(page.locator('.category-bar .tab.active')).toHaveText('Reads')
    await expect(page.getByText('No results found.', { exact: true }), `${width} px`).toBeVisible({ timeout: 10_000 })
    await expect(row(page, 'Popular reads'), `${width} px`).toHaveCount(0)
    await expect(banner(page).locator('.information > .title'), `${width} px: no title of the All tab's`).toBeEmpty()
    await expect(banner(page).locator('.actions > *, iframe, .player-controls'), `${width} px`).toHaveCount(0)
    expect(await scrolled(page), `${width} px: nothing scrolls sideways`).toBe(0)
  }
})

test('anime.fkn.app\'s banner draws on its season alone, with Play, where stub.fkn.app\'s same load lands on a book', async ({ page }) => {
  const title = banner(page).locator('.information > .title')
  await holdRandom(page, 0.99)
  await page.goto(at('stub.localhost'))
  await expect(title, 'the control: stub.fkn.app lands on its books').toHaveText(BOOKS)
  await page.goto(at('anime.localhost'))
  // a season's title with a poster alone, which stub.fkn.app's banner passes over
  await expect(title).not.toBeEmpty()
  expect(seasonTitles()).toContain(await title.textContent())
  await expect(banner(page).locator('.actions > a.play:not(.read)')).toHaveText('Play')
  await expect(page.locator('.category-bar')).toHaveCount(0)
})

test('no other site has a Reads tab or a Popular reads row', async ({ page }) => {
  for (const [host, own] of Object.entries(BOOK_SITES_ROW)) {
    await page.goto(at(host))
    await expect(row(page, own), `${host}: the control, its own row`).toBeVisible()
    await expect(row(page, 'Popular reads'), host).toHaveCount(0)
    await expect(tab(page, 'Reads'), host).toHaveCount(0)
  }
})

test('movies.fkn.app and series.fkn.app list a genre by JustWatch\'s most popular titles of it', async ({ page }) => {
  await page.goto(at('movies.localhost', '/search?genre=Comedy'))
  await expect.poll(() => results(page)).toEqual(['Practical Magic'])
  await page.goto(at('series.localhost', '/search?genre=Sport'))
  await expect.poll(() => results(page)).toEqual(['Ted Lasso'])
})

const openPicker = async (page: Page, host: string, label: string) => {
  await page.goto(at(host, '/search'))
  await page.getByRole('combobox', { name: label, exact: true }).click()
}

test('the genre picker offers JustWatch\'s genres on movies.fkn.app and AniList\'s on anime.fkn.app', async ({ page }) => {
  await openPicker(page, 'movies.localhost', 'Genres')
  await expect(page.getByRole('option')).toHaveText([
    'Action & Adventure', 'Animation', 'Comedy', 'Crime', 'Documentary', 'Drama', 'Fantasy', 'History', 'Horror',
    'Kids & Family', 'Music & Musical', 'Mystery & Thriller', 'Reality TV', 'Romance', 'Science-Fiction', 'Sport',
    'War & Military', 'Western',
  ])
  await openPicker(page, 'anime.localhost', 'Genres & Tags')
  await expect(page.getByRole('option')).toHaveText([
    'Action', 'Adventure', 'Comedy', 'Drama', 'Ecchi', 'Fantasy', 'Horror', 'Mahou Shoujo', 'Mecha', 'Music', 'Mystery',
    'Psychological', 'Romance', 'Sci-Fi', 'Slice of Life', 'Sports', 'Supernatural', 'Thriller',
  ])
})

test('a label typed in the genre picker is offered as a tag on anime.fkn.app, and not on movies.fkn.app', async ({ page }) => {
  await openPicker(page, 'anime.localhost', 'Genres & Tags')
  await page.getByRole('textbox', { name: 'Filter genres & tags' }).fill('Isekai')
  await expect(page.getByRole('option'), 'the control: AniList may list by it').toHaveText(['Isekai'])
  await openPicker(page, 'movies.localhost', 'Genres')
  await page.getByRole('textbox', { name: 'Filter genres' }).fill('Isekai')
  await expect(page.getByText('Nothing matches “Isekai”.')).toBeVisible()
})

// Watchmode's seven hits for it: two match less closely than the film, and none carries a popularity
test('a search lists a hit with no year, no picture and no other source\'s id after every other hit', async ({ page }) => {
  await page.goto(at('127.0.0.1', '/search?q=breaking%20bad'))
  const hits = () => page.locator('.grid a.title-text').evaluateAll(links => links.map(link => link.getAttribute('href')))
  await expect.poll(async () => (await hits()).map(href => href?.includes('watchmode:011104498')))
    .toEqual([false, false, false, false, false, false, true])
})

// The owner's answer of 2026-12-13 (APP-1397): each search result names its kind in home's words, in every layout.
// Watchmode's seven hits for "breaking bad": four shows, a limited series among them, and three films
const BREAKING_KINDS = [
  ['Breaking Bad', 'Series'], ['Breaking Bad Wolf', 'Movie'], ['Breaking Bad Fortune Teller', 'Series'], ['Breaking Bad: Original Minisodes', 'Series'],
  ['Breaking in Badly', 'Movie'], ['Breaking the Deal with My Hockey Bad Boy', 'Series'], ['Breaking Bad', 'Movie'],
]
const searchAs = async (page: Page, mode: string, host = '127.0.0.1') => {
  await page.addInitScript(([key, value]) => localStorage.setItem(key!, value!), [DISPLAY_MODE_KEY, mode])
  await page.goto(at(host, '/search?q=breaking%20bad'))
}
// each result's title and the kind it names, or null for none
const kindsIn = (page: Page, item: string, title: string, kind: string) => page.locator(item).evaluateAll((items, [title, kind]) =>
  items.map(item => [item.querySelector(title!)?.textContent, item.querySelector(kind!)?.textContent ?? null]), [title, kind])
// WCAG's contrast of white text on a white picture under a black band of `alpha`, the worst a cover can be
const onWhiteUnder = (alpha: number) => {
  const channel = (1 - alpha) * 255 / 255
  const luminance = channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
  return 1.05 / (luminance + 0.05)
}

test('a search\'s grid names each result\'s kind under its title, on a band dark enough to read it over a white cover, at 1440 and 390 px', async ({ page }) => {
  await searchAs(page, 'grid')
  for (const [width, height] of [[1440, 900], [390, 844]] as const) {
    await page.setViewportSize({ width, height })
    await page.goto(at('127.0.0.1', '/search?q=breaking%20bad'))
    await expect.poll(() => kindsIn(page, '.grid > .category-item', '.title-text', '.kind-line'), { message: `${width} px` }).toEqual(BREAKING_KINDS)
    const drawn = await page.locator('.grid > .category-item').evaluateAll(cards => cards.map(card => {
      const alphas = [...getComputedStyle(card.querySelector('.information')!).backgroundImage.matchAll(/rgba\(0, 0, 0, ([\d.]+)\)/g)].map(match => Number(match[1]))
      const band = card.querySelector('.information')!.getBoundingClientRect()
      const title = card.querySelector('.title')!.getBoundingClientRect()
      const line = card.querySelector('.kind-line')!
      const box = line.getBoundingClientRect()
      return {
        alpha: alphas[0],
        color: getComputedStyle(line).color,
        under: box.top >= title.bottom - 0.5 && box.bottom <= card.getBoundingClientRect().bottom + 0.5,
        // the band fades in over its top 1rem, so the line sits below that, on its full darkness
        onTheBand: box.top >= band.top + 10,
      }
    }))
    for (const { alpha, color, under, onTheBand } of drawn) {
      expect({ color, under, onTheBand }, `${width} px`).toEqual({ color: 'rgb(255, 255, 255)', under: true, onTheBand: true })
      expect(onWhiteUnder(alpha!), `${width} px: the line over a white cover`).toBeGreaterThanOrEqual(4.5)
    }
  }
  // The Home grid uses a top caption with its own kind label.
  await page.goto(at('127.0.0.1'))
  const home = row(page, 'Current season').locator('xpath=..').locator('.category-item').first()
  await expect(home).toBeVisible()
  await expect(home.locator('.kind-line')).toHaveCount(0)
  const box = (await home.boundingBox())!
  const title = (await home.locator('.title-text').boundingBox())!
  expect(title.y - box.y).toBeLessThan(box.height / 3)
  await expect(home.locator('.title-text')).toHaveCSS('text-transform', 'uppercase')
  await expect(home.locator('.title-text')).toHaveCSS('text-align', 'center')
})

test('a search\'s grid keeps each kind line inside its card, a title as long as the season\'s longest cut in its place, at 1440 and 390 px', async ({ page }) => {
  const { season, year } = mediaSeasonNow()
  await page.addInitScript(([key, value]) => localStorage.setItem(key!, value!), [DISPLAY_MODE_KEY, 'grid'])
  for (const [width, height] of [[1440, 900], [390, 844]] as const) {
    await page.setViewportSize({ width, height })
    await page.goto(at('anime.localhost', `/search?season=${season}&year=${year}`))
    const drawn = () => page.locator('.grid > .category-item').evaluateAll(cards => cards.flatMap(card => {
      const line = card.querySelector('.kind-line')
      if (!line) return []
      const box = card.getBoundingClientRect()
      const own = line.getBoundingClientRect()
      const title = card.querySelector('.title')!
      const text = card.querySelector('.title-text')!.getBoundingClientRect()
      return [{ title: title.textContent!, inside: own.top >= box.top - 0.5 && own.bottom <= box.bottom + 0.5, cut: text.bottom > title.getBoundingClientRect().bottom + 1 }]
    }))
    const longest = (cards: Awaited<ReturnType<typeof drawn>>) => cards.reduce((longest, card) => card.title.length > longest.title.length ? card : longest, { title: '', inside: true, cut: false })
    await expect.poll(async () => longest(await drawn()).title.length, `${width} px: the control, the season's long titles are drawn`).toBeGreaterThanOrEqual(80)
    const cards = await drawn()
    expect(cards.filter(card => !card.inside).map(card => card.title), `${width} px: a line past its card`).toEqual([])
    if (width === 390) expect(longest(cards).cut, '390 px: the longest title is the part cut').toBe(true)
  }
})

test('a search\'s cards tag each picture with its kind, and a film\'s line no longer says Movie, at 1440 and 390 px', async ({ page }) => {
  await searchAs(page, 'card')
  for (const [width, height] of [[1440, 900], [390, 844]] as const) {
    await page.setViewportSize({ width, height })
    await page.goto(at('127.0.0.1', '/search?q=breaking%20bad'))
    await expect.poll(() => kindsIn(page, '.cards > a', '.cover .title', '.cover > .kind-tag'), { message: `${width} px` }).toEqual(BREAKING_KINDS)
    const inside = await page.locator('.cards > a').evaluateAll(cards => cards.map(card => {
      const cover = card.querySelector('.cover')!.getBoundingClientRect()
      const { left, right, top, bottom } = card.querySelector('.kind-tag')!.getBoundingClientRect()
      return left > cover.left && right < cover.right && top > cover.top && bottom < cover.bottom
    }))
    expect(inside, `${width} px: each tag on its picture`).toEqual(BREAKING_KINDS.map(() => true))
    const lines = await page.locator('.cards > a .meta').allTextContents()
    expect(lines.filter(line => line.split(' • ').includes('Movie')), `${width} px`).toEqual([])
  }
})

test('a search\'s list names each result\'s kind under its title on a phone, where the Format column is hidden, and only there', async ({ page }) => {
  await searchAs(page, 'list')
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(at('127.0.0.1', '/search?q=breaking%20bad'))
  await expect.poll(() => kindsIn(page, '.rows > a', '.heading > .title', '.heading > .kind')).toEqual(BREAKING_KINDS)
  const rows = page.locator('.rows > a')
  for (const index of BREAKING_KINDS.keys()) {
    await expect(rows.nth(index).locator('.heading > .kind')).toBeVisible()
    await expect(rows.nth(index).locator('.format')).toHaveCSS('display', 'none')
  }
  const under = await rows.evaluateAll(rows => rows.map(row => row.querySelector('.kind')!.getBoundingClientRect().top >= row.querySelector('.title')!.getBoundingClientRect().bottom - 0.5))
  expect(under).toEqual(BREAKING_KINDS.map(() => true))

  await page.setViewportSize({ width: 1440, height: 900 })
  for (const index of BREAKING_KINDS.keys()) {
    await expect(rows.nth(index).locator('.format')).toHaveCSS('display', 'flex')
    await expect(rows.nth(index).locator('.heading > .kind'), 'a computer keeps its Format column alone').toBeHidden()
  }
})

test('movies.fkn.app\'s search names every result Movie, as its home\'s cards do', async ({ page }) => {
  await searchAs(page, 'grid', 'movies.localhost')
  const kinds = () => page.locator('.grid > .category-item .kind-line').allTextContents()
  await expect.poll(kinds).toEqual(['Movie', 'Movie', 'Movie'])
  await expect(page.locator('.grid > .category-item')).toHaveCount(3)
})

const catalogueOutage = async (page: Page, failure: 'missing' | 'slow' | 'healthy' | 'both', disabled: string[] = []) => {
  await page.addInitScript(({ failure, disabled }) => {
    localStorage.setItem('stub.sources.disabled', JSON.stringify(disabled))
    const requests: string[] = []
    const show = {
      id: 'tt987654321', titleText: { text: 'A Recorded Series' }, titleType: { id: 'tvSeries' },
      releaseYear: { year: 2022 }, genres: { genres: [{ text: 'Drama' }] },
      plot: { plotText: { plainText: 'A missing title turns up in a second catalogue.' } },
      primaryImage: { url: 'https://example.org/poster.jpg' },
    }
    const film = { ...show, id: 'tt987654322', titleText: { text: 'A Recorded Film' }, titleType: { id: 'movie' } }
    Object.assign(window, { requests, specCatalogue: async (url: string, body: string) => {
      if (url === 'https://apis.justwatch.com/graphql' && body.includes('popularTitles(')) {
        // The banner can also use popularTitles to look up a single title by name.
        if (JSON.parse(body).variables.searchTitlesFilter.objectTypes) requests.push('jw')
        if (failure === 'slow') await new Promise(resolve => setTimeout(resolve, 15_000))
        if (failure === 'missing' || failure === 'both') return Response.json({ errors: [{ message: 'Missing title' }], data: { popularTitles: { edges: null } } })
      }
      if (url !== 'https://caching.graphql.imdb.com/') return
      const { query, variables } = JSON.parse(body)
      if (query.includes('advancedTitleSearch(')) {
        requests.push('omdb')
        if (failure === 'both' && requests.filter(name => name === 'omdb').length === 1) return new Response('Unavailable', { status: 500 })
        return Response.json({ data: { advancedTitleSearch: { edges: [null, { node: { title: film } }, { node: { title: show } }] } } })
      }
      if (variables.id === show.id) {
        const seasonNumber = query.includes('includeSeasons: ["2"]') ? 2 : 1
        const node = {
          id: 'tt00000' + seasonNumber, titleText: { text: 'First of season ' + seasonNumber },
          series: { episodeNumber: { seasonNumber, episodeNumber: 1 } },
        }
        return Response.json({ data: { title: { ...show, episodes: { seasons: [{ number: 1 }, { number: 2 }], episodes: { edges: [{ node }] } } } } })
      }
      if (variables.id === film.id) return Response.json({ data: { title: film } })
    } })
  }, { failure, disabled })
}

const providersAsked = (page: Page) => page.evaluate(() => (window as typeof window & { requests: string[] }).requests)

test('Series survives a null catalogue and can still switch seasons', async ({ page }) => {
  await catalogueOutage(page, 'missing')
  await page.goto(at('series.localhost'))
  await expect.poll(() => titles(page, 'Popular shows'), { timeout: 12_000 }).toEqual(['A Recorded Series'])
  await expect(banner(page).locator('h1')).toHaveText('A Recorded Series')
  await cards(page, 'Popular shows').first().click()
  await page.locator('.modal a.more').click()
  const seasons = page.locator('[data-seasons] a')
  await expect(seasons).toHaveText(['Season 1', 'Season 2'])
  await expect(page.locator('a[href^="/watch/"][href*="omdb:tt000001"]').first()).toBeVisible()
  await seasons.nth(1).click()
  await expect(page.locator('a[href^="/watch/"][href*="omdb:tt000002"]').first()).toBeVisible()
})

test('Movies fills from a second catalogue while the first is still pending', async ({ page }) => {
  await catalogueOutage(page, 'slow')
  await page.goto(at('movies.localhost'))
  await expect.poll(() => titles(page, 'Popular movies'), { timeout: 12_000 }).toEqual(['A Recorded Film'])
  expect(await providersAsked(page)).toEqual(['jw', 'omdb'])
})

test('a healthy ranking does not ask the backup', async ({ page }) => {
  await catalogueOutage(page, 'healthy')
  await page.goto(at('series.localhost'))
  await expect(cards(page, 'Popular shows').first()).toBeVisible()
  await page.waitForTimeout(3000)
  expect(await providersAsked(page)).toEqual(['jw'])
})

test('browsing by genre and year still works with JustWatch disabled', async ({ page }) => {
  await catalogueOutage(page, 'missing', ['jw'])
  await page.goto(at('series.localhost', '/search?genre=Drama&year=2022'))
  await expect.poll(() => results(page), { timeout: 12_000 }).toEqual(['A Recorded Series'])
  expect(await providersAsked(page)).toEqual(['omdb'])
})

test('an empty Series page can recover from two outages without reloading', async ({ page }) => {
  await catalogueOutage(page, 'both')
  await page.goto(at('series.localhost'))
  const retry = page.getByRole('button', { name: 'Retry', exact: true })
  await expect(retry).toBeVisible({ timeout: 12_000 })
  await expect(banner(page)).toHaveCount(0)
  await retry.click()
  await expect.poll(() => titles(page, 'Popular shows'), { timeout: 12_000 }).toEqual(['A Recorded Series'])
  await expect(retry).toHaveCount(0)
  expect(await providersAsked(page)).toEqual(['jw', 'omdb', 'jw', 'omdb'])
})

test('an unavailable catalogue never starts a disabled backup', async ({ page }) => {
  await catalogueOutage(page, 'missing', ['omdb'])
  await page.goto(at('series.localhost'))
  await expect(page.getByRole('button', { name: 'Retry', exact: true })).toBeVisible()
  expect(await providersAsked(page)).toEqual(['jw'])
})

test('a Popular row draws nothing when neither catalogue answers, rather than the store\'s films and shows', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('stub.sources.disabled', '["jw"]'))
  await page.goto(at('127.0.0.1'))
  await expect(cards(page, 'Current season').first(), 'the control: the season row fills from the other sources').toBeVisible()
  await page.waitForTimeout(8_000)
  await expect(cards(page, 'Popular movies')).toHaveCount(0)
  await expect(cards(page, 'Popular shows')).toHaveCount(0)
})

// The worker has no storage of its own, so the country picked in Settings reaches its JustWatch requests only
// through the page; the fake answers The Boys as JustWatch did for the countries asked
test.describe('in Toronto', () => {
  test.use({ timezoneId: 'America/Toronto' })
  const primeOffer = async (page: Page, country: 'CA' | 'GB') => {
    await page.goto(at('127.0.0.1', '/title/jw:78125-104253'))
    const badge = page.locator('.origins .origin[title="Prime Video"]')
    await expect(badge).toBeVisible()
    const host = country === 'CA' ? 'app.primevideo.com' : 'watch.amazon.co.uk'
    await expect(badge).toHaveAttribute('href', `https://${host}/detail?gti=amzn1.dv.gti.9ab600aa-6625-b547-cfc0-190e3ad8a27d`)
    await expect(badge).toHaveAttribute('target', '_blank')
    expect(await page.evaluate(() => (globalThis as { specPrimeCountry?: string }).specPrimeCountry)).toBe(country)
    await expect(page.locator('.episode .src').first()).toHaveAttribute('href', /^\/watch\/.+\/amazon:amzn1\.dv\.gti\./)
    await expect(page.locator('.episode a[href*="primevideo.com"], .episode a[href*="amazon.co.uk"]')).toHaveCount(0)
  }

  test('Prime Video uses Canada by default and plays inside Stub', async ({ page }) => primeOffer(page, 'CA'))

  test('Prime Video uses the UK when picked in Settings and plays inside Stub', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('stub.country', 'GB'))
    await primeOffer(page, 'GB')
  })
})

test('a Popular row is JustWatch\'s answer in its order, also on the way back Home over a full store', async ({ page }) => {
  const films = ['Backrooms', 'Obsession', 'The End of Oak Street', 'Practical Magic']
  await page.goto(at('127.0.0.1'))
  await expect.poll(() => titles(page, 'Popular movies')).toEqual(films)
  await row(page, 'Current season').click()
  await expect(page).toHaveURL(/\/search\?/)
  await page.goBack()
  await expect(cards(page, 'Popular movies').first()).toBeVisible()
  await page.waitForTimeout(8_000)
  expect(await titles(page, 'Popular movies')).toEqual(films)
})

test('visiting a lower-ranked season title then clicking the Stub logo still puts the top season title first', async ({ page }) => {
  const counted = (SEASONS.seasons[seasonKey(mediaSeasonNow())] ?? [])
    .filter((record): record is typeof record & { al: number, pp: number } => 'al' in record && Boolean(record.al) && 'pp' in record && typeof record.pp === 'number')
    .sort((a, b) => b.pp - a.pp)
  const top = counted[0]
  const lower = counted[4] ?? counted.at(-1)
  expect(top && lower && lower.pp < top.pp, 'the current bundled season has a top work and a lower-ranked one').toBeTruthy()
  await page.goto(at('anime.localhost', `/title/anilist:${lower!.al}`))
  await expect(page.getByRole('heading', { level: 1, name: lower!.t })).toBeVisible()
  await page.locator('header a.logo').click()
  await expect(page).toHaveURL(/\/$/)
  await expect(cards(page, 'Current season').first()).toBeVisible()
  await expect.poll(() => titles(page, 'Current season').then(list => list[0])).toBe(top!.t)
})

test('a title\'s address answers only on a site that keeps it', async ({ page }) => {
  const frieren = page.getByRole('heading', { level: 1, name: 'Frieren: Beyond Journey\'s End' })
  await page.goto(at('127.0.0.1', '/title/tmdb:209867-s1'))
  await expect(frieren, 'the control: stub keeps every title').toBeVisible()
  await page.goto(at('series.localhost', '/title/tmdb:93405-s1'))
  await expect(page.getByRole('heading', { level: 1, name: 'Squid Game' }), 'and series keeps a live-action show').toBeVisible()
  await page.goto(at('series.localhost', '/title/tmdb:209867-s1'))
  await expect(page.getByRole('textbox', { name: 'Search' }), 'the wait starts once series has drawn').toBeVisible()
  const settled = { timeout: 45_000 }
  await expect(page.getByText('404 No page found'), 'with every source answered, the wait ends').toBeVisible(settled)
  await expect(frieren).toHaveCount(0)
  await page.goto(at('series.localhost', '/media/tmdb:209867-s1'))
  await expect(page.locator('.modal').getByText('404 No page found'), 'and so does the modal\'s').toBeVisible(settled)
})

const siteLinks = (page: Page) => page.locator('header nav').getByRole('link')
const searchField = (page: Page) => page.getByRole('textbox', { name: 'Search', exact: true })
const searchButton = (page: Page) => page.getByRole('button', { name: 'Search', exact: true })
const linkList = (page: Page) => siteLinks(page).evaluateAll(links => links.map(link => [
  link.textContent, link.getAttribute('href'), link.getAttribute('aria-current'), getComputedStyle(link).color,
]))

test('the header links the four sites in order, marks the current one, and a link lands on that site', async ({ page }) => {
  const dim = 'rgba(255, 255, 255, 0.75)'
  const white = 'rgb(255, 255, 255)'
  await page.goto(at('movies.localhost'))
  await expect(siteLinks(page)).toHaveCount(6)
  expect(await linkList(page)).toEqual([
    ['Movies', at('movies.localhost'), 'page', white],
    ['Series', at('series.localhost'), null, dim],
    ['Anime', at('anime.localhost'), null, dim],
    ['Manga', at('stub.localhost', '/manga'), null, dim],
    ['Webtoons', at('stub.localhost', '/webtoons'), null, dim],
    ['All', at('stub.localhost'), null, dim],
  ])
  await siteLinks(page).getByText('Series', { exact: true }).click()
  await expect(page).toHaveURL(at('series.localhost'))
  await expect(row(page, 'Popular shows')).toBeVisible()
  await expect(siteLinks(page).getByText('Series', { exact: true })).toHaveAttribute('aria-current', 'page')
})

test('reading homes have separate shelves, scoped search, and a phone menu that keeps the active section', async ({ page }) => {
  await carouselArt(page)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto(at('anime.localhost', '/settings'))
  await siteLinks(page).getByText('Webtoons', { exact: true }).click()
  await expect(page).toHaveURL(at('stub.localhost', '/webtoons'))
  const home = async (trending: string, recent: string, popular: string) => {
    await expect(page.locator('[data-trending] .feature-name')).toHaveAttribute('aria-label', trending)
    await expect(page.locator('[data-trending] .arrow, [data-trending] .steps')).toHaveCount(0)
    await expect.poll(() => titles(page, 'Recently released')).toEqual([recent])
    await expect.poll(() => titles(page, 'Popular reads')).toEqual([popular])
    await expect(page.locator('.theater .information > .title')).toBeVisible()
    expect([trending, recent, popular]).toContain(await page.locator('.theater .information > .title').textContent())
    await expect(page.locator('.home-row h2.title')).toHaveText(['Trending', 'Recently released', 'Popular reads'])
    await expect(page.locator('.filters, .category-bar')).toHaveCount(0)
    expect(await scrolled(page)).toBe(0)
  }
  await home('Solo Leveling', 'New Webtoon', 'Omniscient Reader')
  const active = page.locator('header nav [aria-current="page"]')
  await expect(active).toHaveText('Webtoons')
  await searchField(page).fill('Omniscient')
  await expect(page).toHaveURL(/search\?q=Omniscient&category=WEBTOONS$/)
  await expect.poll(() => results(page)).toEqual(['Omniscient Reader'])
  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByRole('button', { name: 'Sites' }).click()
  await expect(siteMenu(page).locator('[aria-current="page"]')).toHaveText('Webtoons')
  await siteMenu(page).getByRole('link', { name: 'Manga', exact: true }).click()
  await expect(page).toHaveURL(at('stub.localhost', '/manga'))
  await home('Look Back', 'New Manga', 'Chainsaw Man')
  await row(page, 'Popular reads').getByRole('link').click()
  await expect(page).toHaveURL(at('stub.localhost', '/search?category=MANGA'))
  await expect.poll(() => results(page)).toEqual(['Chainsaw Man'])
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Manga')
  await expect(page.getByRole('combobox', { name: 'Season', exact: true })).toHaveCount(0)
  await expect(page.getByRole('combobox', { name: 'Status', exact: true })).toBeVisible()
  expect(await scrolled(page)).toBe(0)
  await page.setViewportSize({ width: 1440, height: 900 })
  await expect(active).toHaveText('Manga')
  await page.goBack()
  await expect(page).toHaveURL(at('stub.localhost', '/manga'))
  await page.goBack()
  await expect(active).toHaveText('Webtoons')
})

const setReadingRanking = async (page: Page, ids: number[], books?: 'waiting' | 'empty' | 'error') => {
  await page.evaluate(async ({ bookRanking, books }) => {
    const directory = await (await navigator.storage.getDirectory()).getDirectoryHandle('spec', { create: true })
    const file = await (await directory.getFileHandle('anilist.json', { create: true })).createWritable()
    await file.write(JSON.stringify({ season: [], bookRanking, books }))
    await file.close()
  }, { bookRanking: ids, books })
}

const openReadingRanking = async (page: Page, path: string, ids: number[]) => {
  await page.goto(at('stub.localhost', '/blank'))
  await setReadingRanking(page, ids)
  await page.goto(at('stub.localhost', path), { waitUntil: 'domcontentloaded' })
}

for (const [path, first, second] of [
  ['/manga', 'Look Back', 'Chainsaw Man'],
  ['/webtoons', 'Solo Leveling', 'Omniscient Reader'],
] as const) {
  test(`${path} reading home diagonal carousel opens a book and preserves the selected title`, async ({ page }) => {
    await carouselArt(page)
    // Alternating webtoons and manga. Each reading home keeps only its own three titles.
    await openReadingRanking(page, path, [105398, 136807, 119257, 105778, 900161, 900170])
    const home = at('stub.localhost', path)
    const shelf = page.locator('section[data-trending]')
    const title = shelf.locator('.feature-name')
    await expect(title).toHaveAttribute('aria-label', first)
    await expect(shelf.locator('.steps button')).toHaveCount(3)
    await shelf.locator('.angle.inner-right').click()
    await expect(title).toHaveAttribute('aria-label', second)
    await shelf.locator('a.more-info').click()
    await expect(page.locator('.modal h2.title')).toHaveText(second)
    await expect(page.locator('.modal .episode-list, .modal .player')).toHaveCount(0)
    await page.keyboard.press('Escape')
    await expect(page).toHaveURL(home)
    await expect(title).toHaveAttribute('aria-label', second)
    await shelf.locator('button.trending-list').click()
    const edit = page.locator('.modal .tracking-compact')
    await expect(edit.locator('select[name=compact-status] option[value=WATCHING]')).toHaveText('Reading')
    await expect(edit.locator('.row > .edit .word')).toHaveText('Chapters')
    await page.keyboard.press('Escape')
    await expect(page.locator('.modal')).toHaveCount(0)
    await expect(page).toHaveURL(home)
    await expect(title).toHaveAttribute('aria-label', second)
  })
}

test('a disabled Webtoons catalogue links to its source setting instead of reporting no matches', async ({ page }) => {
  await carouselArt(page)
  await page.goto(at('stub.localhost', '/blank'))
  await page.evaluate(() => localStorage.setItem('stub.sources.disabled', '["anilist"]'))
  await page.goto(at('stub.localhost', '/webtoons'))
  const settings = page.locator('a[href="/settings?source=anilist"]')
  await expect(settings).toBeVisible()
  await expect(settings).toContainText('AniList')
  await expect(page.getByText('No results found.', { exact: true })).toHaveCount(0)
  await expect(page.locator('.home-row h2, .theater, .category-bar')).toHaveCount(0)
  await settings.click()
  await expect(page).toHaveURL(at('stub.localhost', '/settings?source=anilist'))
  const source = page.getByRole('switch', { name: 'AniList source', exact: true })
  await expect(source).not.toBeChecked()
  await source.check()
  await page.goBack()
  await expect(page.locator('[data-trending] .feature-name')).toHaveAttribute('aria-label', 'Solo Leveling')
})

test('Webtoons keeps loading past five seconds and replaces the placeholder when the ranking arrives', async ({ page }) => {
  await carouselArt(page)
  await page.goto(at('stub.localhost', '/blank'))
  const ids = [105398, 119257, 900161]
  await setReadingRanking(page, ids, 'waiting')
  await page.goto(at('stub.localhost', '/webtoons'))
  await expect(page.locator('header nav [aria-current="page"]')).toHaveText('Webtoons')
  await page.waitForTimeout(5500)
  await expect(page.getByText('No results found.', { exact: true })).toHaveCount(0)
  await expect(page.locator('.reading-status[aria-busy="true"]')).toBeVisible()
  await setReadingRanking(page, ids)
  await expect(page.locator('[data-trending] .feature-name')).toHaveAttribute('aria-label', 'Solo Leveling')
  await expect.poll(() => titles(page, 'Recently released')).toEqual(['New Webtoon'])
  await expect.poll(() => titles(page, 'Popular reads')).toEqual(['Omniscient Reader'])
})

for (const answer of ['empty', 'error'] as const) {
  test(`Webtoons can recover from an ${answer} reply without reloading`, async ({ page }) => {
    await carouselArt(page)
    await page.goto(at('stub.localhost', '/blank'))
    const ids = [105398, 119257, 900161]
    await setReadingRanking(page, ids, answer)
    await page.goto(at('stub.localhost', '/webtoons'))
    const retry = page.getByRole('button', { name: 'Retry', exact: true })
    await expect(retry).toBeVisible({ timeout: 12_000 })
    await setReadingRanking(page, ids)
    await retry.click()
    await expect(page.locator('[data-trending] .feature-name')).toHaveAttribute('aria-label', 'Solo Leveling')
    await expect(retry).toHaveCount(0)
  })
}

test('a Webtoons heading opens the full ranking, including titles without wide artwork', async ({ page }) => {
  await carouselArt(page)
  await page.route(/s4\.anilist\.co\/.*\/banner\/105398-/, route => route.abort())
  await openReadingRanking(page, '/webtoons', [105398, 136807, 119257, 900161])
  await expect(page.locator('[data-trending] .feature-name')).toHaveAttribute('aria-label', 'Omniscient Reader')
  await setReadingRanking(page, [], 'error')
  await page.locator('[data-trending] h2 a').click({ timeout: 12_000 })
  await expect(page).toHaveURL(at('stub.localhost', '/search?category=WEBTOONS&sort=TRENDING'))
  await expect.poll(() => results(page), { timeout: 10_000 }).toEqual(['Solo Leveling', 'Omniscient Reader', 'Spec Two Readers'])
})

test('a direct Trending link can retry an unavailable ranking without losing its filters', async ({ page }) => {
  await page.goto(at('stub.localhost', '/blank'))
  await setReadingRanking(page, [], 'error')
  const url = at('stub.localhost', '/search?category=WEBTOONS&sort=TRENDING')
  await page.goto(url)
  const retry = page.getByRole('button', { name: 'Retry', exact: true })
  await expect(retry).toBeVisible({ timeout: 12_000 })
  await setReadingRanking(page, [105398, 136807, 119257])
  await retry.click()
  await expect.poll(() => results(page)).toEqual(['Solo Leveling', 'Omniscient Reader'])
  await expect(page).toHaveURL(url)
  await expect(retry).toHaveCount(0)
})

test('stub.localhost marks All as the current site', async ({ page }) => {
  await page.goto(at('stub.localhost'))
  await expect(page.locator('header nav [aria-current="page"]')).toHaveText('All')
  await expect(page.locator('header nav [aria-current]')).toHaveCount(1)
})

test('any other host has no site links', async ({ page }) => {
  await page.goto(at('anime.localhost'))
  await expect(siteLinks(page), 'the control: a site\'s own host has them').toHaveCount(6)
  await page.goto(at('127.0.0.1'))
  await expect(page.getByRole('textbox', { name: 'Search' })).toBeVisible()
  await expect(siteLinks(page)).toHaveCount(0)
})

test('a site link brings this device\'s own sources to the next site with no notice, where a new link raises one', async ({ page }) => {
  const SOURCE = 'npm:@spec/anime-source'
  await page.addInitScript(source => {
    if (location.hostname.startsWith('anime.')) localStorage.setItem('stub-enabled-plugins', JSON.stringify([source]))
    // FKN keeps one install record for every site of an app
    else localStorage.setItem('spec.held', JSON.stringify([source]))
  }, SOURCE)
  const noticed = page.getByRole('status').filter({ has: page.getByRole('button', { name: 'OK' }) })

  await page.goto(at('anime.localhost'))
  await siteLinks(page).getByText('Movies', { exact: true }).click()
  await expect(page).toHaveURL(at('movies.localhost', `/?plugins=${SOURCE}`))
  await page.waitForFunction(source => localStorage.getItem('stub-enabled-plugins')?.includes(source), SOURCE)
  await page.waitForTimeout(800)
  await expect(noticed).toHaveCount(0)

  // the control: the same site, with a source FKN does not hold
  await page.goto(at('movies.localhost', '/?plugins=npm:@spec/source-family'))
  await expect(noticed).toContainText('Source enabled: Spec Releases, Spec Batches, Spec Archive')
})

test('a site link carries this device\'s own sources to the next site, never the FKN account\'s', async ({ page }) => {
  await page.addInitScript(() => {
    if (!location.hostname.startsWith('anime.')) return
    localStorage.setItem('stub-enabled-plugins', '["https:source.test"]')
    localStorage.setItem('stub-account-plugins', '["npm:@banou/on-the-account"]')
  })
  await page.goto(at('anime.localhost'))
  await expect(siteLinks(page).getByText('Movies', { exact: true }))
    .toHaveAttribute('href', `${at('movies.localhost')}?plugins=https:source.test`)
})

// a tab a link opens has none of it, and would keep it as a link's source
test('a click in this tab carries a source FKN holds for this tab alone to the next page and site, and a link\'s href names none of it', async ({ page }) => {
  const SOURCE = 'npm:@spec/anime-source'
  await page.addInitScript(source => sessionStorage.setItem('spec.temporary', JSON.stringify([source])), SOURCE)
  await page.goto(at('anime.localhost', `/?plugins=${SOURCE}`))
  // a page of the app's own, so the header draws again once FKN's list has answered
  await page.locator('footer').getByRole('link', { name: 'Legal', exact: true }).click()
  await expect(page).toHaveURL(at('anime.localhost', `/legal?plugins=${SOURCE}`))
  await expect(page.locator('footer').getByRole('link', { name: 'Legal', exact: true })).toHaveAttribute('href', '/legal')
  const movies = siteLinks(page).getByText('Movies', { exact: true })
  await expect(movies).toHaveAttribute('href', at('movies.localhost'))

  await movies.click()
  await expect(page).toHaveURL(at('movies.localhost', `/?plugins=${SOURCE}`))
  expect(await page.evaluate(() => localStorage.getItem('stub-enabled-plugins'))).toBeNull()
})

test('from 1240 px the site links sit beside the wordmark, and the search stays centred where both ends fit', async ({ page }) => {
  const searchBox = async (host: string) => {
    await page.goto(at(host))
    await expect(page.getByRole('textbox', { name: 'Search' })).toBeVisible()
    return (await page.getByRole('textbox', { name: 'Search' }).boundingBox())!
  }
  for (const width of [1220, 1239, 1240, 1265, 1266, 1280, 1920]) {
    await page.setViewportSize({ width, height: 800 })
    const plain = await searchBox('127.0.0.1')
    const search = await searchBox('series.localhost')
    expect((await page.locator('header').boundingBox())!.height, `${width}`).toBe(60)
    if (width < 1240) await expect(siteLinks(page).first(), `${width}: in the wordmark's menu`).toBeHidden()
    else await expect(siteLinks(page).first(), `${width}: beside the wordmark`).toBeVisible()
    const all = width < 1240 ? (await page.locator('header .start').boundingBox())! : (await siteLinks(page).last().boundingBox())!
    expect(all.x + all.width, `${width}`).toBeLessThanOrEqual(search.x)
    expect(search.width, `${width}`).toBeGreaterThanOrEqual(300)
    // The plain host has both My list and Calendar. At 1280 the names can move its field off centre, unlike
    // the series site's. At 1920 both have enough room to leave the search in the middle.
    if (width >= 1280) {
      expect(search.width).toBe(plain.width)
      expect(Math.abs(search.x + search.width / 2 - width / 2)).toBeLessThanOrEqual(1)
    }
    if (width === 1920) expect(search).toEqual(plain)
  }
})

test('the header names all, then Watch party, then no buttons as the row fills, and names them again as it clears', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto(at('stub.localhost', '/settings'))
  const header = page.locator('header')
  const party = header.getByRole('button', { name: 'Watch party', exact: true })
  const list = header.getByRole('link', { name: 'My list', exact: true })
  const settings = header.getByRole('link', { name: 'Settings', exact: true })
  const calendar = header.getByRole('link', { name: 'Calendar', exact: true })
  await expect(header).toHaveAttribute('data-named', 'all')
  await page.evaluate(() => document.fonts.ready)
  for (const button of [party, list, settings]) {
    const label = button.locator('.label')
    await expect(label).toHaveCSS('color', 'rgb(255, 255, 255)')
    const shadow = await label.evaluate(node => getComputedStyle(node).textShadow)
    expect(shadow.match(/rgba\(0, 0, 0, 0\.8\)/g)).toHaveLength(4)
    expect((await label.boundingBox())!.width).toBeGreaterThan(20)
    expect((await button.boundingBox())!.height).toBe(40)
  }
  await expect(calendar).toHaveText('')
  expect((await calendar.boundingBox())!.width).toBe(40)
  await party.focus()
  for (const button of [list, calendar, settings]) {
    await page.keyboard.press('Tab')
    await expect(button).toBeFocused()
    await expect(button).toHaveCSS('outline-style', 'solid')
  }

  // Grow the account in place, without a resize. A test width chosen from the space actually left makes this
  // independent of the font the runner uses. The second change is a party state with a much longer name.
  await header.evaluate(element => {
    const end = element.querySelector<HTMLElement>('.actions > :last-child')!
    const width = (selector: string) => element.querySelector(selector)!.getBoundingClientRect().width
    const room = element.clientWidth - width('.start') - width('.actions') - 300
    end.style.width = `${end.getBoundingClientRect().width + room}px`
  })
  await expect(header).toHaveAttribute('data-named', 'party')
  await expect(list.locator('.label')).toBeHidden()
  await expect(settings.locator('.label')).toBeHidden()
  expect((await party.locator('.label').boundingBox())!.width).toBeGreaterThan(20)
  const name = header.locator('.actions > button .label')
  await name.evaluate(label => { label.textContent = 'Party failed '.repeat(5) })
  await expect(header).toHaveAttribute('data-named', 'icons')
  await expect(name).toHaveCSS('clip-path', 'inset(50%)')
  expect((await searchField(page).boundingBox())!.width).toBeGreaterThanOrEqual(300)
  await name.evaluate(label => { label.textContent = 'Watch party' })
  await expect(header).toHaveAttribute('data-named', 'party')
  await header.evaluate(element => { element.querySelector<HTMLElement>('.actions > :last-child')!.style.width = '150px' })
  await expect(header).toHaveAttribute('data-named', 'all')
  await page.setViewportSize({ width: 1024, height: 800 })
  await expect(name).toHaveCSS('clip-path', 'inset(50%)')
  await expect(list.locator('.label')).toBeHidden()
  await expect(calendar).toBeVisible()
  await page.setViewportSize({ width: 1440, height: 900 })
  await expect(header).toHaveAttribute('data-named', 'all')
  await expect(settings).toBeFocused()
})

test('making the Czech header wider never takes away a button name that already fit', async ({ page }) => {
  await page.addInitScript(key => localStorage.setItem(key, 'cs'), LANGUAGE_KEY)
  await page.setViewportSize({ width: 1366, height: 800 })
  await page.goto(at('stub.localhost', '/settings'))
  await expect(page.locator('html')).toHaveAttribute('lang', 'cs')
  const names = page.locator('header .actions .label')
  await expect(names).toHaveCount(3)
  await page.evaluate(() => document.fonts.ready)
  for (const width of [1366, 1379, 1380, 1384, 1387, 1400, 1440]) {
    await page.setViewportSize({ width, height: 800 })
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    const widths = await names.evaluateAll(labels => labels.map(label => label.getBoundingClientRect().width))
    expect(Math.min(...widths), `${width}: every name still shows`).toBeGreaterThan(1)
  }
})

// The header fits its row to a new width in a ResizeObserver, and the wordmark takes its menu on a media query's change,
// both in the first frame at that width, before it is painted. A read straight after setViewportSize came before that
// frame in 37 to 40 reads of 40 (Chromium 148 and Google Chrome 158, Linux, 2026-12-18), so these read after it
const resize = async (page: Page, width: number) => {
  await page.setViewportSize({ width, height: 800 })
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
}

// A wider font than any a viewer gets: the rig draws Montserrat (tests/montserrat.ts), and this spacing widens its words
// past a fallback's, DejaVu Sans being the widest measured (the wordmark about 49 px at 360 against 46, 2026-11-01).
const WIDER_FONT = 'header { letter-spacing: 0.06em } header .logo { letter-spacing: 0.12em !important }'

test('the wider Menu button leaves Search clear when history controls appear on a phone', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('stub.navigation.buttons', 'on'))
  await page.goto(at('127.0.0.1', '/settings#appearance'))
  await expect(page.locator('header .history')).toBeVisible()
  for (const dir of ['ltr', 'rtl']) {
    await page.evaluate(value => { document.documentElement.dir = value }, dir)
    for (const width of [389, 390, 396, 400, 408, 430]) {
      await resize(page, width)
      await expect(page.locator('header .menu-button')).toBeVisible()
      await expect(page.locator('header .history')).toHaveCount(width < 390 ? 0 : 1)
      const start = (await page.locator('header .start').boundingBox())!
      const button = (await searchButton(page).boundingBox())!
      const gap = dir === 'rtl' ? start.x - button.x - button.width : button.x - start.x - start.width
      expect(gap, `${dir} at ${width}px`).toBeGreaterThanOrEqual(4)
    }
    await resize(page, 390)
    await searchButton(page).click()
    await expect(searchField(page)).toBeFocused()
    await page.keyboard.press('Escape')
  }
})

test('the header keeps its floors in a wider font, on every site', async ({ page }) => {
  for (const host of ['stub.localhost', 'anime.localhost', 'series.localhost', 'movies.localhost', '127.0.0.1']) {
    await page.setViewportSize({ width: 1024, height: 800 })
    await page.goto(at(host, '/settings'))
    await expect(searchField(page)).toBeVisible()
    await page.addStyleTag({ content: WIDER_FONT })
    for (const width of [1024, 1219, 1220, 1239, 1240, 1265, 1266, 1280, 1440]) {
      await resize(page, width)
      const [start, search, actions] = await Promise.all([page.locator('header .start'), searchField(page), page.locator('header .actions')].map(async box => (await box.boundingBox())!))
      expect(search!.width, `${host} at ${width}: the search's floor`).toBeGreaterThanOrEqual(300)
      expect(start!.x + start!.width, `${host} at ${width}`).toBeLessThanOrEqual(search!.x)
      expect(search!.x + search!.width, `${host} at ${width}`).toBeLessThanOrEqual(actions!.x)
      expect(await page.evaluate(() => document.documentElement.scrollWidth), `${host} at ${width}: no sideways scroll`).toBeLessThanOrEqual(width)
    }
    for (const width of [360, 375, 379, 380, 381, 479]) {
      await resize(page, width)
      await expect(searchButton(page), `${host} at ${width}`).toBeVisible()
      // polled, since the icon buttons ease to their phone size
      await expect.poll(async () => {
        const start = (await page.locator('header .start').boundingBox())!
        const button = (await searchButton(page).boundingBox())!
        return button.x - (start.x + start.width)
      }, `${host} at ${width}: room between the wordmark and the button`).toBeGreaterThanOrEqual(12)
      expect(await page.evaluate(() => document.documentElement.scrollWidth), `${host} at ${width}: no sideways scroll`).toBeLessThanOrEqual(width)
    }
  }
})

// HOR-1026 (stub in the viewer's language): the site links run longest in Russian and the pseudo-language, and so does
// the stub host's placeholder, so every catalogue is read where the links show and where they leave
test('the header keeps its floors in every language, in a wider font, from 1024 px', async ({ page }) => {
  test.setTimeout(600_000)
  const problems: string[] = []
  for (const language of ['en', ...Object.keys(catalogues()), PSEUDO]) {
    await page.addInitScript(([key, value]) => localStorage.setItem(key!, value!), [LANGUAGE_KEY, language])
    await page.setViewportSize({ width: 1440, height: 800 })
    await page.goto(at('stub.localhost', '/settings'))
    await expect(page.locator('html')).toHaveAttribute('lang', language)
    await expect(page.locator('header form input:not([type="file"])')).toBeVisible()
    await page.addStyleTag({ content: WIDER_FONT })
    for (const width of [1024, 1219, 1220, 1239, 1240, 1265, 1266, 1359, 1360, 1379, 1380, 1439, 1440]) {
      await resize(page, width)
      // the placeholder measured as the language test below measures one
      const row = await page.evaluate(() => {
        const box = (selector: string) => document.querySelector(selector)!.getBoundingClientRect()
        const input = document.querySelector<HTMLInputElement>('header form input:not([type="file"])')!
        const style = getComputedStyle(input)
        const pen = document.createElement('canvas').getContext('2d')!
        pen.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`
        const search = input.getBoundingClientRect()
        const [start, actions] = [box('header .start'), box('header .actions')]
        return {
          links: document.querySelector('header nav.sites a')!.getBoundingClientRect().width > 0,
          width: search.width,
          // along the row as it reads: the wordmark first, the search, then the buttons
          overlaps: style.direction === 'rtl'
            ? start.left < search.right || search.left < actions.right
            : start.right > search.left || search.right > actions.left,
          spare: input.offsetWidth - parseFloat(style.borderLeftWidth) - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) - parseFloat(style.borderRightWidth)
            - pen.measureText(input.placeholder).width,
          scroll: document.documentElement.scrollWidth,
        }
      })
      const where = `${language} at ${width}`
      if (row.links !== width >= 1240) problems.push(`${where}: the site links ${row.links ? 'show' : 'are hidden'}`)
      if (row.width < 300) problems.push(`${where}: the search is ${Math.round(row.width)} px`)
      if (row.spare < -0.5) problems.push(`${where}: the placeholder runs ${Math.round(-row.spare)} px past its box`)
      if (row.overlaps) problems.push(`${where}: the search overlaps its neighbours`)
      if (row.scroll > width) problems.push(`${where}: the page scrolls sideways`)
    }
  }
  expect(problems).toEqual([])
})

test('the home page\'s category tabs wrap in a wider font, where they would scroll the page sideways', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 })
  await page.goto(at('stub.localhost'))
  await expect(tab(page, 'Movies')).toBeVisible()
  await page.addStyleTag({ content: '.tab { letter-spacing: 0.6em }' })
  // the tabs ease to it
  await expect(tab(page, 'Movies')).toHaveCSS('letter-spacing', '8.4px')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360)
  await expect(tab(page, 'Movies'), 'the control: the wider row reached past the page').toBeInViewport({ ratio: 1 })
})

test('below 1240 px the bar is one row with no visible site links', async ({ page }) => {
  for (const [width, height] of [[1239, 800], [1219, 800], [1024, 800], [844, 390], [390, 844]] as const) {
    await page.setViewportSize({ width, height })
    await page.goto(at('127.0.0.1'))
    const plain = (await page.locator('header').boundingBox())!.height
    await page.goto(at('movies.localhost'))
    const searchControl = width < 480 ? searchButton(page) : searchField(page)
    await expect(searchControl).toBeVisible()
    await expect(siteLinks(page).first(), `${width}`).toBeHidden()
    const header = (await page.locator('header').boundingBox())!
    const search = (await searchControl.boundingBox())!
    const logo = (await page.locator('header .logo').boundingBox())!
    expect(header.height, `${width}`).toBe(plain)
    if (width === 390) expect(header.height).toBe(64)
    expect(search.y, `${width}`).toBeLessThan(logo.y + logo.height)
    expect(search.y + search.height, `${width}`).toBeGreaterThan(logo.y)
    expect(await page.evaluate(() => document.documentElement.scrollWidth), `${width}`).toBeLessThanOrEqual(width)
  }
})

const wordmark = (page: Page) => page.locator('header').getByRole('link', { name: 'stub', exact: true })

// STUB-357 (stub's logo at the left of its title) and STUB-429 (icon alone on mobile)
test('the wordmark is stub\'s icon then its word on desktop and its icon alone at 768 px and below, at the word\'s left in Arabic too', async ({ page }) => {
  for (const language of ['en', 'ar']) {
    await page.addInitScript(([key, value]) => localStorage.setItem(key!, value!), [LANGUAGE_KEY, language])
    await page.goto(at('stub.localhost', '/settings'))
    await expect(page.locator('html')).toHaveAttribute('lang', language)
    for (const width of [1440, 900, 769, 768, 410, 390, 375]) {
      await page.setViewportSize({ width, height: 800 })
      const [icon, word] = [wordmark(page).locator('svg'), wordmark(page).getByText('stub', { exact: true })]
      await expect(icon, `${language} at ${width}`).toBeVisible()
      if (width > 768) {
        await expect(word, `${language} at ${width}`).toHaveCSS('clip-path', 'none')
        const [left, right] = [(await icon.boundingBox())!, (await word.boundingBox())!]
        expect(left.x + left.width, `${language} at ${width}: the icon at the word's left`).toBeLessThanOrEqual(right.x)
        expect(left.y < right.y + right.height && right.y < left.y + left.height, `${language} at ${width}: on the word's line`).toBe(true)
      } else {
        await expect(word, `${language} at ${width}`).toHaveCSS('clip-path', 'inset(50%)')
      }
    }
  }
})

// STUB-347 and STUB-429: on mobile (768 px and below) the wordmark shows stub's icon alone
test('the wordmark keeps its word above 768 px, then is its icon alone on mobile, a 24 px link named stub, clear of the search control down to 320 px', async ({ page }) => {
  for (const host of ['stub.localhost', 'anime.localhost', 'series.localhost', 'movies.localhost', '127.0.0.1']) {
    await page.setViewportSize({ width: 769, height: 800 })
    await page.goto(at(host, '/settings'))
    await expect(searchField(page), host).toBeVisible()
    await page.addStyleTag({ content: WIDER_FONT })
    for (const width of [769, 768, 480, 409, 390, 375, 374, 360, 350, 349, 320]) {
      await resize(page, width)
      const where = `${host} at ${width}`
      const showsWord = width > 768
      await expect(wordmark(page).locator('svg'), where).toBeVisible()
      await expect(wordmark(page).getByText('stub', { exact: true }), `${where}: the word ${showsWord ? 'shows' : 'is hidden'}`)
        .toHaveCSS('clip-path', showsWord ? 'none' : 'inset(50%)')
      if (!showsWord) expect((await wordmark(page).boundingBox())!.width, `${where}: a 24 px target`).toBeGreaterThanOrEqual(24)
      if (width < 480) {
        await expect.poll(async () => {
          const start = (await page.locator('header .start').boundingBox())!
          const button = (await searchButton(page).boundingBox())!
          return button.x - (start.x + start.width)
        }, `${where}: room between the wordmark and the button`).toBeGreaterThanOrEqual(4)
      } else {
        const start = (await page.locator('header .start').boundingBox())!
        const field = (await searchField(page).boundingBox())!
        expect(start.x + start.width, `${where}: clear of the search field`).toBeLessThanOrEqual(field.x)
      }
      const actions = (await page.locator('header .actions').boundingBox())!
      expect(actions.x + actions.width, `${where}: the account in view`).toBeLessThanOrEqual(width)
      expect(await page.evaluate(() => document.documentElement.scrollWidth), `${where}: no sideways scroll`).toBeLessThanOrEqual(width)
    }
  }
})

test('the wordmark stands without an FKN mark or popup on every site', async ({ page }) => {
  for (const [host, width, height] of [
    ['stub.localhost', 1920, 1080],
    ['anime.localhost', 1440, 900],
    ['series.localhost', 1280, 900],
    ['movies.localhost', 1440, 900],
    ['movies.localhost', 1024, 800],
    ['movies.localhost', 769, 800],
    ['127.0.0.1', 769, 800],
    ['movies.localhost', 768, 844],
    ['movies.localhost', 410, 844],
    ['movies.localhost', 390, 844],
    ['127.0.0.1', 768, 844],
    ['127.0.0.1', 390, 844],
    ['127.0.0.1', 360, 800],
  ] as const) {
    await page.setViewportSize({ width, height })
    await page.goto(at(host))
    await expect(width < 480 ? searchButton(page) : searchField(page), `${width}: the control, the row is drawn`).toBeVisible()
    const { start, search } = await page.evaluate(() => ({
      start: document.querySelector('header .start')!.getBoundingClientRect().right,
      search: [...document.querySelectorAll('header .search, header .search-toggle')]
        .map(element => element.getBoundingClientRect()).find(box => box.width > 0)!.left,
    }))
    expect(start, `${width}: clear of the search`).toBeLessThanOrEqual(search)
    expect(await page.evaluate(() => document.documentElement.scrollWidth), `${width}`).toBeLessThanOrEqual(width)
    await expect(page.locator('header .powered')).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Powered by FKN' })).toHaveCount(0)
    await expect(page.getByRole('group', { name: 'Powered by FKN' })).toHaveCount(0)
  }
})

// The folded handle may overlap the field. It must neither add space above the controls nor take
// their normal spacing away. Only a docked toolbar moves the header.
test('the folded FKN pill leaves the header centred, a docked toolbar still reserves its strip', async ({ page }) => {
  for (const width of [1920, 1280, 769, 768, 620, 480, 479, 390]) {
    await page.setViewportSize({ width, height: 844 })
    await page.goto(at('stub.localhost', '/settings'))
    await expect(page.getByRole('heading', { name: 'Settings', exact: true })).toBeVisible()
    const header = page.locator('header')
    const actions = header.locator('.actions')
    const row = (await header.boundingBox())!
    const atRest = (await actions.boundingBox())!
    if (width > 768) expect(atRest.y).toBe(10)
    else expect(atRest.y).toBeGreaterThan(0)
    const field = searchField(page)
    const before = width >= 480 ? await field.boundingBox() : null
    const handle = await page.evaluate(() => {
      const phone = innerWidth <= 620
      const height = phone ? 24 : 16
      document.documentElement.style.setProperty('--fkn-cover-height', height + 'px')
      const pill = document.createElement('button')
      pill.id = 'folded-handle'
      pill.style.cssText = `position:fixed;inset-block-start:0;inset-inline-start:50%;transform:translateX(-50%);width:${phone ? 56 : 44}px;height:${height}px;z-index:2147483647`
      document.body.appendChild(pill)
      return pill.getBoundingClientRect().toJSON()
    })
    expect(await header.boundingBox()).toEqual(row)
    expect(await actions.boundingBox(), `${width}: the buttons keep their normal spacing`).toEqual(atRest)
    if (width < 480) await searchButton(page).click()
    const box = (await field.boundingBox())!
    if (width >= 480) expect(box, `${width}: the field does not move`).toEqual(before)
    expect(box.y, `${width}: space above search`).toBeGreaterThan(0)
    expect(box.y + box.height / 2, `${width}: search stays centred`).toBeCloseTo(row.y + row.height / 2, 0)
    // The narrow inline layout fits search between unequal side columns. On wide screens
    // and with phone search expanded, the field spans the centre under the handle.
    if (width >= 1280 || width < 480) {
      expect(box.y, `${width}: folded handle overlaps the top of search`).toBeLessThan(handle.bottom)
      expect(box.x).toBeLessThan(handle.left)
      expect(box.x + box.width).toBeGreaterThan(handle.right)
    }
    await field.click({ position: { x: 12, y: box.height / 2 } })
    await expect(field).toBeFocused()
    await page.keyboard.type('art')
    await expect(field).toHaveValue('art')
    await page.evaluate(() => {
      document.querySelector('#folded-handle')!.remove()
      const { style } = document.documentElement
      style.removeProperty('--fkn-cover-height')
      style.setProperty('--fkn-inset-top', '48px')
      style.setProperty('margin-top', '48px', 'important')
    })
    expect((await header.boundingBox())!.y).toBe(48)
    expect((await field.boundingBox())!.y).toBeGreaterThan(48)
  }
})

const siteMenu = (page: Page) => page.getByRole('menu')
const pressWordmark = async (page: Page) => {
  const logo = (await page.locator('header .logo').boundingBox())!
  await page.mouse.move(logo.x + logo.width / 2, logo.y + logo.height / 2)
  await page.mouse.down()
}
const longPress = async (page: Page) => {
  await pressWordmark(page)
  await expect(siteMenu(page)).toBeVisible()
  await page.mouse.up()
}

test('a long press on the wordmark opens the four sites as a menu, with the viewer\'s sources', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('stub-enabled-plugins', '["https:source.test"]'))
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(at('movies.localhost', '/settings'))
  await expect(page.locator('header .logo')).toHaveCSS('user-select', 'none')
  await longPress(page)
  const sources = '?plugins=https:source.test'
  await expect(siteMenu(page).getByRole('link')).toHaveCount(6)
  expect(await siteMenu(page).getByRole('link').evaluateAll(links => links.map(link => [
    link.textContent, link.getAttribute('href'), link.getAttribute('aria-current'), getComputedStyle(link).color,
  ]))).toEqual([
    ['Movies', `${at('movies.localhost')}${sources}`, 'page', 'rgb(255, 255, 255)'],
    ['Series', `${at('series.localhost')}${sources}`, null, 'rgba(255, 255, 255, 0.7)'],
    ['Anime', `${at('anime.localhost')}${sources}`, null, 'rgba(255, 255, 255, 0.7)'],
    ['Manga', at('stub.localhost', '/manga?plugins=https:source.test'), null, 'rgba(255, 255, 255, 0.7)'],
    ['Webtoons', at('stub.localhost', '/webtoons?plugins=https:source.test'), null, 'rgba(255, 255, 255, 0.7)'],
    ['All', `${at('stub.localhost')}${sources}`, null, 'rgba(255, 255, 255, 0.7)'],
  ])
  await expect(page, 'the press that opened it does not also go home').toHaveURL(/\/settings/)
  // Control-click opens the context menu on macOS. Follow the link in another tab on every platform.
  const tab = page.context().waitForEvent('page')
  await siteMenu(page).getByRole('link', { name: 'Series' }).click({ modifiers: ['ControlOrMeta'] })
  const series = await tab
  await expect(series).toHaveURL(`${at('series.localhost')}${sources}`)
  await series.close()
  await expect(siteMenu(page), 'a pick closes it').toHaveCount(0)
  await expect(page).toHaveURL(/\/settings/)
  await longPress(page)
  await page.keyboard.press('Escape')
  await expect(siteMenu(page), 'Escape closes it').toHaveCount(0)
  await longPress(page)
  await page.getByRole('heading', { name: 'Settings' }).click()
  await expect(siteMenu(page), 'and a click outside closes it').toHaveCount(0)
})

test('on a desktop a right click on the wordmark leaves the browser its own menu, and a left click still goes home', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto(at('movies.localhost', '/settings'))
  // the page's own listener runs after the wordmark's, so it reads what the wordmark did with the event
  await page.evaluate(() => document.addEventListener('contextmenu', event => { (window as unknown as { kept: boolean }).kept = !event.defaultPrevented }))
  await page.locator('header .logo').click({ button: 'right' })
  await expect.poll(() => page.evaluate(() => (window as unknown as { kept?: boolean }).kept)).toBe(true)
  await page.waitForTimeout(800)
  await expect(siteMenu(page)).toHaveCount(0)
  await page.locator('header .logo').click()
  await expect(page).toHaveURL(at('movies.localhost'))
  await expect(row(page, 'Popular movies')).toBeVisible()
  await expect(siteMenu(page)).toHaveCount(0)
})

test('a short tap on the wordmark still goes home', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(at('movies.localhost', '/settings'))
  await longPress(page)
  await expect(siteMenu(page), 'the control: a long press opens the menu').toBeVisible()
  await page.keyboard.press('Escape')
  await page.locator('header .logo').click()
  await expect(page).toHaveURL(at('movies.localhost'))
  await expect(row(page, 'Popular movies')).toBeVisible()
  await page.waitForTimeout(800)
  await expect(siteMenu(page), 'the tap\'s own timer is cleared').toHaveCount(0)
})

test('a menu closed while its long press is still held stays closed on the release', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(at('movies.localhost', '/settings'))
  await pressWordmark(page)
  await expect(siteMenu(page)).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(siteMenu(page)).toHaveCount(0)
  await page.mouse.up()
  await page.evaluate(() => new Promise(requestAnimationFrame))
  await expect(siteMenu(page)).toHaveCount(0)
})

test('a press that leaves the wordmark early opens nothing, and one released off it leaves Enter going home', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(at('movies.localhost', '/settings'))
  await pressWordmark(page)
  await page.mouse.move(200, 600)
  await page.waitForTimeout(800)
  await page.mouse.up()
  await expect(siteMenu(page)).toHaveCount(0)
  await pressWordmark(page)
  await expect(siteMenu(page)).toBeVisible()
  await page.mouse.move(200, 600)
  await page.mouse.up()
  await expect(siteMenu(page), 'the control: a long press opens the menu').toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.locator('header .logo')).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(at('movies.localhost'))
})

// the page stays busy 900 ms from the press, so Chrome handles the mouse release, its input, before the press's
// timer, and handles it at the same time whether it came at 50 ms or 600 ms
const busyPress = async (page: Page, hold: number) => {
  await pressWordmark(page)
  await page.evaluate(() => setTimeout(() => { for (const end = performance.now() + 900; performance.now() < end;); }))
  await page.waitForTimeout(hold)
  await page.mouse.up()
}

test('on a busy page a long press opens the menu on release, and a short tap still goes home', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(at('movies.localhost', '/settings'))
  await expect(page.locator('header .logo')).toBeVisible()
  await busyPress(page, 600)
  await expect(siteMenu(page)).toBeVisible()
  await expect(page).toHaveURL(/\/settings/)
  await page.keyboard.press('Escape')
  await busyPress(page, 50)
  await expect(page).toHaveURL(at('movies.localhost'))
  await expect(siteMenu(page)).toHaveCount(0)
})

test.describe('on a touch screen', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true })
  test.skip(({ browserName }) => browserName !== 'chromium')

  // page.touchscreen has only a whole tap, so the touch goes through Chrome's own input. Its release comes once the
  // press's timer has opened the menu, stamped 50 ms after the press: the order Chrome can give a short tap on a
  // busy page, from one tap in four to none in sixty four depending on load
  test('a short tap whose release comes after its timer, as on a busy page, closes the menu and goes home', async ({ page }) => {
    await page.goto(at('movies.localhost', '/settings'))
    const logo = (await page.locator('header .logo').boundingBox())!
    const touch = await page.context().newCDPSession(page)
    const pressed = Date.now() / 1000
    await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: logo.x + logo.width / 2, y: logo.y + logo.height / 2 }], timestamp: pressed })
    await siteMenu(page).waitFor()
    await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [], timestamp: pressed + 0.05 })
    await expect(page).toHaveURL(at('movies.localhost'))
    await expect(siteMenu(page)).toHaveCount(0)
  })
})

const sitesArrow = (page: Page) => page.getByRole('button', { name: 'Sites' })

test('below 1240 px an arrow before the wordmark opens and closes the site menu with a tap', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(at('movies.localhost', '/settings'))
  const arrow = (await sitesArrow(page).boundingBox())!
  const logo = (await page.locator('header .logo').boundingBox())!
  expect(arrow.x + arrow.width, 'it sits before the wordmark').toBeLessThanOrEqual(logo.x)
  await sitesArrow(page).click()
  await expect(siteMenu(page).getByRole('link')).toHaveText(['Movies', 'Series', 'Anime', 'Manga', 'Webtoons', 'All'])
  await expect(siteMenu(page).getByRole('link', { name: 'Movies' })).toHaveAttribute('aria-current', 'page')
  await expect(sitesArrow(page)).toHaveAttribute('aria-expanded', 'true')
  await expect(page).toHaveURL(/\/settings/)
  await sitesArrow(page).click()
  await expect(siteMenu(page), 'a second tap closes it').toHaveCount(0)
  await sitesArrow(page).click()
  await expect(siteMenu(page)).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(siteMenu(page)).toHaveCount(0)
  await expect(sitesArrow(page), 'focus goes back to the arrow that opened it').toBeFocused()
})

test('the arrow shows only where the links are hidden, and only on the four sites', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(at('movies.localhost'))
  await expect(sitesArrow(page), 'the control: a phone on a site shows it').toBeVisible()
  await page.setViewportSize({ width: 1280, height: 800 })
  await expect(siteLinks(page).first()).toBeVisible()
  await expect(sitesArrow(page), 'a desktop has the links inline instead').toBeHidden()
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(at('127.0.0.1'))
  await expect(searchButton(page)).toBeVisible()
  await expect(sitesArrow(page)).toHaveCount(0)
})

test('any other host opens no menu on a long press', async ({ page }) => {
  await page.goto(at('anime.localhost'))
  await longPress(page)
  await expect(siteMenu(page), 'the control: a site\'s own host opens it').toBeVisible()
  await page.goto(at('127.0.0.1'))
  await expect(page.getByRole('textbox', { name: 'Search' })).toBeVisible()
  await expect(page.locator('header .logo')).not.toHaveCSS('user-select', 'none')
  await pressWordmark(page)
  await page.waitForTimeout(600)
  await page.mouse.up()
  await page.waitForTimeout(500)
  await expect(siteMenu(page)).toHaveCount(0)
})

test('below 480 px the search waits behind a button, and opens focused over the whole row', async ({ page }) => {
  for (const width of [360, 390, 479]) {
    await page.setViewportSize({ width, height: 800 })
    await page.goto(at('movies.localhost', '/settings'))
    await expect(searchButton(page), `${width}`).toBeVisible()
    await expect(searchField(page), `${width}`).toBeHidden()
    expect(await page.evaluate(() => document.documentElement.scrollWidth), `${width}: no sideways scroll`).toBeLessThanOrEqual(width)
    const start = (await page.locator('header .start').boundingBox())!
    const button = (await searchButton(page).boundingBox())!
    const actions = (await page.locator('header .actions').boundingBox())!
    expect(button.x - (start.x + start.width), `${width}: room between the wordmark and the button`).toBeGreaterThanOrEqual(12)
    expect(button.x + button.width, `${width}: the button ends before the actions`).toBeLessThanOrEqual(actions.x)
    await searchButton(page).click()
    await expect(searchField(page), `${width}`).toBeFocused()
    await expect(page.locator('header .actions'), `${width}: the buttons under the open field are hidden`).toBeHidden()
    expect((await searchField(page).boundingBox())!.width, `${width}: the field takes the row`).toBeGreaterThan(width - 120)
    // measured as the language test below measures a placeholder's room
    const room = await searchField(page).evaluate(input => {
      const style = getComputedStyle(input)
      return (input as HTMLInputElement).offsetWidth - parseFloat(style.borderLeftWidth) - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) - parseFloat(style.borderRightWidth)
    })
    expect(room, `${width}: its text runs up to the close button`).toBeGreaterThanOrEqual(width - 98)
    await page.keyboard.press('Escape')
    await expect(searchField(page), `${width}: Escape closes it`).toBeHidden()
    await expect(searchButton(page)).toBeVisible()
    await expect(page.locator('header .actions')).toBeVisible()
  }
})

// HOR-1064 (a My list page): the anime site's row has room for its My list link from 630 px, and below that keeps
// the room it had without it
test('the anime site\'s My list link sits beside Settings from 630 px, and below it the row keeps its room', async ({ page }) => {
  const link = page.getByRole('link', { name: 'My list' })
  for (const width of [360, 390, 479, 629]) {
    await page.setViewportSize({ width, height: 800 })
    await page.goto(at('anime.localhost', '/settings'))
    await expect(page.getByRole('link', { name: 'Settings' }), `${width}: the control, the row is drawn`).toBeVisible()
    await expect(link, `${width}`).toBeHidden()
    expect(await page.evaluate(() => document.documentElement.scrollWidth), `${width}: no sideways scroll`).toBeLessThanOrEqual(width)
    if (width >= 480) continue
    const start = (await page.locator('header .start').boundingBox())!
    const button = (await searchButton(page).boundingBox())!
    expect(button.x - (start.x + start.width), `${width}: room between the wordmark and the button`).toBeGreaterThanOrEqual(12)
  }
  for (const width of [630, 768, 1024]) {
    await page.setViewportSize({ width, height: 800 })
    await page.goto(at('anime.localhost', '/settings'))
    await expect(link, `${width}`).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth), `${width}: no sideways scroll`).toBeLessThanOrEqual(width)
    // measured as the language test below measures a placeholder
    const spare = await searchField(page).evaluate(input => {
      const style = getComputedStyle(input)
      const pen = document.createElement('canvas').getContext('2d')!
      pen.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`
      return (input as HTMLInputElement).offsetWidth - parseFloat(style.borderLeftWidth) - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) - parseFloat(style.borderRightWidth)
        - pen.measureText((input as HTMLInputElement).placeholder).width
    })
    expect(spare, `${width}: the search field holds its placeholder`).toBeGreaterThanOrEqual(12)
    const settings = (await page.getByRole('link', { name: 'Settings' }).boundingBox())!
    expect((await link.boundingBox())!.x, `${width}: beside Settings`).toBeLessThan(settings.x)
  }
})

test('the phone search closes on its own button or a tap away, and is open on the search page', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(at('movies.localhost', '/settings'))
  await searchButton(page).click()
  await page.getByRole('button', { name: 'Close search' }).click()
  await expect(searchField(page), 'its close button closes it').toBeHidden()
  await searchButton(page).click()
  await expect(searchField(page)).toBeFocused()
  await page.getByRole('heading', { name: 'Settings' }).click()
  await expect(searchField(page), 'a tap away with nothing typed closes it').toBeHidden()
  await searchButton(page).click()
  await searchField(page).fill('dune')
  await expect(page).toHaveURL(/\/search\?/)
  await page.reload()
  await expect(searchField(page), 'the search page opens with the field shown').toHaveValue('dune')
  await searchField(page).press('Escape')
  await expect(searchField(page), 'Escape closes it with a query typed').toBeHidden()
  await searchButton(page).click()
  await expect(searchField(page)).toHaveValue('dune')
  await page.goBack()
  await expect(page).toHaveURL(/\/settings/)
  await expect(searchField(page), 'leaving the search page closes it').toBeHidden()
})

test('from 480 px the field shows as before, with no search button', async ({ page }) => {
  for (const width of [480, 1280]) {
    await page.setViewportSize({ width, height: 800 })
    await page.goto(at('movies.localhost', '/settings'))
    await expect(searchField(page), `${width}`).toBeVisible()
    await expect(searchButton(page), `${width}`).toBeHidden()
  }
})

// The hero's Play asks AniList about the show it holds, and a film answered as a series leaves the Movies listing,
// so the hero picks again. Live, a category click changed the hero at most once in 40 clicks (2026-10-16)
test('a Movies click on stub changes the hero at most once', async ({ page }) => {
  const hero = page.locator('.theater .information > .title')
  await page.goto(at('stub.localhost'))
  await expect(hero).not.toBeEmpty()
  await expect(row(page, 'Popular shows')).toBeVisible()
  const shown = [(await hero.textContent())!]
  await tab(page, 'Movies').click()
  await expect(row(page, 'Popular shows'), 'the control: the click took').toHaveCount(0)
  for (const end = Date.now() + 10_000; Date.now() < end; await page.waitForTimeout(100)) {
    const title = await hero.textContent()
    if (title && title !== shown.at(-1)) shown.push(title)
  }
  expect(shown.length - 1, shown.join(' > ')).toBeLessThanOrEqual(1)
})

// HOR-1026 (stub in the viewer's language): the header's and the search page's own words, by where they are drawn
const AREA_WORDS = {
  text: [
    'header nav.sites a', '[role="menu"] a', '.heading-row .heading', '.heading-row .searching', '.credit', '.filters .label', '.filters .value',
    '.chips > button', '.status', '.moment', '[role="listbox"] .option span', '[role="listbox"] .empty',
  ],
  labels: [
    'header form input', 'header .picture', 'header .search-close', 'header .search-toggle', 'header .sites-toggle', 'header .actions > a',
    '.text-field input', '.text-field .picture', '.chips > .chip', '.heading-row [role="group"]', '.heading-row [role="group"] button',
    '[role="listbox"] .filter input',
  ],
}
// a trace.moe answer for a scene search: Spec Rated's episode 1 (tests/fake-fetch.ts), as tests/scene-search.spec.ts has it
const SCENE_CODE = 'eOOEIPhB0IQhB8IQg-TPYQg-D0IQ'
const SCENE_ANSWER = {
  frameCount: 1, error: '', quota: 100, quotaUsed: 1,
  result: [{ anilist: 900040, filename: 'Spec Rated - 01.mp4', episode: 1, episode_start: 1, episode_end: 1, from: 282.3, at: 289.8, to: 292.7, similarity: 0.99 }],
}

/**
 * The area's words as drawn now, and each of them that runs past the viewport, its filter field or its own box (a filter's
 * label is as wide as its field, and a long word spills out of it), and each placeholder wider than its field, which
 * the field cuts with no scroll to show it, with each row that scrolls sideways. A summary that ends in an ellipsis is
 * cut on purpose.
 */
const drawnNow = (page: Page) => page.evaluate(({ text, labels }) => {
  const words = [
    ...text.flatMap(selector => [...document.querySelectorAll(selector)].map(element => element.textContent!.trim())),
    ...labels.flatMap(selector => [...document.querySelectorAll(selector)]
      .flatMap(element => ['aria-label', 'title', 'placeholder'].map(name => element.getAttribute(name)).filter(value => value !== null))),
  ]
  const outside = text.flatMap(selector => [...document.querySelectorAll(selector)].flatMap(element => {
    const box = element.getBoundingClientRect()
    const field = element.closest('.filters > *')?.getBoundingClientRect()
    const spills = element.clientWidth > 0 && element.scrollWidth > element.clientWidth + 1 && getComputedStyle(element).textOverflow !== 'ellipsis'
    return box.width && (spills || box.left < -0.5 || box.right > innerWidth + 0.5 || (field && box.right > field.right + 0.5))
      ? [`${selector}: ${element.textContent!.trim()}`] : []
  }))
  const pen = document.createElement('canvas').getContext('2d')!
  outside.push(...labels.flatMap(selector => [...document.querySelectorAll(selector)].flatMap(input => {
    if (!(input instanceof HTMLInputElement) || !input.placeholder || input.value || !input.offsetWidth) return []
    const style = getComputedStyle(input)
    pen.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`
    // its content box, from offsetWidth: Google Chrome 158 leaves the padding out of an input's clientWidth, which
    // Chromium 148 counts as CSSOM says (a 378 px field with 56 px of padding read 322 against 378, Linux, 2026-12-18)
    const room = input.offsetWidth - parseFloat(style.borderLeftWidth) - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) - parseFloat(style.borderRightWidth)
    return pen.measureText(input.placeholder).width > room + 0.5 ? [`${selector}'s placeholder: ${input.placeholder}`] : []
  })))
  const scrolled = ['html', 'header', '.chips', '.heading-row', '[role="listbox"] .options'].flatMap(selector =>
    [...document.querySelectorAll(selector)].filter(element => element.scrollWidth > element.clientWidth + 1).map(() => selector))
  return { words, outside, scrolled }
}, AREA_WORDS)

/** Draws the four sites' headers, the search page's states, each of its pickers and a scene search at `width`. */
const areaDrawn = async (page: Page, width: number) => {
  await page.setViewportSize({ width, height: 900 })
  const words: string[] = []
  const problems: string[] = []
  const read = async (state: string) => {
    const now = await drawnNow(page)
    words.push(...now.words)
    problems.push(...now.outside.map(text => `${state}: ${text} runs past its box`), ...now.scrolled.map(selector => `${state}: ${selector} scrolls sideways`))
  }
  for (const host of ['movies.localhost', 'series.localhost', 'anime.localhost', 'stub.localhost']) {
    await page.goto(at(host))
    await expect(page.locator('header .sites-toggle')).toBeAttached()
    await read(host)
    if (width >= 1240) continue
    await page.locator('header .sites-toggle').click()
    await expect(siteMenu(page)).toBeVisible()
    await read(`${host}'s site menu`)
    await page.keyboard.press('Escape')
  }
  const finishSearch = await holdMissingSources(page)
  await page.goto(at('stub.localhost', '/search?q=frieren&year=2026&season=FALL&status=RELEASING&category=ANIME&format=TV&format=OVA&genre=Action&genre=Science-Fiction&tag=Isekai'))
  await expect(page.locator('.heading-row .searching')).toBeVisible()
  await read('every filter, searching')
  await finishSearch()
  await expect(page.locator('.status')).toBeVisible({ timeout: 45_000 })
  await read('every filter')
  for (const path of ['/search', '/search?season=SPRING', '/search?year=2026', '/search?category=ANIME']) {
    await page.goto(at('stub.localhost', path))
    await expect(page.locator('.heading')).not.toBeEmpty()
    await read(path)
  }
  await page.goto(at('stub.localhost', '/search?genre=Action&format=TV'))
  // .all() does not wait, and before the worker boots it finds no picker at all
  const pickers = page.locator('.filters button.control')
  await expect(pickers).toHaveCount(6)
  for (const [index, control] of (await pickers.all()).entries()) {
    await control.click()
    await expect(page.getByRole('listbox')).toBeVisible()
    await read(`picker ${index}`)
    const box = page.getByRole('listbox').locator('.filter input')
    if (await box.count()) {
      await box.fill('zzzq')
      await read(`picker ${index}, nothing matching`)
    }
    await page.keyboard.press('Escape')
    await expect(page.getByRole('listbox')).toHaveCount(0)
  }
  await page.goto(at('movies.localhost', '/search'))
  await expect(page.locator('.status')).toBeVisible()
  await read('movies.localhost/search')
  await page.goto(at('anime.localhost', `/search?scene=${SCENE_CODE}`))
  await expect(page.locator('.moment').first()).toBeVisible()
  await read('a scene search')
  return { words, problems }
}

test.describe('the header and search in German, Japanese and the pseudo-language', () => {
  test.beforeEach(async ({ page }) => {
    for (const routes of [page, page.context()]) {
      await routes.route('https://api.trace.moe/**', route => route.fulfill({ json: SCENE_ANSWER, headers: { 'access-control-allow-origin': '*' } }))
    }
  })

  for (const language of [PSEUDO, 'de', 'ja']) {
    test(`${language}: the four sites' headers, the search page and its pickers fit at 1440 and 390 px, with none of their words in English`, async ({ page }) => {
      test.setTimeout(400_000)
      await page.addInitScript(([key, value]) => localStorage.setItem(key!, value!), [LANGUAGE_KEY, language])
      const code = english()
      const translated = language === PSEUDO ? undefined : catalogues()[language]
      for (const width of [1440, 390]) {
        const { words, problems } = await areaDrawn(page, width)
        await expect(page.locator('html')).toHaveAttribute('lang', language)
        expect(problems, `${width} px`).toEqual([])
        expect(words.length, `${width} px: the control, the area's words were read`).toBeGreaterThan(200)
        expect(englishIn(words, code, translated), `${width} px`).toEqual([])
      }
    })
  }

  test('the control: in English the same reading finds the area\'s own words', async ({ page }) => {
    test.setTimeout(240_000)
    const { words } = await areaDrawn(page, 1440)
    await expect(page.locator('html')).toHaveAttribute('lang', 'en')
    expect(englishIn(words, english()).length).toBeGreaterThan(150)
  })
})

test('renders the home page with no errors when CSS.supports is missing', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', error => errors.push(String(error)))
  await page.addInitScript(() => {
    Object.defineProperty(globalThis, 'CSS', { value: {}, configurable: true })
  })
  await page.goto(at('anime.localhost'))
  expect(errors).toEqual([])
  await expect(row(page, 'Current season')).toBeVisible()
  await expect(page.locator('header')).toBeVisible()
  expect(errors).toEqual([])
})

test('quick jump opens a catalogue match, drops stale results and respects page filters', async ({ page }) => {
  await page.goto(at('stub.localhost', '/title/anilist:105778'))
  await expect(page.getByRole('heading', { level: 1, name: 'Chainsaw Man' })).toBeVisible()
  await page.keyboard.press('Control+k')
  const dialog = page.getByRole('dialog', { name: 'Search or jump to…' })
  const input = dialog.getByRole('combobox')
  await input.fill('Chainsaw Man')
  const match = dialog.getByRole('option').filter({ hasText: /^Chainsaw Man/ }).first()
  await expect(match).toBeVisible()
  await input.fill('something else')
  await expect(match).toHaveCount(0)
  await input.fill('Chainsaw Man')
  await page.evaluate(() => history.replaceState(history.state, '', location.pathname + '?year=1992'))
  await expect(match).toHaveCount(0)
  await page.evaluate(() => history.replaceState(history.state, '', location.pathname))
  await expect(match).toBeVisible()
  await match.click()
  await expect(dialog).toHaveCount(0)
  await expect(page).toHaveURL(/\/title\/[^/]*105778/)
  await page.goto(at('stub.localhost', '/search?format=MANGA&year=2018'))
  await expect.poll(() => results(page)).toEqual(['Chainsaw Man'])
  await page.keyboard.press('/')
  await input.fill('Chainsaw Man')
  await input.press('Enter')
  const params = new URL(page.url()).searchParams
  expect(params.get('q')).toBe('Chainsaw Man')
  expect(params.get('year')).toBe('2018')
  expect(params.get('format')).toBe('MANGA')
})

const showRankings = async (page: Page, host: string, many: boolean) => {
  await page.goto(at(host, '/blank'))
  await page.evaluate(async many => {
    localStorage.setItem('stub.sources.disabled', JSON.stringify(['offline', 'mal', 'kitsu', 'livechart']))
    const directory = await (await navigator.storage.getDirectory()).getDirectoryHandle('spec', { create: true })
    const writable = await (await directory.getFileHandle('anilist.json', { create: true })).createWritable()
    const anime = (id: number, english: string, genres: string[] = ['Action']) => ({
      type: 'ANIME', format: 'TV', status: 'FINISHED', isAdult: false, episodes: 12, id, title: { english }, genres,
      coverImage: { extraLarge: 'https://s4.anilist.co/cover-' + id + '.jpg' }, bannerImage: 'https://s4.anilist.co/banner-' + id + '.jpg',
      studios: { nodes: [{ name: 'Nori' }] }, siteUrl: 'https://anilist.co/anime/' + id,
    })
    const current = anime(999820, 'Summer Stories')
    const trend = anime(999821, 'Blue Planet')
    const allTime = anime(999822, 'Orange Skies')
    const action = anime(999823, 'Crimson Signal')
    const comedy = anime(999824, 'Rainy Sunday', ['Comedy'])
    const extra = many ? [anime(999825, 'Lighthouse'), anime(999826, 'Silent River'), anime(999827, 'Open Road'), anime(999828, 'Night Train')] : []
    await writable.write(JSON.stringify({
      season: [current], more: [trend, allTime, action, comedy, ...extra],
      rankings: {
        TRENDING_DESC: [current, trend, ...extra], POPULARITY_DESC: [trend, allTime], Action: [trend, allTime, action], Comedy: [comedy],
      },
    }))
    await writable.close()
  }, many)
  await page.goto(at(host))
  await expect(page.locator('[data-shelf=season] .title-text').first()).toHaveText('Summer Stories')
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
}

test('anime rankings keep the season, link their cards and switch genres without repeating a title', async ({ page }) => {
  await carouselArt(page)
  await showRankings(page, 'anime.localhost', false)
  const trending = page.locator('[data-shelf=trending-anime]')
  const popular = page.locator('[data-shelf=popular-anime]')
  const genres = page.locator('[data-shelf=anime-genre]')
  await expect(trending.locator('.feature-name')).toHaveAttribute('aria-label', 'Blue Planet')
  await expect(popular.locator('.title-text')).toHaveText(['Orange Skies'])
  await expect(genres.locator('.title-text')).toHaveText(['Crimson Signal'])
  await expect(popular.locator('.studio')).toHaveText('Nori')
  const size = await trending.locator('.band').boundingBox()
  expect(size!.width).toBeGreaterThan(size!.height)
  const select = genres.getByRole('combobox', { name: 'Genres' })
  await select.selectOption('Comedy')
  await expect(genres.locator('.title-text')).toHaveText(['Rainy Sunday'])
  await expect(genres.locator('h2 a')).toHaveAttribute('href', '/search?category=ANIME&genre=Comedy')
  await expect(trending.locator('.feature-name')).toHaveAttribute('aria-label', 'Blue Planet')
  await page.setViewportSize({ width: 320, height: 780 })
  await expect(select).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0)
  await genres.locator('.category-item a.link, a.category-item.link').first().click()
  await expect(page).toHaveURL(/\/media\/.*anilist:999824/)
  await expect(page.locator('.modal')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(select).toHaveValue('Comedy')
})

test('the diagonal carousel skips a portrait and a tiny banner even when returning to the first manga', async ({ page }) => {
  await carouselArt(page)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.route(/s4\.anilist\.co\/.*\/banner\/136807-/, route => route.fulfill(artwork(1000, 1500)))
  await page.route('https://s4.anilist.co/banner-900180.jpg', route => route.fulfill(artwork(320, 180)))
  const shelf = page.locator('section[data-trending]')
  const last = 'https://s4.anilist.co/banner-900160.jpg'
  const held = Promise.withResolvers<void>()
  const heading = page.locator('[data-shelf=trending] h2 a')
  await page.route(last, async route => {
    await held.promise
    await route.fulfill(artwork(1920, 1080))
  })
  try {
    await Promise.all([
      page.waitForRequest(last, { timeout: 30_000 }),
      openReadingRanking(page, '/manga', [136807, 900180, 105778, 900170, 900160]),
    ])
    await expect(shelf, 'only two backdrops are ready').toHaveCount(0)
    await heading.focus()
  } finally { held.resolve() }
  const title = shelf.locator('.feature-name')
  await expect(title).toHaveAttribute('aria-label', 'Chainsaw Man')
  await expect(heading).toBeFocused({ timeout: 2000 })
  await expect(shelf.locator('.steps button')).toHaveCount(3)
  await expect(page.locator('[data-continuation], [data-shelf=trending-cards]')).toHaveCount(0)
  await expect(shelf.locator('h2 a')).toHaveAttribute('href', '/search?category=MANGA&sort=TRENDING')
  for (const name of ['Spec Shelf', 'Spec Long Reader', 'Chainsaw Man']) {
    await shelf.locator('.arrow.next').click()
    await expect(title).toHaveAttribute('aria-label', name)
  }
  await shelf.locator('.arrow.previous').click()
  await expect(title).toHaveAttribute('aria-label', 'Spec Long Reader')
})

test('the diagonal carousel tries a larger backdrop for the same film before dropping it', async ({ page }) => {
  await carouselArt(page)
  await page.route('https://images.justwatch.com/backdrop/345890808/**', route => route.fulfill(artwork(320, 180)))
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto(at('movies.localhost'))
  const shelf = page.locator('section[data-trending]')
  await expect(shelf.locator('.feature-name')).toHaveAttribute('aria-label', 'Backrooms')
  await shelf.locator('.angle.inner-right').click()
  await expect(shelf.locator('.feature-name')).toHaveAttribute('aria-label', 'Obsession')
  const still = shelf.locator('[data-plane="1"] .art')
  await expect(still).toHaveAttribute('src', /\/obsession-2026\.jpg$/)
  await expect.poll(() => still.evaluate((img: HTMLImageElement) => [img.naturalWidth, img.naturalHeight])).toEqual([1920, 1080])
})

test('the diagonal carousel restores the verified banner if a larger Anime still fails on display', async ({ page }) => {
  await carouselArt(page)
  const banner = 'https://s4.anilist.co/banner-999821.jpg'
  const upgrade = 'https://s4.anilist.co/cover-999821.jpg'
  await page.route(banner, route => route.fulfill(artwork(1900, 400)))
  await page.route(upgrade, route => route.fulfill(artwork(1920, 1080)))
  await showRankings(page, 'anime.localhost', true)
  const shelf = page.locator('section[data-trending]')
  await shelf.scrollIntoViewIfNeeded()
  const still = shelf.locator('[data-plane="0"] .art')
  await expect(still).toHaveAttribute('src', upgrade)
  await still.dispatchEvent('error')
  await expect(still).toHaveAttribute('src', banner)
  await expect.poll(() => still.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(1900)
  await expect(shelf.locator('.feature-name')).toHaveAttribute('aria-label', 'Blue Planet')
})

test('the diagonal carousel shows only the two usable backdrops when a Webtoon has no landscape art', async ({ page }) => {
  await carouselArt(page)
  await page.route(/s4\.anilist\.co\/.*\/banner\/105398-/, route => route.abort())
  await Promise.all([
    page.waitForRequest('https://s4.anilist.co/banner-900161.jpg', { timeout: 30_000 }),
    openReadingRanking(page, '/webtoons', [105398, 119257, 900161]),
  ])
  const row = page.locator('[data-shelf=trending]')
  await expect(row.locator('.feature-name')).toHaveAttribute('aria-label', 'Omniscient Reader')
  await expect(row.locator('.category-item, .angle')).toHaveCount(0)
  await row.locator('.arrow.next').click()
  await expect(row.locator('.feature-name')).toHaveAttribute('aria-label', 'Spec Two Readers')
  await row.locator('.arrow.next').click()
  await expect(row.locator('.feature-name')).toHaveAttribute('aria-label', 'Omniscient Reader')
})

test('the diagonal carousel keeps large text inside the artwork at desktop width', async ({ page }) => {
  await carouselArt(page)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.setViewportSize({ width: 2560, height: 1440 })
  await openReadingRanking(page, '/manga', [136807, 105778, 900170])
  const shelf = page.locator('[data-trending]')
  await expect(shelf.locator('.feature-name')).toBeVisible()
  const room = await shelf.evaluate(element => {
    document.documentElement.style.fontSize = '14px'
    // Fill both lines of the title and all three lines of the description.
    const title = element.querySelector('.feature-name .words')!
    title.textContent = 'An unusually long story '.repeat(6)
    const synopsis = element.querySelector('.synopsis')!
    synopsis.textContent = 'A chapter in the story. '.repeat(25)
    return title.getBoundingClientRect().top - element.querySelector('.band')!.getBoundingClientRect().top
  })
  expect(room).toBeGreaterThanOrEqual(0)
})

test('a second usable picture arriving late stays outside the selected panel', async ({ page }) => {
  await carouselArt(page)
  await page.route(/s4\.anilist\.co\/banner-99982[678]\.jpg/, route => route.abort())
  const held = Promise.withResolvers<void>()
  const alternate = 'https://s4.anilist.co/cover-999825.jpg'
  await page.route(alternate, async route => {
    await held.promise
    await route.fulfill(artwork(1920, 1080))
  })
  await showRankings(page, 'anime.localhost', true)
  const shelf = page.locator('[data-trending]')
  const arrows = shelf.locator('.arrow')
  try {
    await expect(arrows).toHaveCount(2)
    await Promise.all([
      page.waitForRequest(alternate),
      shelf.locator('[data-plane="1"] .art').dispatchEvent('error'),
    ])
    await expect(arrows).toHaveCount(0)
  } finally { held.resolve() }
  await expect(arrows).toHaveCount(2)
  await expect(shelf.locator('.feature-name')).toHaveAttribute('aria-label', 'Blue Planet')
  const next = shelf.locator('[data-plane="1"]')
  await expect(next.locator('img.art')).toHaveAttribute('src', alternate)
  await expect(next).not.toHaveCSS('clip-path', 'none', { timeout: 2000 })
  await shelf.locator('.arrow.next').click()
  await expect(shelf.locator('.feature-name')).toHaveAttribute('aria-label', 'Lighthouse')
})

test('the diagonal carousel keeps a readable title when the logo is padded to a square', async ({ page }) => {
  await carouselArt(page)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.route('https://images.metahub.space/**', route => {
    const width = route.request().url().includes('/tt26657236/') ? 1024 : 3000
    return route.fulfill({
      contentType: 'image/svg+xml',
      body: `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="1024"><rect y="330" width="100%" height="364" fill="white"/></svg>`,
    })
  })
  await page.goto(at('movies.localhost'))
  const shelf = page.locator('[data-trending]')
  const name = shelf.locator('.feature-name')
  await expect.poll(() => name.locator('img').evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(1024)
  await expect(name).toHaveText('Backrooms', { timeout: 3000 })
  await shelf.locator('.arrow.next').click()
  await expect(name.locator('img')).toBeVisible()
  await expect(name).toHaveAttribute('aria-label', 'Obsession')
})

test('the diagonal carousel drops a press released outside before a drag', async ({ page }) => {
  await carouselArt(page)
  await page.goto(at('movies.localhost'))
  const band = page.locator('section[data-trending] .band')
  await band.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
  const box = (await band.boundingBox())!
  const x = box.x + box.width / 2
  await page.mouse.move(x, box.y + 4)
  await page.mouse.down()
  await page.mouse.move(x, box.y - 20)
  await page.mouse.up()
  await page.mouse.move(x - 100, box.y + 30)
  expect(await band.getAttribute('data-dragging')).toBeNull()

  await page.mouse.down()
  await page.mouse.move(x - 220, box.y + 30, { steps: 6 })
  await expect(band).toHaveAttribute('data-dragging')
  await page.mouse.up()
  await expect(band).not.toHaveAttribute('data-dragging')
  await expect(band.locator('.feature-name')).toHaveAttribute('aria-label', 'Obsession')
})

test('the diagonal carousel moves both sides of the same cut together and respects reduced motion', async ({ page }) => {
  await carouselArt(page)
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.goto(at('movies.localhost'))
  const shelf = page.locator('section[data-trending]')
  const title = shelf.locator('.feature-name')
  await expect(title).toHaveAttribute('aria-label', 'Backrooms')
  const cut = await shelf.evaluate(async element => {
    const outgoing = element.querySelector('[data-plane="0"]')!
    const incoming = element.querySelector('[data-plane="1"]')!
    const edge = (plane: Element, point: number) => parseFloat(getComputedStyle(plane).clipPath.slice('polygon('.length).split(',')[point]!)
    const measure = () => ({ x: edge(incoming, 0), gap: edge(incoming, 0) - edge(outgoing, 1) })
    const start = measure()
    // Sample the actual Web Animations at one shared instant, independent of the runner's frame rate.
    element.querySelector<HTMLButtonElement>('.arrow.next')!.click()
    await Promise.resolve()
    const moves = [outgoing, incoming].flatMap(plane => plane.getAnimations())
    const durations = moves.map(move => move.effect!.getTiming().duration)
    for (const move of moves) {
      move.pause()
      move.currentTime = 360
    }
    const middle = measure()
    for (const move of moves) move.finish()
    return { start, middle, end: measure(), durations }
  })
  expect(cut.durations).toEqual([720, 720])
  expect(cut.middle.x).toBeLessThan(cut.start.x)
  expect(cut.middle.x).toBeGreaterThan(cut.end.x)
  expect(cut.start.gap).toBeGreaterThan(0)
  expect(cut.middle.gap).toBeCloseTo(cut.start.gap, 1)
  expect(cut.end.gap).toBeCloseTo(cut.start.gap, 1)
  await expect(title).toHaveAttribute('aria-label', 'Obsession')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await shelf.locator('.arrow.previous').click()
  await expect(title).toHaveAttribute('aria-label', 'Backrooms')
  expect(await shelf.locator('.track').evaluate(el => el.getAnimations({ subtree: true }).length)).toBe(0)
})

test('rapid diagonal carousel changes keep every moving picture until it leaves the screen', async ({ page }) => {
  await carouselArt(page)
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.goto(at('series.localhost'))
  const shelf = page.locator('section[data-trending]')
  await expect(shelf.locator('.feature-name')).toHaveAttribute('aria-label', 'Lanterns')
  const result = await shelf.evaluate(async element => {
    const band = element.querySelector('.band')!
    const next = element.querySelector<HTMLButtonElement>('.arrow.next')!
    const width = band.clientWidth
    let maxGap = 0
    // Interrupt each slide early, so the first image is still visible after several turns.
    for (let n = 0; n < 12; n++) {
      next.click()
      await Promise.resolve()
      let right = 0
      for (const plane of element.querySelectorAll('[data-plane]')) {
        for (const move of plane.getAnimations()) {
          move.pause()
          move.currentTime = 60
        }
        const [left, end] = getComputedStyle(plane).clipPath.slice(8).split(',').map(value => parseFloat(value))
        if (end! <= 0 || left! >= width) continue
        maxGap = Math.max(maxGap, left! - right)
        right = Math.max(right, end!)
      }
      maxGap = Math.max(maxGap, width - right)
    }
    return { width, maxGap }
  })
  expect(result.maxGap).toBeLessThan(Math.max(2, result.width * .0029) + .1)
})

for (const [site, first, second] of [
  ['movies', 'Backrooms', 'Obsession'],
  ['series', 'Lanterns', 'Ted Lasso'],
  ['anime', 'Blue Planet', 'Lighthouse'],
] as const) {
  test(`${site} uses its own diagonal carousel and opens the selected title`, async ({ page }) => {
    await carouselArt(page)
    await page.emulateMedia({ reducedMotion: 'reduce' })
    const host = site + '.localhost'
    if (site === 'anime') await showRankings(page, host, true)
    else await page.goto(at(host))
    const shelf = page.locator('section[data-trending]')
    const title = shelf.locator('.feature-name')
    await expect(title).toHaveAttribute('aria-label', first)
    await shelf.locator('.angle.inner-right').click()
    await expect(title).toHaveAttribute('aria-label', second)
    await expect(shelf.locator('.steps button[aria-current=true]')).toHaveCount(1)
    await expect(shelf.locator('button.trending-list')).toBeVisible()
    const info = shelf.locator('a.more-info')
    await info.press('ArrowLeft')
    await expect(title).toHaveAttribute('aria-label', first)
    await expect(info).toBeFocused()
    await info.press('ArrowRight')
    await expect(title).toHaveAttribute('aria-label', second)
    const planes = shelf.locator('.band [data-plane]')
    expect(await planes.count()).toBeGreaterThanOrEqual(3)
    expect(await planes.evaluateAll(nodes => nodes.flatMap(node => node.getAnimations({ subtree: true })).length)).toBe(0)
    await info.press('Enter')
    await expect(page.locator('.modal h2.title')).toContainText(second)
    await page.keyboard.press('Escape')
    await expect(page.locator('.modal')).toHaveCount(0)
    await expect(title).toHaveAttribute('aria-label', second)
  })
}

test('All shows the diagonal carousel and links to the complete Trending anime ranking', async ({ page }) => {
  await carouselArt(page)
  await showRankings(page, 'stub.localhost', true)
  const shelf = page.locator('section[data-trending]')
  await expect(shelf.locator('.feature-name')).toHaveAttribute('aria-label', 'Blue Planet', { timeout: 12_000 })
  await expect(page.locator('[data-shelf=trending-anime] .category-item, [data-shelf=trending-anime-cards]')).toHaveCount(0)
  await shelf.locator('h2 a').click()
  await expect(page).toHaveURL(at('stub.localhost', '/search?category=ANIME&sort=TRENDING'))
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Trending')
  await expect.poll(() => results(page)).toEqual(['Summer Stories', 'Blue Planet', 'Lighthouse', 'Silent River', 'Open Road', 'Night Train'])
  await page.goBack()
  await expect(page).toHaveURL(at('stub.localhost'))
  for (const category of ['Movies', 'Series', 'Anime']) {
    await tab(page, category).click()
    await expect(shelf.locator('h2 a')).toHaveAttribute('href', `/search?category=${category === 'Movies' ? 'MOVIE' : category.toUpperCase()}&sort=TRENDING`)
  }
})

test('catalogue visibility filters search and quick jump together without changing the active query', async ({ page }) => {
  await page.goto(at('anime.localhost', '/blank'))
  await page.evaluate(async () => {
    localStorage.setItem('stub.sources.disabled', JSON.stringify(['offline', 'mal', 'kitsu', 'livechart']))
    const directory = await (await navigator.storage.getDirectory()).getDirectoryHandle('spec', { create: true })
    const writable = await (await directory.getFileHandle('anilist.json', { create: true })).createWritable()
    const title = (id: number, english: string, isAdult: boolean) => ({
      id, type: 'ANIME', format: 'TV', status: 'FINISHED', isAdult, episodes: 12, title: { english },
    })
    await writable.write(JSON.stringify({ season: [], matches: [
      title(981010, 'Cloud Rail', true), title(981012, 'Cloud Town', false),
    ] }))
    await writable.close()
  })
  await page.goto(at('anime.localhost', '/search?q=Cloud'))
  await expect.poll(() => results(page)).toEqual(['Cloud Town'])
  await page.keyboard.press('Control+k')
  const dialog = page.getByRole('dialog', { name: 'Search or jump to…' })
  await dialog.getByRole('combobox').fill('Cloud')
  const match = (name: string) => dialog.getByRole('option').filter({ hasText: name })
  await expect(match('Cloud Town')).toBeVisible()
  await expect(match('Cloud Rail')).toHaveCount(0)
  const change = (value: string | null) => page.evaluate(value => {
    const key = 'stub.catalogue.show-adult'
    if (value) localStorage.setItem(key, value)
    else localStorage.removeItem(key)
    dispatchEvent(new StorageEvent('storage', { key, newValue: value }))
  }, value)
  await change('on')
  await expect(match('Cloud Rail')).toBeVisible()
  await expect.poll(() => results(page)).toEqual(expect.arrayContaining(['Cloud Town', 'Cloud Rail']))
  await change(null)
  await expect(match('Cloud Rail')).toHaveCount(0)
  await expect.poll(() => results(page)).toEqual(['Cloud Town'])
  await expect(page).toHaveURL(at('anime.localhost', '/search?q=Cloud'))
})

test('the theater clears both the header and the first light shelf at large phone sizes', async ({ page }) => {
  await page.addInitScript(() => {
    if (window !== parent) return
    localStorage.setItem('stub.appearance.theme', JSON.stringify({ name: 'light' }))
    localStorage.setItem('stub.appearance.size', '140')
  })
  await page.setViewportSize({ width: 360, height: 640 })
  await page.goto(at('movies.localhost'))
  const button = page.locator('.theater .player-controls button.playback')
  await expect(button).toBeVisible()
  const header = (await page.locator('header').first().boundingBox())!
  const control = (await button.boundingBox())!
  const picture = (await page.locator('.theater .player-wrapper').boundingBox())!
  const row = page.locator('h2.title').first()
  await expect(row).toHaveCSS('text-shadow', 'none')
  expect(control.y).toBeGreaterThanOrEqual(header.y + header.height)
  expect(picture.y + picture.height).toBeLessThanOrEqual((await row.boundingBox())!.y + 1)
})

test('enlarged Focus shelf cards match the height reserved for posters', async ({ page }) => {
  await page.addInitScript(() => { if (window === parent) localStorage.setItem('stub.appearance.size', '140') })
  await page.goto(at('stub.localhost'))
  const featured = page.locator('[data-focus-shelf] [data-featured]')
  await expect(featured).toBeVisible()
  for (const [width, height] of [[1440, 490], [360, 294]] as const) {
    await page.setViewportSize({ width, height: 820 })
    await expect(featured).toHaveCSS('height', height + 'px')
  }
})
