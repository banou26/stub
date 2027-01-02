import type { AddressInfo } from 'node:net'
import type { Frame, Locator, Page } from '@playwright/test'
import type { ExpiredTrackers, SimklFixture } from './title-page-sessions'

import { chromium, expect, firefox, test as base } from '@playwright/test'
import { createReadStream, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, extname, join, relative, resolve } from 'node:path'
import { build } from 'vite-plus'

import SEASONS from '../src/generated/anime-seasons'
import { ENABLED_PLUGINS_KEY } from '../src/plugin-list'
import { DISABLED_SOURCES_KEY } from '../src/sources/disabled-sources'
import { HIDDEN_ICONS_KEY } from '../src/sources/hidden-icons'
import { PLAY_ORDER_KEY } from '../src/sources/play-order'
import { DISPLAY_MODE_KEY } from '../src/router/search/display'
import { recordId, seasonKey } from '../src/sources/offline/normalize'
import { READING_SITES } from '../src/sources/reading/sites'
import { mediaSeasonNow } from '../src/sources/season'
import { COMPACT_PREFS_KEY } from '../src/tracking/compact-prefs'
import { SITE_STATUS_KEY } from '../src/tracking/site-status'
import { ACCOUNT_RELEASES, FREE_RELEASES, SPEC_ACCOUNT_KEY } from './fake-plugins'
import { catalogues, english, englishIn, LANGUAGE_KEY, offerEveryLanguage, PSEUDO } from './languages'
import { drawMontserrat } from './montserrat'
import { holdMissingSources, workerFakes } from './worker-fakes'
import { websitePrompts } from './website-prompts'
import { NO_SOCIAL_ACCESS } from './social-access'

// The title page as anime.fkn.app serves it, built and served the way tests/settings.spec.ts does: every
// request that leaves this origin is refused, so the works are the season the bundled catalogue lists,
// AniList answers each of them with Cowboy Bebop's credits and one sequel, Spec Sequel, AniZip with 26
// episodes and Frieren's ids, AnimeThemes with Frieren's song credits, IMDb answers
// Breaking Bad, TMDB Squid Game's three seasons, the first two with one episode each, and Frieren's one,
// TVmaze Spec Maze's two seasons, and MyAnimeList Cowboy Bebop's title and credits pages for mal:1
// (tests/fake-fetch.ts). Every catalogue and the pseudo-language are offered (tests/languages.ts), so a test picks one by
// its setting, and a browser in English, as every other test's, gets English.

const ROOT = join(import.meta.dirname, '..')
const TYPES: Record<string, string> = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png',
  '.ico': 'image/x-icon', '.svg': 'image/svg+xml',
}
let origin: string
let dir: string

// In one worker the file took 26 minutes on CI, so its tests run in parallel, each worker building once. The build is
// a worker fixture and not a beforeAll: Playwright deals a parallel file with a beforeAll out in one block of tests a
// worker and a shard, where without one each test goes to the next free worker.
const test = base.extend<object, { app: void }>({
  // oxlint-disable-next-line no-empty-pattern -- Playwright refuses a fixture whose first parameter is not an object pattern
  app: [async ({}, use) => {
    dir = mkdtempSync(join(tmpdir(), 'stub-title-'))
    const plugins = join(ROOT, 'src', 'plugins')
    const fetch = join(ROOT, 'src', 'utils', 'fetch')
    const sessions = join(ROOT, 'src', 'tracking', 'session-frames')
    await build({
      configFile: join(ROOT, 'vite.config.ts'),
      root: ROOT,
      logLevel: 'error',
      worker: { plugins: workerFakes },
      // the player page too, which `npm run build` leaves to the lib build
      build: { outDir: dir, emptyOutDir: true, rollupOptions: { input: { main: join(ROOT, 'index.html'), embed: join(ROOT, 'embed.html') } } },
      plugins: [websitePrompts, offerEveryLanguage(), {
        name: 'spec-fake-plugins',
        enforce: 'pre',
        resolveId: (source, importer) => {
          if (source === '@fkn/lib/packages' && importer?.includes('/@banou/social/')) return join(ROOT, 'tests', 'fake-social.ts')
          if (source === '@fkn/lib' && importer === join(ROOT, 'src', 'router', 'read', 'plugin-reader.tsx')) {
            return join(ROOT, 'tests', 'chapter-packages.ts')
          }
          const path = importer && resolve(dirname(importer), source)
          return path === plugins ? join(ROOT, 'tests', 'fake-plugins.ts')
            : path === fetch ? join(ROOT, 'tests', 'fake-fetch.ts')
            : path === sessions && importer === join(ROOT, 'src', 'tracking', 'site-sessions.ts') ? join(ROOT, 'tests', 'title-page-sessions.ts')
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
test.describe.configure({ mode: 'parallel' })

test.beforeEach(async ({ page }) => {
  await page.route(url => !url.href.startsWith(origin), route => route.abort())
  await drawMontserrat(page)
})

const overflowX = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
const modal = (page: Page) => page.locator('.modal')
const heading = (page: Page) => page.getByRole('heading', { level: 1 })

/** Opens the modal of the first work the home page lists, and returns its title once drawn. */
const openModal = async (page: Page) => {
  await page.goto(`${origin}/`)
  const card = page.locator('.home-row').first().locator('a[href^="/media/"]').first()
  await expect(card).toBeVisible({ timeout: 30_000 })
  await page.goto(`${origin}${await card.getAttribute('href')}`)
  const title = modal(page).locator('h2.title')
  await expect(title).toHaveText(/\S/, { timeout: 30_000 })
  return (await title.textContent())!
}

/** Draws the white Play button alone over pure white, and expects each edge darker than white and its inside white. */
const expectEdge = async (page: Page, play: Locator, where: string, hover = false) => {
  await play.scrollIntoViewIfNeeded()
  // The hero can add a second Play right against the test button and paint over its edge.
  await page.addStyleTag({ content: 'html, body { background: #fff !important } body * { visibility: hidden } [data-edge], [data-edge] * { visibility: visible }' })
  // A title arriving between the measurement and the screenshot can move the button.
  // Take a new measurement in that case. Never retry a failed colour check.
  let shot!: { x: number, y: number, width: number, height: number, png: string }
  await expect(async () => {
    await play.evaluate(element => element.setAttribute('data-edge', ''))
    if (hover) await play.hover()
    const box = (await play.boundingBox())!
    const png = (await page.screenshot({ animations: 'disabled' })).toString('base64')
    expect(await play.boundingBox(), `${where}: the button stayed in place`).toEqual(box)
    shot = { ...box, png }
  }).toPass({ timeout: 5000 })
  expect(shot.y + shot.height, `${where}: the button is on screen`).toBeLessThanOrEqual(page.viewportSize()!.height)
  const { edge, inside } = await page.evaluate(async ({ png, x, y, width, height }) => {
    const bitmap = await createImageBitmap(new Blob([Uint8Array.from(atob(png), char => char.charCodeAt(0))], { type: 'image/png' }))
    const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d')!
    context.drawImage(bitmap, 0, 0)
    const pixel = (px: number, py: number) => context.getImageData(px, py, 1, 1).data.slice(0, 3)
    const brightest = (px: number, py: number) => Math.max(...pixel(px, py))
    const darkest = (px: number, py: number) => Math.min(...pixel(px, py))
    const [midX, midY, right, bottom] = [Math.floor(x + width / 2), Math.floor(y + height / 2), x + width, y + height]
    // each edge's 1 px ring falls on one or both of these two pixels, wherever the edge sits inside a pixel
    const edges = [
      [brightest(Math.floor(x - 1), midY), brightest(Math.floor(x), midY)],
      [brightest(Math.floor(right), midY), brightest(Math.floor(right + 1), midY)],
      [brightest(midX, Math.floor(y - 1)), brightest(midX, Math.floor(y))],
      [brightest(midX, Math.floor(bottom)), brightest(midX, Math.floor(bottom + 1))],
    ]
    const inside = [darkest(Math.ceil(x) + 3, midY), darkest(Math.floor(right) - 4, midY), darkest(midX, Math.ceil(y) + 3), darkest(midX, Math.floor(bottom) - 4)]
    return { edge: Math.max(...edges.map(pair => Math.min(...pair))), inside: Math.min(...inside) }
  }, shot)
  expect(edge, `${where}: the edge is darker than white`).toBeLessThanOrEqual(250)
  expect(inside, `${where}: the inside stays white`).toBeGreaterThanOrEqual(254)
}

test('More details opens the page, and Back returns to the modal', async ({ page }) => {
  const title = await openModal(page)
  await modal(page).getByRole('link', { name: 'More details' }).click()
  await expect(page).toHaveURL(/\/title\/ag:\(/)
  await expect(modal(page)).toHaveCount(0)
  await expect(heading(page)).toHaveText(title)
  await page.goBack()
  await expect(page).toHaveURL(/\/media\/ag:\(/)
  await expect(modal(page).locator('h2.title')).toHaveText(title)
})

test('the tab names the work the preview and the page show, and reads Stub again back home', async ({ page }) => {
  const title = await openModal(page)
  await expect(page).toHaveTitle(`${title} - Stub`)
  await modal(page).getByRole('link', { name: 'More details' }).click()
  await expect(heading(page)).toHaveText(title)
  await expect(page).toHaveTitle(`${title} - Stub`)
  await page.locator('header a.logo').click()
  await expect(page).toHaveURL(`${origin}/`)
  await expect(page.locator('a[href^="/media/"]').first()).toBeVisible()
  await expect(page).toHaveTitle('Stub')
})

/**
 * Presses Back from inside the page in the very moment it first draws each text of `drawn` in its selector on an address
 * holding `path`, before that drawing's effects have run, and resolves to the address once the frame after the Back has
 * run its own.
 */
const backOnDraw = (page: Page, path: string, drawn: Record<string, string>) =>
  page.evaluate(({ path, drawn }) => new Promise<string>(resolve => {
    new MutationObserver((_, observer) => {
      const shown = Object.entries(drawn).every(([selector, text]) => document.querySelector(selector)?.textContent?.includes(text))
      if (!location.pathname.includes(path) || !shown) return
      observer.disconnect()
      addEventListener('popstate', () => requestAnimationFrame(() => setTimeout(() => resolve(location.pathname))), { once: true })
      history.back()
    }).observe(document.body, { childList: true, subtree: true })
  }), { path, drawn })

test('Back pressed as the page draws the answer that grows its address returns to the modal', async ({ page }) => {
  const title = await openModal(page)
  // AnimeThemes answers the page and not the modal, so its songs and the address they grow come in one drawing
  const back = backOnDraw(page, '/title/', { '[data-themes]': 'Yuusha' })
  await modal(page).getByRole('link', { name: 'More details' }).click()
  expect(await back).toMatch(/^\/media\//)
  await expect(modal(page).locator('h2.title')).toHaveText(title)
})

const SEQUEL = 'ag:(anilist:900001)'
// Spec Sequel's address once AnimeThemes has answered for it
const SEQUEL_GROWN = 'ag:(anilist:900001,animethemes:900001)'

for (const [way, sequel] of [
  ['a relation card', (page: Page) => page.locator('[data-relations] a.relation-card')],
  ['a series graph node', async (page: Page) => {
    await page.locator('[data-franchise-open]').click()
    return page.locator('.work-node[title="Spec Sequel"]')
  }],
] as const) {
  test(`on the page, ${way} opens the work's page at its canonical address`, async ({ page }) => {
    await page.goto(`${origin}/`)
    // the season's row, as openModal takes it: Popular shows draws its cards a few frames sooner, and its first is a
    // JustWatch series, with no series graph
    const card = page.locator('.home-row').first().locator('a[href^="/media/"]').first()
    await expect(card).toBeVisible({ timeout: 30_000 })
    const address = `${origin}${(await card.getAttribute('href'))!.replace('/media/', '/title/')}`
    await page.goto(address)
    await expect(page.locator('[data-franchise-open]'), `the series graph's button on ${address}`).toBeVisible({ timeout: 30_000 })

    const link = await sequel(page)
    await expect(link).toHaveAttribute('href', `/title/${SEQUEL}/spec-sequel`)
    // the page grows the link's address in place once AnimeThemes answers, which can be before any read of it, so every
    // address the page takes is kept, and read once it has grown
    const addresses: string[] = []
    page.on('framenavigated', frame => { if (frame === page.mainFrame()) addresses.push(frame.url()) })
    const entries = await page.evaluate(() => history.length)
    const [opened, grown] = [`${origin}/title/${SEQUEL}/spec-sequel`, `${origin}/title/${SEQUEL_GROWN}/spec-sequel`]
    await link.click()
    await expect(page).toHaveURL(grown)
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', grown)
    expect(addresses, 'the link\'s address').toContain(opened)
    expect(addresses.slice(addresses.indexOf(opened)), 'the link\'s address, then the grown one').toEqual([opened, grown])
    expect(await page.evaluate(() => history.length), 'one entry').toBe(entries + 1)
    await expect(page.locator('[data-franchise]'), 'the series graph, closed').toHaveCount(0)
    await expect(heading(page)).toHaveText('Spec Sequel')
    await expect(modal(page)).toHaveCount(0)
  })
}

test('STUB-389: relation graph edge labels stay clear of nodes and each other at 1440 px and stay readable at 390 px', async ({ page }) => {
  const measureGraph = () => page.evaluate(() => {
    const sheet = document.querySelector('[data-franchise] .sheet')!.getBoundingClientRect()
    const nodes = [...document.querySelectorAll('[data-franchise] .work-node')].map(el => el.getBoundingClientRect())
    const labels = [...document.querySelectorAll('[data-franchise] .edge-label')].map(el => ({
      text: el.textContent?.trim() ?? '',
      rect: el.getBoundingClientRect(),
    }))
    const intersects = (a: DOMRect, b: DOMRect) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top
    const nodeOverlaps = labels.flatMap(label =>
      nodes.filter(node => intersects(label.rect, node)).map(() => label.text))
    const labelOverlaps: string[] = []
    for (let i = 0; i < labels.length; i++) {
      for (let j = i + 1; j < labels.length; j++) {
        if (intersects(labels[i]!.rect, labels[j]!.rect)) labelOverlaps.push(`${labels[i]!.text}<>${labels[j]!.text}`)
      }
    }
    return { sheetWidth: sheet.width, minNodeWidth: Math.min(...nodes.map(n => n.width)), labelCount: labels.length, nodeOverlaps, labelOverlaps }
  })

  for (const [width, height] of [[1440, 900], [390, 844]] as const) {
    await page.setViewportSize({ width, height })
    await page.goto(`${origin}/title/ag:(anilist:900020)`)
    await page.locator('[data-franchise-open]').click()
    await expect(page.locator('[data-franchise] .work-node').first()).toBeVisible({ timeout: 30_000 })
    await expect(page.locator('[data-franchise] .edge-label')).toHaveCount(3, { timeout: 30_000 })
    await page.waitForTimeout(300)

    const initial = await measureGraph()
    expect(initial.labelCount, `${width}px initial`).toBe(3)
    expect(initial.nodeOverlaps, `${width}px initial node overlaps`).toEqual([])
    expect(initial.labelOverlaps, `${width}px initial label overlaps`).toEqual([])
    if (width === 390) {
      expect(initial.sheetWidth).toBeGreaterThanOrEqual(370)
      expect(initial.minNodeWidth).toBeGreaterThanOrEqual(100)
    }

    for (const box of await page.locator('[data-franchise] .kinds input[type="checkbox"]').all()) {
      if (!await box.isChecked()) await box.check()
    }
    await expect(page.locator('[data-franchise] .edge-label')).toHaveCount(5, { timeout: 30_000 })
    await page.waitForTimeout(300)

    const expanded = await measureGraph()
    expect(expanded.labelCount, `${width}px expanded`).toBe(5)
    expect(expanded.nodeOverlaps, `${width}px expanded node overlaps`).toEqual([])
    expect(expanded.labelOverlaps, `${width}px expanded label overlaps`).toEqual([])
    if (width === 390) expect(expanded.minNodeWidth).toBeGreaterThanOrEqual(100)

    await page.keyboard.press('Escape')
  }
})

test('a title opened from a relation starts fresh: what was opened on the last one does not carry over', async ({ page }) => {
  await page.goto(`${origin}/title/${SEQUEL}`)
  await expect(heading(page)).toHaveText('Spec Sequel', { timeout: 30_000 })
  await page.getByRole('button', { name: 'Expand' }).click()
  await expect(page.getByRole('button', { name: 'Collapse' })).toBeVisible()
  await page.locator('[data-relations] a.relation-card').filter({ hasText: 'Spec Third' }).click()
  await expect(heading(page)).toHaveText('Spec Third', { timeout: 30_000 })
  await expect(page.getByRole('button', { name: 'Expand' }), 'its description opens clamped').toBeVisible()
})

test('Back pressed as another title opened in the page draws the answer that grows its address returns to the first', async ({ page }) => {
  await page.goto(`${origin}/title/${SEQUEL}`)
  await expect(heading(page)).toHaveText('Spec Sequel', { timeout: 30_000 })
  // Spec Third's songs are AnimeThemes' answer, which grows its address; Spec Sequel shows the same songs until it is gone
  const back = backOnDraw(page, 'anilist:900002', { h1: 'Spec Third', '[data-themes]': 'Yuusha' })
  await page.locator('[data-relations] a.relation-card').filter({ hasText: 'Spec Third' }).click()
  expect(await back).toContain('anilist:900001')
  await expect(heading(page)).toHaveText('Spec Sequel')
})

// Spec Third carries no MyAnimeList id, so AniZip is never asked and no source names a row of it
const THIRD = 'ag:(anilist:900002)'

test('a title no source lists an episode of keeps its Episodes heading, and says so once every source has answered, in the modal too', async ({ page }) => {
  test.setTimeout(180_000)
  const finishTitle = await holdMissingSources(page)
  await page.goto(`${origin}/title/${THIRD}`)
  await expect(heading(page)).toHaveText('Spec Third', { timeout: 30_000 })
  const episodes = page.locator('[data-episodes]')
  await expect(episodes.getByRole('heading', { name: 'Episodes' })).toBeVisible()
  await expect(episodes.locator('.episode.placeholder').first(), 'rows held while a source is out').toBeVisible()
  await finishTitle()
  await expect(episodes.locator('.episodes')).toHaveText('No episodes found', { timeout: 45_000 })
  const finishPreview = await holdMissingSources(page)
  await page.goto(`${origin}/media/${THIRD}`)
  await expect(modal(page).locator('.episode.placeholder').first()).toBeVisible({ timeout: 30_000 })
  await finishPreview()
  await expect(modal(page).locator('.episodes')).toHaveText('No episodes found', { timeout: 45_000 })
})

const AIRING = 'ag:(anilist:900080)'

test('an unreleased episode AniList schedules reads when it airs, the next counting down, on the page and in the modal', async ({ page }) => {
  const dates = ['Sep 29, 2023', 'Sep 29, 2023', 'Sep 29, 2023', /^in (1 day|23 hours, \d+ mins)$/, 'in 8 days', 'in 15 days']
  await page.goto(`${origin}/title/${AIRING}`)
  await expect(heading(page)).toHaveText('Spec Airing', { timeout: 30_000 })
  await expect(page.locator('[data-episodes] .episode .side')).toHaveText(dates, { timeout: 30_000 })
  await expect(page.locator('[data-episodes] .episode .side').nth(3)).toHaveCSS('opacity', '0.45')
  await page.goto(`${origin}/media/${AIRING}`)
  await expect(modal(page).locator('.episode .side')).toHaveText(dates, { timeout: 30_000 })
  await expect(modal(page).locator('.episode .number').nth(3)).toHaveCSS('opacity', '0.45')
})

test('episode dates fit when the interface is enlarged on a phone', async ({ page }) => {
  await page.addInitScript(() => {
    if (window === parent) localStorage.setItem('stub.appearance.size', '140')
  })
  await page.setViewportSize({ width: 360, height: 780 })
  for (const path of ['/title/', '/media/']) {
    await page.goto(origin + path + AIRING)
    const dates = page.locator(path === '/media/' ? '.modal .episode .side .date' : '[data-episodes] .episode .side .date')
    await expect(dates).toHaveCount(6)
    const clipped = await dates.evaluateAll(items => items.filter(el => {
      const bounds = el.closest('.episode')!.getBoundingClientRect()
      const text = el.getBoundingClientRect()
      return text.left < bounds.left - 1 || text.right > bounds.right + 1 || text.bottom > bounds.bottom + 1
    }).map(el => el.textContent))
    expect(clipped).toEqual([])
  }
})

test('unreleased episodes stay dim while the spoiler button stays visible and usable', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('stub.episodes.hide-spoilers', 'on'))
  await page.goto(origin + '/title/' + AIRING)
  const rows = page.locator('[data-episodes] .episode:not(.placeholder)')
  const next = rows.nth(3)
  const reveal = next.getByRole('button', { name: 'Show episode 4 details' })
  await expect(reveal).toBeVisible({ timeout: 30_000 })
  await expect(rows.nth(2).locator('.content')).toHaveCSS('opacity', '1')
  await expect(next.locator('.content')).toHaveCSS('opacity', '0.45')
  await expect(next.locator('.episode-link')).toHaveCount(0)
  await expect(next).toHaveCSS('opacity', '1')
  await expect(reveal).toHaveCSS('opacity', '1')
  await reveal.click()
  await expect(next.locator('.title')).toContainText('Misunderstandings')
  await expect(next.locator('.content')).toHaveCSS('opacity', '0.45')
  await expect(next.locator('.episode-link')).toHaveCount(0)
})

test('the page is a screen tall before anything has answered, so the footer waits below the fold, at 1440 and 390 px', async ({ page }) => {
  // screens taller than the page's placeholders, which on a 900 px screen already reach past the fold
  for (const [width, height] of [[1440, 2000], [390, 2400]] as const) {
    await page.setViewportSize({ width, height })
    // an address no source answers for, so the page stays as it first draws
    await page.goto(`${origin}/title/ag:(zz:1)`)
    await expect(page.locator('footer'), `${width}: drawn`).toBeAttached({ timeout: 30_000 })
    await expect(page.locator('h1 > [aria-hidden="true"]'), `${width}: the title held`).toBeVisible()
    expect(await page.locator('footer').evaluate(footer => footer.getBoundingClientRect().top), `${width}: below the fold`).toBeGreaterThanOrEqual(height)
  }
})

const height = (locator: Locator) => locator.evaluate(element => Math.round(element.getBoundingClientRect().height))
// a well-known show's sources: nine icons, copies of the first one drawn
const nineIcons = (origins: Locator) => origins.evaluate(row => { row.innerHTML = row.firstElementChild!.outerHTML.repeat(9) })
// whether a row scrolls sideways to what it cuts off
const scrolls = (row: Element) => {
  row.scrollLeft = row.scrollWidth
  return row.scrollLeft > 0
}

test('the preview\'s description is one size before the details answer and after, and its links wrap in its column, at 1440 and 390 px', async ({ page }) => {
  for (const [width, viewport] of [[1440, 900], [390, 844]] as const) {
    await page.setViewportSize({ width, height: viewport })
    const description = page.locator('.modal .columns > .main > .description')
    // an address no source answers for, so the preview stays as it first draws
    await page.goto(`${origin}/media/ag:(zz:1)`)
    await expect(modal(page).locator('.title-pending'), `${width}: held`).toBeVisible({ timeout: 30_000 })
    const held = await height(description)

    // Spec Sequel, whose description is long enough to collapse at both widths: the placeholder holds the collapsed size
    await page.goto(`${origin}/media/${SEQUEL}`)
    await expect(modal(page).locator('h2.title')).toHaveText('Spec Sequel', { timeout: 30_000 })
    await expect(description).toHaveClass(/collapsed/)
    expect(await height(description), `${width}`).toBe(held)
    const links = modal(page).locator('.links')
    await expect(links.locator('.origins > .origin').first()).toBeVisible({ timeout: 30_000 })
    await nineIcons(links.locator('.origins'))
    const [row, modalBox] = await Promise.all([links.boundingBox(), modal(page).boundingBox()])
    expect(row!.x + row!.width, `${width}: the icons wrap inside the modal`).toBeLessThanOrEqual(modalBox!.x + modalBox!.width)
    expect(await overflowX(page)).toBe(0)
  }
})

// nine lines, sixteen and 120, the last two beside sixty genres (tests/fake-fetch.ts)
const BRIEF = 'ag:(anilist:900140)'
const BESIDE = 'ag:(anilist:900141)'
const OVER = 'ag:(anilist:900142)'

const preview = async (page: Page, uri: string, title: string) => {
  await page.goto(`${origin}/media/${uri}`)
  await expect(modal(page).locator('h2.title')).toHaveText(title, { timeout: 30_000 })
  await expect(modal(page).locator('.columns > .main > .description')).toContainText(/Line 9\./, { timeout: 30_000 })
  await expect(modal(page).locator('.columns > .side .more')).toBeVisible()
}

const description = (page: Page) => modal(page).locator('.columns > .main > .description')
const toggles = (page: Page) => description(page).getByRole('button')

/** What the description's layout comes to: the text's own height, what it draws in, and how far that ends from the row's foot. */
const fold = (page: Page) => description(page).evaluate(box => {
  const { bottom, height } = box.getBoundingClientRect()
  return {
    text: box.querySelector('.clip > div')!.getBoundingClientRect().height,
    height,
    drawn: box.querySelector('.clip')!.clientHeight,
    aboveFoot: box.parentElement!.nextElementSibling!.getBoundingClientRect().bottom - bottom,
  }
})

test('a preview\'s description that fits shows whole with no button, at 1440 and 390 px', async ({ page }) => {
  for (const [width, viewport] of [[1440, 900], [390, 844]] as const) {
    await page.setViewportSize({ width, height: viewport })
    await preview(page, BRIEF, 'Spec Brief')
    const brief = await fold(page)
    expect(brief.drawn, `${width}: all of it`).toBeGreaterThanOrEqual(brief.text)
    await expect(toggles(page), `${width}: no button`).toHaveCount(0)
  }

  // taller than the height it collapses to on its own, and under the sixty genres beside it
  await page.setViewportSize({ width: 1440, height: 900 })
  await preview(page, BESIDE, 'Spec Beside')
  await expect(modal(page).locator('.columns > .side')).toContainText('Spec Genre 60')
  await expect(toggles(page)).toHaveCount(0)
  const beside = await fold(page)
  expect(beside.drawn, 'all of it').toBeGreaterThanOrEqual(beside.text)
  expect(beside.text, 'the control: past the height it would collapse to alone').toBeGreaterThan(250)
  expect(beside.aboveFoot, 'the control: the row is taller still').toBeGreaterThan(50)
})

test('a preview\'s long description collapses to its row with a button, the page shrinking by what it hides, at 1440 and 390 px', async ({ page }) => {
  for (const [width, viewport] of [[1440, 900], [390, 844]] as const) {
    await page.setViewportSize({ width, height: viewport })
    await preview(page, OVER, 'Spec Over')
    await expect(modal(page).locator('.columns > .side')).toContainText('Spec Genre 60')
    await expect(toggles(page)).toHaveText('Expand')
    const folded = await fold(page)
    expect(folded.drawn, `${width}: it hides what it folds`).toBeLessThan(folded.text)
    if (width === 1440) {
      expect(Math.abs(folded.aboveFoot), `${width}: it ends with the column beside it`).toBeLessThan(1)
      expect(folded.height, `${width}: the control: that column is past the height it would collapse to alone`).toBeGreaterThan(250)
    } else {
      expect(folded.height, `${width}: the column is under it, and leaves it its own height`).toBe(200)
    }
    const collapsed = await height(modal(page))

    await toggles(page).click()
    await expect(toggles(page)).toHaveText('Collapse')
    const open = await fold(page)
    expect(open.drawn, `${width}: open, all of it`).toBeGreaterThanOrEqual(open.text)
    expect(await height(modal(page)), `${width}: the page is taller by the text it hid`).toBeGreaterThan(collapsed + 500)

    await toggles(page).click()
    await expect(toggles(page)).toHaveText('Expand')
    expect(await height(modal(page)), `${width}: and back`).toBe(collapsed)
  }
})

test('a preview\'s long description is collapsed from the first frame it draws', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.addInitScript(() => {
    const heights = new Set<number>()
    const record = () => {
      const box = document.querySelector('.modal .columns > .main > .description:not(.pending)')
      if (box) heights.add(Math.round(box.getBoundingClientRect().height))
      requestAnimationFrame(record)
    }
    requestAnimationFrame(record)
    Object.assign(window, { heights })
  })
  await preview(page, OVER, 'Spec Over')
  await expect(toggles(page)).toHaveText('Expand')
  const folded = Math.round((await fold(page)).height)
  expect(await page.evaluate(() => [...(window as unknown as { heights: Set<number> }).heights])).toEqual([folded])
})

test('a preview\'s description follows its row, its text and the window, and hides nothing for a gain under a button\'s height', async ({ page }) => {
  await page.addInitScript(() => {
    (window as unknown as { loops: number }).loops = 0
    addEventListener('error', event => { if (event.message.includes('ResizeObserver')) (window as unknown as { loops: number }).loops++ })
  })
  await page.setViewportSize({ width: 1440, height: 900 })
  await preview(page, BESIDE, 'Spec Beside')
  await expect(toggles(page)).toHaveCount(0)
  const { aboveFoot } = await fold(page)
  const column = modal(page).locator('.columns > .side')
  const tall = await height(column)
  const shortOfText = (by: number) => column.evaluate((side, height) => { (side as HTMLElement).style.height = `${height}px` }, tall - aboveFoot - by)

  await shortOfText(20)
  await page.waitForTimeout(100)
  await expect(toggles(page), 'twenty pixels saved are none').toHaveCount(0)
  await shortOfText(50)
  await expect(toggles(page), 'fifty are').toHaveText('Expand')
  await expect.poll(async () => Math.abs((await fold(page)).aboveFoot), 'to the column\'s foot').toBeLessThan(1)

  await modal(page).locator('.columns > .main > .tracking-compact').evaluate(tracking => { (tracking as HTMLElement).style.paddingBottom = '30px' })
  await expect.poll(async () => Math.abs((await fold(page)).aboveFoot), 'what is above it grows').toBeLessThan(1)

  await column.evaluate(side => { (side as HTMLElement).style.height = '' })
  await expect(toggles(page), 'the column back').toHaveCount(0)

  await description(page).locator('.clip > div > div').evaluate(text => { text.innerHTML = 'Line.<br>'.repeat(120) })
  await expect(toggles(page), 'its text grows').toHaveText('Expand')
  await expect.poll(async () => Math.abs((await fold(page)).aboveFoot), 'to the column\'s foot').toBeLessThan(1)
  await description(page).locator('.clip > div > div').evaluate(text => { text.innerHTML = 'Line.' })
  await expect(toggles(page), 'its text shrinks').toHaveCount(0)

  await description(page).locator('.clip > div > div').evaluate(text => { text.innerHTML = 'Line.<br>'.repeat(16) })
  await expect(toggles(page)).toHaveCount(0)
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(toggles(page), 'the column drops under it').toHaveText('Expand')
  await expect.poll(async () => (await fold(page)).height).toBe(200)
  await page.setViewportSize({ width: 1440, height: 900 })
  await expect(toggles(page), 'and comes back beside it').toHaveCount(0)
  expect(await page.evaluate(() => (window as unknown as { loops: number }).loops), 'no ResizeObserver loop on the way').toBe(0)
})

test('a preview\'s collapsed description shows whole once its text is no longer worth hiding, with nothing else moving', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await preview(page, OVER, 'Spec Over')
  await expect(toggles(page)).toHaveText('Expand')
  const { height: row } = await fold(page)
  const text = description(page).locator('.clip > div > div')
  const sized = (height: number) => text.evaluate((element, height) => { element.innerHTML = `<div style="height: ${height}px"></div>` }, height)

  // Expand and its gap hold the box at its fold from 26 px under it, and up to 40 px over it is not worth hiding
  for (const over of [-20, 30]) {
    await sized(row + over)
    await expect(toggles(page), `${over} px from its fold`).toHaveCount(0)
    const whole = await fold(page)
    expect(whole.drawn, `${over} px from its fold: all of it`).toBeGreaterThanOrEqual(whole.text)
    await sized(row + 500)
    await expect(toggles(page), 'long again').toHaveText('Expand')
  }

  await sized(row + 60)
  await page.waitForTimeout(100)
  await expect(toggles(page), 'the control: sixty pixels are worth hiding').toHaveText('Expand')
})

test('a preview\'s description wraps an address longer than its column, at 1440, 800 and 390 px', async ({ page }) => {
  for (const [width, viewport] of [[1440, 900], [800, 900], [390, 844]] as const) {
    await page.setViewportSize({ width, height: viewport })
    await preview(page, BRIEF, 'Spec Brief')
    const past = await description(page).evaluate(box => {
      const text = box.querySelector('.clip > div > div')!
      text.textContent = `(Source: https://example.com/${'a'.repeat(400)})`
      const range = document.createRange()
      range.selectNodeContents(text)
      return range.getBoundingClientRect().right - box.getBoundingClientRect().right
    })
    expect(past, `${width}: inside its column`).toBeLessThanOrEqual(0)
  }
})

// Playwright hides scrollbars unless told not to. A column that widens without one could fit a description only then:
// collapsing would take the scrollbar away, the text would fit and open, the scrollbar would come back, on every frame.
test('a preview\'s description keeps its width when the modal\'s scrollbar goes', async ({ launchOptions }) => {
  const browser = await chromium.launch({ ...launchOptions, ignoreDefaultArgs: ['--hide-scrollbars'] })
  try {
    const page = await browser.newPage({ viewport: { width: 800, height: 600 } })
    await page.route(url => !url.href.startsWith(origin), route => route.abort())
    await preview(page, BRIEF, 'Spec Brief')
    // Give the scrollbar a width even on a system that draws it over the content. Only the app's
    // gutter can keep that width when the content no longer scrolls.
    await page.addStyleTag({ content: '[data-party-scroll]::-webkit-scrollbar { width: 16px; }' })
    const overlay = page.locator('[data-party-scroll]')
    const scrolls = () => overlay.evaluate(element => element.scrollHeight > element.clientHeight)
    const width = () => description(page).evaluate(box => box.getBoundingClientRect().width)

    const withScrollbar = await width()
    expect(await scrolls(), 'the control: it scrolls').toBe(true)
    expect(await overlay.evaluate(element => (element as HTMLElement).offsetWidth - element.clientWidth), 'the control: its scrollbar is drawn').toBeGreaterThan(0)
    await page.setViewportSize({ width: 800, height: 4000 })
    await expect.poll(scrolls, 'the control: it no longer scrolls').toBe(false)
    expect(await width()).toBe(withScrollbar)
  } finally {
    await browser.close()
  }
})

test('a preview\'s Expand reads as the text around it, under it on the left, at 1440 and 390 px', async ({ page }) => {
  for (const [width, viewport] of [[1440, 900], [390, 844]] as const) {
    await page.setViewportSize({ width, height: viewport })
    await preview(page, OVER, 'Spec Over')
    const look = await description(page).evaluate(box => {
      const toggle = box.querySelector('button')!
      const { fontSize, fontFamily } = getComputedStyle(toggle)
      const text = getComputedStyle(box)
      return {
        size: parseFloat(fontSize) / parseFloat(text.fontSize),
        font: fontFamily === text.fontFamily,
        left: toggle.getBoundingClientRect().left - box.getBoundingClientRect().left,
        under: toggle.getBoundingClientRect().top - box.querySelector('.clip')!.getBoundingClientRect().bottom,
        width: toggle.getBoundingClientRect().width / box.getBoundingClientRect().width,
      }
    })
    expect(look.size, `${width}: no larger than the text`).toBeLessThanOrEqual(1)
    expect(look.font, `${width}: in its font`).toBe(true)
    expect(look.left, `${width}: at its left edge`).toBe(0)
    expect(look.under, `${width}: under it`).toBeGreaterThanOrEqual(0)
    expect(look.width, `${width}: not a bar across it`).toBeLessThan(0.5)
  }
})

test('390 px wide, the title page holds two lines for its title, and its buttons are one row whatever its sources', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const buttons = page.locator('.actions > .buttons')
  await page.goto(`${origin}/title/ag:(zz:1)`)
  await expect(page.locator('h1 > [aria-hidden="true"]'), 'held').toBeVisible({ timeout: 30_000 })
  const held = { title: await height(heading(page)), buttons: await height(buttons) }

  await page.goto(`${origin}/title/${SEQUEL}`)
  await expect(heading(page)).toHaveText('Spec Sequel', { timeout: 30_000 })
  // the control: a title of one line
  expect(held.title).toBe(2 * await height(heading(page)))
  await expect(buttons.locator('.origins > .origin').first()).toBeVisible({ timeout: 30_000 })
  await nineIcons(buttons.locator('.origins'))
  expect(await height(buttons)).toBe(held.buttons)
  expect(await buttons.evaluate(scrolls), 'the icons scroll past its edge').toBe(true)
  expect(await buttons.evaluate(row => getComputedStyle(row).maskImage), 'fading there').toContain('linear-gradient')
  expect(await overflowX(page)).toBe(0)
})

test('390 px wide, the title page holds its description collapsed with Expand under it, and its chips are one row whatever its sources', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const chips = page.locator('.heading > .chips')
  // from the description's top to the heading's bottom, under Expand once drawn
  const description = () => page.locator('.heading').evaluate(heading => Math.round(heading.getBoundingClientRect().bottom - heading.querySelector('.description')!.getBoundingClientRect().top))
  await page.goto(`${origin}/title/ag:(zz:1)`)
  await expect(page.locator('h1 > [aria-hidden="true"]'), 'held').toBeVisible({ timeout: 30_000 })
  const held = { description: await description(), chips: await height(chips) }

  // Spec Sequel, whose description is long enough to collapse
  await page.goto(`${origin}/title/${SEQUEL}`)
  await expect(heading(page)).toHaveText('Spec Sequel', { timeout: 30_000 })
  await expect(page.getByRole('button', { name: 'Expand' })).toBeVisible()
  expect(await description()).toBe(held.description)
  await chips.evaluate(row => { row.innerHTML = row.firstElementChild!.outerHTML.repeat(9) })
  expect(await height(chips)).toBe(held.chips)
  expect(await chips.evaluate(scrolls), 'the chips scroll past its edge').toBe(true)
  expect(await overflowX(page)).toBe(0)
})

test('in the preview, Relations and the episode list sit 4rem under what is above them, 2.5rem on a phone, held rows and drawn ones alike', async ({ page }) => {
  // Six navigations across two sizes. Each view keeps its own readiness deadline.
  test.setTimeout(180_000)
  // from the block above to what `selector` names, the episode rows or the rows held while a source is out
  const gap = (selector: string) => page.locator('.modal > .content').evaluate((content, selector) => {
    const target = content.querySelector(selector)!
    const root = [...content.children].find(child => child.contains(target))!
    let above = root.previousElementSibling
    while (above && !above.getBoundingClientRect().height) above = above.previousElementSibling
    return { gap: Math.round(target.getBoundingClientRect().top - above!.getBoundingClientRect().bottom), relations: above!.hasAttribute('data-relations') }
  }, selector)
  for (const [width, height, expected] of [[1440, 900, 40], [390, 844, 25]] as const) {
    await page.setViewportSize({ width, height })
    const finishPreview = await holdMissingSources(page)
    await page.goto(`${origin}/media/${THIRD}`)
    await expect(modal(page).locator('.episode.placeholder').first()).toBeVisible({ timeout: 30_000 })
    expect((await gap('.episodes')).gap, `${width} px, held`).toBe(expected)
    await finishPreview()
    await openModal(page)
    await expect(modal(page).locator('[data-relations]')).toBeVisible({ timeout: 30_000 })
    await expect(modal(page).locator('.episode:not(.placeholder)').first()).toBeVisible({ timeout: 30_000 })
    expect((await gap('[data-relations]')).gap, `${width} px, Relations`).toBe(expected)
    expect(await gap('.episodes'), `${width} px, drawn under Relations`).toEqual({ gap: expected, relations: true })
  }
})

test('390 px wide, an episode row is as tall with its source icons and description as without them, and holds them all', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await openModal(page)
  const rows = modal(page).locator('.episode')
  await expect(rows).toHaveCount(12, { timeout: 30_000 })
  const heights = () => rows.evaluateAll(episodes => episodes.map(row => Math.round(row.getBoundingClientRect().height)))
  const before = await heights()
  expect(new Set(before).size, 'every row one height').toBe(1)
  // the fixture matches no sources and describes no episode, so the first row gets five icons the size the
  // compact selector draws, and a description longer than the row shows
  await rows.first().locator('.content').evaluate(content => {
    content.querySelector('.origins')!.innerHTML = `<div style="display: flex; gap: 0.7rem">${'<span style="width: 2.8rem; height: 2.8rem; flex-shrink: 0"></span>'.repeat(5)}</div>`
    content.insertAdjacentHTML('beforeend', `<div class="description"><div class="ellipsis">${'A long episode description. '.repeat(20)}</div></div>`)
  })
  expect(await heights()).toEqual(before)
  const outside = await rows.first().evaluate(row => {
    const { bottom } = row.getBoundingClientRect()
    return [...row.querySelectorAll('.title, .origins > *, .description, .date')].map(element => Math.max(0, element.getBoundingClientRect().bottom - bottom))
  })
  expect(outside).toEqual(outside.map(() => 0))
})

test('1440 px and 900 px wide, episode synopses clip to whole lines without cutting two-line synopses short or slicing under a two-line title', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto(`${origin}/title/tmdb:93405-s1`)
  const row = page.locator('[data-episodes] .episode:not(.placeholder)').first()
  await expect(row).toBeVisible({ timeout: 30_000 })
  await expect(row.locator('.description .ellipsis')).toHaveAttribute('style', /max-height/)

  const measure = () => row.evaluate(episode => {
    const title = episode.querySelector('.title')!.getBoundingClientRect()
    const ellipsis = episode.querySelector('.description .ellipsis')!
    const box = ellipsis.getBoundingClientRect()
    const style = getComputedStyle(ellipsis)
    const rowBox = episode.getBoundingClientRect()
    return {
      titleHeight: title.height,
      clamp: style.webkitLineClamp,
      lineHeight: parseFloat(style.lineHeight),
      height: box.height,
      scrollHeight: ellipsis.scrollHeight,
      overflowBottom: box.bottom - rowBox.bottom,
    }
  })

  // 1) A natural 2-line synopsis at 16px (38.4px) must stay 2 lines, not clamp to 1.
  await row.evaluate(episode => {
    episode.querySelector('.title')!.textContent = 'Short episode title'
    episode.querySelector('.description .ellipsis')!.textContent = 'First line of synopsis.\nSecond line of synopsis.'
  })
  await page.setViewportSize({ width: 1000, height: 900 })
  await expect.poll(async () => (await measure()).clamp, '2-line synopsis keeps both lines').toBe('2')
  const twoLine = await measure()
  expect(twoLine.scrollHeight).toBeLessThanOrEqual(twoLine.height + 1)
  expect(twoLine.overflowBottom).toBeLessThanOrEqual(0.5)

  // 2) A 5-line synopsis under a 1-line title clamps to 3 whole lines inside the 10rem row.
  await row.evaluate(episode => {
    episode.querySelector('.title')!.textContent = 'Short episode title with more width'
    episode.querySelector('.description .ellipsis')!.textContent = 'Line 1.\nLine 2.\nLine 3.\nLine 4.\nLine 5.'
  })
  await page.setViewportSize({ width: 1440, height: 900 })
  await expect.poll(async () => (await measure()).clamp, 'long synopsis with 1-line title clamps to 3 lines').toBe('3')
  const threeLine = await measure()
  expect(Math.abs(threeLine.height - 3 * threeLine.lineHeight)).toBeLessThan(1)
  expect(threeLine.overflowBottom).toBeLessThanOrEqual(0.5)

  // 3) When the episode title wraps to 2 lines, the synopsis clamps to 2 lines without slicing mid-line.
  await row.evaluate(episode => {
    episode.querySelector('.title')!.textContent = 'A Terrifying Mysterious Power! Captain Buggy Now!'
  })
  await page.setViewportSize({ width: 900, height: 900 })
  await expect.poll(async () => (await measure()).titleHeight, 'title wraps to 2 lines at 900px').toBeGreaterThan(35)
  await expect.poll(async () => (await measure()).clamp, 'synopsis under 2-line title clamps to 2 lines').toBe('2')
  const wrapped = await measure()
  expect(Math.abs(wrapped.height - 2 * wrapped.lineHeight)).toBeLessThan(1)
  expect(wrapped.overflowBottom, 'synopsis is not sliced by the row bottom edge').toBeLessThanOrEqual(0.5)

  // 4) Widening back so the title unwraps to 1 line recovers the synopsis from 2 lines to 3 lines.
  await page.setViewportSize({ width: 1440, height: 900 })
  await expect.poll(async () => (await measure()).titleHeight, 'title unwraps to 1 line at 1440px').toBeLessThan(35)
  await expect.poll(async () => (await measure()).clamp, 'synopsis recovers to 3 lines').toBe('3')
  const unwrapped = await measure()
  expect(Math.abs(unwrapped.height - 3 * unwrapped.lineHeight)).toBeLessThan(1)
  expect(unwrapped.overflowBottom).toBeLessThanOrEqual(0.5)
  expect(errors).toEqual([])
})

test('a wider spelling of the same title keeps the page as it is', async ({ page }) => {
  await page.goto(`${origin}/title/${SEQUEL}`)
  await expect(heading(page)).toHaveText('Spec Sequel', { timeout: 30_000 })
  await page.getByRole('button', { name: 'Expand' }).click()
  // what the page itself does once a source names the work by more ids
  await page.evaluate(() => history.replaceState(null, '', '/title/ag:(anilist:900001,mal:900001)'))
  await expect(page).toHaveURL(/mal:900001/)
  await page.waitForTimeout(500)
  await expect(page.getByRole('button', { name: 'Collapse' }), 'the description stays open').toBeVisible()
})

// STUB-360 (preview, title page and share addresses carry the work's name)
test('an address with no name, or an old one, opens the work and ends on its name, on the page and in the modal', async ({ page }) => {
  for (const [path, drawn] of [[`/title/${SEQUEL}`, heading(page)], [`/title/${SEQUEL}/spec-prequel`, heading(page)], [`/media/${SEQUEL}`, modal(page).locator('h2.title')]] as const) {
    await page.goto(`${origin}${path}`)
    await expect(drawn, path).toHaveText('Spec Sequel', { timeout: 30_000 })
    await expect(page, path).toHaveURL(new RegExp(`/${path.split('/')[1]}/[^/]*anilist:900001[^/]*/spec-sequel$`))
  }
})

// A shared link or a Media pick opens a work by its address alone: Inception: The Cobol Job, which only Watchmode answers
// (tests/fake-fetch.ts), was drawn as its address on a plain tile
test('a work only Watchmode knows, opened by its address alone, shows its name and its poster, on the page and in the modal', async ({ page }) => {
  const poster = 'https://cdn.watchmode.com/posters/01670721_poster_w342.jpg'
  await page.route(url => url.href === poster, route => route.fulfill({
    contentType: 'image/svg+xml',
    body: '<svg xmlns="http://www.w3.org/2000/svg" width="342" height="513"><rect width="342" height="513" fill="#345"/></svg>',
  }))
  for (const [path, title, cover] of [
    ['/title/ag:(watchmode:01670721)', heading(page), page.locator('.body > img.cover')],
    ['/media/ag:(watchmode:01670721)', modal(page).locator('h2.title'), modal(page).locator('img.poster')],
  ] as const) {
    await page.goto(`${origin}${path}`)
    await expect(title, path).toHaveText('Inception: The Cobol Job', { timeout: 30_000 })
    await expect(cover, path).toHaveAttribute('src', poster)
    await expect.poll(() => cover.evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth > 0), { message: path }).toBe(true)
  }
})

// The kinds ticked as the graph opens: the ones that play beside an anime (the owner's answer of 2026-12-07), a book's
// own kind too on its page, and every kind where nothing plays. Spec Adapted is an anime beside two books, and Spec
// Shelf Chainsaw Man beside books alone (tests/fake-fetch.ts)
test('the relation graph opens with the open work drawn: on an anime\'s page, a manga\'s and one of books alone', async ({ page }) => {
  const open = async (uri: string, title: string) => {
    await page.goto(`${origin}/title/${uri}`)
    await expect(page.locator('[data-franchise-open]'), `the graph's button on ${uri}`).toBeVisible({ timeout: 30_000 })
    await page.locator('[data-franchise-open]').click()
    await expect(page.locator('[data-franchise] .work-node.current'), `the open work on ${uri}`).toHaveAttribute('title', title, { timeout: 30_000 })
    return {
      kinds: await page.locator('[data-franchise] .kinds label').evaluateAll(labels =>
        labels.map(label => `${label.textContent!.trim()}: ${label.querySelector('input')!.checked ? 'ticked' : 'not'}`)),
      open: await page.locator('[data-franchise] .work-node.current .meta').textContent(),
      works: await page.locator('[data-franchise] .work-node').count(),
    }
  }

  expect(await open('ag:(anilist:900150)', 'Spec Adapted'), 'the control: no book beside an anime')
    .toEqual({ kinds: ['Manga: not', 'Light Novel: not', 'TV: ticked'], open: 'TV', works: 2 })
  expect(await open('ag:(anilist:105778)', 'Chainsaw Man'), 'the manga, the works that play, and no other kind of book')
    .toEqual({ kinds: ['Manga: ticked', 'Movie: ticked', 'Light Novel: not', 'ONA: ticked', 'TV: ticked'], open: 'Manga', works: 5 })
  expect(await open('ag:(anilist:900170)', 'Spec Shelf'), 'every book of a franchise of books alone')
    .toEqual({ kinds: ['Manga: ticked', 'Light Novel: ticked'], open: 'Manga', works: 3 })
})

test('in the modal, a relation card and a series graph node still open the modal', async ({ page }) => {
  await openModal(page)
  await expect(modal(page).locator('a.relation-card')).toHaveAttribute('href', `/media/${SEQUEL}/spec-sequel`)
  await modal(page).locator('[data-franchise-open]').click()
  await expect(page.locator('.work-node[title="Spec Sequel"]')).toHaveAttribute('href', `/media/${SEQUEL}/spec-sequel`)
})

// The Apothecary Diaries season 3's relations, five that play and the novel and manga it adapts, and One Piece's 61
// (tests/fake-fetch.ts)
const RELATED = [['ag:(anilist:900020)', 3], ['ag:(anilist:900030)', 21]] as const

test('in the modal, Relations are even rows of three a page, one card a row on a phone', async ({ page }) => {
  test.setTimeout(120_000)
  for (const [width, height, columns] of [[1440, 900, 3], [390, 844, 1]] as const) {
    await page.setViewportSize({ width, height })
    for (const [uri, pages] of RELATED) {
      await page.goto(`${origin}/media/${uri}`)
      const relations = modal(page).locator('[data-relations]')
      const cards = relations.locator('a.relation-card')
      await expect(cards).toHaveCount(3, { timeout: 30_000 })
      // each card from the grid's top left corner
      const boxes = () => relations.evaluate(section => {
        const grid = section.querySelector('.grid')!.getBoundingClientRect()
        const cards = [...section.querySelectorAll('a.relation-card')].map(card => card.getBoundingClientRect())
        return { width: grid.width, cards: cards.map(card => ({ left: card.left - grid.left, top: card.top - grid.top, width: card.width })) }
      })
      const first = await boxes()
      const column = (first.width - (columns - 1) * 12) / columns
      first.cards.forEach((card, index) => {
        const where = `${width} px, ${uri}, card ${index + 1}`
        expect(card.width, where).toBeCloseTo(column, 0)
        expect(card.left, where).toBeCloseTo((index % columns) * (column + 12), 0)
        if (index % columns) expect(card.top, `${where}: beside the one before`).toBeCloseTo(first.cards[index - 1]!.top, 0)
        else if (index) expect(card.top, `${where}: under the one before`).toBeGreaterThan(first.cards[index - 1]!.top)
      })
      await relations.getByRole('navigation', { name: 'Relations pages' }).getByRole('button', { name: `Page ${pages}` }).click()
      await expect(relations.getByRole('button', { name: `Page ${pages}` })).toHaveAttribute('aria-current', 'page')
      const last = await boxes()
      for (const card of last.cards) expect(card.width, `${width} px, ${uri}, the last page`).toBeCloseTo(column, 0)
    }
  }
})

test('390 px wide, the page stacks with no sideways scroll', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const title = await openModal(page)
  await modal(page).getByRole('link', { name: 'More details' }).click()
  await expect(heading(page)).toHaveText(title)
  await expect(page.locator('.facts')).toBeVisible()
  expect(await overflowX(page)).toBe(0)
  // the control: the same check reads a page that is too wide
  await page.evaluate(() => document.body.append(Object.assign(document.createElement('div'), { style: 'width: 500px; height: 1px' })))
  expect(await overflowX(page)).toBeGreaterThan(0)
})

test('Characters shows the Japanese cast, a picked dub swaps it, and 390 px wide has no sideways scroll', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await openModal(page)
  await modal(page).getByRole('link', { name: 'More details' }).click()
  const characters = page.locator('[data-characters]')
  await expect(characters).toBeVisible({ timeout: 30_000 })
  const spike = characters.locator('li').filter({ hasText: 'Spike Spiegel' })
  await expect(spike).toContainText('Kouichi Yamadera')
  await expect(spike).not.toContainText('Steven Blum')
  await characters.getByRole('combobox', { name: 'Language' }).selectOption({ label: 'English' })
  await expect(spike).toContainText('Steven Blum')
  await expect(spike).not.toContainText('Kouichi Yamadera')
  await expect(page.locator('[data-staff]')).toContainText('Shinichirou Watanabe')
  await expect(page.locator('.facts')).toContainText('Sunrise')
  expect(await overflowX(page)).toBe(0)
  // a long character name leaves its actor half the card rather than a word per line
  const ed = characters.locator('li').filter({ hasText: 'Edward Wong Hau Pepelu Tivrusky IV' })
  const [name, actors] = await ed.evaluate(card => [...card.children].map(half => half.getBoundingClientRect().width))
  expect(Math.abs(name! - actors!)).toBeLessThan(1)
})

// AniList's fake lists Spike, Faye and Ed; MyAnimeList's page adds Jet, its other dubs and its staff.
test('MyAnimeList\'s characters and staff join AniList\'s on the page, given name first', async ({ page }) => {
  await page.goto(`${origin}/title/ag:(anilist:1,mal:1)`)
  const characters = page.locator('[data-characters]')
  const jet = characters.locator('li').filter({ hasText: 'Jet Black' })
  await expect(jet).toContainText('Unshou Ishizuka', { timeout: 30_000 })
  await expect(jet.locator('img').first()).toHaveAttribute('src', 'https://cdn.myanimelist.net/images/characters/11/253723.jpg')
  await expect(characters.locator('li').filter({ hasText: 'Spike Spiegel' })).toHaveCount(1)
  await characters.getByRole('combobox', { name: 'Language' }).selectOption({ label: 'French' })
  await expect(jet).toContainText('Philippe Roullier')
  const staff = page.locator('[data-staff] li')
  await expect(staff.filter({ hasText: 'Shinichirou Watanabe' })).toHaveCount(1)
  await expect(staff.filter({ hasText: 'Kazuhiko Ikeguchi' })).toContainText('Producer')
})

test('a live-action title draws its cast and staff with no language picker', async ({ page }) => {
  await page.goto(`${origin}/title/ag:(omdb:tt0903747)`)
  await expect(heading(page)).toHaveText('Breaking Bad', { timeout: 30_000 })
  const characters = page.locator('[data-characters]')
  await expect(characters.locator('li').first()).toHaveText('Walter WhiteBryan Cranston')
  // STUB-391: IMDb has a photo of the actor and none of the part, which draws no empty box
  await expect(characters.locator('li').first().locator('.face')).toHaveCount(1)
  await expect(characters.locator('li').first().locator('.person.actor img.face')).toHaveCount(1)
  // and a row with no photo at all, made as tall as the one beside it, keeps its actor level with its part
  const skyler = characters.locator('li').filter({ hasText: 'Skyler White' })
  await expect(skyler.locator('.face')).toHaveCount(0)
  const [part, actor] = await skyler.evaluate(card => [...card.querySelectorAll('.name')].map(name => {
    const box = name.getBoundingClientRect()
    return box.top + box.height / 2
  }))
  expect(Math.abs(part! - actor!)).toBeLessThan(1)
  await expect(characters.getByRole('combobox')).toHaveCount(0)
  await expect(page.locator('[data-staff] li').filter({ hasText: 'Vince Gilligan' })).toContainText('Creator')
})

test('a show\'s page links each of its seasons, its own marked, at 1440 and 390 px with no sideways scroll', async ({ page }) => {
  const seasons = page.locator('[data-seasons] a')
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 })
    await page.goto(`${origin}/title/tmdb:93405-s2`)
    await expect(heading(page)).toHaveText('Squid Game', { timeout: 30_000 })
    await expect(seasons).toHaveText(['Season 1', 'Season 2', 'Season 3'], { timeout: 30_000 })
    await expect(seasons.nth(1)).toHaveAttribute('aria-current', 'page')
    expect(await overflowX(page)).toBe(0)
  }
  await expect(seasons.nth(2)).toHaveAttribute('href', '/title/ag:(tmdb:93405-s3)/squid-game')
  await seasons.nth(2).click()
  await expect(page).toHaveURL(/\/title\/ag:\([^/]*tmdb:93405-s3[,)][^/]*\/squid-game$/)
  await expect(seasons.nth(2)).toHaveAttribute('aria-current', 'page', { timeout: 30_000 })
  // the modal links each season to its own modal
  await page.goto(`${origin}/media/tmdb:93405-s2`)
  await expect(modal(page).locator('[data-seasons] a').nth(0)).toHaveAttribute('href', '/media/ag:(tmdb:93405-s1)/squid-game', { timeout: 30_000 })
})

test('a show\'s own address opens its first season, the Seasons row marking it', async ({ page }) => {
  await page.goto(`${origin}/title/tmdb:93405`)
  await expect(page).toHaveURL(/\/title\/ag:\([^/]*tmdb:93405-s1[,)]/, { timeout: 30_000 })
  const seasons = page.locator('[data-seasons] a')
  await expect(seasons).toHaveText(['Season 1', 'Season 2', 'Season 3'], { timeout: 30_000 })
  await expect(seasons.nth(0)).toHaveAttribute('aria-current', 'page')
})

// an address naming TVmaze alone drew an empty page: the source waited for a run nothing else could name, then refused
// the show (HOR-1003, Game of Thrones at series.fkn.app/title/ag:(tvmaze:82), 2026-10-25). The show's IMDb id then grew
// its address in the very commit that redirects to season 1, and on the page and in the modal that growth replaced the
// redirect with an address that drew nothing.
test('a show\'s own TVmaze address draws the show and opens its first season', async ({ page }) => {
  const seasons = page.locator('[data-seasons] a')
  for (const address of ['ag:(tvmaze:900200)', 'ag:(imdb:tt9002000,tvmaze:900200)']) {
    await page.goto(`${origin}/title/${address}`)
    await expect(heading(page), address).toHaveText('Spec Maze', { timeout: 30_000 })
    await expect(seasons.nth(0), address).toHaveAttribute('aria-current', 'page', { timeout: 30_000 })
    await expect(page, address).toHaveURL(/\/title\/ag:\([^/]*tvmaze:900200-s1[,)]/)
  }
  await expect(page.locator('.description')).toHaveText('Two ways out of one maze.')
  await expect(seasons).toHaveText(['Season 1', 'Season 2'])
  await page.reload()
  await expect(heading(page)).toHaveText('Spec Maze', { timeout: 30_000 })
  await expect(seasons.nth(0)).toHaveAttribute('aria-current', 'page', { timeout: 30_000 })

  await page.goto(`${origin}/media/ag:(tvmaze:900200)`)
  await expect(modal(page).locator('[data-seasons] a').nth(0)).toHaveAttribute('aria-current', 'page', { timeout: 30_000 })
  await expect(page).toHaveURL(/\/media\/ag:\([^/]*tvmaze:900200-s1[,)]/)
})

test('a show with one season draws no Seasons row', async ({ page }) => {
  await page.goto(`${origin}/title/tmdb:209867-s1`)
  await expect(heading(page)).toHaveText('Frieren: Beyond Journey\'s End', { timeout: 30_000 })
  await expect(page.locator('[data-seasons]')).toHaveCount(0)
})

test('Themes keeps unlinked song credits at 390 px without video requests or playback controls', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const clips: string[] = []
  page.on('request', request => {
    if (new URL(request.url()).hostname === 'v.animethemes.moe') clips.push(request.url())
  })
  await openModal(page)
  await modal(page).getByRole('link', { name: 'More details' }).click()
  const rows = page.locator('[data-themes] li')
  await expect(rows).toHaveText([/OP1.*Yuusha.*YOASOBI/, /OP2.*Haru.*Yorushika/, /ED1.*Anytime Anywhere.*milet/, /ED.*bliss.*milet/], { timeout: 30_000 })
  await expect(rows.locator('a, button, video, audio, iframe')).toHaveCount(0)
  const lefts = await rows.locator('.kind').evaluateAll(kinds => kinds.map(kind => kind.getBoundingClientRect().left))
  expect(new Set(lefts).size, 'the labels stay aligned').toBe(1)
  await expect(page.locator('.origins a[title="AnimeThemes"]')).toHaveAttribute('href', 'https://animethemes.moe/anime/sousou_no_frieren')
  await rows.first().click()
  await expect(page.locator('[data-themes] video, [data-themes] audio')).toHaveCount(0)
  expect(clips).toEqual([])
  expect(await overflowX(page)).toBe(0)
})

test('the source row links the TMDB, TheTVDB and IMDb ids AniZip names', async ({ page }) => {
  await openModal(page)
  await modal(page).getByRole('link', { name: 'More details' }).click()
  const origins = page.locator('.origins')
  await expect(origins.locator('a[title="TMDB"]')).toHaveAttribute('href', 'https://www.themoviedb.org/tv/209867', { timeout: 30_000 })
  await expect(origins.locator('a[title="TheTVDB"]')).toHaveAttribute('href', 'https://thetvdb.com/dereferrer/series/424536')
  await expect(origins.locator('a[title="IMDb"]')).toHaveAttribute('href', 'https://www.imdb.com/title/tt22248376')
})

const STREAMING_LINKS = '.origins > .origin[title="Bilibili TV"], .origins > .origin[title="iQ"]'

/**
 * Every streaming link icon of Spec Rated drawn, from the first frame of each page loaded after this: a check that waits
 * for the icons cannot see one that went and came back.
 */
const countStreamingLinks = (page: Page) => page.addInitScript(selector => {
  const drawn: string[] = []
  Object.assign(window, { streamingLinksDrawn: drawn })
  new MutationObserver(records => {
    for (const node of records.flatMap(record => [...record.addedNodes])) {
      if (!(node instanceof Element)) continue
      for (const link of [node, ...node.querySelectorAll(selector)]) if (link.matches(selector)) drawn.push(link.getAttribute('title')!)
    }
  }).observe(document, { subtree: true, childList: true })
}, STREAMING_LINKS)

// AniList names Bilibili TV and iQ for Spec Rated, and its address grows as AniZip and AnimeThemes answer, then JustWatch
// five seconds later. Each growth after their first drawing removed them and drew them again (2026-12-08).
test('the streaming links are drawn once as the address grows, opened or reached in the app, on the page and in the preview', async ({ page }) => {
  test.setTimeout(120_000)
  await countStreamingLinks(page)
  for (const view of ['title', 'media']) {
    for (const reached of ['opened', 'reached in the app']) {
      if (reached === 'opened') {
        await page.goto(`${origin}/${view}/anilist:900040`)
      } else {
        await page.goto(`${origin}/title/${SEQUEL}`)
        await expect(heading(page)).toHaveText(/\S/, { timeout: 30_000 })
        await page.evaluate(path => history.pushState(null, '', path), `/${view}/anilist:900040`)
      }
      // the address is rewritten right after the drawing that grew it, so the control waits out a link that drawing removed
      await expect(page, `${view}, ${reached}: JustWatch has answered`).toHaveURL(/jw:900040/, { timeout: 30_000 })
      await expect(page.locator(STREAMING_LINKS), `${view}, ${reached}: the control: drawn at rest`).toHaveCount(2)
      const drawn = await page.evaluate(() => (window as unknown as { streamingLinksDrawn: string[] }).streamingLinksDrawn)
      expect(drawn.sort(), `${view}, ${reached}`).toEqual(['Bilibili TV', 'iQ'])
    }
  }
})

test('an icon hidden in Settings leaves the row beside Play', async ({ page }) => {
  await openModal(page)
  await modal(page).getByRole('link', { name: 'More details' }).click()
  const origins = page.locator('.actions .origins')
  await expect(origins.locator('a[title="AnimeThemes"]'), 'the control: drawn while shown').toBeVisible({ timeout: 30_000 })
  const title = page.url()

  await page.addInitScript(key => localStorage.setItem(key, '["animethemes"]'), HIDDEN_ICONS_KEY)
  await page.goto(title)
  // its songs on the page are AnimeThemes' answer, so its icon would be drawn by now
  await expect(page.locator('[data-themes] li').first()).toContainText('Yuusha', { timeout: 30_000 })
  await expect(origins.locator('a[title="TMDB"]')).toBeVisible()
  await expect(origins.locator('a[title="AnimeThemes"]')).toHaveCount(0)
})

test('the watch page lists no source it has nothing to open for', async ({ page }) => {
  // TMDB names the episode but has no page for it; the Netflix release named in the address is the control
  await page.goto(`${origin}/watch/tmdb:93405-s1/tmdb:93405-s1e1/nf:81040344`)
  const list = page.locator('.list')
  await expect(list.locator('a[title="Netflix"]')).toBeVisible({ timeout: 30_000 })
  await expect(list.locator('a[title="TMDB"]')).toHaveCount(0)
})

const box = (locator: Locator) => locator.evaluate(element => element.getBoundingClientRect().toJSON() as DOMRect)

/** The second episode's watch page of the first work the home page lists, once both its neighbours are linked. */
const secondEpisode = async (page: Page) => {
  await openModal(page)
  await page.goto(`${origin}${await modal(page).locator('a.episode-link').nth(1).getAttribute('href')}`)
  await expect(page.getByRole('link', { name: 'Previous episode' })).toHaveAttribute('title', /^E1 - /, { timeout: 30_000 })
  await expect(page.getByRole('link', { name: 'Next episode' })).toHaveAttribute('title', /^E3 - /)
}

// HOR-1011: big buttons at the page's two ends, each naming the episode it opens
test('the watch page\'s episode buttons stand big at the two ends of its row, Back returns, and below 1100 px they share a line under the episode', async ({ page }) => {
  await secondEpisode(page)
  const previous = page.getByRole('link', { name: 'Previous episode' })
  const next = page.getByRole('link', { name: 'Next episode' })
  await expect(next.locator('.step-target')).toHaveText(/^E3 - /)
  await next.click()
  await expect(page.locator('.episode-title')).toHaveText(/^E3 - /)
  await page.goBack()
  await expect(page.locator('.episode-title')).toHaveText(/^E2 - /)

  const row = page.locator('.episode-row')
  const main = page.locator('.episode-main')
  for (const [width, height] of [[1440, 900], [1101, 800], [1100, 800], [1024, 768], [820, 1180], [390, 844]] as const) {
    await page.setViewportSize({ width, height })
    const [edges, left, right, episode] = await Promise.all([box(row), box(previous), box(next), box(main)])
    expect(Math.abs(left.left - edges.left), `${width} px: Previous at the row's left end`).toBeLessThan(1)
    expect(Math.abs(right.right - edges.right), `${width} px: Next at its right end`).toBeLessThan(1)
    expect(Math.min(left.height, right.height), `${width} px: big enough to hit`).toBeGreaterThanOrEqual(56)
    if (width > 1100) {
      expect(left.right, `${width} px: the episode between them`).toBeLessThan(episode.left)
      expect(right.left).toBeGreaterThan(episode.right)
    } else {
      expect(episode.width, `${width} px: the episode across the row`).toBeCloseTo(edges.width, 0)
      expect(left.top, `${width} px: the buttons under it`).toBeGreaterThanOrEqual(episode.bottom)
      expect(right.top, 'on one line').toBe(left.top)
    }
  }
  expect(await overflowX(page)).toBe(0)
})

// a watch address's segments, decoded: its media, its episode and its source
const watchSegments = (address: string | URL) => decodeURIComponent(new URL(address, origin).pathname).split('/').slice(2)
const playingNumber = (page: Page) => page.locator('[data-episodes] .episode:has(> a.episode-link[aria-current="page"]) .number')

test('a Calendar episode number opens the matching episode on the watch page', async ({ page }) => {
  test.setTimeout(90_000)
  await page.addInitScript(([key, plugin]) => localStorage.setItem(key, JSON.stringify([plugin])), [ENABLED_PLUGINS_KEY, FREE_RELEASES] as const)
  await page.goto(`${origin}/watch/ag:(anilist:900040)/3`)
  await expect.poll(() => watchSegments(page.url())[2], { timeout: 60_000 }).toBe('spec-free:900040-3')
  await expect(playingNumber(page)).toHaveText('3')
  await expect(page.locator('.episode-title')).toHaveText(/^E3 - /)
})

// HOR-1058: any episode of the run from the watch page, on the source playing
test('the watch page lists the run\'s episodes under its sources, the one playing marked, and a row opens its own on the source playing', async ({ page }) => {
  test.setTimeout(120_000)
  await page.addInitScript(([key, plugin]) => localStorage.setItem(key, JSON.stringify([plugin])), [ENABLED_PLUGINS_KEY, FREE_RELEASES] as const)
  await page.goto(`${origin}/title/anilist:900040`)
  const first = page.locator('[data-episodes] a.episode-link').first()
  await expect(first).toBeVisible({ timeout: 30_000 })
  await page.goto(`${origin}${await first.getAttribute('href')}`)
  await expect.poll(() => watchSegments(page.url())[2], { message: 'Play opened the added source\'s release', timeout: 60_000 }).toBe('spec-free:900040-1')
  const [media] = watchSegments(page.url())
  await expect(page.locator('[data-episodes] h2')).toHaveText('Episodes')
  await expect(playingNumber(page)).toHaveText('1')

  const third = page.locator('[data-episodes] a.episode-link').nth(2)
  await expect.poll(async () => watchSegments((await third.getAttribute('href'))!), { timeout: 30_000 }).toEqual([media, expect.stringMatching(/\S/), 'spec-free:900040-3'])
  await third.click()
  await expect(page.locator('.episode-title')).toHaveText(/^E3 - /)
  expect(watchSegments(page.url())[2]).toBe('spec-free:900040-3')
  await expect(playingNumber(page)).toHaveText('3')
  await page.setViewportSize({ width: 390, height: 844 })
  expect(await overflowX(page)).toBe(0)
})

// HOR-1058: a live-action show lists its seasons, and the watch page shows another one's episodes without leaving its own
test('the watch page lists another season of a show in place, the episode staying on screen', async ({ page }) => {
  await page.goto(`${origin}/watch/tmdb:93405-s1/tmdb:93405-s1e1/nf:81040344`)
  const seasons = page.locator('.watch-info [data-seasons] button')
  await expect(seasons).toHaveText(['Season 1', 'Season 2', 'Season 3'], { timeout: 30_000 })
  await expect(seasons.first()).toHaveAttribute('aria-pressed', 'true')
  const rows = page.locator('[data-episodes] .episode')
  await expect(rows.locator('.title')).toHaveText(['Red Light, Green Light'], { timeout: 30_000 })
  const address = page.url()

  await seasons.nth(1).click()
  await expect(seasons.nth(1)).toHaveAttribute('aria-pressed', 'true')
  await expect(rows.locator('.title')).toHaveText(['Bread and Lottery'], { timeout: 30_000 })
  expect(watchSegments((await rows.locator('a.episode-link').getAttribute('href'))!)[0]).toBe('ag:(tmdb:93405-s2)')
  expect(page.url()).toBe(address)
  await expect(page.locator('.player-container.fix button')).toBeVisible()
})

// HOR-1011: between a phone and a wide window the two buttons squeezed the episode into a column 81 px
// wide and the row 384 px tall (769 px, the review of 2026-10-26)
test('the watch page\'s episode buttons leave the episode at least half its row, however long the episodes they name, the trackers opened or folded', async ({ page }) => {
  await secondEpisode(page)
  const trackers = page.locator('.watch-info .tracking-compact')
  await expect(trackers.locator('[data-chip]').first()).toBeVisible({ timeout: 30_000 })
  await expect(trackers.locator('[data-chip].loading')).toHaveCount(0, { timeout: 30_000 })
  await page.locator('.step-target').evaluateAll(([previous, next]) => {
    previous!.textContent = "E1 - The Journey's End and the Long Road Home"
    next!.textContent = 'E3 - Killing Magic Is Not the Same as Being Strong'
  })
  const row = page.locator('.episode-row')
  const widths = [[1440, 900], [1101, 800], [1024, 768], [820, 1180], [769, 1024]] as const
  const measured = async () => {
    const [edges, episode, tracking] = await Promise.all([box(row), box(page.locator('.episode-main')), box(trackers)])
    return { share: episode.width / edges.width, height: edges.height, besides: edges.height - tracking.height }
  }
  // the chips the trackers start as (APP-1322) take a second line where the episode's column is narrow, which is the
  // trackers' own height: the row is as tall as the folded one but for it
  const opened: number[] = []
  for (const [width, height] of widths) {
    await page.setViewportSize({ width, height })
    const { share, besides } = await measured()
    expect(share, `${width} px, the chips: the episode's share of the row`).toBeGreaterThanOrEqual(0.5)
    opened.push(besides)
  }
  // folded, as this row was first measured
  await trackers.locator('.expand').click()
  await expect(trackers.locator('[data-tile]').first()).toBeVisible()
  for (const [at, [width, height]] of widths.entries()) {
    await page.setViewportSize({ width, height })
    const { share, height: tall, besides } = await measured()
    expect(share, `${width} px: the episode's share of the row`).toBeGreaterThanOrEqual(0.5)
    expect(tall, `${width} px: the row's height`).toBeLessThan(200)
    expect(opened[at], `${width} px, the chips: the row's height but the trackers' own, as folded`).toBeCloseTo(besides, 0)
  }
})

// HOR-1011: on a wide window Previous is drawn first and Next last, while the page lists them after the
// episode for a phone, which draws them under it
test('Tab reaches the watch page\'s episode buttons in the order they are drawn, at 1440 px and at 820 px', async ({ page }) => {
  await secondEpisode(page)
  await expect(page.locator('.watch-info .tracking-compact .group.platforms > *').first()).toBeVisible({ timeout: 30_000 })
  const order = async () => {
    await page.locator('.episode-row').evaluate(row => {
      const start = Object.assign(document.createElement('button'), { className: 'tab-start' })
      row.before(start)
      start.focus()
    })
    const reached: string[] = []
    for (let step = 0; step < 40 && reached.at(-1) !== 'last'; step++) {
      await page.keyboard.press('Tab')
      const at = await page.evaluate(() => {
        const focused = document.activeElement
        if (!focused?.closest('.episode-row')) return 'last'
        return focused.closest('.episode-step')?.classList.contains('previous') ? 'previous'
          : focused.closest('.episode-step') ? 'next'
          : 'episode'
      })
      if (reached.at(-1) !== at) reached.push(at)
    }
    await page.locator('.tab-start').evaluate(start => start.remove())
    return reached
  }
  await page.setViewportSize({ width: 1440, height: 900 })
  expect(await order()).toEqual(['previous', 'episode', 'next', 'last'])
  await page.setViewportSize({ width: 820, height: 1180 })
  expect(await order(), 'the episode first where it is drawn first').toEqual(['episode', 'previous', 'next', 'last'])
})

// HOR-1011: the trackers, score, status and episodes together, right under the title; HOR-1018 put the trackers first
test('the watch page\'s tracking sits under the title, its controls right after its trackers, at 1440 px and at 390 px', async ({ page }) => {
  await secondEpisode(page)
  const info = page.locator('.episode-info')
  const tracking = page.locator('.watch-info .tracking-compact')
  const controls = tracking.locator('.group.edit')
  const trackers = tracking.locator('.group.platforms')
  await expect(trackers.locator('[data-chip="simkl"]')).toBeVisible({ timeout: 30_000 })
  await expect(trackers.locator('[data-chip].loading')).toHaveCount(0, { timeout: 30_000 })

  await page.setViewportSize({ width: 1440, height: 900 })
  const [title, row, edit, chips] = await Promise.all([box(info), box(tracking), box(controls), box(trackers)])
  expect(row.top, 'under the title').toBeGreaterThanOrEqual(title.bottom)
  expect(Math.abs(row.left - title.left), 'from the title\'s left edge').toBeLessThan(1)
  expect(Math.abs(chips.left - title.left), 'the trackers from the title\'s left edge').toBeLessThan(1)
  expect(Math.abs(chips.top - edit.top), 'the trackers on the controls\' line').toBeLessThan(4)
  expect(edit.left - chips.right, 'the controls right after them').toBeGreaterThanOrEqual(0)
  expect(edit.left - chips.right).toBeLessThan(20)

  await page.setViewportSize({ width: 390, height: 844 })
  expect((await box(tracking)).top).toBeGreaterThanOrEqual((await box(info)).bottom)
  expect(await overflowX(page)).toBe(0)
})

// HOR-1018: the controls take the right end of the row, where the trackers' chips were, the trackers folded before them
test('the title page\'s tracking ends at the right of its column, its trackers folded before its controls, at 1440 px and at 390 px', async ({ page }) => {
  const title = await openModal(page)
  await modal(page).getByRole('link', { name: 'More details' }).click()
  await expect(heading(page)).toHaveText(title)
  const tracking = page.locator('.actions .tracking-compact')
  const trackers = tracking.locator('.group.platforms')
  // they start as chips (APP-1322), so this is the row of a viewer who folded them
  await expect(trackers.locator('[data-chip]').first()).toBeVisible({ timeout: 30_000 })
  await tracking.locator('.expand').click()
  await expect(trackers.locator('.tile').first()).toBeVisible()
  await expect(trackers.locator('[data-chip]')).toHaveCount(0)

  await page.setViewportSize({ width: 1440, height: 900 })
  const [row, edit, tiles] = await Promise.all([box(tracking), box(tracking.locator('.group.edit')), box(trackers)])
  expect(Math.abs(edit.right - row.right), 'the controls end the row').toBeLessThan(1)
  expect(Math.abs(tiles.top - edit.top), 'the trackers on the controls\' line').toBeLessThan(4)
  expect(edit.left - tiles.right, 'right before them').toBeGreaterThanOrEqual(0)
  expect(edit.left - tiles.right).toBeLessThan(20)

  await page.setViewportSize({ width: 390, height: 844 })
  expect(await overflowX(page)).toBe(0)
})

// APP-1322: a viewer who never chose gets the chips, and one who folds them finds them folded again, kept with their settings
test('the title page\'s trackers start as chips, and once folded stay folded over a reload', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto(`${origin}/title/${RATED}`)
  const tracking = page.locator('.actions .tracking-compact')
  const toggle = tracking.locator('button.expand')
  await expect(tracking.locator('[data-chip="stub"]')).toBeVisible({ timeout: 30_000 })
  await expect(toggle).toHaveAttribute('aria-expanded', 'true')
  await expect(tracking.locator('[data-tile]')).toHaveCount(0)

  await toggle.click()
  await expect(tracking.locator('[data-tile="stub"]')).toBeVisible()
  await page.reload()
  await expect(tracking.locator('[data-tile="stub"]')).toBeVisible({ timeout: 30_000 })
  await expect(toggle).toHaveAttribute('aria-expanded', 'false')
  await expect(tracking.locator('[data-chip]')).toHaveCount(0)
  expect(await page.evaluate(key => JSON.parse(localStorage.getItem(key)!), COMPACT_PREFS_KEY), 'kept as a fold').toEqual({ targets: {}, expanded: false })
})

// APP-1263: Dark Reader coloured html on series.fkn.app, and past body's screen-tall box the page showed its grey
test('a title page taller than the screen paints html and body stub\'s own colour, and tells the browser and Dark Reader it is dark', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto(`${origin}/title/${RATED}`)
  await expect(page.locator('[data-episodes] .episode').first()).toBeVisible({ timeout: 30_000 })
  const painted = await page.evaluate(() => ({
    tall: document.documentElement.scrollHeight > innerHeight,
    html: getComputedStyle(document.documentElement).backgroundColor,
    body: getComputedStyle(document.body).backgroundColor,
    scheme: getComputedStyle(document.documentElement).colorScheme,
    said: [...document.head.querySelectorAll('meta[name="color-scheme"], meta[name="darkreader-lock"]')].map(meta => [meta.getAttribute('name'), meta.getAttribute('content')]),
  }))
  expect(painted).toEqual({ tall: true, html: 'rgb(15, 15, 15)', body: 'rgb(15, 15, 15)', scheme: 'dark', said: [['color-scheme', 'dark'], ['darkreader-lock', null]] })
})

// APP-1390: stub's own list drew its initial where every other tracker draws its icon
test('stub\'s own list draws stub\'s mark in its tile, its chip and its card, from no address, named as before', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto(`${origin}/title/${RATED}`)
  const row = page.locator('.actions .tracking-compact')
  const drawn = (logo: Locator) => logo.evaluate(logo => {
    const image = logo.querySelector('img')
    const { width, height } = image?.getBoundingClientRect() ?? {}
    return { letter: logo.querySelector('.letter') !== null, scheme: image?.src.split(',')[0], loaded: image?.complete === true && image.naturalWidth > 0, size: [width, height] }
  })
  const mark = (size: number) => ({ letter: false, scheme: 'data:image/svg+xml', loaded: true, size: [size, size] })
  const chip = row.locator('[data-chip="stub"] .logo-button')
  await expect.poll(() => drawn(chip.locator('.logo')), { message: 'the chip', timeout: 30_000 }).toEqual(mark(22))
  await expect(chip).toHaveAccessibleName('Stub entry')

  // folded, as the row starts for a viewer who folded them
  await row.locator('.expand').click()
  const tile = row.locator('[data-tile="stub"]')
  await expect.poll(() => drawn(tile.locator('.logo')), { message: 'the tile', timeout: 30_000 }).toEqual(mark(14))
  await expect(tile).toHaveAccessibleName(/^Stub: /)

  await row.locator('.expand').click()
  // a card draws its head again once its list answers, so stub's is opened once every list has
  await expect(row.locator('[data-chip].loading')).toHaveCount(0, { timeout: 30_000 })
  await chip.click()
  const logo = row.locator('[data-card="stub"] .head .logo')
  await expect.poll(() => drawn(logo), { message: 'its card', timeout: 30_000 }).toEqual(mark(22))
  // drawn, not only loaded: the mark's orange beside its ticket, and the ticket's white in the middle
  const png = (await logo.screenshot({ animations: 'disabled' })).toString('base64')
  const [edge, middle] = await page.evaluate(async png => {
    const bitmap = await createImageBitmap(new Blob([Uint8Array.from(atob(png), char => char.charCodeAt(0))], { type: 'image/png' }))
    const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d')!
    context.drawImage(bitmap, 0, 0)
    const at = (x: number, y: number) => Array.from(context.getImageData(Math.floor(bitmap.width * x), Math.floor(bitmap.height * y), 1, 1).data.slice(0, 3))
    return [at(0.08, 0.5), at(0.5, 0.5)]
  }, png)
  expect(edge!.map((channel, at) => Math.abs(channel - [0xff, 0x5c, 0x39][at]!)).every(off => off <= 8), `the orange beside the ticket, ${edge!.join(' ')}`).toBe(true)
  expect(Math.min(...middle!), `the ticket's white, ${middle!.join(' ')}`).toBeGreaterThanOrEqual(240)
})

test('Episodes draws a page of 12, in the modal too, and its controls move through the rest', async ({ page }) => {
  await openModal(page)
  // the control: AniZip lists 26 episodes (tests/fake-fetch.ts)
  await expect(modal(page).locator('.episode')).toHaveCount(12, { timeout: 30_000 })
  await expect(modal(page).getByRole('navigation', { name: 'Episodes pages' }).getByRole('button', { name: 'Page 3' })).toBeVisible()
  await modal(page).getByRole('link', { name: 'More details' }).click()
  const episodes = page.locator('[data-episodes]')
  const numbers = episodes.locator('.episode .number')
  await expect(numbers).toHaveText(Array.from({ length: 12 }, (_, index) => `${index + 1}`), { timeout: 30_000 })
  const pages = episodes.getByRole('navigation', { name: 'Episodes pages' })
  await pages.getByRole('button', { name: 'Next page' }).click()
  await expect(numbers).toHaveText(Array.from({ length: 12 }, (_, index) => `${index + 13}`))
  await pages.getByRole('button', { name: 'Page 3' }).click()
  await expect(numbers).toHaveText(['25', '26'])
  await expect(pages.getByRole('button', { name: 'Page 3' })).toHaveAttribute('aria-current', 'page')
  await expect(pages.getByRole('button', { name: 'Next page' })).toHaveAttribute('aria-disabled', 'true')
})

// how far a list's controls sit below the list's top, each slot's left edge, and how many lines they take
const place = (pages: Locator) => pages.evaluate(nav => {
  const slots = [...nav.children].filter(slot => slot.getAttribute('role') !== 'status').map(slot => slot.getBoundingClientRect())
  const below = nav.getBoundingClientRect().top - nav.previousElementSibling!.getBoundingClientRect().top
  return { below: Math.round(below), lefts: slots.map(slot => Math.round(slot.left)), lines: new Set(slots.map(slot => Math.round(slot.top))).size }
})

// AniZip lists 1,100 episodes for mal:21 (tests/fake-fetch.ts), 92 pages of 12
const LONG = `/title/ag:(mal:21)`

test('a long list draws one page, and its controls move through it in place, at 1440 and 390 px', async ({ page }) => {
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 844 })
    await page.goto(`${origin}${LONG}`)
    const episodes = page.locator('[data-episodes]')
    const numbers = episodes.locator('.episode .number')
    const pages = episodes.getByRole('navigation', { name: 'Episodes pages' })
    await expect(pages.getByRole('button')).toHaveText(['', '1', '2', '3', '4', '5', '…', '92', ''], { timeout: 30_000 })
    await expect(numbers).toHaveCount(12)
    const first = await place(pages)
    expect(first.lines, `${width}: the controls sit on one line`).toBe(1)

    await pages.getByRole('button', { name: 'Next page' }).click()
    await expect(numbers.first()).toHaveText('13')
    await expect(pages.getByRole('button', { name: 'Page 2' })).toHaveAttribute('aria-current', 'page')
    // the list is taller than the screen, so paging from under it brings its first row back into view, under the header
    const { y } = (await episodes.locator('.episode').first().boundingBox())!
    const header = (await page.locator('header').first().boundingBox())!
    expect(y, `${width}: the new page's first row is clear of the header`).toBeGreaterThanOrEqual(header.y + header.height)
    expect(y, `${width}: the new page's first row is in view`).toBeLessThan(844)

    await pages.getByRole('button', { name: 'Page 5' }).click()
    await expect(pages.getByRole('button')).toHaveText(['', '1', '…', '4', '5', '6', '…', '92', ''])
    expect((await place(pages)).lefts, `${width}: the slots stay put`).toEqual(first.lefts)
    // the gap after page 6 leads halfway to 92
    await pages.getByRole('button', { name: 'Page 49' }).click()
    await expect(numbers.first()).toHaveText('577')
    await expect(pages.getByRole('button')).toHaveText(['', '1', '…', '48', '49', '50', '…', '92', ''])
    expect((await place(pages)).lefts, `${width}: the slots stay put`).toEqual(first.lefts)
    await pages.getByRole('button', { name: 'Page 92' }).click()
    await expect(numbers).toHaveText(Array.from({ length: 8 }, (_, index) => `${index + 1093}`))
    expect((await place(pages)).lefts, `${width}: the slots stay put`).toEqual(first.lefts)
    expect(await overflowX(page)).toBe(0)
  }
})

test('paging a list that is all on screen to its short last page leaves the controls where they were', async ({ page }) => {
  for (const width of [1440, 390]) {
    // At 390 px the controls can end at 3075 px while the facts load.
    await page.setViewportSize({ width, height: 3400 })
    await page.goto(`${origin}${LONG}`)
    const episodes = page.locator('[data-episodes]')
    const numbers = episodes.locator('.episode .number')
    const pages = episodes.getByRole('navigation', { name: 'Episodes pages' })
    await expect(numbers).toHaveCount(12, { timeout: 30_000 })
    // AniList answers last, with one relation, so the page of them held above the list at 390 px settles: a click on a
    // control still moving is retried by Playwright with the control scrolled to the screen's middle, which this would then measure
    await expect(page.locator('[data-relations]')).toBeVisible({ timeout: 30_000 })
    const first = await place(pages)
    const scrolled = await page.evaluate(() => scrollY)
    await pages.getByRole('button', { name: 'Page 92' }).click()
    await expect(numbers).toHaveCount(8)
    expect(await place(pages), `${width}: the controls stay put`).toEqual(first)
    expect(await page.evaluate(() => scrollY), `${width}: and the page did not scroll`).toBe(scrolled)
  }
})

const onPage = (locator: Locator) => locator.evaluate(element => Math.round(element.getBoundingClientRect().top + scrollY))

// where `selector` sits on the page in every frame drawn from now on, so a move undone a frame later is seen too
const everyFrame = async (page: Page, selector: string) => {
  await page.evaluate(selector => {
    const tops = new Set<number>()
    const record = () => {
      const element = document.querySelector(selector)
      if (element) tops.add(Math.round(element.getBoundingClientRect().top + scrollY))
      requestAnimationFrame(record)
    }
    requestAnimationFrame(record)
    Object.assign(window, { tops })
  }, selector)
  return () => page.evaluate(() => [...(window as unknown as { tops: Set<number> }).tops])
}

// AniList answers anilist:900010 five seconds late, after AniZip's title and 26 episodes for mal:900010, with its
// description, facts and four relations, and AniZip names that AniList id, so the MAL address reaches AniList through
// it (tests/fake-fetch.ts). French's heading is the widest beside the series graph button, whose label is cut there at
// 360 px, and Japanese's is drawn in a fallback font.
for (const [width, late, language] of [
  [390, 'ag:(anilist:900010,mal:900010)', 'en'], [390, 'ag:(mal:900010)', 'en'], [360, 'ag:(anilist:900010,mal:900010)', 'en'],
  [360, 'ag:(anilist:900010,mal:900010)', 'fr'], [390, 'ag:(anilist:900010,mal:900010)', 'ja'],
] as const) {
  test(`${width} px wide${language === 'en' ? '' : ` in ${language}`}, the description, facts and Relations keep their place while AniList answers ${late} late, so the episode page buttons stay put`, async ({ page }) => {
    if (language !== 'en') await page.addInitScript(([key, value]) => localStorage.setItem(key!, value!), [LANGUAGE_KEY, language])
    const say = (id: string) => language === 'en' ? id : catalogues()[language]![id]!
    await page.setViewportSize({ width, height: 844 })
    // Keep the late reply separate from removing facts that no source supplied.
    const finishSources = await holdMissingSources(page)
    await page.goto(`${origin}/title/${late}`)
    const pages = page.locator('[data-episodes] nav')
    await expect(pages).toBeVisible({ timeout: 30_000 })
    await expect(page.locator('[data-relations]'), 'the control: AniList has not answered yet').toHaveCount(0)
    const held = await onPage(pages)
    const tops = await everyFrame(page, '[data-episodes] nav')
    await expect(page.locator('[data-relations] a.relation-card')).toHaveCount(3, { timeout: 30_000 })
    await expect(page.locator('.facts'), 'the control: with its facts').toContainText('Spec Tag 30')
    await expect(page.getByRole('button', { name: say('Expand') }), 'and its description').toBeVisible()
    const missing = page.locator('dl.facts > .placeholder')
    await expect(missing, 'Season and Also known as are still pending').toHaveCount(2)
    await page.evaluate(() => new Promise(requestAnimationFrame))
    expect(await tops()).toEqual([held])
    await finishSources()
    await expect(missing, 'empty rows leave once every source has answered').toHaveCount(0, { timeout: 30_000 })
    await expect(page.locator('.facts')).toContainText('Spec Tag 30')
    expect(await page.locator('[data-franchise-open] svg').evaluate(icon => icon.getBoundingClientRect().width), 'the graph icon keeps its size').toBe(15)
    expect(await page.locator('[data-relations] > h2').evaluate(heading => Math.round(heading.querySelector('[data-franchise-open]')!.getBoundingClientRect().right - heading.getBoundingClientRect().right)), 'the graph button ends inside its heading').toBeLessThanOrEqual(0)
    if (language === 'en') expect(await page.locator('[data-franchise-open] span').evaluate(label => label.scrollWidth - label.clientWidth), 'its label whole').toBe(0)
    // a short value's box runs to the line's end, so the fade there is past its text
    expect(await page.locator('.facts > div').first().evaluate(line => Math.round(line.getBoundingClientRect().right - line.querySelector('dd')!.getBoundingClientRect().right))).toBe(0)
    // a Japanese title, drawn in a fallback font, keeps its line as tall as the rest
    const line = page.locator('.facts > div').first()
    const tall = await height(line)
    await line.locator('dd').evaluate(value => { value.textContent = '薬屋のひとりごと' })
    expect(await height(line)).toBe(tall)
    expect(await overflowX(page)).toBe(0)
  })
}

test('1440 px wide, the Relations held are a row of cards as tall as the row drawn, with no page buttons, which a row seldom needs', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto(`${origin}/title/ag:(anilist:900010,mal:900010)`)
  const held = page.locator('.relations.placeholder')
  await expect(held).toBeVisible({ timeout: 30_000 })
  const row = await height(held)
  const relations = page.locator('[data-relations]')
  await expect(relations.locator('a.relation-card')).toHaveCount(3, { timeout: 30_000 })
  // from the heading's top to the cards' bottom, above the page buttons four relations need
  expect(await relations.evaluate(section => Math.round(section.querySelector('.grid')!.getBoundingClientRect().bottom - section.getBoundingClientRect().top))).toBe(row)
})

test('a fact is one line where the facts sit above the lists, at a tablet\'s 800 px too, and wraps beside them at 1440 px', async ({ page }) => {
  const line = (label: string) => page.locator('.facts > div').filter({ has: page.locator('dt', { hasText: new RegExp(`^${label}$`) }) })
  for (const [width, oneLine] of [[800, true], [1440, false]] as const) {
    await page.setViewportSize({ width, height: 900 })
    await page.goto(`${origin}/title/ag:(anilist:900010,mal:900010)`)
    await expect(line('Tags')).toContainText('Spec Tag 30', { timeout: 30_000 })
    // its tags one row of pills
    expect(await height(line('Tags')) === await height(line('Tags').locator('.chip').first()), `${width} px`).toBe(oneLine)
  }
})

// AniList answers Spec Rated with its score and one relation, and JustWatch, finding it by that title, five seconds
// later with four ratings (tests/fake-fetch.ts)
const RATED = 'ag:(anilist:900040,mal:900040)'
const RATED_CHIPS = ['26 Episodes', 'TV Show', 'Finished', '82%', 'IMDb 8.0', 'TMDB 8.7', 'Rotten Tomatoes 92%', 'JustWatch 95%']

test('390 px wide, the ratings JustWatch gives late are chips after the score, so the episode page buttons stay put', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(`${origin}/title/${RATED}`)
  const pages = page.locator('[data-episodes]').getByRole('navigation', { name: 'Episodes pages' })
  await expect(page.locator('[data-relations]'), 'AniList has answered').toBeVisible({ timeout: 30_000 })
  await expect(pages).toBeVisible()
  const ratings = page.locator('.body').getByText(/IMDb 8\.0/)
  await expect(ratings, 'the control: JustWatch has not answered yet').toHaveCount(0)
  const held = await onPage(pages)
  const tops = await everyFrame(page, '[data-episodes] nav')
  await expect(ratings).toBeVisible({ timeout: 30_000 })
  await page.evaluate(() => new Promise(requestAnimationFrame))
  expect(await tops()).toEqual([held])
  const row = page.locator('.heading > .chips')
  const chips = row.locator('.chip')
  await expect(chips).toHaveText(RATED_CHIPS)
  expect(await overflowX(page), 'the row scrolls, not the page').toBe(0)
  expect(await chips.evaluateAll(boxes => boxes.every(chip => chip.scrollWidth <= chip.clientWidth && chip.scrollHeight <= chip.clientHeight)), 'each chip\'s text fits it').toBe(true)
  await row.evaluate(box => { box.scrollLeft = box.scrollWidth })
  expect(await row.evaluate(box => Math.round(box.getBoundingClientRect().right - box.lastElementChild!.getBoundingClientRect().right)), 'scrolled to its end, the last chip is clear of the 3rem fade').toBeGreaterThanOrEqual(30)
})

test('the ratings are chips after the score, one row at 1024 px as at 1440 px, where all show, and a title JustWatch alone names shows them too', async ({ page }) => {
  const row = page.locator('.heading > .chips')
  const chips = row.locator('.chip')
  for (const width of [1024, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    await page.goto(`${origin}/title/${RATED}`)
    await expect(chips).toHaveText(RATED_CHIPS, { timeout: 30_000 })
    expect(await height(row), `${width} px: one row`).toBe(await height(chips.first()))
  }
  await expect(chips.last()).toBeInViewport({ ratio: 1 })
  // its second season, listed with no episodes, so its ratings are its only chips
  await page.goto(`${origin}/title/jw:900040-900042`)
  await expect(heading(page)).toHaveText('Spec Rated', { timeout: 30_000 })
  await expect(chips).toHaveText(RATED_CHIPS.slice(4))
})

// opened cold, nothing but the address's name says whether JustWatch's number is the show or the film of it
test('a show\'s page opened cold at an address naming JustWatch alone draws the show its name spells', async ({ page }) => {
  await page.goto(`${origin}/title/ag:(jw:900040)/spec-rated`)
  await expect(heading(page)).toHaveText('Spec Rated', { timeout: 30_000 })
})

// Spec Late (anilist:900010) has three genres and thirty tags (tests/fake-fetch.ts).
const LATE = 'ag:(anilist:900010,mal:900010)'

/**
 * A pill's fill and its row's as drawn over the opaque colour behind them, its text's contrast on its fill, its corner
 * and padding.
 */
const pillLook = (pill: Locator) => pill.evaluate(element => {
  const rgba = (value: string) => {
    const [r, g, b, a = 1] = value.match(/[\d.]+/g)!.map(Number)
    return [r!, g!, b!, a]
  }
  const over = (top: number[], under: number[]) => under.map((channel, index) => top[index]! * top[3]! + channel * (1 - top[3]!))
  const drawn = (from: Element | null) => {
    const layers: number[][] = []
    for (let at = from; at; at = at.parentElement) {
      layers.unshift(rgba(getComputedStyle(at).backgroundColor))
      if (layers[0]![3] === 1) break
    }
    return layers.reduce((under, layer) => over(layer, under), [0, 0, 0])
  }
  const fill = drawn(element)
  const style = getComputedStyle(element)
  const text = over(rgba(style.color), fill)
  const luminance = (rgb: number[]) => {
    const [r, g, b] = rgb.map(channel => channel / 255).map(channel => channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4)
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
  }
  const [light, dark] = [luminance(text), luminance(fill)].sort((a, b) => b - a)
  return {
    fill: Math.round(luminance(fill) * 1000),
    row: Math.round(luminance(drawn(element.parentElement)) * 1000),
    text: Math.round(luminance(text) * 1000),
    contrast: (light! + 0.05) / (dark! + 0.05),
    radius: parseFloat(style.borderTopLeftRadius),
    padding: parseFloat(style.paddingInlineStart),
  }
})

const expectPills = async (where: string, pills: Locator) => {
  const [genre, tag] = await Promise.all([pillLook(pills.locator('.genre').first()), pillLook(pills.locator('.tag').first())])
  for (const [name, look] of [['genre', genre], ['tag', tag]] as const) {
    expect(look.contrast, `${where}: a ${name}'s text holds AA on its pill`).toBeGreaterThanOrEqual(4.5)
    expect(look.fill, `${where}: a ${name} is filled lighter than its row`).toBeGreaterThan(look.row)
    expect(look.radius, `${where}: a ${name} is rounded`).toBeGreaterThan(0)
    expect(look.padding, `${where}: a ${name} is padded`).toBeGreaterThan(0)
  }
  expect(genre.fill, `${where}: a genre's fill is lighter than a tag's`).toBeGreaterThan(tag.fill)
  expect(genre.text, `${where}: a genre's text is brighter than a tag's`).toBeGreaterThan(tag.text)
}

// AniList answers Spec Late after AniZip's title and episodes. At 769 px, the widest
// rows still beside their date, each title wraps and its content column meets the date's.
for (const [width, height, language] of [[1280, 800, 'en'], [769, 900, 'en'], [769, 900, 'ar'], [390, 844, 'ar']] as const) {
  test(`${width} px wide in ${language}, a preview marks its sources loading, as a whole and on each episode row, until every one has answered, nothing moving as the marks go`, async ({ page }) => {
    test.setTimeout(120_000)
    await page.addInitScript(([key, value]) => localStorage.setItem(key!, value!), [LANGUAGE_KEY, language])
    await page.setViewportSize({ width, height })
    const finishPreview = await holdMissingSources(page)
    await page.goto(`${origin}/media/${LATE}`)
    const name = language === 'en' ? 'Loading' : catalogues()[language]!['Loading']!
    const line = modal(page).locator('.hero .stack > .line')
    const rows = modal(page).locator('.episode:not(.placeholder)')
    await expect(rows).toHaveCount(12, { timeout: 30_000 })
    await expect(modal(page).locator('[data-relations]'), 'the control: AniList has not answered yet').toHaveCount(0)
    await expect(line.getByRole('img', { name, exact: true }), 'the preview\'s mark').toBeVisible()
    await expect(rows.locator('.origins').getByRole('img', { name, exact: true }), 'a mark on each row').toHaveCount(12)
    // after the line's text, which is at its left in Arabic
    expect(await line.evaluate(element => {
      const text = document.createRange()
      text.selectNode(element.firstChild!)
      const { left, right } = text.getBoundingClientRect()
      const mark = element.querySelector('[role="img"]')!.getBoundingClientRect()
      const direction = getComputedStyle(element).direction
      return { direction, after: direction === 'rtl' ? mark.right <= left + 0.5 : mark.left >= right - 0.5 }
    })).toEqual({ direction: language === 'ar' ? 'rtl' : 'ltr', after: true })
    // how far each row's mark is from its date, across or down, the larger; 0 or less where they touch
    const apart = await rows.evaluateAll(rows => rows.map(row => {
      const mark = row.querySelector('.origins [role="img"]')!.getBoundingClientRect()
      const date = row.querySelector('.date')!.getBoundingClientRect()
      return Math.round(Math.max(date.left - mark.right, mark.left - date.right, date.top - mark.bottom, mark.top - date.bottom))
    }))
    expect(apart.every(px => px >= 4), `each row's mark clear of its date: ${apart.join(', ')}`).toBe(true)
    const place = () => Promise.all([
      line.evaluate(element => Math.round(element.getBoundingClientRect().height)),
      rows.evaluateAll(rows => rows.map(row => {
        const top = row.getBoundingClientRect().top
        return [...row.querySelectorAll('.title, .origins, .date')].map(element => Math.round(element.getBoundingClientRect().top - top))
      })),
    ])
    const held = await place()

    await expect(modal(page).locator('[data-relations] a.relation-card').first()).toBeVisible({ timeout: 30_000 })
    await finishPreview()
    await expect(modal(page).getByRole('img', { name, exact: true })).toHaveCount(0, { timeout: 60_000 })
    expect(await place()).toEqual(held)
  })
}

test('a title\'s genres and tags are filled pills, the tags dimmer, on its page and in a series\' preview', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto(`${origin}/title/${LATE}`)
  const facts = page.locator('.facts')
  await expect(facts.locator('.chip.tag')).toHaveCount(30, { timeout: 30_000 })
  await expect(facts.locator('.chip.genre')).toHaveText(['Drama', 'Mystery', 'Psychological'])
  await expectPills('the page', facts)

  await page.goto(`${origin}/media/${LATE}`)
  const side = modal(page).locator('.columns > .side')
  await expect(side.locator('.chip.tag'), 'the first five tags').toHaveCount(5, { timeout: 30_000 })
  await expectPills('the preview', side)
})

// STUB-362: the owner, "Genre tags on media-preview/details should be clickable and redirect on genre search"
test('a genre on a title\'s page and in its preview opens the search for it, the preview closing, and a reload keeps it', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto(`${origin}/media/${LATE}`)
  const drama = modal(page).locator('.columns > .side .chip.genre', { hasText: 'Drama' })
  const fill = () => drama.evaluate(element => getComputedStyle(element).backgroundColor)
  await expect(drama).toBeVisible({ timeout: 30_000 })
  await expect(drama, 'no underline').toHaveCSS('text-decoration-line', 'none')
  const rest = await fill()
  await drama.hover()
  await expect.poll(fill, 'lighter under the pointer').not.toBe(rest)
  await drama.click()
  await expect(page).toHaveURL(`${origin}/search?genre=Drama`)
  await expect(modal(page)).toHaveCount(0)
  const picked = page.getByRole('button', { name: 'Remove Drama', exact: true })
  await expect(picked).toBeVisible()
  await page.reload()
  await expect(picked).toBeVisible({ timeout: 30_000 })

  await page.goto(`${origin}/title/${LATE}`)
  const mystery = page.locator('.facts .chip.genre', { hasText: 'Mystery' })
  await mystery.focus()
  await expect(mystery, 'a ring when reached from the keyboard').toHaveCSS('outline-style', 'solid', { timeout: 30_000 })
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(`${origin}/search?genre=Mystery`)
  await expect(page.getByRole('button', { name: 'Remove Mystery', exact: true })).toBeVisible()
})

test('a work opened from a search opens over its results, and closing it, or Back, returns to them where they were, at 1440 and 390 px', async ({ page }) => {
  await page.goto(`${origin}/`)
  const season = await page.locator('h2.title a[href^="/search"]').first().getAttribute('href', { timeout: 30_000 })
  const cards = page.locator('.grid a.card.link[href^="/media/"]')
  for (const [width, height] of [[1440, 900], [390, 844]] as const) {
    await page.setViewportSize({ width, height })
    await page.goto(`${origin}${season}`)
    const card = cards.nth(30)
    await expect(card).toBeVisible({ timeout: 30_000 })
    await card.scrollIntoViewIfNeeded()
    const y = await page.evaluate(() => scrollY)
    expect(y, `${width} px: the control, the card is down the page`).toBeGreaterThan(300)
    const results = await cards.count()

    await card.click()
    await expect(page).toHaveURL(/\/media\//)
    await expect(modal(page).locator('h2.title')).toHaveText(/\S/, { timeout: 30_000 })
    await expect(cards, `${width} px: the results under it`).toHaveCount(results)
    await expect(page.locator('h2.title a[href^="/search"]'), `${width} px: not the home page`).toHaveCount(0)

    await page.locator('[data-party-scroll]').click({ position: { x: 4, y: height / 2 } })
    await expect(page).toHaveURL(`${origin}${season}`)
    await expect(modal(page)).toHaveCount(0)
    await expect(cards).toHaveCount(results)
    expect(await page.evaluate(() => scrollY), `${width} px: closed where it was`).toBe(y)

    await card.click()
    await expect(modal(page).locator('h2.title')).toHaveText(/\S/, { timeout: 30_000 })
    await page.goBack()
    await expect(page).toHaveURL(`${origin}${season}`)
    await expect(modal(page)).toHaveCount(0)
    await expect(cards).toHaveCount(results)
    await expect.poll(() => page.evaluate(() => scrollY), `${width} px: Back where it was`).toBe(y)

    // the title page and Back draw the results again under the preview, and the browser's own restore stops short
    await card.click()
    await modal(page).getByRole('link', { name: 'More details' }).click({ timeout: 30_000 })
    await expect(heading(page)).toHaveText(/\S/, { timeout: 30_000 })
    await page.goBack()
    await expect(modal(page).locator('h2.title')).toHaveText(/\S/, { timeout: 30_000 })
    await expect(cards).toHaveCount(results)
    await page.locator('[data-party-scroll]').click({ position: { x: 4, y: height / 2 } })
    await expect(page).toHaveURL(`${origin}${season}`)
    await expect.poll(() => page.evaluate(() => scrollY), `${width} px: closed where it was, after the title page`).toBe(y)
  }
})

test('over a search, a picture pasted on the preview is left alone, and one pasted in the header\'s bar is one step', async ({ page }) => {
  test.setTimeout(120_000)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto(`${origin}/`)
  const season = await page.locator('h2.title a[href^="/search"]').first().getAttribute('href', { timeout: 30_000 })
  await page.goto(`${origin}${season}`)
  await page.locator('.grid a.card.link[href^="/media/"]').first().click({ timeout: 30_000 })
  await expect(modal(page).locator('h2.title')).toHaveText(/\S/, { timeout: 30_000 })
  // the address grows to the work's every id as its sources answer, a beat after the title draws, so the preview's own
  // is the one it holds once every source has answered
  await expect(modal(page).locator('.hero .stack > .line').getByRole('img', { name: 'Loading', exact: true })).toHaveCount(0, { timeout: 60_000 })
  const preview = page.url()
  const paste = () => page.evaluate(async () => {
    const canvas = new OffscreenCanvas(64, 36)
    const context = canvas.getContext('2d')!
    context.fillStyle = '#c33'
    context.fillRect(0, 0, 64, 36)
    const transfer = new DataTransfer()
    transfer.items.add(new File([await canvas.convertToBlob({ type: 'image/png' })], 'shot.png', { type: 'image/png' }))
    const event = new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true })
    ;(document.activeElement ?? document).dispatchEvent(event)
    return { taken: event.defaultPrevented, steps: history.length }
  })

  await modal(page).focus()
  expect((await paste()).taken, 'on the preview').toBe(false)
  await expect(page).toHaveURL(preview)

  // the open preview hides the rest of the page from the accessibility tree, so the bar is found by its place
  await page.locator('header form input:not([type="file"])').click()
  const { taken, steps } = await paste()
  expect(taken, 'in the bar').toBe(true)
  await expect(page).toHaveURL(/\/search\?scene=/)
  expect(await page.evaluate(() => history.length), 'one step').toBe(steps + 1)
  await page.goBack()
  await expect(page).toHaveURL(preview)
})

test('a work opened from the home page still closes to the home page', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto(`${origin}/`)
  await page.locator('a[href^="/media/"]').first().click({ timeout: 30_000 })
  await expect(modal(page).locator('h2.title')).toHaveText(/\S/, { timeout: 30_000 })
  await expect(page.locator('h2.title a[href^="/search"]'), 'the home page under it').toHaveCount(1)
  await page.locator('[data-party-scroll]').click({ position: { x: 4, y: 450 } })
  await expect(page).toHaveURL(`${origin}/`)
  await expect(modal(page)).toHaveCount(0)
})

test('the score follows a gold star, on a title\'s page, in a series\' preview and on a search\'s cards and rows', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  const GOLD = 'rgb(245, 197, 24)'
  await page.goto(`${origin}/title/${RATED}`)
  const chip = page.locator('.heading > .chips > .chip').filter({ hasText: /^82%$/ })
  await expect(chip).toBeVisible({ timeout: 30_000 })
  await expect(chip.locator('svg.lucide-star')).toHaveCSS('color', GOLD)

  await page.goto(`${origin}/media/${RATED}`)
  const score = modal(page).locator('.columns > .side > .score')
  await expect(score).toHaveText('82%', { timeout: 30_000 })
  await expect(score.locator('svg.lucide-star')).toHaveCSS('color', GOLD)

  // the season's works, scored by the bundled catalogue
  await page.goto(`${origin}/`)
  const season = await page.locator('h2.title a[href^="/search"]').first().getAttribute('href', { timeout: 30_000 })
  for (const [mode, item] of [['card', '.cards > a .detail-top > .score'], ['list', '.rows > a .column > .score']] as const) {
    await page.evaluate(([key, value]) => localStorage.setItem(key!, value!), [DISPLAY_MODE_KEY, mode])
    await page.goto(`${origin}${season}`)
    const scored = page.locator(item).first()
    await expect(scored, mode).toHaveText(/^\d+%$/, { timeout: 30_000 })
    await expect(scored.locator('svg.lucide-star'), mode).toHaveCSS('color', GOLD)
  }
})

// the rig's catalogue gives no genres, so a card and a row are each given the two widest a film carries
test('a search\'s cards and rows draw genre pills as a title\'s page does, one row inside a card, a row as tall as its cover', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto(`${origin}/`)
  const season = await page.locator('h2.title a[href^="/search"]').first().getAttribute('href', { timeout: 30_000 })
  for (const [mode, item, under] of [['card', '.cards > a', '.detail'], ['list', '.rows > a', '.heading']] as const) {
    await page.evaluate(([key, value]) => localStorage.setItem(key!, value!), [DISPLAY_MODE_KEY, mode])
    await page.goto(`${origin}${season}`)
    const first = page.locator(item).first()
    await expect(first.locator('.cover'), mode).toBeVisible({ timeout: 30_000 })
    const drawn = await first.evaluate((element, under) => {
      const row = element.querySelector(under)!.appendChild(document.createElement('div'))
      row.className = 'chips'
      row.append(...['Action & Adventure', 'Science-Fiction'].map(name => Object.assign(document.createElement('span'), { className: 'chip genre', textContent: name })))
      const bounds = element.getBoundingClientRect()
      const padding = parseFloat(getComputedStyle(element).paddingTop) + parseFloat(getComputedStyle(element).paddingBottom)
      return {
        inside: [...row.children].every(pill => {
          const box = pill.getBoundingClientRect()
          return box.bottom <= bounds.bottom + 0.5 && box.left >= bounds.left - 0.5 && box.right <= bounds.right + 0.5
        }),
        look: [...row.children].map(pill => [getComputedStyle(pill).display, getComputedStyle(pill).borderTopWidth].join(' ')),
        coverHigh: Math.round(bounds.height - padding) === Math.round(element.querySelector('.cover')!.getBoundingClientRect().height),
      }
    }, under)
    expect(drawn, mode).toEqual({ inside: true, look: ['block 0px', 'block 0px'], coverHigh: true })
  }
})

test('390 px wide, no pill runs past its row, a long tag cut inside its pill in a preview and whole in a page\'s scrolling row', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  /**
   * Every pill against its row, scrolled to its end, once the last tag reads as long as a source might write one: whether
   * it is cut, and whether its end shows inside the row there.
   */
  const measure = (row: Locator) => row.evaluate(element => {
    const last = element.querySelector('.tag:last-child')!
    last.textContent = 'A Tag Named Far Longer Than Any Phone Is Wide, As A Source Might Write One'
    element.scrollLeft = element.scrollWidth * (getComputedStyle(element).direction === 'rtl' ? -1 : 1)
    const bounds = element.getBoundingClientRect()
    const end = last.getBoundingClientRect()
    return {
      past: [...element.querySelectorAll('.chip')].filter(pill => {
        const box = pill.getBoundingClientRect()
        return box.top < bounds.top - 0.5 || box.bottom > bounds.bottom + 0.5 || (pill === last && box.right > bounds.right + 0.5)
      }).map(pill => pill.textContent),
      cut: last.scrollWidth > last.clientWidth && getComputedStyle(last).textOverflow === 'ellipsis',
      wide: end.width > bounds.width,
    }
  })

  await page.goto(`${origin}/media/${LATE}`)
  const chips = modal(page).locator('.columns > .side > .chips')
  await expect(chips.locator('.tag')).toHaveCount(5, { timeout: 30_000 })
  expect(await measure(chips), 'the preview').toEqual({ past: [], cut: true, wide: false })
  expect(await chips.evaluate(row => [...row.children].every(pill => pill.getBoundingClientRect().right <= row.getBoundingClientRect().right + 0.5)), 'the preview: every pill').toBe(true)
  expect(await overflowX(page)).toBe(0)

  // a fact is one line here, so its pills are one row that scrolls inside its line, the line as tall as a pill, and a
  // tag wider than the line is read whole by scrolling it
  await page.goto(`${origin}/title/${LATE}`)
  const tags = page.locator('.facts > .pills').filter({ has: page.locator('.tag') })
  await expect(tags.locator('.tag')).toHaveCount(30, { timeout: 30_000 })
  const row = tags.locator('dd')
  expect(await row.evaluate(dd => dd.scrollWidth > dd.clientWidth), 'the control: thirty tags are wider than the line').toBe(true)
  expect(await measure(row), 'the page').toEqual({ past: [], cut: false, wide: true })
  expect(await height(tags)).toBe(await height(tags.locator('.tag').first()))
  expect(await overflowX(page)).toBe(0)
})

// HOR-1059: no empty band between the title and the tracking; HOR-830 put it atop the description's column
test('the preview\'s tracking starts its description\'s column level with the facts beside it at 1440 px, under the title at 390 px, and a long note under it moves neither', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto(`${origin}/media/${RATED}`)
  const tracking = modal(page).locator('.columns > .main > .tracking-compact')
  const facts = modal(page).locator('.columns > .side > .facts')
  const controls = tracking.locator('.group.edit')
  await expect(facts).toContainText(/2023/, { timeout: 30_000 })
  await expect(tracking.locator('[data-chip]').first()).toBeVisible({ timeout: 30_000 })
  // the score heads that column
  const [row, side] = await Promise.all([box(tracking), box(modal(page).locator('.columns > .side'))])
  expect(Math.abs(row.top - side.top), 'level with the facts').toBeLessThan(1)

  // a failed save's line longer than the whole row
  const held = (await box(controls)).top
  await tracking.locator('.notes').evaluate(notes => notes.insertAdjacentHTML('beforeend', `<div class="note">${'MyAnimeList did not save the status and episode 12 and the score. '.repeat(6)}<button type="button">Retry</button></div>`))
  expect((await box(controls)).top, 'the controls stay where they were').toBe(held)

  await page.setViewportSize({ width: 390, height: 844 })
  expect((await box(tracking)).top, 'on a phone, under the title').toBeGreaterThanOrEqual((await box(modal(page).locator('h2.title'))).bottom)
  expect(await overflowX(page)).toBe(0)
})

// AniList answers Spec Film, a film with a description and one relation, and JustWatch, finding it by that title, five
// seconds later with its TMDB id and seven services without in-app playback (tests/fake-fetch.ts)
const FILM = 'ag:(anilist:900050)'
const FILM_SOURCES = ['HIDIVE', 'Hoopla', 'Philo', 'Plex', 'Pluto TV', 'The Roku Channel', 'Tubi']
// Four public offers in this fixture name the movie. The other three are availability only.
const filmPlayers = async (row: Locator) => {
  const links = row.locator('a[href]')
  await expect(links).toHaveCount(4)
  expect(await links.evaluateAll(anchors => anchors.map(a => a.getAttribute('href')!.split('/').at(-1)!).sort((a, b) => a.localeCompare(b)))).toEqual([
    'hoopla:900050.tm900050', 'plex:900050.tm900050', 'pluto:900050.tm900050', 'tubi:900050.tm900050',
  ])
  await expect(row.locator('a:not([href^="/watch/"]), [target]')).toHaveCount(0)
}
const FILM_VIEWS = [
  { path: `/media/${FILM}`, row: '.modal .main > .sources', below: '.modal [data-relations]' },
  { path: `/title/${FILM}`, row: '.heading > .description ~ .watch', below: '.body > .actions' },
]
// the title page draws a film's places to watch as the watch page's buttons, the preview as cards (HOR-830)
const FILM_PAGE = FILM_VIEWS.filter(({ path }) => path.startsWith('/title/'))

// what a film's button looks like: the watch page's 3.2rem icon, its name at 1.45rem weight 600
const look = (link: Element) => {
  const icon = link.querySelector('.icon')!.getBoundingClientRect()
  const name = getComputedStyle(link.querySelector('.name')!)
  return { icon: [Math.round(icon.width), Math.round(icon.height)], name: [name.fontSize, name.fontWeight], markers: link.querySelectorAll('.ext, .play').length }
}
// how many lines a film's buttons take, how far a name falls short of its box, whether a line left room for the
// button wrapped after it, and whether each one is inside their row
const packing = (buttons: Locator) => buttons.evaluateAll(links => {
  const row = links[0]!.parentElement!
  const { left, right } = row.getBoundingClientRect()
  const gap = parseFloat(getComputedStyle(row).columnGap)
  const boxes = links.map(link => link.getBoundingClientRect())
  const range = document.createRange()
  const slack = links.map(link => {
    const name = link.querySelector('.name')!
    range.selectNodeContents(name)
    return name.getBoundingClientRect().width - range.getBoundingClientRect().width
  })
  const wrapped = (index: number) => index > 0 && Math.round(boxes[index]!.top) > Math.round(boxes[index - 1]!.top)
  return {
    lines: 1 + boxes.filter((_, index) => wrapped(index)).length,
    slack: Math.round(Math.max(...slack)),
    roomLeft: boxes.some((box, index) => wrapped(index) && boxes[index - 1]!.right + gap + box.width <= right),
    inside: boxes.every(box => box.left >= left && box.right <= right),
  }
})

test('a film\'s page lists every place to watch it under its description as the watch page\'s buttons, side by side', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  for (const { path, row } of FILM_PAGE) {
    await page.goto(`${origin}${path}`)
    const buttons = page.locator(row).locator('.source')
    await expect(buttons, path).toHaveCount(FILM_SOURCES.length, { timeout: 30_000 })
    expect((await buttons.locator('.name').allTextContents()).sort(), path).toEqual(FILM_SOURCES)
    await filmPlayers(page.locator(row))
    expect(await buttons.first().evaluate(look), path).toEqual({ icon: [32, 32], name: ['14.5px', '600'], markers: 1 })
    await expect(page.locator(row).locator('.label'), `${path}: no label`).toHaveCount(0)
    const { lines, slack, roomLeft, inside } = await packing(buttons)
    expect(slack, `${path}: each as wide as what it holds`).toBe(0)
    expect(roomLeft, `${path}: a line holds every button that fits`).toBe(false)
    expect(lines, `${path}: side by side`).toBeLessThan(FILM_SOURCES.length)
    expect(inside, `${path}: none past the row's edge`).toBe(true)
  }
})

// how many of `cards` each line holds, and whether every one is inside the list
const cardLines = (cards: Locator) => cards.evaluateAll(cards => {
  const { left, right } = cards[0]!.closest('ul')!.getBoundingClientRect()
  const tops = cards.map(card => Math.round(card.getBoundingClientRect().top))
  return {
    counts: [...new Set(tops)].map(top => tops.filter(other => other === top).length),
    inside: cards.every(card => card.getBoundingClientRect().left >= left && card.getBoundingClientRect().right <= right),
  }
})

// HOR-830: design 3's service cards atop the description, smaller (the owner, 2026-10-30: "change the sources row to be
// the same as the 3: service cards please? but make them a bit smaller, not the same size as they are on the 3")
// 769 px is the narrowest window with the facts beside the description, 768 the widest with them under it
test('a film\'s preview draws every place to watch it under its description as cards naming each service, never fewer than two to a line, and opens exact offers in Stub', async ({ page }) => {
  // four loads, each given the 30 s its wait for the cards allows: JustWatch alone holds each 5 s (tests/fake-fetch.ts),
  // so the four took 24.5 s here, and on half a CPU ran out of the default 30 for the whole test at 768 px (2026-11-02)
  test.setTimeout(120_000)
  for (const [width, height, counts] of [[1440, 900, [4, 3]], [769, 1024, [2, 2, 2, 1]], [768, 1024, [4, 3]], [390, 844, [2, 2, 2, 1]]] as const) {
    await page.setViewportSize({ width, height })
    await page.goto(`${origin}/media/${FILM}`)
    const cards = modal(page).locator('.columns > .main > .description + .sources:last-child .source')
    await expect(cards, `${width}`).toHaveCount(FILM_SOURCES.length, { timeout: 30_000 })
    expect((await cards.locator('.name').allTextContents()).sort()).toEqual(FILM_SOURCES)
    const card = (name: string) => cards.filter({ has: page.locator('.name', { hasText: new RegExp(`^${name}$`) }) })
    await filmPlayers(modal(page).locator('.main > .sources'))
    await expect(card('Tubi').locator('.how')).toHaveText('Plays here')
    await expect(card('The Roku Channel').locator('.how')).not.toHaveText('Plays here')
    await expect(cards.locator('.mark')).toHaveCount(4)
    const sizes = await cards.evaluateAll(links => [...new Set(links.map(link => `${Math.round(link.getBoundingClientRect().width)}x${Math.round(link.getBoundingClientRect().height)}`))])
    expect(sizes, `${width}: one size`).toHaveLength(1)
    expect(await cardLines(cards), `${width}`).toEqual({ counts, inside: true })
    await expect(modal(page).locator('.movie > .actions > a.play')).toHaveAttribute('href', /^\/watch\//)
    expect(await overflowX(page)).toBe(0)
  }
})

test('a film\'s preview holds three cards\' place while JustWatch has not answered, so the list grows only by the lines past theirs', async ({ page }) => {
  for (const [width, viewport] of [[1440, 900], [390, 844]] as const) {
    await page.setViewportSize({ width, height: viewport })
    await page.goto(`${origin}/media/${FILM}`)
    const list = modal(page).locator('.main > .sources')
    const content = page.locator('.modal > .content')
    const slots = list.locator('.source-pending')
    const cards = list.locator('.source')
    const description = '.modal .columns > .main > .description'
    const below = '.modal [data-relations]'
    await expect(page.locator(`${description}:not(.pending)`), `${width}`).toBeVisible({ timeout: 30_000 })
    await expect(slots, `${width}: the control: held while JustWatch has not answered`).toHaveCount(3)
    await expect(modal(page).locator('.movie > .actions > .play-pending'), `${width}: the control: and Play's place`).toBeVisible()
    const slot = await box(slots.first())
    const heldLines = (await cardLines(slots)).counts.length
    const held = { list: await height(list), content: await onPage(content), description: await onPage(page.locator(description)), below: await onPage(page.locator(below)) }
    const tops = await everyFrame(page, below)
    await expect(cards, `${width}`).toHaveCount(FILM_SOURCES.length, { timeout: 30_000 })
    await page.evaluate(() => new Promise(requestAnimationFrame))
    await expect(slots).toHaveCount(0)
    const card = await box(cards.first())
    expect([card.width, card.height], `${width}: a card the size of a place held`).toEqual([slot.width, slot.height])
    const gap = await list.evaluate(list => parseFloat(getComputedStyle(list).rowGap))
    const grow = await height(list) - held.list
    expect(grow, `${width}`).toBe(Math.round(((await cardLines(cards)).counts.length - heldLines) * (card.height + gap)))
    // Play replaces the held place once a regional service names this exact film.
    const shift = await onPage(content) - held.content
    if (width === 1440) expect(shift, 'Play\'s place going over the trailer moves nothing under it').toBe(0)
    expect(await onPage(page.locator(description)), `${width}: the description, over the cards, keeps its place`).toBe(held.description + shift)
    expect(await tops(), `${width}: what is under the cards moves once`).toEqual([held.below, held.below + grow + shift])
  }
})

// a film's details can say it is one before a source names its title
test('a film\'s preview holds one line of its title over its trailer, at 1440 and 390 px', async ({ page }) => {
  for (const [width, height] of [[1440, 900], [390, 844]] as const) {
    await page.setViewportSize({ width, height })
    await page.goto(`${origin}/media/${FILM}`)
    const title = modal(page).locator('.hero.film > .over > .stack > h2.title')
    await expect(title, `${width}`).toHaveText('Spec Film', { timeout: 30_000 })
    await expect(modal(page).locator('.sources .source-pending').first(), `${width}: a placeholder to copy, while JustWatch is out`).toBeVisible()
    // the title's placeholder in the title's place, as the hero draws it before the title lands
    const [held, line] = await title.evaluate(title => {
      const placeholder = title.ownerDocument.querySelector('.modal .sources .source-pending')!.cloneNode() as Element
      placeholder.className = placeholder.className.replace('source-pending', 'title-pending')
      title.replaceWith(placeholder)
      const { width, height } = placeholder.getBoundingClientRect()
      placeholder.replaceWith(title)
      return [{ width, height }, title.getBoundingClientRect().height]
    })
    expect(Math.round(held.height), `${width}: as tall as the title's line`).toBe(Math.round(line))
    expect(held.width, `${width}`).toBeGreaterThan(0)
  }
})

test('390 px wide, a film\'s buttons are as wide as what they hold, as many to a line as fit, the first line landing in the place held for it', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  for (const { path, row, below } of FILM_PAGE) {
    await page.goto(`${origin}${path}`)
    const buttons = page.locator(row).locator('.source')
    const pending = page.locator(row).locator('.pending')
    await expect(page.locator(below), path).toBeVisible({ timeout: 30_000 })
    await expect(pending, `${path}: the control: held while JustWatch has not answered`).toBeVisible()
    const placeholder = (await pending.boundingBox())!
    const heldRow = await height(page.locator(row))
    const held = await onPage(page.locator(below))
    const tops = await everyFrame(page, below)
    await expect(buttons, path).toHaveCount(FILM_SOURCES.length, { timeout: 30_000 })
    await page.evaluate(() => new Promise(requestAnimationFrame))
    const first = (await buttons.first().boundingBox())!
    expect(Math.round(first.height), `${path}: a button is as tall as the place held`).toBe(Math.round(placeholder.height))
    expect(Math.round(first.y), `${path}: and lands in it`).toBe(Math.round(placeholder.y))
    const grow = await height(page.locator(row)) - heldRow
    expect(await tops(), `${path}: what is under them moves by the lines past the first`).toEqual([...new Set([held, held + grow])])
    const { lines, slack, roomLeft, inside } = await packing(buttons)
    expect(slack, `${path}: each as wide as what it holds`).toBe(0)
    expect(roomLeft, `${path}: a line holds every button that fits`).toBe(false)
    expect(lines, `${path}: they wrap`).toBeGreaterThan(1)
    expect(lines, `${path}: side by side, not one column`).toBeLessThan(FILM_SOURCES.length)
    expect(inside, `${path}: none past the row's edge`).toBe(true)
    expect(await overflowX(page), `${path}: nothing runs past the page`).toBe(0)
  }
})

test('390 px wide, a film\'s button with a name longer than its row wraps the name and stays inside', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  for (const { path, row } of FILM_PAGE) {
    await page.goto(`${origin}${path}`)
    const buttons = page.locator(row).locator('.source')
    await expect(buttons, path).toHaveCount(FILM_SOURCES.length, { timeout: 30_000 })
    const name = buttons.first().locator('.name')
    const tall = await height(buttons.first())
    await name.evaluate(name => { name.textContent = 'A Streaming Service With A Very Long Name, With Ads' })
    expect(await height(buttons.first()), `${path}: the name takes a second line`).toBeGreaterThan(tall)
    expect(await name.evaluate(name => name.scrollWidth <= name.clientWidth), `${path}: none of the name cut off`).toBe(true)
    await expect(buttons.first().locator('.ext')).toHaveCount(0)
    await expect(buttons.first().locator('.play')).toHaveCount(1)
    expect((await packing(buttons)).inside, `${path}: none past the row's edge`).toBe(true)
    expect(await overflowX(page), `${path}: nothing runs past the page`).toBe(0)
  }
})

test('390 px wide, a film\'s card in the preview with a name longer than it keeps its size, the name on one line and the site inside it', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(`${origin}/media/${FILM}`)
  const card = modal(page).locator('.main > .sources .source').first()
  await expect(card).toBeVisible({ timeout: 30_000 })
  const size = async () => { const { width, height } = await box(card); return [width, height] }
  const held = await size()
  await card.locator('.name').evaluate(name => { name.textContent = 'A Streaming Service With A Very Long Name, With Ads' })
  expect(await size(), 'as tall, as wide').toEqual(held)
  // a name wrapped in the card's fixed height is cut through its second line rather than shown as one
  expect(await card.locator('.name').evaluate(name => [name.scrollHeight <= name.clientHeight, name.scrollWidth > name.clientWidth]), 'one whole line, cut short').toEqual([true, true])
  expect(await card.evaluate(link => ['.name', '.how'].every(part => link.querySelector(part)!.getBoundingClientRect().right <= link.getBoundingClientRect().right)), 'the name and the site inside').toBe(true)
  expect(await overflowX(page)).toBe(0)
})

// every site the icon row at `row` draws from the first frame, however briefly
const recordSites = (page: Page, row: string) => page.addInitScript(row => {
  const seen = new Set<string>()
  const record = () => {
    for (const site of document.querySelectorAll(`${row} > .origin`)) seen.add(site.getAttribute('title')!)
    requestAnimationFrame(record)
  }
  requestAnimationFrame(record)
  Object.assign(window, { seen })
}, row)
const sitesSeen = (page: Page) => page.evaluate(() => [...(window as unknown as { seen: Set<string> }).seen])

test('a film\'s title page keeps the catalogue sites beside Play, and none of the services its buttons name, at any point, opened again at the address it grew to', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  const row = '.body > .actions .origins'
  await recordSites(page, row)
  for (const load of ['opened', 'reloaded', 'reloaded again']) {
    await (load === 'opened' ? page.goto(`${origin}/title/${FILM}`) : page.reload())
    // JustWatch alone names TMDB, so the row has drawn its sites for every origin JustWatch's answer named
    await expect(page.locator(`${row} > [title="TMDB"]`), `${load}: JustWatch has answered`).toHaveCount(1, { timeout: 30_000 })
    const seen = await sitesSeen(page)
    expect(seen, `${load}: the control: a catalogue site stays`).toContain('AniList')
    expect(seen.filter(site => FILM_SOURCES.includes(site)), load).toEqual([])
    await expect(page, `${load}: the control: at the address naming every service`).toHaveURL(/jw:900050/)
  }
})

test('a film\'s modal keeps the catalogue sites in its links, and none of the services its cards name, at any point', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  const row = '.modal .links > .origins'
  await recordSites(page, row)
  await page.goto(`${origin}/media/${FILM}`)
  await expect(page.locator(`${row} > [title="TMDB"]`), 'JustWatch has answered').toHaveCount(1, { timeout: 30_000 })
  await expect(modal(page).locator('.main > .sources .source'), 'the control: the services are the cards').toHaveCount(FILM_SOURCES.length)
  const seen = await sitesSeen(page)
  expect(seen, 'the control: a catalogue site stays').toContain('AniList')
  expect(seen.filter(site => FILM_SOURCES.includes(site))).toEqual([])
})

// an old bookmark or party link names the work by one source, and JustWatch searches only for a work asked as a cluster
test('a film opened at its bare AniList address lists every place to watch it, and its address grows to name them, in the modal and on its page', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  const query = '?trace=1&filter=one%2Btwo&filter=three'
  await page.addInitScript(() => { Object.assign(window, { initialHistoryLength: history.length }) })
  for (const { path, row } of FILM_VIEWS) {
    const bare = path.replace(FILM, 'anilist:900050')
    await page.goto(`${origin}${bare}${query}`)
    const buttons = page.locator(row).locator('.source')
    await expect(buttons, bare).toHaveCount(FILM_SOURCES.length, { timeout: 30_000 })
    expect((await buttons.locator('.name').allTextContents()).sort(), bare).toEqual(FILM_SOURCES)
    await expect(page, bare).toHaveURL(new RegExp(`/${path.split('/')[1]}/ag:\\([^/]*jw:900050`))
    const url = new URL(page.url())
    expect(url.search, bare).toBe(query)
    const lengths = await page.evaluate(() => {
      const { initialHistoryLength } = window as typeof window & { initialHistoryLength: number }
      return { before: initialHistoryLength, after: window.history.length }
    })
    expect(lengths.after, bare).toBe(lengths.before)
    if (path.startsWith('/media/')) {
      const uri = url.pathname.split('/')[2]!
      const trace = modal(page).locator('a[data-trace-link]')
      await expect(trace).toHaveAttribute('data-trace-link', uri)
      const target = new URL((await trace.getAttribute('href'))!, origin)
      expect(target.pathname).toBe('/debug/trace')
      expect(target.searchParams.get('uri')).toBe(uri)
      // The opening flag applies again when a later route no longer overrides it.
      await page.evaluate(() => history.replaceState(history.state, '', location.pathname + '?trace=0'))
      await expect(trace).toHaveCount(0)
      await page.evaluate(() => history.replaceState(history.state, '', location.pathname))
      await expect(trace).toHaveAttribute('data-trace-link', uri)
    }
  }
})

// AniList names Spec Rated's official site and two places it streams (tests/fake-fetch.ts)
test('the places AniList says a title streams are icons after its sources\', on its page and in its modal', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  for (const [path, row] of [[`/title/${RATED}`, '.body > .actions .origins'], [`/media/${RATED}`, '.modal .links > .origins']] as const) {
    await page.goto(`${origin}${path}`)
    const sites = page.locator(`${row} > .origin`)
    await expect(sites.last(), path).toHaveAttribute('title', 'iQ', { timeout: 30_000 })
    // a fresh worker can draw the links before a source it names has its icon: AniList's came 20 to 30 ms after them
    await expect(page.locator(`${row} > .origin[title="AniList"]`), path).toHaveCount(1)
    const titles = await sites.evaluateAll(links => links.map(link => link.getAttribute('title')))
    expect(titles.slice(-2), path).toEqual(['Bilibili TV', 'iQ'])
    expect(titles, `${path}: the control: the sources' icons are drawn`).toContain('AniList')
    expect(titles, path).not.toContain('Official Site')
    await expect(page.locator(STREAMING_LINKS)).toHaveCount(2)
    expect(await page.locator(STREAMING_LINKS).evaluateAll(items => items.map(item => item.getAttribute('href')))).toEqual([
      'https://www.bilibili.tv/en/media/900040', 'https://www.iq.com/album/spec-rated',
    ])
    expect(await sites.evaluateAll(items => items.every(item => item.matches('a[href][target="_blank"][rel~="noreferrer"]')))).toBe(true)
  }
})

test('a series opened at its bare AniList address shows the ratings JustWatch gives, and its address grows to name JustWatch, on its page and in the modal', async ({ page }) => {
  await page.goto(`${origin}/title/anilist:900040`)
  await expect(page.locator('.heading > .chips .chip')).toHaveText(RATED_CHIPS, { timeout: 30_000 })
  await expect(page).toHaveURL(/\/title\/ag:\([^/]*jw:900040/)
  await page.goto(`${origin}/media/anilist:900040`)
  await expect(page).toHaveURL(/\/media\/ag:\([^/]*jw:900040/, { timeout: 30_000 })
})

// AniList answers Spec Prime Film, and JustWatch, five seconds later, with Prime Video on amazon.co.jp, which stub plays
// for a viewer in Japan, and Tubi (tests/fake-fetch.ts)
const PRIME_FILM = 'ag:(anilist:900070)'

test.describe('a viewer in Japan', () => {
  test.use({ timezoneId: 'Asia/Tokyo' })

  test('an added catalogue has its own link and a separate Play card on a film and its preview', async ({ page }) => {
    test.setTimeout(90_000)
    await page.addInitScript(([key, plugin]) => localStorage.setItem(key, JSON.stringify([plugin])), [ENABLED_PLUGINS_KEY, ACCOUNT_RELEASES] as const)
    for (const [route, area, width] of [['title', '.actions', 390], ['media', '.modal .links', 1440]] as const) {
      await page.setViewportSize({ width, height: 900 })
      await page.goto(`${origin}/${route}/${PRIME_FILM}`)
      const play = page.locator('a.source[title="Spec Paid"]')
      await expect(play).toHaveAttribute('href', /^\/watch\/.+\/spec-paid:900070-1/, { timeout: 30_000 })
      const links = page.locator(`${area} .origins`)
      const site = links.getByRole('link', { name: 'Spec Paid' })
      await expect(site).toHaveAttribute('href', 'https://spec-paid.test/')
      await expect(site.locator('.letter')).toHaveText('S')
      await expect(site).toHaveAttribute('target', '_blank')
      await expect(page.locator('a.source[title="Prime Video"]')).toBeVisible({ timeout: 30_000 })
      await expect(links.getByRole('link', { name: 'Prime Video' })).toHaveCount(0)
      expect(await overflowX(page)).toBe(0)
    }
  })

  test('a film Prime Video plays in stub has Play in the modal and its button opens the watch page; turned off, only availability remains', async ({ page }) => {
    const bar = modal(page).locator('.movie > .actions')
    const button = (name: string) => modal(page).locator('.main > .sources .source').filter({ has: page.locator('.name', { hasText: new RegExp(`^${name}$`) }) })
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto(`${origin}/media/${PRIME_FILM}`)
    await expect(bar.locator('> a.play')).toBeVisible({ timeout: 30_000 })
    // HOR-1059's open point for films: the tracking shares Play's row rather than leaving a band under it
    const middle = async (locator: Locator) => { const { y, height } = (await locator.boundingBox())!; return y + height / 2 }
    expect(Math.abs(await middle(bar.locator('> a.play')) - await middle(bar.locator('.tracking-compact .group.edit'))), 'the tracking on Play\'s middle').toBeLessThan(1)
    // a failed save's line longer than the whole row; the block sits on the trailer's foot, so the line under it lifts
    // Play and the tracking together
    const beside = () => Promise.all([box(bar.locator('> a.play')), box(bar.locator('.tracking-compact .group.edit'))])
      .then(([play, controls]) => [controls.top - play.top, controls.left - play.left])
    const held = await beside()
    await bar.locator('.tracking-compact > .notes').evaluate(notes => notes.insertAdjacentHTML('beforeend', `<div class="note">${'MyAnimeList did not save the status and episode 12 and the score. '.repeat(6)}<button type="button">Retry</button></div>`))
    expect(await beside(), 'the tracking stays beside Play').toEqual(held)
    await expect(button('Prime Video')).toHaveAttribute('href', /^\/watch\/.+\/amazon:amzn1\.dv\.gti\.900070$/)
    expect(await button('Prime Video').getAttribute('target')).toBeNull()
    await expect(button('Tubi')).toBeVisible()
    await expect(button('Tubi')).toHaveAttribute('href', /\/tubi:900070\.tm900070$/)
    await expect(button('Tubi')).not.toHaveAttribute('target')
    await expect(bar.locator('> a:not(.play), > img'), 'no source beside Play').toHaveCount(0)
    await expect(button('Prime Video').locator('.how')).toHaveText('Plays here')

    await page.addInitScript(key => localStorage.setItem(key, '["amazon","tubi"]'), DISABLED_SOURCES_KEY)
    await page.goto(`${origin}/media/${PRIME_FILM}`)
    await expect(button('Prime Video')).toBeVisible({ timeout: 30_000 })
    await expect(button('Prime Video')).not.toHaveAttribute('href')
    await expect(button('Prime Video')).not.toHaveAttribute('target')
    await expect(bar.locator('> a.play, > .play-pending')).toHaveCount(0)
  })

  test('a film Prime Video plays in stub has Play in the modal at its bare AniList address too', async ({ page }) => {
    await page.goto(`${origin}/media/anilist:900070`)
    await expect(modal(page).locator('.movie > .actions > a.play')).toBeVisible({ timeout: 30_000 })
  })

  test('a film Prime Video plays in stub is on the watch page an old link opens by its bare AniList address', async ({ page }) => {
    await page.goto(`${origin}/watch/anilist:900070/jw:900070-1`)
    await expect(page.locator('.list a[title="Prime Video"]')).toBeVisible({ timeout: 30_000 })
  })

  test('a new visitor can browse a film without the website card until choosing to play it', async ({ page }) => {
    const questions: string[][] = []
    await page.exposeFunction('specWebsiteCard', (reasons: string[]) => {
      questions.push(reasons)
      return true
    })
    await page.goto(`${origin}/media/${PRIME_FILM}`)
    const prime = modal(page).locator('.main > .sources a.source').filter({ hasText: 'Prime Video' })
    await expect(prime).toHaveAttribute('href', /\/amazon:amzn1\.dv\.gti\.900070$/, { timeout: 30_000 })
    await expect(modal(page).locator('.tracking-compact .group.edit')).toBeVisible({ timeout: 30_000 })
    expect(questions).toEqual([])
    await prime.click()
    await expect(page.locator('.player-container iframe')).toBeVisible({ timeout: 30_000 })
    expect(questions).toHaveLength(1)
    expect(questions[0]).toEqual(expect.arrayContaining(['Play episodes and films', 'Read and update your lists', 'Find a scene from a picture']))
  })

  test('a direct player link after Not now waits for Play and asks for that player alone', async ({ page }) => {
    const questions: string[][] = []
    await page.exposeFunction('specWebsiteCard', (reasons: string[]) => {
      questions.push(reasons)
      return questions.length > 1
    })
    await page.goto(`${origin}/watch/${PRIME_FILM}/jw:900070-1/amazon:amzn1.dv.gti.900070`)
    const player = page.locator('.player-container')
    const play = player.getByRole('button', { name: 'Play', exact: true })
    await expect(play).toBeVisible({ timeout: 30_000 })
    await expect(player.locator('iframe')).toHaveCount(0)
    expect(questions).toHaveLength(1)
    expect(questions[0]).toContain('Play episodes and films')
    await play.click()
    await expect(player.locator('iframe')).toBeVisible({ timeout: 30_000 })
    expect(questions.slice(1)).toEqual([['Play episodes and films']])
  })

  // HOR-1011: the sources follow the player and the episode's row, so another source never takes its height from the video
  test('the player stays 16:9 however many sources the watch page lists, with the episode under it on the first screen, and the sources below', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto(`${origin}/watch/${PRIME_FILM}/jw:900070-1/amazon:amzn1.dv.gti.900070`)
    const player = page.locator('.player-container')
    const cards = page.locator('.watch-info .list > *')
    await expect(player.locator('iframe'), 'Prime Video plays here for a viewer in Japan').toBeVisible({ timeout: 30_000 })
    await expect(cards).toHaveCount(2, { timeout: 30_000 })
    await expect(cards.filter({ hasText: 'Tubi' })).toHaveCount(1)
    const ratio = async () => { const { width, height } = await box(player); return width / height }
    expect(await ratio()).toBeCloseTo(16 / 9, 2)

    // Four more, as a title more sources list.
    await cards.first().evaluate(card => { for (let i = 0; i < 4; i++) card.parentElement!.append(card.cloneNode(true)) })
    await expect(cards).toHaveCount(6)
    expect(await ratio(), 'the same player with six').toBeCloseTo(16 / 9, 2)
    await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight))
    const last = await box(cards.last())
    expect(last.top, 'the last reached by scrolling the page').toBeGreaterThan(0)
    expect(last.bottom).toBeLessThanOrEqual(844)

    await page.setViewportSize({ width: 1440, height: 900 })
    await page.evaluate(() => scrollTo(0, 0))
    const [screen, row] = await Promise.all([box(player), box(page.locator('.episode-row'))])
    expect(screen.height, 'as tall as the first screen leaves it').toBeGreaterThan(600)
    expect(row.top).toBeGreaterThanOrEqual(screen.bottom)
    expect(row.bottom, 'the episode on the first screen').toBeLessThanOrEqual(900)
    expect((await box(page.locator('.watch-info .list'))).top, 'the sources below it').toBeGreaterThanOrEqual(row.bottom)
    expect(await overflowX(page)).toBe(0)
  })

  // Disable the free Tubi edition to exercise the remaining Prime Video sign-in prompt.
  test('with nothing to play until the viewer signs in, the player\'s place asks, in the player\'s box on a wide window and grown to fit its rows on a phone', async ({ page }) => {
    test.setTimeout(120_000)
    await page.addInitScript(key => localStorage.setItem(key, '["tubi"]'), DISABLED_SOURCES_KEY)
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto(`${origin}/watch/${PRIME_FILM}/jw:900070-1`)
    const prompt = page.locator('.player-container.no-source')
    await expect(prompt.locator('h2')).toHaveText('No source you can play here yet', { timeout: 60_000 })
    await expect(prompt.locator('li[data-source="amazon"] .name')).toHaveText('Prime Video')
    await expect(prompt.locator('li[data-source="amazon"] button')).toHaveText('Sign in')
    await expect(prompt.getByRole('button', { name: 'Browse sources' })).toBeVisible()
    expect(page.url(), 'Play opened nothing').not.toContain('/amazon:')
    const [screen, row] = await Promise.all([box(prompt), box(page.locator('.episode-row'))])
    expect(screen.height, 'the player\'s box, as tall as the first screen leaves it').toBeGreaterThan(600)
    expect(row.top, 'the episode under it').toBeGreaterThanOrEqual(screen.bottom)
    expect(row.bottom, 'on the first screen').toBeLessThanOrEqual(900)

    // three sites to sign in to, as an episode more of them list
    await prompt.locator('li').evaluate(row => { for (let i = 0; i < 2; i++) row.parentElement!.append(row.cloneNode(true)) })
    for (const [width, height] of [[390, 844], [320, 640]] as const) {
      await page.setViewportSize({ width, height })
      const outer = await box(prompt)
      for (const part of await prompt.locator('h2, li, > button').all()) {
        const inner = await box(part)
        expect(inner.top, `${width} px: inside the box`).toBeGreaterThanOrEqual(outer.top)
        expect(inner.bottom, `${width} px: inside the box`).toBeLessThanOrEqual(outer.bottom)
        expect(inner.left).toBeGreaterThanOrEqual(outer.left)
        expect(inner.right).toBeLessThanOrEqual(outer.right)
      }
      expect((await box(page.locator('.episode-row'))).top, `${width} px: the episode under it`).toBeGreaterThanOrEqual(outer.bottom)
      expect(await overflowX(page)).toBe(0)
    }
  })

  test('Play selects the built-in free Tubi edition before requesting a Prime sign-in', async ({ page }) => {
    test.setTimeout(90_000)
    await page.goto(`${origin}/watch/${PRIME_FILM}/jw:900070-1`)
    await expect(page).toHaveURL(/\/jw:900070-1\/tubi:900070\.tm900070$/, { timeout: 60_000 })
  })

  // HOR-1033, the owner, 2026-10-26: "if we know that the user has previously logged into CR, then we should ask him to
  // re-log into his account, otherwise we wait for the free source"; Prime Video plays the film once the viewer signs
  // in, and an added source's release with nothing to fix
  for (const [viewer, before, sourceUri] of [
    ['signed in to Prime Video here before, and signed out since, gets Prime Video, for its player to ask them to sign in again', true, 'amazon:amzn1.dv.gti.900070'],
    ['never signed in to Prime Video here gets the added source\'s release, and Prime Video never first', false, 'spec-free:900070-1'],
  ] as const) {
    test(`with a release that plays with nothing to fix, a viewer ${viewer}`, async ({ page }) => {
      test.setTimeout(120_000)
      await page.addInitScript(key => localStorage.setItem(key, '["tubi"]'), DISABLED_SOURCES_KEY)
      await page.addInitScript(([plugin, list, key, before]) => {
        localStorage.setItem(list, JSON.stringify([plugin]))
        if (before) localStorage.setItem(key, JSON.stringify({ prime: { state: 'signed-out', checkedAt: Date.now(), signedInBefore: true } }))
        // every address the page goes to, Play's own replace included
        const addresses: string[] = []
        Object.assign(window, { addresses })
        for (const name of ['pushState', 'replaceState'] as const) {
          const original = history[name].bind(history)
          history[name] = (data, unused, url) => { addresses.push(String(url)); original(data, unused, url) }
        }
      }, [FREE_RELEASES, ENABLED_PLUGINS_KEY, SITE_STATUS_KEY, before] as const)
      await page.goto(`${origin}/watch/${PRIME_FILM}/jw:900070-1`)
      await expect(page.locator('.list [title="3 releases on Spec Free"]'), 'the releases joined the film').toBeVisible({ timeout: 60_000 })
      // the address keeps the added sources' query, as every link here does
      await expect(page).toHaveURL(new RegExp(`/jw:900070-1/${sourceUri.replaceAll('.', '\\.')}(\\?|$)`), { timeout: 60_000 })
      // nothing here plays on the cloud before the release, so this holds without Play's wait for it too: the wait is
      // pinned in tests/unit/router/watch/watch-page.test.tsx, on the extension
      const named = await page.evaluate(() => (window as unknown as { addresses: string[] }).addresses
        .map(address => decodeURIComponent(new URL(address, location.href).pathname).split('/')[4])
        .filter(Boolean))
      expect([...new Set(named)], 'the sources the address named').toEqual([sourceUri])
    })
  }

  // HOR-1033, the owner, 2026-10-26, on whether an added source can say its releases need an account: "Yes, it should
  // be able to." Its `access` and `account` cross the package connection to the worker, and Play reads the answer
  for (const [account, sourceUri] of [['signed-in', 'spec-paid:900070-1'], ['signed-out', 'spec-free:900070-1']] as const) {
    test(`an added source ranked first whose releases need an account, answering ${account}, opens ${sourceUri}`, async ({ page }) => {
      test.setTimeout(120_000)
      await page.addInitScript(([plugins, list, order, key, account]) => {
        localStorage.setItem(list, JSON.stringify(plugins))
        localStorage.setItem(order, JSON.stringify(['spec-paid', 'spec-free']))
        localStorage.setItem(key, account)
        const addresses: string[] = []
        Object.assign(window, { addresses })
        for (const name of ['pushState', 'replaceState'] as const) {
          const original = history[name].bind(history)
          history[name] = (data, unused, url) => { addresses.push(String(url)); original(data, unused, url) }
        }
      }, [[ACCOUNT_RELEASES, FREE_RELEASES], ENABLED_PLUGINS_KEY, PLAY_ORDER_KEY, SPEC_ACCOUNT_KEY, account] as const)
      await page.goto(`${origin}/watch/${PRIME_FILM}/jw:900070-1`)
      await expect(page).toHaveURL(new RegExp(`/jw:900070-1/${sourceUri.replaceAll('.', '\\.')}(\\?|$)`), { timeout: 60_000 })
      const named = await page.evaluate(() => (window as unknown as { addresses: string[] }).addresses
        .map(address => decodeURIComponent(new URL(address, location.href).pathname).split('/')[4])
        .filter(Boolean))
      expect([...new Set(named)], 'the sources the address named').toEqual([sourceUri])
    })
  }

  // the owner, 2026-12-06: "we could make the sources have "tags" at the top when on source card display mode with
  // "Account" "Premium""; Prime Video is a paid site, and the added Spec Paid declares that its releases need an account
  test('in Cards a source card tags what playing it needs inside its card, Premium and Account, at 1440 and 390 px, and List tags none', async ({ page }) => {
    test.setTimeout(120_000)
    await page.addInitScript(([plugins, list]) => localStorage.setItem(list, JSON.stringify(plugins)), [[FREE_RELEASES, ACCOUNT_RELEASES], ENABLED_PLUGINS_KEY] as const)
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto(`${origin}/watch/${PRIME_FILM}/jw:900070-1`)
    const sources = page.locator('.watch-info.sources')
    const card = (title: string) => sources.locator(`.list > .source[title="${title}"]`)
    await expect(card('3 releases on Spec Paid')).toBeVisible({ timeout: 60_000 })
    await expect(card('3 releases on Spec Free')).toBeVisible()
    await expect(card('Prime Video')).toBeVisible()
    const outside = (tag: Locator) => tag.evaluate(element => {
      const inner = element.getBoundingClientRect()
      const outer = element.closest('.source')!.getBoundingClientRect()
      return Math.max(outer.left - inner.left, inner.right - outer.right, outer.top - inner.top, inner.bottom - outer.bottom)
    })
    const corner = (tag: Locator) => tag.evaluate(element => {
      const inner = element.getBoundingClientRect()
      const outer = element.closest('.source')!.getBoundingClientRect()
      return Math.max(inner.top - outer.top, outer.right - inner.right)
    })
    for (const [width, height] of [[1440, 900], [390, 844]] as const) {
      await page.setViewportSize({ width, height })
      await expect(card('Prime Video').locator('.access')).toHaveText('Premium')
      await expect(card('3 releases on Spec Paid').locator('.access')).toHaveText('Account')
      await expect(card('3 releases on Spec Free').locator('.access'), 'an added source that needs nothing').toHaveCount(0)
      await expect(sources.locator('.access')).toHaveCount(2)
      for (const tag of await sources.locator('.access').all()) {
        expect(await outside(tag), `${width} px: ${await tag.textContent()} inside its card`).toBeLessThanOrEqual(0.5)
        // a one-row card's tag is a tab in its top corner at the end: in the row it would push the name aside
        expect(await corner(tag), `${width} px: ${await tag.textContent()} in its card's corner`).toBeLessThanOrEqual(1)
      }
      const [tagged, bare] = await Promise.all([box(card('3 releases on Spec Paid')), box(card('3 releases on Spec Free'))])
      // the grid's tracks round apart by a fiftieth of a pixel at 1440 px
      expect(tagged.width, `${width} px: the tag takes no room in its card`).toBeCloseTo(bare.width, 1)
      expect(tagged.height, `${width} px: the tag takes no room in its card`).toBe(bare.height)
      expect(await overflowX(page), `${width} px`).toBe(0)
    }

    await sources.getByRole('button', { name: 'List', exact: true }).click()
    for (const [width, height] of [[390, 844], [1440, 900]] as const) {
      await page.setViewportSize({ width, height })
      await expect(sources.locator('.entry-row').first(), 'the control: List draws the releases').toBeVisible()
      await expect(sources.locator('.access')).toHaveCount(0)
      expect(await overflowX(page), `${width} px in List`).toBe(0)
    }
  })

  // APP-1345, the owner, 2026-12-08, on a film's preview on a phone: "the premium provider cards have no premium tag".
  // APP-1346: "a tag for when a provider allows consuming behind a login requirement. If the provider is premium, we
  // show premium instead of login + premium". Under the name, as the owner asked of the watch page's cards with a picture
  test('a film\'s preview tags what playing each card needs under its name, Premium or Account and never both, at 1440 and 390 px, and no card changes size', async ({ page }) => {
    test.setTimeout(120_000)
    await page.addInitScript(([plugins, list]) => localStorage.setItem(list, JSON.stringify(plugins)), [[FREE_RELEASES, ACCOUNT_RELEASES], ENABLED_PLUGINS_KEY] as const)
    const cards = modal(page).locator('.main > .sources .source')
    const card = (name: string) => cards.filter({ has: page.locator('.name', { hasText: new RegExp(`^${name}$`) }) })
    for (const [width, height] of [[1440, 900], [390, 844]] as const) {
      await page.setViewportSize({ width, height })
      await page.goto(`${origin}/media/${PRIME_FILM}`)
      await expect(card('Spec Paid'), `${width} px`).toBeVisible({ timeout: 60_000 })
      await expect(card('Spec Free')).toBeVisible()
      // JustWatch's cards land after the added sources' (tests/fake-fetch.ts holds its answer 5 s)
      await expect(card('Tubi')).toBeVisible({ timeout: 30_000 })
      await expect(card('Prime Video').locator('.access')).toHaveText('Premium')
      await expect(card('Prime Video')).toHaveClass(/(^| )premium( |$)/)
      await expect(card('Spec Paid').locator('.access')).toHaveText('Account')
      await expect(card('Spec Paid'), 'an account alone is not a paid plan').not.toHaveClass(/(^| )premium( |$)/)
      await expect(card('Spec Free').locator('.access'), 'an added source that needs nothing').toHaveCount(0)
      await expect(card('Tubi').locator('.access'), 'a site that plays with no account').toHaveCount(0)
      expect(await cards.evaluateAll(links => links.every(link => link.querySelectorAll('.access').length <= 1)), `${width} px: one tag at most`).toBe(true)
      for (const tag of await cards.locator('.access').all()) {
        const [whole, underName, first] = await tag.evaluate(element => {
          const link = element.closest('.source')!
          const [inner, outer, name, how] = [element, link, link.querySelector('.name')!, link.querySelector('.how')!].map(part => part.getBoundingClientRect())
          return [
            inner!.left >= outer!.left && inner!.right <= outer!.right && inner!.bottom <= outer!.bottom && element.scrollWidth <= element.clientWidth,
            inner!.top >= name!.bottom - 1,
            inner!.right <= how!.left,
          ]
        })
        const text = await tag.textContent()
        expect(whole, `${width} px: ${text} whole, inside its card`).toBe(true)
        expect(underName, `${width} px: ${text} under the name, off the picture`).toBe(true)
        expect(first, `${width} px: ${text} before what a click does`).toBe(true)
      }
      const sizes = await cards.evaluateAll(links => [...new Set(links.map(link => `${Math.round(link.getBoundingClientRect().width)}x${Math.round(link.getBoundingClientRect().height)}`))])
      expect(sizes, `${width} px: a tagged card is the size of a bare one`).toHaveLength(1)
      expect(await overflowX(page), `${width} px`).toBe(0)
    }
    // still at 390 px, two cards to a line: the longest word a catalogue has for a tag (Ukrainian's Account), and a site's
    // address longer than its card. The tag stays whole and the address is the one cut short
    const held = await box(card('Spec Paid'))
    await card('Spec Paid').locator('.access').evaluate(tag => { tag.textContent = 'Обліковий запис' })
    await card('Spec Paid').locator('.how').evaluate(how => { how.textContent = 'play.a-streaming-service-with-a-long-address.example' })
    expect(await card('Spec Paid').evaluate(link => {
      const [outer, tag, how] = [link, link.querySelector('.access')!, link.querySelector('.how')!].map(part => part.getBoundingClientRect())
      const [tagElement, howElement] = [link.querySelector('.access')!, link.querySelector('.how')!]
      return [tagElement.scrollWidth <= tagElement.clientWidth, tag!.right <= how!.left, how!.right <= outer!.right, howElement.scrollWidth > howElement.clientWidth]
    }), 'the tag whole, then the address inside the card, cut short').toEqual([true, true, true, true])
    const { width: cardWidth, height: cardHeight } = await box(card('Spec Paid'))
    expect([cardWidth, cardHeight], 'as wide, as tall').toEqual([held.width, held.height])
    expect(await overflowX(page)).toBe(0)
    // at 320 px the word is about as wide as the card: it stays inside it, and the card is the size of a bare one
    await page.setViewportSize({ width: 320, height: 700 })
    expect(await card('Spec Paid').evaluate(link => {
      const [outer, tag, how] = [link, link.querySelector('.access')!, link.querySelector('.how')!].map(part => part.getBoundingClientRect())
      return [tag!.left >= outer!.left, tag!.right <= outer!.right, how!.right <= outer!.right]
    }), '320 px: the tag and the address inside the card').toEqual([true, true, true])
    const [narrow, bare] = await Promise.all([box(card('Spec Paid')), box(card('Spec Free'))])
    expect([narrow.width, narrow.height], '320 px: as wide, as tall as a bare card').toEqual([bare.width, bare.height])
    expect(await overflowX(page), '320 px').toBe(0)
    // the tag's own colours on the card's: 4.5 to 1 is the least small text may have
    const contrast = (tag: Locator) => tag.evaluate(element => {
      const channel = (value: number) => { const part = value / 255; return part <= 0.03928 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4 }
      const luminance = (colour: string) => { const [red, green, blue, alpha = 1] = colour.match(/[\d.]+/g)!.map(Number); return { light: 0.2126 * channel(red!) + 0.7152 * channel(green!) + 0.0722 * channel(blue!), alpha } }
      const style = getComputedStyle(element)
      const back = luminance(style.backgroundColor)
      const text = luminance(style.color)
      // the text is a white let through to the tag's own background
      const mixed = text.alpha * text.light + (1 - text.alpha) * back.light
      return (Math.max(mixed, back.light) + 0.05) / (Math.min(mixed, back.light) + 0.05)
    })
    expect(await contrast(card('Prime Video').locator('.access')), 'Premium').toBeGreaterThan(4.5)
    expect(await contrast(card('Spec Paid').locator('.access')), 'Account').toBeGreaterThan(4.5)
  })

  // HOR-1044: the media page links an episode by an address naming its releases, lowest id first, so only the
  // address's last segment says which one Play opened
  for (const [address, episode] of [
    ['naming the releases', 'ag:(jw:900070-1,spec-free:900070-0a,spec-free:900070-0b,spec-free:900070-1)'],
    ['naming none of them', 'jw:900070-1'],
  ] as const) {
    test(`Play opens the release an added source ranks first, at an episode address ${address}`, async ({ page }) => {
      test.setTimeout(120_000)
      await page.addInitScript(([plugin, list, key]) => {
        localStorage.setItem(list, JSON.stringify([plugin]))
        localStorage.setItem(key, JSON.stringify(['spec-free']))
      }, [FREE_RELEASES, ENABLED_PLUGINS_KEY, PLAY_ORDER_KEY] as const)
      await page.goto(`${origin}/watch/${PRIME_FILM}/${episode}`)
      await expect(page).toHaveURL(url => decodeURIComponent(url.pathname).split('/')[4] === 'spec-free:900070-1', { timeout: 60_000 })
    })
  }

  // HOR-1011: a fixed allowance for the row let a taller one, as the stacked buttons make it below 1100 px,
  // end 66 px under a 768 px screen (the review of 2026-10-26)
  test('the player gives up height so a taller episode row still ends on the first screen, and keeps it on a short window', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 768 })
    await page.goto(`${origin}/watch/${PRIME_FILM}/jw:900070-1/amazon:amzn1.dv.gti.900070`)
    const player = page.locator('.player-container')
    await expect(player.locator('iframe')).toBeVisible({ timeout: 30_000 })
    // 120 px more row, as long titles and the buttons under them make it
    await page.locator('.episode-main').evaluate(main => { main.append(Object.assign(document.createElement('div'), { style: 'height: 120px' })) })
    const [screen, row] = await Promise.all([box(player), box(page.locator('.episode-row'))])
    expect(row.bottom, 'the episode on the first screen').toBeLessThanOrEqual(768)
    expect(screen.height, 'the player shorter for it').toBeLessThan(1024 * 9 / 16 - 100)
    expect((await box(page.locator('.watch-info .list'))).top, 'the sources below it').toBeGreaterThanOrEqual(row.bottom)

    await page.setViewportSize({ width: 844, height: 390 })
    const short = await box(player)
    expect(short.height, 'a phone on its side keeps the player the screen\'s height').toBeGreaterThanOrEqual(390 - short.top - 1)
    expect((await box(page.locator('.watch-info .list'))).top, 'and the sources still below the row').toBeGreaterThanOrEqual((await box(page.locator('.episode-row'))).bottom)
  })

  // HOR-1024: Firefox took the player's width from its 16:9 and the column's height, so at 2000x1104 it
  // was 1838 px wide with an empty strip beside it; Chrome stretches it either way. CI installs no Firefox.
  test('the player spans the window in Firefox too', async ({ locale }) => {
    const browsers = process.env.PLAYWRIGHT_BROWSERS_PATH
    const build = browsers && existsSync(browsers) ? readdirSync(browsers).find(name => name.startsWith('firefox-')) : undefined
    const executablePath = process.env.FIREFOX_PATH ?? (build && join(browsers!, build, 'firefox', 'firefox'))
    test.skip(!executablePath || !existsSync(executablePath), 'no Firefox installed')
    const browser = await firefox.launch({ executablePath, firefoxUserPrefs: { 'media.volume_scale': '0.0' } })
    try {
      const page = await browser.newPage({ viewport: { width: 2000, height: 1104 }, locale })
      await page.route(url => !url.href.startsWith(origin), route => route.abort())
      await drawMontserrat(page)
      // Playwright's Firefox time zone only reached the page. The catalogue worker still read UTC.
      await page.addInitScript(() => { if (window === window.top) localStorage.setItem('stub.country', 'JP') })
      await page.goto(`${origin}/watch/${PRIME_FILM}/jw:900070-1/amazon:amzn1.dv.gti.900070`)
      const player = page.locator('.player-container')
      await expect(player.locator('iframe')).toBeVisible({ timeout: 30_000 })
      const [screen, row] = await Promise.all([box(player), box(page.locator('.episode-row'))])
      expect(screen.width, 'the window\'s width').toBeCloseTo(2000, 0)
      expect(row.bottom, 'the episode on the first screen').toBeLessThanOrEqual(1104)
    } finally {
      await browser.close()
    }
  })
})

// JustWatch is the only place naming a source for Spec Late Film. Keep this reply
// beyond the real 30 second deadline so the media becomes unsettled again.
const LATE_FILM = 'ag:(anilist:900060)'

test('390 px wide, a film\'s place to watch landing after its sources settled holds no place in the modal a second time', async ({ page }) => {
  test.setTimeout(120_000)
  await page.setViewportSize({ width: 390, height: 844 })
  const rows = page.locator('.modal .main > .sources')
  await page.goto(`${origin}/media/${LATE_FILM}`)
  await expect(modal(page).locator('.movie > .actions > .play-pending'), 'the control: Play\'s place held while a source is out').toBeVisible({ timeout: 30_000 })
  await expect(modal(page).locator('.main > .none'), 'every source has answered with none').toHaveText('No sources yet', { timeout: 45_000 })
  await expect(rows).toHaveCount(0)
  // every place held from now on, however briefly
  await page.evaluate(() => {
    const seen = new Set<string>()
    new MutationObserver(records => {
      for (const record of records) {
        for (const node of record.type === 'attributes' ? [record.target] : [...record.addedNodes]) {
          if (!(node instanceof Element)) continue
          for (const element of [node, ...node.querySelectorAll('*')]) if (element.matches('.movie .play-pending, .sources .source-pending')) seen.add(element.className)
        }
      }
    }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] })
    Object.assign(window, { seen })
  })
  await expect(rows.locator('.source .name')).toHaveText('Tubi', { timeout: 30_000 })
  await page.evaluate(() => new Promise(requestAnimationFrame))
  expect(await page.evaluate(() => [...(window as unknown as { seen: Set<string> }).seen])).toEqual([])
  await expect(modal(page).locator('.main > .none'), 'No sources yet gone once one has').toHaveCount(0)
})

test('390 px wide, Relations\' held place goes once every source has answered and AniList named none', async ({ page }) => {
  test.setTimeout(180_000)
  await page.setViewportSize({ width: 390, height: 844 })
  const finishTitle = await holdMissingSources(page)
  await page.goto(`${origin}/title/${THIRD}`)
  await expect(heading(page)).toHaveText('Spec Third', { timeout: 30_000 })
  const held = page.locator('.relations.placeholder')
  await expect(held, 'held while a source is out').toBeVisible()
  await finishTitle()
  await expect(held).toHaveCount(0, { timeout: 45_000 })
  await expect(page.locator('[data-relations]')).toHaveCount(0)
  await expect(page.locator('[data-episodes] .episodes'), 'the control: every source has answered').toHaveText('No episodes found')
})

test('the episode list opens on the page of the viewer\'s next episode, and stays where it is paged to', async ({ page }) => {
  test.setTimeout(120_000)
  await page.goto(`${origin}${LONG}`)
  const episodes = page.locator('[data-episodes]')
  const numbers = episodes.locator('.episode .number')
  const pages = episodes.getByRole('navigation', { name: 'Episodes pages' })
  await expect(numbers.first(), 'the control: nothing tracked opens the first page').toHaveText('1', { timeout: 30_000 })
  const tracking = page.getByRole('region', { name: 'Quick tracking' })
  await tracking.getByRole('combobox', { name: 'Status' }).selectOption({ label: 'Watching' })
  await tracking.getByLabel('Episodes').fill('30')
  await tracking.getByLabel('Episodes').press('Enter')
  await expect(page.locator('.actions .play')).toHaveText('Continue', { timeout: 30_000 })
  // episode 31 is the 31st of 1,100, on the third page of 12
  await expect(numbers.first()).toHaveText('25')
  await page.reload()
  await expect(numbers.first()).toHaveText('25', { timeout: 30_000 })
  await expect(pages.getByRole('button', { name: 'Page 3' })).toHaveAttribute('aria-current', 'page')
  await pages.getByRole('button', { name: 'Page 1' }).click()
  const play = page.locator('.actions .play')
  const continued = (await play.getAttribute('href'))!
  await tracking.getByLabel('Episodes').fill('40')
  await tracking.getByLabel('Episodes').press('Enter')
  await expect(play, 'the control: the progress moved').not.toHaveAttribute('href', continued)
  await expect(numbers.first(), 'a page picked stays picked').toHaveText('1')
  // episode 41 is on the fourth page, in the modal too
  await page.goto(`${origin}${LONG.replace('/title/', '/media/')}`)
  const inModal = modal(page)
  await expect(inModal.locator('.episode .number').first()).toHaveText('37', { timeout: 30_000 })
  await expect(inModal.getByRole('navigation', { name: 'Episodes pages' }).getByRole('button', { name: 'Page 4', exact: true })).toHaveAttribute('aria-current', 'page')
})

test('each of a title\'s lists draws a page at a time: characters, staff, relations and themes', async ({ page }) => {
  await page.goto(`${origin}/title/${SEQUEL}`)
  await expect(heading(page)).toHaveText('Spec Sequel', { timeout: 30_000 })
  // Spec Sequel's 14 characters, 14 people, 4 relations and 14 songs (tests/fake-fetch.ts)
  for (const [list, rows, label, size, last] of [
    ['[data-characters]', 'li', 'Characters', 12, 2],
    ['[data-staff]', 'li', 'Staff', 12, 2],
    ['[data-relations]', 'a.relation-card', 'Relations', 3, 1],
    ['[data-themes]', 'li', 'Themes', 12, 2],
  ] as const) {
    const section = page.locator(list)
    await expect(section.locator(rows), label).toHaveCount(size, { timeout: 30_000 })
    await section.getByRole('navigation', { name: `${label} pages` }).getByRole('button', { name: 'Next page' }).click()
    await expect(section.locator(rows), label).toHaveCount(last)
  }
})

test('theme previews start only on demand, switch in place and close when leaving their page', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const asked: string[] = []
  await page.route('https://ftube.fkn.app/embed/specTheme*', route => {
    const path = new URL(route.request().url()).pathname
    asked.push(path)
    return route.fulfill({ contentType: 'text/html', body: `<script>
      addEventListener('message', event => {
        if (typeof event.data !== 'string') return
        const message = JSON.parse(event.data)
        if (message.event === 'listening') parent.postMessage(JSON.stringify({event: '${path.endsWith('03') ? 'onError' : 'onReady'}'}), '*')
        if (message.event === 'command') document.body.dataset.command = message.func
      })
    </script>` })
  })
  await page.goto(`${origin}/title/${SEQUEL}`)
  const themes = page.locator('[data-themes]')
  const rows = themes.locator('li')
  const pages = themes.getByRole('navigation', { name: 'Themes pages' })
  await expect(rows).toHaveCount(12, { timeout: 30_000 })
  const first = rows.first()
  const clips = first.locator('button[data-theme-play]')
  await expect(clips).toHaveCount(2)
  await expect(clips.first()).toContainText('1-3, 5')
  await expect(clips.last()).toContainText('Spoiler')
  await expect(rows.nth(1)).toContainText('Episode 11')
  await expect(rows.nth(1).locator('button[data-theme-play]')).toHaveCount(1)
  expect(asked).toEqual([])
  await clips.first().click()
  const player = first.frameLocator('iframe').locator('body')
  await expect(player).toHaveAttribute('data-command', 'playVideo')
  await first.getByRole('button', { name: 'Play/pause' }).click()
  await expect(player).toHaveAttribute('data-command', 'pauseVideo')
  await clips.last().click()
  await expect(player).toHaveAttribute('data-command', 'playVideo')
  await expect(themes.locator('iframe')).toHaveCount(1)
  expect(asked).toEqual(['/embed/specTheme01', '/embed/specTheme02'])
  expect(await overflowX(page)).toBe(0)
  await rows.nth(1).locator('button[data-theme-play]').click()
  await expect(rows.nth(1).getByRole('status')).toHaveText('Failed to load player')
  await expect(rows.nth(1)).toContainText('Sequel Song 2')
  await expect(themes.locator('iframe')).toHaveCount(0)
  await clips.first().click()
  await expect(player).toHaveAttribute('data-command', 'playVideo')
  await clips.first().click()
  await expect(themes.locator('iframe')).toHaveCount(0)
  await clips.last().click()
  await expect(player).toHaveAttribute('data-command', 'playVideo')
  await pages.getByRole('button', { name: 'Next page' }).click()
  await expect(rows.first()).toContainText('Sequel Song 13')
  await expect(rows.locator('video, audio, iframe')).toHaveCount(0)
  await pages.getByRole('button', { name: 'Previous page' }).click()
  await expect(rows.first()).toContainText(/Sequel Song 1(?!\d)/)
  await expect(clips).toHaveCount(2)
  await expect(rows.locator('video, audio, iframe')).toHaveCount(0)
})

// The owner's answer of 2026-12-13 (APP-1391): a character's card names its age and gender when AniList has either, in a
// third line in the role's grey. Spec Sequel's first twelve have both, one, neither, a range, AniList's "Unknown" and a
// gender in AniList's own words (tests/fake-fetch.ts)
const SEQUEL_LINES = [
  '17, Female', '17-18, Male', 'Non-binary', '24', null, '16 (Part 1), 19 (Part 2), Male', 'Female', null, '40s, Male', 'Genderfluid', null, '1000+, Female',
]

test('a character\'s card names its age and gender under its role in the role\'s grey, and nothing where AniList has neither, at 1440 and 390 px', async ({ page }) => {
  const cards = page.locator('[data-characters] li')
  for (const [width, height] of [[1440, 900], [390, 844]] as const) {
    await page.setViewportSize({ width, height })
    await page.goto(`${origin}/title/${SEQUEL}`)
    await expect(cards).toHaveCount(12, { timeout: 30_000 })
    const drawn = await cards.evaluateAll(cards => cards.map(card => {
      const role = card.querySelector('.person .detail:not(.facts)')!
      const facts = card.querySelector('.person .facts')
      const box = facts?.getBoundingClientRect()
      return {
        lines: [card.querySelector('.person .name')!.textContent, role.textContent, facts?.textContent ?? null],
        look: facts ? [getComputedStyle(facts).color, getComputedStyle(facts).fontSize].join(' ') === [getComputedStyle(role).color, getComputedStyle(role).fontSize].join(' ') : null,
        under: box ? box.top >= role.getBoundingClientRect().bottom - 0.5 && box.right <= card.getBoundingClientRect().right + 0.5 : null,
      }
    }))
    expect(drawn.map(({ lines }) => lines), `${width} px`).toEqual(SEQUEL_LINES.map((facts, index) => [`Sequel Character ${index + 1}`, 'Supporting', facts]))
    expect(drawn.map(({ look, under }) => [look, under]), `${width} px`).toEqual(SEQUEL_LINES.map(facts => facts ? [true, true] : [null, null]))
    expect(await overflowX(page), `${width} px`).toBe(0)
  }
})

test('in Japanese a character\'s gender reads in Japanese, and an age and a gender AniList words its own way as AniList gives them', async ({ page }) => {
  await page.addInitScript(([key, value]) => localStorage.setItem(key!, value!), [LANGUAGE_KEY, 'ja'])
  await page.goto(`${origin}/title/${SEQUEL}`)
  const facts = page.locator('[data-characters] li .facts')
  await expect(facts.first()).toHaveText('17, 女性', { timeout: 30_000 })
  await expect(facts).toHaveText(['17, 女性', '17-18, 男性', 'ノンバイナリー', '24', '16 (Part 1), 19 (Part 2), 男性', '女性', '40s, 男性', 'Genderfluid', '1000+, 女性'])
})

test('another title opened in the page starts its lists on their first page', async ({ page }) => {
  const characters = page.locator('[data-characters]')
  const staff = page.locator('[data-staff]')
  const current = (section: Locator) => section.locator('nav button[aria-current="page"]')
  // to Spec Third and back first, so each title is drawn whole as soon as it is opened again
  await page.goto(`${origin}/title/${SEQUEL}`)
  await expect(characters.locator('li').first()).toContainText(/Sequel Character 1(?!\d)/, { timeout: 30_000 })
  await page.locator('[data-relations] a.relation-card').filter({ hasText: 'Spec Third' }).click()
  await expect(characters.locator('li').filter({ hasText: 'Spike Spiegel' })).toHaveCount(1, { timeout: 30_000 })
  await page.goBack()
  await expect(heading(page)).toHaveText('Spec Sequel', { timeout: 30_000 })
  for (const section of [characters, staff]) {
    await section.getByRole('navigation').getByRole('button', { name: 'Page 2' }).click()
    await expect(current(section), 'the control: paged').toHaveText('2')
  }
  await page.goForward()
  await expect(heading(page)).toHaveText('Spec Third', { timeout: 30_000 })
  await expect(characters.locator('li').filter({ hasText: 'Spike Spiegel' })).toHaveCount(1)
  await page.goBack()
  await expect(heading(page)).toHaveText('Spec Sequel', { timeout: 30_000 })
  await expect(characters.locator('li').first()).toContainText(/Sequel Character 1(?!\d)/)
  await expect(staff.locator('li').first()).toContainText(/Sequel Animator 1(?!\d)/)
  for (const section of [characters, staff]) await expect(current(section)).toHaveText('1')
})

test('390 px wide, each episode row keeps its date and its source icons inside it', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await openModal(page)
  await modal(page).getByRole('link', { name: 'More details' }).click()
  const rows = page.locator('[data-episodes] .episode')
  await expect(rows.first().locator('.date')).toHaveText('Sep 29, 2023', { timeout: 30_000 })
  // the fixture matches no sources, so the first row gets five icons the size the compact selector draws
  await rows.first().locator('.origins').evaluate(origins => {
    origins.innerHTML = `<div style="display: flex; gap: 0.7rem">${'<span style="width: 2.8rem; height: 2.8rem; flex-shrink: 0"></span>'.repeat(5)}</div>`
  })
  const outside = await rows.evaluateAll(episodes => episodes.flatMap(row => {
    const { right, bottom } = row.getBoundingClientRect()
    return [...row.querySelectorAll('.date, .origins > *')].map(element => {
      const box = element.getBoundingClientRect()
      return Math.max(0, box.right - right, box.right - innerWidth, box.bottom - bottom)
    })
  }))
  expect(outside).toEqual(outside.map(() => 0))
})

test('the page\'s cover style stays on its own cover, off the relation cards\' covers', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await openModal(page)
  await modal(page).getByRole('link', { name: 'More details' }).click()
  await expect(heading(page)).toBeVisible()
  const shadow = await page.locator('.relation-card .cover').evaluate(cover => getComputedStyle(cover).boxShadow)
  expect(shadow).toBe('none')
  // the control: the hero's cover does carry it
  expect(await page.locator('.body > .cover').evaluate(cover => getComputedStyle(cover).boxShadow)).not.toBe('none')
})

test('the modal opens with focus on its box, unringed, not on More details', async ({ page }) => {
  await openModal(page)
  const link = modal(page).getByRole('link', { name: 'More details' })
  await expect(link).toBeVisible()
  await expect(modal(page)).toBeFocused()
  expect(await link.evaluate(element => element === document.activeElement)).toBe(false)
  expect(await modal(page).evaluate(box => getComputedStyle(box).outlineStyle), 'and the box draws no ring').toBe('none')
})

// MAL outranks AniList on a start date, so its page has to keep the year alone too
test('a film AniList and MAL date by its year alone shows the year and reads Releases and the year, not a January 1', async ({ page }) => {
  await page.goto(`${origin}/media/ag:(anilist:900100,mal:900100)`)
  await expect(modal(page).locator('.description'), 'the control: MAL\'s page is in').toContainText('MyAnimeList describes', { timeout: 30_000 })
  const release = modal(page).locator('.movie > .release')
  await expect(release.locator('.day')).toHaveText('2099')
  await expect(release.locator('.date')).toHaveText('Releases 2099')
  const line = modal(page).locator('.hero .line')
  await expect(line).toHaveText(/^Movie\b/)
  await expect(line, 'the year said once, under the title').not.toContainText('2099')
})

// the owner, 2026-10-26 (HOR-1030): "I feel like the card order should decide merge priority, yes, but by default,
// their card order is the order we defined, and most people aren't going to change the order, so our tuning will still
// be useful."
test('a title page heads with AniList\'s title once Settings moves AniList above MyAnimeList in another tab, and after a reload', async ({ page, context }) => {
  const heading = page.getByRole('heading', { level: 1 })
  await page.goto(`${origin}/title/ag:(anilist:900130,mal:900130)`)
  await expect(heading, 'the control: MyAnimeList\'s English title outranks AniList\'s').toHaveText('Spec Merge MyAnimeList', { timeout: 30_000 })

  const settings = await context.newPage()
  await settings.route(url => !url.href.startsWith(origin), route => route.abort())
  await settings.goto(`${origin}/settings#sources`)
  const up = settings.getByRole('button', { name: 'Move AniList up in the merge order', exact: true })
  await up.click()
  await up.click()
  await expect(settings.locator('ol.merge-order > li h4').first()).toHaveText('AniList')
  await expect(heading, 're-merged on screen').toHaveText('Spec Merge AniList')
  await settings.close()

  await page.reload()
  await expect(heading, 'and merged so from the first pass').toHaveText('Spec Merge AniList', { timeout: 30_000 })
})

// AniList describes Spec Unsafe with a script, an image's onerror, a handler, a javascript: link, a style attribute, a
// style sheet and a form, and a remote image (tests/fake-fetch.ts)
test('a description draws its paragraphs, breaks, italics, bold, links and remote images, and none of its scripts, handlers, styles or forms, in the modal and on its page', async ({ page }) => {
  for (const [path, selector] of [['/media/ag:(anilist:900110)', '.modal .columns > .main > .description'], ['/title/ag:(anilist:900110)', '.heading > .description']] as const) {
    await page.goto(`${origin}${path}`)
    const description = page.locator(selector)
    await expect(description, path).toContainText('A quiet town.Its sequel, a link and a span.', { timeout: 30_000 })
    await description.getByText('a span').hover()
    // each image has loaded or failed, so an onerror left in has run
    await description.evaluate(element => Promise.all([...element.querySelectorAll('img')].map(image => image.decode().catch(() => {}))))
    expect(await description.evaluate(element => ({
      text: element.textContent,
      formatting: ['p', 'br', 'i', 'b', 'a[href="https://anilist.co/anime/1"]'].filter(tag => !element.querySelector(tag)),
      elements: [...element.querySelectorAll('script, style, form')].map(child => child.localName),
      attributes: [...element.querySelectorAll('*')].flatMap(child => child.getAttributeNames().filter(name => name.startsWith('on') || name === 'style')),
      links: [...element.querySelectorAll('a[href]')].map(link => link.getAttribute('href')!).filter(href => !href.startsWith('https:')),
      images: [...element.querySelectorAll('img')].map(image => image.getAttribute('src')),
      ran: (window as { ran?: string }).ran,
    })), path).toEqual({
      text: 'A quiet town.Its sequel, a link and a span.', formatting: [], elements: [], attributes: [], links: [],
      images: ['https://s4.anilist.co/file/anilistcdn/media/anime/banner/1.jpg', 'x'], ran: undefined,
    })
  }
})

test('a long title wraps over the trailer, beside the poster and inside the modal, with no sideways scroll', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await openModal(page)
  const title = modal(page).locator('.hero h2.title')
  await title.evaluate(element => { element.textContent = 'A Long Light Novel Title '.repeat(8) })
  const [titleBox, posterBox, modalBox] = await Promise.all([title.boundingBox(), modal(page).locator('.hero .poster').boundingBox(), modal(page).boundingBox()])
  expect(titleBox!.x, 'beside the poster').toBeGreaterThan(posterBox!.x + posterBox!.width)
  expect(titleBox!.x + titleBox!.width).toBeLessThanOrEqual(modalBox!.x + modalBox!.width)
  expect(await overflowX(page)).toBe(0)
})

// a film's date and Play under its title make the block taller than a narrow window's picture
test('a film\'s title block sits on its trailer\'s foot, and one taller than the trailer grows the preview\'s head rather than being cut at its top', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto(`${origin}/media/${FILM}`)
  const title = modal(page).locator('.hero.film h2.title')
  await expect(title).toHaveText('Spec Film', { timeout: 30_000 })
  const parts = () => Promise.all([box(modal(page)), box(page.locator('.modal > .hero > .trailer')), box(page.locator('.modal > .hero > .over')), box(page.locator('.modal > .content'))])
  const [, picture, block, content] = await parts()
  expect(Math.round(block.bottom), 'on the picture\'s foot').toBe(Math.round(picture.bottom))
  expect(Math.round(content.top)).toBe(Math.round(picture.bottom))

  await page.setViewportSize({ width: 800, height: 900 })
  await title.evaluate(element => { element.textContent = 'A Long Light Novel Title '.repeat(8) })
  const [frame, trailer, over, below] = await parts()
  expect(over.height, 'the control: taller than the picture').toBeGreaterThan(trailer.height)
  expect(over.top, 'nothing cut at the top').toBeGreaterThanOrEqual(frame.top)
  expect(Math.round(below.top), 'the description\'s column under it').toBe(Math.round(over.bottom))
  expect(await overflowX(page)).toBe(0)
})

test('the white Play button shows its edge over a white backdrop, hovered too, in the hero, the modal and the title page', async ({ page }) => {
  test.setTimeout(120_000)
  await page.setViewportSize({ width: 1440, height: 900 })
  // the bundled catalogue has no short description, so the hero shows no show, and no movie, so the modal no
  // play bar: a Play button is placed where each draws one
  const placePlay = async (parent: Locator, html: string) => {
    // first: appended to a long modal, the button sat below the screenshot in 5 runs of 20 (measured 2026-10-12)
    await parent.evaluate((element, html) => element.insertAdjacentHTML('afterbegin', html), html)
    // by its own mark: the hero draws a Play of its own once its pick, which changes by the load, has one
    return parent.locator('.play[data-placed]')
  }
  await page.goto(`${origin}/`)
  const hero = await placePlay(page.locator('.theater .actions'), '<a class="play" data-placed href="#">Play</a>')
  await expectEdge(page, hero, 'the hero')
  await expectEdge(page, hero, 'the hero hovered', true)

  await openModal(page)
  const movie = await placePlay(page.locator('.modal > .content'), '<div class="movie"><div class="actions"><a class="play" data-placed href="#">Play</a></div></div>')
  await expectEdge(page, movie, 'the modal')
  await expectEdge(page, movie, 'the modal hovered', true)

  await openModal(page)
  await modal(page).getByRole('link', { name: 'More details' }).click()
  const title = page.locator('.actions .play')
  await expect(title).toBeVisible({ timeout: 30_000 })
  await expectEdge(page, title, 'the title page')
  await expectEdge(page, title, 'the title page hovered', true)
})

test('a season\'s last episode links the first of the next season, which links back, and Back returns', async ({ page }) => {
  await page.goto(`${origin}/watch/tmdb:93405-s1/tmdb:93405-s1e1`)
  const row = page.locator('.episode-row')
  const next = row.getByRole('link', { name: 'Next episode' })
  await expect(next).toHaveAttribute('title', 'E1 - Bread and Lottery', { timeout: 30_000 })
  await expect(row.getByRole('link', { name: 'Previous episode' }), 'the first season has none before it').toHaveCount(0)
  await next.click()
  await expect(page).toHaveURL(/\/watch\/[^/]*tmdb:93405-s2\b/)
  await expect(page.locator('.episode-title')).toHaveText('E1 - Bread and Lottery', { timeout: 30_000 })
  await expect(row.getByRole('link', { name: 'Previous episode' })).toHaveAttribute('title', 'E1 - Red Light, Green Light', { timeout: 30_000 })
  await expect(next, 'the third season lists no episode').toHaveCount(0)
  await page.goBack()
  await expect(page.locator('.episode-title')).toHaveText('E1 - Red Light, Green Light')
})

test('a work the bundle lists in this season and an earlier one shows this season once AniList answers it', async ({ page }) => {
  const now = mediaSeasonNow()
  const keys = Object.keys(SEASONS.seasons)
  const earlier = new Set(keys.slice(0, keys.indexOf(seasonKey(now))).flatMap(key => SEASONS.seasons[key]!.map(record => record.al)))
  const work = SEASONS.seasons[seasonKey(now)]?.find(record => record.al && earlier.has(record.al))
  expect(work, 'the control: the bundle lists a work of this season in an earlier one too').toBeDefined()
  await page.goto(`${origin}/title/ag:(offline:${recordId(work!)})`)
  const season = page.locator('.facts > div', { has: page.getByText('Season', { exact: true }) }).locator('dd')
  await expect(season).toHaveText(new RegExp(`^${now.season} ${now.year}$`, 'i'), { timeout: 30_000 })
})

// HOR-1026 (stub in the viewer's language): the page's own words, by where they are drawn, and the series graph's. A staff
// member's roles are AniList's words, which a message as Episode {number} reads as its own (Episode Director)
const OWN_WORDS = {
  text: [
    '.chips > .chip', '.facts dt', '.facts dd', '.heading > .expand', '[data-relations] h2 > span', '[data-seasons] > h2', '[data-seasons] a',
    '[data-episodes] > h2', '[data-characters] h2 > span', '[data-staff] > h2', '[data-themes] > h2', '.relation-card .relation',
    '.relation-card .meta', '[data-characters] .person .detail', '[data-themes] .artists', '[data-franchise-open]',
  ],
  labels: ['.actions .icon', '[data-characters] select'],
}
const GRAPH_WORDS = {
  text: ['[data-franchise] .bar > .title', '[data-franchise] .kinds > .legend', '[data-franchise] .kinds label > span', '[data-franchise] .edge-label', '[data-franchise] .work-node .meta'],
  labels: ['[data-franchise] .close', '[data-franchise] .react-flow'],
}
const wordsIn = (page: Page, words: typeof OWN_WORDS) => page.evaluate(({ text, labels }) => [
  ...text.flatMap(selector => [...document.querySelectorAll(selector)].map(element => element.textContent!.trim())),
  ...labels.flatMap(selector => [...document.querySelectorAll(selector)].flatMap(element => ['aria-label', 'title'].map(name => element.getAttribute(name)).filter(value => value !== null))),
], words)

/**
 * Draws Cowboy Bebop's title page, its series graph and Squid Game's second season's page at `width`, and returns
 * their own words.
 */
const drawnWords = async (page: Page, width: number) => {
  await page.setViewportSize({ width, height: 900 })
  await page.goto(`${origin}/title/ag:(anilist:1,mal:1)`)
  await expect(page.locator('[data-themes] li')).toHaveCount(4, { timeout: 30_000 })
  await expect(page.locator('[data-characters] li').first()).toBeVisible()
  await expect(page.locator('.facts .placeholder')).toHaveCount(0, { timeout: 45_000 })
  const overflow = [await overflowX(page)]
  const words = await wordsIn(page, OWN_WORDS)
  await page.locator('[data-franchise-open]').click()
  await expect(page.locator('[data-franchise] .work-node').first()).toBeVisible({ timeout: 30_000 })
  for (const kind of await page.locator('[data-franchise] .kinds input:not(:checked)').all()) await kind.check()
  words.push(...await wordsIn(page, GRAPH_WORDS))
  await page.keyboard.press('Escape')
  await page.goto(`${origin}/title/tmdb:93405-s2`)
  await expect(page.locator('[data-seasons] a')).toHaveCount(3, { timeout: 30_000 })
  overflow.push(await overflowX(page))
  words.push(...await wordsIn(page, OWN_WORDS))
  return { overflow, words }
}

test.describe('in German, Japanese and the pseudo-language', () => {
  for (const language of [PSEUDO, 'de', 'ja']) {
    test(`${language}: the title page and its series graph have no sideways scroll at 1440 and 390 px, and none of their own words in English`, async ({ page }) => {
      test.setTimeout(240_000)
      await page.addInitScript(([key, value]) => localStorage.setItem(key!, value!), [LANGUAGE_KEY, language])
      const code = english()
      const translated = language === PSEUDO ? undefined : catalogues()[language]
      for (const width of [1440, 390]) {
        const { overflow, words } = await drawnWords(page, width)
        await expect(page.locator('html')).toHaveAttribute('lang', language)
        expect(overflow, `${width} px`).toEqual([0, 0])
        expect(words.length, `${width} px: the control, the page's words were read`).toBeGreaterThan(40)
        expect(englishIn(words, code, translated), `${width} px`).toEqual([])
      }
    })
  }

  test('the control: in English the same reading finds the page\'s own words', async ({ page }) => {
    test.setTimeout(120_000)
    const { words } = await drawnWords(page, 1440)
    await expect(page.locator('html')).toHaveAttribute('lang', 'en')
    expect(englishIn(words, english()).length).toBeGreaterThan(30)
  })
})

// HOR-1026, home and cards: the home rows, its category tabs and the hero's Play, the search page's cards and rows, the
// modal's episode rows, a series' line, its facts and a film's release, Play and cards, and the title page's Play. A line
// joining several facts is read fact by fact
const HOME_WORDS = {
  text: [
    '.theater .actions .play', '.category-bar .tab', ':has(> .list-container) > .title', '.detail .airing-label',
    '.detail .airing-value', '.detail-top > .score', '.column.score .secondary', '.column.format .secondary',
    '.column .airing', '.modal .links > .more', '.episode .title', '.episode .side time', '.actions .buttons .play',
    '.modal .hero .line', '.modal .side .facts dt', '.movie .actions > .play', '.movie .release > .date', '.modal .sources .how',
    '.modal .main > .none', '.modal .side > .chips > .genre',
  ],
  labels: ['.detail-top > .score > [aria-label]', '.column > .score > [aria-label]', '.modal .side > .score > [aria-label]'],
}
// what Intl writes in English, which no message holds: a countdown's units and a relative day
const INTL_ENGLISH = /\b(days?|hours?|mins?|secs?|today|yesterday|tomorrow|ago)\b/
// a day within a month as RelativeTimeFormat writes it, which can read as a message: German "in 8 Tagen", "in {countdown}"
const relativeDays = (locale: string) => new Set(Array.from({ length: 61 }, (_, day) => new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(day - 30, 'day')))

/**
 * Draws home, the season's search in card and list mode, Spec Airing's modal and page, and the modals of Spec Film and
 * of a film dated by its year alone at `width`, and returns their overflow and their own words.
 */
const homeWords = async (page: Page, width: number) => {
  await page.setViewportSize({ width, height: 900 })
  const overflow: number[] = []
  const words: string[] = []
  const read = async () => {
    overflow.push(await overflowX(page))
    words.push(...(await wordsIn(page, HOME_WORDS)).flatMap(text => text.split(' · ')))
    words.push(...(await wordsIn(page, { text: ['.detail .meta'], labels: [] })).flatMap(text => text.split(' • ')))
  }
  // stub's banner lands on one of its rows by Math.random: held at 0 on the home page, it lands on a row with a Play
  await page.addInitScript(() => { if (location.pathname === '/') Math.random = () => 0 })
  await page.goto(`${origin}/`)
  await expect(page.locator('.theater .actions .play')).toBeVisible({ timeout: 30_000 })
  await read()
  const season = await page.locator('h2.title a[href^="/search"]').first().getAttribute('href')
  for (const mode of ['card', 'list']) {
    await page.evaluate(([key, value]) => localStorage.setItem(key!, value!), [DISPLAY_MODE_KEY, mode])
    await page.goto(`${origin}${season}`)
    // a phone's list has no room for the format and score columns, which it hides
    await expect(page.locator(mode === 'card' ? '.detail .meta' : '.column.format .secondary').first()).toBeAttached({ timeout: 30_000 })
    await read()
  }
  await page.goto(`${origin}/media/${AIRING}`)
  await expect(modal(page).locator('.episode .side time')).toHaveCount(6, { timeout: 30_000 })
  await read()
  await page.goto(`${origin}/title/${AIRING}`)
  await expect(page.locator('.actions .buttons .play')).toBeVisible({ timeout: 30_000 })
  await expect(page.locator('[data-episodes] .episode .side time')).toHaveCount(6, { timeout: 30_000 })
  await read()
  await page.goto(`${origin}/media/${FILM}`)
  await expect(modal(page).locator('.main > .sources .source')).toHaveCount(FILM_SOURCES.length, { timeout: 30_000 })
  await read()
  // dated by its year alone, so it reads when it releases
  await page.goto(`${origin}/media/ag:(anilist:900100,mal:900100)`)
  await expect(modal(page).locator('.movie > .release > .date')).toBeVisible({ timeout: 30_000 })
  await read()
  return { overflow, words }
}

test.describe('home and cards in German, Japanese and the pseudo-language', () => {
  for (const language of [PSEUDO, 'de', 'ja']) {
    test(`${language}: no sideways scroll at 1440 and 390 px, and none of their own words in English`, async ({ page }) => {
      test.setTimeout(300_000)
      await page.addInitScript(([key, value]) => localStorage.setItem(key!, value!), [LANGUAGE_KEY, language])
      const code = english()
      const translated = language === PSEUDO ? undefined : catalogues()[language]
      for (const width of [1440, 390]) {
        const { overflow, words } = await homeWords(page, width)
        await expect(page.locator('html')).toHaveAttribute('lang', language)
        expect(overflow, `${width} px`).toEqual([0, 0, 0, 0, 0, 0, 0])
        expect(words.length, `${width} px: the control, the pages' words were read`).toBeGreaterThan(40)
        const intlDays = relativeDays(language === PSEUDO ? 'en-US' : language)
        expect(englishIn(words.filter(text => !intlDays.has(text)), code, translated), `${width} px`).toEqual([])
        // the pseudo-language writes its numbers and dates in English
        if (language !== PSEUDO) expect(words.filter(text => INTL_ENGLISH.test(text)), `${width} px`).toEqual([])
      }
    })
  }

  test('the control: in English the same reading finds their own words, and Intl\'s', async ({ page }) => {
    test.setTimeout(180_000)
    const { words } = await homeWords(page, 1440)
    await expect(page.locator('html')).toHaveAttribute('lang', 'en')
    expect(englishIn(words, english()).length).toBeGreaterThan(30)
    expect(words.filter(text => INTL_ENGLISH.test(text)).length).toBeGreaterThan(3)
  })
})

// HOR-1026: the watch page's own words and its players', by where they are drawn; the players' controls are
// media-player's and videojs's own
const WATCH_WORDS = {
  text: [
    '.episode-step .step-label', '.episode-step .step-target', '.episode-title', '.watch-info .watch > .label', '.player-container.fix button',
    '.no-source > h2', '.no-source > button', '#app > div:not([class])', '.overlay', '.media-tooltip',
    '.watch-info [data-seasons] h2', '.watch-info [data-seasons] button', '.watch-info [data-episodes] h2',
  ],
  labels: ['.watch-info .list [title]', '.overlay [aria-label]'],
}
// each of them but the episode's titles, which are cut short on purpose
const FITTED = WATCH_WORDS.text.filter(selector => !selector.endsWith('.step-target') && selector !== '.episode-title')

const watchWordsIn = (target: Page | Frame) => target.evaluate(({ text, labels }) => [
  ...text.flatMap(selector => [...document.querySelectorAll(selector)].map(element => element.textContent!.trim())),
  ...labels.flatMap(selector => [...document.querySelectorAll(selector)].flatMap(element => ['aria-label', 'title'].map(name => element.getAttribute(name)).filter(value => value !== null))),
], WATCH_WORDS)

// each of the area's words that runs past its own box or the window's right edge
const unfitted = (target: Page | Frame) => target.evaluate(selectors => selectors.flatMap(selector => [...document.querySelectorAll(selector)]
  .filter(element => element.scrollWidth > element.clientWidth + 1 || element.getBoundingClientRect().right > innerWidth + 1)
  .map(element => `${selector}: ${element.textContent}`)), FITTED)

const embedOf = (page: Page) => page.frames().find(frame => new URL(frame.url(), origin).pathname.endsWith('/embed.html'))

/**
 * Draws, at 1440 then 390 px: Squid Game's first episode, which only the extension plays, and the second season's
 * first, the Prime film's player's place with nothing to play, then with an added source's three releases and its
 * Prime Video player loading, and the player page alone, with nothing to play and with Netflix loading. Returns the
 * area's words, each width's sideways scroll, and each word that runs past its box.
 */
const watchViews = async (page: Page) => {
  const reading = { words: [] as string[], overflow: [] as number[], unfitted: [] as string[] }
  const read = async (embed?: () => Frame | undefined) => {
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 900 })
      for (const target of [page, embed?.()]) {
        if (!target) continue
        reading.words.push(...await watchWordsIn(target))
        reading.unfitted.push(...(await unfitted(target)).map(text => `${width} px: ${text}`))
      }
      reading.overflow.push(await overflowX(page))
    }
  }
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto(`${origin}/watch/tmdb:93405-s1/tmdb:93405-s1e1/nf:81040344`)
  await expect(page.locator('.player-container.fix button')).toBeVisible({ timeout: 30_000 })
  await expect(page.locator('.episode-step.next')).toBeVisible({ timeout: 30_000 })
  await read()
  await page.locator('.episode-step.next').click()
  await expect(page.locator('.episode-step.previous')).toBeVisible({ timeout: 30_000 })
  await read()

  await page.setViewportSize({ width: 1440, height: 900 })
  // Leave only the signed-out service for the translated sign-in prompt.
  await page.evaluate(key => localStorage.setItem(key, '["tubi"]'), DISABLED_SOURCES_KEY)
  await page.goto(`${origin}/watch/${PRIME_FILM}/jw:900070-1`)
  await expect(page.locator('.no-source > h2')).toBeVisible({ timeout: 60_000 })
  await read()
  await page.evaluate(key => localStorage.removeItem(key), DISABLED_SOURCES_KEY)
  await page.evaluate(([key, plugin]) => localStorage.setItem(key!, JSON.stringify([plugin])), [ENABLED_PLUGINS_KEY, FREE_RELEASES])
  await page.goto(`${origin}/watch/${PRIME_FILM}/jw:900070-1/amazon:amzn1.dv.gti.900070`)
  await expect(page.locator('.watch-info .list button.source')).toBeVisible({ timeout: 60_000 })
  await expect.poll(() => embedOf(page)?.locator('.overlay [aria-label]').count(), { timeout: 30_000 }).toBe(1)
  await read(() => embedOf(page))

  await page.goto(`${origin}/embed.html`)
  await expect(page.locator('#app > div:not([class])')).toBeVisible({ timeout: 30_000 })
  await read()
  await page.goto(`${origin}/embed.html?mediaUri=m&episodeUri=e&sourceUri=nf:1&url=${encodeURIComponent('https://www.netflix.com/watch/1')}`)
  await expect(page.locator('.overlay')).not.toBeEmpty({ timeout: 30_000 })
  // the loading line covers the controls; set aside, the pointer reaches the seek button's tooltip under it
  await page.locator('.overlay').evaluate(overlay => { overlay.style.pointerEvents = 'none' })
  await page.locator('.media-button--seek').first().hover()
  await expect(page.locator('.media-tooltip').filter({ hasText: /\S/ })).toBeVisible()
  await read()
  return reading
}

test.describe('the watch page in German, Japanese and the pseudo-language', () => {
  test.use({ timezoneId: 'Asia/Tokyo' })

  for (const language of [PSEUDO, 'de', 'ja']) {
    test(`${language}: the watch page and its players have no sideways scroll, no word past its box, and none of their own words in English`, async ({ page }) => {
      test.setTimeout(300_000)
      await page.addInitScript(([key, value]) => localStorage.setItem(key!, value!), [LANGUAGE_KEY, language])
      const { words, overflow, unfitted } = await watchViews(page)
      await expect(page.locator('html')).toHaveAttribute('lang', language)
      expect.soft(overflow).toEqual(Array(overflow.length).fill(0))
      expect.soft(unfitted).toEqual([])
      expect(new Set(words).size, 'the control: the area\'s words were read').toBeGreaterThan(12)
      expect.soft(englishIn(words, english(), language === PSEUDO ? undefined : catalogues()[language])).toEqual([])
    })
  }

  test('the control: in English the same reading finds the area\'s own words', async ({ page }) => {
    test.setTimeout(300_000)
    const { words } = await watchViews(page)
    await expect(page.locator('html')).toHaveAttribute('lang', 'en')
    expect(new Set(englishIn(words, english())).size).toBeGreaterThan(12)
  })
})

// A book's page, look A of 2026-12-07: its counts as chips where an anime's episodes are, its facts in publishing words,
// Read where Play is, opening its reader in the viewer's language, and no episode list and no trailer. Its tracking row, row B
// of the owner's answer of 2026-12-07, asks only the lists that keep books, and as a book, since AniList's one id space
// for anime and manga would otherwise read and write the viewer's anime entry. The books are AniList's own answers
// (tests/fake-fetch.ts), each with a trailer AniList names.
const CHAINSAW_MAN = 'ag:(anilist:105778)'
const OMNISCIENT_READER = 'ag:(anilist:119257)'
const SOLO_LEVELING = 'ag:(anilist:105398)'
const MUSHOKU_NOVEL = 'ag:(anilist:85470)'
const LOOK_BACK = 'ag:(anilist:136807)'
const siteOrigin = (site: string) => origin.replace('127.0.0.1', `${site}.localhost`)

test('an added reader lists chapters on a book with no built-in reader and opens only a listed key in its mounted frame', async ({ page }) => {
  test.setTimeout(60_000)
  await page.addInitScript(() => localStorage.setItem('stub-enabled-plugins', JSON.stringify(['npm:@spec/reader'])))
  const uri = 'ag:(anilist:900180)'
  for (const route of ['media', 'title']) {
    await page.goto(`${origin}/${route}/${uri}`)
    const rows = page.locator('[data-chapters] li.chapter')
    await expect(rows).toHaveCount(3, { timeout: 15_000 })
    await expect(rows.locator('.title')).toHaveText(['Finale', 'Opening', 'Additional notes'])
    await expect(rows.first().locator('.platform')).toHaveAttribute('title', 'Read on Spec Books, Premium')
    await expect(page.locator('iframe[title="Spec Books"]')).toHaveCount(0)
    await expect(readButton(route === 'media' ? modal(page) : page)).toHaveAttribute('title', 'Read on Spec Books')
  }
  await page.locator('a.play.read').click()
  const chapter = page.frameLocator('iframe[title="Spec Books"]').locator('p')
  await expect(chapter).toHaveText('specbooks:a', { timeout: 15_000 })
  await expect(page.getByRole('link', { name: /Next chapter/ })).toBeVisible()
  await page.getByRole('link', { name: /Next chapter/ }).click()
  await expect(chapter).toHaveText('specbooks:b')
  await page.reload()
  await expect(chapter).toHaveText('specbooks:b', { timeout: 15_000 })
  await page.goto(`${origin}/read/${uri}/specbooks:absent`)
  await expect(page.getByText('Could not load this chapter')).toBeVisible({ timeout: 15_000 })
  await expect(page.locator('iframe[title="Spec Books"]')).toHaveCount(0)
  await page.evaluate(() => localStorage.setItem('stub.sources.disabled', JSON.stringify(['specbooks'])))
  await page.goto(`${origin}/read/${uri}/specbooks:a`)
  await expect(page.getByText('Could not load this chapter')).toBeVisible({ timeout: 15_000 })
  await expect(page.locator('iframe[title="Spec Books"]')).toHaveCount(0)
})

test('MyAnimeList alone supplies a prequel and a source novel in the preview and title graph', async ({ page }) => {
  const anime = siteOrigin('anime')
  await page.route(url => url.href.startsWith(anime), route => route.continue())
  await page.addInitScript(() => localStorage.setItem('stub.sources.disabled', JSON.stringify(['anilist'])))
  const uri = 'ag:(anilist:195448,anizip:19436,kitsu:50013,mal:61968,offline:mal-61968)'
  for (const route of ['media', 'title']) {
    await page.goto(`${anime}/${route}/${uri}`)
    const cards = page.locator('[data-relations] a.relation-card')
    await expect(cards.filter({ hasText: 'Prequel' })).toHaveAttribute('href', /ag:\(mal:57864\)/, { timeout: 15_000 })
    await expect(cards.filter({ hasText: 'Light Novel' })).toHaveAttribute('href', /ag:\(malmanga:93097\)/)
    await page.locator('[data-franchise-open]').click()
    const graph = page.locator('[data-franchise]')
    await expect(graph.locator('.work-node')).toHaveCount(2)
    await expect(graph.locator('.work-node[title="Monogatari Series: Off & Monster Season"]')).toBeVisible()
    await graph.getByRole('checkbox', { name: 'Light Novel', exact: true }).check()
    await expect(graph.locator('.work-node')).toHaveCount(3)
  }
})

const chipTexts = (page: Page) => page.locator('.heading > .chips > .chip').allTextContents()
const factLines = (page: Page) => page.locator('.facts > div:not(.pills)').evaluateAll(lines =>
  lines.map(line => `${line.querySelector('dt')?.textContent}: ${line.querySelector('dd')?.textContent}`))

/** Opens a book's page on `at` and waits for it to settle: every held place let go, its credits drawn. */
const openBook = async (page: Page, uri: string, at = origin) => {
  await page.goto(`${at}/title/${uri}`)
  await expect(page.locator('[data-characters]')).toBeVisible({ timeout: 30_000 })
  await expect(page.locator('.body .pending')).toHaveCount(0, { timeout: 30_000 })
}

/**
 * Every page and heading a tracking row was drawn under, from the first frame of each page loaded after this, with the
 * word its first draw there gave Watching's place, a video's or a book's: a check that waits for a row to go cannot see
 * one that came and went.
 */
const watchTrackingRows = (page: Page) => page.addInitScript(() => {
  const seen: [string, string, string][] = []
  Object.assign(window, { trackingRowsSeen: seen })
  new MutationObserver(() => {
    const row = document.querySelector('.tracking-compact')
    if (!row) return
    const at: [string, string, string] = [location.pathname, document.querySelector('h1')?.textContent ?? '', row.querySelector('option[value="WATCHING"]')?.textContent ?? '']
    if (!seen.some(([path, heading]) => path === at[0] && heading === at[1])) seen.push(at)
  }).observe(document, { subtree: true, childList: true, attributes: true, characterData: true })
})
const trackingRowsSeen = (page: Page) => page.evaluate(() => (window as unknown as { trackingRowsSeen: [string, string, string][] }).trackingRowsSeen)

/** What a book's page must never draw: an episode list, a trailer or a Play button. */
const expectNoVideoParts = async (page: Page, where: string) => {
  await expect(page.locator('[data-episodes]'), `${where}: no episode list`).toHaveCount(0)
  await expect(page.getByRole('link', { name: 'Trailer' }), `${where}: no trailer`).toHaveCount(0)
  await expect(page.locator('a.play[href^="/watch/"]'), `${where}: no Play`).toHaveCount(0)
}

/**
 * A book's tracking row once its trackers have answered: the lists it asked, the word in Watching's place, and its count's
 * word and total, or its toggle's word.
 */
const bookRow = async (row: Locator) => {
  await expect(row.locator('[data-chip]:not(.loading)')).toHaveCount(3, { timeout: 30_000 })
  return row.evaluate(row => ({
    trackers: [...row.querySelectorAll('[data-chip]')].map(chip => chip.getAttribute('data-chip')),
    reading: row.querySelector('select[name="compact-status"] option[value="WATCHING"]')?.textContent,
    words: [...row.querySelectorAll('.row > .edit .word')].map(word => word.textContent),
    of: row.querySelector('.row > .edit .of')?.textContent ?? null,
    toggle: row.querySelector('.row > .edit button.watched')?.textContent ?? null,
  }))
}
const titleRow = (page: Page) => page.locator('.actions .tracking-compact')

/** Whether the row's score, status and count are on one line: each overlaps every other one vertically. */
const oneLine = (row: Locator) => row.locator('.row > .edit > *').evaluateAll(elements => {
  const boxes = elements.map(element => element.getBoundingClientRect())
  return Math.max(...boxes.map(box => box.top)) < Math.min(...boxes.map(box => box.bottom))
})

test('a finished manga draws its counts as chips, its facts, Read to its English reader and its tracking row in chapters, and no episode or trailer, at 1440 and 390 px', async ({ page }) => {
  for (const [width, height] of [[1440, 900], [390, 844]] as const) {
    await page.setViewportSize({ width, height })
    await openBook(page, CHAINSAW_MAN)
    await expect(heading(page)).toHaveText('Chainsaw Man')
    expect(await chipTexts(page), `${width} px`).toEqual(['232 Chapters', '24 Volumes', 'Manga', 'Finished', '84%'])
    expect(await factLines(page), `${width} px`).toEqual([
      'Format: Manga', 'Chapters: 232', 'Volumes: 24', 'Status: Finished', 'Published: Dec 3, 2018 to Mar 25, 2026', 'Country: Japan', 'Source: Original',
    ])
    const read = page.locator('.actions a.play')
    await expect(read).toHaveText('Read')
    await expect(read, 'its reader named in its tooltip').toHaveAttribute('title', 'Read on MANGA Plus')
    await expect(read).toHaveAttribute('href', BOOK_READER)
    await expect(read).not.toHaveAttribute('target', /./)
    await expect(page.locator('.actions .origins > a.origin[title="VIZ"]'), 'no external reader link').toHaveCount(0)
    await expect(page.locator('.actions .origins > a.origin[title="MANGA Plus"]'), 'the reader Read opens is not repeated').toHaveCount(0)
    await expectNoVideoParts(page, `${width} px`)
    expect(await bookRow(titleRow(page)), `${width} px`).toEqual({ trackers: ['anilist', 'mal', 'stub'], reading: 'Reading', words: ['Chapters'], of: '/ 232', toggle: null })
    expect(await overflowX(page), `${width} px: nothing scrolls sideways`).toBe(0)
  }
})

test('a Korean webtoon still releasing reads Webtoon and Publishing, with no count, and Read to its English reader', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await openBook(page, OMNISCIENT_READER)
  await expect(heading(page)).toHaveText('Omniscient Reader')
  expect(await chipTexts(page)).toEqual(['Webtoon', 'Publishing', '86%'])
  expect(await factLines(page)).toEqual([
    'Format: Webtoon', 'Status: Publishing', 'Published: May 26, 2020', 'Country: South Korea', 'Source: Other', 'Also known as: 전지적 독자 시점',
  ])
  await expect(page.locator('.actions a.play')).toHaveText('Read')
  await expect(page.locator('.actions a.play')).toHaveAttribute('title', 'Read on WEBTOON')
  await expectNoVideoParts(page, 'the webtoon')
  expect(await bookRow(titleRow(page)), 'chapters, with no total').toEqual({ trackers: ['anilist', 'mal', 'stub'], reading: 'Reading', words: ['Chapters'], of: null, toggle: null })
  expect(await overflowX(page)).toBe(0)
})

test('a light novel with no official reader draws no big button, its publisher\'s page an icon, and its volumes as a chip', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await openBook(page, MUSHOKU_NOVEL)
  await expect(heading(page)).toHaveText('Mushoku Tensei: Jobless Reincarnation')
  expect(await chipTexts(page)).toEqual(['26 Volumes', 'Light Novel', 'Finished', '85%'])
  expect(await factLines(page)).toContain('Chapters: 334')
  await expect(page.locator('.actions a.play')).toHaveCount(0)
  await expect(page.locator('.actions .origins > a.origin[title="Seven Seas Entertainment"]')).toHaveAttribute('href', /sevenseasentertainment\.com/)
  await expectNoVideoParts(page, 'the light novel')
  expect(await bookRow(titleRow(page)), 'its volumes, as its page leads with them').toEqual({ trackers: ['anilist', 'mal', 'stub'], reading: 'Reading', words: ['Volumes'], of: '/ 26', toggle: null })
  expect(await overflowX(page)).toBe(0)
})

test('anime.fkn.app opens a book\'s page too, with its tracking row, and its preview draws the book and its row with no episode or trailer', async ({ page }) => {
  const anime = siteOrigin('anime')
  await page.route(url => url.href.startsWith(anime), route => route.continue())
  await page.setViewportSize({ width: 1440, height: 900 })
  await openBook(page, CHAINSAW_MAN, anime)
  await expect(heading(page)).toHaveText('Chainsaw Man')
  await expectNoVideoParts(page, 'anime.fkn.app')
  expect(await bookRow(titleRow(page))).toMatchObject({ trackers: ['anilist', 'mal', 'stub'], reading: 'Reading', of: '/ 232' })

  await page.goto(`${anime}/media/${CHAINSAW_MAN}`)
  await expect(modal(page).locator('h2.title')).toHaveText('Chainsaw Man', { timeout: 30_000 })
  await expect(modal(page).locator('.line')).toHaveText('Manga · Dec 3, 2018 · 232 Chapters', { timeout: 30_000 })
  await expect(modal(page).locator('a.play')).toHaveText('Read')
  await expect(modal(page).locator('.episode-list, .player')).toHaveCount(0)
  expect(await bookRow(modal(page).locator('.tracking-compact')), 'the preview\'s row').toMatchObject({ trackers: ['anilist', 'mal', 'stub'], reading: 'Reading', words: ['Chapters'], of: '/ 232' })
})

// Neither of these sites asks AniList.
test('a book\'s address ends on the not-found page on movies.fkn.app and series.fkn.app', async ({ page }) => {
  test.setTimeout(180_000)
  for (const site of ['movies', 'series']) {
    const at = siteOrigin(site)
    await page.route(url => url.href.startsWith(at), route => route.continue())
    await page.goto(`${at}/title/${CHAINSAW_MAN}`)
    await expect(page.getByText('404 No page found'), site).toBeVisible({ timeout: 75_000 })
    await expect(heading(page), site).toHaveCount(0)
  }
})

// The owner's answer of 2026-12-07: an anime's Relations row shows its manga, novels and one-shots by default, each a
// card of its kind opening the book's page. Spec Adapted names Chainsaw Man's manga as its source and Mushoku Tensei's
// light novel beside it (tests/fake-fetch.ts), and this origin is stub.fkn.app's
const ADAPTED = 'ag:(anilist:900150)'

test('an anime\'s Relations row shows its manga and its novel as cards of their kind, and the manga opens its book page, at 1440 and 390 px', async ({ page }) => {
  await watchTrackingRows(page)
  for (const [width, height] of [[1440, 900], [390, 844]] as const) {
    await page.setViewportSize({ width, height })
    await page.goto(`${origin}/title/${ADAPTED}`)
    await expect(heading(page)).toHaveText('Spec Adapted', { timeout: 30_000 })
    const cards = page.locator('[data-relations] a.relation-card')
    await expect(cards.first()).toBeVisible({ timeout: 30_000 })
    const read = (card: Locator) => card.evaluate(element => [...element.querySelectorAll('.relation, .title, .meta')].map(line => line.textContent))
    expect(await read(cards.first()), `${width} px: the source first`).toEqual(['Source', 'Chainsaw Man', 'Manga · Finished'])
    if (width > 768) {
      expect(await Promise.all((await cards.all()).map(read)), `${width} px`).toEqual([
        ['Source', 'Chainsaw Man', 'Manga · Finished'],
        ['Sequel', 'Spec Sequel', 'TV · Finished'],
        ['Side story', 'Mushoku Tensei: Jobless Reincarnation', 'Light Novel · Finished'],
      ])
    }
    expect(await overflowX(page), `${width} px: nothing scrolls sideways`).toBe(0)

    await expect(cards.first()).toHaveAttribute('href', '/title/ag:(anilist:105778)/chainsaw-man')
    await cards.first().click()
    // the book's page grows its address to the book's every id as its sources answer, which a loaded machine did before
    // the first look at it
    await expect(page).toHaveURL(new RegExp(`/title/ag:\\(anilist:105778[,)][^/]*/chainsaw-man$`))
    await expect(heading(page)).toHaveText('Chainsaw Man', { timeout: 30_000 })
    await expect(page.locator('.actions a.play')).toHaveText('Read', { timeout: 30_000 })
    await expectNoVideoParts(page, `${width} px, the book opened from the row`)
    // the card links to the manga's AniList id alone, and its copy files no category until AniList answers
    const seen = await trackingRowsSeen(page)
    expect(seen.filter(([path]) => path.includes('900150')).map(([, , word]) => word), `${width} px, the control: the anime's row`).toContain('Watching')
    const book = seen.filter(([path, under]) => path.includes('105778') && under !== 'Spec Adapted')
    expect(book.length, `${width} px: a row under the book`).toBeGreaterThan(0)
    expect(book.filter(([, , word]) => word !== 'Reading'), `${width} px: never a video's row under the book`).toEqual([])
  }
})

// Spec Long Reader (tests/fake-fetch.ts) has no MyAnimeList id, so its address names AniList ids alone, and its English
// reader a long name, which only the button's tooltip spells
const SPEC_LONG_READER = 'ag:(anilist:900160)'

test('a book at an address of AniList ids alone draws a book\'s row alone, once AniList files it, and Read is as Play is on a phone, at 390 and 360 px', async ({ page }) => {
  await watchTrackingRows(page)
  const reader = 'Read on MANGA Plus by SHUEISHA Global Reading Service'
  for (const [width, height] of [[390, 844], [360, 740]] as const) {
    await page.setViewportSize({ width, height })
    await openBook(page, SPEC_LONG_READER)
    await expect(heading(page)).toHaveText('Spec Long Reader')
    const read = page.locator('.actions a.play.read')
    await expect(read).toHaveText('Read')
    await expect(read, `${width} px: its reader's whole name`).toHaveAttribute('title', reader)
    expect(await read.evaluate(element => element.getBoundingClientRect().right), `${width} px: inside the screen`).toBeLessThanOrEqual(width)
    expect(await read.locator('svg').evaluate(icon => icon.getBoundingClientRect().width), `${width} px: the book's icon at its size`).toBe(20)
    const ring = await read.evaluate(element => {
      element.focus()
      const { outlineStyle, outlineWidth } = getComputedStyle(element)
      return [element.matches(':focus-visible'), outlineStyle, outlineWidth]
    })
    expect(ring, `${width} px: the preview's focus ring`).toEqual([true, 'solid', '2px'])
    expect(await overflowX(page), `${width} px: nothing scrolls sideways`).toBe(0)
    const seen = await trackingRowsSeen(page)
    expect(seen.length, `${width} px: its row`).toBeGreaterThan(0)
    expect(seen.filter(([, , word]) => word !== 'Reading'), `${width} px: never a video's row, from the first frame`).toEqual([])

    // the preview's Read is the same link in a narrower row
    await page.goto(`${origin}/media/${SPEC_LONG_READER}`)
    const preview = modal(page).locator('.actions a.play.read')
    await expect(preview, `${width} px: the preview's`).toHaveText('Read')
    await expect(preview, `${width} px: the preview's`).toHaveAttribute('title', reader)
    const past = await preview.evaluate(element => {
      const row = element.parentElement!.getBoundingClientRect()
      const box = element.getBoundingClientRect()
      return Math.max(box.right - row.right, row.left - box.left)
    })
    expect(past, `${width} px: the preview's inside its row`).toBeLessThanOrEqual(0.5)
    expect(await preview.locator('svg').evaluate(icon => icon.getBoundingClientRect().width), `${width} px: the preview's icon at its size`).toBe(20)
    expect(await overflowX(page), `${width} px: the preview scrolls nowhere sideways`).toBe(0)
  }
})

/** The tracking row's height at every change of the page from its first draw, which a row that grows as its trackers answer moves what is under it by. */
const watchRowHeights = (page: Page) => page.addInitScript(() => {
  const heights: number[] = []
  Object.assign(window, { rowHeights: heights })
  new MutationObserver(() => {
    const row = document.querySelector('.actions .tracking-compact')
    if (row) heights.push(row.getBoundingClientRect().height)
  }).observe(document, { subtree: true, childList: true, attributes: true, characterData: true })
})
const rowHeights = (page: Page) => page.evaluate(() => [...new Set((window as unknown as { rowHeights: number[] }).rowHeights)])

test('a book\'s row keeps its score, status and count on one line at 390 and 360 px, in its preview too and as a show\'s does, as tall from its first draw, with nothing scrolling sideways', async ({ page }) => {
  test.setTimeout(240_000)
  await watchRowHeights(page)
  for (const [width, height] of [[390, 844], [360, 740]] as const) {
    await page.setViewportSize({ width, height })
    for (const [uri, row] of [
      [CHAINSAW_MAN, { words: ['Chapters'], of: '/ 232', toggle: null }],
      [MUSHOKU_NOVEL, { words: ['Volumes'], of: '/ 26', toggle: null }],
      [OMNISCIENT_READER, { words: ['Chapters'], of: null, toggle: null }],
      [LOOK_BACK, { words: [], of: null, toggle: 'Read' }],
    ] as const) {
      await openBook(page, uri)
      const where = `${uri} at ${width} px`
      expect(await bookRow(titleRow(page)), where).toEqual({ trackers: ['anilist', 'mal', 'stub'], reading: 'Reading', ...row })
      expect(await oneLine(titleRow(page)), `${where}: one line`).toBe(true)
      expect(await rowHeights(page), `${where}: the row's heights from its first draw`).toHaveLength(1)
      expect(await overflowX(page), `${where}: nothing scrolls sideways`).toBe(0)
    }
    // the preview's row, narrower than the page's by the modal's insets, and a show's row on its page
    await page.goto(`${origin}/media/${CHAINSAW_MAN}`)
    // a phone's scrollbar lies over the preview; a desktop browser's on Linux, which the runner is, takes 15 px of it
    await page.addStyleTag({ content: '* { scrollbar-width: none; }' })
    const preview = modal(page).locator('.tracking-compact')
    expect(await bookRow(preview), `the preview at ${width} px`).toMatchObject({ of: '/ 232' })
    expect(await oneLine(preview), `the preview at ${width} px: one line`).toBe(true)
    await page.goto(`${origin}/title/${SPEC_RATED}`)
    await expect(titleRow(page).locator('[data-chip]').first()).toBeVisible({ timeout: 30_000 })
    await expect(titleRow(page).locator('[data-chip].loading')).toHaveCount(0, { timeout: 30_000 })
    await expect(titleRow(page).locator('.row > .edit .of')).toHaveText('/ 26')
    expect(await oneLine(titleRow(page)), `a show at ${width} px: one line`).toBe(true)
  }
})

/**
 * The tracking row at every change of the page: its height, how far under its top what follows it starts, and its
 * trackers' chips, each `id:width` and `loading` while it has not answered, once the worker has named them.
 */
const watchRowBelow = (page: Page, selector = '.actions .tracking-compact') => page.addInitScript(selector => {
  const seen: { height: number, below: number | null, chips: string[], widths: number[] }[] = []
  Object.assign(window, { rowBelow: seen })
  new MutationObserver(() => {
    const row = document.querySelector(selector)
    if (!row) return
    const { top, height } = row.getBoundingClientRect()
    const next = (row.closest('.actions') ?? row).nextElementSibling
    const chips = [...row.querySelectorAll('[data-chip]')].map(chip => chip.getAttribute('data-chip')!)
    const widths = [...row.querySelectorAll('.platforms > .chip')].map(chip => chip.getBoundingClientRect().width)
    seen.push({ height, below: next ? next.getBoundingClientRect().top - top : null, chips, widths })
  }).observe(document, { subtree: true, childList: true, attributes: true, characterData: true })
}, selector)
const rowBelow = (page: Page) => page.evaluate(() => (window as unknown as { rowBelow: { height: number, below: number | null, chips: string[], widths: number[] }[] }).rowBelow)

test('the Simkl card saves one episode to the chosen title and confirms it on a new read', async ({ page }) => {
  await page.addInitScript(() => {
    if (window !== window.top) return
    localStorage.setItem('stub.sessions', JSON.stringify(['simkl']))
    Object.assign(window, { simklFixture: { progress: 3, edits: [], reads: 0 } } satisfies SimklFixture)
  })
  await page.goto(`${origin}/title/${RATED}`)
  const row = titleRow(page)
  const state = () => page.evaluate(() => (window as typeof window & SimklFixture).simklFixture)
  const chip = row.locator('[data-chip="simkl"]:not(.loading)')
  await chip.locator('.logo-button').click({ timeout: 30_000 })
  const card = row.locator('[data-card="simkl"]')
  await expect(card.locator('.progress-field input')).toHaveValue('3')
  const reads = (await state()).reads
  await card.locator('button.more').click()
  await expect.poll(async () => (await state()).edits).toEqual(['action=lastSeenSave&id=40002&format=s1e4&uncheck=false&tvType=anime'])
  await expect.poll(async () => (await state()).reads).toBeGreaterThan(reads)
  await expect(card.locator('.progress-field input')).toHaveValue('4')
  await expect(chip).not.toHaveAttribute('aria-busy', 'true')
  expect((await state()).edits).toHaveLength(1)
})

// Spec Over names AniList alone and the offline catalogue has no second id for it. An extra
// loading chip used to disappear with a whole line, changing the height under the description.
test('a preview with one catalogue list keeps the same tracker rows as it loads', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await watchRowBelow(page, '.modal .columns > .main > .tracking-compact')
  await preview(page, OVER, 'Spec Over')
  const row = modal(page).locator('.tracking-compact')
  await expect(row.locator('[data-chip]:not(.loading)')).toHaveCount(4, { timeout: 30_000 })
  const frames = await rowBelow(page)
  expect(frames[0]!.chips).toEqual([])
  expect(frames.at(-1)!.chips).toEqual(['anilist', 'simkl', 'stub', 'trakt'])
  expect([...new Set(frames.map(frame => frame.height))], 'one height even before the worker names the trackers').toEqual([(await row.boundingBox())!.height])
  expect(new Set(frames.map(frame => frame.widths.join(' '))).size).toBe(1)
})

// The converse needs room too. MyAnimeList does not supply an AniList id, but the
// bundled catalogue knows the pair before the first tracker answer arrives.
test('a MyAnimeList address with an AniList counterpart keeps room for both lists', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await watchRowBelow(page)
  await page.goto(`${origin}/title/ag:(mal:1)`)
  const row = titleRow(page)
  await expect(row.locator('[data-chip]:not(.loading)')).toHaveCount(5, { timeout: 30_000 })
  const frames = await rowBelow(page)
  expect(frames[0]!.chips).toEqual([])
  expect(frames.at(-1)!.chips).toEqual(['anilist', 'mal', 'simkl', 'stub', 'trakt'])
  expect([...new Set(frames.map(frame => frame.height))]).toEqual([(await row.boundingBox())!.height])
  expect(new Set(frames.map(frame => frame.widths.join(' '))).size).toBe(1)
})

for (const language of ['en', 'de'] as const) {
  test(`an expired login keeps the tracker row and what follows it in place in ${language} at 360, 390 and 769 px`, async ({ page }) => {
    test.setTimeout(90_000)
    await page.addInitScript(([key, value]) => {
      if (window !== window.top) return
      localStorage.setItem(key!, value!)
      localStorage.setItem('stub.sessions', JSON.stringify(['anilist', 'mal', 'simkl', 'trakt']))
      Object.assign(window, { expiredTrackers: { asked: new Set<string>(), answer: Promise.withResolvers<void>() } } satisfies ExpiredTrackers)
    }, [LANGUAGE_KEY, language])
    await watchRowBelow(page)
    for (const [width, height] of [[360, 740], [390, 844], [769, 1024]] as const) {
      await page.setViewportSize({ width, height })
      await page.goto(`${origin}/title/${RATED}`)
      const row = titleRow(page)
      await expect(row.locator('[data-chip].loading:not([data-chip="stub"])'), 'checking the remembered connections').toHaveCount(4, { timeout: 30_000 })
      await page.evaluate(() => (window as typeof window & ExpiredTrackers).expiredTrackers.answer.resolve())
      await expect(row.locator('[data-chip] .login-button'), 'all four sites answered signed out').toHaveCount(4, { timeout: 30_000 })
      expect(await page.evaluate(() => [...(window as typeof window & ExpiredTrackers).expiredTrackers.asked].sort())).toEqual(['anilist', 'mal', 'simkl', 'trakt'])
      const frames = await rowBelow(page)
      expect(frames[0]!.chips, 'observed the unnamed places').toEqual([])
      expect(new Set(frames.map(frame => frame.widths.join(' '))).size, `${width}: the checks and login buttons take the same space`).toBe(1)
      expect([...new Set(frames.map(frame => frame.height))], `${width}: the row stays the same height`).toEqual([(await row.boundingBox())!.height])
      expect(new Set(frames.flatMap(({ below }) => below === null ? [] : [below])).size, `${width}: the next line stays in place`).toBe(1)
      expect(await overflowX(page)).toBe(0)
    }
  })
}

// A cold title can draw the controls in the system font before Montserrat loads.
// The book has no final chapter count, so only the font changes between these measurements.
test('the expanded book trackers keep their height when Montserrat replaces the fallback font', async ({ page }) => {
  await page.setViewportSize({ width: 769, height: 1024 })
  await openBook(page, OMNISCIENT_READER)
  const row = titleRow(page)
  await bookRow(row)
  for (const width of [769, 775, 800, 390, 360]) {
    await page.setViewportSize({ width, height: 1024 })
    const [before, after] = await row.evaluate(element => {
      const measure = () => {
        const { top, height } = element.getBoundingClientRect()
        return [height, element.closest('.actions')!.nextElementSibling!.getBoundingClientRect().top - top]
      }
      element.style.fontFamily = 'system-ui, sans-serif'
      const fallback = measure()
      element.style.removeProperty('font-family')
      return [fallback, measure()]
    })
    expect(after, `${width}: row and first content below`).toEqual(before)
    expect(await overflowX(page)).toBe(0)
  }
})

// Before the worker names the trackers the first draw can already move everything below the row. Count it too.
for (const language of ['en', 'ja', 'ar', 'de'] as const) {
  for (const [kind, uri, trackers] of [
    ['show', RATED, ['anilist', 'mal', 'simkl', 'stub', 'trakt']],
    ['book', CHAINSAW_MAN, ['anilist', 'mal', 'stub']],
  ] as const) {
    const count = trackers.length
    test(`a ${kind}'s trackers keep the row and the content below it in place from its first draw, signed out, in ${language} at 390, 360 and 769 px`, async ({ page }) => {
      test.setTimeout(180_000)
      if (language !== 'en') await page.addInitScript(([key, value]) => {
        if (window === window.top) localStorage.setItem(key!, value!)
      }, [LANGUAGE_KEY, language])
      const login = language === 'en' ? 'Log in' : catalogues()[language]!['Log in']!
      await watchRowBelow(page)
      for (const [width, height] of [[390, 844], [360, 740], [769, 1024]] as const) {
        await page.setViewportSize({ width, height })
        await page.goto(`${origin}/title/${uri}`)
        const row = titleRow(page)
        await expect(row.locator('[data-chip]:not(.loading)')).toHaveCount(count, { timeout: 30_000 })
        const where = `${kind}, ${width} px in ${language}`
        expect(await row.locator('[data-chip] .login-button').allTextContents(), `${where}: signed out of each site`).toEqual(Array<string>(count - 1).fill(login))
        const settled = (await row.boundingBox())!.height
        const all = await rowBelow(page)
        expect(all.at(-1)!.chips, where).toEqual(trackers)
        expect(all[0]!.chips, `${where}: measured before the worker named any tracker`).toHaveLength(0)
        // Signed-out book trackers can answer at once. The unnamed places are the only loading frame then.
        expect(all[0]!.widths, `${where}: a place for each tracker`).toHaveLength(count)
        expect(new Set(all.map(({ widths }) => widths.join(' '))).size, `${where}: each chip as wide loading as answered`).toBe(1)
        expect(new Set(all.filter(({ chips }) => chips.length).map(({ chips }) => chips.join(' '))).size, `${where}: same trackers in order`).toBe(1)
        expect([...new Set(all.map(({ height }) => height))], `${where}: heights from the first draw`).toEqual([settled])
        expect(new Set(all.flatMap(({ below }) => below === null ? [] : [below])).size, `${where}: what is under it, in its place`).toBe(1)
        expect(await overflowX(page), `${where}: nothing scrolls sideways`).toBe(0)
      }
    })
  }
}

test('a chapter raised by + and a number typed are kept on stub\'s list, and a volume changed on its card, over a reload', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await openBook(page, CHAINSAW_MAN)
  const row = titleRow(page)
  await bookRow(row)
  await row.locator('.row > .edit .more').click()
  await expect(row.locator('select[name="compact-status"]'), 'a list that held nothing reads Reading').toHaveValue('WATCHING')
  const input = row.locator('input[name="compact-progress"]')
  await input.fill('120')
  await input.press('Enter')
  await expect(row.getByRole('status')).toHaveText('Saved to Stub')
  await row.locator('[data-chip="stub"] .logo-button').click()
  const card = row.locator('[data-card="stub"]')
  await expect(card.locator('.word')).toHaveText(['Chapters', 'Volumes'])
  await card.getByRole('button', { name: 'One volume more' }).click()
  await expect(card.locator('input[name="card-stub-progressVolumes"]')).toHaveValue('1')
  await expect(row.locator('[data-chip="stub"][aria-busy]')).toHaveCount(0)

  await page.reload()
  await expect(titleRow(page).locator('input[name="compact-progress"]')).toHaveValue('120', { timeout: 30_000 })
  await titleRow(page).locator('[data-chip="stub"] .logo-button').click()
  await expect.poll(() => titleRow(page).locator('[data-card="stub"] input[type="number"]').evaluateAll(inputs => inputs.map(input => (input as HTMLInputElement).value)), 'its chapters and volumes').toEqual(['120', '1'])
  await expect(titleRow(page).locator('select[name="compact-status"]')).toHaveValue('WATCHING')
})

test('a one-shot reads Read where a count would be, and pressed, its status reads Completed, kept over a reload', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await openBook(page, LOOK_BACK)
  const toggle = titleRow(page).locator('.row > .edit button.watched')
  await expect(toggle).toHaveAttribute('aria-pressed', 'false', { timeout: 30_000 })
  await toggle.click()
  await expect(titleRow(page).locator('select[name="compact-status"]')).toHaveValue('COMPLETED')
  await expect(toggle).toHaveAttribute('aria-pressed', 'true')
  await expect(titleRow(page).getByRole('status')).toHaveText('Saved to Stub')
  await page.reload()
  await expect(titleRow(page).locator('.row > .edit button.watched')).toHaveAttribute('aria-pressed', 'true', { timeout: 30_000 })
})

// The chapter list, the owner's picks of 2026-12-09: compact rows by default, each chapter's first page its picture, and
// a control on the heading for normal rows, kept as the viewer's other view choices are; every edition's platform on a
// row, the viewer's language's first, another language's marked with its two letters. The platforms answer from their
// recordings (tests/fake-fetch.ts): Chainsaw Man's two parts on Shonen Jump+, in Japanese, Omniscient Reader on WEBTOON
// in its seven editions and on Naver Webtoon in Korean, and Solo Leveling on Tapas. Each picture host answers a square of
// a colour of its address, as nothing in the rig may reach it.
const READING_HOSTS = new Set(READING_SITES.map(site => site.host))
/** Every reading platform's address the page asked through the relay since it loaded (tests/fake-fetch.ts). */
const readingAsked = async (page: Page) => (await page.evaluate(() => (window as unknown as { specRelayed?: string[] }).specRelayed ?? []))
  .filter(url => READING_HOSTS.has(new URL(url).host))
const servePlatforms = async (page: Page) => {
  await page.route(/^https:\/\/(swebtoon-phinf\.pstatic\.net|us-a\.tapas\.io|shared-comic\.pstatic\.net|cdn-scissors\.gigaviewer\.com)\//, route => {
    const hue = route.request().url().split('').reduce((sum, char) => sum + char.charCodeAt(0), 0) % 360
    return route.fulfill({ contentType: 'image/svg+xml', body: `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="200"><rect width="300" height="200" fill="hsl(${hue} 35% 45%)"/></svg>` })
  })
}
const openChaptersInNewTab = async (page: Page) => {
  await page.addInitScript(() => localStorage.setItem('stub.episodes.open-in-new-tab', 'on'))
  // A new tab has none of the page's routes.
  await page.context().route(url => url.origin !== origin, route => route.abort())
}
const chapterList = (root: Page | Locator) => root.locator('[data-chapters]')
const CHAINSAW_NEWEST = ['Ch 232', 'Ch 231', 'Ch 183', 'Ch 147', 'Ch 100', 'Ch 99', 'Ch 98', 'Ch 97', 'Ch 96', 'Ch 50', 'Ch 49', 'Ch 48']
const BOOK_READER = `/read/${CHAINSAW_MAN}`
const CHAPTER_232 = `${BOOK_READER}/jumpplus:ja.e3270375685341574016-17107094915254021268`
const views = (root: Page | Locator) => chapterList(root).getByRole('group', { name: 'Chapter layout' }).getByRole('button')

test('a manga lists its chapters newest first, its rows and language icons opening the Stub reader in a new tab when enabled', async ({ page }) => {
  await servePlatforms(page)
  await openChaptersInNewTab(page)
  for (const [width, height] of [[1440, 900], [390, 844]] as const) {
    await page.setViewportSize({ width, height })
    await openBook(page, CHAINSAW_MAN)
    const list = chapterList(page)
    await expect(list.locator('.chapter .label'), `${width} px: the newest page`).toHaveText(CHAINSAW_NEWEST, { timeout: 30_000 })
    await expect(list.getByRole('heading', { level: 2 })).toHaveText('Chapters')
    const newest = list.locator('.chapter').first()
    await expect(newest.locator('.title')).toHaveText('第232話 ありがとうチェンソーマン')
    await expect(newest.locator('a.open')).toHaveAttribute('href', CHAPTER_232)
    await expect(newest.locator('a.open')).toHaveAttribute('target', '_blank')
    await expect(newest.locator('a.open'), 'its name, as a reader says it').toHaveAttribute('aria-label', 'Ch 232, 第232話 ありがとうチェンソーマン')
    const icon = newest.locator('.platforms > a.platform')
    await expect(icon).toHaveCount(1)
    await expect(icon).toHaveAttribute('href', CHAPTER_232)
    await expect(icon).toHaveAttribute('target', '_blank')
    await expect(icon, 'its language in its tooltip, and what reading it there needs').toHaveAttribute('title', 'Read on Shonen Jump+ in Japanese, Premium')
    await expect(icon.locator('.language'), 'Japanese, not the viewer\'s English').toHaveText('JA')
    await expect(newest.locator('.date')).toHaveAttribute('datetime', '2026-03-24T15:00:00.000Z')
    await newest.scrollIntoViewIfNeeded()
    await expect.poll(() => newest.locator('.picture img').evaluate(image => (image as HTMLImageElement).naturalWidth), `${width} px: its picture`).toBe(300)
    for (const part of ['.label > span', '.title', '.date', '.platform .language']) {
      expect((await pillLook(newest.locator(part))).contrast, `${width} px: ${part} holds AA`).toBeGreaterThanOrEqual(4.5)
    }
    if (width < 768) {
      const [title, icons] = await Promise.all([newest.locator('.title').boundingBox(), icon.boundingBox()])
      expect(icons!.y, '390 px: the icons on the line under the title').toBeGreaterThanOrEqual(title!.y + title!.height - 1)
    }
    expect(await overflowX(page), `${width} px: nothing scrolls sideways`).toBe(0)

    const [tab] = await Promise.all([page.context().waitForEvent('page'), newest.locator('a.open').click()])
    await expect.poll(() => tab.url(), `${width} px: the row opens its chapter in a new tab`).toBe(origin + CHAPTER_232)
    await tab.close()
    const label = (await newest.locator('.label > span').boundingBox())!
    const [labelTab] = await Promise.all([page.context().waitForEvent('page'), page.mouse.click(label.x + label.width / 2, label.y + label.height / 2)])
    await expect.poll(() => labelTab.url(), `${width} px: so does a click on its label`).toBe(origin + CHAPTER_232)
    await labelTab.close()
    const [iconTab] = await Promise.all([page.context().waitForEvent('page'), icon.click()])
    await expect.poll(() => iconTab.url(), `${width} px: so does its icon`).toBe(origin + CHAPTER_232)
    await iconTab.close()

    await list.getByRole('button', { name: 'Page 2' }).click()
    await expect(list.locator('.chapter .label'), `${width} px: the first chapters, from the first window`).toHaveText(['Ch 4', 'Ch 3', 'Ch 2', 'Ch 1'])
  }
})

/** Each platform icon of a chapter row: its tooltip, and the two letters of its language where they are drawn. */
const platformsOf = (row: Locator) => row.locator('.platforms > a.platform').evaluateAll(links =>
  links.map(link => [link.getAttribute('title'), link.querySelector('.language')?.textContent ?? null]))

/** Has the page's browser ask `languages`, as a browser set to them would, from the next load on. */
const browserLanguages = (page: Page, languages: string[]) =>
  page.addInitScript(asked => Object.defineProperty(navigator, 'languages', { configurable: true, get: () => asked }), languages)

// Naver Webtoon's paid early chapters, 315 to 319, and its newest free one, 314, which no other edition lists yet, come
// first, so the list holds two pages
test('a webtoon\'s editions are one row a chapter, the viewer\'s languages first, then English, the others marked, and a special only the first edition lists', async ({ page }) => {
  await servePlatforms(page)
  await page.setViewportSize({ width: 1440, height: 900 })
  await openBook(page, OMNISCIENT_READER)
  const list = chapterList(page)
  await expect(list.locator('.chapter .label')).toHaveText([
    'Ch 319', 'Ch 318', 'Ch 317', 'Ch 316', 'Ch 315', 'Ch 314', 'Ch 313', 'Ch 312', 'Special', 'Ch 311', 'Ch 308', 'Ch 307',
  ], { timeout: 30_000 })
  await expect(list.locator('.chapter .title')).toHaveText([
    '319. Ep.53 구원의 마왕 (1)', '318. Ep.52 ■■ (3)', '317. Ep.52 ■■ (2)', '316. Ep.52 ■■ (1)', '315. Ep.51 거대 설화 (4)', '314. Ep.51 거대 설화 (3)',
    '(S2) Ep. 313 - Chapter 51, Colossal Story (2)', '(S2) Ep. 312 - Chapter 51, Colossal Story (1) (Season 2 Premiere)', 'Season 1 Afterword',
    'Episode 311 (Season 1 Finale)', '308. Ep.50 독자의 설화 (10)', '307. Ep.50 독자의 설화 (9)',
  ])
  const chapter313 = list.locator('.chapter').nth(6)
  const icons = chapter313.locator('.platforms > a.platform')
  expect(await platformsOf(chapter313), 'each platform once, WEBTOON\'s six editions by their English').toEqual([
    ['Read on WEBTOON', null], ['Read on Naver Webtoon in Korean', 'KO'],
  ])
  // Both sites open chapter 313 in the same tab, each at its own address.
  const englishReader = `/read/${OMNISCIENT_READER}/webtoon:en.2154-315`
  await expect(icons.first()).toHaveAttribute('href', englishReader)
  await expect(icons.first(), 'in this tab').not.toHaveAttribute('target', /./)
  await expect(chapter313.locator('a.open'), 'the row opens the English edition').toHaveAttribute('href', englishReader)
  await expect(chapter313.locator('a.open'), 'in this tab').not.toHaveAttribute('target', /./)
  await expect(icons.nth(1), 'the Korean edition').toHaveAttribute('href', `${NAVER}315`)
  await expect(icons.nth(1), 'in this tab').not.toHaveAttribute('target', /./)
  /** Each row's title and its first icon's mark, on the list's first page and then on its second, named `second`. */
  const bothPages = async (second: string) => {
    const read = () => list.locator('.chapter').evaluateAll(rows => rows.map(row => [row.querySelector('.title')!.textContent, row.querySelector('.platform')!.querySelector('.language')?.textContent ?? null]))
    const first = await read()
    await list.getByRole('button', { name: second, exact: true }).click()
    await expect(list.getByRole('button', { name: second, exact: true })).toHaveAttribute('aria-current', 'page')
    return [...first, ...await read()]
  }
  const english = await bothPages('Page 2')
  expect(english.map(([, mark]) => mark), 'the first icon of a row English lacks is the engine\'s first').toEqual([
    'KO', 'KO', 'KO', 'KO', 'KO', 'KO', null, null, null, null, 'KO', 'KO', 'KO', null, null, null, null,
  ])
  await expect(list.locator('.chapter .label'), 'the second page').toHaveText(['Ch 11', 'Ch 3', 'Ch 2', 'Ch 1', 'Ch 0'])
  await expect(list.locator('.chapter').last().locator('.platform .language'), 'one prologue, numbered 0 in all eight editions, WEBTOON\'s by its English').toHaveText(['KO'])

  // Hungarian picked, in a browser that asks Hungarian alone: no edition is in it, so every row English has opens it
  await browserLanguages(page, ['hu-HU', 'hu'])
  await page.evaluate(([key, value]) => localStorage.setItem(key!, value!), [LANGUAGE_KEY, 'hu'])
  await openBook(page, OMNISCIENT_READER)
  await expect(list.getByRole('heading', { level: 2 })).toHaveText('Fejezetek', { timeout: 30_000 })
  await expect(chapter313.locator('a.open'), 'the row opens the English edition').toHaveAttribute('href', /\/webtoon:en\.2154-315$/)
  await expect(list.locator('.chapter .title'), 'every edition answered').toHaveText(english.slice(0, 12).map(([title]) => title!))
  const hungarian = await bothPages('2. oldal')
  expect(hungarian.map(([title]) => title), 'English\'s titles, and its special').toEqual(english.map(([title]) => title))
  expect(hungarian.map(([, mark]) => mark), 'English first, marked').toEqual([
    'KO', 'KO', 'KO', 'KO', 'KO', 'KO', 'EN', 'EN', 'EN', 'EN', 'KO', 'KO', 'KO', 'EN', 'EN', 'EN', 'EN',
  ])

  await browserLanguages(page, ['fr-FR', 'fr'])
  await page.evaluate(([key, value]) => localStorage.setItem(key!, value!), [LANGUAGE_KEY, 'fr'])
  await openBook(page, OMNISCIENT_READER)
  await expect(list.getByRole('heading', { level: 2 })).toHaveText('Chapitres', { timeout: 30_000 })
  await expect(list.locator('.chapter .label'), 'French\'s own special').toHaveText([
    'Chap. 319', 'Chap. 318', 'Chap. 317', 'Chap. 316', 'Chap. 315', 'Chap. 314', 'Chap. 313', 'Chap. 312', 'Spécial', 'Chap. 311', 'Chap. 308', 'Chap. 307',
  ])
  await expect(list.locator('.chapter .title').nth(8)).toHaveText('Fin de la saison 1 - Épisode spécial')
  expect(await platformsOf(chapter313), 'a French viewer\'s, WEBTOON by its French').toEqual([
    ['Lire sur WEBTOON', null], ['Lire sur Naver Webtoon en coréen', 'KO'],
  ])
  await expect.poll(() => platformsOf(list.locator('.chapter').nth(9)), 'chapter 311, which French lacks: WEBTOON by its English, marked').toEqual([
    ['Lire sur WEBTOON en anglais', 'EN'], ['Lire sur Naver Webtoon en coréen', 'KO'],
  ])
  await expect(chapter313.locator('a.open'), 'the row opens the French edition').toHaveAttribute('href', /\/webtoon:fr\.2175-315$/)
  await expect(chapter313.locator('a.open'), 'its name, the parts with no word for "and" between them').toHaveAttribute('aria-label', 'Chap. 313, Ep.313')
  await expect(chapter313.locator('.title')).toHaveText('Ep.313')
  await list.getByRole('button', { name: 'Page 2', exact: true }).click()
  await expect(list.locator('.chapter .label'), 'its prologue the others\' chapter 0').toHaveText(['Chap. 11', 'Chap. 3', 'Chap. 2', 'Chap. 1', 'Chap. 0'])

  // French picked, in a browser that asks English too: English is the viewer's as well, so it is not marked
  await browserLanguages(page, ['fr-FR', 'en-US'])
  await openBook(page, OMNISCIENT_READER)
  await expect(list.locator('.chapter .label').first()).toHaveText('Chap. 319', { timeout: 30_000 })
  await expect.poll(async () => platformsOf(list.locator('.chapter').nth(9)), 'chapter 311, which French lacks: WEBTOON by its English, unmarked').toEqual([
    ['Lire sur WEBTOON', null], ['Lire sur Naver Webtoon en coréen', 'KO'],
  ])
  await expect(chapter313.locator('a.open'), 'the row opens the French edition').toHaveAttribute('href', /\/webtoon:fr\.2175-315$/)
  expect(await platformsOf(chapter313), 'and 313 draws WEBTOON by it').toEqual([['Lire sur WEBTOON', null], ['Lire sur Naver Webtoon en coréen', 'KO']])
})

// the owner's word of 2026-12-11: "webtoon should only show once, not once per language"; the others are in the reader's
// language menu (tests/read-page.spec.ts)
test('a chapter\'s row draws each platform once, WEBTOON by the edition the row opens, on the book\'s page and in its preview, at 1440 and 390 px', async ({ page }) => {
  await servePlatforms(page)
  /** Each row's platforms, by the name its icons' tooltips start with. */
  const platformsByRow = (root: Page | Locator) => chapterList(root).locator('.chapter').evaluateAll(rows => rows.map(row =>
    [...row.querySelectorAll('a.platform')].map(icon => icon.getAttribute('title')!.replace(/ in .*|, .*/, ''))))
  for (const [width, height] of [[1440, 900], [390, 844]] as const) {
    await page.setViewportSize({ width, height })
    for (const where of ['its page', 'its preview'] as const) {
      if (where === 'its page') await openBook(page, OMNISCIENT_READER)
      else await page.goto(`${origin}/media/${OMNISCIENT_READER}`)
      const root = where === 'its page' ? page : modal(page)
      const chapter313 = chapterList(root).locator('.chapter').nth(6)
      await expect(chapter313.locator('a.open'), `${width} px, ${where}: WEBTOON answered`).toHaveAttribute('href', `/read/${OMNISCIENT_READER}/webtoon:en.2154-315`, { timeout: 30_000 })
      expect(await platformsOf(chapter313), `${width} px, ${where}: WEBTOON once, by its English, the edition the row opens`).toEqual([
        ['Read on WEBTOON', null], ['Read on Naver Webtoon in Korean', 'KO'],
      ])
      await expect(chapter313.locator('a.platform').first(), `${width} px, ${where}: its icon opens what the row does`).toHaveAttribute('href', `/read/${OMNISCIENT_READER}/webtoon:en.2154-315`)
      await expect.poll(async () => (await platformsByRow(root)).filter(names => names.length === 2).length, `${width} px, ${where}: the control, rows of both platforms`).toBeGreaterThan(3)
      expect((await platformsByRow(root)).every(names => new Set(names).size === names.length), `${width} px, ${where}: no row draws a platform twice`).toBe(true)
      expect(await overflowX(page), `${width} px, ${where}: nothing scrolls sideways`).toBe(0)
    }
  }
})

// Solo Leveling on Tapas, as recorded: its newest window all specials, its first the episodes from Episode 0. Its
// chapters open in stub's reader, in this tab, a bought one too: the owner's 1B (2026-12-12), where a chapter Tapas does
// not open shows stub's own page for it
test('a webtoon on Tapas lists its specials above its first episodes, each row and its Tapas icon opening the chapter in stub\'s reader in this tab, a bought one too, at 1440 and 390 px', async ({ page }) => {
  await servePlatforms(page)
  const tapas = READING_SITES.find(site => site.origin === 'tapas')!
  await page.route(tapas.icon!, route => route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="#ffde00"/></svg>' }))
  const special21 = `/read/${SOLO_LEVELING}/tapas:en.solo_leveling_comic-2860622`
  for (const [width, height] of [[1440, 900], [390, 844]] as const) {
    await page.setViewportSize({ width, height })
    await openBook(page, SOLO_LEVELING)
    const list = chapterList(page)
    await expect(list.locator('.chapter .label'), `${width} px`).toHaveText([...Array.from({ length: 5 }, () => 'Special'), 'Ch 19', 'Ch 4', 'Ch 3', 'Ch 2', 'Ch 1', 'Ch 0'], { timeout: 30_000 })
    await expect(list.locator('.chapter .title')).toHaveText([
      'Special Episode 21 (Series Finale)', 'Special Episode 20', 'Special Episode 6', 'Special Episode 5', 'Special Episode 2',
      'Episode 19', 'Episode 4', 'Episode 3', 'Episode 2', 'Episode 1', 'Episode 0',
    ])
    expect(await readingAsked(page), `${width} px: its series page, then its newest and first 20 rows`).toEqual([
      'https://tapas.io/series/solo-leveling-comic',
      'https://tapas.io/series/202473/episodes?page=1&sort=NEWEST&max_limit=20',
      'https://tapas.io/series/202473/episodes?page=1&sort=OLDEST&max_limit=20',
    ])
    const newest = list.locator('.chapter').first()
    await expect(newest.locator('a.open'), 'a bought chapter, in stub\'s reader').toHaveAttribute('href', special21)
    await expect(newest.locator('a.open'), 'in this tab').not.toHaveAttribute('target', /./)
    await expect(newest.locator('a.open')).toHaveAttribute('aria-label', 'Special, Special Episode 21 (Series Finale)')
    const icon = newest.locator('.platforms > a.platform')
    await expect(icon).toHaveCount(1)
    await expect(icon, 'English, the viewer\'s, so unmarked, and bought').toHaveAttribute('title', 'Read on Tapas, Premium')
    await expect(icon, 'its icon opens what the row does').toHaveAttribute('href', special21)
    await expect(icon, 'in this tab').not.toHaveAttribute('target', /./)
    await expect(icon.locator('.language')).toHaveCount(0)
    await expect(icon.locator('img'), 'AniList\'s icon for Tapas').toHaveAttribute('src', tapas.icon!)
    await newest.scrollIntoViewIfNeeded()
    await expect.poll(() => icon.locator('img').evaluate(image => (image as HTMLImageElement).naturalWidth), `${width} px: its icon`).toBe(64)
    await expect.poll(() => newest.locator('.picture img').evaluate(image => (image as HTMLImageElement).naturalWidth), `${width} px: its picture`).toBe(300)
    await expect(list.locator('.chapter').last().locator('a.open'), 'Episode 0').toHaveAttribute('href', `/read/${SOLO_LEVELING}/tapas:en.solo_leveling_comic-2095753`)
    await expect(readButton(page), 'Read opens its first episode in stub\'s reader').toHaveAttribute('href', new RegExp(`^/read/ag:\\([^/]*anilist:105398[^/]*\\)/tapas:en\\.solo_leveling_comic-2095753$`))
    expect(await overflowX(page), `${width} px: nothing scrolls sideways`).toBe(0)

    await newest.locator('a.open').click({ position: { x: 4, y: 4 } })
    await expect(page, `${width} px: the row opens the reader`).toHaveURL(`${origin}${special21}`)
    expect(page.context().pages(), `${width} px: in this tab`).toHaveLength(1)
    await expect(page.locator('.line p'), `${width} px: stub's page for a chapter Tapas does not open`).toHaveText('Tapas did not open this chapter', { timeout: 30_000 })
    await page.goBack()
    await icon.click()
    await expect(page, `${width} px: so does its icon`).toHaveURL(new RegExp(`/read/ag:\\([^/]*anilist:105398[^/]*\\)/tapas:en\\.solo_leveling_comic-2860622$`))
    expect(page.context().pages(), `${width} px: in this tab`).toHaveLength(1)
    await page.goBack()
  }
})

const NAVER = `/read/${OMNISCIENT_READER}/naver:ko.747269-`

// Omniscient Reader on Naver Webtoon, as recorded: its Korean rows join WEBTOON's by number, and its paid early rows,
// which no other edition lists yet, come above its newest free one
test('a webtoon\'s Naver Webtoon chapters join WEBTOON\'s, its icon marked KO after WEBTOON\'s for an English reader and first for a Korean one, its paid early chapters above the newest free one, at 1440 and 390 px', async ({ page }) => {
  await servePlatforms(page)
  const naver = READING_SITES.find(site => site.origin === 'naver')!
  await page.route(naver.icon!, route => route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="#00dc64"/></svg>' }))
  for (const [width, height] of [[1440, 900], [390, 844]] as const) {
    await page.setViewportSize({ width, height })
    await openBook(page, OMNISCIENT_READER)
    const list = chapterList(page)
    await expect(list.locator('.chapter .label'), `${width} px: the paid early chapters, then the newest free one`).toHaveText([
      'Ch 319', 'Ch 318', 'Ch 317', 'Ch 316', 'Ch 315', 'Ch 314', 'Ch 313', 'Ch 312', 'Special', 'Ch 311', 'Ch 308', 'Ch 307',
    ], { timeout: 30_000 })
    expect((await readingAsked(page)).filter(url => new URL(url).host === naver.host), `${width} px: its newest and first 20 rows`).toEqual(
      ['DESC', 'ASC'].map(sort => `https://comic.naver.com/api/article/list?titleId=747269&page=1&sort=${sort}`))
    const rows = list.locator('.chapter')
    const paid = rows.first()
    await expect(paid.locator('.title')).toHaveText('319. Ep.53 구원의 마왕 (1)')
    expect(await platformsOf(paid), `${width} px: on Naver Webtoon alone, in Korean, bought`).toEqual([['Read on Naver Webtoon in Korean, Premium', 'KO']])
    await expect(paid.locator('a.open')).toHaveAttribute('href', `${NAVER}321`)
    await expect(paid.locator('a.open')).not.toHaveAttribute('target', '_blank')
    await expect(paid.locator('.date'), 'free in 32 days, which is no date').toHaveCount(0)
    await expect(rows.nth(5).locator('a.open'), 'the newest free one').toHaveAttribute('href', `${NAVER}316`)
    await expect(rows.nth(5).locator('.date')).toHaveAttribute('datetime', '2026-12-08')
    const joined = rows.nth(6)
    await expect(joined.locator('.title'), 'WEBTOON\'s English first').toHaveText('(S2) Ep. 313 - Chapter 51, Colossal Story (2)')
    expect(await platformsOf(joined), `${width} px: Naver Webtoon's Korean after WEBTOON's English, each platform once`).toEqual([
      ['Read on WEBTOON', null], ['Read on Naver Webtoon in Korean', 'KO'],
    ])
    const icon = joined.locator('.platforms > a.platform').nth(1)
    await expect(icon).toHaveAttribute('href', `${NAVER}315`)
    await expect(icon.locator('img'), 'AniList\'s icon for Naver Webtoon').toHaveAttribute('src', naver.icon!)
    await joined.scrollIntoViewIfNeeded()
    await expect.poll(() => icon.locator('img').evaluate(image => (image as HTMLImageElement).naturalWidth), `${width} px: its icon`).toBe(64)
    await paid.scrollIntoViewIfNeeded()
    await expect.poll(() => paid.locator('.picture img').evaluate(image => (image as HTMLImageElement).src), `${width} px: its picture, from the host that answers any site`).toMatch(/^https:\/\/shared-comic\.pstatic\.net\/thumb\/webtoon\/747269\/321\//)
    await expect.poll(() => paid.locator('.picture img').evaluate(image => (image as HTMLImageElement).naturalWidth)).toBe(300)
    expect((await pillLook(icon.locator('.language'))).contrast, `${width} px: its mark holds AA`).toBeGreaterThanOrEqual(4.5)
    expect(await overflowX(page), `${width} px: nothing scrolls sideways`).toBe(0)

    await icon.click()
    await expect(page).toHaveURL(origin + NAVER + '315')
    expect(page.context().pages(), 'the chapter opens in this tab').toHaveLength(1)
  }

  // a reader of Korean, the page in Korean
  await browserLanguages(page, ['ko-KR', 'ko'])
  await page.evaluate(([key, value]) => localStorage.setItem(key!, value!), [LANGUAGE_KEY, 'ko'])
  await page.setViewportSize({ width: 1440, height: 900 })
  await openBook(page, OMNISCIENT_READER)
  const rows = chapterList(page).locator('.chapter')
  await expect(rows.nth(6).locator('.title'), 'Naver\'s title first').toHaveText('313. Ep.51 거대 설화 (2)', { timeout: 30_000 })
  await expect.poll(async () => (await platformsOf(rows.nth(6))).map(([, mark]) => mark), 'Naver Webtoon first, unmarked, then WEBTOON by its English').toEqual([null, 'EN'])
  await expect(rows.nth(6).locator('a.open'), 'the row opens Naver\'s chapter').toHaveAttribute('href', `${NAVER}315`)
  await expect(rows.nth(8).locator('.title'), 'Naver\'s own afterword').toHaveText('시즌1 후기 만화')
  expect(await overflowX(page)).toBe(0)
})

test('a chapter at or under the progress the viewer tracks carries the read mark under its label', async ({ page }) => {
  await servePlatforms(page)
  await page.setViewportSize({ width: 1440, height: 900 })
  await openBook(page, CHAINSAW_MAN)
  const list = chapterList(page)
  await expect(list.locator('.chapter .label')).toHaveText(CHAINSAW_NEWEST, { timeout: 30_000 })
  await expect(list.locator('.chapter .bar'), 'nothing read yet').toHaveCount(0)
  const row = titleRow(page)
  await bookRow(row)
  await row.locator('.row > .edit .more').click()
  const input = row.locator('input[name="compact-progress"]')
  await input.fill('97')
  await input.press('Enter')
  await expect(row.getByRole('status')).toHaveText('Saved to Stub')
  const marked = () => list.locator('.chapter').evaluateAll(rows => rows.map(chapter => [chapter.querySelector('.label')!.textContent, Boolean(chapter.querySelector('.bar'))]))
  await expect.poll(marked).toEqual(CHAINSAW_NEWEST.map(label => [label, Number(label.slice(3)) <= 97]))
  await expect(list.locator('.chapter').nth(7).locator('a.open')).toHaveAttribute('aria-label', 'Ch 97, 第97話 愛・ラブ・チェンソー, Read')
  await list.locator('.chapter').nth(7).scrollIntoViewIfNeeded()
  const [bar, label] = await Promise.all([list.locator('.chapter .bar').first().boundingBox(), list.locator('.chapter').nth(7).locator('.label > span').boundingBox()])
  expect(bar!.y, 'under its label').toBeGreaterThanOrEqual(label!.y + label!.height - 1)
  expect(await page.evaluate(([x, y]) => document.elementFromPoint(x!, y!)?.matches('.chapter > a.open'), [bar!.x + bar!.width / 2, bar!.y + bar!.height / 2]), 'a click on the mark opens the chapter').toBe(true)
})

// The lock, look B of the owner's pick of 2026-12-09: on each icon whose platform needs an account or a payment for that
// chapter, a small lock in a round dark badge on the icon's top corner at its end, where its language's mark is on the
// bottom one. Shonen Jump+ lets anyone read Chainsaw Man's first three chapters and the 98th and 99th, and rents every
// other one it lists for points (tests/fixtures/gigaviewer)
const CHAINSAW_LOCKED = CHAINSAW_NEWEST.map(label => !['Ch 99', 'Ch 98'].includes(label))

/** Each row of the list's page: its label, and whether its icon carries the lock. */
const lockedRows = (list: Locator) => list.locator('.chapter').evaluateAll(rows => rows.map(row => [row.querySelector('.label')!.textContent, Boolean(row.querySelector('.platform .lock'))]))

/**
 * A mark on an icon as drawn, its lock or its language's: the contrast of a lock's glyph on its fill, and the worst, over
 * every grey a picture under it may be, of the better of its fill's and its ring's contrast against that grey (a
 * colour's contrast is its luminance's, which a grey matches); its ring; whether its fill is opaque, whether it and a
 * lock's glyph are greys, and how it moves.
 */
const markLook = (mark: Locator) => mark.evaluate(element => {
  const rgba = (value: string) => {
    const [r, g, b, a = 1] = value.match(/[\d.]+/g)!.map(Number)
    return [r!, g!, b!, a]
  }
  const over = (top: number[], under: number[]) => under.map((channel, index) => index === 3 ? 1 : top[index]! * top[3]! + channel * (1 - top[3]!))
  const luminance = (rgb: number[]) => {
    const [r, g, b] = rgb.slice(0, 3).map(channel => channel / 255).map(channel => channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4)
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
  }
  const contrast = (one: number[], other: number[]) => {
    const [light, dark] = [luminance(one), luminance(other)].sort((a, b) => b - a)
    return (light! + 0.05) / (dark! + 0.05)
  }
  const style = getComputedStyle(element)
  const fill = rgba(style.backgroundColor)
  const ring = over(rgba(style.borderTopColor), fill)
  const stroke = element.querySelector('svg rect')
  const glyph = stroke ? over(rgba(getComputedStyle(stroke).stroke), fill) : undefined
  const greys = Array.from({ length: 256 }, (_, grey) => [grey, grey, grey, 1])
  const grey = (rgb: number[]) => rgb[0] === rgb[1] && rgb[1] === rgb[2]
  return {
    glyph: glyph && contrast(glyph, fill),
    edge: Math.min(...greys.map(under => Math.max(contrast(fill, under), contrast(ring, under)))),
    ring: `${style.borderTopWidth} ${style.borderTopStyle} ${style.borderTopColor}`,
    opaque: fill[3] === 1,
    greys: [fill, ring, glyph ?? fill].every(grey),
    motion: [style.animationName, style.transitionDuration],
  }
})

test('a chapter that needs an account or a payment on its platform has a lock on that icon, at its top corner at its end, holding contrast, ringed as the language\'s mark is, named in its tooltip, and none where anyone reads it, compact and normal, at 1440, 390 and 360 px', async ({ page }) => {
  test.setTimeout(180_000)
  await servePlatforms(page)
  for (const [width, height] of [[1440, 900], [390, 844], [360, 740]] as const) {
    await page.setViewportSize({ width, height })
    await openBook(page, CHAINSAW_MAN)
    const list = chapterList(page)
    await expect(list.locator('.chapter .label'), `${width} px`).toHaveText(CHAINSAW_NEWEST, { timeout: 30_000 })
    for (const [index, view] of ['compact', 'normal'].entries()) {
      await views(page).nth(index).click()
      await expect(views(page).nth(index)).toHaveAttribute('aria-pressed', 'true')
      const at = `${width} px, ${view}`
      const labels = view === 'compact' ? CHAINSAW_NEWEST : CHAINSAW_NEWEST.map(label => label.slice(3))
      expect(await lockedRows(list), `${at}: the rows Shonen Jump+ rents`).toEqual(labels.map((label, row) => [label, CHAINSAW_LOCKED[row]]))
      const icons = list.locator('.chapter .platform')
      expect(await icons.evaluateAll(links => links.map(link => [link.getAttribute('title'), link.getAttribute('aria-label')])), `${at}: what each icon needs, in its tooltip and its name`).toEqual(CHAINSAW_LOCKED.map(locked => {
        const words = locked ? 'Read on Shonen Jump+ in Japanese, Premium' : 'Read on Shonen Jump+ in Japanese'
        return [words, words]
      }))
      expect(new Set(await list.locator('.chapter .lock').evaluateAll(locks => locks.map(lock => lock.getAttribute('aria-hidden')))), `${at}: hidden from a screen reader, which the icon's name tells`).toEqual(new Set(['true']))
      for (const chapter of await list.locator('.chapter').filter({ has: page.locator('.lock') }).all()) {
        await chapter.scrollIntoViewIfNeeded()
        const [row, title, icon, lock, language] = await Promise.all([chapter, chapter.locator('.title'), chapter.locator('.platform'), chapter.locator('.lock'), chapter.locator('.platform .language')].map(part => part.boundingBox()))
        const name = `${at}, ${await chapter.locator('.label').textContent()}`
        const middle = icon!.y + icon!.height / 2
        expect(lock!.y + lock!.height, `${name}: on the icon's top corner`).toBeLessThanOrEqual(middle)
        expect(lock!.x + lock!.width, `${name}: at its end, the right`).toBeGreaterThan(icon!.x + icon!.width)
        expect(lock!.y + lock!.height, `${name}: above the language's mark`).toBeLessThanOrEqual(language!.y)
        expect(language!.y, `${name}: the language's mark on the bottom one`).toBeGreaterThanOrEqual(middle)
        expect([lock!.x >= row!.x, lock!.x + lock!.width <= row!.x + row!.width, lock!.y >= row!.y], `${name}: inside its row`).toEqual([true, true, true])
        if (width < 768) expect(lock!.y, `${name}: under the title, the icons' line on a phone`).toBeGreaterThanOrEqual(title!.y + title!.height - 0.5)
      }
      const [look, mark] = await Promise.all([markLook(list.locator('.chapter .lock').first()), markLook(list.locator('.chapter .platform .language').first())])
      expect(look.glyph, `${at}: its lock on its fill`).toBeGreaterThanOrEqual(4.5)
      for (const [name, measured] of [['the lock', look], ['the language\'s mark', mark]] as const) {
        expect(measured.edge, `${at}: ${name}'s fill or its ring holds 3 to 1 against any icon under it`).toBeGreaterThanOrEqual(3)
        expect([measured.opaque, measured.greys], `${at}: ${name}, an opaque fill, no colour of its own`).toEqual([true, true])
        expect(measured.motion, `${at}: ${name}, no motion`).toEqual(['none', '0s'])
      }
      expect(mark.ring, `${at}: the language's mark in the lock's ring`).toBe(look.ring)
      expect(await overflowX(page), `${at}: nothing scrolls sideways`).toBe(0)
    }
    await views(page).first().click()
    await list.getByRole('button', { name: 'Page 2' }).click()
    expect(await lockedRows(list), `${width} px: the first chapters, from the first window`).toEqual([['Ch 4', true], ['Ch 3', false], ['Ch 2', false], ['Ch 1', false]])
  }
})

test('a click on an icon\'s lock opens the chapter inside Stub in this tab by default, at 1440 and 390 px', async ({ page }) => {
  await servePlatforms(page)
  for (const [width, height] of [[1440, 900], [390, 844]] as const) {
    await page.setViewportSize({ width, height })
    await openBook(page, CHAINSAW_MAN)
    const newest = chapterList(page).locator('.chapter').first()
    await expect(newest.locator('.label')).toHaveText('Ch 232', { timeout: 30_000 })
    await newest.scrollIntoViewIfNeeded()
    const lock = (await newest.locator('.lock').boundingBox())!
    const [x, y] = [lock.x + lock.width / 2, lock.y + lock.height / 2]
    expect(await page.evaluate(([x, y]) => document.elementFromPoint(x!, y!)?.closest('a')?.matches('a.platform'), [x, y]), `${width} px: the icon's link is under the lock, over the row's`).toBe(true)
    await expect(newest.locator('a.platform')).not.toHaveAttribute('target', /./)
    await expect(newest.locator('a.open')).not.toHaveAttribute('target', /./)
    await page.mouse.click(x, y)
    await expect(page).toHaveURL(origin + CHAPTER_232)
    expect(page.context().pages()).toHaveLength(1)
  }
})

/**
 * A row's icons: each line of them, top to bottom, its top and its bottom; and the room between two lines that the box
 * laying them out leaves, the platforms' own, or on a phone the row's details', whose lines they join.
 */
const iconLines = (row: Locator) => row.locator('.platform').evaluateAll(icons => {
  let box = icons[0]!.parentElement!
  while (getComputedStyle(box).display === 'contents') box = box.parentElement!
  return {
    lines: [...new Map(icons.map(icon => {
      const { top, bottom } = icon.getBoundingClientRect()
      return [Math.round(top), [top, bottom]] as const
    })).values()].sort(([a], [b]) => a! - b!),
    gap: Number.parseFloat(getComputedStyle(box).rowGap),
  }
})

// Omniscient Reader's recorded rows wrap their icons on a phone and at 1024 px, and at 1440 px none does, where the room
// its rule leaves is read alone
test('two lines of a row\'s icons hold a lock clear of the language\'s mark over it, and on a phone the title\'s last line clear of a lock, compact and normal, at 360, 390, 1024 and 1440 px', async ({ page }) => {
  test.setTimeout(180_000)
  await servePlatforms(page)
  for (const [width, height] of [[360, 740], [390, 844], [1024, 768], [1440, 900]] as const) {
    await page.setViewportSize({ width, height })
    const list = chapterList(page)
    // Chainsaw Man's newest row, whose one icon carries a lock and a language's mark: how far the two reach past it
    await openBook(page, CHAINSAW_MAN)
    await expect(list.locator('.chapter .label').first(), `${width} px`).toHaveText('Ch 232', { timeout: 30_000 })
    const reach = new Map<string, number>()
    for (const [index, view] of ['compact', 'normal'].entries()) {
      await views(page).nth(index).click()
      await expect(views(page).nth(index)).toHaveAttribute('aria-pressed', 'true')
      const at = `${width} px, ${view}`
      const locked = list.locator('.chapter').first()
      await locked.scrollIntoViewIfNeeded()
      const [title, icon, lock, mark] = await Promise.all(['.title', '.platform', '.lock', '.platform .language'].map(part => locked.locator(part).boundingBox()))
      const [rise, hang] = [icon!.y - lock!.y, mark!.y + mark!.height - (icon!.y + icon!.height)]
      expect([rise > 0, hang > 0], `${at}: the control, a lock over its icon and a mark under it`).toEqual([true, true])
      reach.set(view, rise + hang)
      if (width < 768) expect(icon!.y - (title!.y + title!.height), `${at}: the title's last line as far over the icons as a line of icons, so the lock keeps clear of it`).toBeGreaterThanOrEqual(rise + hang)
    }
    // Omniscient Reader's newest joined row, under Naver Webtoon's paid early chapters and its newest free one
    await openBook(page, OMNISCIENT_READER)
    const joined = list.locator('.chapter').nth(6)
    await expect(joined.locator('.label'), `${width} px`).toHaveText(/313/, { timeout: 30_000 })
    await expect(joined.locator('a.open'), `${width} px: WEBTOON answered`).toHaveAttribute('href', /\/webtoon:en\.2154-315$/)
    await expect(joined.locator('.platform'), `${width} px: its two platforms, each once`).toHaveCount(2)
    // its two icons on two lines, as a row of more platforms wraps them, which no recorded book lists
    if (width < 1440) await joined.locator('.details').evaluate(details => { details.style.width = '6rem' })
    for (const [index, view] of ['compact', 'normal'].entries()) {
      await views(page).nth(index).click()
      await expect(views(page).nth(index)).toHaveAttribute('aria-pressed', 'true')
      const at = `${width} px, ${view}`
      const rows = await Promise.all((await list.locator('.chapter').all()).map(iconLines))
      if (width < 1440) expect(rows.filter(({ lines }) => lines.length > 1).length, `${at}: the control, the row whose icons wrap`).toBeGreaterThan(0)
      for (const { lines, gap } of rows) {
        expect(gap, `${at}: the room the rule leaves between two lines of icons`).toBeGreaterThanOrEqual(reach.get(view)!)
        for (const [line, [top]] of lines.entries()) {
          if (line) expect(top! - lines[line - 1]![1]!, `${at}: the room between two lines of icons`).toBeGreaterThanOrEqual(reach.get(view)!)
        }
      }
      expect(await overflowX(page), `${at}: nothing scrolls sideways`).toBe(0)
    }
    await views(page).first().click()
  }
})

test('right to left, the lock mirrors with the language\'s mark, on the icon\'s top corner at its end, its left, its words in Arabic, nothing sideways, at 1440 and 390 px', async ({ page }) => {
  await servePlatforms(page)
  // a reader of Arabic alone, so Shonen Jump+'s Japanese carries its mark
  await browserLanguages(page, ['ar'])
  await page.addInitScript(([key, value]) => localStorage.setItem(key!, value!), [LANGUAGE_KEY, 'ar'])
  for (const [width, height] of [[1440, 900], [390, 844]] as const) {
    await page.setViewportSize({ width, height })
    await openBook(page, CHAINSAW_MAN)
    const newest = chapterList(page).locator('.chapter').first()
    await expect(newest.locator('.lock'), `${width} px`).toHaveCount(1, { timeout: 30_000 })
    expect(await page.evaluate(() => document.documentElement.dir)).toBe('rtl')
    await newest.scrollIntoViewIfNeeded()
    const [icon, lock, language] = await Promise.all(['.platform', '.lock', '.platform .language'].map(part => newest.locator(part).boundingBox()))
    expect(lock!.x, `${width} px: the lock at the icon's end, its left`).toBeLessThan(icon!.x)
    expect(language!.x, `${width} px: as the language's mark is`).toBeLessThan(icon!.x)
    expect(lock!.y + lock!.height, `${width} px: the lock on the top corner, the mark on the bottom one`).toBeLessThanOrEqual(language!.y)
    await expect(newest.locator('.platform'), `${width} px: what it needs, after where it opens`).toHaveAttribute('title', /^اقرأ على .*Shonen Jump\+.*, مميز$/)
    expect(await overflowX(page), `${width} px: nothing scrolls sideways`).toBe(0)
  }
})

// Omniscient Reader's paid early chapters on Naver Webtoon, 315 to 319, which no other edition lists yet, and its newest
// free one, 314 (tests/fixtures/naver)
test('Naver Webtoon\'s paid early chapters carry the lock, their tooltip ending with Premium, and its newest free one none, for a reader of English, at 1440 and 390 px', async ({ page }) => {
  await servePlatforms(page)
  const labels = ['Ch 319', 'Ch 318', 'Ch 317', 'Ch 316', 'Ch 315', 'Ch 314', 'Ch 313', 'Ch 312', 'Special', 'Ch 311', 'Ch 308', 'Ch 307']
  for (const [width, height] of [[1440, 900], [390, 844]] as const) {
    await page.setViewportSize({ width, height })
    await openBook(page, OMNISCIENT_READER)
    const list = chapterList(page)
    await expect(list.locator('.chapter .label'), `${width} px`).toHaveText(labels, { timeout: 30_000 })
    await expect(list.locator('.chapter').nth(6).locator('a.open'), `${width} px: WEBTOON answered`).toHaveAttribute('href', /\/webtoon:en\.2154-315$/)
    await expect(list.locator('.chapter').nth(6).locator('.platform'), `${width} px: each platform once`).toHaveCount(2)
    expect(await lockedRows(list), `${width} px: the paid early chapters alone`).toEqual(labels.map((label, row) => [label, row < 5]))
    expect(await list.locator('.chapter').evaluateAll(rows => rows.slice(0, 6).map(row => row.querySelector('a.platform')!.getAttribute('title'))), `${width} px: what each needs, on Naver Webtoon alone`).toEqual([
      ...Array.from({ length: 5 }, () => 'Read on Naver Webtoon in Korean, Premium'), 'Read on Naver Webtoon in Korean',
    ])
  }
})

// Solo Leveling on Tapas (tests/fixtures/tapas): its specials 6 to 21 bought, its specials 2 to 5 and its episodes from 4
// on bought or read by an account after a wait, its episodes 0 to 3 free
test('Tapas\'s chapters read after a wait carry the lock and Account, its bought ones the lock and Premium, and its free ones none, at 1440 and 390 px', async ({ page }) => {
  await servePlatforms(page)
  const labels = [...Array.from({ length: 5 }, () => 'Special'), 'Ch 19', 'Ch 4', 'Ch 3', 'Ch 2', 'Ch 1', 'Ch 0']
  const needs = ['Premium', 'Premium', 'Premium', 'Account', 'Account', 'Account', 'Account', '', '', '', '']
  for (const [width, height] of [[1440, 900], [390, 844]] as const) {
    await page.setViewportSize({ width, height })
    await openBook(page, SOLO_LEVELING)
    const list = chapterList(page)
    await expect(list.locator('.chapter .label'), `${width} px`).toHaveText(labels, { timeout: 30_000 })
    expect(await lockedRows(list), `${width} px: every chapter that needs something`).toEqual(labels.map((label, row) => [label, Boolean(needs[row])]))
    expect(await list.locator('.chapter .platform').evaluateAll(links => links.map(link => link.getAttribute('title'))), `${width} px: what each needs`).toEqual(
      needs.map(need => need ? `Read on Tapas, ${need}` : 'Read on Tapas'))
  }
})

// Chainsaw Man is listed in two parts. Chapter 98 starts the second.
const FIRST_CHAPTER = 'jumpplus:ja.e10834108156650024834-10834108156650024834'
const CHAPTER_1 = `${BOOK_READER}/${FIRST_CHAPTER}`
const CHAPTER_98 = `${BOOK_READER}/jumpplus:ja.e3270375685341574016-3270375685341574016`
const CHAPTER_4 = `${BOOK_READER}/jumpplus:ja.e10834108156650024834-10834108156724300654`
const ON_JUMP_PLUS = 'Read on Shonen Jump+'
const ON_MANGA_PLUS = 'Read on MANGA Plus'
/** A browser that asks Japanese after English, whose reader reads Shonen Jump+'s chapters. */
const ALSO_JAPANESE = ['en-US', 'ja']
/** The book's big button on its page, or in its preview. */
const readButton = (root: Page | Locator) => root.locator('.actions a.play.read')

/**
 * Chainsaw Man's big button, once its chapters are listed, reads `label` and opens `href`, named in its tooltip `tip`, on
 * its page and in its preview, at 1440 and 390 px, inside the screen, its text at AA, nothing scrolling sideways.
 */
const expectRead = async (page: Page, label: string, href: string, tip: string) => {
  for (const [width, height] of [[1440, 900], [390, 844]] as const) {
    await page.setViewportSize({ width, height })
    for (const where of ['its page', 'its preview'] as const) {
      if (where === 'its page') await openBook(page, CHAINSAW_MAN)
      else await page.goto(`${origin}/media/${CHAINSAW_MAN}`)
      const root = where === 'its page' ? page : modal(page)
      const read = readButton(root)
      const at = `${label}, ${where} at ${width} px`
      await expect(chapterList(root).locator('.chapter .label').first(), `${at}: its chapters listed`).toHaveText('Ch 232', { timeout: 30_000 })
      await expect(read, at).toHaveAttribute('href', href)
      await expect(read, at).toHaveText(label)
      await expect(read, `${at}: where it opens, in its tooltip`).toHaveAttribute('title', tip)
      await expect(read, `${at}: in this tab by default`).not.toHaveAttribute('target', /./)
      const box = (await read.boundingBox())!
      expect(box.x + box.width, `${at}: inside the screen`).toBeLessThanOrEqual(width)
      expect((await pillLook(read)).contrast, `${at}: its text holds AA`).toBeGreaterThanOrEqual(4.5)
      expect(await overflowX(page), `${at}: nothing scrolls sideways`).toBe(0)
    }
  }
}

const expectOpens = async (page: Page, href: string, message: string) => {
  await readButton(page).click()
  await expect(page, message).toHaveURL(origin + href)
  expect(page.context().pages(), message).toHaveLength(1)
  await page.goBack()
  await expect(heading(page)).toHaveText('Chainsaw Man')
}

test('the English preview opens the book in Stub, with a new tab only on request', async ({ page }) => {
  await servePlatforms(page)
  await page.goto(`${origin}/media/${CHAINSAW_MAN}`)
  const read = readButton(modal(page))
  await expect(read).toHaveAttribute('href', BOOK_READER, { timeout: 30_000 })
  await expect(read).not.toHaveAttribute('target', /./)
  await read.click()
  await expect(page).toHaveURL(origin + BOOK_READER)
  expect(page.context().pages()).toHaveLength(1)
  await openChaptersInNewTab(page)
  await page.goto(`${origin}/media/${CHAINSAW_MAN}`)
  await expect(read).toHaveAttribute('href', BOOK_READER, { timeout: 30_000 })
  await expect(read).toHaveAttribute('target', '_blank')
  const [tab] = await Promise.all([page.context().waitForEvent('page'), read.click()])
  await expect(tab).toHaveURL(origin + BOOK_READER)
  await tab.close()
  await expect(modal(page)).toBeVisible()
})

/** Sets the chapters read to `progress` through the tracking row of the book's page on `at`, and waits for it to be kept. */
const readTo = async (page: Page, uri: string, progress: number, at = origin) => {
  await openBook(page, uri, at)
  const row = titleRow(page)
  await bookRow(row)
  await row.locator('.row > .edit .more').click()
  await row.locator('input[name="compact-progress"]').fill(String(progress))
  await row.locator('input[name="compact-progress"]').press('Enter')
  await expect(row.getByRole('status')).toHaveText('Saved to Stub')
  await openBook(page, uri, at)
  await expect(titleRow(page).locator('input[name="compact-progress"]'), `${progress}, kept`).toHaveValue(String(progress), { timeout: 30_000 })
}

test('a manga\'s Read opens its first chapter, Continue at chapter 97 the 98th and Reread the first, inside Stub, marking nothing read, for a reader of Japanese too, on its page and in its preview, at 1440 and 390 px', async ({ page }) => {
  test.setTimeout(300_000)
  await servePlatforms(page)
  await browserLanguages(page, ALSO_JAPANESE)
  const list = chapterList(page)
  const marked = () => list.locator('.chapter').evaluateAll(rows => rows.flatMap(row => row.querySelector('.bar') ? [row.querySelector('.label')!.textContent] : []))

  await expectRead(page, 'Read', CHAPTER_1, ON_JUMP_PLUS)
  await page.setViewportSize({ width: 1440, height: 900 })
  await openBook(page, CHAINSAW_MAN)
  await expect(readButton(page)).toHaveAttribute('href', CHAPTER_1, { timeout: 30_000 })
  await expectOpens(page, CHAPTER_1, 'Read opens its first chapter in Stub')
  await expect(list.locator('.chapter .label')).toHaveText(CHAINSAW_NEWEST)
  expect(await marked(), 'opening it marks nothing read').toEqual([])

  const row = titleRow(page)
  await bookRow(row)
  await row.locator('.row > .edit .more').click()
  const input = row.locator('input[name="compact-progress"]')
  await input.fill('97')
  await input.press('Enter')
  await expect(row.getByRole('status')).toHaveText('Saved to Stub')
  await expect(readButton(page), 'as the tracking changes').toHaveText('Continue')
  // Back reopened the title's full aggregate address, including the handles learned on the first visit.
  const restoredBook = new URL(page.url()).pathname.split('/')[2]!
  expect(restoredBook).toContain('anilist:105778')
  await expect(readButton(page)).toHaveAttribute('href', CHAPTER_98.replace(CHAINSAW_MAN, restoredBook))
  await expectRead(page, 'Continue', CHAPTER_98, ON_JUMP_PLUS)
  await page.setViewportSize({ width: 1440, height: 900 })
  await openBook(page, CHAINSAW_MAN)
  await expect(readButton(page)).toHaveAttribute('href', CHAPTER_98, { timeout: 30_000 })
  await expectOpens(page, CHAPTER_98, 'Continue opens chapter 98 in Stub')
  await expect(titleRow(page).locator('input[name="compact-progress"]'), 'opening it marks nothing read').toHaveValue('97')
  expect(await marked(), 'nor marks chapter 98').toEqual(['Ch 97', 'Ch 96', 'Ch 50', 'Ch 49', 'Ch 48'])

  await titleRow(page).locator('select[name="compact-status"]').selectOption('COMPLETED')
  await expect(titleRow(page).getByRole('status')).toHaveText('Saved to Stub')
  await expect(readButton(page), 'as the tracking changes').toHaveText('Reread')
  await expectRead(page, 'Reread', CHAPTER_1, ON_JUMP_PLUS)

  // the control: an anime's Play, by the same rules, still opens its episode in stub
  await page.goto(`${origin}/title/${SPEC_RATED}`)
  await expect(page.locator('.actions a.play')).toHaveText('Play', { timeout: 30_000 })
  await expect(page.locator('.actions a.play')).toHaveAttribute('href', /^\/watch\//)
  await expect(page.locator('.actions a.play')).not.toHaveAttribute('target', /./)
})

test('for a reader of Japanese, Continue at chapter 3 opens the rented 4th, its tooltip saying so as its row\'s icon does, where Read opens the first as before, on its page and in its preview, at 1440 and 390 px', async ({ page }) => {
  test.setTimeout(300_000)
  await servePlatforms(page)
  await browserLanguages(page, ALSO_JAPANESE)
  await expectRead(page, 'Read', CHAPTER_1, ON_JUMP_PLUS)
  await page.setViewportSize({ width: 1440, height: 900 })
  await readTo(page, CHAINSAW_MAN, 3)
  await expectRead(page, 'Continue', CHAPTER_4, `${ON_JUMP_PLUS}, Premium`)
  await openBook(page, CHAINSAW_MAN)
  const list = chapterList(page)
  await expect(list.locator('.chapter .label').first()).toHaveText('Ch 232', { timeout: 30_000 })
  await list.getByRole('button', { name: 'Page 2' }).click()
  await expect(list.locator(`.chapter a.platform[href="${CHAPTER_4}"]`), 'as its row\'s icon says').toHaveAttribute('title', `${ON_JUMP_PLUS}, Premium`)
})

// Omniscient Reader's 315th is on Naver Webtoon alone, paid until it is free, and its 314th free (tests/fixtures/naver)
test('for a reader of Korean, Omniscient Reader\'s Continue at chapter 314 opens Naver Webtoon\'s paid early 315th, its tooltip saying so as its row\'s icon does, on its page and in its preview', async ({ page }) => {
  test.setTimeout(180_000)
  await servePlatforms(page)
  await page.setViewportSize({ width: 1440, height: 900 })
  await readTo(page, OMNISCIENT_READER, 314)
  await browserLanguages(page, ['ko-KR', 'ko'])
  await page.evaluate(([key, value]) => localStorage.setItem(key!, value!), [LANGUAGE_KEY, 'ko'])
  for (const where of ['its page', 'its preview'] as const) {
    if (where === 'its page') await openBook(page, OMNISCIENT_READER)
    else await page.goto(`${origin}/media/${OMNISCIENT_READER}`)
    const root = where === 'its page' ? page : modal(page)
    const read = readButton(root)
    await expect(read, where).toHaveAttribute('href', `${NAVER}317`, { timeout: 30_000 })
    await expect(read, where).toHaveText('이어 읽기')
    await expect(read, `${where}: where it opens, and that it is paid, in its tooltip`).toHaveAttribute('title', 'Naver Webtoon에서 읽기, 프리미엄')
    const icon = chapterList(root).locator(`.chapter a.platform[href="${NAVER}317"]`)
    await expect(icon, `${where}: as its row's icon says`).toHaveAttribute('title', 'Naver Webtoon에서 읽기, 프리미엄')
    await expect(icon.locator('.lock')).toHaveCount(1)
    const free = chapterList(root).locator(`.chapter a.platform[href="${NAVER}316"]`)
    await expect(free, `${where}: the control, the free 314th`).toHaveAttribute('title', 'Naver Webtoon에서 읽기')
    await expect(free.locator('.lock')).toHaveCount(0)
  }
})

test('for a reader of English alone, a manga\'s Read, Continue at chapter 97 and Reread open its English reader, as its chapters are in Japanese, on its page and in its preview, at 1440 and 390 px', async ({ page }) => {
  test.setTimeout(300_000)
  await servePlatforms(page)
  await expectRead(page, 'Read', BOOK_READER, ON_MANGA_PLUS)
  await page.setViewportSize({ width: 1440, height: 900 })
  await readTo(page, CHAINSAW_MAN, 97)
  await expectRead(page, 'Continue', BOOK_READER, ON_MANGA_PLUS)
  await page.setViewportSize({ width: 1440, height: 900 })
  await openBook(page, CHAINSAW_MAN)
  await titleRow(page).locator('select[name="compact-status"]').selectOption('COMPLETED')
  await expect(titleRow(page).getByRole('status')).toHaveText('Saved to Stub')
  await expectRead(page, 'Reread', BOOK_READER, ON_MANGA_PLUS)
})

test('where Read names no chapter it keeps the tracking\'s word and opens the reader: Continue where the list skips the next chapter, and once caught up', async ({ page }) => {
  test.setTimeout(300_000)
  await servePlatforms(page)
  await browserLanguages(page, ALSO_JAPANESE)
  await page.setViewportSize({ width: 1440, height: 900 })
  await openBook(page, CHAINSAW_MAN)
  await expect(readButton(page), 'the control: the first chapter, before any is read').toHaveAttribute('href', CHAPTER_1, { timeout: 30_000 })
  // the list's pages leave 51 to 95 out, and 232 is its newest
  for (const progress of [50, 232]) {
    await page.setViewportSize({ width: 1440, height: 900 })
    await readTo(page, CHAINSAW_MAN, progress)
    await expectRead(page, 'Continue', BOOK_READER, ON_MANGA_PLUS)
  }
})

test('where Read opens a chapter, it opens the page that chapter\'s row opens: a reader of French and English on Omniscient Reader, on its page and in its preview', async ({ page }) => {
  await servePlatforms(page)
  await browserLanguages(page, ['fr-FR', 'en-US'])
  await page.addInitScript(([key, value]) => localStorage.setItem(key!, value!), [LANGUAGE_KEY, 'fr'])
  await page.setViewportSize({ width: 1440, height: 900 })
  for (const where of ['its page', 'its preview'] as const) {
    if (where === 'its page') await openBook(page, OMNISCIENT_READER)
    else await page.goto(`${origin}/media/${OMNISCIENT_READER}`)
    const root = where === 'its page' ? page : modal(page)
    // past Naver Webtoon's newest chapters, on the list's second page
    await chapterList(root).getByRole('button', { name: 'Page 2', exact: true }).click({ timeout: 30_000 })
    const first = chapterList(root).locator('.chapter').last()
    await expect(first.locator('.label'), `${where}: its first chapter, the prologue`).toHaveText('Chap. 0', { timeout: 30_000 })
    // Naver Webtoon's list answers before WEBTOON's, so the row opens Naver's chapter until the French edition is in
    await expect(first.locator('a.open'), `${where}: the row opens the French edition, in stub's reader`).toHaveAttribute('href', /^\/read\/ag:\([^/]+\)\/webtoon:fr\.2175-\d+$/, { timeout: 30_000 })
    const href = await first.locator('a.open').getAttribute('href')
    // the rows and the count known, the button names the chapter the book's own reader address would open, the row's
    await expect(readButton(root), where).toHaveAttribute('href', href!)
    await expect(readButton(root), where).toHaveText('Lire')
    await expect(readButton(root), `${where}: where it opens, in its tooltip`).toHaveAttribute('title', 'Lire sur WEBTOON')
    await readButton(root).click()
    await expect(page, `${where}: the row's chapter`).toHaveURL(`${origin}${href}`, { timeout: 30_000 })
  }
})

test('anime.fkn.app opens the Stub reader from both a book page and its preview', async ({ page }) => {
  test.setTimeout(180_000)
  const anime = siteOrigin('anime')
  const stub = siteOrigin('stub')
  await page.route(url => url.origin === anime || url.origin === stub, route => route.continue())
  await servePlatforms(page)
  await browserLanguages(page, ALSO_JAPANESE)
  await page.setViewportSize({ width: 1440, height: 900 })
  await readTo(page, CHAINSAW_MAN, 97, anime)
  for (const where of ['its page', 'its preview'] as const) {
    if (where === 'its page') await openBook(page, CHAINSAW_MAN, anime)
    else await page.goto(`${anime}/media/${CHAINSAW_MAN}`)
    const root = where === 'its page' ? page : modal(page)
    await expect(root.locator('.tracking-compact input[name="compact-progress"]'), `${where}: the control, the tracking answered`).toHaveValue('97', { timeout: 30_000 })
    await expect(readButton(root), where).toHaveText('Continue')
    await expect(readButton(root), where).toHaveAttribute('href', stub + BOOK_READER)
    await expect(readButton(root), where).not.toHaveAttribute('target', /./)
    await expect(readButton(root), `${where}: where it opens, in its tooltip`).toHaveAttribute('title', ON_MANGA_PLUS)
    await readButton(root).click()
    await expect(page).toHaveURL(stub + BOOK_READER)
    expect(page.context().pages()).toHaveLength(1)
  }
})

/** Every label, size and address the big button had at each change of the page, from its first draw. */
const watchReadButtons = (page: Page) => page.addInitScript(() => {
  const seen: [string, number, number, string][] = []
  Object.assign(window, { readButtonsSeen: seen })
  new MutationObserver(() => {
    const read = document.querySelector('.modal .actions a.play.read, .body > .actions a.play.read')
    if (!read) return
    const { width, height } = read.getBoundingClientRect()
    const at: [string, number, number, string] = [read.textContent ?? '', width, height, read.getAttribute('href') ?? '']
    if (seen.at(-1)?.join() !== at.join()) seen.push(at)
  }).observe(document, { subtree: true, childList: true, attributes: true, characterData: true })
})

test('a manga\'s Read keeps its label and its size as its chapters answer after it is drawn, only where it opens changing, on its page and in its preview, at 1440 and 390 px', async ({ page }) => {
  test.setTimeout(180_000)
  await servePlatforms(page)
  await browserLanguages(page, ALSO_JAPANESE)
  await watchReadButtons(page)
  for (const [width, height] of [[1440, 900], [390, 844]] as const) {
    await page.setViewportSize({ width, height })
    for (const [where, open] of [['its page', `${origin}/title/${CHAINSAW_MAN}`], ['its preview', `${origin}/media/${CHAINSAW_MAN}`]] as const) {
      await page.goto(open)
      await expect(readButton(where === 'its page' ? page : modal(page))).toHaveAttribute('href', CHAPTER_1, { timeout: 30_000 })
      const seen = await page.evaluate(() => (window as unknown as { readButtonsSeen: [string, number, number, string][] }).readButtonsSeen)
      const at = `${where} at ${width} px`
      expect(seen.map(([, , , href]) => href).filter((href, index, hrefs) => href !== hrefs[index - 1]), `${at}: drawn to its reader, then to the chapter once the list answered`).toEqual([BOOK_READER, CHAPTER_1])
      expect(new Set(seen.map(([label, buttonWidth, buttonHeight]) => `${label} ${buttonWidth} ${buttonHeight}`)).size, `${at}: one label and one size throughout`).toBe(1)
    }
  }
})

test('right to left, Read opens the first chapter for a reader of Japanese too, and the Arabic reader for a reader of Arabic alone, its icon at its start, its tooltip in Arabic, inside the screen and ringed by the keyboard, on the page and in the preview, at 1440 and 390 px', async ({ page }) => {
  test.setTimeout(180_000)
  await servePlatforms(page)
  await browserLanguages(page, ['ar', 'ja'])
  await page.addInitScript(([key, value]) => localStorage.setItem(key!, value!), [LANGUAGE_KEY, 'ar'])
  // the home's banner under the preview held on the season's first anime: Chainsaw Man in it would claim the Shonen Jump+
  // chapters this copy of it links, and the copy would list none
  await page.addInitScript(() => { Math.random = () => 0 })
  for (const [width, height] of [[1440, 900], [390, 844]] as const) {
    await page.setViewportSize({ width, height })
    for (const where of ['its page', 'its preview'] as const) {
      if (where === 'its page') await openBook(page, SPEC_LONG_READER)
      else await page.goto(`${origin}/media/${SPEC_LONG_READER}`)
      const read = readButton(where === 'its page' ? page : modal(page))
      const at = `${where} at ${width} px`
      await expect(read, at).toHaveAttribute('href', `/read/${SPEC_LONG_READER}/${FIRST_CHAPTER}`, { timeout: 30_000 })
      expect(await page.evaluate(() => document.documentElement.dir)).toBe('rtl')
      await expect(read, at).toHaveText('اقرأ')
      await expect(read, `${at}: the platform in Arabic`).toHaveAttribute('title', 'اقرأ على \u2068Shonen Jump+\u2069')
      const [button, icon] = await Promise.all([read.boundingBox(), read.locator('svg').boundingBox()])
      expect(button!.x + button!.width - (icon!.x + icon!.width), `${at}: the icon at its start, the right`).toBeLessThan(icon!.x - button!.x)
      expect(button!.x, `${at}: inside the screen`).toBeGreaterThanOrEqual(0)
      expect(button!.x + button!.width, `${at}: inside the screen`).toBeLessThanOrEqual(width)
      await read.focus()
      await page.keyboard.press('Shift+Tab')
      await page.keyboard.press('Tab')
      const ring = await read.evaluate(element => [element === document.activeElement, element.matches(':focus-visible'), getComputedStyle(element).outlineStyle, getComputedStyle(element).outlineWidth])
      expect(ring, `${at}: its keyboard ring`).toEqual([true, true, 'solid', '2px'])
      expect(await overflowX(page), `${at}: nothing scrolls sideways`).toBe(0)
    }
  }

  await browserLanguages(page, ['ar'])
  await page.setViewportSize({ width: 1440, height: 900 })
  for (const where of ['its page', 'its preview'] as const) {
    if (where === 'its page') await openBook(page, SPEC_LONG_READER)
    else await page.goto(`${origin}/media/${SPEC_LONG_READER}`)
    const root = where === 'its page' ? page : modal(page)
    await expect(chapterList(root).locator('.chapter').first(), `${where}, Arabic alone: its chapters listed`).toBeVisible({ timeout: 30_000 })
    await expect(readButton(root), `${where}, Arabic alone`).toHaveAttribute('href', `/read/${SPEC_LONG_READER}`)
    await expect(readButton(root)).toHaveText('اقرأ')
    await expect(readButton(root), `${where}, Arabic alone: its reader, in its tooltip`).toHaveAttribute('title', 'اقرأ على \u2068MANGA Plus by SHUEISHA Global Reading Service\u2069')
  }
})

test('the heading\'s control draws normal rows and back, by keyboard too, kept over a reload, with no motion, at 1440 and 390 px', async ({ page }) => {
  await servePlatforms(page)
  for (const [width, height] of [[1440, 900], [390, 844]] as const) {
    await page.setViewportSize({ width, height })
    await openBook(page, OMNISCIENT_READER)
    const list = chapterList(page)
    await expect(list.locator('.chapter .label').first()).toHaveText('Ch 319', { timeout: 30_000 })
    expect(await views(page).evaluateAll(buttons => buttons.map(button => [button.getAttribute('aria-label'), button.getAttribute('aria-pressed')])), `${width} px: compact first`).toEqual([['Compact', 'true'], ['Normal', 'false']])
    const compactPicture = (await list.locator('.chapter .picture').first().boundingBox())!.height

    const normal = views(page).nth(1)
    await normal.focus()
    const ring = await normal.evaluate(button => [button.matches(':focus-visible'), getComputedStyle(button).outlineStyle, getComputedStyle(button).outlineWidth])
    expect(ring, `${width} px: its focus ring`).toEqual([true, 'solid', '2px'])
    await page.keyboard.press('Enter')
    await expect(normal).toHaveAttribute('aria-pressed', 'true')
    await expect(views(page).first()).toHaveAttribute('aria-pressed', 'false')
    await expect(list.locator('.chapter .label').first(), `${width} px: the number alone`).toHaveText('319')
    expect((await list.locator('.chapter .picture').first().boundingBox())!.height, `${width} px: a larger picture`).toBeGreaterThan(compactPicture)
    expect(await list.locator('.chapter').first().evaluate(row => [getComputedStyle(row).transitionDuration, getComputedStyle(row.ownerDocument.querySelector('[data-chapters] .views > button')!).transitionDuration]), 'no motion').toEqual(['0s', '0s'])
    expect(await overflowX(page), `${width} px, normal: nothing scrolls sideways`).toBe(0)

    await page.reload()
    await expect(list.locator('.chapter .label').first(), `${width} px: kept over a reload`).toHaveText('319', { timeout: 30_000 })
    await expect(views(page).nth(1)).toHaveAttribute('aria-pressed', 'true')
    await views(page).first().focus()
    await page.keyboard.press('Space')
    await expect(list.locator('.chapter .label').first(), `${width} px: back to compact`).toHaveText('Ch 319')
  }
})

test('right to left, the chapter rows mirror: the label at the start, the language mark at the icon\'s end, nothing sideways, at 1440 and 390 px', async ({ page }) => {
  await servePlatforms(page)
  // a reader of Arabic alone, so the newest row's edition, Naver Webtoon's Korean, carries its mark
  await browserLanguages(page, ['ar'])
  await page.addInitScript(([key, value]) => localStorage.setItem(key!, value!), [LANGUAGE_KEY, 'ar'])
  for (const [width, height] of [[1440, 900], [390, 844]] as const) {
    await page.setViewportSize({ width, height })
    await openBook(page, OMNISCIENT_READER)
    const newest = chapterList(page).locator('.chapter').first()
    await expect(newest.locator('.label')).toHaveText(/^الفصل \W*319\W*$/, { timeout: 30_000 })
    expect(await page.evaluate(() => document.documentElement.dir)).toBe('rtl')
    const [picture, label, title, icon, mark] = await Promise.all(['.picture', '.label', '.title', '.platform >> nth=0', '.platform >> nth=0 >> .language'].map(part => newest.locator(part).boundingBox()))
    expect(picture!.x, `${width} px: the picture at the start, the right`).toBeGreaterThan(label!.x)
    expect(label!.x, `${width} px: the label before the title`).toBeGreaterThan(title!.x)
    expect(mark!.x, `${width} px: the mark at the icon's end, its left`).toBeLessThan(icon!.x)
    expect(await overflowX(page), `${width} px: nothing scrolls sideways`).toBe(0)
  }
})

test('every row\'s title starts where the others\' do and breaks no word of its own, and no icon is on or under the date, whatever the label: English, Hungarian and right to left at 390 px, Hungarian at 360 px and 1440 px, right to left at 1440 px, compact and normal', async ({ page }) => {
  test.setTimeout(180_000)
  await servePlatforms(page)
  /**
   * Each row's title start, its left edge or right to left its right one; the words of its title broken inside
   * themselves though one fits the row's width beside the label, but Chinese, Japanese and Korean ones, which a
   * browser's own rule breaks between any two characters (Naver Webtoon's `설화` at 390 px in Chromium); and how many of
   * its icons and marks sit on or under its date.
   */
  const measured = () => chapterList(page).locator('.chapter').evaluateAll(rows => rows.map(row => {
    const title = row.querySelector('.title')!
    const box = title.getBoundingClientRect()
    const room = row.querySelector('.details')!.getBoundingClientRect().width
    const text = title.firstChild as Text
    const broken = [...text.data.matchAll(/\S+/g)].filter(word => !/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(word[0])).filter(word => {
      const range = document.createRange()
      range.setStart(text, word.index)
      range.setEnd(text, word.index + word[0].length)
      const rects = [...range.getClientRects()].filter(rect => rect.width)
      return new Set(rects.map(rect => Math.round(rect.top))).size > 1 && rects.reduce((sum, rect) => sum + rect.width, 0) <= room
    }).map(word => word[0])
    const date = row.querySelector('.date')?.getBoundingClientRect()
    const under = [...row.querySelectorAll('.platform, .platform .language')].map(part => part.getBoundingClientRect())
      .filter(icon => date && icon.left < date.right - 0.5 && date.left < icon.right - 0.5 && icon.bottom > date.top + 0.5).length
    return { start: Math.round(document.documentElement.dir === 'rtl' ? box.right : box.left), broken, under }
  }))
  const cases = [['en', 390, 'Special'], ['hu', 390, 'Különkiadás'], ['hu', 360, 'Különkiadás'], ['ar', 390, 'فصل خاص'], ['hu', 1440, 'Különkiadás'], ['ar', 1440, 'فصل خاص']] as const
  for (const [language, width, special] of cases) {
    const where = `${language} at ${width} px`
    // a reader of that language alone, so another language's edition carries its mark
    await browserLanguages(page, [language])
    if (language !== 'en') await page.evaluate(([key, value]) => localStorage.setItem(key!, value!), [LANGUAGE_KEY, language])
    await page.setViewportSize({ width, height: 844 })
    await openBook(page, OMNISCIENT_READER)
    await expect(chapterList(page).locator('.chapter .label').nth(8), `${where}: a special among the chapters`).toHaveText(special, { timeout: 30_000 })
    // the control's name is in the page's language
    const buttons = chapterList(page).locator('.views > button')
    for (const [index, view] of ['compact', 'normal'].entries()) {
      await buttons.nth(index).click()
      await expect(buttons.nth(index)).toHaveAttribute('aria-pressed', 'true')
      const rows = await measured()
      expect(new Set(rows.map(row => row.start)).size, `${where}, ${view}: one start for every title`).toBe(1)
      expect(rows.flatMap(row => row.broken), `${where}, ${view}: no word of a title broken`).toEqual([])
      expect(rows.map(row => row.under), `${where}, ${view}: no icon on or under the date`).toEqual(rows.map(() => 0))
      expect(await overflowX(page), `${where}, ${view}: nothing scrolls sideways`).toBe(0)
    }
    await buttons.first().click()
  }
})

// anime.fkn.app answers a book's page, beside the anime it relates to, and lists no book: only stub.fkn.app asks the
// reading platforms
test('anime.fkn.app\'s page of a book asks no reading platform and draws no chapter list, where stub.fkn.app\'s does', async ({ page }) => {
  await servePlatforms(page)
  await page.setViewportSize({ width: 1440, height: 900 })
  for (const site of ['anime', 'stub']) await page.route(url => url.href.startsWith(siteOrigin(site)), route => route.continue())
  await openBook(page, CHAINSAW_MAN, siteOrigin('anime'))
  await expect(heading(page)).toHaveText('Chainsaw Man')
  await page.waitForTimeout(3_000)
  await expect(chapterList(page)).toHaveCount(0)
  expect(await readingAsked(page)).toEqual([])
  await openBook(page, CHAINSAW_MAN, siteOrigin('stub'))
  await expect(chapterList(page).locator('.chapter .label'), 'the control: stub.fkn.app').toHaveText(CHAINSAW_NEWEST, { timeout: 30_000 })
  expect((await readingAsked(page)).some(url => new URL(url).host === 'shonenjumpplus.com'), 'the control: it asked Shonen Jump+').toBe(true)
})

test('an anime and a book no reading platform lists draw no chapter list, and ask no reading platform', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  // AniList's answer, which would name a reading id, has drawn the credits
  await page.goto(`${origin}/title/${SPEC_RATED}`)
  await expect(page.locator('[data-episodes] .episode').first()).toBeVisible({ timeout: 30_000 })
  await expect(page.locator('[data-characters]')).toBeVisible({ timeout: 30_000 })
  await expect(chapterList(page), 'the anime').toHaveCount(0)
  expect(await readingAsked(page), 'the anime').toEqual([])
  await openBook(page, MUSHOKU_NOVEL)
  await expect(chapterList(page), 'the light novel').toHaveCount(0)
  await expect(page.locator('.actions .origins > a.origin[title="Seven Seas Entertainment"]'), 'its page as before').toBeVisible()
  expect(await readingAsked(page), 'the light novel').toEqual([])
  await page.goto(`${origin}/media/${SPEC_RATED}`)
  await expect(modal(page).locator('.episode-list .episode').first()).toBeVisible({ timeout: 30_000 })
  await expect(chapterList(modal(page)), 'the anime\'s preview').toHaveCount(0)
  expect(await readingAsked(page), 'the anime\'s preview').toEqual([])
})

test('stub.fkn.app\'s home, its banner on a book and a book card\'s hover ask no reading platform, where the book\'s preview does', async ({ page }) => {
  const stub = siteOrigin('stub')
  await page.route(url => url.href.startsWith(stub), route => route.continue())
  await servePlatforms(page)
  await page.setViewportSize({ width: 1440, height: 900 })
  // the banner's listings are the season's, the films', the shows' and the books': its first draw, 0.8, lands on the
  // books, and every later one, 0, on the first of them, Chainsaw Man
  await page.addInitScript(() => {
    let draws = 0
    if (location.pathname === '/') Math.random = () => draws++ ? 0 : 0.8
  })
  await page.goto(`${stub}/`)
  await expect(page.locator('.theater h1.title'), 'a book in the banner').toHaveText('Chainsaw Man', { timeout: 30_000 })
  await expect(page.locator('.theater .actions a.play.read'), 'its Read').toBeVisible({ timeout: 30_000 })
  const card = page.locator('.category-item', { hasText: 'Chainsaw Man' }).first()
  await card.hover()
  await page.waitForTimeout(3_000)
  expect(await readingAsked(page)).toEqual([])
  await card.click()
  await expect(chapterList(modal(page)).locator('.chapter').first(), 'the control: the book\'s preview lists them').toBeVisible({ timeout: 30_000 })
  expect((await readingAsked(page)).some(url => new URL(url).host === 'shonenjumpplus.com'), 'the control: and asked Shonen Jump+').toBe(true)
})

// a row of MyAnimeList's reading list that AniList has not joined links to its MyAnimeList manga id alone
test('an address of a MyAnimeList manga id alone opens its book\'s page, with its row', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await openBook(page, 'ag:(malmanga:116778)')
  await expect(heading(page)).toHaveText('Chainsaw Man')
  await expect(page).toHaveURL(/anilist:105778/)
  expect(await bookRow(titleRow(page))).toMatchObject({ reading: 'Reading', words: ['Chapters'], of: '/ 232' })
})

// My list B and a book's card A of the owner's answer of 2026-12-07: once a book is on the list, stub.fkn.app's My list
// lists All, Watch list and Read list with their counts, under All in words that fit both, and a book's card counts what
// its row does. anime.fkn.app keeps a book's page but lists no book on My list. A light novel, tracked from its page, is
// on no list since the owner's answer of 2026-12-09. The list is stub's own, written through the pages
const SPEC_RATED = 'ag:(anilist:900040,mal:900040)'
const OMNISCIENT = 'ag:(anilist:119257)'

/** Raises a title's count by one through its page's row, or presses a one-shot's Read, and waits for stub to save it. */
const trackOnPage = async (page: Page, at: string, uri: string) => {
  await page.goto(`${at}/title/${uri}`)
  const row = titleRow(page)
  await expect(row.locator('[data-chip]').first()).toBeVisible({ timeout: 30_000 })
  await expect(row.locator('[data-chip].loading')).toHaveCount(0, { timeout: 30_000 })
  await row.locator('.row > .edit .more, .row > .edit button.watched').first().click()
  await expect(row.getByRole('status')).toHaveText('Saved to Stub', { timeout: 30_000 })
  return (await heading(page).textContent())!
}

const mediumControl = (page: Page) => page.locator('.heading-row .medium button')
const listTabs = (page: Page) => page.locator('.tabs .tab')
const listedTitles = async (page: Page) => (await page.locator('.item .title').allTextContents()).sort()
const card = (page: Page, title: string) => page.locator('.item', { has: page.locator('.title', { hasText: new RegExp(`^${title}$`) }) })
const cardFacts = (page: Page, title: string) => card(page, title).locator('.facts > *').evaluateAll(parts => parts.map(part => part.getAttribute('aria-label') ?? part.textContent))

/**
 * Where My list's heading, its medium control and its layout toggle sit: the heading on one line, the control beside it
 * or on a line of its own under it and the toggle, clear of the toggle and inside the page, each button's words on one
 * line inside it (`cramped` names the buttons whose words do not).
 */
const headingLine = (page: Page) => page.evaluate(() => {
  const medium = document.querySelector('.heading-row .medium')!
  const [row, title, control, toggle] = [document.querySelector('.heading-row')!, document.querySelector('h1.heading')!, medium, document.querySelector('.heading-row > [role="group"]')!]
    .map(element => element.getBoundingClientRect())
  const meets = (a: DOMRect, b: DOMRect) => !(a.right <= b.left + 0.5 || a.left >= b.right - 0.5 || a.bottom <= b.top + 0.5 || a.top >= b.bottom - 0.5)
  // a range over a box's text has a rect a line, where a flex item's own rects are one however many lines it holds
  const lines = (element: Element) => {
    const range = document.createRange()
    range.selectNodeContents(element)
    return range.getClientRects().length
  }
  const cramped = [...medium.querySelectorAll('button')].filter(button => button.scrollWidth > button.clientWidth + 1 || [...button.children].some(part => lines(part) > 1))
  return {
    lines: lines(document.querySelector('h1.heading')!),
    beside: control!.top < title!.bottom,
    under: control!.top >= Math.max(title!.bottom, toggle!.bottom),
    clear: !meets(control!, toggle!) && !meets(title!, toggle!),
    inside: control!.left >= row!.left - 0.5 && control!.right <= row!.right + 0.5 && medium.scrollWidth <= medium.clientWidth + 1,
    cramped: cramped.map(button => button.textContent),
  }
})

test('stub.fkn.app\'s My list lists shows and books under All, Watch list and Read list, each in its own words, and a book\'s + is kept over a reload', async ({ page }) => {
  test.setTimeout(300_000)
  const stub = siteOrigin('stub')
  await page.route(url => url.href.startsWith(stub), route => route.continue())
  await page.setViewportSize({ width: 1440, height: 900 })
  const show = await trackOnPage(page, stub, SPEC_RATED)
  await page.goto(`${stub}/list`)
  await expect(listTabs(page)).toHaveText(['Watching1', 'Plan to watch0', 'Completed0', 'Paused0', 'Dropped0', 'All1'], { timeout: 30_000 })
  await expect(mediumControl(page), 'no book, no control').toHaveCount(0)

  const books = { manga: await trackOnPage(page, stub, CHAINSAW_MAN), novel: await trackOnPage(page, stub, MUSHOKU_NOVEL), webtoon: await trackOnPage(page, stub, OMNISCIENT), oneShot: await trackOnPage(page, stub, LOOK_BACK) }
  for (const [width, height] of [[1440, 900], [390, 844], [360, 740]] as const) {
    await page.setViewportSize({ width, height })
    await page.goto(`${stub}/list`)
    const where = `${width} px`
    await expect(mediumControl(page), where).toHaveText(['All4', 'Watch list1', 'Read list3'], { timeout: 30_000 })
    await expect(mediumControl(page).first()).toHaveAttribute('aria-pressed', 'true')
    await expect(listTabs(page), where).toHaveText(['In progress3', 'Planned0', 'Completed1', 'Paused0', 'Dropped0', 'All4'])
    expect(await listedTitles(page), where).toEqual([show, books.manga, books.webtoon].sort())
    expect(await headingLine(page), `${where}: the heading on one line, the control beside it, on a line of its own on a phone`)
      .toEqual({ lines: 1, beside: width > 560, under: width <= 560, clear: true, inside: true, cramped: [] })
    expect(await overflowX(page), `${where}: nothing scrolls sideways`).toBe(0)

    await mediumControl(page).filter({ hasText: 'Watch' }).click()
    await expect(listTabs(page), where).toHaveText(['Watching1', 'Plan to watch0', 'Completed0', 'Paused0', 'Dropped0', 'All1'])
    expect(await listedTitles(page), where).toEqual([show])
    await mediumControl(page).filter({ hasText: 'Read' }).click()
    await expect(listTabs(page), where).toHaveText(['Reading2', 'Plan to read0', 'Completed1', 'Paused0', 'Dropped0', 'All3'])
    expect(await listedTitles(page), where).toEqual([books.manga, books.webtoon].sort())
    await listTabs(page).last().click()
    expect(await listedTitles(page), where).toEqual([books.manga, books.webtoon, books.oneShot].sort())
  }

  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto(`${stub}/list`)
  await expect(mediumControl(page)).toHaveCount(3, { timeout: 30_000 })
  await listTabs(page).last().click()
  await expect.poll(() => cardFacts(page, books.manga)).toEqual(['1/ 232', 'Manga', 'One chapter more'])
  expect(await cardFacts(page, books.webtoon), 'a Korean comic as its page reads it').toEqual(['1', 'Webtoon', 'One chapter more'])
  expect(await cardFacts(page, books.oneShot)).toEqual(['Read', 'One Shot'])
  await expect(card(page, books.oneShot).locator('button.read')).toHaveAttribute('aria-pressed', 'true')
  // the + is pressed again once the list holds what it showed
  for (const [title, more, raised] of [[books.manga, 'One chapter more', '2/ 232'], [books.webtoon, 'One chapter more', '2']] as const) {
    await card(page, title).getByRole('button', { name: more }).click()
    await expect(card(page, title).getByRole('button', { name: more })).toBeEnabled()
    await expect(card(page, title).locator('.progress')).toHaveText(raised)
  }
  await page.reload()
  await expect(mediumControl(page)).toHaveCount(3, { timeout: 30_000 })
  await listTabs(page).last().click()
  await expect(card(page, books.manga).locator('.progress'), 'its chapter, kept').toHaveText('2/ 232', { timeout: 30_000 })
  await expect(card(page, books.webtoon).locator('.progress'), 'the webtoon\'s, kept').toHaveText('2')
})

test('My list stays behind a preview and keeps its filters, second page and scroll on every close', async ({ page }) => {
  test.setTimeout(180_000)
  const stub = siteOrigin('stub')
  const height = 700
  await page.setViewportSize({ width: 1024, height })
  await page.route(url => url.href.startsWith(stub), route => route.continue())
  // Seed the real, device-only tracker in this fresh browser. The last book is one the title fixture answers.
  await page.goto(`${stub}/list?export=query`)
  await page.waitForFunction(() => typeof window.__stubGraphQL === 'function')
  await page.evaluate(async book => {
    for (let index = 0; index < 74; index++) {
      const input = {
        uri: index === 73 ? book : `anilist:${7_500_000 + index}`,
        trackers: ['stub'], type: 'MANGA', medium: 'BOOK', title: `Volume ${String(index).padStart(2, '0')}`,
        entry: { status: index === 73 ? 'COMPLETED' : 'WATCHING', progress: 1 },
      }
      const answer = await window.__stubGraphQL!(
        'mutation Seed($input: SaveListEntryInput!) { saveListEntry(input: $input) { outcome } }', { input },
      ) as { last?: { data?: { saveListEntry: { outcome: string }[] } } }
      if (answer.last?.data?.saveListEntry[0]?.outcome !== 'SAVED') throw new Error(`could not seed book ${index}: ${JSON.stringify(answer)}`)
    }
  }, CHAINSAW_MAN)

  await page.goto(`${stub}/list`)
  const books = mediumControl(page).last()
  const all = listTabs(page).last()
  const layout = page.getByRole('button', { name: 'List', exact: true })
  const term = page.getByRole('textbox', { name: 'Search by title' })
  const sort = page.locator('.filters .control')
  await expect(books).toContainText('Read list74', { timeout: 30_000 })
  await books.click()
  await all.click()
  await layout.click()
  await term.fill('Volume')
  await sort.click()
  await page.getByRole('option', { name: 'Title', exact: true }).click()
  await page.getByRole('button', { name: 'Page 2', exact: true }).click()
  const item = page.locator('.item a.title', { hasText: 'Volume 73' })
  await item.scrollIntoViewIfNeeded()
  const y = await page.evaluate(() => scrollY)
  expect(y).toBeGreaterThan(300)
  const address = page.url()
  const preview = page.locator('.modal')
  for (const [way, close] of [
    ['Escape', () => page.keyboard.press('Escape')],
    ['cross', () => preview.locator('> button.close').click()],
    ['outside', () => page.locator('[data-party-scroll]').click({ position: { x: 4, y: height / 2 } })],
    ['Back', () => page.goBack()],
    ['Escape after reload', () => page.keyboard.press('Escape')],
    ['Back after reload', () => page.goBack()],
  ] as const) {
    await item.click()
    await expect(page, way).toHaveURL(/\/media\//)
    if (way.endsWith('after reload')) await page.reload()
    await expect(preview.locator('h2.title'), way).toHaveText('Chainsaw Man', { timeout: 30_000 })
    await expect(item, `${way}: My list remains underneath`).toBeAttached({ timeout: 15_000 })
    await close()
    await expect(page, way).toHaveURL(address)
    await expect(preview, way).toHaveCount(0)
    await expect(books, way).toHaveAttribute('aria-pressed', 'true')
    await expect(all, way).toHaveAttribute('aria-pressed', 'true')
    await expect(layout, way).toHaveAttribute('aria-pressed', 'true')
    await expect(term, way).toHaveValue('Volume')
    await expect(sort, way).toHaveText('Title')
    await expect(page.getByRole('button', { name: 'Page 2', exact: true }), way).toHaveAttribute('aria-current', 'page')
    await expect.poll(() => page.evaluate(() => scrollY), way).toBe(y)
  }
})

// at 360 px, with lists of hundreds, Watch list and Read list wrapped inside their buttons beside the layout toggle; below
// 560 px the control has a line of its own. Indonesian and Polish need the most of it (Malay reads as Indonesian), and
// Arabic reads right to left. The counts are written in place of the rig's, since hundreds of titles take as long to track
test('My list\'s control holds lists of hundreds on a line of its own at 360 and 390 px, in English, Indonesian, Polish and Arabic', async ({ page }) => {
  test.setTimeout(240_000)
  const stub = siteOrigin('stub')
  await page.route(url => url.href.startsWith(stub), route => route.continue())
  await page.setViewportSize({ width: 390, height: 844 })
  await trackOnPage(page, stub, SPEC_RATED)
  await trackOnPage(page, stub, CHAINSAW_MAN)
  for (const language of ['en', 'id', 'pl', 'ar']) {
    await page.evaluate(([key, value]) => localStorage.setItem(key!, value!), [LANGUAGE_KEY, language])
    for (const width of [360, 390]) {
      const where = `${language} at ${width} px`
      await page.setViewportSize({ width, height: 844 })
      await page.goto(`${stub}/list`)
      await expect(page.locator('html'), where).toHaveAttribute('lang', language === 'en' ? /^en/ : language, { timeout: 30_000 })
      if (language === 'ar') await expect(page.locator('html'), 'the control: right to left').toHaveAttribute('dir', 'rtl')
      const counts = mediumControl(page).locator('.count')
      await expect(counts).toHaveCount(3, { timeout: 30_000 })
      await counts.evaluateAll(counts => counts.forEach((count, at) => { count.textContent = ['412', '268', '144'][at]! }))
      await expect(counts, `${where}: the control, hundreds written`).toHaveText(['412', '268', '144'])
      expect(await headingLine(page), where).toEqual({ lines: 1, beside: false, under: true, clear: true, inside: true, cramped: [] })
      expect(await overflowX(page), `${where}: nothing scrolls sideways`).toBe(0)
    }
  }
})

test('anime.fkn.app keeps a book\'s page and row, but its My list lists no book and draws no medium control', async ({ page }) => {
  test.setTimeout(180_000)
  const anime = siteOrigin('anime')
  await page.route(url => url.href.startsWith(anime), route => route.continue())
  await page.setViewportSize({ width: 1440, height: 900 })
  const show = await trackOnPage(page, anime, SPEC_RATED)
  await trackOnPage(page, anime, CHAINSAW_MAN)
  await page.goto(`${anime}/list`)
  await expect(listTabs(page)).toHaveText(['Watching1', 'Plan to watch0', 'Completed0', 'Paused0', 'Dropped0', 'All1'], { timeout: 30_000 })
  await expect(mediumControl(page)).toHaveCount(0)
  await listTabs(page).last().click()
  expect(await listedTitles(page)).toEqual([show])
})

test('My list\'s medium control, tabs and book cards in German, Japanese and the pseudo-language hold none of their words in English, and scroll nowhere sideways at 390 px', async ({ page }) => {
  test.setTimeout(240_000)
  const stub = siteOrigin('stub')
  await page.route(url => url.href.startsWith(stub), route => route.continue())
  await page.setViewportSize({ width: 390, height: 844 })
  await trackOnPage(page, stub, SPEC_RATED)
  await trackOnPage(page, stub, CHAINSAW_MAN)
  await trackOnPage(page, stub, LOOK_BACK)
  const code = english()
  const words = async () => {
    const read: string[] = []
    for (const index of [0, 1, 2]) {
      await mediumControl(page).nth(index).click()
      await listTabs(page).last().click()
      read.push(...await page.locator('.heading-row .medium button > span:first-child, .tabs .tab > span:first-child, .item .facts > span:not(.progress), .item .read').allTextContents())
      read.push(...await page.locator('.item .more').evaluateAll(buttons => buttons.map(button => button.getAttribute('aria-label')!)))
    }
    return read
  }
  for (const language of [PSEUDO, 'de', 'ja']) {
    await page.evaluate(([key, value]) => localStorage.setItem(key!, value!), [LANGUAGE_KEY, language])
    await page.goto(`${stub}/list`)
    await expect(page.locator('html')).toHaveAttribute('lang', language, { timeout: 30_000 })
    await expect(mediumControl(page)).toHaveCount(3, { timeout: 30_000 })
    const drawn = await words()
    expect(drawn.length, `${language}: the control, the page's words were read`).toBeGreaterThan(25)
    expect(englishIn(drawn, code, language === PSEUDO ? undefined : catalogues()[language]), language).toEqual([])
    expect(await overflowX(page), `${language}: nothing scrolls sideways`).toBe(0)
  }
  await page.evaluate(key => localStorage.removeItem(key), LANGUAGE_KEY)
  await page.goto(`${stub}/list`)
  await expect(mediumControl(page)).toHaveCount(3, { timeout: 30_000 })
  expect(englishIn(await words(), code).length, 'the control: in English the same reading finds the new words').toBeGreaterThan(10)
})

// The public discussion endpoints run in the page. Worker data and the video source use the normal watch rig.
test('episode comments replace only the list, load on activation and keep a spoiler choice on return', async ({ page }) => {
  test.setTimeout(90_000)
  const reads: string[] = []
  await page.addInitScript(([key, plugin, disabled]) => {
    localStorage.setItem(key!, JSON.stringify([plugin]))
    localStorage.setItem(disabled!, JSON.stringify(['trakt']))
  }, [ENABLED_PLUGINS_KEY, FREE_RELEASES, DISABLED_SOURCES_KEY])
  await page.route('https://graphql.anilist.co/**', route => {
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'accept, content-type' }
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
    const { query, variables } = route.request().postDataJSON()
    if (!query.includes('WatchCommentThreads') && !query.includes('WatchThreadComments')) return route.fallback()
    expect(route.request().headers().referer).toBeUndefined()
    const threads = query.includes('WatchCommentThreads')
    reads.push(threads ? 'threads' : 'comments')
    if (threads) expect(variables).toEqual({ media: 900040, page: 1 })
    else expect(variables).toEqual({ thread: 91, page: 1 })
    const rows = threads ? { threads: [{ id: 91, title: 'Spec Rated Episode 1 Discussion', categories: [{ id: 5 }], mediaCategories: [{ id: 900040 }] }] }
      : { threadComments: [{ id: 137, threadId: 91, user: { name: 'Sky' }, createdAt: 1796097600, comment: '~!The opening hides a clue.!~', likeCount: 4, childComments: [] }] }
    return route.fulfill({ headers, json: { data: { Page: { pageInfo: { hasNextPage: false }, ...rows } } } })
  })
  await page.goto(`${origin}/title/anilist:900040`)
  const first = page.locator('[data-episodes] a.episode-link').first()
  await expect(first).toBeVisible({ timeout: 30_000 })
  await page.goto(`${origin}${await first.getAttribute('href')}`)
  // Autoplay waits for every source or the worker’s 30 second bound.
  await expect.poll(() => watchSegments(page.url())[2], { timeout: 60_000 }).toBe('spec-free:900040-1')
  const tabs = page.locator('[data-episodes]')
  const episodes = tabs.getByRole('tab', { name: 'Episodes' })
  const comments = tabs.getByRole('tab', { name: 'Comments' })
  await expect(episodes).toHaveAttribute('aria-selected', 'true')
  const source = page.locator('.watch-info.sources')
  const before = await source.boundingBox()
  await episodes.focus()
  await page.keyboard.press('ArrowRight')
  await expect(comments).toBeFocused()
  expect(reads).toEqual([])
  await page.keyboard.press('Enter')
  await expect(comments).toHaveAttribute('aria-selected', 'true')
  await expect(tabs.locator('.episode').first()).toBeHidden()
  const list = tabs.locator('[data-watch-comments]')
  await expect(list.locator('.edition')).toHaveText('AniList')
  await expect(list.getByText('The opening hides a clue.')).toHaveCount(0)
  await list.getByRole('button', { name: 'Spoiler' }).click()
  await expect(list.getByText('The opening hides a clue.')).toBeVisible()
  expect((await source.boundingBox())!.width).toBe(before!.width)
  await episodes.click()
  await expect(playingNumber(page)).toHaveText('1')
  await comments.click()
  await expect(list.getByText('The opening hides a clue.')).toBeVisible()
  expect(reads).toEqual(['threads', 'comments'])
  await page.setViewportSize({ width: 390, height: 844 })
  expect(await overflowX(page)).toBe(0)
  await episodes.click()
  await tabs.locator('a.episode-link').nth(2).click()
  await expect(playingNumber(page)).toHaveText('3')
  await expect(episodes).toHaveAttribute('aria-selected', 'true')
  expect(reads).toEqual(['threads', 'comments'])
})

test('a film opens Trakt comments in place with no episode list or request before the press', async ({ page }) => {
  test.setTimeout(90_000)
  const reads: string[] = []
  const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET, OPTIONS' }
  await page.route('https://api.ani.zip/**', route => route.fulfill({ headers, json: { mappings: { type: 'MOVIE', anilist_id: 900050, themoviedb_id: 900050 } } }))
  await page.route('https://apiz.trakt.tv/**', route => {
    const req = route.request()
    if (req.method() === 'OPTIONS') return route.fulfill({ headers, status: 204 })
    const path = new URL(req.url()).pathname
    if (!['/search/tmdb/900050', '/movies/91/comments/newest'].includes(path)) return route.fallback()
    reads.push(path)
    expect(req.headers().referer).toBeUndefined()
    return route.fulfill({ headers, json: path.startsWith('/search')
      ? [{ type: 'movie', movie: { ids: { tmdb: 900050, trakt: 91 } } }]
      : [{ id: 71, comment: 'I loved the soundtrack.', created_at: '2026-12-01T00:00:00Z', spoiler: false, user: { username: 'Robin' } }] })
  })
  await page.goto(`${origin}/watch/anilist:900050/jw:900050-1`)
  const open = page.getByRole('button', { name: 'Comments', exact: true })
  await expect(open).toBeVisible({ timeout: 30_000 })
  await expect(page.locator('[data-episodes]')).toHaveCount(0)
  expect(reads).toEqual([])
  await open.click()
  await expect(page.locator('[data-watch-comments] .words')).toHaveText('I loved the soundtrack.')
  await open.click()
  await expect(page.locator('[data-watch-comments]')).toBeHidden()
  expect(reads).toEqual(['/search/tmdb/900050', '/movies/91/comments/newest'])
})

test('Export My list downloads the selected device history and Simkl entries without writing to either tracker', async ({ page }) => {
  test.setTimeout(100_000)
  await page.setViewportSize({ width: 320, height: 780 })
  const stub = siteOrigin('stub')
  await page.route(url => url.href.startsWith(stub), route => route.continue())
  await page.addInitScript(() => {
    if (window !== window.top) return
    localStorage.setItem('stub.appearance.theme', JSON.stringify({ name: 'light' }))
    localStorage.setItem('stub.sessions', JSON.stringify(['simkl']))
    Object.assign(window, { simklFixture: { progress: 3, edits: [], reads: 0 } } satisfies SimklFixture)
  })
  await page.goto(`${stub}/settings?export=query#tracking`)
  await page.waitForFunction(() => typeof window.__stubGraphQL === 'function')
  await page.evaluate(async () => {
    const seed = await window.__stubGraphQL!(
      'mutation Seed($input: SaveListEntryInput!) { saveListEntry(input: $input) { outcome } }',
      { input: {
        uri: 'anilist:7850000', trackers: ['stub'], type: 'TV', medium: 'VIDEO', title: 'Stub Example',
        entry: { status: 'WATCHING', progress: 4 }, cover: 'https://private.test/secret',
      } },
    ) as { last?: { data?: { saveListEntry: { outcome: string }[] } } }
    if (seed.last?.data?.saveListEntry[0]?.outcome !== 'SAVED') throw Error('Missing Stub test entry')
  })
  const panel = page.locator('[data-setting="tracking-activity"]')
  const open = panel.getByRole('button', { name: 'Export My list' })
  const simkl = panel.getByRole('checkbox', { name: 'Simkl', exact: true })
  const history = panel.getByRole('checkbox', { name: 'Include Stub history' })
  const state = () => page.evaluate(() => (window as typeof window & SimklFixture).simklFixture)
  const download = async () => {
    const [file] = await Promise.all([
      page.waitForEvent('download', { timeout: 32_000 }),
      panel.getByRole('button', { name: 'Download JSON' }).click(),
    ])
    expect(file.suggestedFilename()).toBe('stub-list.json')
    const json = readFileSync(await file.path(), 'utf8')
    await file.delete()
    expect(json).not.toMatch(/secret|private\.test|simkl:456:|_id|cover|account|device|session/)
    await expect(open).toBeFocused()
    return JSON.parse(json)
  }
  await open.click()
  await expect(simkl).not.toBeChecked()
  await expect(history).not.toBeChecked()
  expect(await overflowX(page)).toBeLessThanOrEqual(0)
  expect((await state()).reads).toBe(0)
  const first = await download()
  expect(first).toMatchObject({ format: 'stub-list', version: 1 })
  expect(first).not.toHaveProperty('history')
  expect(first.lists).toHaveLength(2)
  expect(first.lists[0].items).toMatchObject([{ title: 'Stub Example', progress: 4 }])
  expect((await state()).reads).toBe(0)
  await open.click()
  await simkl.check()
  await history.check()
  const all = await download()
  expect(all.lists.slice(0, 2)).toEqual(first.lists)
  expect(all.lists[2]).toMatchObject({ tracker: 'simkl', medium: 'VIDEO', items: [{ title: 'Simkl Example', progress: 3 }] })
  expect(all.history).toMatchObject([{ title: 'Stub Example', changes: { progress: 4 } }])
  expect(await state()).toMatchObject({ progress: 3, edits: [], reads: 3 })
  await open.click()
  await simkl.check()
  await history.check()
  await panel.getByRole('button', { name: 'View JSON' }).click()
  const text = panel.getByRole('textbox', { name: 'JSON' })
  await expect(text).toBeFocused()
  await expect(text).toHaveCSS('background-color', 'rgb(246, 246, 244)')
  await expect(text).toHaveCSS('color', 'rgb(28, 28, 33)')
  expect(JSON.parse(await text.inputValue())).toEqual(all)
  expect(await text.evaluate((field: HTMLTextAreaElement) =>
    field.readOnly && field.selectionStart === 0 && field.selectionEnd === field.value.length)).toBe(true)
  expect(await overflowX(page)).toBeLessThanOrEqual(0)
  await panel.getByRole('button', { name: 'Close', exact: true }).click()
  await expect(text).toHaveCount(0)
  await expect(open).toBeFocused()
})

test('Rewind reads only saved records, uses a local month, and clears across tabs without removing the list', async ({ page, context }) => {
  test.setTimeout(90_000)
  const stub = siteOrigin('stub')
  await page.route(url => url.href.startsWith(stub), route => route.continue())
  await page.route('https://s4.anilist.co/**/rewind-0.png', route => route.fulfill({
    contentType: 'image/png',
    body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a0HsAAAAASUVORK5CYII=', 'base64'),
  }))
  await page.goto(`${stub}/list?export=query`)
  await page.waitForFunction(() => typeof window.__stubGraphQL === 'function')
  await page.evaluate(async () => {
    for (const [index, type] of ['TV', 'MOVIE', 'MANGA'].entries()) {
      const input = {
        uri: `anilist:${7_850_000 + index}`, trackers: ['stub'], type, medium: index === 2 ? 'BOOK' : 'VIDEO',
        title: ['Test show', 'Test film', 'Test book'][index], episodeCount: index === 1 ? 1 : 12,
        cover: `https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/rewind-${index}.png`,
        entry: { status: index === 1 ? 'COMPLETED' : 'WATCHING', progress: 1 },
      }
      const answer = await window.__stubGraphQL!(
        'mutation Seed($input: SaveListEntryInput!) { saveListEntry(input: $input) { outcome } }', { input },
      ) as { last?: { data?: { saveListEntry: { outcome: string }[] } } }
      if (answer.last?.data?.saveListEntry[0]?.outcome !== 'SAVED') throw new Error(JSON.stringify(answer))
    }
  })
  await page.goto(`${stub}/list`)
  await expect(page.locator('.item .title').filter({ hasText: 'Test show' })).toBeVisible({ timeout: 30_000 })
  await page.locator('.item .cover img[src$="rewind-0.png"]').evaluate(img => (img as HTMLImageElement).decode())
  const requested: string[] = []
  page.on('request', request => {
    const { hostname } = new URL(request.url())
    if (/anilist|myanimelist|trakt|simkl/.test(hostname)) requested.push(hostname)
  })
  await page.getByRole('link', { name: 'Rewind' }).press('Enter')
  await expect(page).toHaveURL(`${stub}/rewind`)
  await expect(page.getByRole('heading', { name: 'Rewind', exact: true })).toBeVisible()
  const chart = page.locator('.months')
  await expect(chart.getByRole('button')).toHaveCount(12, { timeout: 15_000 })
  await expect(page.locator('.titles canvas.cover')).toBeVisible()
  await chart.getByRole('button', { name: /1 episode$/ }).press('Enter')
  const show = page.locator('.titles button').filter({ hasText: 'Test show' })
  await show.press('Enter')
  const detail = page.getByRole('dialog')
  await expect(detail).toContainText('Episode 1')
  await expect(detail.getByRole('link')).toHaveAttribute('href', /\/title\/ag:\(anilist:7850000\)/)
  await page.keyboard.press('Escape')
  await expect(show).toBeFocused()
  await page.locator('.filters button').filter({ hasText: 'Films' }).click()
  await expect(page.locator('.titles')).toContainText('Test film')
  await page.locator('.filters button').filter({ hasText: 'Chapters' }).click()
  await expect(page.locator('.titles')).toContainText('Test book')
  await page.setViewportSize({ width: 320, height: 640 })
  expect(await overflowX(page)).toBeLessThanOrEqual(0)
  expect(requested).toEqual([])
  const settings = await context.newPage()
  await settings.route(url => !url.href.startsWith(stub), route => route.abort())
  await settings.goto(`${stub}/settings#tracking`)
  const clear = settings.getByRole('button', { name: 'Clear history', exact: true })
  await clear.click()
  await clear.click()
  await expect(page.getByText(/No saved activity for/)).toBeVisible({ timeout: 20_000 })
  await settings.close()
  await page.getByRole('button', { name: 'Back', exact: true }).click()
  await expect(page).toHaveURL(`${stub}/list`)
  await expect(page.locator('.item .title').filter({ hasText: 'Test show' })).toBeVisible()
})

test('episode icons fit the available row, expand independently and keep every source reachable', async ({ page }) => {
  test.setTimeout(90_000)
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  await page.addInitScript(key => {
    if (window === window.top) localStorage.setItem(key, JSON.stringify(['npm:@spec/many-sources']))
  }, ENABLED_PLUGINS_KEY)
  await page.setViewportSize({ width: 1600, height: 880 })
  await page.goto(`${origin}/title/anilist:900040`)
  const rows = page.locator('[data-episodes] .episode:not(.placeholder)')
  const first = rows.first()
  const icons = first.locator('.src')
  const more = first.getByRole('button', { name: '+6 sources', exact: true })
  const resize = (width: number) => rows.evaluateAll((elements, size) => {
    for (const element of elements) (element as HTMLElement).style.width = size + 'px'
  }, width)
  await expect(icons.first()).toBeVisible({ timeout: 30_000 })
  const hide = (ids: number[]) => page.evaluate(({ key, ids }) => {
    localStorage.setItem(key, JSON.stringify(ids.map(id => 'spec-row-' + id)))
    window.dispatchEvent(new StorageEvent('storage', { key }))
  }, { key: HIDDEN_ICONS_KEY, ids })
  await resize(1180)
  await expect(icons).toHaveCount(11)
  await expect(first.locator('.more-sources')).toHaveCount(0)
  await resize(930)
  await expect(more).toBeVisible()
  await expect(icons).toHaveCount(5)
  const title = first.locator('.title')
  // A shorter title arriving later leaves room for all the sources at this same row width.
  const original = await title.innerText()
  await title.evaluate(node => { node.textContent = 'Pilot' })
  await expect(icons).toHaveCount(11)
  await title.evaluate((node, text) => { node.textContent = text }, original)
  await expect(more).toBeVisible()
  const before = await title.evaluate(node => node.getBoundingClientRect().width)
  await more.press('Enter')
  await expect(icons).toHaveCount(11)
  await expect(rows.nth(1).locator('.src')).toHaveCount(5)
  await expect(first.locator('.episode-link')).toHaveAttribute('aria-label', /\S/)
  await expect(page).toHaveURL(/\/title\//)
  const less = first.getByRole('button', { name: 'Show less' })
  await expect(less).toHaveAttribute('aria-expanded', 'true')
  expect(await title.evaluate(node => node.getBoundingClientRect().width)).toBeLessThan(before)
  await expect(icons.nth(5)).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(more).toBeFocused()
  await more.click()
  await expect(icons).toHaveCount(11)
  await less.click()
  await expect(icons).toHaveCount(5)
  expect(await title.evaluate(node => node.getBoundingClientRect().width)).toBe(before)
  await resize(1180)
  await expect(icons).toHaveCount(11)
  await expect(first.locator('.more-sources')).toHaveCount(0)
  await rows.evaluateAll(elements => { for (const element of elements) (element as HTMLElement).style.width = '' })
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 730 })
    await page.evaluate(rtl => { document.documentElement.dir = rtl ? 'rtl' : 'ltr' }, width === 320)
    await expect(more).toBeVisible()
    await more.click()
    await expect(icons).toHaveCount(11)
    const outside = await first.evaluate(row => {
      const bounds = row.getBoundingClientRect()
      return [...row.querySelectorAll('.src, .more-sources, .date, .episode-rating, .title')].filter(node => {
        const box = node.getBoundingClientRect()
        return box.left < bounds.left - 1 || box.right > bounds.right + 1 || box.top < bounds.top - 1 || box.bottom > bounds.bottom + 1
      }).map(node => node.className)
    })
    expect(outside).toEqual([])
    await less.click()
  }
  await hide([0, 1, 2, 3, 4, 5])
  await expect(first.locator('.more-sources')).toHaveCount(0)
  await expect(icons).toHaveCount(5)
  expect(await icons.evaluateAll(nodes => new Set(nodes.map(node => node.getBoundingClientRect().top)).size)).toBe(1)
  await hide([0])
  await expect(first.locator('.more-sources')).toHaveText('+5 sources')
  await hide([1])
  await expect(icons.first()).toHaveAttribute('title', 'Watch on Studio 1')
  await page.setViewportSize({ width: 610, height: 730 })
  await expect(icons).toHaveCount(10)
  await page.setViewportSize({ width: 320, height: 730 })
  await expect(first.locator('.more-sources')).toHaveText('+5 sources')
  await hide([])
  await more.click()
  const destination = await icons.last().getAttribute('href')
  await icons.last().click()
  await expect.poll(() => watchSegments(page.url())[2]).toBe(watchSegments(destination!)[2])
  expect(errors).toEqual([])
})

test('the relation graph is fetched only on demand and can close while its code is in flight', async ({ page }) => {
  const assets = join(dir, 'assets')
  const chunks = readdirSync(assets).filter(name => name.endsWith('.js') &&
    readFileSync(join(assets, name), 'utf8').includes('react-flow__renderer'))
  expect(chunks, 'the production graph renderer is present').toHaveLength(1)
  const url = origin + '/assets/' + chunks[0]
  const asked: string[] = []
  page.on('request', request => { if (request.url() === url) asked.push(url) })
  await page.goto(`${origin}/title/ag:(anilist:900020)`)
  const open = page.locator('[data-franchise-open]')
  await expect(open).toBeVisible({ timeout: 30_000 })
  expect(asked, 'a title can be read without loading its graph').toHaveLength(0)
  const held = Promise.withResolvers<void>()
  await page.route(url, async route => { await held.promise; await route.continue() })
  try {
    await open.click()
    await expect.poll(() => asked.length).toBe(1)
    await page.locator('[data-franchise] .close').click()
    await expect(page.locator('[data-franchise]')).toHaveCount(0)
  } finally {
    held.resolve()
  }
  await open.click()
  await expect(page.locator('[data-franchise] .work-node').first()).toBeVisible({ timeout: 15_000 })
  await expect(page.locator('[data-franchise] .react-flow__renderer')).toHaveCSS('position', 'absolute')
  expect(asked).toHaveLength(1)
})

test('a hidden episode can be revealed without opening playback on both the title and its preview', async ({ page }) => {
  test.setTimeout(90_000)
  await page.addInitScript(() => localStorage.setItem('stub.episodes.hide-spoilers', 'on'))
  for (const [route, width] of [['title', 1440], ['media', 390]] as const) {
    await page.setViewportSize({ width, height: 860 })
    await page.goto(origin + '/' + route + '/tmdb:93405-s1')
    const episodes = (route === 'title' ? page.locator('[data-episodes]') : modal(page)).locator('.episode:not(.placeholder)')
    const first = episodes.first()
    const reveal = first.getByRole('button', { name: 'Show episode 1 details', exact: true })
    await expect(reveal).toBeVisible({ timeout: 30000 })
    await expect(first.locator('.description')).toHaveCount(0)
    await expect(first.locator('.episode-link')).toHaveAccessibleName('Episode 1')
    const url = page.url()
    if (route === 'title') await reveal.press('Enter')
    else await reveal.click()
    await expect(first.locator('.description')).toHaveText(/\S/, { timeout: 15000 })
    await expect(first.locator('.episode-details')).toHaveAttribute('aria-expanded', 'true')
    await expect(first.locator('.episode-link')).toHaveAccessibleName('1 Red Light, Green Light')
    await first.getByRole('button', { name: 'Hide episode 1 details', exact: true }).click()
    await expect(first.locator('.description')).toHaveCount(0)
    await expect(reveal).toBeVisible()
    expect(page.url()).toBe(url)
  }
})

test('a guide adds filler and recap badges to real episode rows in the page and preview', async ({ page }) => {
  test.setTimeout(100_000)
  await page.addInitScript(() => localStorage.setItem('stub.episodes.hide-spoilers', 'on'))
  for (const [route, width] of [['title', 1440], ['media', 390]] as const) {
    await page.setViewportSize({ width, height: 860 })
    await page.goto(origin + '/' + route + '/ag:(anilist:1,mal:1)')
    const episodes = (route === 'title' ? page.locator('[data-episodes]') : modal(page)).locator('.episode:not(.placeholder)')
    await expect(episodes.nth(1).locator('.episode-kind')).toHaveText('Filler', { timeout: 30_000 })
    await expect(episodes.nth(2).locator('.episode-kind')).toHaveText('Recap')
    await expect(episodes.first().locator('.episode-kind')).toHaveCount(0)
    await expect(episodes.nth(1).locator('.episode-link')).toHaveAccessibleName('Episode 2, Filler')
    await expect(episodes.nth(1).locator('.episode-kind')).toBeVisible()
    await expect(episodes.nth(1)).not.toContainText('Misunderstandings')
    await episodes.nth(1).getByRole('button', { name: 'Show episode 2 details' }).click()
    await expect(episodes.nth(1)).toContainText('Misunderstandings')
    await expect(episodes.nth(1).locator('.episode-kind')).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0)
  }
})

test('AniList discussions load only on request, keep spoiler replies folded and use canonical links', async ({ page }) => {
  test.setTimeout(90_000)
  const reads: object[] = []
  const topic = { id: 80168, title: 'Thoughts on episode one', replyCount: 1, mediaCategories: [{ id: 1 }] }
  const pageInfo = { hasNextPage: false }
  await page.route('https://graphql.anilist.co/', route => {
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type' }
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
    const { query, variables } = route.request().postDataJSON()
    if (!query.includes('TitleDiscussion')) return route.abort()
    reads.push(variables)
    const data = query.includes('TitleDiscussions(')
      ? { Page: { pageInfo, threads: [topic] } }
      : {
        Thread: { ...topic, body: 'Opening post' },
        Page: { pageInfo, threadComments: [{
          threadId: topic.id, id: 1, user: { name: 'Test reader' }, comment: '~!The surprise!~', likeCount: 1, createdAt: 1_700_000_000,
        }] },
      }
    return route.fulfill({ headers, json: { data } })
  })
  await page.goto(origin + '/title/ag:(anilist:1,mal:1)')
  const section = page.locator('[data-discussions]')
  const toggle = section.getByRole('button', { name: 'AniList discussions' })
  await expect(toggle).toHaveAttribute('aria-expanded', 'false', { timeout: 30_000 })
  await expect(page.locator('[data-episodes] .episode:not(.placeholder)').first()).toBeVisible({ timeout: 30_000 })
  expect(reads).toEqual([])
  await toggle.press('Enter')
  const thread = section.getByRole('button', { name: topic.title })
  await expect(thread).toBeVisible()
  await expect(section.getByRole('link', { name: 'Open AniList' })).toHaveAttribute('href', 'https://anilist.co/forum/thread/80168')
  expect(reads).toEqual([{ media: 1, page: 1 }])
  await page.setViewportSize({ width: 320, height: 844 })
  await thread.click()
  await expect(section).toContainText('Opening post')
  await expect(section).not.toContainText('The surprise')
  expect(reads).toEqual([{ media: 1, page: 1 }, { thread: 80168, page: 1 }])
  await section.getByRole('button', { name: /Spoiler|Show spoiler/i }).click()
  await expect(section).toContainText('The surprise')
  expect(await overflowX(page)).toBe(0)
  await toggle.click()
  await expect(thread).toHaveCount(0)
})

test('one permitted list read places friends only beside the reached episode and clearing access removes them', async ({ page }) => {
  test.setTimeout(90_000)
  await page.addInitScript(value => {
    if (window !== top) return
    localStorage.setItem('spec.social', JSON.stringify(value))
    localStorage.setItem('stub.episodes.hide-spoilers', 'on')
    Object.assign(window, { specFriendNames: ['Lex', 'Mina', 'Ravi', 'Sam'] })
  }, NO_SOCIAL_ACCESS)
  const reads: object[] = []
  await page.route('https://graphql.anilist.co/', route => {
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type' }
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
    const { query, variables } = route.request().postDataJSON()
    if (!query.includes('FriendList')) return route.abort()
    reads.push(variables)
    const lists = [{ entries: [{ mediaId: 1, status: 'CURRENT', private: false, progress: 2, media: { idMal: 1, episodes: 26 } }] }]
    return route.fulfill({ headers, json: { data: { MediaListCollection: { lists, hasNextChunk: false } } } })
  })
  await page.goto(origin + '/title/ag:(anilist:1,mal:1)')
  const rows = page.locator('[data-episodes] .episode:not(.placeholder)')
  await expect(rows.nth(2)).toBeVisible({ timeout: 30_000 })
  const markers = rows.locator('[data-friends=episode]')
  await expect(markers).toHaveCount(0)
  expect(reads).toEqual([])
  const grant = (on: boolean) => page.evaluate(value => localStorage.setItem('spec.social', JSON.stringify(value)),
    { ...NO_SOCIAL_ACCESS, friends: true, friendLinks: on ? ['anilist.co'] : [] })
  await grant(true)
  await expect.poll(() => reads.length, { timeout: 10_000 }).toBe(1)
  await expect(page.locator('[data-friends=title]')).toContainText('Lex')
  await expect(markers, 'hidden episodes remain covered').toHaveCount(0)
  await rows.nth(1).getByRole('button', { name: 'Show episode 2 details' }).click()
  await expect(rows.nth(1).getByRole('img', { name: /Watched by Lex.*Sam/ })).toBeVisible({ timeout: 12_000 })
  await expect(markers).toHaveCount(1)
  await expect(markers.locator('bdi')).toHaveText(['L', 'M', 'R', '+1'])
  for (const width of [320, 390, 1280]) {
    await page.setViewportSize({ width, height: 844 })
    await markers.scrollIntoViewIfNeeded()
    const inside = await markers.evaluate(marker => {
      const box = marker.getBoundingClientRect()
      const thumbnail = marker.closest('.thumbnail')!
      const photo = thumbnail.getBoundingClientRect()
      const hide = thumbnail.querySelector('.episode-details svg')!.getBoundingClientRect()
      return box.left >= photo.left && box.right <= photo.right && box.top > hide.bottom && box.bottom <= photo.bottom
    })
    expect(inside, 'the friend initials fit below the spoiler control at ' + width).toBe(true)
  }
  await grant(false)
  await expect(markers).toHaveCount(0)
  expect(reads).toHaveLength(1)
})

test('a lost connection keeps the local list and recently visited titles available, then restores live details', async ({ page }) => {
  test.setTimeout(130_000)
  const stub = siteOrigin('stub')
  await page.route(url => url.href.startsWith(stub), route => route.continue())
  await page.setViewportSize({ width: 1440, height: 900 })
  const saved = await trackOnPage(page, stub, SPEC_RATED)
  const book = await trackOnPage(page, stub, CHAINSAW_MAN)
  const recent = 'Spec Sequel'
  await page.goto(`${stub}/media/${SEQUEL}`)
  await expect(modal(page).locator('h2.title')).toHaveText(recent, { timeout: 30_000 })
  await expect(modal(page)).toContainText('The journey goes on.')
  await page.context().setOffline(true)
  const banner = page.locator('[data-offline-banner]')
  await expect(banner).toContainText('Offline')
  await expect(modal(page).locator('[data-offline-title]')).toContainText(recent)
  await expect(modal(page)).toContainText('The journey goes on.')
  await expect(modal(page).locator('iframe, .tracking-compact, video')).toHaveCount(0)
  const historyLength = await page.evaluate(() => history.length)
  await page.keyboard.press('Escape')
  await expect(page).toHaveURL(stub + '/')
  expect(await page.evaluate(() => history.length)).toBe(historyLength)
  await banner.getByRole('link', { name: 'My list' }).click()
  await expect(page).toHaveURL(stub + '/list')
  await expect(page.locator('main')).toContainText(book, { timeout: 12_000 })
  await expect(card(page, saved).locator('.title')).toHaveText(saved)
  await expect(card(page, book).locator('.title')).toHaveText(book)
  await expect(card(page, recent)).toHaveCount(0)
  await expect(page.locator('[data-recent] a').first()).toHaveText(recent)
  await expect(page.locator('.item button, .item img')).toHaveCount(0)
  await page.getByRole('textbox', { name: 'Search by title' }).fill(saved)
  await expect(page.locator('.item')).toHaveCount(1)
  await page.getByRole('textbox', { name: 'Search by title' }).fill('')
  await page.setViewportSize({ width: 375, height: 780 })
  expect(await overflowX(page)).toBe(0)
  await card(page, book).locator('.title').click()
  await expect(page.locator('[data-offline-title]')).toContainText(book)
  await expect(page.locator('[data-offline-title]')).toContainText('Chapter 1')
  await expect(page.locator('.tracking-compact, iframe[src*="ftube"]')).toHaveCount(0)
  await page.goBack()
  await page.locator('[data-recent] a').first().click()
  await expect(page.locator('[data-offline-title]')).toContainText(recent)
  expect(await overflowX(page)).toBe(0)
  await page.context().setOffline(false)
  await expect(banner).toHaveCount(0)
  await expect(heading(page)).toHaveText(recent, { timeout: 30_000 })
  await expect(titleRow(page).locator('[data-chip="stub"]')).toBeVisible({ timeout: 30_000 })
  await expect(page.locator('[data-offline-title]')).toHaveCount(0)
})
