import type { AddressInfo } from 'node:net'
import type { Locator, Page } from '@playwright/test'

import { expect as baseExpect, test as base } from '@playwright/test'
import { createReadStream, existsSync, mkdtempSync, rmSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, extname, join, relative, resolve } from 'node:path'
import { build } from 'vite-plus'

import { LANGUAGE_KEY, offerEveryLanguage } from './languages'
import { drawMontserrat } from './montserrat'
import { workerFakes } from './worker-fakes'

// APP-1444 (a release calendar page): /calendar on the four sites, built and served as tests/sites.spec.ts builds them,
// each picked by its host. The rig records no airing times, so each test gives AniList its own week at the fetch level
// (`specAnilist` in tests/fake-fetch.ts) and holds the page's clock at Wednesday 16 December 2026, 18:00 in Paris.

const expect = baseExpect.configure({ timeout: 30_000 })

const ROOT = join(import.meta.dirname, '..')
const TYPES: Record<string, string> = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png',
  '.ico': 'image/x-icon', '.svg': 'image/svg+xml',
}
let port: string

const test = base.extend<object, { app: void }>({
  // oxlint-disable-next-line no-empty-pattern -- Playwright refuses a fixture whose first parameter is not an object pattern
  app: [async ({}, use) => {
    const dir = mkdtempSync(join(tmpdir(), 'stub-calendar-'))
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
    await new Promise<void>(done => server.listen(0, '127.0.0.1', done))
    port = String((server.address() as AddressInfo).port)
    await use()
    await new Promise(done => server.close(done))
    rmSync(dir, { recursive: true, force: true })
  }, { scope: 'worker', auto: true, timeout: 300_000 }],
})
test.describe.configure({ mode: 'parallel', timeout: 180_000 })
test.use({ timezoneId: 'Europe/Paris' })

test.beforeEach(async ({ page }) => {
  await page.route(url => url.port !== port, route => route.abort())
  // a page of each site's origin that starts no app, so a spec writes its week before the app reads it
  await page.route(url => url.pathname === '/blank', route => route.fulfill({ contentType: 'text/html', body: '<title>blank</title>' }))
  await drawMontserrat(page)
})

const at = (host: string, path = '/') => `http://${host}:${port}${path}`

// A listing can settle only after the worker has heard from every source or reached its deadline.
const SETTLED = { timeout: 45_000 }

/** Wednesday 16 December 2026, 18:00 in Paris. */
const NOW = Date.UTC(2026, 11, 16, 17)
/** `hours`:`minutes` on `day` December 2026 in Paris, a winter time (UTC+1). */
const paris = (day: number, hours: number, minutes = 0) => Date.UTC(2026, 11, day, hours - 1, minutes)

type Made = { title: string, at: number, episode?: number, sequel?: boolean }

const LONG = 'Spec Long Title That Runs Over More Than One Line In A Column'
/** The week from today in Paris: today's three after 18:00, a busy Saturday, an empty Monday, and two past the span. */
const WEEK: Made[] = [
  { title: 'Spec Evening', at: paris(16, 19, 30) },
  { title: LONG, at: paris(16, 21) },
  { title: 'Spec Late Night', at: paris(16, 23, 59) },
  ...[14, 15, 16, 17].map((hour, index) => ({ title: `Spec Thursday ${index + 1}`, at: paris(17, hour, 30) })),
  { title: 'Spec Friday Midnight', at: paris(18, 0) },
  { title: 'Spec Friday', at: paris(18, 16, 30) },
  ...Array.from({ length: 16 }, (_, index) => ({ title: `Spec Saturday ${index + 1}`, at: paris(19, 14 + Math.floor(index / 2), index % 2 ? 30 : 0) })),
  ...[14, 18, 22].map((hour, index) => ({ title: `Spec Sunday ${index + 1}`, at: paris(20, hour) })),
  ...[15, 19].map((hour, index) => ({ title: `Spec Tuesday ${index + 1}`, at: paris(22, hour) })),
  { title: 'Spec Next Wednesday', at: paris(23, 0) },
  { title: 'Spec Next Thursday', at: paris(24, 15) },
]
/** How many releases each of the seven days from today holds in Paris. */
const PER_DAY = [3, 4, 2, 16, 3, 0, 2]

/** A long run of an earlier season, which no browse of the season lists: AniList answers it by its id alone. */
const LONG_RUN: Made = { title: 'Spec Long Run', at: paris(19, 10), episode: 1160 }

/** A work as AniList answers it, with its next episode. */
const anilistWork = ({ title, at, episode = 11, sequel }: Made, id: number) => ({
  id, type: 'ANIME', format: 'TV', status: 'RELEASING', episodes: episode > 24 ? null : 24, isAdult: false, popularity: 1_000_000 - id,
  title: { english: title }, coverImage: { extraLarge: `https://cover.spec.test/${id}.webp` },
  nextAiringEpisode: { episode, airingAt: Math.floor(at / 1000) },
  ...sequel && { relations: { edges: [{ relationType: 'SEQUEL', node: {
    id: 900001, type: 'ANIME', format: 'TV', title: { english: 'Spec Sequel' },
  } }] } },
})

/** Writes `works` as AniList's season and LONG_RUN as a work it answers by id, the season's browse `held` or not. */
const writeAnilist = (page: Page, works: Made[], held = false) => page.evaluate(async anilist => {
  const directory = await (await navigator.storage.getDirectory()).getDirectoryHandle('spec', { create: true })
  const writable = await (await directory.getFileHandle('anilist.json', { create: true })).createWritable()
  await writable.write(JSON.stringify(anilist))
  await writable.close()
}, { season: works.map((made, index) => anilistWork(made, 990_001 + index)), more: [anilistWork(LONG_RUN, 990_900)], held })

/** Writes `works` as AniList's season and LONG_RUN as a work it answers by id, holds the clock, and opens `path`. */
const open = async (page: Page, { host = 'stub.localhost', path = '/calendar', works = WEEK, language, held }: { host?: string, path?: string, works?: Made[], language?: string, held?: boolean } = {}) => {
  await page.clock.setFixedTime(NOW)
  await page.goto(at(host, '/blank'))
  await writeAnilist(page, works, held)
  if (language) await page.evaluate(({ language, key }) => localStorage.setItem(key, language), { language, key: LANGUAGE_KEY })
  await page.goto(at(host, path))
}

const days = (page: Page) => page.locator('section.day')
const cards = (day: Locator) => day.locator('a.card')
const titlesIn = (day: Locator) => cards(day).locator('.title').allTextContents()
const step = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const filter = (page: Page, name: string) => page.locator('.tabs').getByRole('button', { name, exact: true })
const overflowX = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
const boxes = (locator: Locator) => locator.evaluateAll(elements => elements.map(element => {
  const { x, y, width, height } = element.getBoundingClientRect()
  return { x: Math.round(x), y: Math.round(y), width: Math.round(width), height: Math.round(height) }
}))

test('Home leaves releases to the standalone Calendar on desktop and mobile', async ({ page }) => {
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 844 })
    await open(page, { path: '/' })
    const season = page.getByRole('heading', { name: 'Current season' })
    await expect(season).toBeVisible()
    await expect(page.locator('.home-row .category-item').first()).toBeVisible()
    const calendar = page.locator('[data-home-calendar], .home-row a[href="/calendar"]')
    await expect(calendar).toHaveCount(0)
    for (const name of ['Anime', 'Series', 'Reads', 'All']) {
      await page.locator('.category-bar').getByRole('button', { name, exact: true }).click()
      await expect(calendar).toHaveCount(0)
    }
    expect(await overflowX(page)).toBe(0)
    if (width < 1024) await page.getByRole('button', { name: 'Sites' }).click()
    await page.getByRole('link', { name: 'Calendar', exact: true }).click()
    await expect(page).toHaveURL(at('stub.localhost', '/calendar'))
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Calendar')
  }
})

/** Every release shown, by the day its section names, as `YYYY-MM-DD: title`. */
const shown = (page: Page) => days(page).evaluateAll(sections => sections.flatMap(section =>
  [...section.querySelectorAll('a.card .title')].map(title => `${section.getAttribute('data-day')}: ${title.textContent}`)))

// The week and month read public date ranges. The season and the viewer's list still come from the worker.
const schedule = async (page: Page, fail = false) => {
  const requests: { page: number, start: number, end: number }[] = []
  await page.route('https://graphql.anilist.co/**', route => {
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'accept, content-type', 'access-control-allow-methods': 'POST, OPTIONS' }
    const request = route.request()
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers, body: '' })
    const { query, variables } = request.postDataJSON()
    if (!query.includes('CalendarAirings')) return route.fallback()
    expect(request.headers().referer).toBeUndefined()
    expect(Object.keys(variables).sort()).toEqual(['end', 'page', 'start'])
    requests.push(variables)
    if (fail) return route.fulfill({ status: 503, headers, body: '' })
    const airingSchedules = [
      [990001, 10, paris(14, 0)], [990001, 11, paris(16, 20)], [990001, 12, paris(23, 18)],
      [990900, 1160, LONG_RUN.at], [990900, 1161, paris(26, 10)],
    ].map(([mediaId, episode, time]) => ({ mediaId, episode, airingAt: time! / 1000, media: { idMal: null } }))
    return route.fulfill({ headers, json: { data: { Page: { pageInfo: { hasNextPage: false }, airingSchedules } } } })
  })
  return requests
}

test('Week starts on Monday, updates an airing time and keeps the month selection after closing a preview', async ({ page }) => {
  const requests = await schedule(page)
  await page.setViewportSize({ width: 1440, height: 901 })
  await open(page)
  const views = page.getByRole('group', { name: 'View' })
  await expect(views.getByRole('button', { name: '7 days' })).toHaveAttribute('aria-pressed', 'true')
  await expect(cards(days(page).first())).toHaveCount(3)
  expect(requests).toEqual([])
  await step(page, 'Week').click()
  await expect(days(page).first()).toHaveAttribute('data-day', '2026-12-14')
  await expect(days(page).first().locator('.aired')).toHaveText('Aired')
  await expect(days(page).first().locator('.when time')).toHaveText('12:00 AM')
  await expect(days(page).nth(2).locator('.when time')).toHaveText(['8:00 PM', '9:00 PM', '11:59 PM'])
  expect(requests).toEqual([{ page: 1, start: paris(14, 0) / 1000 - 1, end: paris(21, 0) / 1000 }])
  await step(page, 'Month').click()
  const cell = (day: number) => page.locator(`.month button[data-day="2026-12-${day}"]`)
  await expect(cell(16)).toHaveAttribute('aria-current', 'date')
  await expect(cell(19).locator('.thumb')).toHaveCount(3)
  await expect(cell(19).locator('.count')).toHaveText('+13')
  await cell(19).click()
  await expect(cards(days(page))).toHaveCount(16)
  await page.keyboard.press('ArrowRight')
  await expect(cell(20)).toBeFocused()
  await expect(cell(20)).toHaveAttribute('aria-pressed', 'true')
  await expect(page).toHaveURL(/\/calendar\?view=month&date=2026-12-20$/)
  await cards(days(page)).first().click()
  await expect(page.locator('.modal h2.title')).toHaveText('Spec Sunday 1')
  await page.keyboard.press('Escape')
  await expect(cell(20)).toHaveAttribute('aria-pressed', 'true')
  await expect(cards(days(page))).toHaveCount(3)
  expect(requests).toHaveLength(2)
  await page.reload()
  await expect(cell(20)).toHaveAttribute('aria-pressed', 'true')
  await step(page, 'Next month').click()
  await expect(page.locator('.span')).toHaveText('January 2027')
  await step(page, 'Today').click()
  await expect(cell(16)).toHaveAttribute('aria-pressed', 'true')
  await step(page, '7 days').click()
  await expect(page).toHaveURL(at('stub.localhost', '/calendar'))
})

test('the monthly calendar includes a planned title outside this season and filters without refetching', async ({ page }) => {
  const requests = await schedule(page)
  await open(page)
  await page.goto(at('stub.localhost', '/title/anilist:990900'))
  await setStatus(page, 'Plan to watch')
  await page.goto(at('stub.localhost', '/calendar?view=month&date=2026-12-26'))
  await expect(page.getByText(LONG_RUN.title, { exact: true })).toBeVisible()
  await filter(page, 'Plan to watch').click()
  await expect(cards(days(page)).locator('.episode')).toContainText('1161')
  await filter(page, 'Watching').click()
  await expect(cards(days(page))).toHaveCount(0)
  await filter(page, 'My list').click()
  await expect(cards(days(page))).toHaveCount(1)
  for (const width of [1920, 1280, 390, 320]) {
    await page.setViewportSize({ width, height: 844 })
    expect(await overflowX(page), String(width)).toBe(0)
    await expect(page.locator('.month .cell[aria-pressed="true"]')).toBeVisible()
  }
  expect(requests).toHaveLength(1)
})

test('a failed weekly schedule keeps known times and does not report empty days as certain', async ({ page }) => {
  await schedule(page, true)
  await open(page, { path: '/calendar?view=week' })
  await expect(page.getByText('Some releases may be missing.')).toBeVisible()
  await expect(days(page).nth(2).locator('.when time')).toHaveText(['7:30 PM', '9:00 PM', '11:59 PM'])
  await expect(page.locator('.days')).not.toHaveAttribute('aria-busy', SETTLED)
  await expect(page.locator('.day .none')).toHaveCount(0)
})

test('the busy week reads as seven columns at 1920 px and as one list at 1024 and 390, today first, every day\'s name in sight while the long day scrolls', async ({ page }) => {
  test.setTimeout(300_000)
  for (const [width, height] of [[1920, 1080], [1024, 800], [390, 844]] as const) {
    const where = `${width} px`
    await page.setViewportSize({ width, height })
    await open(page)
    await expect(cards(days(page).nth(3)), where).toHaveCount(16)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Calendar')
    expect(await days(page).evaluateAll(sections => sections.map(section => section.getAttribute('data-day'))), where)
      .toEqual(['2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20', '2026-12-21', '2026-12-22'])
    for (const [index, count] of PER_DAY.entries()) await expect(cards(days(page).nth(index)), `${where}, day ${index}`).toHaveCount(count)
    await expect(days(page).nth(5).locator('.none'), `${where}: an empty day says so`).toHaveText('No releases', SETTLED)
    expect(await titlesIn(days(page).first()), `${where}: today's, by time, 23:59 still today`).toEqual(['Spec Evening', LONG, 'Spec Late Night'])
    expect(await titlesIn(days(page).nth(2)), `${where}: midnight is the next day's`).toEqual(['Spec Friday Midnight', 'Spec Friday'])
    await expect(days(page).first().getByRole('heading', { level: 2 }), `${where}: today marked`).toHaveAttribute('aria-current', 'date')
    await expect(page.getByRole('heading', { level: 2 })).toHaveCount(7)
    await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1)
    // the rule at the time now, before what is still to come and out of what is read
    const rule = days(page).first().locator('.now')
    await expect(rule).toHaveText('6:00 PM')
    await expect(rule).toHaveAttribute('aria-hidden', 'true')
    expect(await rule.evaluate(element => element.parentElement === element.closest('ol')!.firstElementChild && element.nextElementSibling?.matches('a.card')), `${where}: before the first release`).toBe(true)
    expect(await cards(days(page).first()).first().locator('time').getAttribute('datetime'), `${where}: each time carries its instant`).toBe(new Date(WEEK[0]!.at).toISOString())
    await expect(page.locator('.zone')).toHaveText('Times in Central European Standard Time (GMT+1)')
    await expect(page.locator('.tabs'), `${where}: no list, no filter`).toHaveCount(0)

    const placed = await boxes(days(page))
    if (width === 1920) {
      expect(new Set(placed.map(({ y }) => y)).size, `${where}: side by side`).toBe(1)
      expect(placed.map(({ x }) => x), `${where}: today first`).toEqual(placed.map(({ x }) => x).sort((a, b) => a - b))
      expect(new Set(placed.map(({ height }) => height)).size, `${where}: stretched to the long day's`).toBe(1)
      await expect(days(page).first().getByRole('heading', { level: 2 })).toHaveText('16 Wed', { useInnerText: true })
    } else {
      expect(new Set(placed.map(({ x }) => x)).size, `${where}: one under another`).toBe(1)
      expect(placed.map(({ y }) => y), where).toEqual(placed.map(({ y }) => y).sort((a, b) => a - b))
      await expect(days(page).first().getByRole('heading', { level: 2 })).toHaveText('Wednesday, December 16', { useInnerText: true })
    }
    expect(await overflowX(page), `${where}: nothing scrolls sideways`).toBe(0)

    // scrolled to the long day's middle: its name, and in the columns every day's, held under the header
    const header = (await page.locator('header').boundingBox())!
    await cards(days(page).nth(3)).nth(10).scrollIntoViewIfNeeded()
    await page.evaluate(() => scrollBy(0, 200))
    const held = await boxes(page.getByRole('heading', { level: 2 }))
    const shownNames = width === 1920 ? held : [held[3]!]
    for (const name of shownNames) {
      expect(name.y, `${where}: a day's name under the header`).toBeGreaterThanOrEqual(Math.floor(header.y + header.height))
      expect(name.y, `${where}: and in sight`).toBeLessThan(header.y + header.height + 2)
    }
  }
})

test('under FKN\'s docked bar the long day\'s name holds under the header the bar moves down', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 800 })
  await open(page)
  await expect(cards(days(page).nth(3))).toHaveCount(16)
  await page.evaluate(() => document.documentElement.style.setProperty('--fkn-inset-top', '48px'))
  await cards(days(page).nth(3)).nth(10).scrollIntoViewIfNeeded()
  await page.evaluate(() => scrollBy(0, 200))
  const header = (await page.locator('header').boundingBox())!
  expect(header.y, 'the control: the bar moved the header').toBe(48)
  expect(Math.round((await days(page).nth(3).getByRole('heading', { level: 2 }).boundingBox())!.y)).toBe(Math.round(header.y + header.height))
})

test('the steps: Previous week and Today wait on the first week, Next week leads on while a release lies past the week shown, by keys alone', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await open(page)
  await expect(cards(days(page).first())).toHaveCount(3)
  await expect(step(page, 'Previous week'), 'nothing that aired is known').toHaveAttribute('aria-disabled', 'true')
  await expect(step(page, 'Today'), 'today shown').toHaveAttribute('aria-disabled', 'true')
  await expect(step(page, 'Next week'), 'releases past the week').not.toHaveAttribute('aria-disabled')
  // a disabled step stays a Tab stop and does nothing
  await page.locator('h1').click()
  for (let presses = 0; presses < 40 && !await step(page, 'Previous week').evaluate(button => button === document.activeElement); presses++) await page.keyboard.press('Tab')
  await expect(step(page, 'Previous week')).toBeFocused()
  expect(await step(page, 'Previous week').evaluate(button => button.matches(':focus-visible') && getComputedStyle(button).outlineStyle !== 'none'), 'its focus ring').toBe(true)
  await page.keyboard.press('Enter')
  await expect(days(page).first()).toHaveAttribute('data-day', '2026-12-16')
  await page.keyboard.press('Tab')
  await page.keyboard.press('Tab')
  await expect(step(page, 'Next week')).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(days(page).first()).toHaveAttribute('data-day', '2026-12-23')
  expect(await shown(page)).toEqual(['2026-12-23: Spec Next Wednesday', '2026-12-24: Spec Next Thursday'])
  await expect(step(page, 'Next week'), 'nothing known past it').toHaveAttribute('aria-disabled', 'true', SETTLED)
  await expect(step(page, 'Previous week')).not.toHaveAttribute('aria-disabled', 'true')
  await expect(step(page, 'Today')).not.toHaveAttribute('aria-disabled', 'true')
  await expect(page.locator('.days .now'), 'no rule away from today').toHaveCount(0)
  await page.keyboard.press('Enter')
  await expect(days(page).first(), 'a disabled Next week does nothing').toHaveAttribute('data-day', '2026-12-23')
  await page.keyboard.press('Shift+Tab')
  await expect(step(page, 'Today')).toBeFocused()
  await page.keyboard.press('Space')
  await expect(days(page).first()).toHaveAttribute('data-day', '2026-12-16')
  await expect(step(page, 'Today'), 'focus stays where it was').toBeFocused()
  await expect(step(page, 'Today')).toHaveAttribute('aria-disabled', 'true')
})

test('Escape from a second preview reached by a relation card returns to the calendar', async ({ page }) => {
  await open(page, { works: [{ title: 'Spec Original', at: paris(16, 19), sequel: true }] })
  const release = cards(days(page).first()).first()
  await release.click()
  const preview = page.locator('.modal')
  await expect(preview.locator('h2.title')).toHaveText('Spec Original')
  await preview.locator('a.relation-card').filter({ hasText: 'Spec Sequel' }).click()
  await expect(preview.locator('h2.title')).toHaveText('Spec Sequel')
  await expect(preview.locator('a.relation-card').filter({ hasText: 'Spec Third' })).toBeVisible()
  await expect(preview, 'focus returns to the box when the card disappears').toBeFocused()
  await page.keyboard.press('Escape')
  await expect(page).toHaveURL(at('stub.localhost', '/calendar'))
  await expect(preview).toHaveCount(0)
  await expect(release).toBeFocused()

  // Open the same preview by keyboard. Escape in the relation graph must close only the graph.
  await page.keyboard.press('Enter')
  await preview.locator('[data-franchise-open]').click()
  const graph = page.locator('[data-franchise] .sheet')
  await expect(graph).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(graph).toHaveCount(0)
  await expect(preview.locator('h2.title')).toHaveText('Spec Original')
  const relation = preview.locator('a.relation-card').filter({ hasText: 'Spec Sequel' })
  await relation.focus()
  await page.keyboard.press('Enter')
  await expect(preview.locator('h2.title')).toHaveText('Spec Sequel')
  await expect(preview).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(release).toBeFocused()
})

// a preview opened from the calendar was drawn over home, and closing it lost the calendar (measured live, 2026-12-13)
test('a release opens its preview over the calendar, and Escape, its cross, a click outside it and Back each close it to the week and the place it was opened from, after a reload too', async ({ page }) => {
  test.setTimeout(300_000)
  const height = 800
  await page.setViewportSize({ width: 1024, height })
  // next week's Saturday as busy as this one's, so the page scrolls on it
  const saturday = Array.from({ length: 16 }, (_, index) => ({ title: `Spec Next Saturday ${index + 1}`, at: paris(26, 14 + Math.floor(index / 2), index % 2 ? 30 : 0) }))
  await open(page, { works: [...WEEK, ...saturday] })
  await expect(cards(days(page).nth(3))).toHaveCount(16)
  await step(page, 'Next week').click()
  await expect(days(page).nth(3)).toHaveAttribute('data-day', '2026-12-26')
  await expect(cards(days(page).nth(3))).toHaveCount(16)
  // every release known, so the empty days above Saturday say so before its place is read
  await expect(page.locator('.days')).not.toHaveAttribute('aria-busy', SETTLED)
  const release = cards(days(page).nth(3)).nth(10)
  await release.scrollIntoViewIfNeeded()
  const y = await page.evaluate(() => scrollY)
  expect(y, 'the control: the release is down the page').toBeGreaterThan(300)

  const preview = page.locator('.modal')
  const week = days(page).first().getByRole('heading', { level: 2 })
  const calendar = at('stub.localhost', '/calendar?week=1')
  const opens = async (way: string) => {
    await release.click()
    await expect(page, way).toHaveURL(/\/media\//)
    await expect(preview.locator('h2.title'), way).toHaveText('Spec Next Saturday 11', { timeout: 30_000 })
    await expect(days(page).first(), `${way}: the week under it`).toHaveAttribute('data-day', '2026-12-23')
  }
  const closed = async (way: string, place = true) => {
    await expect(page, way).toHaveURL(calendar)
    await expect(preview, way).toHaveCount(0)
    await expect(week, way).toHaveText('Wednesday, December 23', { useInnerText: true })
    if (place) await expect.poll(() => page.evaluate(() => scrollY), `${way}: where it was`).toBe(y)
  }
  for (const [way, close] of [
    ['Escape', () => page.keyboard.press('Escape')],
    ['its cross', () => preview.locator('> button.close').click()],
    ['a click outside it', () => page.locator('[data-party-scroll]').click({ position: { x: 4, y: height / 2 } })],
    ['Back', () => page.goBack()],
  ] as const) {
    await opens(way)
    await close()
    await closed(way)
  }

  // a reload draws the preview over the same week again, as over a search; Back then loads the calendar's own entry
  for (const [way, close, place] of [['Escape after a reload', () => page.keyboard.press('Escape'), true], ['Back after a reload', () => page.goBack(), false]] as const) {
    await opens(way)
    await page.reload()
    await expect(preview.locator('h2.title'), way).toHaveText('Spec Next Saturday 11', { timeout: 30_000 })
    await expect(days(page).first(), `${way}: the week under it`).toHaveAttribute('data-day', '2026-12-23')
    await expect(cards(days(page).nth(3)), `${way}: drawn again under it`).toHaveCount(16)
    await close()
    await closed(way, place)
  }
})

test('while the season\'s listing is still out no day says it has nothing and Next week waits on no answer, then the week lands', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  // nothing past the week, so Next week has something to turn off once the listing lands
  const week = WEEK.slice(0, -2)
  await open(page, { works: week, held: true })
  await expect(days(page)).toHaveCount(7)
  // the worker's first answer, the listing still out, comes well within this
  await page.waitForTimeout(3_000)
  await expect(page.locator('a.card'), 'the control: AniList\'s answer is held').toHaveCount(0)
  await expect(page.locator('section.day .none'), 'no day said to be empty before it is known').toHaveCount(0)
  await expect(step(page, 'Next week'), 'what lies past the week is not known yet').not.toHaveAttribute('aria-disabled')
  await expect(step(page, 'Previous week'), 'nothing that aired is known, held or not').toHaveAttribute('aria-disabled', 'true')
  await expect(page.locator('.days'), 'the days still being filled').toHaveAttribute('aria-busy', 'true')
  await writeAnilist(page, week)
  await expect(cards(days(page).nth(3))).toHaveCount(16)
  await expect(page.locator('section.day .none'), 'Monday alone').toHaveCount(1, SETTLED)
  await expect(page.locator('.days')).not.toHaveAttribute('aria-busy')
  await expect(days(page).nth(5).locator('.none')).toHaveText('No releases')
  await expect(step(page, 'Next week'), 'nothing known past the week').toHaveAttribute('aria-disabled', 'true')
})

/** Sets the work of the title page `page` is on to `status` through its row, once every list has answered. */
const setStatus = async (page: Page, status: string) => {
  const row = page.locator('.actions .tracking-compact')
  await expect(row.locator('select[name="compact-status"]')).toBeEnabled({ timeout: 30_000 })
  await expect(row.locator('[data-chip].loading')).toHaveCount(0, { timeout: 30_000 })
  await row.locator('select[name="compact-status"]').selectOption({ label: status })
  await expect(row.getByRole('status')).toHaveText('Saved to Stub', { timeout: 30_000 })
}

/** Sets the work behind the calendar's card `title` to `status` through its title page's row. */
const track = async (page: Page, title: string, status: string) => {
  await page.goto(at('stub.localhost', '/calendar'))
  const href = (await page.locator('a.card', { has: page.getByText(title, { exact: true }) }).getAttribute('href'))!
  await page.goto(at('stub.localhost', `/title/${href.split('/')[2]}`))
  await setStatus(page, status)
}

test('the filter: everything to begin with, then My list, Watching with Rewatching, and Planning, kept across a reload, each work of the lists marked as on it, a long run of an earlier season among them', async ({ page }) => {
  test.setTimeout(400_000)
  await page.setViewportSize({ width: 1440, height: 900 })
  await open(page)
  await expect(cards(days(page).nth(3))).toHaveCount(16)
  await expect(page.locator('.tabs'), 'the control: no list, no filter').toHaveCount(0)
  await expect(page.getByText(LONG_RUN.title), 'the control: no browse of the season lists the long run').toHaveCount(0)
  for (const [title, status] of [['Spec Evening', 'Watching'], ['Spec Thursday 1', 'Rewatching'], ['Spec Saturday 1', 'Plan to watch'], ['Spec Sunday 1', 'Paused']] as const) {
    await track(page, title, status)
  }
  await page.goto(at('stub.localhost', '/title/anilist:990900'))
  await setStatus(page, 'Watching')

  await page.goto(at('stub.localhost', '/calendar'))
  await expect(page.locator('.tabs .tab')).toHaveText(['All', 'My list', 'Watching', 'Plan to watch'])
  await expect(filter(page, 'All')).toHaveAttribute('aria-pressed', 'true')
  // stub's own list names no schedule, so the long run comes from stub's data, asked as Continue watching asks it
  await expect(page.getByText(LONG_RUN.title, { exact: true }), 'a long run the viewer watches').toHaveCount(1)
  await expect.poll(async () => (await shown(page)).length, { message: 'everything', timeout: 60_000 }).toBe(WEEK.length - 2 + 1)
  const marked = page.locator('a.card', { has: page.getByRole('img', { name: 'On my list', exact: true }) }).locator('.title')
  await expect(marked).toHaveText(['Spec Evening', 'Spec Thursday 1', LONG_RUN.title, 'Spec Saturday 1', 'Spec Sunday 1'])

  await filter(page, 'My list').click()
  await expect(filter(page, 'My list')).toHaveAttribute('aria-pressed', 'true')
  await expect(filter(page, 'All')).toHaveAttribute('aria-pressed', 'false')
  expect(await shown(page)).toEqual(['2026-12-16: Spec Evening', '2026-12-17: Spec Thursday 1', `2026-12-19: ${LONG_RUN.title}`, '2026-12-19: Spec Saturday 1', '2026-12-20: Spec Sunday 1'])
  await filter(page, 'Watching').click()
  const watching = ['2026-12-16: Spec Evening', '2026-12-17: Spec Thursday 1', `2026-12-19: ${LONG_RUN.title}`]
  expect(await shown(page), 'Rewatching with Watching').toEqual(watching)
  await page.reload()
  await expect(filter(page, 'Watching'), 'kept across a reload, as the other view choices are').toHaveAttribute('aria-pressed', 'true')
  await expect.poll(() => shown(page), { timeout: 60_000 }).toEqual(watching)
  await filter(page, 'Plan to watch').click()
  // the season's listing lands after the asks of the listed works
  await expect.poll(() => shown(page), { timeout: 60_000 }).toEqual(['2026-12-19: Spec Saturday 1'])
  await expect(days(page).first().locator('.none')).toHaveText('No releases', { timeout: 60_000 })
  await expect(step(page, 'Next week'), 'nothing planned past the week').toHaveAttribute('aria-disabled', 'true')
  // by keys alone
  await filter(page, 'Plan to watch').focus()
  await page.keyboard.press('Shift+Tab')
  await page.keyboard.press('Shift+Tab')
  await expect(filter(page, 'My list')).toBeFocused()
  expect(await filter(page, 'My list').evaluate(button => button.matches(':focus-visible') && getComputedStyle(button).outlineStyle !== 'none'), 'its focus ring').toBe(true)
  await page.keyboard.press('Space')
  await expect(filter(page, 'My list')).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('Shift+Tab')
  await page.keyboard.press('Enter')
  await expect(filter(page, 'All')).toHaveAttribute('aria-pressed', 'true')
  expect((await shown(page)).length).toBe(WEEK.length - 2 + 1)
  for (const tab of await page.locator('.tabs .tab').all()) expect((await tab.boundingBox())!.height, 'a finger\'s target').toBeGreaterThanOrEqual(44)
})

test('the filter reads as My list\'s own pills, in a language whose All of a list\'s statuses is not its All of a category', async ({ page }) => {
  test.setTimeout(240_000)
  await page.setViewportSize({ width: 1440, height: 900 })
  await open(page)
  await track(page, 'Spec Evening', 'Watching')
  await page.evaluate(key => localStorage.setItem(key, 'fr'), LANGUAGE_KEY)
  await page.goto(at('stub.localhost', '/list'))
  await expect(page.locator('.tabs .tab')).toHaveCount(6)
  await expect(page.locator('.medium'), 'the control: no book listed, so the watched lists\' words').toHaveCount(0)
  const [watching, planning, , , , all] = await page.locator('.tabs .tab > span:first-child').allTextContents()
  const heading = await page.getByRole('heading', { level: 1 }).textContent()
  expect(all, 'the control: in French').toBe('Tous')
  await page.goto(at('stub.localhost', '/calendar'))
  await expect(page.locator('.tabs .tab')).toHaveText([all!, heading!, watching!, planning!])
})

for (const [zone, today, expected] of [
  ['Europe/Paris', '2026-12-16', ['2026-12-17: Spec Morning', '2026-12-17: Spec Afternoon', '2026-12-18: Spec Midnight']],
  ['America/Los_Angeles', '2026-12-16', ['2026-12-16: Spec Morning', '2026-12-17: Spec Afternoon', '2026-12-17: Spec Midnight']],
  ['Asia/Tokyo', '2026-12-17', ['2026-12-17: Spec Morning', '2026-12-18: Spec Afternoon', '2026-12-18: Spec Midnight']],
] as const) {
  test.describe(`in ${zone}`, () => {
    test.use({ timezoneId: zone })
    test(`days are ${zone}'s own, today first`, async ({ page }) => {
      await page.setViewportSize({ width: 1440, height: 900 })
      await open(page, { works: [
        { title: 'Spec Morning', at: Date.UTC(2026, 11, 17, 7, 30) },
        { title: 'Spec Afternoon', at: Date.UTC(2026, 11, 17, 16, 30) },
        { title: 'Spec Midnight', at: Date.UTC(2026, 11, 17, 23) },
      ] })
      await expect(page.locator('a.card')).toHaveCount(3)
      await expect(days(page).first()).toHaveAttribute('data-day', today)
      expect(await shown(page)).toEqual(expected)
    })
  })
}

test('stub and anime answer, series and movies go home and show no way in', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  for (const host of ['stub.localhost', 'anime.localhost']) {
    await open(page, { host })
    await expect(page.getByRole('heading', { level: 1 }), host).toHaveText('Calendar')
    await expect(page, host).toHaveURL(at(host, '/calendar'))
    await expect(page.locator('header').getByRole('link', { name: 'Calendar', exact: true }), host).toBeVisible()
  }
  for (const host of ['series.localhost', 'movies.localhost']) {
    await open(page, { host })
    await expect(page, host).toHaveURL(at(host, '/'))
    await expect(page.locator('.home-row').first(), host).toBeVisible()
    await expect(page.locator('header .actions a[href="/calendar"]'), `${host}: no icon`).toHaveCount(0)
    await page.setViewportSize({ width: 390, height: 844 })
    await page.getByRole('button', { name: 'Sites' }).click()
    await expect(page.getByRole('menu').getByRole('link')).toHaveText(['Movies', 'Series', 'Anime', 'Manga', 'Webtoons', 'All'])
    await expect(page.getByRole('menu').locator('a[href="/calendar"]'), `${host}: nor in the menu`).toHaveCount(0)
    await page.keyboard.press('Escape')
    await page.setViewportSize({ width: 1440, height: 900 })
  }
})

test('the header\'s icon, from 1024 px, and Calendar in the wordmark\'s menu, below 1240 px, each land on the calendar', async ({ page }) => {
  test.setTimeout(300_000)
  for (const host of ['stub.localhost', 'anime.localhost']) {
    for (const [width, icon, menu] of [[1920, true, false], [1266, true, false], [1240, true, false], [1239, true, true], [1024, true, true], [1023, false, true], [390, false, true], [320, false, true]] as const) {
      const where = `${host} at ${width}`
      await page.setViewportSize({ width, height: 800 })
      await open(page, { host, path: '/settings' })
      await expect(page.getByRole('heading', { name: 'Settings' }), where).toBeVisible()
      const link = page.locator('header .actions').getByRole('link', { name: 'Calendar', exact: true })
      await (icon ? expect(link, where).toBeVisible() : expect(link, where).toBeHidden())
      await (menu ? expect(page.getByRole('button', { name: 'Sites' }), where).toBeVisible() : expect(page.getByRole('button', { name: 'Sites' }), where).toBeHidden())
      if (icon) {
        const { width: side, height } = (await link.boundingBox())!
        expect([side, height], `${where}: My list's size`).toEqual([40, 40])
        await link.click()
        await expect(page, where).toHaveURL(at(host, '/calendar'))
        await expect(page.getByRole('heading', { level: 1 }), where).toHaveText('Calendar')
        await page.goto(at(host, '/settings'))
      }
      if (menu) {
        await page.getByRole('button', { name: 'Sites' }).click()
        const item = page.getByRole('menu').getByRole('link', { name: 'Calendar', exact: true })
        await expect(page.getByRole('menu').getByRole('link')).toHaveText(['Movies', 'Series', 'Anime', 'Manga', 'Webtoons', 'All', ...width < 630 ? ['My list'] : [], 'Calendar'])
        await item.click()
        await expect(page, where).toHaveURL(at(host, '/calendar'))
        await expect(page.getByRole('menu'), `${where}: a pick closes it`).toHaveCount(0)
        await expect(page.getByRole('heading', { level: 1 }), where).toHaveText('Calendar')
      }
      expect(await overflowX(page), `${where}: nothing scrolls sideways`).toBe(0)
    }
  }
})

test('without site links, My list and Calendar move into one menu below 630 px', async ({ page }) => {
  test.setTimeout(240_000)
  for (const [width, icon] of [[1920, true], [1024, true], [1023, true], [769, true], [768, true], [630, true], [629, false], [480, false], [390, false], [320, false]] as const) {
    const where = `${width} px`
    await page.setViewportSize({ width, height: 800 })
    await open(page, { host: '127.0.0.1', path: '/settings' })
    await expect(page.getByRole('heading', { name: 'Settings' }), where).toBeVisible()
    await expect(page.locator('header .sites-toggle'), `${where}: no site switcher`).toHaveCount(0)
    const link = page.locator('header .actions').getByRole('link', { name: 'Calendar', exact: true })
    const list = page.locator('header .actions').getByRole('link', { name: 'My list', exact: true })
    await (icon ? expect(link, where).toBeVisible() : expect(link, where).toBeHidden())
    await (icon ? expect(list, `${where}: beside My list's`).toBeVisible() : expect(list, `${where}: as My list's`).toBeHidden())
    expect(await overflowX(page), `${where}: nothing scrolls sideways`).toBe(0)
    const toggle = page.getByRole('button', { name: 'Menu', exact: true })
    if (!icon) {
      await expect(toggle, where).toBeVisible()
      const button = (await toggle.boundingBox())!
      expect(button.height, where).toBeGreaterThanOrEqual(44)
      expect(button.width, where).toBeGreaterThanOrEqual(width < 340 ? 32 : 40)
      await toggle.click()
      const menu = page.getByRole('menu')
      await expect(menu.getByRole('link')).toHaveText(['My list', 'Calendar'])
      for (const item of await menu.getByRole('link').all()) expect((await item.boundingBox())!.height).toBeGreaterThanOrEqual(44)
      await page.keyboard.press('Escape')
      await expect(toggle).toBeFocused()
      await toggle.click()
      await menu.getByRole('link', { name: 'My list', exact: true }).click()
      await expect(page).toHaveURL(at('127.0.0.1', '/list'))
      await expect(menu).toHaveCount(0)
      await toggle.click()
      await menu.getByRole('link', { name: 'Calendar', exact: true }).click()
      await expect(page).toHaveURL(at('127.0.0.1', '/calendar'))
      await expect(menu).toHaveCount(0)
      expect(await overflowX(page), where).toBe(0)
      continue
    }
    await expect(toggle).toHaveCount(0)
    const [start, search, actions] = await Promise.all([page.locator('header .start'), page.getByRole('textbox', { name: 'Search', exact: true }), page.locator('header .actions')].map(async box => (await box.boundingBox())!))
    expect(search!.width, `${where}: the search keeps My list's 200 px floor`).toBeGreaterThanOrEqual(200)
    expect(start!.x + start!.width, `${where}: nothing overlaps`).toBeLessThanOrEqual(search!.x)
    expect(search!.x + search!.width, `${where}: nothing overlaps`).toBeLessThanOrEqual(actions!.x)
    await link.click()
    await expect(page, where).toHaveURL(at('127.0.0.1', '/calendar'))
    await expect(page.getByRole('heading', { level: 1 }), where).toHaveText('Calendar')
  }
})

test('the standalone menu keeps a usable target and clears Search at both ends of the size slider', async ({ page }) => {
  await page.addInitScript(() => {
    if (window !== parent) return
    localStorage.setItem('stub.navigation.buttons', 'on')
    localStorage.setItem('stub.appearance.size', location.search.includes('large') ? '140' : '80')
  })
  for (const size of ['small', 'large']) {
    await open(page, { host: '127.0.0.1', path: '/settings?' + size })
    await expect(page.locator('html')).toHaveCSS('font-size', size === 'large' ? '14px' : '8px')
    for (const width of [320, 339, 340, 360, 389, 390, 408, 410, 420, 421, 479, 480, 629]) {
      const where = size + ' at ' + width
      await page.setViewportSize({ width, height: 820 })
      await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))))
      const toggle = page.getByRole('button', { name: 'Menu', exact: true })
      await expect(toggle).toBeVisible()
      const button = (await toggle.boundingBox())!
      expect(button.height, where).toBeGreaterThanOrEqual(44)
      expect(button.width, where).toBeGreaterThanOrEqual(width < 340 ? 32 : 40)
      if (width === 320 || width === 390) {
        await toggle.click()
        const menu = page.getByRole('menu')
        await expect(menu).toBeVisible()
        for (const item of await menu.getByRole('link').all()) expect((await item.boundingBox())!.height, where).toBeGreaterThanOrEqual(44)
        await page.keyboard.press('Escape')
        await expect(toggle).toBeFocused()
      }
      const parts = await page.locator('header').evaluate(header => [...header.children]
        .filter(item => item.matches('.start, .search, .search-toggle, .actions'))
        .map(el => el.getBoundingClientRect()).filter(rect => rect.width)
        .map(box => [box.left, box.right]).sort((a, b) => a[0]! - b[0]!))
      expect(parts, where).toHaveLength(3)
      expect(parts.every(([start, end], i) => start! >= (parts[i - 1]?.[1] ?? 0) && end! <= width), JSON.stringify({ where, parts })).toBe(true)
    }
  }
})

test('in Arabic the page reads right to left: today on the right, the steps mirrored, nothing sideways', async ({ page }) => {
  for (const [width, height] of [[1920, 1080], [390, 844]] as const) {
    await page.setViewportSize({ width, height })
    await open(page, { language: 'ar' })
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl')
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('التقويم')
    await expect(cards(days(page).nth(3))).toHaveCount(16)
    const placed = await boxes(days(page))
    if (width === 1920) expect(placed.map(({ x }) => x), 'today on the right, the days leftwards').toEqual(placed.map(({ x }) => x).sort((a, b) => b - a))
    const [previous, next] = [await boxes(step(page, 'الأسبوع السابق')), await boxes(step(page, 'الأسبوع التالي'))]
    expect(previous[0]!.x, `${width}: Previous week at the right`).toBeGreaterThan(next[0]!.x)
    expect(await step(page, 'الأسبوع السابق').locator('svg').evaluate(svg => getComputedStyle(svg).scale), 'its arrow points right').toBe('-1 1')
    const title = cards(days(page).first()).first()
    const [cover, words] = [(await title.locator('.cover').boundingBox())!, (await title.locator('.title').boundingBox())!]
    if (width < 1140) expect(cover.x, `${width}: the cover at the start, on the right`).toBeGreaterThan(words.x)
    // the words themselves, not their boxes: a Latin title starts at the right too, where the episode under it starts
    const ends = await title.evaluate(card => {
      const right = (selector: string) => {
        const range = document.createRange()
        range.selectNodeContents(card.querySelector(selector)!)
        return range.getBoundingClientRect().right
      }
      return { episode: right('.episode'), title: right('.title') }
    })
    expect(Math.abs(ends.title - ends.episode), `${width}: a title starts where its episode does`).toBeLessThan(2)
    expect(await overflowX(page), `${width}: nothing scrolls sideways`).toBe(0)
  }
})

test('every word reads at 4.5 to 1 or more on what is under it, measured on the computed colours', async ({ page }) => {
  for (const [width, height] of [[1920, 1080], [390, 844]] as const) {
    await page.setViewportSize({ width, height })
    await open(page)
    await expect(cards(days(page).nth(3))).toHaveCount(16)
    await expect(days(page).nth(5).locator('.none'), 'the empty day\'s line, measured too').toBeVisible(SETTLED)
    const lowest = await page.evaluate(() => {
      const parse = (value: string) => (value.match(/[\d.]+/g) ?? []).map(Number) as [number, number, number, number?]
      const luminance = ([red, green, blue]: number[]) => {
        const channel = (value: number) => { const c = value / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4 }
        return 0.2126 * channel(red!) + 0.7152 * channel(green!) + 0.0722 * channel(blue!)
      }
      // the colour under an element: each background from the page's up to it, laid over the one under it
      const under = (element: Element) => {
        const chain: Element[] = []
        for (let at: Element | null = element; at; at = at.parentElement) chain.unshift(at)
        return chain.reduce((ground, at) => {
          const [red, green, blue, alpha = 1] = parse(getComputedStyle(at).backgroundColor)
          return [red!, green!, blue!].map((value, index) => alpha * value + (1 - alpha) * ground[index]!)
        }, [15, 15, 15])
      }
      const ratio = (element: Element) => {
        const [red, green, blue, alpha = 1] = parse(getComputedStyle(element).color)
        const ground = under(element)
        const text = [red!, green!, blue!].map((value, index) => alpha * value + (1 - alpha) * ground[index]!)
        const [a, b] = [luminance(text), luminance(ground)].sort((x, y) => y - x)
        return (a! + 0.05) / (b! + 0.05)
      }
      const read = ['h1', '.span', '.zone', '.step', 'h2', '.when', '.title', '.episode', '.none', '.now']
      return read.map(selector => [selector, Math.min(...[...document.querySelectorAll(selector)].filter(element => element.getBoundingClientRect().width).map(ratio))] as const)
    })
    for (const [selector, ratio] of lowest) expect(ratio, `${width} px: ${selector}`).toBeGreaterThanOrEqual(4.5)
  }
})

test('the optional Home row shows upcoming posters and Calendar opens a dated agenda', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await open(page, { path: '/settings#tracking' })
  const toggle = page.getByRole('switch', { name: 'Show Coming up and For you on Home' })
  await expect(toggle).toBeVisible({ timeout: 8000 })
  await expect(toggle).not.toBeChecked()
  await toggle.check()
  await page.goto(at('stub.localhost'))
  const row = page.locator('[data-discovery]')
  await expect(row.getByRole('button', { name: 'Coming up' })).toHaveAttribute('aria-pressed', 'true')
  const first = row.locator('.category-item').first()
  await expect(first.locator('.title')).toHaveText('Spec Evening')
  await expect(first.locator('time')).toHaveText(/Today.*7:30/)
  expect((await first.boundingBox())!.width).toBe(150)
  await expect(row.locator('a.link').first()).toHaveAttribute('href', /\/media\/.+\/spec-evening$/)
  await expect(page.locator('[data-home-calendar]')).toHaveCount(0)
  expect(await overflowX(page)).toBe(0)
  await page.setViewportSize({ width: 1440, height: 900 })
  await expect.poll(async () => (await first.boundingBox())?.width).toBe(250)
  await page.locator('.category-bar').getByRole('button', { name: 'Reads' }).click()
  await expect(row).toHaveCount(0)
  await page.locator('.category-bar').getByRole('button', { name: 'Anime' }).click()
  await row.getByRole('link', { name: 'Calendar' }).click({ timeout: 8000 })
  await expect(page).toHaveURL(at('stub.localhost', '/calendar'))
  const dates = page.locator('[data-calendar-dates] button')
  await expect(dates).toHaveCount(7)
  await dates.nth(1).click()
  await expect(days(page)).toHaveCount(1)
  await expect(days(page)).toHaveAttribute('data-day', '2026-12-17')
  await expect(cards(days(page))).toHaveCount(4)
  await expect(page).toHaveURL(/date=2026-12-17/)
  await cards(days(page)).first().click()
  await expect(page.locator('.modal h2.title')).toHaveText('Spec Thursday 1')
  await page.keyboard.press('Escape')
  await expect(dates.nth(1)).toHaveAttribute('aria-pressed', 'true')
  await page.reload()
  await expect(dates.nth(1)).toHaveAttribute('aria-pressed', 'true')
  await page.setViewportSize({ width: 320, height: 710 })
  expect(await overflowX(page)).toBe(0)
  await dates.nth(5).click()
  await expect(days(page)).toHaveAttribute('data-day', '2026-12-21')
  await step(page, '7 days').click()
  await expect(days(page)).toHaveCount(7)
  await expect(page).toHaveURL(at('stub.localhost', '/calendar'))
  await dates.nth(5).click()
  await step(page, 'Month').click()
  await expect(page).toHaveURL(url => url.searchParams.get('view') === 'month' && url.searchParams.get('date') === '2026-12-21')
  await expect(page.locator('.month button[data-day="2026-12-21"]')).toHaveAttribute('aria-pressed', 'true')
  await page.goto(at('stub.localhost', '/settings#tracking'))
  await expect(toggle).toBeChecked()
  await toggle.uncheck()
  await page.goto(at('stub.localhost'))
  await expect(page.locator('.home-row .category-item').first()).toBeVisible()
  await expect(row).toHaveCount(0)
})
