import type { AddressInfo } from 'node:net'
import type { Locator, Page } from '@playwright/test'

import { expect, test } from '@playwright/test'
import { createReadStream, existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, extname, join, relative, resolve } from 'node:path'
import { build } from 'vite-plus'

import { READING_SITES } from '../src/sources/reading/sites'
import { LANGUAGE_KEY } from './languages'
import { workerFakes } from './worker-fakes'

// Home as stub.fkn.app serves it, with the viewer's own list written through Quick tracking.
const ROOT = join(import.meta.dirname, '..')
const TYPES: Record<string, string> = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png',
  '.ico': 'image/x-icon', '.svg': 'image/svg+xml',
}
const VIEWPORTS = [[1440, 900], [390, 844]] as const
const RECOMMENDED = JSON.parse(readFileSync(join(ROOT, 'tests/unit/router/__fixtures__/anilist-recommended-2026-10-31.json'), 'utf8'))
const WATCHED = 5
let dir: string
let server: Server
let origin: string

test.beforeAll(async () => {
  test.setTimeout(300_000)
  dir = mkdtempSync(join(tmpdir(), 'stub-new-episodes-'))
  const plugins = join(ROOT, 'src', 'plugins')
  const fetch = join(ROOT, 'src', 'utils', 'fetch')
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
          : undefined
      },
    }],
  })
  server = createServer((request, response) => {
    const path = decodeURIComponent(new URL(request.url ?? '/', 'http://app').pathname)
    const file = join(dir, path)
    const served = !relative(dir, file).startsWith('..') && existsSync(file) && statSync(file).isFile() ? file : join(dir, 'index.html')
    response.writeHead(200, { 'content-type': TYPES[extname(served)] ?? 'application/octet-stream' })
    createReadStream(served).pipe(response)
  })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})

test.afterAll(async () => {
  await new Promise(resolve => server ? server.close(resolve) : resolve(undefined))
  if (dir) rmSync(dir, { recursive: true, force: true })
})

test.beforeEach(async ({ page }) => {
  await page.route(url => !url.href.startsWith(origin), route => route.abort())
  // every load records whether the empty line was ever put on the page, however briefly
  await page.addInitScript(() => {
    new MutationObserver(records => {
      if (records.some(record => [...record.addedNodes].some(node => node.textContent?.includes('No new episodes')))) Object.assign(window, { sawNone: true })
    }).observe(document, { childList: true, subtree: true })
  })
})

const sawNone = (page: Page) => page.evaluate(() => Boolean((window as { sawNone?: boolean }).sawNone))

const season = (page: Page) => page.locator('.title', { hasText: /^Current season$/ })
const heading = (page: Page) => page.getByRole('link', { name: 'Continue watching', exact: true })

const box = async (locator: Locator) => {
  const { x, y, width, height } = (await locator.boundingBox())!
  return { x: Math.round(x), y: Math.round(y), width: Math.round(width), height: Math.round(height) }
}

// what the page paints at the middle of the element, scrolled into view: the element itself, or what covers it
const painted = async (locator: Locator) => {
  await locator.scrollIntoViewIfNeeded()
  return locator.evaluate(element => {
    const { x, y, width, height } = element.getBoundingClientRect()
    const hit = document.elementFromPoint(x + width / 2, y + height / 2)
    return hit && element.contains(hit) ? 'itself' : `${hit?.tagName}.${hit?.className}`
  })
}

// the count once it holds still for two seconds: a card only stub's merged data can count lands after the rest
const settledCount = async (locator: Locator) => {
  const counts: number[] = []
  await expect.poll(async () => {
    counts.push(await locator.count())
    return counts.length > 2 && counts.slice(-3).every(count => count === counts.at(-1))
  }, { intervals: [1_000], timeout: 30_000 }).toBe(true)
  return counts.at(-1)!
}

/** Marks the work Watching with episode 1 watched; false when its Quick tracking takes no episode (a film's) or no status. */
const watch = async (page: Page, uri: string) => {
  await page.goto(`${origin}/title/${uri}`)
  const tracking = page.getByRole('region', { name: 'Quick tracking' })
  const status = tracking.getByRole('combobox', { name: 'Status' })
  const episodes = tracking.getByLabel('Episodes')
  if (!await expect(status).toBeEnabled({ timeout: 30_000 }).then(() => true, () => false) || !await episodes.isVisible()) return false
  await status.selectOption({ label: 'Watching' })
  await episodes.fill('1')
  await episodes.press('Enter')
  await expect(page.locator('.actions .play')).toHaveText('Continue', { timeout: 30_000 })
  return true
}

test('a home category tab takes its full height the instant its styles arrive', async ({ page }) => {
  await page.goto(origin)
  const heights = await page.locator('.category-bar .tab').first().evaluate(tab => {
    // Reproduce a frame in which the tab already exists when its stylesheet arrives.
    const probe = tab.cloneNode(true) as HTMLButtonElement
    probe.className = ''
    probe.style.alignSelf = 'flex-start'
    tab.after(probe)
    const height = () => probe.getBoundingClientRect().height
    const plain = height()
    probe.className = tab.className
    const first = height()
    probe.style.transition = 'none'
    const final = height()
    probe.remove()
    return { plain, first, final }
  })
  expect(heights.plain, 'the control: styling a tab changes its height').not.toBe(heights.final)
  expect(heights.first, 'Current season must not move as the tabs fade in').toBe(heights.final)
})

test('Continue watching matches the catalogue posters and Home skips recommendations even with a list', async ({ page }) => {
  test.setTimeout(600_000)
  const recommendedAsked: unknown[] = []
  await page.route('https://graphql.anilist.co/', route => {
    recommendedAsked.push(route.request().postDataJSON())
    return route.fulfill({ json: { data: { Page: { media: Object.values(RECOMMENDED) } } }, headers: { 'access-control-allow-origin': '*' } })
  })
  const top: Record<number, number> = {}
  for (const [width, height] of VIEWPORTS) {
    await page.setViewportSize({ width, height })
    await page.goto(`${origin}/`)
    await expect(season(page)).toBeVisible({ timeout: 60_000 })
    top[width] = (await box(page.locator('.home-row').first())).y
  }
  await page.goto(`${origin}/continue`)
  await expect(page.getByText('No new episodes', { exact: true }), 'nothing watched yet').toBeVisible({ timeout: 60_000 })
  expect(await sawNone(page), 'the control: the record sees the line').toBe(true)

  await page.goto(`${origin}/`)
  const cards = page.locator('a[href^="/media/"]')
  // Current season's cards, waited for and tried first: the popular rows draw their cards a few frames sooner, and
  // none of theirs is a work tracked by episode
  const seasonal = season(page).locator('xpath=..').locator('a[href^="/media/"]')
  await expect(seasonal.nth(WATCHED - 1)).toBeVisible({ timeout: 60_000 })
  await expect(cards.nth(2 * WATCHED)).toBeVisible({ timeout: 60_000 })
  expect(recommendedAsked, 'nothing asked of AniList for Recommended for you while the lists are empty').toEqual([])
  const hrefs = (links: Locator) => links.evaluateAll(links => links.map(link => link.getAttribute('href')!.slice('/media/'.length)))
  const uris = [...new Set([...await hrefs(seasonal), ...await hrefs(cards)])]
  let watched = 0
  for (const uri of uris) if (watched < WATCHED && await watch(page, uri)) watched++
  expect(watched, 'the control: enough works tracked by episode').toBe(WATCHED)

  // the device's own list names no status or schedule, so every card waits on stub's merged data
  await page.goto(`${origin}/continue`)
  await expect(page.locator('a.card').first()).toBeVisible({ timeout: 30_000 })
  expect(await sawNone(page), 'no empty line before the cards').toBe(false)

  for (const [width, height] of VIEWPORTS) {
    await page.setViewportSize({ width, height })
    await page.evaluate(() => localStorage.setItem('stub.recommended', JSON.stringify({ seeds: [1] })))
    await page.goto(`${origin}/`)
    await expect(heading(page)).toBeVisible({ timeout: 60_000 })
    const row = page.locator('[data-continue-watching] .category-item')
    // a work of the season with nothing out yet has nothing new, so the row may hold fewer than were watched
    const count = await settledCount(row)
    expect(count, 'the control: enough of them to run past a 390 px screen').toBeGreaterThanOrEqual(3)
    const [own, theirs] = [await box(heading(page)), await box(season(page))]
    const watching = page.locator('[data-continue-watching]')
    expect((await box(watching)).y, `${width}: Continue watching takes the first row`).toBe(top[width])
    expect(own.y, `${width}: the row precedes Current season`).toBeLessThan(theirs.y)
    expect([own.x, own.height], `${width}: the heading is Current season's size and place`).toEqual([theirs.x, theirs.height])
    expect(await painted(heading(page)), `${width}: nothing paints over the heading`).toBe('itself')
    await expect(page.locator('.home-row [data-recommendations]')).toHaveCount(0)
    expect(recommendedAsked, 'Home does not send the watched list to AniList').toEqual([])
    expect(await page.evaluate(() => localStorage.getItem('stub.recommended'))).toBeNull()
    const seasonRow = page.locator('.home-row', { has: season(page) })
    const [ownCard, theirCard] = [await box(row.first()), await box(seasonRow.locator('.category-item').first())]
    expect([ownCard.width, ownCard.height]).toEqual([theirCard.width, theirCard.height])
    await expect(row.first().locator('.information .facts')).toHaveText(/Episode \d+.*new/)
    await expect(row.first().locator('.title-text')).toHaveAttribute('href', (await row.first().locator('.link').getAttribute('href'))!)
    expect(theirCard.width, `${width}: the size of the catalogue cards`).toBe(width === 390 ? 150 : 250)
    // the device's own list names no format, stub's merged data does
    const tags = row.locator(':scope > .kind-tag, :scope > .studio')
    await expect(tags, `${width}: every card is tagged`).toHaveCount(count)
    const tag = await box(tags.first())
    expect(tag.x > ownCard.x && tag.x + tag.width < ownCard.x + ownCard.width && tag.y > ownCard.y && tag.y + tag.height < ownCard.y + ownCard.height, `${width}: the tag sits inside its card`).toBe(true)
    for (const shelf of [watching, seasonRow]) {
      const title = shelf.locator('.category-item .information .title').first()
      expect(await title.evaluate(el => parseFloat(getComputedStyle(el).fontSize))).toBeCloseTo(ownCard.width * .0978, 1)
    }
    const [watchNow, seasonNow] = [await box(watching), await box(seasonRow)]
    expect(seasonNow.y - (watchNow.y + watchNow.height), `${width}: room between Continue watching and Current season`).toBeGreaterThanOrEqual(width === 390 ? 25 : 40)
    if (width === 390) {
      const last = await box(row.last())
      expect(last.x + last.width, 'the control: the row holds more than the phone shows').toBeGreaterThan(width)
      const list = page.locator('.home-row', { has: heading(page) }).locator('.draggable > .virtual-list')
      await row.first().scrollIntoViewIfNeeded()
      const at = await box(row.first())
      await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2)
      await page.mouse.down()
      await page.mouse.move(at.x - 150, at.y + at.height / 2, { steps: 10 })
      await page.mouse.up()
      expect(await list.evaluate(element => element.scrollLeft), 'a drag scrolls the row, as it does Current season').toBeGreaterThan(100)
      await expect(page, 'a drag opens nothing').toHaveURL(`${origin}/`)
    } else {
      await row.first().hover()
      const at = await box(row.first())
      await page.mouse.move(at.x + at.width / 2 + 10, at.y + at.height / 2 + 10, { steps: 4 })
      await expect(page.locator('.title-hovercard .title')).toHaveText((await row.first().locator('.title-text').textContent())!)
      await page.mouse.move(1, 1, { steps: 4 })
      await expect(page.locator('.title-hovercard')).toHaveCount(0)
      await expect(page.locator('.home-row', { has: heading(page) }).locator('.scroll-button'), `${width}: the arrows`).toHaveCount(2)
    }

    await heading(page).click()
    await expect(page).toHaveURL(`${origin}/continue`)
    const listed = page.locator('a.card')
    await expect(listed).toHaveCount(count, { timeout: 30_000 })
    for (const card of await listed.all()) {
      const { x, width: cardWidth } = await box(card)
      expect(x + cardWidth, `${width}: every card fits across the screen`).toBeLessThanOrEqual(width)
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${width}: no sideways scroll`).toBe(0)
  }

  const first = page.locator('a.card').first()
  const href = (await first.getAttribute('href'))!
  await first.click()
  // the address grows into the title's aggregate once its other sources answer, which can come before the first look
  const [, uri, slug] = /^\/media\/([^/]+)\/(.+)$/.exec(href)!
  const member = uri!.replace(/^ag:\(/, '').split(/[,)]/)[0]!
  await expect(page).toHaveURL(url => {
    const path = decodeURIComponent(url.pathname)
    return path.startsWith('/media/') && path.includes(member) && path.endsWith(`/${slug}`)
  })
  await expect(page.locator('.modal h2.title')).toHaveText(/\S/, { timeout: 30_000 })

  await page.goto(origin)
  await expect(heading(page)).toBeVisible({ timeout: 30_000 })
  for (const tab of ['Movies', 'Series', 'Anime', 'All']) {
    await page.locator('.category-bar').getByRole('button', { name: tab, exact: true }).click()
    await expect(page.locator('.home-row [data-recommendations]'), tab).toHaveCount(0)
  }
  expect(recommendedAsked).toEqual([])
})

// Continue reading, the owner's picks of 2026-12-11: stub.fkn.app's home draws every book being read under Continue
// watching and first on its Reads tab, each on Continue watching's own card naming the chapter after the last one read and
// opening the book's preview, from the reading lists alone. The books are AniList's answers in tests/fake-fetch.ts, read
// with stub's own tracker through their pages' rows; their chapter lists answer from the platforms' recordings there,
// through the page's relay, which keeps every address it is asked in `specRelayed`.
const CHAINSAW_MAN = 'ag:(anilist:105778)'
const OMNISCIENT_READER = 'ag:(anilist:119257)'
const LOOK_BACK = 'ag:(anilist:136807)'
const READING_HOSTS = new Set(READING_SITES.flatMap(site => [site.host, ...site.linkHosts ?? []]))
const siteOrigin = (site: string) => origin.replace('127.0.0.1', `${site}.localhost`)
const titleRow = (page: Page) => page.locator('.actions .tracking-compact')
const homeRow = (page: Page, title: string) => page.locator('.home-row', { has: page.locator('h2.title', { hasText: new RegExp(`^${title}$`) }) })
const reading = (page: Page) => homeRow(page, 'Continue reading')
const overflowX = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
/** Every reading platform's address the page asked through the relay since it loaded. */
const readingAsked = async (page: Page) => (await page.evaluate(() => (window as unknown as { specRelayed?: string[] }).specRelayed ?? []))
  .filter(url => READING_HOSTS.has(new URL(url).host))
/** Each card's title, words under it and tag, the isolates around a value left out. */
const cardTexts = (row: Locator) => row.locator('a.card').evaluateAll(cards => cards.map(card =>
  ['.title', '.facts', '.kind-tag'].map(part => card.querySelector(part)?.textContent?.replace(/[\u2066-\u2069]/g, ''))))

/** The chapters read its page's row on `at` shows once its lists answer. */
const progressOn = async (page: Page, uri: string, at: string) => {
  await page.goto(`${at}/title/${uri}`)
  await expect(titleRow(page).locator('[data-chip]:not(.loading)')).toHaveCount(3, { timeout: 30_000 })
  return titleRow(page).locator('input[name="compact-progress"]').inputValue()
}

/**
 * Sets a book's chapters read to `progress` through its page's row on `at`, its + making it Reading, and returns its title
 * once another tab reads it kept: the row says Saved to Stub after the + already, and leaving the page drops a save still
 * on its way.
 */
const readTo = async (page: Page, uri: string, progress: number, at = origin) => {
  await page.goto(`${at}/title/${uri}`)
  const row = titleRow(page)
  await expect(row.locator('[data-chip]:not(.loading)')).toHaveCount(3, { timeout: 30_000 })
  await row.locator('.row > .edit .more').click()
  await expect(row.getByRole('status')).toHaveText('Saved to Stub', { timeout: 30_000 })
  const input = row.locator('input[name="compact-progress"]')
  if (progress !== 1) {
    await input.fill(String(progress))
    await input.press('Enter')
  }
  const other = await page.context().newPage()
  await other.route(url => !url.href.startsWith(at), route => route.abort())
  await expect.poll(() => progressOn(other, uri, at), { message: `${uri} at ${progress}, kept`, timeout: 60_000 }).toBe(String(progress))
  await other.close()
  return (await page.getByRole('heading', { level: 1 }).textContent())!
}

/** Marks a one-shot read through its page's Read toggle, which completes it, and waits for stub to keep it. */
const readOneShot = async (page: Page, uri: string) => {
  await page.goto(`${origin}/title/${uri}`)
  const toggle = titleRow(page).locator('.row > .edit button.watched')
  await expect(titleRow(page).locator('[data-chip]:not(.loading)')).toHaveCount(3, { timeout: 30_000 })
  await toggle.click()
  await expect(titleRow(page).getByRole('status')).toHaveText('Saved to Stub', { timeout: 30_000 })
  await page.goto(`${origin}/title/${uri}`)
  await expect(titleRow(page).locator('select[name="compact-status"]'), 'the control: completed, kept').toHaveValue('COMPLETED', { timeout: 30_000 })
}

/** The tracker's files on the origin `page` is on, by path. */
const trackerFiles = (page: Page) => page.evaluate(async () => {
  const files: [string, string][] = []
  const walk = async (directory: FileSystemDirectoryHandle, at: string): Promise<void> => {
    for await (const [name, handle] of directory as unknown as AsyncIterable<[string, FileSystemHandle]>) {
      if (handle instanceof FileSystemFileHandle) files.push([`${at}${name}`, await (await handle.getFile()).text()])
      else await walk(handle as FileSystemDirectoryHandle, `${at}${name}/`)
    }
  }
  await walk(await (await navigator.storage.getDirectory()).getDirectoryHandle('tracking'), 'tracking/')
  return files
})

/** Writes the tracker's `files` on the origin `page` is on, as an account's list lands on each site it is signed in to. */
const writeTrackerFiles = (page: Page, files: [string, string][]) => page.evaluate(async files => {
  for (const [path, text] of files) {
    const parts = path.split('/')
    let directory = await navigator.storage.getDirectory()
    for (const part of parts.slice(0, -1)) directory = await directory.getDirectoryHandle(part, { create: true })
    const writable = await (await directory.getFileHandle(parts.at(-1)!, { create: true })).createWritable()
    await writable.write(text)
    await writable.close()
  }
}, files)

test('reading homes keep only their own Continue reading cards and return there from a preview', async ({ page }) => {
  test.setTimeout(180_000)
  const chainsaw = await readTo(page, CHAINSAW_MAN, 1)
  const omniscient = await readTo(page, OMNISCIENT_READER, 312)
  for (const [section, title, kind, chapter, width] of [
    ['manga', chainsaw, 'Manga', 'Chapter 2', 1440],
    ['webtoons', omniscient, 'Webtoon', 'Chapter 313', 390],
  ] as const) {
    await page.setViewportSize({ width, height: 844 })
    const address = origin + '/' + section
    await page.goto(address)
    await expect.poll(() => cardTexts(reading(page)), { timeout: 30_000 }).toEqual([[title, chapter, kind]])
    await expect(page.locator('.home-row').first().locator('h2.title')).toHaveText('Continue reading')
    await reading(page).locator('a.card').click()
    await expect(page.locator('.modal h2.title').first()).toHaveText(title, { timeout: 30_000 })
    await page.keyboard.press('Escape')
    await expect(page).toHaveURL(address)
    await expect(reading(page).locator('a.card')).toHaveCount(1)
    expect(await overflowX(page)).toBe(0)
  }
})

test('stub.fkn.app\'s home lists the books being read, the most recently moved first, under Current season and first on the Reads tab, each card naming the next chapter and opening the book\'s preview, and asks no reading platform', async ({ page }) => {
  test.setTimeout(600_000)
  await page.setViewportSize({ width: 1440, height: 900 })
  const chainsaw = await readTo(page, CHAINSAW_MAN, 1)
  const omniscient = await readTo(page, OMNISCIENT_READER, 312)
  await readOneShot(page, LOOK_BACK)

  const asked: string[] = []
  page.on('request', request => { if (!request.url().startsWith(origin)) asked.push(request.url()) })
  await page.goto(`${origin}/`)
  const cards = reading(page).locator('a.card')
  await expect(cards).toHaveCount(2, { timeout: 60_000 })
  expect(await cardTexts(reading(page)), 'the most recently moved first, a completed one-shot left out').toEqual([[omniscient, 'Chapter 313', 'Webtoon'], [chainsaw, 'Chapter 2', 'Manga']])
  await expect(reading(page).locator('h2.title a'), 'a plain heading').toHaveCount(0)
  const books = homeRow(page, 'Popular reads')
  await expect(books.locator('.category-item').first()).toBeVisible({ timeout: 60_000 })
  const top = async (row: Locator) => (await row.boundingBox())!.y
  expect(await top(reading(page)), 'under Current season').toBeGreaterThan(await top(homeRow(page, 'Current season')))
  expect(await top(reading(page)), 'over Popular movies').toBeLessThan(await top(homeRow(page, 'Popular movies')))
  await page.waitForTimeout(3_000)
  expect(await readingAsked(page), 'no reading platform asked through the relay').toEqual([])
  expect(asked.filter(url => READING_HOSTS.has(new URL(url).host) || new URL(url).host.endsWith('.pstatic.net')), 'nor from the browser').toEqual([])

  const tab = (name: string) => page.locator('.category-bar').getByRole('button', { name, exact: true })
  await tab('Reads').click()
  await expect(page.locator('.home-row').first().locator('h2.title'), 'the Reads tab\'s first row').toHaveText('Continue reading')
  await expect(page.locator('.home-row').nth(1).locator('h2.title')).toHaveText('Popular reads')
  expect(await cardTexts(reading(page))).toEqual([[omniscient, 'Chapter 313', 'Webtoon'], [chainsaw, 'Chapter 2', 'Manga']])
  for (const other of ['Anime', 'Series', 'Movies']) {
    await tab(other).click()
    await expect(reading(page), `not on the ${other} tab, which holds no book`).toHaveCount(0)
  }
  await tab('All').click()
  await expect(cards).toHaveCount(2)
  expect(await readingAsked(page), 'nor on any tab').toEqual([])

  expect(await cards.first().getAttribute('href'), 'its preview').toMatch(/^\/media\/[^/]*anilist:119257[^/]*\/omniscient-reader$/)
  await cards.first().click()
  // the address grows into the book's aggregate once its other sources answer
  await expect(page).toHaveURL(url => /^\/media\/[^/]*anilist:119257[^/]*\/omniscient-reader$/.test(decodeURIComponent(url.pathname)))
  const preview = page.locator('.modal')
  await expect(preview.locator('h2.title')).toHaveText(omniscient, { timeout: 30_000 })
  const chapter = preview.locator('[data-chapters] .chapter', { has: page.locator('.label', { hasText: /^Ch 313$/ }) })
  await expect(chapter, 'the chapter the card names, listed').toHaveCount(1, { timeout: 30_000 })
  const read = preview.locator('.actions a.play.read')
  await expect(read, 'where Continue opens the chapter the card names').toHaveText('Continue')
  // Naver can draw Ch 313 in Korean before WEBTOON supplies the viewer's English edition.
  const rowLink = chapter.locator('a.open')
  await expect(rowLink, 'English chapter 313').toHaveAttribute('href', /^\/read\/ag:\([^/]*anilist:119257\b[^/]*\)\/webtoon:en\.2154-315$/, { timeout: 30_000 })
  const opens = (await rowLink.getAttribute('href'))!
  // the rows and the count known, the button names the chapter the book's own reader address would open, the card's
  await expect(read).toHaveAttribute('href', opens)
  await read.click()
  await expect(page, 'the chapter the card names').toHaveURL(`${origin}${opens}`, { timeout: 30_000 })
  expect((await readingAsked(page)).length, 'the control: the preview asks its platforms, and the record hears it').toBeGreaterThan(0)

  await readTo(page, CHAINSAW_MAN, 2)
  await page.goto(`${origin}/`)
  await expect(cards).toHaveCount(2, { timeout: 60_000 })
  expect(await cardTexts(reading(page)), 'moved, so first').toEqual([[chainsaw, 'Chapter 3', 'Manga'], [omniscient, 'Chapter 313', 'Webtoon']])
})

test('Continue reading holds at 1440, 390 and 360 px and in Arabic with nothing scrolling sideways, and the keyboard reaches each card and opens it', async ({ page }) => {
  test.setTimeout(400_000)
  const chainsaw = await readTo(page, CHAINSAW_MAN, 1)
  const omniscient = await readTo(page, OMNISCIENT_READER, 312)
  for (const language of ['en', 'ar']) {
    await page.evaluate(([key, value]) => localStorage.setItem(key!, value!), [LANGUAGE_KEY, language])
    const words = language === 'ar' ? { heading: 'متابعة القراءة', chapters: ['الفصل 313', 'الفصل 2'], tags: ['ويبتون', 'مانغا'], season: 'الموسم الحالي' } : { heading: 'Continue reading', chapters: ['Chapter 313', 'Chapter 2'], tags: ['Webtoon', 'Manga'], season: 'Current season' }
    for (const [width, height] of [[1440, 900], [390, 844], [360, 740]] as const) {
      const where = `${language} at ${width} px`
      await page.setViewportSize({ width, height })
      await page.goto(`${origin}/`)
      await expect(page.locator('html'), where).toHaveAttribute('lang', language === 'ar' ? 'ar' : /^en/, { timeout: 30_000 })
      if (language === 'ar') await expect(page.locator('html'), 'the control: right to left').toHaveAttribute('dir', 'rtl')
      const row = homeRow(page, words.heading)
      await expect(row.locator('a.card'), where).toHaveCount(2, { timeout: 60_000 })
      expect(await cardTexts(row), where).toEqual([[omniscient, words.chapters[0], words.tags[0]], [chainsaw, words.chapters[1], words.tags[1]]])
      const theirs = homeRow(page, words.season)
      await expect(theirs.locator('.category-item').first()).toBeVisible({ timeout: 60_000 })
      const box = async (locator: Locator) => (await locator.boundingBox())!
      // where a heading starts: its left, or its right read right to left
      const start = ({ x, width }: { x: number, width: number }) => Math.round(language === 'ar' ? x + width : x)
      const [heading, theirHeading] = [await box(row.locator('h2.title')), await box(theirs.locator('h2.title'))]
      expect([start(heading), heading.height], `${where}: headed as Current season is`).toEqual([start(theirHeading), theirHeading.height])
      const [first, second, theirCard] = [await box(row.locator('a.card').first()), await box(row.locator('a.card').nth(1)), await box(theirs.locator('.category-item').first())]
      expect([first.x, first.width, first.height], `${where}: a card is Current season's, where it starts`).toEqual([theirCard.x, theirCard.width, theirCard.height])
      expect(language === 'ar' ? first.x > second.x : first.x < second.x, `${where}: in the reading order`).toBe(true)
      expect(await row.locator('a.card').first().evaluate(card => [...card.querySelectorAll('.title, .facts, .kind-tag')].every(part => {
        const [inner, outer] = [part.getBoundingClientRect(), card.getBoundingClientRect()]
        return inner.left >= outer.left && inner.right <= outer.right && part.scrollWidth <= part.clientWidth + 1
      })), `${where}: its words inside the card`).toBe(true)
      expect(await overflowX(page), `${where}: nothing scrolls sideways`).toBe(0)
    }
  }

  await page.evaluate(key => localStorage.removeItem(key), LANGUAGE_KEY)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto(`${origin}/`)
  const cards = reading(page).locator('a.card')
  await expect(cards).toHaveCount(2, { timeout: 60_000 })
  const season = homeRow(page, 'Current season')
  await expect(season.locator('.category-item').first()).toBeVisible({ timeout: 60_000 })
  await season.locator('.scroll-button.next').focus()
  await page.keyboard.press('Tab')
  await expect(cards.first(), 'the next stop after Current season').toBeFocused()
  expect(await cards.first().evaluate(card => card.matches(':focus-visible') && getComputedStyle(card).outlineStyle !== 'none'), 'its focus ring').toBe(true)
  await page.keyboard.press('Tab')
  await expect(cards.nth(1)).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(url => /^\/media\/[^/]*anilist:105778[^/]*\/chainsaw-man$/.test(decodeURIComponent(url.pathname)))
  await expect(page.locator('.modal h2.title')).toHaveText(chainsaw, { timeout: 30_000 })
})

test('Continue watching is as it was with Continue reading under it, which is not drawn while no book is being read', async ({ page }) => {
  test.setTimeout(600_000)
  await page.goto(`${origin}/`)
  const seasonal = season(page).locator('xpath=..').locator('a[href^="/media/"]')
  await expect(seasonal.nth(WATCHED - 1)).toBeVisible({ timeout: 60_000 })
  const uris = [...new Set(await seasonal.evaluateAll(links => links.map(link => link.getAttribute('href')!.slice('/media/'.length))))]
  let watched = 0
  for (const uri of uris) if (watched < 3 && await watch(page, uri)) watched++
  expect(watched, 'the control: shows tracked by episode').toBe(3)
  await readOneShot(page, LOOK_BACK)

  const watching = homeRow(page, 'Continue watching')
  const look = async () => {
    await expect(watching.locator('.category-item').first()).toBeVisible({ timeout: 60_000 })
    await settledCount(watching.locator('.category-item'))
    return {
      heading: await watching.locator('h2.title').boundingBox(),
      cards: await watching.locator('.category-item').evaluateAll(cards => cards.map(card => {
        const { x, y, width, height } = card.getBoundingClientRect()
        return [card.querySelector('a.link')?.getAttribute('href'), card.textContent, Math.round(x), Math.round(y), Math.round(width), Math.round(height)]
      })),
    }
  }
  const before: Record<number, Awaited<ReturnType<typeof look>>> = {}
  for (const [width, height] of VIEWPORTS) {
    await page.setViewportSize({ width, height })
    await page.goto(`${origin}/`)
    before[width] = await look()
    await page.waitForTimeout(3_000)
    await expect(reading(page), `${width}: nothing being read, no row`).toHaveCount(0)
  }

  await readTo(page, CHAINSAW_MAN, 1)
  for (const [width, height] of VIEWPORTS) {
    await page.setViewportSize({ width, height })
    await page.goto(`${origin}/`)
    await expect(reading(page).locator('a.card'), `${width}: the control, a book being read`).toHaveCount(1, { timeout: 60_000 })
    expect(await look(), `${width}: Continue watching as it was`).toEqual(before[width])
    expect((await box(watching)).y).toBeLessThan((await box(season(page))).y)
    expect((await box(season(page))).y).toBeLessThan((await box(reading(page))).y)
    await expect(page.locator('.home-row [data-recommendations]')).toHaveCount(0)
    expect(await overflowX(page), `${width}: nothing scrolls sideways`).toBe(0)
  }
})

test('anime.fkn.app, movies.fkn.app and series.fkn.app draw no Continue reading, the books being read on their device or their account all the same', async ({ page }) => {
  test.setTimeout(300_000)
  await page.setViewportSize({ width: 1440, height: 900 })
  const anime = siteOrigin('anime')
  await page.route(url => url.href.startsWith(anime), route => route.continue())
  await readTo(page, CHAINSAW_MAN, 1, anime)
  await page.goto(`${anime}/`)
  await expect(homeRow(page, 'Current season').locator('.category-item').first()).toBeVisible({ timeout: 60_000 })
  await page.waitForTimeout(3_000)
  await expect(reading(page), 'anime.fkn.app').toHaveCount(0)
  const files = await trackerFiles(page)
  expect(files.length, 'the control: the tracker\'s files read').toBeGreaterThan(0)
  for (const [site, row] of [['movies', 'Popular movies'], ['series', 'Popular shows']] as const) {
    const at = siteOrigin(site)
    await page.route(url => url.href.startsWith(at), route => route.continue())
    // a page of the site's origin that starts no app, so nothing reads the tracker's files before they are written
    await page.route(`${at}/blank`, route => route.fulfill({ contentType: 'text/html', body: '<title>blank</title>' }))
    await page.goto(`${at}/blank`)
    await writeTrackerFiles(page, files)
    expect((await trackerFiles(page)).length, `the control: ${site}.fkn.app holds them`).toBe(files.length)
    await page.goto(`${at}/`)
    await expect(homeRow(page, row).locator('.category-item').first()).toBeVisible({ timeout: 60_000 })
    await page.waitForTimeout(3_000)
    await expect(reading(page), `${site}.fkn.app`).toHaveCount(0)
  }
})

test('For you opens on demand in Search and the optional Home row, with one request for both', async ({ page }) => {
  test.setTimeout(120_000)
  const requests: number[][] = []
  await page.route('https://graphql.anilist.co/', route => {
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type' }
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
    const ids = route.request().postDataJSON().variables.ids
    requests.push(ids)
    return route.fulfill({ json: { data: { Page: { media: Object.values(RECOMMENDED) } } }, headers })
  })
  expect(await watch(page, 'anilist:154587')).toBe(true)
  await page.goto(origin + '/settings#tracking')
  await page.getByRole('switch', { name: 'Show Coming up and For you on Home' }).check({ timeout: 8000 })
  await page.goto(origin)
  const row = page.locator('[data-discovery]')
  await expect(heading(page)).toBeVisible({ timeout: 30_000 })
  await expect(row.getByRole('button', { name: 'Coming up' })).toHaveAttribute('aria-pressed', 'true')
  expect((await box(row)).y).toBeGreaterThan((await box(heading(page))).y)
  expect((await box(row)).y).toBeLessThan((await box(season(page))).y)
  expect(requests).toEqual([])
  await row.getByRole('button', { name: 'For you', exact: true }).click()
  const pick = row.locator('.category-item').first()
  await expect(pick).toBeVisible()
  const title = await pick.locator('.title-text').textContent()
  expect(requests).toEqual([[154587]])
  await row.getByRole('link', { name: 'Recommended for you' }).click()
  await expect(page).toHaveURL(origin + '/search?view=for-you')
  const grid = page.locator('[data-for-you] .grid')
  await expect(grid.locator('.category-item .title').first()).toHaveText(title!)
  await grid.locator('a.link').first().click()
  await expect(page.locator('.modal')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page).toHaveURL(origin + '/search?view=for-you')
  await expect(grid).toBeVisible()
  await page.getByRole('switch', { name: 'Show Coming up and For you on Home' }).uncheck()
  await page.getByRole('button', { name: 'Browse', exact: true }).click()
  await expect(grid).toHaveCount(0)
  await expect(page).toHaveURL(origin + '/search')
  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByRole('button', { name: 'For you', exact: true }).click()
  await expect(grid.locator('.category-item').first()).toBeVisible()
  expect(await overflowX(page)).toBe(0)
  await page.getByLabel('Search by title', { exact: true }).fill('Frieren')
  await expect(grid).toHaveCount(0)
  await expect(page).toHaveURL(/search\?q=Frieren/)
  await page.goto(origin)
  await expect(heading(page)).toBeVisible({ timeout: 30_000 })
  await expect(row).toHaveCount(0)
  expect(requests).toEqual([[154587]])
})

test('unfinished, unlisted videos keep their own bars and links through Home and Continue without adding a list entry', async ({ page }) => {
  test.setTimeout(90_000)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.addInitScript(() => {
    if (location.pathname !== '/' || localStorage.getItem('stub.player.continue')) return
    const now = Date.now()
    const shows = [
      { at: now, id: 12, title: 'Unlisted series', episode: 3 },
      { at: now - 2000, id: 13, title: 'Unlisted film', episode: 1 },
      { at: now - 33 * 86400_000, id: 14, title: 'Last month', episode: 8 },
    ]
    localStorage.setItem('stub.player.positions', JSON.stringify(shows.map(({ at, id }) => ['nf:' + id, 630, 1000, at])))
    localStorage.setItem('stub.player.continue', JSON.stringify(shows.map(({ at, id, title, episode }) => ({
      uri: `ag:(jw:${id})`, at,
      video: { title, episode, episodeUri: `ag:(nf:${id})`, source: `nf:${id}`, categories: [id === 13 ? 'MOVIE' : 'SERIES'] },
    })).reverse()))
  })
  await page.goto(origin + '/')
  const row = page.locator('[data-continue-watching]')
  const check = async (cards: Locator, home = false) => {
    const link = (card: Locator) => home ? card.locator('a.link') : card
    await expect(cards.locator('.title')).toHaveText(['Unlisted series', 'Unlisted film'], { timeout: 30_000 })
    await expect(link(cards.first())).toHaveAttribute('href', '/watch/ag:(jw:12)/ag:(nf:12)')
    await expect(link(cards.last())).toHaveAttribute('href', '/watch/ag:(jw:13)/ag:(nf:13)')
    for (const card of await cards.all()) {
      const progress = card.getByRole('progressbar', { name: 'Watched' })
      await expect(progress).toHaveAttribute('aria-valuenow', '63')
      const track = await box(card)
      const bar = await box(progress)
      expect(Math.abs(bar.width - track.width * 0.63)).toBeLessThan(2)
      expect(Math.abs(bar.y + bar.height - track.y - track.height)).toBeLessThan(2)
    }
  }
  await check(row.locator('.category-item'), true)
  await page.setViewportSize({ width: 1440, height: 900 })
  const poster = row.locator('.category-item').first()
  await expect(poster).toHaveCSS('width', '250px')
  await poster.hover()
  const at = await box(poster)
  await page.mouse.move(at.x + at.width / 2 + 10, at.y + at.height / 2 + 10, { steps: 4 })
  const preview = page.locator('.title-hovercard')
  await expect(preview.getByRole('link', { name: /Unlisted series/ })).toHaveAttribute('href', '/watch/ag:(jw:12)/ag:(nf:12)')
  await page.mouse.move(0, 0)
  await expect(preview).toHaveCount(0)
  await page.setViewportSize({ width: 390, height: 844 })
  await heading(page).click()
  await expect(page).toHaveURL(origin + '/continue')
  await check(page.locator('.grid a.card'))
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('stub.player.positions') ?? '[]').length)).toBe(3)
  await page.goto(origin + '/list')
  await expect(page.getByText('No results found.', { exact: true })).toBeVisible({ timeout: 30_000 })
  await expect(page.getByText('Unlisted series', { exact: true })).toHaveCount(0)
  await expect(page.getByText('Unlisted film', { exact: true })).toHaveCount(0)
})

const seedPauseList = async (page: Page) => {
  await page.setViewportSize({ width: 320, height: 780 })
  await page.route(origin + '/seed', route => route.fulfill({ contentType: 'text/html', body: '<body></body>' }))
  await page.goto(origin + '/seed')
  await page.evaluate(async () => {
    const root = await navigator.storage.getDirectory()
    const folder = await (await root.getDirectoryHandle('tracking', { create: true })).getDirectoryHandle('v1', { create: true })
    const write = async (directory: FileSystemDirectoryHandle, name: string, data: unknown) => {
      const out = await (await directory.getFileHandle(name, { create: true })).createWritable()
      await out.write(JSON.stringify(data))
      await out.close()
    }
    const device = 'preview-device'
    const entry = (id: number, title: string, at: number) => {
      const field = (value: string | number) => ({ value, stamp: { at, by: device } })
      return { id: String(id), ids: ['anilist:' + id], fields: {
        title: field(title), status: field('WATCHING'), progress: field(2), type: field('TV'),
      } }
    }
    await write(folder, 'device.json', { id: device, scope: 'device', uploaded: 0 })
    await write(await folder.getDirectoryHandle('devices', { create: true }), device + '.json', {
      version: 1, device, clock: Date.now(), entries: [
        entry(1, 'Cowboy Bebop', Date.now() - 45 * 86400_000),
        entry(154587, 'Frieren', Date.now()),
      ],
    })
  })
  const status = () => page.evaluate(async () => {
    const root = await navigator.storage.getDirectory()
    const folder = await (await (await root.getDirectoryHandle('tracking')).getDirectoryHandle('v1')).getDirectoryHandle('devices')
    const data = JSON.parse(await (await (await folder.getFileHandle('preview-device.json')).getFile()).text())
    return Object.fromEntries(data.entries.map((entry: { id: string, fields: { status: { value: string } } }) => [entry.id, entry.fields.status.value]))
  })
  return status
}

test('Check and pause saves an inactive show without another click when automatic pausing is on', async ({ page }) => {
  test.setTimeout(120_000)
  const status = await seedPauseList(page)
  await page.goto(origin + '/settings#tracking')
  const control = page.getByRole('switch', { name: /Pause inactive/ })
  await control.click()
  await expect(control).toBeChecked({ timeout: 30_000 })
  const start = page.getByRole('button', { name: 'Check and pause' })
  await expect(start).toBeEnabled({ timeout: 30_000 })
  expect(await status()).toEqual({ 1: 'WATCHING', 154587: 'WATCHING' })
  await start.click()
  const panel = page.locator('[data-pause-review]')
  await expect(panel.getByRole('button', { name: 'Close' })).toBeVisible({ timeout: 60_000 })
  await expect(panel.getByRole('status')).toHaveText('Paused 1')
  await expect(panel.getByRole('listitem')).toHaveCount(1)
  await expect(panel.getByRole('listitem')).toContainText('Cowboy Bebop')
  await expect(panel.getByRole('listitem')).toContainText('Stub · Paused')
  await expect(panel.getByRole('button', { name: 'Pause listed titles' })).toHaveCount(0)
  expect(await status()).toEqual({ 1: 'PAUSED', 154587: 'WATCHING' })
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0)
  await panel.getByRole('button', { name: 'Close' }).click()
  await expect(start).toBeFocused()
  await expect(control).toBeChecked()
})

test('Check now previews an old anime before changing the device list and works with automatic pause off', async ({ page }) => {
  test.setTimeout(140_000)
  const status = await seedPauseList(page)
  await page.goto(origin + '/settings#tracking')
  const check = page.getByRole('button', { name: 'Check now' })
  const panel = page.locator('[data-pause-review]')
  await check.click()
  const title = panel.getByRole('listitem')
  await expect(panel.getByRole('status')).toContainText('Titles to pause', { timeout: 60_000 })
  await expect(title).toHaveCount(1)
  await expect(title).toContainText('Cowboy Bebop')
  await expect(title).toContainText('Watching → Paused')
  await expect(title).toContainText('Stub')
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0)
  expect(await status()).toEqual({ 1: 'WATCHING', 154587: 'WATCHING' })
  await panel.getByRole('button', { name: 'Close' }).click()
  await expect(check).toBeFocused()
  await check.click()
  await panel.getByRole('button', { name: 'Pause listed titles' }).click({ timeout: 60_000 })
  await expect(panel.getByRole('status')).toHaveText('Saved', { timeout: 50_000 })
  expect(await status()).toEqual({ 1: 'PAUSED', 154587: 'WATCHING' })
  await expect(page.getByRole('switch', { name: /Pause inactive/ })).not.toBeChecked()
})

test('Sequels You Missed waits for opt-in, shows released unlisted sequels and keeps Home working without AniList', async ({ page }) => {
  test.setTimeout(120_000)
  const requests: number[][] = []
  let fail = false
  await page.route('https://graphql.anilist.co/', route => {
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type' }
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
    const { query, variables } = route.request().postDataJSON()
    if (!query.includes('MissedSequels')) return route.abort()
    requests.push(variables.ids)
    if (fail) return route.fulfill({ status: 503, headers })
    const sequel = (id: number, status = 'FINISHED') => ({
      relationType: 'SEQUEL', node: {
        type: 'ANIME', id, isAdult: false, format: 'TV', status, episodes: 12,
        title: { english: 'Another season ' + id }, coverImage: { large: 'https://example.org/cover.jpg' },
      },
    })
    const edges = [sequel(900001), sequel(900001), sequel(154587), sequel(900002, 'NOT_YET_RELEASED')]
    return route.fulfill({ json: { data: { Page: { media: [{ id: 154587, relations: { edges } }] } } }, headers })
  })
  expect(await watch(page, 'anilist:154587')).toBe(true)
  const row = page.locator('[data-missed-sequels]')
  await page.goto(origin)
  await expect(heading(page)).toBeVisible({ timeout: 30_000 })
  await expect(row).toHaveCount(0)
  expect(requests).toEqual([])
  await page.goto(origin + '/settings#tracking')
  const toggle = page.getByRole('switch', { name: 'Show Sequels You Missed on Home' })
  await expect(toggle).not.toBeChecked()
  await toggle.check()
  await page.goto(origin)
  await expect(row.locator('.category-item')).toHaveCount(1, { timeout: 30_000 })
  await expect(row.locator('.title-text')).toHaveText('Another season 900001')
  await expect(row.locator('a.link')).toHaveAttribute('href', /anilist:900001/)
  expect(requests).toEqual([[154587]])
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(row.locator('.title-text')).toBeVisible()
  expect(await overflowX(page)).toBe(0)
  fail = true
  await page.reload()
  await expect(heading(page)).toBeVisible({ timeout: 30_000 })
  await expect.poll(() => requests.length, { timeout: 30_000 }).toBe(2)
  await expect(row).toHaveCount(0)
})
