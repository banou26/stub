import type { AddressInfo } from 'node:net'
import type { Frame, Locator, Page } from '@playwright/test'
import type { UiHost, UiSurface } from '../src/plugin-sdk'

import { expect, test } from '@playwright/test'
import { createReadStream, existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, extname, join, relative, resolve } from 'node:path'
import { build } from 'vite-plus'

import { STREAMING_ORIGINS } from '../src/sources/streaming/services'
import { builtInSources } from '../src/sources/built-in'
import { PLUGIN_VALUES_KEY } from '../src/plugin-list'
import { shortenPath, SHORT_PATH } from '../src/utils/share-link'
import { CONFIGURED_SOURCE, PANEL_SOURCE, SPEC_CONFIGURED_KEY, SPEC_NO_TEMPORARY_KEY } from './fake-plugins'
import { catalogues, english, englishIn, LANGUAGE_KEY, offerEveryLanguage, PSEUDO } from './languages'
import { drawMontserrat } from './montserrat'
import { NO_SOCIAL_ACCESS as NOTHING } from './social-access'
import { expectNoSocialErrors } from './social-errors'
import { websitePrompts } from './website-prompts'

const ALL = builtInSources.length
const builtInOrder = ['Crunchyroll', 'Prime Video', 'Netflix',
  ...[...STREAMING_ORIGINS].map(origin => builtInSources.find(s => s.origin === origin)!.name)]

// The settings page as anime.fkn.app serves it: the app build, every path that is not a file answered
// with index.html as Pages does, and every request that leaves this origin refused, so nothing reaches
// FKN or any site. That is also why a sign out only shows its half on this device (the cookie half is
// FKN's, pinned in tests/unit), and why the build swaps the plugin runtime for tests/fake-plugins.ts:
// a real install would wait on FKN forever; Social's package answers from this browser's storage the same way
// (tests/fake-social.ts). Every catalogue and the pseudo-language are offered (tests/languages.ts), so
// a test picks one by its setting, and a browser in English, as every other test's, gets English.

const ROOT = join(import.meta.dirname, '..')
const TYPES: Record<string, string> = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png',
  '.ico': 'image/x-icon', '.svg': 'image/svg+xml',
}

let dir: string
let server: Server
let origin: string

// the build's file at a request's path, else index.html, as Pages answers
const servedFile = (url: string) => {
  const file = join(dir, decodeURIComponent(new URL(url, 'http://app').pathname))
  return !relative(dir, file).startsWith('..') && existsSync(file) && statSync(file).isFile() ? file : join(dir, 'index.html')
}

test.beforeAll(async () => {
  test.setTimeout(300_000)
  dir = mkdtempSync(join(tmpdir(), 'stub-settings-'))
  const plugins = join(ROOT, 'src', 'plugins')
  await build({
    configFile: join(ROOT, 'vite.config.ts'),
    root: ROOT,
    logLevel: 'error',
    build: { outDir: dir, emptyOutDir: true },
    plugins: [websitePrompts, offerEveryLanguage(), {
      name: 'spec-fake-plugins',
      enforce: 'pre',
      resolveId: (source, importer) => importer && resolve(dirname(importer), source) === plugins ? join(ROOT, 'tests', 'fake-plugins.ts') : undefined,
    }, {
      name: 'spec-fake-social',
      enforce: 'pre',
      resolveId: (source, importer) => source === '@fkn/lib/packages' && importer?.includes('/@banou/social/') ? join(ROOT, 'tests', 'fake-social.ts') : undefined,
    }, {
      name: 'spec-interface',
      enforce: 'pre',
      resolveId(source, importer) {
        if (source === '@fkn/lib' && (importer?.endsWith('/interfaces/mount.ts') || importer?.endsWith('/settings/appearance.tsx'))) return '\0spec:interface'
        if (source === '../worker' && importer?.endsWith('/interfaces/navigation.ts')) return '\0spec:interface'
      },
      load: id => id === '\0spec:interface' ? 'export const packages = window.specInterface, trackingDevice = () => packages?.trackingDevice()' : undefined,
    }],
  })

  server = createServer((request, response) => {
    const served = servedFile(request.url ?? '/')
    response.writeHead(200, { 'content-type': TYPES[extname(served)] ?? 'application/octet-stream' })
    createReadStream(served).pipe(response)
  })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  // one of stub's own sites, where a link opened as the top page adds its sources
  origin = `http://stub.localhost:${(server.address() as AddressInfo).port}`
})

test.afterAll(async () => {
  await new Promise(resolve => server ? server.close(resolve) : resolve(undefined))
  if (dir) rmSync(dir, { recursive: true, force: true })
})

test.beforeEach(async ({ page }) => {
  await page.route(url => !url.href.startsWith(origin), route => route.abort())
})

test('Home and Settings stay quiet until My list needs a connected tracker, and Not now survives a reload', async ({ page }) => {
  const questions: string[][] = []
  let answer!: (allowed: boolean) => void
  const decision = new Promise<boolean>(resolve => { answer = resolve })
  await page.exposeFunction('specWebsiteCard', (reasons: string[]) => {
    questions.push(reasons)
    return decision
  })
  await page.addInitScript(() => { localStorage.setItem('stub.sessions', '["anilist","simkl"]') })
  await page.goto(origin)
  await expect(page.getByRole('heading', { name: 'Popular movies', exact: true })).toBeVisible({ timeout: 15000 })
  await page.getByRole('link', { name: 'Settings', exact: true }).first().click()
  const account = page.locator('[data-account="simkl"]')
  await expect(account.getByRole('button', { name: 'Sign in' })).toBeEnabled({ timeout: 15000 })
  await page.getByRole('link', { name: 'Privacy', exact: true }).first().click()
  await expect(page.getByRole('heading', { name: 'Privacy', exact: true })).toBeVisible()
  expect(questions).toEqual([])
  expect(await page.evaluate(() => localStorage.getItem('stub.website-prompts'))).toBeNull()
  await page.getByRole('link', { name: 'My list', exact: true }).first().click()
  await expect(page.getByRole('heading', { name: 'My list', exact: true })).toBeVisible()
  await expect.poll(() => questions).toEqual([[
    ...Array(4).fill('Read and update your lists'), ...Array(2).fill('Play episodes and films'),
    ...Array(2).fill('Open chapters'), 'Find a scene from a picture',
  ]])
  await page.getByRole('link', { name: 'Privacy', exact: true }).first().click()
  await expect(page.getByRole('heading', { name: 'Privacy', exact: true })).toBeVisible()
  answer(false)
  await page.getByRole('link', { name: 'Settings, under Sources' }).first().click()
  const retry = account.getByRole('button', { name: 'Retry' })
  await expect(retry).toBeEnabled({ timeout: 15000 })
  await page.reload()
  await expect(retry).toBeEnabled({ timeout: 15000 })
  await page.evaluate(() => { window.dispatchEvent(new Event('focus')) })
  expect(questions).toHaveLength(1)
  await retry.click()
  await expect.poll(() => questions[1]).toEqual(['Read and update your lists'])
  await expect(retry).toBeEnabled()
})

test('Tracking waits until an export uses a connected list before asking for access', async ({ page }) => {
  const questions: string[][] = []
  await page.exposeFunction('specWebsiteCard', (reasons: string[]) => {
    questions.push(reasons)
    return false
  })
  await page.addInitScript(() => { localStorage.setItem('stub.sessions', '["mal"]') })
  await page.goto(`${origin}/settings#tracking`)
  await page.getByRole('button', { name: 'Export My list' }).click()
  const form = page.locator('[data-setting="tracking-activity"] fieldset')
  await form.getByRole('checkbox', { name: 'MyAnimeList' }).check()
  expect(questions).toEqual([])
  await form.getByRole('button', { name: 'View JSON' }).click()
  await expect.poll(() => questions.length, { timeout: 15_000 }).toBe(1)
  expect(questions[0]).toContain('Read and update your lists')
})

const CATEGORIES = ['Sources', 'Plugins', 'Tracking', 'Playback', 'Appearance', 'Language']
const HOUR = 3_600_000

// what stub keeps in this browser, the API keys an older stub kept, and one key that belongs to nobody
const SEED = {
  'stub.apikeys': JSON.stringify({ omdb: 'a-key-for-the-spec' }),
  'stub-enabled-plugins': JSON.stringify(['npm:@banou/spec-example']),
  'stub.sessions': JSON.stringify(['anilist', 'mal']),
  'stub.site-status': JSON.stringify({
    crunchyroll: { state: 'signed-in', checkedAt: Date.now() - 2 * HOUR },
    anilist: { state: 'signed-in', checkedAt: Date.now() },
    mal: { state: 'signed-in', checkedAt: Date.now() },
  }),
  'not-stub': 'kept',
}

const readLocal = (page: Page): Promise<Record<string, string>> => page.evaluate(() =>
  Object.fromEntries(Array.from({ length: localStorage.length }, (_, index) => localStorage.key(index)!).map(key => [key, localStorage.getItem(key)!])))

/** Loads a page of the app, writes what stub keeps, and opens the settings page on it. */
const seeded = async (page: Page, path = '/settings') => {
  await page.goto(`${origin}/legal`)
  await page.evaluate(seed => { for (const [key, value] of Object.entries(seed)) localStorage.setItem(key, value) }, SEED)
  await page.goto(`${origin}${path}`)
  await expect(panel(page)).toBeVisible()
}

const categories = (page: Page) => page.getByRole('navigation', { name: 'Settings categories' })
const panel = (page: Page | Frame) => page.locator('[data-section]')
const sourceSwitches = (page: Page) => page.getByRole('switch', { name: / source$/ })
const scrollY = (page: Page) => page.evaluate(() => window.scrollY)
const overflowX = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
const headerBottom = (page: Page) => page.locator('header').first().evaluate(header => header.getBoundingClientRect().bottom)

// the owner, 2026-10-25 (HOR-1019): "I think we can completely remove that Accounts category and also merge it with the Sources category"
test('the page lists every category and shows Sources alone, its cards holding the sign-ins, without the FKN row or Data', async ({ page }) => {
  await page.goto(`${origin}/settings`)
  await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible()
  await expect(categories(page).getByRole('link')).toHaveText(CATEGORIES)
  for (const title of CATEGORIES) await expect(categories(page).getByRole('link', { name: title })).toHaveAttribute('href', `#${title.toLowerCase()}`)
  await expect(panel(page)).toHaveCount(1)
  await expect(panel(page)).toHaveAttribute('data-section', 'sources')
  await expect(panel(page).getByRole('heading', { level: 2 })).toHaveText('Sources')
  // Simkl also has its own account control.
  await expect(page.locator('[data-source] [data-account]'), 'the header shows the FKN account, so this page does not').toHaveCount(8)
  await expect(page.locator('[data-account="fkn"]')).toHaveCount(0)
  await expect(page.getByRole('heading', { name: /^(Accounts|Data|Plugins|Tracking|Playback|Appearance|Language)$/ })).toHaveCount(0)
})

/** Clicks a category, and checks it alone is shown, marked, below the header, with the page still at the top. */
const picks = async (page: Page, title: string) => {
  await categories(page).getByRole('link', { name: title }).click()
  // plugin-url.ts writes the added sources into the query, which the fragment follows
  await expect(page).toHaveURL(new RegExp(`/settings(\\?[^#]*)?#${title.toLowerCase()}$`))
  await expect(categories(page).locator('a[aria-current="true"]'), 'the list marks the category it shows, and only it').toHaveText([title])
  await expect(panel(page)).toHaveCount(1)
  await expect(panel(page).getByRole('heading', { level: 2 })).toHaveText(title)
  expect(await scrollY(page), 'the page stays at the top').toBe(0)
  expect((await panel(page).boundingBox())!.y).toBeGreaterThanOrEqual(await headerBottom(page))
}

test('clicking Playback shows Playback and hides Sources, and back, from the top even when scrolled', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 500 })
  await seeded(page)
  await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }))
  expect(await scrollY(page), 'Sources is taller than the window').toBeGreaterThan(0)
  await picks(page, 'Playback')
  await expect(page.locator('[data-source]'), 'Sources is hidden').toHaveCount(0)
  await picks(page, 'Plugins')
  await expect(page.locator('[data-plugin]'), 'the seeded source is listed').toHaveCount(1)
  await expect(page.locator('[data-source]'), 'Sources is hidden').toHaveCount(0)
  await picks(page, 'Sources')
  await expect(page.locator('[data-plugin]'), 'added packages live in Plugins').toHaveCount(0)
  await expect(sourceSwitches(page), 'every source stub ships with, each with a switch').toHaveCount(ALL)
  await expect(page.locator('[data-account="anilist"]')).toBeVisible()
  await expect(panel(page).locator('input[type="password"]'), 'no key form').toHaveCount(0)
  await page.goBack()
  await expect(panel(page), 'back returns to the category before').toHaveAttribute('data-section', 'plugins')
})

// the owner, 2026-10-10: "display all of the native sources and make the user able to disable/enable
// them. By default obviously all enabled."
test('every source stub ships with is on by default, and one turned off stays off across a reload', async ({ page }) => {
  await page.clock.install()
  await page.goto(`${origin}/settings#sources`)
  const simkl = page.getByRole('switch', { name: 'Simkl source', exact: true })
  // from the top of the page, not of the window: a click scrolls its target into view first
  const firstTop = () => sourceSwitches(page).first().evaluate(input => input.getBoundingClientRect().top + window.scrollY)
  await expect(page.getByRole('switch', { name: / source$/, checked: true })).toHaveCount(ALL)
  await expect(page.getByText(`All ${ALL} on`, { exact: true })).toBeVisible()
  const top = await firstTop()

  const account = page.locator('[data-account="simkl"]')
  const login = account.getByRole('button', { name: /Sign in|Connect/ }).first()
  // This suite refuses the broker. Exercise the offline fallback without waiting
  // eight real seconds for Stub to finish choosing the sign-in window.
  await expect(login).toHaveAttribute('aria-busy', 'true')
  await expect(login).toBeDisabled()
  await page.clock.fastForward(8_000)
  await expect(login).toBeEnabled()
  await expect(login).not.toHaveAttribute('aria-busy', 'true')
  await simkl.click()
  await expect(simkl).not.toBeChecked()
  await expect(login).toBeDisabled()
  await expect(page.getByText(`${ALL - 1} of ${ALL} on`, { exact: true })).toBeVisible()
  expect(await firstTop(), 'turning one off moves nothing under the pointer').toBe(top)
  expect(await page.evaluate(() => localStorage.getItem('stub.sources.disabled'))).toBe('["simkl"]')

  await page.reload()
  await expect(simkl, 'kept in this browser').not.toBeChecked()
  await expect(page.locator('[data-source="simkl"]')).toHaveClass(/\boff\b/)
  await expect(page.getByRole('switch', { name: / source$/, checked: true })).toHaveCount(ALL - 1)
  const turnAllOn = page.getByRole('button', { name: 'Turn all on' })
  await turnAllOn.focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('switch', { name: / source$/, checked: true })).toHaveCount(ALL)
  await expect(turnAllOn, 'the button stays, so the keyboard stays on it').toBeFocused()
  expect(await firstTop(), 'and turning all on moves nothing either').toBe(top)
  expect(await page.evaluate(() => localStorage.getItem('stub.sources.disabled'))).toBeNull()
})

test('searching sources keeps switches usable, hides reorder actions in partial lists and keeps plugin rows in Plugins', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await withSources(page, [CONFIGURED_SOURCE])
  await expect(panel(page).locator('[data-plugin]')).toHaveCount(0)
  const search = panel(page).getByRole('searchbox', { name: 'Search sources' })
  await search.fill('crunchyroll.com')
  const result = panel(page).locator('[data-source]:visible')
  await expect(result).toHaveCount(1)
  await expect(result.getByRole('heading')).toHaveText('Crunchyroll')
  await expect(result.locator('.order, .grip')).toHaveCount(0)
  const icon = result.getByRole('switch', { name: 'Crunchyroll icon' })
  await icon.click()
  await expect(icon).not.toBeChecked()
  await expect(result.getByRole('switch', { name: 'Crunchyroll source' })).toBeChecked()
  await search.fill('no such source')
  await expect(panel(page).getByText('No results found.')).toBeVisible()
  await panel(page).getByRole('button', { name: 'Clear search' }).click()
  await expect(search).toBeFocused()
  await expect(page.locator('ol.play-order .grip').first()).toBeVisible()
  await expect(page.getByRole('switch', { name: 'Crunchyroll icon' })).not.toBeChecked()
})

test('a keyboard reaches the categories and switches between them', async ({ page }) => {
  await page.goto(`${origin}/settings`)
  await categories(page).getByRole('link', { name: 'Sources' }).focus()
  await page.keyboard.press('Tab')
  await expect(categories(page).getByRole('link', { name: 'Plugins' })).toBeFocused()
  await expect(categories(page).getByRole('link', { name: 'Plugins' })).toHaveCSS('outline-style', 'solid')
  await page.keyboard.press('Enter')
  await expect(panel(page)).toHaveAttribute('data-section', 'plugins')
  await expect(categories(page).getByRole('link', { name: 'Plugins' })).toHaveAttribute('aria-current', 'true')
  await page.keyboard.press('Tab')
  await expect(categories(page).getByRole('link', { name: 'Tracking' })).toBeFocused()
})

test('a link or a reload on #playback lands on Playback, and the header link or a category that is gone lands on Sources', async ({ page }) => {
  await page.goto(`${origin}/settings#playback`)
  await expect(panel(page)).toHaveAttribute('data-section', 'playback')
  await page.reload()
  await expect(panel(page)).toHaveAttribute('data-section', 'playback')
  await page.locator('header').getByRole('link', { name: 'Settings' }).click()
  await expect(page, 'the header\'s Settings link drops the fragment').toHaveURL(/\/settings(\?[^#]*)?$/)
  await expect(panel(page), 'and so shows Sources').toHaveAttribute('data-section', 'sources')
  await expect(categories(page).locator('a[aria-current="true"]')).toHaveText(['Sources'])
  for (const gone of ['accounts', 'data']) {
    await page.goto(`${origin}/legal`)
    await page.goto(`${origin}/settings#${gone}`)
    await expect(panel(page), gone).toHaveAttribute('data-section', 'sources')
    await expect(categories(page).locator('a[aria-current="true"]')).toHaveText(['Sources'])
  }
})

// a Home calendar's link to a tracker's sign-in (src/widget-calendar/trackers.tsx) opens /settings?source=<id>#sources
test('a link to a source\'s card brings it into view with the focus on its name, once; another source or none leaves the page as before', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 600 })
  for (const [source, name] of [['trakt', 'Trakt'], ['mal', 'MyAnimeList']] as const) {
    await page.goto(`${origin}/settings?source=${source}#sources`)
    const heading = panel(page).locator(`.card:not(.brief)[data-source="${source}"] h4`)
    await expect(heading, source).toBeFocused()
    await expect(heading).toHaveText(name)
    await expect(heading).toBeInViewport({ ratio: 1 })
    expect(await scrollY(page), `${source}: the page scrolled to it`).toBeGreaterThan(0)
    expect((await heading.boundingBox())!.y, 'below the header').toBeGreaterThanOrEqual(await headerBottom(page))
    await expect(page, 'the address as it came').toHaveURL(`${origin}/settings?source=${source}#sources`)
  }
  // once a page load: back on Sources from another category, the page opens at its top as it always did
  await picks(page, 'Playback')
  await picks(page, 'Sources')
  await expect(page.locator('h4:focus')).toHaveCount(0)
  for (const path of ['/settings?source=nothing#sources', '/settings#sources', '/settings']) {
    await page.goto(`${origin}/legal`)
    await page.goto(`${origin}${path}`)
    await expect(panel(page).locator('[data-source="trakt"]'), path).toBeVisible()
    expect(await scrollY(page), `${path}: at the top`).toBe(0)
    expect(await page.evaluate(() => document.activeElement === document.body), `${path}: the focus where a load leaves it`).toBe(true)
    await expect(page).toHaveURL(`${origin}${path}`)
  }
})

test('on a phone the categories are a row above the panel, the page stays at the top, and never scrolls sideways', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await seeded(page, '/settings#sources')
  const nav = await categories(page).boundingBox()
  expect(nav!.y + nav!.height).toBeLessThanOrEqual((await panel(page).boundingBox())!.y)
  for (const link of await categories(page).getByRole('link').all()) await expect(link).toBeInViewport()
  expect(await scrollY(page), 'a load on a category does not scroll to it').toBe(0)
  for (const title of [...CATEGORIES.slice(1), 'Sources']) {
    await picks(page, title)
    expect(await overflowX(page), title).toBeLessThanOrEqual(0)
  }
})

test('on a wide screen each Playback selector sits beside its label', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto(`${origin}/settings#playback`)
  const fields = panel(page).getByRole('combobox')
  await expect(fields).toHaveCount(3)
  const misplaced = await fields.evaluateAll(fields => fields.flatMap(field => {
    const label = document.getElementById(field.getAttribute('aria-labelledby')!)!
    const box = field.getBoundingClientRect()
    const heading = label.getBoundingClientRect()
    return heading.right <= box.left && heading.bottom > box.top && box.bottom > heading.top ? [] : [label.textContent]
  }))
  expect(misplaced).toEqual([])
})

test('every Settings select draws its own inset chevron and all six categories fit without overflow', async ({ page }) => {
  await page.goto(`${origin}/legal`)
  for (const [dir, hash, count] of [
    ['ltr', '#sources', 1],
    ['ltr', '#playback', 3],
    ['ltr', '#language', 2],
    ['rtl', '#playback', 3],
  ] as const) {
    await page.evaluate(value => localStorage.setItem('stub.language', value), dir === 'rtl' ? 'ar' : 'en')
    await page.goto(`${origin}/settings${hash}`)
    await expect(panel(page).locator('select')).toHaveCount(count)
    const checks = await panel(page).locator('select').evaluateAll(selects => selects.map(select => {
      const style = getComputedStyle(select)
      const isRtl = style.direction === 'rtl'
      return {
        appearance: style.appearance,
        bgImage: style.backgroundImage,
        bgPosX: style.backgroundPositionX,
        endPad: parseFloat(isRtl ? style.paddingLeft : style.paddingRight),
        isRtl,
      }
    }))
    for (const check of checks) {
      expect(check.appearance).toBe('none')
      expect(check.bgImage).toContain('data:image/svg+xml')
      expect(check.endPad).toBeGreaterThanOrEqual(30)
      expect(check.bgPosX).toBe(check.isRtl ? '10px' : 'calc(100% - 10px)')
    }
  }
  await page.evaluate(() => localStorage.setItem('stub.language', 'en'))
  for (const width of [320, 390, 1440]) {
    await page.setViewportSize({ width, height: 844 })
    await page.goto(`${origin}/settings#sources`)
    for (const title of CATEGORIES.slice(1)) {
      await picks(page, title)
      expect(await overflowX(page), `${width}px ${title}`).toBeLessThanOrEqual(0)
    }
    await picks(page, 'Sources')
    expect(await overflowX(page), `${width}px Sources`).toBeLessThanOrEqual(0)
  }
})

test('Playback preferences and the separate spoiler controls survive a reload', async ({ page }) => {
  await page.goto(`${origin}/settings#playback`)
  await expect(panel(page)).toHaveAttribute('data-section', 'playback')
  const autoplay = page.getByRole('switch', { name: 'Autoplay next episode', exact: true })
  const openInNewTab = page.getByRole('switch', { name: 'Open episodes in a new tab', exact: true })
  const blurEpisodeScores = page.getByRole('switch', { name: 'Blur episode ratings', exact: true })
  const spoilers = page.getByRole('switch', { name: 'Hide episode spoilers' })
  await expect(spoilers).not.toBeChecked()
  const filler = page.getByRole('switch', { name: 'Skip filler during autoplay' })
  const skips = page.getByRole('switch', { name: 'Skip repeated openings, endings and recaps' })
  const completion = page.getByRole('switch', { name: 'Mark as watched at 85%', exact: true })
  await expect(page.getByRole('switch')).toHaveCount(8)
  await expect(completion).toBeChecked()
  await completion.uncheck()
  await expect(filler).not.toBeChecked()
  await expect(skips).not.toBeChecked()
  await filler.check()
  await skips.check()
  await expect(autoplay).toBeChecked()
  await expect(openInNewTab).not.toBeChecked()
  await expect(blurEpisodeScores).toBeChecked()
  await expect(panel(page).locator('p'), 'labels only, and the play order is on the source cards').toHaveCount(0)

  await autoplay.click()
  await openInNewTab.click()
  await blurEpisodeScores.click()
  await expect(autoplay).not.toBeChecked()
  await expect(openInNewTab).toBeChecked()
  await expect(blurEpisodeScores).not.toBeChecked()
  expect(await page.evaluate(() => localStorage.getItem('stub.player.autoplay'))).toBe('off')
  expect(await page.evaluate(() => localStorage.getItem('stub.episodes.open-in-new-tab'))).toBe('on')
  expect(await page.evaluate(() => localStorage.getItem('stub.episodes.blur-scores'))).toBe('off')
  await page.reload()
  await expect(autoplay, 'kept in this browser').not.toBeChecked()
  await expect(completion).not.toBeChecked()
  await completion.check()
  await expect(filler).toBeChecked()
  await expect(filler).toBeDisabled()
  await expect(skips).toBeChecked()
  await expect(skips).toBeEnabled()
  await expect(openInNewTab, 'kept in this browser').toBeChecked()
  await expect(blurEpisodeScores, 'kept in this browser').not.toBeChecked()
  await spoilers.click()
  await expect(blurEpisodeScores).toBeDisabled()
  await page.reload()
  await expect(spoilers).toBeChecked()
  await spoilers.click()
  await expect(blurEpisodeScores).toBeEnabled()
  await expect(blurEpisodeScores).not.toBeChecked()

  await autoplay.click()
  await openInNewTab.click()
  await blurEpisodeScores.click()
  await expect(autoplay).toBeChecked()
  await expect(filler).toBeEnabled()
  await filler.uncheck()
  await skips.uncheck()
  await expect(openInNewTab).not.toBeChecked()
  await expect(blurEpisodeScores).toBeChecked()
  await expect(completion).toBeChecked()
  expect(await page.evaluate(() => localStorage.getItem('stub.player.autoplay'))).toBeNull()
  expect(await page.evaluate(() => localStorage.getItem('stub.episodes.open-in-new-tab'))).toBeNull()
  expect(await page.evaluate(() => localStorage.getItem('stub.episodes.blur-scores'))).toBeNull()

  const sourceView = page.getByRole('combobox', { name: 'Watch sources view', exact: true })
  await expect(sourceView.locator('option:checked')).toHaveText('Cards')
  await sourceView.selectOption({ label: 'List' })
  expect(await page.evaluate(() => localStorage.getItem('stub.watch.source-view'))).toBe('list')
  await page.reload()
  await expect(sourceView.locator('option:checked'), 'kept in this browser').toHaveText('List')
  await sourceView.selectOption({ label: 'Cards' })
  await expect(sourceView.locator('option:checked')).toHaveText('Cards')
  expect(await page.evaluate(() => localStorage.getItem('stub.watch.source-view'))).toBeNull()
})

// STUB-352 (players start in the viewer's language): the settings a pick in a player also writes
test('Playback shows the audio and subtitles a player starts in, a pick made in a player among them, and a change is kept across a reload', async ({ page }) => {
  await page.goto(`${origin}/legal`)
  await page.evaluate(() => {
    localStorage.setItem('stub.player.audio-language', 'jpn')
    localStorage.setItem('stub.player.subtitle-language', 'Español (América Latina)')
  })
  await page.goto(`${origin}/settings#playback`)
  const audio = page.getByRole('combobox', { name: 'Audio language', exact: true })
  const subtitles = page.getByRole('combobox', { name: 'Subtitle language', exact: true })
  const always = page.getByRole('switch', { name: 'Always show subtitles', exact: true })
  await expect(audio.locator('option:checked'), 'the player\'s jpn is the Japanese row').toHaveText('Japanese')
  await expect(subtitles.locator('option:checked'), 'Crunchyroll\'s Latin American Spanish is its row').toHaveText('Latin American Spanish')
  await expect(subtitles.locator('option', { hasText: /^Spanish$/ }), 'and adds no row of its own').toHaveCount(0)
  await expect(audio.locator('option').first(), 'named as the Language section\'s Automatic').toHaveText('Automatic (English)')
  await expect(always).not.toBeChecked()

  await audio.selectOption({ label: 'Original' })
  await subtitles.selectOption({ label: 'Off' })
  await always.click()
  expect(await readLocal(page)).toMatchObject({ 'stub.player.audio-language': 'original', 'stub.player.subtitle-language': 'off', 'stub.player.always-subtitles': 'on' })
  await page.reload()
  await expect(audio.locator('option:checked'), 'kept in this browser').toHaveText('Original')
  await expect(subtitles.locator('option:checked')).toHaveText('Off')
  await expect(always).toBeChecked()

  await audio.selectOption({ label: 'Automatic (English)' })
  await subtitles.selectOption({ label: 'French' })
  const kept = await readLocal(page)
  expect(kept['stub.player.audio-language'], 'Automatic stores nothing').toBeUndefined()
  expect(kept['stub.player.subtitle-language']).toBe('fr')
})

test('Play order ranks the cards of stub\'s players and an added source, a moved card keeps the focus, and the order is kept and followed by another tab', async ({ page, context }) => {
  await page.goto(`${origin}/legal`)
  await page.evaluate(() => localStorage.setItem('stub-enabled-plugins', JSON.stringify(['npm:@spec/anime-source'])))
  await page.goto(`${origin}/settings#sources`)
  const rows = (on: Page) => on.locator('ol.play-order > li h4')
  const move = (name: string) => page.getByRole('button', { name, exact: true })
  const order = [...builtInOrder, 'Spec Anime']
  await expect(rows(page)).toHaveText(order)
  await expect(page.locator('ol.play-order > li .place')).toHaveText(order.map((_, i) => String(i + 1)))
  await expect(page.locator('ol.play-order').getByRole('button', { name: /^Move / }), 'only the sources Play tries can move').toHaveCount(order.length * 2)
  await expect(move('Move Crunchyroll up')).toHaveAttribute('aria-disabled', 'true')
  await expect(move('Move Spec Anime down')).toHaveAttribute('aria-disabled', 'true')
  await expect(move('Move Netflix down')).not.toHaveAttribute('aria-disabled')

  await move('Move Spec Anime up').focus()
  for (let step = 0; step < 3; step++) {
    await page.keyboard.press('Enter')
    order.splice(order.indexOf('Spec Anime'), 1)
    order.splice(order.length - 1 - step, 0, 'Spec Anime')
    await expect(rows(page)).toHaveText(order)
    await expect(move('Move Spec Anime up'), order.join()).toBeFocused()
  }
  await move('Move Crunchyroll up').focus()
  await page.keyboard.press('Enter')
  await expect(rows(page), 'an end button moves nothing').toHaveText(order)

  await move('Move Crunchyroll down').click()
  order.splice(0, 2, 'Prime Video', 'Crunchyroll')
  await expect(rows(page)).toHaveText(order)
  await expect(move('Move Crunchyroll down')).toBeFocused()
  const saved = JSON.parse((await page.evaluate(() => localStorage.getItem('stub.sources.play-order')))!)
  expect(saved).toEqual(order.map(name => name === 'Spec Anime' ? 'spec-anime' : builtInSources.find(source => source.name === name)!.origin))

  const other = await context.newPage()
  await other.route(url => !url.href.startsWith(origin), route => route.abort())
  await other.goto(`${origin}/settings#sources`)
  await expect(rows(other)).toHaveText(order)
  await move('Move Netflix up').click()
  order.splice(1, 2, 'Netflix', 'Crunchyroll')
  await expect(rows(other), 'another tab follows').toHaveText(order)
  await page.reload()
  await expect(rows(page), 'kept in this browser').toHaveText(order)
})

const SPEC_SOURCES = ['npm:@spec/anime-source', 'npm:@spec/source-family', 'npm:@spec/slow-source', 'npm:@spec/broken-source'] as const

/** Opens Sources with these addresses added, each in the state tests/fake-plugins.ts gives it. */
const withSources = async (page: Page, uris: readonly string[]) => {
  await page.goto(`${origin}/legal`)
  await page.evaluate(list => localStorage.setItem('stub-enabled-plugins', JSON.stringify(list)), uris)
  await page.goto(`${origin}/settings#sources`)
  await expect(panel(page)).toHaveAttribute('data-section', 'sources')
}

/** Opens Plugins with these addresses added, each in the state tests/fake-plugins.ts gives it. */
const withPlugins = async (page: Page, uris: readonly string[]) => {
  await page.goto(`${origin}/legal`)
  await page.evaluate(list => localStorage.setItem('stub-enabled-plugins', JSON.stringify(list)), uris)
  await page.goto(`${origin}/settings#plugins`)
  await expect(panel(page)).toHaveAttribute('data-section', 'plugins')
}

test('a package opens its own settings only on a press and keeps the connection after Close, Escape or Done', async ({ page }) => {
  await withPlugins(page, [PANEL_SOURCE, SPEC_SOURCES[0]])
  const row = page.locator(`[data-plugin="${PANEL_SOURCE}"]`)
  const open = row.getByRole('button', { name: 'Settings · Spec Panel' })
  await expect(open).toBeVisible()
  await expect(row.locator('form')).toHaveCount(0)
  await expect(page.locator('button[aria-haspopup="dialog"]').filter({ hasText: 'Settings' })).toHaveCount(1)
  const dialog = page.getByRole('dialog', { name: 'Settings · Spec Panel' })
  await expect(dialog).toHaveCount(0)
  for (const [index, width] of [1280, 320, 390].entries()) {
    await page.setViewportSize({ width, height: 700 })
    await open.click()
    const done = dialog.getByRole('button', { name: `Done ${index + 1}` })
    await expect(done).toBeVisible()
    const close = dialog.getByRole('button', { name: 'Close', exact: true })
    const slot = (await dialog.locator('.slot').boundingBox())!
    const button = (await close.boundingBox())!
    expect(button.y + button.height).toBeLessThanOrEqual(slot.y)
    expect(slot.height).toBeGreaterThan(100)
    expect(slot.x).toBeGreaterThanOrEqual(0)
    expect(slot.x + slot.width).toBeLessThanOrEqual(width)
    // packages.show clips the real package to each overflow ancestor. The fixture's
    // inline button would still work if the scroll lock clipped the entire frame.
    const clipped = await dialog.locator('.slot').evaluate(element => {
      const slot = element.getBoundingClientRect()
      for (let parent = element.parentElement; parent; parent = parent.parentElement) {
        if (getComputedStyle(parent).overflowY === 'visible') continue
        const box = parent.getBoundingClientRect()
        if (box.top > slot.top || box.bottom < slot.bottom) return parent.tagName
      }
      return null
    })
    expect(clipped, `the whole package stays visible at ${width} px`).toBeNull()
    if (index === 0) await close.click()
    else if (index === 1) await page.keyboard.press('Escape')
    else await done.click()
    await expect(dialog).toHaveCount(0)
    await expect(open).toBeFocused()
    await expect(row.locator('.pill')).toHaveText('Connected')
  }
  expect(await readLocal(page)).not.toHaveProperty(PLUGIN_VALUES_KEY)
})

test('Plugins lists each added source with its state, and says so once none is left', async ({ page }) => {
  await withPlugins(page, SPEC_SOURCES)
  const row = (uri: string) => page.locator(`[data-plugin="${uri}"]`)
  const [connected, family, connecting, failed] = SPEC_SOURCES
  await expect(row(connected).locator('.pill')).toHaveText('Connected')
  await expect(row(family).locator('.meta')).toHaveText(`${family} · 3 sources · 1 unavailable`)
  await expect(row(connecting).locator('.pill')).toHaveText('Connecting')
  await expect(row(failed).locator('.pill')).toHaveText('Error')
  const failure = row(failed).locator('.failure')
  await expect(failure).toHaveText('Could not connect to this source.')
  expect(await failure.evaluate(element => element.scrollWidth <= element.clientWidth && element.clientHeight > 0), 'the whole error shows').toBe(true)

  for (const uri of SPEC_SOURCES) await row(uri).getByRole('button', { name: /^Remove / }).click()
  await expect(panel(page).locator('.empty')).toHaveText('No sources added yet.')
  expect(JSON.parse((await readLocal(page))['stub-enabled-plugins']!)).toEqual([])
})

// the owner, 2026-10-30 (HOR-1164): "If I were to install a plugin that would require the user to set some configuration values, there's no way for plugins to define that and users to set them up."
test('a source that lists settings shows them on its row, gets them when saved and on each connection, and they go when it goes', async ({ page }) => {
  await withPlugins(page, [CONFIGURED_SOURCE, SPEC_SOURCES[0]])
  const row = page.locator(`[data-plugin="${CONFIGURED_SOURCE}"]`)
  const told = () => page.evaluate(key => JSON.parse(sessionStorage.getItem(key) ?? '[]') as object[], SPEC_CONFIGURED_KEY)
  const address = row.getByLabel('Address')
  const key = row.getByLabel('API key')
  const values = { address: 'http://settings.spec.test:8080/', apiKey: 'a-value-only-the-spec-typed' }

  await expect(address).toHaveAttribute('type', 'url')
  await expect(key).toHaveAttribute('type', 'password')
  await expect(page.locator(`[data-plugin="${SPEC_SOURCES[0]}"] form`), 'none for a source that lists none').toHaveCount(0)
  await expect(row.locator('.failure')).toHaveText('Required: Address, API key')
  await expect(page.locator(`[data-plugin="${SPEC_SOURCES[0]}"] .pill`), 'the rest of the list stays').toHaveText('Connected')
  await expect.poll(told, 'told on connecting, with nothing saved yet').toEqual([{}])

  await address.fill(values.address)
  await key.fill(values.apiKey)
  await row.getByRole('button', { name: 'Save Spec Configured settings' }).click()
  await expect(row.locator('.failure')).toHaveCount(0)
  await expect.poll(told, 'at once').toEqual([{}, values])
  expect(JSON.parse((await readLocal(page))[PLUGIN_VALUES_KEY]!)).toEqual({ [CONFIGURED_SOURCE]: values })

  await page.reload()
  await expect.poll(told, 'again on the next connection').toEqual([{}, values, values])
  await expect(address).toHaveValue(values.address)
  await expect(key).toHaveAttribute('type', 'password')
  expect(await page.content(), 'no attribute or text carries it').not.toContain(values.apiKey)

  await row.getByRole('button', { name: /^Remove / }).click()
  await expect(row).toHaveCount(0)
  expect(await readLocal(page)).not.toHaveProperty(PLUGIN_VALUES_KEY)
})

for (const [width, height] of [[1280, 800], [390, 844]] as const) {
  test(`at ${width}x${height} a source's settings stay inside its row, and the page never scrolls sideways`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await withPlugins(page, [CONFIGURED_SOURCE])
    const row = page.locator(`[data-plugin="${CONFIGURED_SOURCE}"]`)
    await expect(row.getByRole('button', { name: 'Save Spec Configured settings' })).toBeVisible()
    expect(await row.evaluate(element => {
      const { left, right } = element.getBoundingClientRect()
      return [...element.querySelectorAll('*')].filter(child => {
        const box = child.getBoundingClientRect()
        return box.left < left - 0.5 || box.right > right + 0.5
      }).map(child => child.tagName)
    })).toEqual([])
    expect(await overflowX(page)).toBe(0)
  })
}

// the owner, 2026-10-25 (HOR-1019): "right now custom sources can't be disabled besides just removing the plugin, but I want them visible too"
test('every source an added package registered has a card, and one turned off stays off across a reload with its package kept', async ({ page }) => {
  await withSources(page, SPEC_SOURCES)
  const card = (origin: string) => page.locator(`[data-source="${origin}"]`)
  for (const [origin, name, from] of [['spec-anime', 'Spec Anime', 'npm:@spec/anime-source'], ['spec-b', 'Spec Batches', 'npm:@spec/source-family']] as const) {
    await expect(card(origin).getByRole('heading', { name })).toBeVisible()
    await expect(card(origin).locator('.from')).toHaveText(from)
  }
  await expect(page.locator('[data-source^="spec-"]'), 'none for a package still connecting or that failed').toHaveCount(4)
  await expect(sourceSwitches(page)).toHaveCount(ALL + 4)

  const spec = page.getByRole('switch', { name: 'Spec Anime source', exact: true })
  await spec.click()
  await expect(spec).not.toBeChecked()
  await expect(page.getByText(`${ALL + 3} of ${ALL + 4} on`, { exact: true })).toBeVisible()
  expect(await page.evaluate(() => localStorage.getItem('stub.sources.disabled'))).toBe('["spec-anime"]')
  await page.reload()
  await expect(spec, 'kept in this browser').not.toBeChecked()
  await expect(card('spec-anime')).toHaveClass(/\boff\b/)
  await picks(page, 'Plugins')
  await expect(page.locator('[data-plugin="npm:@spec/anime-source"] .pill'), 'its package stays').toHaveText('Connected')
})

for (const [width, height] of [[1440, 900], [390, 844]] as const) {
  test(`at ${width}x${height} every card keeps its content inside it, and the page never scrolls sideways`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await withSources(page, SPEC_SOURCES)
    const past = await page.locator('[data-source]').evaluateAll(cards => cards.flatMap(card => {
      const { left, right } = card.getBoundingClientRect()
      return [...card.querySelectorAll('*')].filter(element => {
        const box = element.getBoundingClientRect()
        return box.width && (box.left < left - 0.5 || box.right > right + 0.5)
      }).map(element => `${card.getAttribute('data-source')}: ${element.tagName}.${element.className}`)
    }))
    expect(past).toEqual([])
    expect(await overflowX(page)).toBeLessThanOrEqual(0)
  })
}

for (const [width, height, columns] of [[1440, 900, 2], [390, 844, 1]] as const) {
  test(`at ${width}x${height} Play order and Merge order are ${columns} per row in reading order, with the icons lined up in each column`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await withSources(page, SPEC_SOURCES)
    for (const list of ['ol.play-order', 'ol.merge-order']) {
      const boxes = await page.locator(`${list} > li`).evaluateAll(items => items.map(item => item.getBoundingClientRect()).map(({ left, top, bottom }) => ({ left: Math.round(left), top: Math.round(top), bottom: Math.round(bottom) })))
      expect(boxes.length, list).toBeGreaterThan(3)
      expect(new Set(boxes.map(box => box.left)).size, list).toBe(columns)
      expect(boxes.every((box, at) => at < columns || (box.left === boxes[at - columns]!.left && box.top >= boxes[at - columns]!.bottom)), `each card under the one a row before it in ${list}`).toBe(true)
      expect(boxes.slice(0, columns).every(box => box.top === boxes[0]!.top), `the first ${columns} on one row in ${list}`).toBe(true)
      expect(boxes.slice(0, columns).every((box, at) => !at || box.left > boxes[at - 1]!.left), `place 2 right of place 1 in ${list}`).toBe(true)
      expect(new Set(await page.locator(`${list} > li .icon`).evaluateAll(icons => icons.map(icon => Math.round(icon.getBoundingClientRect().left)))).size, `the icons line up past the ninth place in ${list}`).toBe(columns)
    }
  })
}

test('Merge order moves a card from the keyboard, keeps the focus on the button pressed, and is kept across a reload', async ({ page }) => {
  await page.goto(`${origin}/settings#sources`)
  const rows = page.locator('ol.merge-order > li h4')
  const up = page.getByRole('button', { name: 'Move AniList up in the merge order', exact: true })
  await expect(rows.first()).toHaveText('MyAnimeList')
  await expect(page.getByRole('button', { name: 'Move MyAnimeList up in the merge order', exact: true })).toHaveAttribute('aria-disabled', 'true')
  await up.focus()
  for (const top of [['MyAnimeList', 'AniList', 'AniZip'], ['AniList', 'MyAnimeList', 'AniZip']]) {
    await page.keyboard.press('Enter')
    await expect(rows.nth(0)).toHaveText(top[0]!)
    await expect(rows.nth(1)).toHaveText(top[1]!)
    await expect(rows.nth(2)).toHaveText(top[2]!)
    await expect(up).toBeFocused()
  }
  await expect(page.locator('ol.merge-order > li.brief h4'), 'a player is ranked here too').toHaveText(['Crunchyroll', 'Netflix'])
  await expect(page.locator('ol.play-order > li h4'), 'the play order stays').toHaveText(builtInOrder)
  await page.reload()
  await expect(rows.first(), 'kept in this browser').toHaveText('AniList')
})

// what every write of a source order wrote to, as the settings store writes it with no FKN account
const countOrderWrites = (page: Page) => page.addInitScript(() => {
  const set = Object.getOwnPropertyDescriptor(Storage.prototype, 'setItem')!.value as (this: Storage, key: string, value: string) => void
  const writes: string[] = (window as unknown as { orderWrites: string[] }).orderWrites = []
  Storage.prototype.setItem = function (key: string, value: string) {
    if (/^stub\.sources\.(play|merge)-order$/.test(key)) writes.push(key)
    set.call(this, key, value)
  }
})
const orderWrites = (page: Page) => page.evaluate(() => (window as unknown as { orderWrites: string[] }).orderWrites)
const centre = async (locator: Locator) => {
  const box = (await locator.boundingBox())!
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}
const grip = (page: Page, origin: string) => page.locator(`[data-source="${origin}"] .grip`)
/** Presses the mouse on `from` and moves it onto `onto` in steps, leaving it pressed. */
const dragOnto = async (page: Page, from: Locator, onto: Locator) => {
  const [start, end] = [await centre(from), await centre(onto)]
  await page.mouse.move(start.x, start.y)
  await page.mouse.down()
  await page.mouse.move(end.x, end.y, { steps: 10 })
}
// Keep the end of Play order and the start of Merge order in view together,
// once Crunchyroll's card has its state: until then it is a line shorter, and the cards below it move when it comes
const openRanked = async (page: Page) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await countOrderWrites(page)
  await page.goto(`${origin}/settings#sources`)
  await expect(page.locator('[data-account="crunchyroll"] .state')).toBeVisible()
  await page.locator('ol.merge-order').evaluate(list => window.scrollBy({ top: list.getBoundingClientRect().top - 340, behavior: 'instant' }))
}

test('a card dragged by its grip onto another place in Merge order takes that place, from another column, with one write', async ({ page }) => {
  await openRanked(page)
  const rows = page.locator('ol.merge-order > li h4')
  await expect(rows.nth(0)).toHaveText('MyAnimeList')
  await expect(rows.nth(3)).toHaveText('LiveChart')
  const [moving, onto] = [page.locator('[data-source="livechart"]'), page.locator('ol.merge-order [data-source="mal"]')]
  expect((await moving.boundingBox())!.x, 'it starts in the other column').toBeGreaterThan((await onto.boundingBox())!.x)

  await dragOnto(page, grip(page, 'livechart'), onto)
  await expect(moving).toHaveAttribute('data-dragging')
  await expect(page.locator('[data-over]'), 'the card under the pointer is marked').toHaveAttribute('data-source', 'mal')
  await page.mouse.up()

  await expect(rows.first()).toHaveText('LiveChart')
  await expect(moving.locator('.place')).toHaveText('1')
  await expect(rows.nth(1)).toHaveText('MyAnimeList')
  await expect(page.locator('[data-dragging], [data-over]'), 'nothing stays marked').toHaveCount(0)
  expect(await moving.evaluate(card => card.style.transform)).toBe('')
  expect(await orderWrites(page), 'one write, of the merge order').toEqual(['stub.sources.merge-order'])
  expect(JSON.parse((await page.evaluate(() => localStorage.getItem('stub.sources.merge-order')))!).slice(0, 4)).toEqual(['livechart', 'mal', 'anizip', 'anilist'])
  await expect(page.locator('ol.play-order > li h4'), 'the play order stays').toHaveText(builtInOrder)
  await page.reload()
  await expect(rows.first(), 'kept in this browser').toHaveText('LiveChart')
})

test('Escape, a release over the other list and a plain click on a grip move nothing and write nothing', async ({ page }) => {
  await openRanked(page)
  const merge = page.locator('ol.merge-order > li h4')
  const play = page.locator('ol.play-order > li h4')
  const before = await merge.allTextContents()

  await dragOnto(page, grip(page, 'anilist'), page.locator('ol.merge-order [data-source="mal"]'))
  await expect(page.locator('[data-over]')).toHaveAttribute('data-source', 'mal')
  await page.keyboard.press('Escape')
  await expect(page.locator('[data-dragging], [data-over]'), 'Escape puts it back').toHaveCount(0)
  await page.mouse.up()

  await dragOnto(page, grip(page, 'anizip'), page.locator('ol.play-order > li').last())
  await expect(page.locator('[data-over]'), 'a card of the other list is never marked').toHaveCount(0)
  await page.mouse.up()

  await grip(page, 'nf').first().click()
  await expect(merge).toHaveText(before)
  await expect(play).toHaveText(builtInOrder)
  expect(await orderWrites(page)).toEqual([])
})

test('a wheel turned mid-drag carries the card with the pointer, and the release drops it on the card then under it', async ({ page }) => {
  await openRanked(page)
  const cards = page.locator('ol.merge-order > li')
  const names = () => cards.evaluateAll(all => all.map(card => card.getAttribute('data-source')!))
  const order = await names()
  const [source, first] = [order.at(-1)!, order.at(-3)!]
  const moving = page.locator(`ol.merge-order [data-source="${source}"]`)
  await moving.evaluate(card => window.scrollBy({ top: card.getBoundingClientRect().top - 500, behavior: 'instant' }))
  const target = page.locator(`ol.merge-order [data-source="${first}"]`)
  const pointer = await centre(target)

  await dragOnto(page, grip(page, source), target)
  await expect(page.locator('[data-over]')).toHaveAttribute('data-source', first)
  const [held, scrolled] = [await centre(moving), await scrollY(page)]
  await page.mouse.wheel(0, -300)
  await expect.poll(() => scrollY(page), 'the wheel scrolls the page up').toBe(scrolled - 300)

  const under = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest('ol.merge-order > li')?.getAttribute('data-source'), pointer)
  expect(under, 'the scroll put another card of Merge order under the pointer').toBeTruthy()
  expect(under).not.toBe(first)
  expect((await centre(moving)).y, 'the card stays under the pointer').toBeCloseTo(held.y, 0)
  await expect(page.locator('[data-over]'), 'the card under the pointer is marked').toHaveAttribute('data-source', under!)
  await page.mouse.up()

  expect((await names()).indexOf(source), 'it takes that card\'s place').toBe(order.indexOf(under!))
  expect(await orderWrites(page)).toEqual(['stub.sources.merge-order'])
  const dropped = await scrollY(page)
  await page.mouse.wheel(0, 300)
  await expect.poll(() => scrollY(page)).toBe(dropped + 300)
  await expect(page.locator('[data-dragging], [data-over]'), 'a scroll after the drop moves nothing').toHaveCount(0)
  expect(await moving.evaluate(card => card.style.transform)).toBe('')
})

test.describe('on a touch screen', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true })
  test.skip(({ browserName }) => browserName !== 'chromium')

  // page.touchscreen has only a whole tap, so the touch goes through Chrome's own input
  test('a swipe on a card scrolls the page, and the last card of Merge order dragged by its grip to the top scrolls there and takes place 1', async ({ page }) => {
    await countOrderWrites(page)
    await page.goto(`${origin}/settings#sources`)
    const touch = await page.context().newCDPSession(page)
    const at = (type: 'touchStart' | 'touchMove' | 'touchEnd', x = 0, y = 0) => touch.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] })
    const cards = page.locator('ol.merge-order > li')
    const last = cards.last()
    const name = await last.locator('h4').textContent()

    await cards.first().evaluate(card => window.scrollBy({ top: card.getBoundingClientRect().top - 500, behavior: 'instant' }))
    const scrolled = await scrollY(page)
    const body = await centre(cards.first().locator('.title'))
    await at('touchStart', body.x, body.y)
    for (let step = 1; step <= 10; step++) await at('touchMove', body.x, body.y - step * 30)
    await at('touchEnd')
    await expect.poll(async () => await scrollY(page) - scrolled, 'a swipe on a card scrolls').toBeGreaterThan(100)

    await last.scrollIntoViewIfNeeded()
    const start = await centre(last.locator('.grip'))
    await at('touchStart', start.x, start.y)
    for (let step = 1; step <= 10; step++) await at('touchMove', start.x, start.y - (start.y - 20) * step / 10)
    await expect(last).toHaveAttribute('data-dragging')
    const top = await headerBottom(page)
    // held at the top edge until place 1 is in sight below the header
    for (let wait = 0; wait < 400 && (await cards.first().boundingBox())!.y < top + 60; wait++) {
      await at('touchMove', start.x, 20 + wait % 2)
      await page.waitForTimeout(16)
    }
    const first = await centre(cards.first())
    await at('touchMove', start.x, first.y)
    await expect(page.locator('[data-over]')).toHaveAttribute('data-source', 'mal')
    await at('touchEnd')

    await expect(cards.first().locator('h4')).toHaveText(name!)
    await expect(cards.first().locator('.place')).toHaveText('1')
    await expect(page.locator('[data-dragging], [data-over]')).toHaveCount(0)
    expect(await orderWrites(page)).toEqual(['stub.sources.merge-order'])
  })
})

test('adding by address shows a refused address\'s error under the group, and a good one is added', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await withPlugins(page, [])
  await expect(panel(page).locator('.empty')).toHaveText('No sources added yet.')
  const group = panel(page).locator('.group')
  const input = panel(page).getByLabel('Or add one by its address')
  const add = group.getByRole('button')
  const alert = panel(page).getByRole('alert')

  // read in one go: the row moves as what sits above it lands, so two reads can straddle that move
  const rowGap = await group.evaluate(element => Math.abs(element.querySelector('input')!.getBoundingClientRect().top - element.querySelector('button')!.getBoundingClientRect().top))
  expect(rowGap, 'one row at a phone\'s width').toBeLessThan(2)

  await input.fill('not a package')
  await add.click()
  await expect(add).toHaveText('Adding...')
  await expect(add).toBeDisabled()
  await expect(alert).toHaveText('Could not add this source. Check the address.')
  await expect(add).toHaveText('Add')
  await expect(input).toHaveAttribute('aria-invalid', 'true')
  await expect(input).toHaveValue('not a package')
  expect(await group.evaluate(element => getComputedStyle(element).borderTopColor), 'the group turns red').toBe('rgb(248, 113, 113)')
  expect(await overflowX(page), 'no sideways scroll with the error showing').toBeLessThanOrEqual(0)

  await input.fill('npm:@spec/anime-source')
  await add.click()
  await expect(panel(page).locator('[data-plugin="npm:@spec/anime-source"] .pill')).toHaveText('Connected')
  await expect(input).toHaveValue('')
  await expect(alert).toHaveText('')
  await expect(input).not.toHaveAttribute('aria-invalid')
})

test('too narrow for one row, the Add button drops under the input at its full width', async ({ page }) => {
  await page.setViewportSize({ width: 280, height: 700 })
  await withPlugins(page, [])
  const group = panel(page).locator('.group')
  const [groupBox, inputBox, addBox] = [await group.boundingBox(), await group.locator('input').boundingBox(), await group.getByRole('button').boundingBox()]
  expect(addBox!.y).toBeGreaterThanOrEqual(inputBox!.y + inputBox!.height - 1)
  expect(addBox!.width, 'as wide as the input').toBeGreaterThanOrEqual(inputBox!.width - 1)
  expect(addBox!.x + addBox!.width).toBeLessThanOrEqual(groupBox!.x + groupBox!.width)
  expect(await overflowX(page)).toBeLessThanOrEqual(0)
})

/** The notice a link carrying this address raises. */
const linkedNotice = async (page: Page, uri: string) => {
  await page.goto(`${origin}/settings?plugins=${uri}#plugins`)
  return page.getByRole('status').filter({ has: page.getByRole('button', { name: 'OK', exact: true }) })
}

const lineCount = (locator: Locator) => locator.evaluate(element => {
  const range = document.createRange()
  range.selectNodeContents(element)
  return new Set([...range.getClientRects()].map(rect => Math.round(rect.top))).size
})

/** The text of every element in the notice that reaches past its left or right edge. */
const pastNotice = (notice: Locator) => notice.evaluate(box => {
  const { left, right } = box.getBoundingClientRect()
  return [...box.querySelectorAll('*')].filter(element => {
    const { left: from, right: to } = element.getBoundingClientRect()
    return from < left - 0.5 || to > right + 0.5
  }).map(element => element.textContent)
})

const ANIME = 'npm:@spec/anime-source'

for (const [width, height] of [[1280, 800], [390, 844]] as const) {
  test(`at ${width}x${height} a link adds its source with no dialog, and a small notice says so`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    const notice = await linkedNotice(page, ANIME)
    await expect(notice).toContainText('Source enabled: Spec Anime')
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(panel(page).locator(`[data-plugin="${ANIME}"] .pill`)).toHaveText('Connected')

    const box = (await notice.boundingBox())!
    expect(box.x, 'inside the left gutter').toBeGreaterThanOrEqual(16)
    expect(box.x + box.width, 'inside the right gutter').toBeLessThanOrEqual(width - 16 + 0.5)
    expect(box.y, 'under the bar').toBeGreaterThanOrEqual((await page.locator('header').first().boundingBox())!.height)
    expect(await pastNotice(notice), 'nothing runs past it').toEqual([])
    expect(await overflowX(page)).toBeLessThanOrEqual(0)

    // FKN's docked bar moves the header down by the inset it publishes
    await page.evaluate(() => document.documentElement.style.setProperty('--fkn-inset-top', '48px'))
    const header = (await page.locator('header').first().boundingBox())!
    expect(header.y).toBe(48)
    expect((await notice.boundingBox())!.y, 'under the docked bar').toBeGreaterThanOrEqual(header.y + header.height)
  })

  test(`at ${width}x${height} a linked source that fails to boot says so in one line, and is not kept`, async ({ page }) => {
    const DEAD = 'https:dead.spec.test'
    await page.setViewportSize({ width, height })
    const notice = await linkedNotice(page, DEAD)
    const error = notice.getByText(`Could not add ${DEAD}`, { exact: true })
    await expect(error).toBeVisible()
    expect(await lineCount(error), 'one line').toBe(1)
    await expect(notice, 'FKN\'s own message stays out of it').not.toContainText('failed to boot')
    expect(await pastNotice(notice), 'nothing runs past it').toEqual([])
    await expect(notice.getByRole('button', { name: `Remove ${DEAD}` })).toHaveCount(0)
    await expect(panel(page).locator(`[data-plugin="${DEAD}"]`)).toHaveCount(0)
    expect(page.url(), 'and no site link carries it on').toBe(`${origin}/settings#plugins`)

    await notice.getByRole('button', { name: 'OK', exact: true }).click()
    await expect(notice).toHaveCount(0)
  })
}

test('Tab reaches the notice before the header, and a keyboard answers it', async ({ page }) => {
  const notice = await linkedNotice(page, ANIME)
  await expect(notice).toBeVisible()
  await page.keyboard.press('Tab')
  await expect(notice.getByRole('button', { name: 'Make Spec Anime temporary' })).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(notice.getByRole('button', { name: 'Remove Spec Anime' })).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(notice.getByRole('button', { name: 'OK', exact: true })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(notice).toHaveCount(0)
  await expect(panel(page).locator(`[data-plugin="${ANIME}"] .pill`), 'OK keeps it').toHaveText('Connected')
})

test('Make temporary keeps a link\'s source on this tab\'s address alone, and a reload keeps it so with nothing to say', async ({ page }) => {
  const notice = await linkedNotice(page, ANIME)
  await notice.getByRole('button', { name: 'Make Spec Anime temporary' }).click()
  await expect(notice.getByText('Temporary', { exact: true })).toBeVisible()
  await expect(notice.getByRole('button', { name: 'Make Spec Anime temporary' })).toHaveCount(0)
  const meta = panel(page).locator(`[data-plugin="${ANIME}"] .meta`)
  await expect(meta).toHaveText(`${ANIME} · Temporary`)
  expect(await page.evaluate(() => localStorage.getItem('stub-enabled-plugins'))).toBe('[]')
  await expect(page).toHaveURL(`${origin}/settings?plugins=${ANIME}#plugins`)

  await page.reload()
  await expect(meta).toHaveText(`${ANIME} · Temporary`)
  await page.waitForTimeout(800)
  await expect(page.getByRole('button', { name: 'OK', exact: true })).toHaveCount(0)
  expect(await page.evaluate(() => localStorage.getItem('stub-enabled-plugins'))).toBe('[]')
})

test('where FKN cannot hold a source for one tab, the notice offers no Make temporary', async ({ page }) => {
  await page.addInitScript(key => localStorage.setItem(key, ''), SPEC_NO_TEMPORARY_KEY)
  const notice = await linkedNotice(page, ANIME)
  await expect(notice.getByRole('button', { name: 'Remove Spec Anime' })).toBeVisible()
  await expect(notice.getByRole('button', { name: 'Make Spec Anime temporary' })).toHaveCount(0)
})

test('it stays until answered, and a source Remove took stays off the url, through a reload and a Back', async ({ page }) => {
  const notice = await linkedNotice(page, ANIME)
  await expect(notice).toBeVisible()
  await page.waitForTimeout(7_000)
  await expect(notice).toBeVisible()

  await page.locator('footer').getByRole('link', { name: 'Legal', exact: true }).click()
  await expect(page).toHaveURL(`${origin}/legal?plugins=${ANIME}`)
  await notice.getByRole('button', { name: 'Remove Spec Anime' }).click()
  await expect(notice).toHaveCount(0)
  await expect(page).toHaveURL(`${origin}/legal`)

  await page.goBack()
  await expect(page).toHaveURL(`${origin}/settings#plugins`)
  await expect(panel(page)).toBeVisible()
  await page.waitForTimeout(800)
  await expect(panel(page).locator(`[data-plugin="${ANIME}"]`)).toHaveCount(0)
  await expect(notice).toHaveCount(0)

  await page.reload()
  await expect(panel(page)).toBeVisible()
  await page.waitForTimeout(800)
  await expect(panel(page).locator(`[data-plugin="${ANIME}"]`)).toHaveCount(0)
  await expect(notice).toHaveCount(0)
})

test('a source already on the list shows nothing', async ({ page }) => {
  await withPlugins(page, [ANIME])
  await page.goto(`${origin}/settings?plugins=${ANIME}#plugins`)
  await expect(panel(page).locator(`[data-plugin="${ANIME}"] .pill`)).toHaveText('Connected')
  await page.waitForTimeout(800)
  await expect(page.getByRole('button', { name: 'OK', exact: true })).toHaveCount(0)
})

test('at 844x390 a link naming twelve sources keeps OK on screen, the rows scrolling above it', async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 })
  const missing = Array.from({ length: 9 }, (_, index) => `npm:@spec/missing-${index}`)
  const twelve = [ANIME, 'npm:@spec/source-family', 'npm:@spec/stage-player', ...missing]
  await page.goto(`${origin}/settings?${twelve.map(uri => `plugins=${uri}`).join('&')}`)
  const ok = page.getByRole('button', { name: 'OK', exact: true })
  const notice = page.getByRole('status').filter({ has: ok })
  await expect(notice.locator('li')).toHaveCount(12)
  expect(await notice.locator('ul').evaluate(list => list.scrollHeight > list.clientHeight), 'the rows do not fit').toBe(true)
  const box = (await ok.boundingBox())!
  expect(box.y + box.height, 'OK is on screen').toBeLessThanOrEqual(390)
  await ok.click()
  await expect(notice).toHaveCount(0)
})

test('several sources on one link share one notice', async ({ page }) => {
  await page.goto(`${origin}/settings?plugins=${ANIME},npm:@spec/source-family,https:dead.spec.test`)
  const notice = page.getByRole('status').filter({ has: page.getByRole('button', { name: 'OK', exact: true }) })
  await expect(notice.locator('li')).toHaveCount(3)
  await expect(notice).toHaveCount(1)
  await expect(notice).toContainText('Source enabled: Spec Anime')
  await expect(notice).toContainText('Source enabled: Spec Releases, Spec Batches, Spec Archive')
  await expect(notice).toContainText('Could not add https:dead.spec.test')
  await expect(page).toHaveURL(`${origin}/settings?plugins=${ANIME},npm:@spec/source-family`)
  await page.locator('footer').getByRole('link', { name: 'Legal', exact: true }).click()
  await expect(page).toHaveURL(`${origin}/legal?plugins=${ANIME},npm:@spec/source-family`)
  await notice.getByRole('button', { name: 'Remove Spec Anime' }).click()
  await expect(page).toHaveURL(`${origin}/legal?plugins=npm:@spec/source-family`)
  await page.goBack()
  await expect(page).toHaveURL(`${origin}/settings?plugins=npm:@spec/source-family`)
})

// HOR-1065: plugin-url.ts reads the sources a link names once, as it loads, so a short link opened after it loses them
test('a short link opens its address and adds the source it names', async ({ page }) => {
  const address = `/title/ag:(anilist:1,mal:1)?plugins=${ANIME}`
  await page.goto(`${origin}${SHORT_PATH}${shortenPath(address)}`)
  await expect(page.getByRole('status').getByText('Source enabled: Spec Anime', { exact: true })).toBeVisible()
  expect(page.url()).toBe(`${origin}${address}`)
})

test('a short link with a retired invitation keeps installed sources and adds only explicit ones', async ({ page }) => {
  await withSources(page, [ANIME])
  const title = `${origin}/title/ag:(anilist:1,mal:1)`
  await page.goto(`${origin}${SHORT_PATH}AQUBBAYEAQ`)
  await expect(page).toHaveURL(`${title}?plugins=${ANIME}`)

  await page.goto(`${origin}${SHORT_PATH}AQUBBAYEABducG06QHNwZWMvc291cmNlLWZhbWlseQE`)
  const notice = page.getByRole('status').filter({ hasText: 'Source enabled: Spec Releases' })
  await expect(notice.locator('li')).toHaveCount(1)
  await expect(page).toHaveURL(`${title}?plugins=${ANIME},npm:@spec/source-family`)
})

test('a short code that opens nothing is no page', async ({ page }) => {
  await page.goto(`${origin}${SHORT_PATH}AAAA`)
  await expect(page.getByText('404 No page found')).toBeVisible()
  expect(page.url()).toBe(`${origin}${SHORT_PATH}AAAA`)
})

// Whoever frames stub or opens a window at its address writes that address, so a link adds its sources only where the
// person opened it: as the top page of one of stub's own sites, or in stub's own fkn.app/app/ tab, which only fkn.app
// can tell from a frame another app sent to stub's copy there.
const FKN_TAB = 'https://fkn.app/app/npm:@banou/stub'
const APP_TAB = 'https://fkn.app/app/npm:@spec/app'
// the app's frame in APP_TAB, which sends itself to the next page instead of framing it
const APP = 'https://spec-app.sdbx.app/'
const OTHER_SITE = 'https://other.example/'
// routed as the pages above are: Chrome 156 shows a public page's frame on loopback as an error page (local network access)
const STUB_SITE = 'https://stub.fkn.app'
// stub's copy in fkn.app, at none of stub's sites
const STUB_COPY = 'https://spec-stub.sdbx.app'
const OSRA = 'https://fkn.app/spec-osra.js'

// fkn.app's broker as @fkn/lib's handshake with its parent meets it: it takes the port, says so, and answers on it, here
// only `shell.isAppTab`. A page that relays its channel to a worker, as stub does, makes its own calls on the second key
const broker = (appTab: boolean) => `<script>
  addEventListener('message', ({ data, ports: [port] }) => {
    if (data?.type !== 'fkn-api-port' || !port) return
    import(${JSON.stringify(OSRA)}).then(({ expose }) => {
      for (const key of ['fkn-api', 'fkn-api-window']) {
        expose({ shell: { isAppTab: async () => ${appTab} } }, { transport: { receive: port, emit: port }, key })
      }
      port.start()
      port.postMessage({ type: 'fkn-api-port-ack' })
    })
  })
</script>`

/**
 * Opens stub's settings at `at` with a link to ANIME inside `pages`, each framing the next, and returns stub's frame.
 * Each fkn.app page answers `appTab` to whether stub is its own app.
 */
const openedIn = async (page: Page, pages: string[], { at = STUB_SITE, appTab = false } = {}): Promise<Frame> => {
  const chain = [...pages, `${at}/settings?plugins=${ANIME}#plugins`]
  await page.route(`${at}/**`, route => {
    const served = servedFile(route.request().url())
    return route.fulfill({ path: served, contentType: TYPES[extname(served)] ?? 'application/octet-stream' })
  })
  await page.route(OSRA, route => route.fulfill({ path: join(ROOT, 'node_modules', 'osra', 'build', 'index.js'), contentType: 'text/javascript' }))
  await page.route(url => pages.includes(url.href), route => {
    const url = route.request().url()
    const next = chain[chain.indexOf(url) + 1]!
    return route.fulfill({
      contentType: 'text/html',
      body: url === APP
        ? `<script>location.href = ${JSON.stringify(next)}</script>`
        : `${url.startsWith('https://fkn.app/') ? broker(appTab) : ''}<iframe src="${next}" style="width:100%;height:95vh;border:0"></iframe>`,
    })
  })
  await page.goto(chain[0]!)
  await expect.poll(() => page.frames().some(frame => frame.url().startsWith(at))).toBe(true)
  const stub = page.frames().find(frame => frame.url().startsWith(at))!
  await expect(panel(stub)).toBeVisible()
  return stub
}

const addsAnime = async (stub: Frame) => {
  await expect(stub.getByRole('status').getByText('Source enabled: Spec Anime', { exact: true })).toBeVisible()
  await expect(panel(stub).locator(`[data-plugin="${ANIME}"] .pill`)).toHaveText('Connected')
  expect(await stub.evaluate(() => localStorage.getItem('stub-enabled-plugins'))).toBe(JSON.stringify([ANIME]))
}

for (const site of ['anime', 'movies', 'series', 'stub']) {
  test(`a link opened as the top page of ${site}.fkn.app adds its source`, async ({ page }) => {
    await addsAnime(await openedIn(page, [], { at: `https://${site}.fkn.app` }))
  })
}

test('a link opened in stub\'s own fkn.app tab adds its source', async ({ page }) => {
  await addsAnime(await openedIn(page, [FKN_TAB], { at: STUB_COPY, appTab: true }))
})

// Under another site alone no answer comes here, since the fkn.app frame @fkn/lib then mounts is refused, and the link
// stays on the address
for (const [where, pages, at, answered] of [
  ['fkn.app does not say stub is its tab\'s own app', [FKN_TAB], STUB_COPY, true],
  ['an app in its fkn.app tab sends its frame to stub', [APP_TAB, APP], STUB_COPY, true],
  ['an app frames stub inside fkn.app', [APP_TAB, OTHER_SITE], STUB_COPY, true],
  ['another site frames stub\'s site', [OTHER_SITE], STUB_SITE, false],
  ['another site frames its fkn.app tab', [OTHER_SITE, FKN_TAB], STUB_COPY, true],
  ['stub\'s copy in fkn.app is opened as a window of its own', [], STUB_COPY, true],
  ['a host that is none of stub\'s sites is opened as the top page', [], 'https://stub.example', true],
] as const) {
  test(`a link adds nothing when ${where}`, async ({ page }) => {
    const stub = await openedIn(page, [...pages], { at })
    if (answered) await expect.poll(() => stub.url(), { message: 'the link leaves the address once fkn.app has answered' }).toBe(`${at}/settings#plugins`)
    else await page.waitForTimeout(1_500)
    await expect(stub.getByRole('status').filter({ has: stub.getByRole('button', { name: 'OK', exact: true }) })).toHaveCount(0)
    await expect(panel(stub).locator(`[data-plugin="${ANIME}"]`)).toHaveCount(0)
    expect(await stub.evaluate(() => localStorage.getItem('stub-enabled-plugins') ?? '[]')).toBe('[]')
  })
}

test('at 390x844 a source whose long host has nowhere to break keeps its error inside the notice', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const notice = await linkedNotice(page, 'https:asourcewhosehostnamehasnowheretobreak.spec.test')
  await expect(notice.getByRole('button', { name: 'OK', exact: true })).toBeVisible()
  expect(await pastNotice(notice), 'nothing runs past it').toEqual([])
  expect(await overflowX(page)).toBeLessThanOrEqual(0)
})

test('the API keys an older stub kept leave this browser on the next load, and nothing else does', async ({ page }) => {
  await page.goto(`${origin}/legal`)
  await page.evaluate(seed => { for (const [key, value] of Object.entries(seed)) localStorage.setItem(key, value) }, SEED)
  expect((await readLocal(page))['stub.apikeys'], 'seeded').toBe(SEED['stub.apikeys'])

  await page.goto(`${origin}/settings`)
  await expect(panel(page)).toBeVisible()
  const local = await readLocal(page)
  expect(local['stub.apikeys'], 'gone').toBeUndefined()
  expect(local).toMatchObject(Object.fromEntries(Object.entries(SEED).filter(([key]) => key !== 'stub.apikeys')))
})

test('a confirmation opens on Cancel, Cancel gives focus back to its button, and a confirm leaves it on the row', async ({ page }) => {
  await seeded(page)
  const row = page.locator('[data-account="anilist"]')
  const signOut = row.getByRole('button', { name: 'Sign out of AniList', exact: true })
  await signOut.focus()
  await page.keyboard.press('Enter')
  await expect(row.getByRole('button', { name: 'Cancel' })).toBeFocused()

  // so Enter, Enter is a Cancel, never a sign out
  await page.keyboard.press('Enter')
  await expect(signOut).toBeFocused()
  expect(JSON.parse((await readLocal(page))['stub.sessions']!)).toContain('anilist')

  await page.keyboard.press('Enter')
  await expect(row.getByRole('button', { name: 'Cancel' })).toBeFocused()
  await page.keyboard.press('Shift+Tab')
  await expect(row.getByRole('button', { name: 'Yes, sign out' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(row).toContainText('Not connected')
  expect(JSON.parse((await readLocal(page))['stub.sessions']!)).not.toContain('anilist')
  await expect(page.locator('[data-source="anilist"]').getByRole('heading', { name: 'AniList' }), 'the Sign out is gone, so focus goes to its card').toBeFocused()
})

test('signing out of AniList and MyAnimeList disconnects each on this device, one at a time', async ({ page }) => {
  await seeded(page, '/settings#sources')
  for (const [site, title, left] of [['anilist', 'AniList', ['mal']], ['mal', 'MyAnimeList', []]] as const) {
    const row = page.locator(`[data-account="${site}"]`)
    await expect(row).not.toContainText('Not connected')
    await row.getByRole('button', { name: `Sign out of ${title}`, exact: true }).click()
    expect(JSON.parse((await readLocal(page))['stub.sessions']!), 'the first click only asks').toContain(site)
    await row.getByRole('button', { name: 'Yes, sign out' }).click()
    await expect(row).toContainText('Not connected')
    expect(JSON.parse((await readLocal(page))['stub.sessions']!)).toEqual(left)
    await expect(page.locator(`[data-source="${site}"]`).getByRole('heading', { name: title }), 'focus stays on the card, whose button is gone').toBeFocused()
  }
  await page.reload()
  await expect(page.locator('[data-account="anilist"]')).toContainText('Not connected')
  await expect(page.locator('[data-account="anilist"]').getByRole('button', { name: 'Sign in' })).toBeVisible()
})

// a sign out sent on a BroadcastChannel alone reached the other tab before its storage had it (src/tracking/connections.ts)
test('a sign out of AniList in one tab reaches its row in another, and leaves MyAnimeList connected there', async ({ page, context }) => {
  await seeded(page, '/settings#sources')
  const other = await context.newPage()
  await other.route(url => !url.href.startsWith(origin), route => route.abort())
  await other.goto(`${origin}/settings#sources`)
  await expect(other.locator('[data-account="anilist"]')).not.toContainText('Not connected')

  const row = page.locator('[data-account="anilist"]')
  await row.getByRole('button', { name: 'Sign out of AniList', exact: true }).click()
  await row.getByRole('button', { name: 'Yes, sign out' }).click()

  await expect(other.locator('[data-account="anilist"]')).toContainText('Not connected')
  await expect(other.locator('[data-account="mal"]')).not.toContainText('Not connected')
})

const chip = (page: Page, site: string) => page.locator(`[data-account="${site}"] .state`)

// A failed attach can remove the hidden frame immediately. The header's FKN sign-in button is a visible iframe.
const recordFrames = (page: Page) => page.addInitScript(() => {
  const titles: string[] = []
  Object.assign(window, { mountedFrames: titles })
  new MutationObserver(records => {
    for (const record of records) for (const node of record.addedNodes) {
      if (node instanceof HTMLIFrameElement && node.title && node.getAttribute('aria-hidden') === 'true') titles.push(node.title)
    }
  }).observe(document, { childList: true, subtree: true })
})
const mountedFrames = (page: Page) => page.evaluate(() => (window as unknown as { mountedFrames: string[] }).mountedFrames)

test('the cards show what stub last learned of each sign-in, with no age and nothing to press to check it', async ({ page }) => {
  await page.goto(`${origin}/legal`)
  await page.evaluate(() => {
    localStorage.setItem('stub.sessions', JSON.stringify(['anilist', 'mal']))
    localStorage.setItem('stub.site-status', JSON.stringify({
      crunchyroll: { state: 'signed-in', checkedAt: Date.now() - 2 * 3_600_000 },
      anilist: { state: 'signed-out', checkedAt: Date.now() - 26 * 3_600_000 },
    }))
  })
  await page.goto(`${origin}/settings#sources`)

  await expect(chip(page, 'crunchyroll')).toHaveText('Signed in')
  await expect(chip(page, 'anilist')).toHaveText('Signed out')
  await expect(chip(page, 'mal'), 'connected, and nothing learned yet').toHaveCount(0)
  const unconfirmed = page.locator('[data-account="mal"]')
  await expect(unconfirmed.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible()
  await expect(unconfirmed.getByRole('button', { name: 'Sign out of MyAnimeList' })).toHaveCount(0)
  await expect(panel(page)).not.toContainText(/checked|Check/)
  await expect(panel(page).getByRole('button', { name: /check/i })).toHaveCount(0)
})

test('a connected tracking site stub learned is signed out offers Sign in, never Sign out', async ({ page }) => {
  await page.goto(`${origin}/legal`)
  await page.evaluate(() => {
    localStorage.setItem('stub.sessions', JSON.stringify(['anilist', 'mal']))
    localStorage.setItem('stub.site-status', JSON.stringify({
      anilist: { state: 'signed-out', checkedAt: Date.now() },
      mal: { state: 'signed-out', checkedAt: Date.now() },
    }))
  })
  await page.goto(`${origin}/settings#sources`)

  for (const [site, title] of [['anilist', 'AniList'], ['mal', 'MyAnimeList']] as const) {
    const row = page.locator(`[data-account="${site}"]`)
    await expect(chip(page, site)).toHaveText('Signed out')
    await expect(row.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible()
    await expect(row.getByRole('button', { name: `Sign out of ${title}` })).toHaveCount(0)
  }
})

test('an AniList stub learned is signed out reads Signed in, with Sign out, once a sign in in another tab records it', async ({ page, context }) => {
  await page.goto(`${origin}/legal`)
  await page.evaluate(() => {
    localStorage.setItem('stub.sessions', JSON.stringify(['anilist', 'mal']))
    localStorage.setItem('stub.site-status', JSON.stringify({ anilist: { state: 'signed-out', checkedAt: Date.now() } }))
  })
  const other = await context.newPage()
  await other.route(url => !url.href.startsWith(origin), route => route.abort())
  await other.goto(`${origin}/settings#sources`)
  const row = other.locator('[data-account="anilist"]')
  await expect(chip(other, 'anilist')).toHaveText('Signed out')
  // once the backend is known: its answer renders the row again, which reads the new state with no listener
  await expect(row.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible()

  // what a sign in to a site connected already records, and all it changes in storage
  await page.evaluate(() => localStorage.setItem('stub.site-status', JSON.stringify({ anilist: { state: 'signed-in', checkedAt: Date.now() } })))

  await expect(chip(other, 'anilist')).toHaveText('Signed in')
  await expect(row.getByRole('button', { name: 'Sign out of AniList', exact: true })).toBeVisible()
})

for (const [state, age, deferred, checks] of [
  ['before the first request', 2 * HOUR, undefined, []],
  ['after Not now', 2 * HOUR, ['cr'], []],
  ['while the answer is fresh', 0, [], []],
  ['when allowed and stale', 2 * HOUR, [], ['Sign-in check']],
] as const) {
  test(`Sources keeps the remembered Crunchyroll sign-in without prompting ${state}`, async ({ page }) => {
    const prompts = deferred ? JSON.stringify({ started: true, deferred }) : null
    const questions: string[][] = []
    await page.exposeFunction('specWebsiteCard', (reasons: string[]) => {
      questions.push(reasons)
      return true
    })
    await page.clock.install()
    await recordFrames(page)
    await page.addInitScript(({ age, prompts }) => {
      if (window !== top) return
      localStorage.setItem('stub.sessions', JSON.stringify(['mal']))
      localStorage.setItem('stub.site-status', JSON.stringify({
        crunchyroll: { state: 'signed-in', checkedAt: Date.now() - age },
        mal: { state: 'signed-in', checkedAt: Date.now() - age },
      }))
      if (prompts) localStorage.setItem('stub.website-prompts', prompts)
    }, { age, prompts })
    await page.goto(`${origin}/settings#sources`)
    await expect(page.locator('[data-account="crunchyroll"]').getByRole('button', { name: 'Sign out of Crunchyroll' })).toBeVisible()
    if (checks.length) await expect.poll(() => mountedFrames(page)).toEqual(checks)
    await page.clock.runFor(1_000)
    expect(await mountedFrames(page), 'only an allowed, stale sign-in needs a check').toEqual(checks)
    expect(questions).toEqual([])
    expect(await page.evaluate(() => localStorage.getItem('stub.website-prompts'))).toBe(prompts)
    await expect(chip(page, 'crunchyroll')).toHaveText('Signed in')
    await expect(chip(page, 'mal')).toHaveText('Signed in')
    await expect(page.locator('[data-account] [role="status"]')).toHaveText(['', '', '', '', '', '', ''])
  })
}

// HOR-755: a session stub never saw cannot be checked without a permission, which Sign in asks for
test('with nothing remembered Crunchyroll reads signed out with Sign in alone, a site not connected says so, and nothing is asked', async ({ page }) => {
  await recordFrames(page)
  await page.addInitScript(() => localStorage.setItem('stub.website-prompts', JSON.stringify({ started: true, deferred: [] })))
  await page.goto(`${origin}/settings#sources`)

  await expect(page.locator('[data-account="crunchyroll"]').getByRole('button', { name: 'Sign in' })).toBeVisible()
  await expect(chip(page, 'crunchyroll')).toHaveText('Signed out')
  await expect(page.locator('[data-account="crunchyroll"]').getByRole('button', { name: 'Sign out of Crunchyroll' })).toHaveCount(0)
  await expect(chip(page, 'anilist')).toHaveText('Not connected')
  await page.waitForTimeout(1_000)
  expect(await mountedFrames(page), 'Crunchyroll is checked only once stub knows of it').toEqual([])
})

test('the privacy page says what stub keeps, and its link to Sources opens that category', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 })
  await page.goto(`${origin}/privacy`)
  const body = page.locator('body')
  for (const title of ['Added sources', 'Party name', "Stub's list"]) await expect(body).toContainText(title)
  await expect(page.locator('li strong').filter({ hasText: /^Settings\.$/ }), 'one item for every setting').toHaveCount(1)
  await expect(body).not.toContainText('Search layout')
  await expect(body).not.toContainText('API key')
  await expect(body).not.toContainText('Everything else stub holds is cleared when you close or refresh the tab')
  await expect(body).not.toContainText('under Data')
  await page.getByRole('link', { name: 'Settings, under Sources' }).first().click()
  await expect(page).toHaveURL(/\/settings#sources$/)
  await expect(panel(page)).toHaveAttribute('data-section', 'sources')
  expect(await scrollY(page)).toBe(0)
  await page.goto(`${origin}/privacy`)
  await page.getByRole('link', { name: 'Settings, under Plugins' }).first().click()
  await expect(page).toHaveURL(/\/settings#plugins$/)
  await expect(panel(page)).toHaveAttribute('data-section', 'plugins')
  expect(await scrollY(page)).toBe(0)
})

// Social answers as tests/fake-social.ts keeps it. The category switches sit under Post to FKN Social.
// The tag picker is shared with live activity, and the choices follow the account (src/social/choices.ts).
const ALLOWED = { ...NOTHING, posts: ['started', 'watched', 'completed'] }
const NEVER_KEY = 'stub.social.never'
const POST_CATEGORIES = ['Anime', 'Series', 'Movies', 'Manga', 'Webtoons']

const trackingPages = new WeakSet<Page>()
test.afterEach(async ({ page }) => {
  if (trackingPages.has(page)) await expectNoSocialErrors(page)
})

/** Opens Tracking with Social answering the access `social`, nothing installed when null, and `seed` in this browser's storage. */
const tracking = async (page: Page, social: object | null = ALLOWED, seed: Record<string, string> = {}) => {
  trackingPages.add(page)
  await page.goto(`${origin}/legal`)
  await page.evaluate(([social, seed]) => {
    if (social) localStorage.setItem('spec.social', JSON.stringify(social))
    for (const [key, value] of Object.entries(seed)) localStorage.setItem(key, value)
  }, [social, seed] as const)
  await page.goto(`${origin}/settings#tracking`)
  await expect(panel(page)).toHaveAttribute('data-section', 'tracking')
  await expect(page.locator('[data-setting="social"]')).toBeVisible()
}

test('automatic pause requires a local opt-in that survives reload and can be withdrawn', async ({ page }) => {
  test.setTimeout(90_000)
  await page.setViewportSize({ width: 320, height: 800 })
  await tracking(page, null)
  const section = page.locator('[data-setting="tracking-activity"]')
  const control = section.getByRole('switch', { name: /Pause inactive titles after one month/ })
  const stored = () => page.evaluate(() => localStorage.getItem('stub.tracking.auto-pause'))
  await expect(control).toBeVisible()
  await expect(control).not.toBeChecked()
  await expect(section).toContainText('Stub · AniList · MyAnimeList')
  expect(await overflowX(page)).toBeLessThanOrEqual(0)
  expect(await stored()).toBeNull()
  await section.locator('label.switch').click()
  await expect(section.getByRole('status')).toHaveText('Saved', { timeout: 30_000 })
  await expect(control).toBeChecked()
  expect(await stored()).toBeTruthy()
  await page.reload()
  await expect(control).toBeChecked({ timeout: 30_000 })
  await section.locator('label.switch').click()
  await expect(section.getByRole('status')).toHaveText('Saved')
  await expect(control).not.toBeChecked()
  expect(await stored()).toBeNull()
})

test('Stub history stays separate from Social, asks before clearing, and only offers an enabled AniList connection', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const section = page.locator('[data-setting="tracking-activity"]')
  const clear = section.getByRole('button', { name: 'Clear history' })
  const cancel = section.getByRole('button', { name: 'Cancel' })
  const source = section.getByRole('button', { name: 'Import AniList history' })
  await tracking(page, null)
  await expect(source).toHaveCount(0)
  await clear.click()
  await expect(cancel).toBeFocused()
  await expect(section).toContainText('Clear Stub’s watch and reading history? Your lists stay unchanged.')
  expect(await overflowX(page)).toBeLessThanOrEqual(0)
  await cancel.click()
  await expect(clear).toBeFocused()
  await expect(section.getByRole('status')).toHaveCount(0)
  await tracking(page, null, { 'stub.sessions': '["anilist"]' })
  await expect(source).toBeVisible()
  await expect(clear).toBeVisible()
  await tracking(page, null, { 'stub.sources.disabled': '["anilist"]' })
  await expect(source).toHaveCount(0)
  await expect(clear).toBeVisible()
})

const postToSocial = (page: Page) => page.getByRole('switch', { name: 'Post to FKN Social', exact: true })
const shareLiveActivity = (page: Page) => page.getByRole('switch', { name: 'Share live activity', exact: true })
const posts = (page: Page) => page.locator('[data-setting="social"] .posts')
const neverRow = (page: Page) => page.locator('[data-setting="social-never"]')
const picker = (page: Page) => neverRow(page).locator('.control')
const chips = (page: Page) => neverRow(page).locator('.chip')
/** Where Social's popup was opened since the page loaded, by path (tests/fake-social.ts). */
const popups = (page: Page) => page.evaluate(() => (window as unknown as { specPopups?: string[] }).specPopups ?? [])
/** Each switch under Post to FKN Social, by its label, and whether it is on. */
const postSwitches = (page: Page) => posts(page).getByRole('switch').evaluateAll(inputs => inputs.map(input => [input.closest('label')!.textContent, (input as HTMLInputElement).checked]))

/** The two sharing groups, the post categories, and their shared tag picker. */
const socialRows = (page: Page) => panel(page).evaluate(block => {
  const edges = (element: Element) => {
    const { left, right, top, bottom } = element.getBoundingClientRect()
    return { left, right, top, bottom }
  }
  return {
    master: edges(block.querySelector('[data-setting="social"] > label.switch')!),
    rows: [...block.querySelectorAll('.posts > *')].map(edges),
    live: edges(block.querySelector('[data-setting="social-live"]')!),
    tags: edges(block.querySelector('[data-setting="social-never"]')!),
  }
})

const expectCompactPosts = async (page: Page, width: number, dir: 'ltr' | 'rtl' = 'ltr') => {
  const { master, rows, live, tags } = await socialRows(page)
  expect(rows).toHaveLength(POST_CATEGORIES.length)
  const lines = new Set(rows.map(row => Math.round(row.top)))
  expect(lines.size, 'one line on desktop and room for two per line on phones').toBeLessThanOrEqual(width === 1440 ? 1 : Math.ceil(rows.length / 2))
  for (const [at, row] of rows.entries()) {
    expect(Math.min(row.right - row.left, row.bottom - row.top), 'WCAG minimum target size').toBeGreaterThanOrEqual(24)
    expect(row.top).toBeGreaterThanOrEqual(master.bottom)
    const previous = rows[at - 1]
    if (previous && row.top < previous.bottom) {
      expect(dir === 'rtl' ? row.right <= previous.left : row.left >= previous.right, 'categories follow reading order').toBe(true)
    }
  }
  expect(live.top).toBeGreaterThanOrEqual(rows.at(-1)!.bottom)
  expect(tags.top).toBeGreaterThanOrEqual(live.bottom)
  expect(tags.left).toBeCloseTo(master.left, 0)
  expect(tags.right).toBeCloseTo(master.right, 0)
}

/** The contrast of each element's text on the backgrounds drawn under it, as WCAG counts it. */
const contrasts = (page: Page, selector: string) => page.locator(selector).evaluateAll(elements => elements.map(element => {
  const channels = (color: string) => {
    const [r = 0, g = 0, b = 0, a = 1] = color.match(/[\d.]+/g)!.map(Number)
    return { rgb: [r, g, b], a }
  }
  const over = (top: ReturnType<typeof channels>, under: number[]) => top.rgb.map((value, at) => value * top.a + under[at]! * (1 - top.a))
  const layers: ReturnType<typeof channels>[] = []
  for (let at: Element | null = element; at && layers.at(-1)?.a !== 1; at = at.parentElement) {
    const layer = channels(getComputedStyle(at).backgroundColor)
    if (layer.a) layers.push(layer)
  }
  const ground = layers.reduceRight((under, layer) => over(layer, under), [0, 0, 0])
  const luminance = (rgb: number[]) => rgb.map(value => value / 255).map(value => value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4)
    .reduce((sum, value, at) => sum + value * [0.2126, 0.7152, 0.0722][at]!, 0)
  const [light, dark] = [luminance(over(channels(getComputedStyle(element).color), ground)), luminance(ground)].sort((a, b) => b - a)
  return Math.round((light! + 0.05) / (dark! + 0.05) * 100) / 100
}))

for (const [width, height] of [[1440, 900], [390, 844]] as const) {
  test(`at ${width} px Post to FKN Social holds five compact switches and the shared tags follow live activity`, async ({ page }) => {
    await drawMontserrat(page)
    await page.setViewportSize({ width, height })
    await tracking(page)
    for (const text of ['label.switch', '.label', '.control .value']) {
      for (const ratio of await contrasts(page, `[data-setting^="social"] ${text}`)) expect(ratio, `${text}: WCAG AA`).toBeGreaterThanOrEqual(4.5)
    }
    await expect(postToSocial(page)).toBeChecked()
    expect(await postSwitches(page), 'in order, the videos on and the books off').toEqual(POST_CATEGORIES.map((name, at) => [name, at < 3]))
    await expect(neverRow(page).locator('.label')).toHaveText('Never post titles tagged')
    await expect(picker(page)).toHaveText('None')
    await expect(chips(page)).toHaveCount(0)
    await expectCompactPosts(page, width)
    expect(await overflowX(page)).toBeLessThanOrEqual(0)
    expect(await pastEdges(page, '[data-setting^="social"]', '[data-section]')).toEqual([])
  })
}

test('the shared tag picker stays available until both sharing switches are off', async ({ page }) => {
  for (const social of [null, NOTHING]) {
    await tracking(page, social)
    await expect(postToSocial(page), JSON.stringify(social)).not.toBeChecked()
    await expect(posts(page)).toHaveCount(0)
    await expect(neverRow(page)).toHaveCount(0)
  }
  await postToSocial(page).click()
  await expect(postToSocial(page)).toBeChecked()
  expect((await postSwitches(page)).map(([name]) => name)).toEqual(POST_CATEGORIES)
  await expect(neverRow(page)).toBeVisible()
  await shareLiveActivity(page).click()
  await expect(shareLiveActivity(page)).toBeChecked()
  await expect(neverRow(page)).toHaveCount(1)
  await postToSocial(page).click()
  await expect(postToSocial(page)).not.toBeChecked()
  await expect(posts(page)).toHaveCount(0)
  await picker(page).click()
  await page.getByRole('option', { name: '18+', exact: true }).click()
  await page.keyboard.press('Escape')
  await expect(chips(page)).toHaveText(['18+'])
  await shareLiveActivity(page).click()
  await expect(neverRow(page)).toHaveCount(0)
  await postToSocial(page).click()
  await expect(chips(page)).toHaveText(['18+'])
})

test('each switch under Post to FKN Social is kept across a reload', async ({ page }) => {
  await tracking(page)
  for (const name of ['Series', 'Manga', 'Webtoons']) await posts(page).getByRole('switch', { name, exact: true }).click()
  const switched = [['Anime', true], ['Series', false], ['Movies', true], ['Manga', true], ['Webtoons', true]]
  expect(await postSwitches(page)).toEqual(switched)
  expect(JSON.parse((await readLocal(page))['stub.social.categories']!)).toEqual({ series: false, manga: true, webtoons: true })
  await page.reload()
  await expect(postToSocial(page)).toBeChecked()
  expect(await postSwitches(page), 'kept').toEqual(switched)
})

// the owner's answer of 2026-12-09: Light Novels left the switches, and a choice of it kept from before is left as it is
test('a Light Novels switch kept on from before draws no switch, and a switch pressed leaves it as it was kept', async ({ page }) => {
  await tracking(page, ALLOWED, { 'stub.social.categories': '{"novels":true}' })
  expect(await postSwitches(page)).toEqual(POST_CATEGORIES.map((name, at) => [name, at < 3]))
  await posts(page).getByRole('switch', { name: 'Manga', exact: true }).click()
  expect(JSON.parse((await readLocal(page))['stub.social.categories']!)).toEqual({ novels: true, manga: true })
})

// someone who allowed stub before it posted reads: Social asks them about reads once a book's switch is turned on, and
// until they answer there the page says where
for (const [width, height] of [[1440, 900], [390, 844]] as const) {
  test(`at ${width} px a book's switch on with reads not allowed on Social shows where to allow them, inside the page, and none once Social allows them`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await tracking(page, ALLOWED, { 'stub.social.categories': '{"manga":true}' })
    const line = posts(page).locator('button.link')
    await expect(line).toHaveText('Allow reading posts on Social.')
    const { master, rows, live } = await socialRows(page)
    expect(rows, 'five category switches and the line').toHaveLength(6)
    expect(rows[5]!.right, 'inside Post to FKN Social').toBeLessThanOrEqual(master.right + 0.5)
    expect(rows[5]!.top, 'under the last switch').toBeGreaterThanOrEqual(rows[4]!.bottom)
    expect(live.top, 'the line stays above live activity').toBeGreaterThanOrEqual(rows[5]!.bottom)
    for (const ratio of await contrasts(page, '[data-setting="social"] .posts .link')) expect(ratio, 'WCAG AA').toBeGreaterThanOrEqual(4.5)
    expect(await overflowX(page)).toBe(0)
    // another book's switch adds no kind, so it asks nothing: each ask would bring Social's card back
    await posts(page).getByRole('switch', { name: 'Webtoons', exact: true }).click()
    await expect(line).toBeVisible()
    expect(await popups(page), 'nothing asked').toEqual([])
    // the line's own press asks, and opens Social where the card waits: the fake allows an ask at once, as the viewer
    // allowing it there would
    await line.click()
    await expect(line).toHaveCount(0)
    expect(await popups(page)).toEqual(['/embed/apps'])
    expect(JSON.parse((await readLocal(page))['spec.social']!).posts.sort()).toEqual(['completed', 'read', 'started', 'watched'])
  })
}

test('the picker reads None, 18+ and a typed tag picked are chips, the picks are kept across a reload, and each chip removes its own', async ({ page }) => {
  await tracking(page)
  await expect(picker(page)).toHaveText('None')
  await picker(page).click()
  await expect(page.getByRole('option').first(), '18+ first, then the genres').toHaveText('18+')
  await page.getByRole('option', { name: '18+', exact: true }).click()
  await page.getByPlaceholder('Filter genres & tags').fill('Gore')
  await page.getByRole('option', { name: 'Gore', exact: true }).click()
  await page.keyboard.press('Escape')
  await expect(picker(page)).toHaveText('18+, Gore')
  await expect(chips(page)).toHaveText(['18+', 'Gore'])
  for (const ratio of await contrasts(page, '[data-setting="social-never"] .chip, [data-setting="social-never"] .control .value')) expect(ratio, 'WCAG AA').toBeGreaterThanOrEqual(4.5)
  expect((await readLocal(page))[NEVER_KEY]).toBe('["18+","Gore"]')

  await page.reload()
  await expect(chips(page), 'kept').toHaveText(['18+', 'Gore'])
  await neverRow(page).getByRole('button', { name: 'Remove 18+' }).click()
  await expect(chips(page)).toHaveText(['Gore'])
  await neverRow(page).getByRole('button', { name: 'Remove Gore' }).click()
  await expect(chips(page)).toHaveCount(0)
  await expect(picker(page)).toHaveText('None')
  expect((await readLocal(page))[NEVER_KEY]).toBeUndefined()
})

test('Tab follows the visible categories, activity, tags and picker, every one drawing a ring', async ({ page }) => {
  await tracking(page, ALLOWED, { [NEVER_KEY]: '["Gore","Nudity"]' })
  await postToSocial(page).focus()
  const reached: string[] = []
  for (let step = 0; step < POST_CATEGORIES.length + 5; step++) {
    await page.keyboard.press('Tab')
    reached.push(await page.evaluate(() => {
      const focused = document.activeElement!
      const { outlineStyle, outlineWidth } = getComputedStyle(focused)
      const labelled = focused.getAttribute('aria-labelledby')
      const name = focused.getAttribute('aria-label') ?? (labelled ? document.getElementById(labelled)!.textContent : focused.closest('label')!.textContent)
      return outlineStyle !== 'none' && parseFloat(outlineWidth) > 0 ? name! : `${name} with no ring`
    }))
  }
  expect(reached).toEqual([...POST_CATEGORIES, 'Share live activity', 'Remove Gore', 'Remove Nudity', 'Never post titles tagged', 'Show friends’ activity on titles'])
})

test('reading friends’ activity requests profile links alone and can be turned off on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 })
  await tracking(page, null)
  const control = page.getByRole('switch', { name: 'Show friends’ activity on titles', exact: true })
  const pending = page.locator('[data-setting="friend-lists"] .line')
  await expect(control).not.toBeChecked()
  expect(await popups(page)).toEqual([])
  await control.click()
  await expect(pending).toHaveText('Allow it on Social.')
  expect(await popups(page)).toEqual(['/embed/apps'])
  expect(JSON.parse((await readLocal(page))['spec.social']!)).toEqual({ ...NOTHING, asked: ['friendLinks'] })
  await page.evaluate(next => localStorage.setItem('spec.social', JSON.stringify(next)), { ...NOTHING, friendLinks: ['anilist.co'] })
  await expect(pending).toHaveCount(0)
  await expect(control).toBeChecked()
  await expect(postToSocial(page)).not.toBeChecked()
  await expect(shareLiveActivity(page)).not.toBeChecked()
  expect(await overflowX(page)).toBeLessThanOrEqual(0)
  await control.click()
  await expect(control).toBeEnabled()
  await expect(control).not.toBeChecked()
  expect(JSON.parse((await readLocal(page))['spec.social']!)).toEqual(NOTHING)
  expect(await popups(page)).toEqual(['/embed/apps'])
})

test('with motion reduced, the picker turns its arrow and its border at once', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await tracking(page)
  const durations = () => picker(page).evaluate(control => [control, control.querySelector('.chevron')!].map(element => getComputedStyle(element).transitionDuration))
  expect(await durations()).toEqual(['0s', '0s'])
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  expect(await durations(), 'the control: they turn over 0.15 s otherwise').toEqual(['0.15s, 0.15s', '0.15s'])
})

for (const [language, dir] of [['ar', 'rtl'], ['de', 'ltr']] as const) {
  test(`${language}: compact post categories follow reading order and shared tags span the panel at 1440 and 390 px`, async ({ page }) => {
    const words = catalogues()[language]!
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 900 })
      await tracking(page, ALLOWED, { [LANGUAGE_KEY]: language, [NEVER_KEY]: '["18+","Gore"]' })
      expect(await page.locator('html').evaluate(html => getComputedStyle(html).direction)).toBe(dir)
      expect((await postSwitches(page)).map(([name]) => name)).toEqual(['Anime#category', 'Series#category', 'Movies#category', 'Manga#category', 'Webtoons#category'].map(id => words[id]))
      await expect(neverRow(page).locator('.label')).toHaveText(words['Never post titles tagged']!)
      await expect(chips(page)).toHaveText([words['18+#a title for adults only']!, 'Gore'])
      await expectCompactPosts(page, width, dir)
      await neverRow(page).getByRole('button', { name: /Gore/ }).click()
      await expect(chips(page)).toHaveCount(1)
      await expect(picker(page)).toHaveText(words['18+#a title for adults only']!)
      await neverRow(page).getByRole('button', { name: new RegExp(words['18+#a title for adults only']!.replace('+', '\\+')) }).click()
      await expect(picker(page)).toHaveText(words['None#no genre or tag picked']!)
      expect(await overflowX(page), `${width} px`).toBeLessThanOrEqual(0)
      expect(await pastEdges(page, '[data-setting^="social"]', '[data-section]'), `${width} px`).toEqual([])
    }
  })
}

test('Friends on Social opens its setting in Social and follows changes independently of Discord', async ({ page }) => {
  const access = { ...ALLOWED, activity: true, shownToFriends: false, integrations: { discord: 'disconnected' } }
  await tracking(page, access, { 'stub.social.discord-party': 'on' })
  const live = page.locator('[data-setting="social-live"]')
  const friends = live.getByRole('group', { name: 'Friends on Social' })
  const discord = live.getByRole('group', { name: 'Discord' })
  await expect(shareLiveActivity(page)).toBeChecked()
  await expect(friends.getByRole('status')).toHaveText('Off')
  await expect(discord.getByRole('status')).toHaveText('Not connected')
  await expect(discord.getByRole('button')).toHaveText('Connect')
  expect(await popups(page)).toEqual([])
  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: 844 })
    expect(await overflowX(page)).toBeLessThanOrEqual(0)
    expect(await pastEdges(page, '.destination', '.destination')).toEqual([])
    for (const ratio of await contrasts(page, '.destination strong, .destination [role="status"], .destination button')) expect(ratio).toBeGreaterThanOrEqual(4.5)
  }
  const turnOn = friends.getByRole('button', { name: 'Turn on' })
  await shareLiveActivity(page).focus()
  await page.keyboard.press('Tab')
  await expect(turnOn).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(turnOn).toBeEnabled()
  expect(await popups(page)).toEqual(['/embed/apps'])
  await expect(friends.getByRole('status')).toHaveText('Off')
  await page.evaluate(next => localStorage.setItem('spec.social', JSON.stringify(next)), { ...access, shownToFriends: true })
  await expect(friends.getByRole('status')).toHaveText('On')
  await friends.getByRole('button', { name: 'Change' }).click()
  expect(await popups(page)).toEqual(['/embed/apps', '/embed/apps'])
  await expect(discord.getByRole('status')).toHaveText('Not connected')
  await expect(postToSocial(page)).toBeChecked()
  await expect(page.locator('[data-setting="discord-party"]').getByRole('switch')).toBeChecked()
  await page.evaluate(() => localStorage.setItem('spec.social', JSON.stringify({ ready: false, reason: 'signed-out' })))
  await expect(live.getByRole('group')).toHaveCount(0)
  await expect(shareLiveActivity(page)).not.toBeChecked()
})

test('Discord shows expiry and recovers without changing the Social posts or party switch', async ({ page }) => {
  const access = { ...ALLOWED, activity: true, integrations: { discord: 'expired' } }
  const connection = page.locator('[data-discord-state]')
  const invite = page.getByRole('switch', { name: 'Start watch parties and share invites in your live activity' })
  await tracking(page, access, { 'stub.social.discord-party': 'on' })
  await expect(postToSocial(page)).toBeChecked()
  await expect(shareLiveActivity(page)).toBeChecked()
  await expect(page.getByRole('group', { name: 'Friends on Social' })).toHaveCount(0)
  await expect(invite).toBeChecked()
  await expect(connection.getByRole('status')).toHaveText('Sign-in expired')
  expect(await popups(page)).toEqual([])
  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: 844 })
    expect(await overflowX(page)).toBeLessThanOrEqual(0)
    expect(await pastEdges(page, '[data-discord-state] > *', '[data-discord-state]')).toEqual([])
    for (const ratio of await contrasts(page, '[data-discord-state] > *')) expect(ratio).toBeGreaterThanOrEqual(4.5)
  }
  await connection.getByRole('button', { name: 'Reconnect' }).click()
  expect(await popups(page)).toEqual(['/embed/integrations/discord'])
  await expect(connection.getByRole('status')).toHaveText('Sign-in expired')
  await page.evaluate(next => localStorage.setItem('spec.social', JSON.stringify(next)), { ...access, integrations: { discord: 'connected' } })
  await expect(connection.getByRole('status')).toHaveText('Connected')
  await expect(connection.getByRole('button', { name: 'Discord settings' })).toBeVisible()
  await expect(postToSocial(page)).toBeChecked()
  await expect(invite).toBeChecked()
  await shareLiveActivity(page).click()
  await expect(connection).toHaveCount(0)
  await expect(postToSocial(page)).toBeChecked()
})

test('Party invites require live activity access, persist on reload, and turn off with sharing', async ({ page }) => {
  const toggle = page.getByRole('switch', { name: 'Start watch parties and share invites in your live activity' })
  await tracking(page, { ...ALLOWED, activity: true })
  await expect(toggle).not.toBeChecked()
  await toggle.click()
  await page.reload()
  await expect(toggle).toBeChecked()
  expect(await popups(page)).toEqual([])
  await shareLiveActivity(page).click()
  await expect(toggle).toHaveCount(0)
  expect((await readLocal(page))['stub.social.discord-party']).toBeUndefined()
})

test('Share live activity, pressed, is asked with a line to Social until allowed there, apart from Post to FKN Social, in WCAG AA contrast', async ({ page }) => {
  const liveLine = page.locator('[data-setting="social-live"] .line')
  for (const [width, height] of [[1440, 900], [390, 844]] as const) {
    await page.setViewportSize({ width, height })
    await tracking(page, null)
    await expect(shareLiveActivity(page)).not.toBeChecked()
    await shareLiveActivity(page).click()
    await expect(shareLiveActivity(page)).toBeChecked()
    await expect(liveLine).toHaveText('Allow it on Social.')
    await expect(liveLine).toHaveJSProperty('tagName', 'BUTTON')
    await expect(postToSocial(page)).not.toBeChecked()
    expect(JSON.parse((await readLocal(page))['spec.social']!)).toEqual({ ...NOTHING, asked: ['activity'] })
    expect(await popups(page), 'opened on the press').toEqual(['/embed/apps'])
    for (const ratio of await contrasts(page, '[data-setting="social-live"] label.switch, [data-setting="social-live"] .line')) expect(ratio, 'WCAG AA').toBeGreaterThanOrEqual(4.5)
    expect(await overflowX(page)).toBeLessThanOrEqual(0)
    expect(await pastEdges(page, '[data-setting="social-live"]', '[data-section]')).toEqual([])

    await page.reload()
    await expect(panel(page)).toHaveAttribute('data-section', 'tracking')
    await expect(shareLiveActivity(page)).toBeChecked()
    await expect(liveLine).toHaveText('Allow it on Social.')
    await liveLine.click()
    await expect.poll(() => popups(page), "the line opens Social on stub's asks").toEqual(['/embed/apps'])

    // allowed on Social, which tells the open page itself (@banou/social 0.1.2): no reload needed
    await page.evaluate(next => localStorage.setItem('spec.social', JSON.stringify(next)), { ...NOTHING, activity: true })
    await expect(liveLine).toHaveCount(0)
    await expect(shareLiveActivity(page)).toBeChecked()

    await shareLiveActivity(page).click()
    await expect(shareLiveActivity(page)).not.toBeChecked()
    expect(JSON.parse((await readLocal(page))['spec.social']!)).toEqual(NOTHING)
  }
})

// Social tells the open page each answer given there (@banou/social 0.1.2): the switches follow it with no reload
test('with Tracking open, Social set up and allowing stub turns both switches on by itself, and a Stop made there turns them off', async ({ page }) => {
  const answered = (social: object) => page.evaluate(social => localStorage.setItem('spec.social', JSON.stringify(social)), social)
  await tracking(page, { ready: false, reason: 'setup' })
  await expect(page.locator('[data-setting="social"] .line')).toHaveText('Pick a name on Social first.')
  await expect(postToSocial(page)).not.toBeChecked()
  await expect(shareLiveActivity(page)).not.toBeChecked()
  await answered({ ...ALLOWED, activity: true })
  await expect(postToSocial(page)).toBeChecked()
  await expect(shareLiveActivity(page)).toBeChecked()
  await expect(page.locator('[data-setting="social"] .line, [data-setting="social-live"] .line')).toHaveCount(0)
  await answered(NOTHING)
  await expect(postToSocial(page)).not.toBeChecked()
  await expect(shareLiveActivity(page)).not.toBeChecked()
  expect(await popups(page), 'nothing asked').toEqual([])
})

for (const [language, dir] of [['ar', 'rtl'], ['de', 'ltr']] as const) {
  test(`${language}: Share live activity and both destinations fit wide and narrow screens`, async ({ page }) => {
    const words = catalogues()[language]!
    for (const width of [1440, 390, 320]) {
      await page.setViewportSize({ width, height: 900 })
      await tracking(page, { ...ALLOWED, activity: true, shownToFriends: true, integrations: { discord: 'expired' } }, { [LANGUAGE_KEY]: language })
      expect(await page.locator('html').evaluate(html => getComputedStyle(html).direction)).toBe(dir)
      const label = page.locator('[data-setting="social-live"] label.switch')
      await expect(label).toHaveText(words['Share live activity']!)
      await expect(page.locator('[data-setting="social"] > label.switch')).toHaveText(words['Post to FKN Social']!)
      const friends = page.getByRole('group', { name: words['Friends on Social']! })
      await expect(friends.getByRole('status')).toHaveText(words['On#live activity']!)
      await expect(friends.getByRole('button')).toHaveText(words.Change!)
      await expect(page.locator('[data-discord-state] [role="status"]')).toHaveText(words['Sign-in expired']!)
      await expect(page.locator('[data-discord-state] button')).toHaveText(words.Reconnect!)
      expect(await pastEdges(page, '.destination', '.destination')).toEqual([])
      await expect(page.locator('[data-setting="social-live"]').getByRole('switch')).toBeChecked()
      const party = page.locator('[data-setting="discord-party"]')
      await expect(party.locator('label')).toHaveText(words['Start watch parties and share invites in your live activity']!)
      expect(await pastEdges(page, '[data-setting="discord-party"]', '[data-section]')).toEqual([])
      expect(await overflowX(page), `${width} px`).toBeLessThanOrEqual(0)
      expect(await pastEdges(page, '[data-setting="social-live"]', '[data-section]'), `${width} px`).toEqual([])
    }
  })
}

// the search page's filter chips, drawn by the component Settings shares since, keep the look they had on that page
test("the search page's filter chips keep their look", async ({ page }) => {
  await page.goto(`${origin}/search?genre=Action&tag=Gore`)
  const row = page.locator('.chips').filter({ has: page.locator('.chip') })
  await expect(row.locator('.chip')).toHaveText(['Action', 'Gore'])
  const looks = () => row.evaluate(row => {
    const pick = (element: Element, names: string[]) => {
      const style = getComputedStyle(element)
      return Object.fromEntries(names.map(name => [name, style.getPropertyValue(name)]))
    }
    return {
      row: pick(row, ['display', 'flex-wrap', 'align-items', 'gap', 'margin-bottom', 'min-height']),
      chip: pick(row.querySelector('.chip')!, [
        'display', 'align-items', 'gap', 'padding-top', 'padding-right', 'padding-bottom', 'padding-left', 'border-radius', 'border-top-width',
        'border-top-style', 'border-top-color', 'background-color', 'color', 'font-size', 'font-weight', 'cursor',
      ]),
    }
  })
  expect(await looks()).toEqual({
    row: { display: 'flex', 'flex-wrap': 'wrap', 'align-items': 'center', gap: '6px', 'margin-bottom': '25px', 'min-height': '30px' },
    chip: {
      display: 'flex', 'align-items': 'center', gap: '5px', 'padding-top': '4px', 'padding-right': '6px', 'padding-bottom': '4px', 'padding-left': '11px',
      'border-radius': '20px', 'border-top-width': '1px', 'border-top-style': 'solid', 'border-top-color': 'rgba(255, 255, 255, 0.15)',
      'background-color': 'rgba(255, 255, 255, 0.06)', color: 'rgba(255, 255, 255, 0.85)', 'font-size': '14px', 'font-weight': '400', cursor: 'pointer',
    },
  })
  await row.locator('.chip').first().hover()
  expect(await row.locator('.chip').first().evaluate(chip => [getComputedStyle(chip).borderTopColor, getComputedStyle(chip).color])).toEqual(['rgba(255, 255, 255, 0.4)', 'rgb(255, 255, 255)'])
})

test.describe('in Toronto', () => {
  test.use({ timezoneId: 'America/Toronto' })

  test('Country is Automatic, naming Canada, until one is picked, which stays across a reload', async ({ page }) => {
    await page.goto(`${origin}/settings`)
    const country = () => page.getByRole('combobox', { name: 'Country' })
    await expect(country().locator('option:checked')).toHaveText('Automatic (Canada)')
    await expect(page.locator('[data-setting="country"]'), 'first, before the sign-ins').toBeVisible()
    expect((await panel(page).locator('.rows > .row').first().getAttribute('data-setting'))).toBe('country')

    await country().selectOption('JP')
    expect((await readLocal(page))['stub.country']).toBe('JP')
    await page.reload()
    await expect(country().locator('option:checked')).toHaveText('Japan')

    await country().selectOption('')
    await expect(country().locator('option:checked')).toHaveText('Automatic (Canada)')
    expect((await readLocal(page))['stub.country'], 'Automatic keeps nothing').toBeUndefined()
  })
})

// HOR-1026 (stub in the viewer's language): the page's own words and its notice's, each text run and label, a run split
// where the page joins its counts with ` · `
const wordsIn = (page: Page, selector: string) => page.evaluate(selector => {
  const words: string[] = []
  const walk = (element: Element) => {
    for (const name of ['aria-label', 'title', 'placeholder']) if (element.getAttribute(name)) words.push(element.getAttribute(name)!)
    let run = ''
    for (const child of [...element.childNodes, null]) {
      if (child?.nodeType === Node.TEXT_NODE) run += child.textContent
      else {
        words.push(...run.split(' · ').map(part => part.trim()).filter(Boolean))
        run = ''
        if (child instanceof Element) walk(child)
      }
    }
  }
  for (const root of document.querySelectorAll(selector)) walk(root)
  return words
}, selector)

/** Each element in `selector` that reaches past the left or right edge of the box `within` holds it. */
const pastEdges = (page: Page, selector: string, within: string) => page.locator(selector).evaluateAll((roots, within) => roots.flatMap(root => {
  const { left, right } = (root.closest(within) ?? root).getBoundingClientRect()
  return [...root.querySelectorAll('*')].filter(element => {
    const box = element.getBoundingClientRect()
    return box.width && (box.left < left - 0.5 || box.right > right + 0.5)
  }).map(element => `${element.tagName}.${element.className}: ${element.textContent}`)
}), within)

const SETTINGS = 'h1, nav.index, [data-section]'

/**
 * Draws Sources with an added source in each state, a source off, a sign out asked, an address refused, then Playback,
 * then the notice a link raises, at `width`, and returns their words and what runs past its card, its section or
 * its edge. Picks no element by its English.
 */
const drawnWords = async (page: Page, width: number) => {
  await page.setViewportSize({ width, height: 900 })
  const past: string[] = []
  const overflow: number[] = []
  const settled = async () => {
    past.push(...await pastEdges(page, '[data-source]', '[data-source]'), ...await pastEdges(page, '[data-section]', '[data-section]'))
    overflow.push(await overflowX(page))
  }
  await page.goto(`${origin}/legal`)
  await page.evaluate(list => {
    localStorage.setItem('stub-enabled-plugins', JSON.stringify(list))
    localStorage.setItem('stub.sessions', JSON.stringify(['anilist', 'mal']))
    localStorage.setItem('stub.sources.disabled', JSON.stringify(['simkl']))
    localStorage.setItem('stub.site-status', JSON.stringify({
      crunchyroll: { state: 'signed-in', checkedAt: Date.now() },
      anilist: { state: 'signed-out', checkedAt: Date.now() },
      mal: { state: 'signed-in', checkedAt: Date.now() },
    }))
  }, SPEC_SOURCES)
  await page.goto(`${origin}/settings#sources`)
  await expect(page.locator('[data-account="mal"] .actions button')).toBeVisible({ timeout: 30_000 })
  await page.locator('[data-account="mal"] .actions button').click()
  await expect(page.locator('[data-account="mal"] .confirm')).toBeVisible()
  await settled()
  // This publisher's name contains the separator in the English date-range message.
  // Keep the translated words on either side under test.
  const words = (await wordsIn(page, SETTINGS)).map(word => word.replaceAll('Hana to Yume+', '花とゆめ＋'))

  await page.goto(`${origin}/settings#plugins`)
  await expect(page.locator('[data-section="plugins"]')).toBeVisible()
  await expect(page.locator(`[data-plugin="${SPEC_SOURCES[0]}"] .pill[data-state="connected"]`)).toBeVisible()
  await settled()
  words.push(...await wordsIn(page, SETTINGS))
  await page.locator('.group input').fill('not a package')
  await page.locator('.group button').click()
  await expect(page.locator('[role="alert"]')).not.toHaveText('')
  await settled()
  words.push(...await wordsIn(page, '.by-address'))

  await page.goto(`${origin}/settings#playback`)
  await expect(page.locator('[data-section="playback"]')).toBeVisible()
  await settled()
  words.push(...await wordsIn(page, SETTINGS))

  await page.goto(`${origin}/legal`)
  await page.evaluate(() => localStorage.removeItem('stub-enabled-plugins'))
  await page.goto(`${origin}/settings?plugins=${SPEC_SOURCES[0]}&plugins=https:dead.spec.test`)
  const notice = '[role="status"]:has(.notice)'
  await expect(page.locator(`${notice} li`)).toHaveCount(2)
  past.push(...await pastNotice(page.locator(notice)))
  overflow.push(await overflowX(page))
  words.push(...await wordsIn(page, notice))
  return { words, past, overflow }
}

test.describe('in German, Japanese and the pseudo-language', () => {
  test.use({ timezoneId: 'America/Toronto' })

  for (const language of [PSEUDO, 'de', 'ja']) {
    test(`${language}: Sources, Playback and the notice run past nothing at 1440 and 390 px, with none of their own words in English`, async ({ page }) => {
      test.setTimeout(240_000)
      await page.addInitScript(([key, value]) => localStorage.setItem(key!, value!), [LANGUAGE_KEY, language])
      const code = english()
      const translated = language === PSEUDO ? undefined : catalogues()[language]
      for (const width of [1440, 390]) {
        const { words, past, overflow } = await drawnWords(page, width)
        await expect(page.locator('html')).toHaveAttribute('lang', language)
        expect(overflow, `${width} px`).toEqual([0, 0, 0, 0, 0])
        expect(past, `${width} px`).toEqual([])
        expect(words.length, `${width} px: the control, the page's words were read`).toBeGreaterThan(400)
        expect(englishIn(words, code, translated), `${width} px`).toEqual([])
      }
    })
  }

  test('the control: in English the same reading finds the page\'s own words', async ({ page }) => {
    test.setTimeout(120_000)
    const { words } = await drawnWords(page, 1440)
    await expect(page.locator('html')).toHaveAttribute('lang', 'en')
    expect(englishIn(words, english()).length).toBeGreaterThan(60)
  })
})

test('source names link to each original site independently of the package and its switches', async ({ page, context }) => {
  await withSources(page, SPEC_SOURCES)
  const card = (id: string) => page.locator(`[data-source="${id}"]`).first()
  for (const [id, href] of [
    ['anilist', 'https://anilist.co/'],
    ['spec-anime', 'https://anime.example/'],
    ['spec-a', 'https://releases.example/'],
    ['spec-b', 'https://batches.example/archive/'],
  ]) {
    const link = card(id!).locator('h4 a')
    await expect(link).toHaveAttribute('href', href!)
    await expect(link).toHaveAttribute('target', '_blank')
    await expect(link).toHaveAttribute('rel', /noreferrer/)
  }
  await expect(card('spec-c').locator('h4')).toHaveText('Spec Archive')
  await expect(card('spec-c').locator('h4 a')).toHaveCount(0)
  await expect(card('spec-b').locator('.from')).toHaveText('npm:@spec/source-family')
  await context.route('https://batches.example/archive/', route => route.fulfill({ contentType: 'text/html', body: '<title>Source site</title>' }))
  const before = page.url()
  const popup = page.waitForEvent('popup')
  await card('spec-b').getByRole('link', { name: 'Spec Batches' }).click()
  const opened = await popup
  try {
    await expect(opened).toHaveURL('https://batches.example/archive/')
    expect(await opened.evaluate(() => [window.opener, document.referrer])).toEqual([null, ''])
  } finally { await opened.close() }
  await expect(page).toHaveURL(before)
  await expect(card('spec-b').getByRole('switch', { name: 'Spec Batches source' })).toBeChecked()
})

// Only the interface chooser and mount use this package. Stub still verifies its pin, serves
// the public catalogue, handles the native confirmation and owns the frame's lifetime.
const openAppearance = async (page: Page) => {
  const url = 'https://preview.sdbx.app/'
  await page.route(url, route => route.fulfill({
    contentType: 'text/html',
    body: `<button onclick="parent.postMessage('play', '*')">Play first episode</button>`,
  }))
  await page.addInitScript(address => {
    if (window !== top) return
    const pin = { uri: 'npm:@spec/interface', version: '1', installedAt: 1, name: 'Spec interface' }
    const trackingDevice = async () => {
      document.documentElement.dataset.interfaceDevice = 'spec'
      return 'spec'
    }
    const mount = async (uri: string, { iframe, signal, payload }: { iframe: HTMLIFrameElement, signal: AbortSignal, payload: UiHost }) => {
      if (uri !== pin.uri) throw new Error('Unknown package')
      const play = (event: MessageEvent) => {
        if (event.source !== iframe.contentWindow || event.data !== 'play') return
        void payload.browse({ id: 'home', screen: { kind: 'home' } }, async home => {
          if (home.tag !== 'results' || !home.cards[0]) return
          await payload.browse({ id: 'title', screen: { kind: 'title', ref: home.cards[0].ref } }, async title => {
            if (title.tag === 'title' && title.parts[0]) void payload.requestOpen(title.parts[0].ref)
          })
        })
      }
      const remote: UiSurface = {
        describe: async () => ({ protocol: 'stub-ui@1', screens: ['home', 'search', 'title'] }),
        display: async () => window.addEventListener('message', play, { signal }),
      }
      iframe.src = address
      const closed = Promise.withResolvers<void>()
      return { remote, closed: closed.promise, unmount: () => closed.resolve() }
    }
    const list = async () => [pin]
    Object.assign(window, { specInterface: { trackingDevice, list, pick: list, mount } })
  }, url)
  await page.goto(`${origin}/settings#appearance`)
  const choose = page.getByRole('button', { name: 'Choose interface' })
  const preview = page.getByRole('button', { name: 'Preview', exact: true })
  const frame = page.locator('iframe[title="Spec interface"]')
  const back = page.getByRole('button', { name: 'Back to Stub' })
  await expect(choose).toBeVisible({ timeout: 15_000 })
  return { choose, preview, frame, back }
}

test('Home honors an installed interface but ignores an old Paper default for the same device', async ({ page }) => {
  const { choose, preview, frame, back } = await openAppearance(page)
  await expect(page.getByText('Paper', { exact: true })).toHaveCount(0)
  await expect(preview).toHaveCount(0)
  await choose.click()
  await preview.click()
  await page.getByRole('button', { name: 'Make default' }).click()
  await expect(page.getByRole('button', { name: 'Use Stub' })).toBeVisible()
  await back.click()
  await expect(choose).toBeVisible()
  await page.goto(origin)
  await expect(frame).toBeVisible()
  await page.evaluate(() => {
    const pin = { uri: 'builtin:paper', version: '1', installedAt: 0, name: 'Paper' }
    localStorage.setItem('stub.interface', JSON.stringify({ device: 'spec', pin }))
  })
  await page.goto(origin)
  await expect(page.locator('html')).toHaveAttribute('data-interface-device', 'spec')
  await expect(page.getByRole('heading', { name: 'Popular movies', exact: true })).toBeVisible({ timeout: 15000 })
  expect((await readLocal(page))['stub.interface']).toBeUndefined()
  await expect(page.locator('iframe[title="Paper"]')).toHaveCount(0)
})

test('an installed interface asks Stub before opening an episode and exits without becoming the default', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 740 })
  await page.route('https://graphql.anilist.co/**', route => {
    const media = {
      id: 154587, format: 'TV', type: 'ANIME', isAdult: false, status: 'FINISHED', episodes: 28,
      title: { english: 'Frieren' }, airingSchedule: { edges: [{ node: { episode: 1, airingAt: 1 } }] },
    }
    const data = route.request().postData()?.includes('PublicTitle') ? { Media: media }
      : { anime: { media: [media] }, books: { media: [] } }
    return route.fulfill({ json: { data }, headers: { 'access-control-allow-origin': '*' } })
  })
  await page.addInitScript(() => {
    if (window === parent) localStorage.setItem('stub.sources.disabled', '["jw","anizip"]')
  })
  const { choose, preview, frame, back } = await openAppearance(page)
  await choose.click()
  await expect(preview).toBeVisible()
  await expect(frame).toHaveCount(0)
  await preview.press('Enter')
  await expect(frame).toHaveAttribute('sandbox', 'allow-scripts allow-same-origin')
  const play = frame.contentFrame().getByRole('button', { name: 'Play first episode' })
  const dialog = page.getByRole('dialog', { name: 'Frieren' })
  const answer = async (name: 'Cancel' | 'Play') => {
    // Chromium can deliver a pointer click to the iframe itself while the child is becoming interactive.
    await expect(frame).toBeVisible()
    await expect(play).toBeVisible()
    await expect(play).toBeEnabled()
    await play.press('Enter')
    await expect(dialog).toContainText('Episode 1')
    const button = dialog.getByRole('button', { name, exact: true })
    // Wait for pointer events to reach the dialog above the frame before submitting once.
    await expect.poll(async () => {
      await button.hover()
      return button.evaluate(node => node.matches(':hover'))
    }).toBe(true)
    await button.click()
  }
  await answer('Cancel')
  await expect(dialog).toBeHidden()
  await answer('Play')
  await expect(page).toHaveURL(/\/watch\/ag:\(anilist:154587\)\/ag:\(anilist:154587-1\)/)
  await expect(frame).toHaveCount(0)
  await page.goBack()
  await expect(frame).toBeVisible()
  await back.press('Enter')
  await expect(choose).toBeFocused()
  await expect(preview).toBeVisible()
  await page.keyboard.press('Tab')
  await expect(preview).toBeFocused()
  await expect(frame).toHaveCount(0)
  expect((await readLocal(page))['stub.interface']).toBeUndefined()
})

test('a source change revokes a preview and leaves a usable retry and exit on a narrow RTL page', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 610 })
  const { choose, preview, frame, back } = await openAppearance(page)
  await page.evaluate(() => { document.documentElement.dir = 'rtl' })
  await choose.click()
  await preview.click()
  await expect(frame).toBeVisible()
  await frame.contentFrame().getByRole('button').focus()
  await expect(back).not.toBeFocused()
  await page.evaluate(() => {
    localStorage.setItem('stub.sources.disabled', '["anilist","jw"]')
    dispatchEvent(new StorageEvent('storage', { key: 'stub.sources.disabled', storageArea: localStorage }))
  })
  await expect(frame).toHaveCount(0)
  await expect(back).toBeFocused()
  await page.getByRole('button', { name: 'Retry' }).click()
  await expect(frame).toBeVisible()
  expect(await overflowX(page)).toBeLessThanOrEqual(0)
  await page.evaluate(() => sessionStorage.removeItem('stub.interface.candidate'))
  await back.click()
  await expect(choose).toBeFocused()
})

test('title language stays separate from the interface and can return to Automatic', async ({ page }) => {
  await page.goto(origin + '/settings#language')
  const titles = page.getByRole('combobox', { name: 'Title language', exact: true })
  await expect(titles.locator('option')).toHaveText(['Automatic', 'English', 'Romaji', 'Native'])
  await titles.selectOption({ label: 'Romaji' })
  await expect(titles).toHaveValue('jp-en')
  await page.reload()
  await expect(titles).toHaveValue('jp-en')
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
  await titles.selectOption({ label: 'Automatic' })
  expect(await page.evaluate(() => localStorage.getItem('stub.title-language'))).toBeNull()
})

test('the quick jump palette navigates only on selection and leaves typing and dialogs alone', async ({ page }) => {
  await page.goto(origin + '/settings#appearance')
  const dialog = page.getByRole('dialog', { name: 'Search or jump to…' })
  const field = dialog.getByRole('combobox')
  const opener = page.locator('header .jump-key')
  await expect(opener).toBeVisible()
  await opener.click()
  await expect(field).toBeFocused()
  await field.fill('Playback')
  await expect(dialog.getByRole('option', { selected: true })).toHaveText('Playback')
  await expect(page).toHaveURL(origin + '/settings#appearance')
  await field.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(opener).toBeFocused()
  await page.keyboard.press('Control+k')
  await field.fill('Playback')
  await field.press('Enter')
  await expect(panel(page)).toHaveAttribute('data-section', 'playback')
  await expect(dialog).toHaveCount(0)
  const spoilers = page.getByRole('switch', { name: 'Hide episode spoilers' })
  await spoilers.click()
  await expect(spoilers).toBeFocused()
  await page.keyboard.press('Control+k')
  await expect(field).toBeFocused()
  await field.press('Escape')
  await expect(spoilers).toBeFocused()
  await expect(spoilers).toBeChecked()
  await page.keyboard.press('Meta+k')
  await expect(field).toBeFocused()
  await field.press('ArrowDown')
  await expect(dialog.getByRole('option', { selected: true })).toHaveText('My list')
  await field.press('Escape')
  await page.keyboard.press('/')
  await expect(field).toHaveValue('')
  await field.fill('Frieren & friends')
  await expect(page).toHaveURL(origin + '/settings#playback')
  await field.press('Enter')
  await expect(page).toHaveURL(origin + '/search?q=Frieren+%26+friends')
  await page.goBack()
  await expect(page).toHaveURL(origin + '/settings#playback')
  await picks(page, 'Appearance')
  const address = page.getByRole('textbox', { name: 'Package address' })
  await address.press('/')
  await address.press('Control+k')
  await expect(address).toHaveValue('/')
  await expect(dialog).toHaveCount(0)
  await page.evaluate(() => {
    const edit = document.createElement('textarea')
    document.body.appendChild(document.createElement('div')).attachShadow({ mode: 'open' }).appendChild(edit)
    edit.focus()
  })
  await page.keyboard.press('/')
  await expect(dialog).toHaveCount(0)
  await page.evaluate(() => document.body.appendChild(document.createElement('dialog')).showModal())
  await page.keyboard.press('Control+k')
  await expect(dialog).toHaveCount(0)
  await page.keyboard.press('Escape')
  await page.locator('header .logo').focus()
  await page.keyboard.press('/')
  await expect(field).toBeFocused()
  await page.goBack()
  await expect(dialog).toHaveCount(0)
})

test('optional header navigation follows real visits and both switches persist', async ({ page }) => {
  await page.goto(origin + '/settings#appearance')
  const buttons = page.getByRole('switch', { name: 'Back and Forward buttons' })
  const pad = page.getByRole('switch', { name: 'Gamepad navigation' })
  const back = page.locator('header').getByRole('button', { name: 'Back', exact: true })
  const forward = page.locator('header').getByRole('button', { name: 'Forward', exact: true })
  await expect(buttons).not.toBeChecked()
  await expect(pad).not.toBeChecked()
  await expect(back).toHaveCount(0)
  await buttons.click()
  await expect(back).toBeDisabled()
  await expect(forward).toBeDisabled()
  await pad.click()
  await page.reload()
  await expect(buttons).toBeChecked()
  await expect(pad).toBeChecked()
  await picks(page, 'Playback')
  await expect(back).toBeEnabled()
  await back.click()
  await expect(panel(page)).toHaveAttribute('data-section', 'appearance')
  await expect(forward).toBeEnabled()
  await forward.click()
  await expect(panel(page)).toHaveAttribute('data-section', 'playback')
  await expect(forward).toBeDisabled()
  await back.click()
  await picks(page, 'Language')
  await expect(forward).toBeDisabled()
  for (const width of [320, 375, 390, 480, 630, 769, 1024, 1280, 1440]) {
    await page.setViewportSize({ width, height: 844 })
    if (width < 390) {
      await expect(back).toHaveCount(0)
      await page.locator('header .sites-toggle').click()
      const menu = page.getByRole('menu')
      await expect(menu.getByText('Back', { exact: true })).toBeVisible()
      await expect(menu.getByText('Forward', { exact: true })).toBeVisible()
      await page.keyboard.press('Escape')
      await expect(menu).toHaveCount(0)
    } else {
      await expect(back).toBeVisible()
      await expect(forward).toBeVisible()
    }
    const gap = await page.locator('header').first().evaluate(header => {
      const box = (name: string) => header.querySelector(name)!.getBoundingClientRect()
      const search = box('.search').width ? box('.search') : box('.search-toggle')
      return Math.min(search.left - box('.start').right, box('.actions').left - search.right, innerWidth - box('.actions').right)
    })
    expect(gap, width + 'px header').toBeGreaterThanOrEqual(-.5)
  }
  await picks(page, 'Appearance')
  await buttons.click()
  await pad.click()
  await expect(back).toHaveCount(0)
  await page.reload()
  await expect(pad).not.toBeChecked()
  await expect(buttons).not.toBeChecked()
})

test('the bundled release notes expand in Appearance and close without navigating', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 844 })
  await page.goto(origin + '/settings#appearance')
  const button = panel(page).getByRole('button', { name: 'What’s new' })
  const notes = panel(page).getByRole('region', { name: 'What’s new' })
  await expect(button).toHaveAttribute('aria-expanded', 'false')
  const history = await page.evaluate(() => window.history.length)
  await button.press('Enter')
  await expect(notes).toBeVisible()
  await expect(notes.getByRole('heading')).toHaveText([/^Current version v/, 'v0.0.148-site.67', 'v0.0.148-site.66', 'v0.0.148-site.65', 'v0.0.148-site.64'])
  await expect(notes).toContainText('Filler and recap badges')
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0)
  await button.press('Escape')
  await expect(notes).toHaveCount(0)
  await expect(button).toBeFocused()
  expect(await page.evaluate(() => window.history.length)).toBe(history)
  await expect(page).toHaveURL(origin + '/settings#appearance')
})

test('Appearance hides adult titles by default and remembers the catalogue switch', async ({ page }) => {
  await page.goto(origin + '/settings#appearance')
  const control = page.getByRole('switch', { name: 'Show adult titles' })
  await expect(control).not.toBeChecked()
  await control.click()
  await expect(control).toBeChecked()
  await page.reload()
  await expect(control).toBeChecked()
  await control.click()
  await expect(control).not.toBeChecked()
})

test('built-in themes are immediate, follow system changes, and keep only validated palette data', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.goto(origin + '/settings#appearance')
  const theme = (name: string) => page.getByRole('radio', { name, exact: true })
  const background = () => page.locator('body').evaluate(node => getComputedStyle(node).backgroundColor)
  await expect(theme('Dark')).toBeChecked()
  const original = await background()
  await theme('Light').check()
  const light = await background()
  expect(light).not.toBe(original)
  await page.reload()
  await expect(theme('Light')).toBeChecked()
  expect(await background()).toBe(light)
  await theme('System').check()
  await expect.poll(background).toBe(original)
  await page.emulateMedia({ colorScheme: 'light' })
  await expect.poll(background).toBe(light)
  await theme('Dracula').check()
  const dark = await background()
  expect(dark).not.toBe(original)
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export colors' }).click()
  const file = await download
  const colors = JSON.parse(readFileSync(await file.path(), 'utf8'))
  expect(colors['--stub-background']).toMatch(/^#[\da-f]{6}$/i)
  const upload = (value: unknown) => page.locator('input[type=file][data-colors]').setInputFiles({
    name: 'colors.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(value)),
  })
  for (const bad of [{ ...colors, '--stub-text': 'inherit' }, { ...colors, '--stub-text': colors['--stub-background'] }, { ...colors, extra: true }]) {
    await upload(bad)
    await expect(page.locator('[data-appearance] [role=alert]')).toBeVisible()
    expect(await background()).toBe(dark)
  }
  await upload({ ...colors, '--stub-background': '#161515' })
  await expect(theme('Custom')).toBeChecked()
  await expect.poll(background).toBe('rgb(22, 21, 21)')
  await expect(page.locator('[data-appearance] [role=alert]')).toHaveCount(0)
  await page.goto(origin + '/settings#sources')
  expect(await background()).toBe('rgb(22, 21, 21)')
  await page.goto(origin + '/settings#appearance')
  await theme('Dark').check()
  await expect.poll(background).toBe(original)
})

test('interface size changes require confirmation, time out safely and survive reload only after Keep', async ({ page }) => {
  await page.clock.install()
  await page.setViewportSize({ width: 360, height: 680 })
  await page.goto(origin + '/settings#appearance')
  const slider = page.getByRole('slider', { name: 'Interface size' })
  const size = () => page.locator('html').evaluate(node => getComputedStyle(node).fontSize)
  await expect(slider).toHaveValue('100')
  const before = await size()
  const apply = page.getByRole('button', { name: 'Try size' })
  const question = page.getByRole('dialog', { name: 'Keep this size?' })
  await slider.fill('140')
  expect(await size()).toBe(before)
  await apply.click()
  await expect(question).toBeVisible()
  await expect.poll(size).not.toBe(before)
  expect(await page.evaluate(() => localStorage.getItem('stub.appearance.size'))).toBeNull()
  expect(await question.evaluate(el => el.clientWidth >= el.scrollWidth && el.getBoundingClientRect().right <= innerWidth)).toBe(true)
  await page.clock.fastForward(16_000)
  await expect(question).toHaveCount(0)
  await expect.poll(size).toBe(before)
  await expect(slider).toHaveValue('100')
  await slider.fill('80')
  await apply.click()
  await page.keyboard.press('Escape')
  await expect.poll(size).toBe(before)
  await slider.fill('120')
  await apply.click()
  await question.getByRole('button', { name: 'Keep', exact: true }).click()
  const kept = await size()
  expect(kept).not.toBe(before)
  await page.reload()
  await expect(slider).toHaveValue('120')
  expect(await size()).toBe(kept)
  await slider.fill('140')
  await apply.click()
  await page.reload()
  await expect(slider).toHaveValue('120')
  expect(await size()).toBe(kept)
  await page.locator('[data-appearance]').getByRole('button', { name: 'Reset', exact: true }).click()
  await expect.poll(size).toBe(before)
})

test('an installed interface and its surrounding controls keep their own colors and size', async ({ page }) => {
  const { choose, preview, frame, back } = await openAppearance(page)
  await page.getByRole('radio', { name: 'Light', exact: true }).check()
  await page.getByRole('slider', { name: 'Interface size' }).fill('120')
  await page.getByRole('button', { name: 'Try size' }).click()
  await page.getByRole('button', { name: 'Keep', exact: true }).click()
  await expect(page.locator('html')).toHaveAttribute('data-stub-palette', 'light')
  await expect(page.locator('html')).toHaveCSS('font-size', '12px')
  await choose.click()
  await preview.click()
  await expect(frame).toBeVisible()
  await expect(page.locator('html')).not.toHaveAttribute('data-stub-palette')
  await expect(page.locator('html')).toHaveCSS('font-size', '10px')
  await back.click()
  await expect(choose).toBeVisible()
  await expect(page.locator('html')).toHaveAttribute('data-stub-palette', 'light')
  await expect(page.locator('html')).toHaveCSS('font-size', '12px')
})

test('the light theme stays legible on every settings page up to the largest interface size', async ({ page }) => {
  await page.addInitScript(() => {
    if (window !== parent) return
    localStorage.setItem('stub.appearance.theme', JSON.stringify({ name: 'light' }))
    localStorage.setItem('stub.appearance.size', '140')
  })
  await page.goto(origin + '/settings#appearance')
  await expect(page.locator('html')).toHaveCSS('font-size', '14px')
  await expect(page.locator('header .start')).toHaveCSS('text-shadow', 'none')
  await expect(page.locator('meta[name=theme-color]')).toHaveAttribute('content', '#f6f6f4')
  for (const width of [320, 360, 390, 480, 768, 1280, 1440]) {
    await page.setViewportSize({ width, height: 820 })
    const parts = await page.locator('header').first().evaluate(header =>
      [...header.querySelectorAll(':scope > .start, :scope > .search, :scope > .search-toggle, :scope > .actions')]
        .map(el => el.getBoundingClientRect()).filter(box => box.width).sort((a, b) => a.left - b.left)
        .map(box => ({ left: box.left, right: box.right })))
    expect(parts.length).toBeGreaterThanOrEqual(3)
    expect(parts.every((box, i) => box.left >= (parts[i - 1]?.right ?? 0) && box.right <= width), JSON.stringify({ width, parts })).toBe(true)
    if (width !== 360 && width !== 1440) continue
    for (const id of ['sources', 'plugins', 'tracking', 'playback', 'language', 'appearance']) {
      await page.locator(`a[href="#${id}"]`).first().click()
      await expect(panel(page)).toHaveAttribute('data-section', id)
      const fit = await page.evaluate(() => {
        const section = document.querySelector('[data-section]')!
        return {
          body: getComputedStyle(document.body).backgroundColor,
          heading: getComputedStyle(document.querySelector('#settings-section-title')!).color,
          overflow: Math.max(document.documentElement.scrollWidth - innerWidth, section.scrollWidth - section.clientWidth),
        }
      })
      expect(fit, id + ' at ' + width).toEqual({ body: 'rgb(246, 246, 244)', heading: 'rgb(28, 28, 33)', overflow: 0 })
    }
  }
})
