import type { Browser, BrowserContext, Frame, LaunchOptions, Page, Route } from '@playwright/test'
import type { AddressInfo } from 'node:net'

import { chromium, expect, test, webkit } from '@playwright/test'
import { mkdtempSync, readFile, readFileSync, rmSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { build } from 'vite-plus'

import { drawMontserrat } from './montserrat'
import { websitePrompts } from './website-prompts'

// APP-1743 and APP-1744 (the Home calendar looked bad on the dark theme, silly with few releases, and scrolled
// sideways in a narrow tile): the package's own widget-calendar.js, built as npm ships it, in a stand-in of FKN Home
// whose tile it must sit on. AniList answers from here, on the wire; nothing else is reached.

const ROOT = join(import.meta.dirname, '..')
const HOME = 'https://home.example.test'
/** FKN's Home at its own address, where a widget's @fkn/lib reaches the broker of the page that frames it. */
const FKN_HOME = 'https://fkn.app'
const OSRA = `${FKN_HOME}/spec-osra.js`
let APP = 'https://calendar.example.test'
const COVERS = 'https://covers.example.test'
const KEY = 'stub.calendar.widget'
/** Home's frames, each its tile less 2 px: the smallest, 1 by 1, a phone's, 2 by 1, 1 by 2, a phone's two, 2 by 2, 3 by 2, the owner's 7 by 2 and the largest. */
const FRAMES = [[246, 238], [284, 240], [358, 240], [584, 240], [284, 548], [358, 548], [584, 548], [884, 548], [2230, 546], [3526, 1162]] as const
/** FKN's Home in its two themes, from fkn-client's ui/src/tokens.ts: the page, the tile and its border. */
const THEMES = { dark: { page: '#141619', tile: '#23272c', border: '#2a2e34' }, light: { page: '#f3f4f6', tile: '#e4e7eb', border: '#dcdfe4' } }
type Theme = keyof typeof THEMES
/** What the widget draws in each: FKN's ink, and today in stub's orange-red. */
const DRAWN = { dark: { ink: 'rgb(236, 238, 241)', today: 'rgb(255, 122, 92)' }, light: { ink: 'rgb(21, 24, 28)', today: 'rgb(169, 50, 22)' } }
const rgb = (hex: string) => `rgb(${[1, 3, 5].map(index => parseInt(hex.slice(index, index + 2), 16)).join(', ')})`
/** Wednesday 16 December 2026, 18:00 in Paris. */
const NOW = Date.UTC(2026, 11, 16, 17)
const paris = (day: number, hours: number, minutes = 0) => Date.UTC(2026, 11, day, hours - 1, minutes)
const LONG = 'A Calendar Title Long Enough To Run Over Several Lines In The Narrowest Tile Of Home'
/** How the widget saved its settings in 0.0.145, the first release that saved any. */
const SAVED = { layout: 'calendar', categories: ['ANIME'], statuses: ['ALL'], range: 'month' }

type Airing = { work: number, episode: number, at: number }
/**
 * What AniList answers: the season's works by title, every airing of them, and whether the schedule answers, fails, or
 * refuses its second page asking to wait no time; with `perPage`, the schedule comes in pages of that many. With
 * `season: 'refuses'`, AniList refuses the season's listing, asking to wait no time. With `season: 'titles-only'`,
 * only the schedule supplies episode dates. With `covers`, each work has a cover at COVERS, which answers a picture.
 */
type World = { titles: string[], airings: Airing[], schedule: 'answers' | 'fails' | 'refuses', perPage?: number, season?: 'refuses' | 'titles-only', covers?: boolean }

/** `count` releases still to come over the next six days, after two out earlier today, over at most 50 works. */
const week = (count: number): World => {
  const works = Math.max(1, Math.min(count, 50))
  return {
    titles: Array.from({ length: works }, (_, index) => index ? `Calendar show ${index}` : LONG),
    airings: [
      ...[10, 14].map((hour, index) => ({ work: index % works, episode: 1 + Math.floor(index / works), at: paris(16, hour) })),
      ...Array.from({ length: count }, (_, index) => ({
        work: index % works, episode: 3 + Math.floor(index / works), at: NOW + Math.round((index + 1) * 6 * 1440 / (count + 1)) * 60_000,
      })),
    ],
    schedule: 'answers',
  }
}

let dir: string
let assets: Server | undefined

// No colorScheme emulation: in Chromium it decides a framed page's scheme, where a person's frame takes it from the
// iframe element (Chromium 151, 2026-12-18). Home's theme is the stand-in's, and the computer's is a launch flag.
test.use({ timezoneId: 'Europe/Paris', colorScheme: null })
// In parallel: its tests share only the build, and one after another they took a worker of GitHub's runner 17 minutes.
test.describe.configure({ mode: 'parallel', timeout: 240_000 })

test.beforeAll(async ({ browserName }) => {
  test.setTimeout(240_000)
  // Keep the package's actual entry graph. The test relay's dynamic import of @fkn/lib pulls in the app entry in a
  // multi-entry build. Intercept AniList on the wire instead.
  dir = mkdtempSync(join(tmpdir(), 'stub-widget-calendar-'))
  await build({ configFile: join(ROOT, 'vite.lib.config.ts'), root: ROOT, logLevel: 'error', build: { outDir: dir }, plugins: [websitePrompts] })
  // Firefox fetches a module worker's static imports outside Playwright's route handler.
  if (browserName === 'firefox') {
    assets = createServer((request, response) => {
      const file = /^\/build\/((?:assets\/)?[\w.-]+\.(js|wasm))$/.exec(request.url ?? '')
      if (!file) return response.writeHead(404).end()
      readFile(join(dir, file[1]!), (error, data) => {
        if (error) return response.writeHead(404).end()
        response.setHeader('Content-Type', file[2] === 'wasm' ? 'application/wasm' : 'text/javascript')
        response.end(data)
      })
    })
    await new Promise<void>(resolve => assets!.listen(0, '127.0.0.1', resolve))
    APP = `http://127.0.0.1:${(assets.address() as AddressInfo).port}`
  }
})

test.afterAll(async () => {
  if (assets) await new Promise<void>(resolve => assets!.close(() => resolve()))
  if (dir) rmSync(dir, { recursive: true, force: true })
})

/**
 * FKN Home: the page, the tile and the widget's frame, whose scheme Home sets as a keyword on the iframe element
 * (fkn-client web/src/router/pages/home-widget.tsx), light, and dark under `html.dark`.
 */
const home = (theme: Theme) => `<!doctype html><html class="${theme}"><style>
  html { color-scheme: light; background: ${THEMES.light.page}; }
  html.dark { color-scheme: dark; background: ${THEMES.dark.page}; }
  body { margin: 0; padding: 24px; }
  .tile { display: inline-block; border: 1px solid ${THEMES.light.border}; border-radius: 4px; background: ${THEMES.light.tile}; }
  html.dark .tile { border-color: ${THEMES.dark.border}; background: ${THEMES.dark.tile}; }
  iframe { display: block; border: 0; width: 246px; height: 238px; color-scheme: light; }
  html.dark iframe { color-scheme: dark; }
</style><body><div class="tile"><iframe name="calendar" sandbox="allow-scripts allow-same-origin" src="${APP}/"></iframe></div>`

/** Switches the stand-in Home to `theme`, as FKN's Appearance does, with no reload of the frame. */
const homeTheme = (page: Page, theme: Theme) => page.evaluate(name => { document.documentElement.className = name }, theme)

/**
 * The frame's own page in FKN's sandbox (sandbox/src/packages/index.html): FKN's page ground and the scheme of
 * `light dark` on html and body, and with `fkn2356` what FKN-2356 adds to a frame Home marks: no ground, the root's
 * scheme its own prefers-color-scheme, and the five colours FKN gives a Home widget.
 */
/**
 * FKN's broker as @fkn/lib's handshake with its parent meets it: it takes the port, says so, and answers on it
 * shell.widget() alone, with `opens` where given (FKN-2362), so every other call of the widget's to FKN fails.
 */
const broker = (opens?: readonly string[]) => `<script>
  addEventListener('message', ({ data, ports: [port] }) => {
    if (data?.type !== 'fkn-api-port' || !port) return
    import(${JSON.stringify(OSRA)}).then(({ expose }) => {
      const widget = async () => (${JSON.stringify({ id: 'calendar', size: '2x2', ...opens ? { opens } : {} })})
      for (const key of ['fkn-api', 'fkn-api-window']) expose({ shell: { widget } }, { transport: { receive: port, emit: port }, key })
      port.start()
      port.postMessage({ type: 'fkn-api-port-ack' })
    })
  })
</script>`

const sandbox = (fkn2356: boolean) => `<!doctype html><style>html, body { margin: 0; height: 100%; color-scheme: light dark; background: light-dark(#f3f4f6, #141619); color: light-dark(#15181c, #eceef1); font: 500 15px/1.4 system-ui, sans-serif; }</style>${fkn2356 ? `<style>
  html, body { background: transparent; }
  @media (prefers-color-scheme: dark) { html, body { color-scheme: dark; } }
  @media (prefers-color-scheme: light) { html, body { color-scheme: light; } }
  html { --fkn-surface: light-dark(#e4e7eb, #23272c); --fkn-ink: light-dark(#15181c, #eceef1); --fkn-ink-dim: light-dark(#4c5461, #a8afb9); --fkn-border: light-dark(#dcdfe4, #2a2e34); --fkn-focus: light-dark(#2a5cab, #7fb0f0); }
</style>` : ''}<body></body>`

/**
 * Answers AniList from `world()`, counting each schedule window asked (and, in `windows.pages`, each page of it, in
 * `windows.seasons`, each ask of the season's listing), and holds the season while `held()`. Home opens in `theme`, and
 * the frame's page is FKN's sandbox page as it is, or with `fkn2356` as FKN-2356 makes it. With `fkn`, Home is also
 * served at FKN_HOME with its broker (broker()), `fkn.opens` the widget's info's.
 */
const serve = async (context: BrowserContext, world: () => World, { theme = 'dark', fkn2356 = false, held, fkn }: {
  theme?: Theme, fkn2356?: boolean, held?: () => Promise<void>, fkn?: { opens?: readonly string[] },
} = {}) => {
  const windows: number[][] & { pages?: number[], seasons: number } = Object.assign([], { seasons: 0 })
  const pages: number[] = windows.pages = []
  const anilist = async (route: Route) => {
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type, accept', 'access-control-allow-methods': 'POST, OPTIONS' }
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers, body: '' })
    const { variables } = route.request().postDataJSON() as { variables: { season?: string, seasonYear?: number, page?: number, start?: number, end?: number } }
    const { titles, airings, schedule, perPage = Infinity, season, covers } = world()
    if (variables.start != null && variables.end != null) {
      windows.push([variables.start, variables.end])
      const page = variables.page ?? 1
      pages.push(page)
      if (schedule === 'fails') return route.fulfill({ status: 503, headers, body: '' })
      // a Retry-After the page cannot read (CORS hides it unless exposed) waits a minute
      if (schedule === 'refuses' && page === 2) return route.fulfill({ status: 429, headers: { ...headers, 'retry-after': '0', 'access-control-expose-headers': 'retry-after' }, body: '' })
      const airingSchedules = airings.filter(({ at }) => at / 1000 > variables.start! && at / 1000 < variables.end!)
        .map(({ work, episode, at }) => ({ mediaId: 990_001 + work, episode, airingAt: at / 1000, media: { idMal: null } }))
      const hasNextPage = page * perPage < airingSchedules.length
      return route.fulfill({ headers, json: { data: { Page: { pageInfo: { hasNextPage }, airingSchedules: airingSchedules.slice((page - 1) * perPage, page * perPage) } } } })
    }
    windows.seasons++
    await held?.()
    if (season === 'refuses') return route.fulfill({ status: 429, headers: { ...headers, 'retry-after': '0', 'access-control-expose-headers': 'retry-after' }, body: '' })
    const media = titles.map((title, work) => {
      const next = season !== 'titles-only' && airings.find(airing => airing.work === work && airing.at > NOW)
      return {
        id: 990_001 + work, type: 'ANIME', format: 'TV', status: 'RELEASING', episodes: 24, isAdult: false, popularity: 100_000 - work,
        title: { english: title }, season: variables.season, seasonYear: variables.seasonYear,
        ...covers ? { coverImage: { extraLarge: `${COVERS}/${work}.svg` } } : {},
        ...next ? { nextAiringEpisode: { episode: next.episode, airingAt: next.at / 1000 } } : {},
      }
    })
    const page = variables.page ?? 1
    return route.fulfill({ headers, json: { data: { Page: { pageInfo: { lastPage: Math.max(1, Math.ceil(media.length / 50)) }, media: media.slice((page - 1) * 50, page * 50) } } } })
  }
  await context.route('**/*', route => {
    const { origin, pathname } = new URL(route.request().url())
    if (origin === 'https://graphql.anilist.co') return anilist(route)
    if (origin === HOME) return route.fulfill({ contentType: 'text/html', body: home(theme) })
    if (origin === COVERS) return route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 5 7"><rect width="5" height="7" fill="#46a"/></svg>' })
    if (fkn && route.request().url() === OSRA) return route.fulfill({ path: join(ROOT, 'node_modules', 'osra', 'build', 'index.js'), contentType: 'text/javascript' })
    if (fkn && origin === FKN_HOME && pathname === '/') return route.fulfill({ contentType: 'text/html', body: home(theme) + broker(fkn.opens) })
    if (origin !== APP) return route.abort()
    if (pathname === '/') return route.fulfill({ contentType: 'text/html', body: sandbox(fkn2356) })
    if (pathname.startsWith('/build/')) return assets ? route.continue() : route.fulfill({ path: join(dir, pathname.slice('/build/'.length)) })
    return route.abort()
  })
  return windows
}

/**
 * Opens Home (`at` HOME, or FKN_HOME) with the widget's frame `width` by `height`, its saved settings, language and text
 * size, makes `state` in the frame's document, and loads the widget.
 */
const open = async (page: Page, { width, height, prefs, language, text = 1, state, at = HOME }: {
  width: number, height: number, prefs?: object, language?: string, text?: number, state?: (frame: Frame) => Promise<unknown>, at?: string,
}) => {
  await page.setViewportSize({ width: Math.max(1280, width + 64), height: Math.max(720, height + 64) })
  if (page.url() !== `${at}/`) {
    await page.clock.setFixedTime(NOW)
    await page.goto(at)
  }
  await page.locator('iframe').evaluate((element, [w, h]) => {
    element.style.width = `${w}px`
    element.style.height = `${h}px`
  }, [width, height])
  const frame = page.frame({ name: 'calendar' })!
  await frame.goto(`${APP}/`)
  await frame.evaluate(({ key, prefs, language }) => {
    localStorage.clear()
    if (prefs) localStorage.setItem(key, prefs)
    if (language) localStorage.setItem('stub.language', language)
  }, { key: KEY, prefs: prefs && JSON.stringify(prefs), language })
  // a person's larger text: the browser's default size times `text`, which the widget's root size follows
  if (text !== 1) await frame.addStyleTag({ content: `html { font-size: ${62.5 * text}% !important; }` })
  await state?.(frame)
  await frame.addScriptTag({ type: 'module', url: `${APP}/build/widget-calendar.js` })
  await expect(frame.locator('main .calendar > .bar, main .editor')).toBeVisible({ timeout: 30_000 })
  return frame
}

/** Resizes the frame as Home does when its tile is dragged, with no reload. */
const resize = (page: Page, width: number, height: number) => page.locator('iframe').evaluate((element, [w, h]) => {
  element.style.width = `${w}px`
  element.style.height = `${h}px`
}, [width, height])

/**
 * What does not fit, measured in the frame: what scrolls sideways; controls and text cut by a box that clips them
 * (a scrolling list may scroll its own rows out of sight, and an ellipsis, on one line or after a clamped line, is a
 * shortening on purpose: an LTR title clamped in an RTL page reads wider than its box by its hidden rest, and a chip of
 * the month is clipped at its day's edge as a phone's calendar does); pressable controls and days under 44 by 44 px;
 * whether the list is at the line at the time now, and the next release in its view.
 */
const fit = (frame: Frame) => frame.evaluate(() => {
  const name = (element: Element) => `${element.tagName.toLowerCase()}${typeof element.className === 'string' && element.className.trim() ? `.${element.className.trim().split(/\s+/).join('.')}` : ''}`
  const shown = (element: Element) => {
    const { width, height } = element.getBoundingClientRect()
    const style = getComputedStyle(element)
    return width > 0 && height > 0 && style.visibility !== 'hidden' && style.display !== 'none'
  }
  const all = [...document.querySelectorAll('main, main *')].filter(shown)
  const sideways = all.filter(element => /auto|scroll/.test(getComputedStyle(element).overflowX) && element.scrollWidth > element.clientWidth + 1).map(name)
  if (document.scrollingElement!.scrollWidth > innerWidth + 1) sideways.push('document')
  const cutBy = (element: Element) => {
    const box = element.getBoundingClientRect()
    for (let parent = element.parentElement; parent; parent = parent.parentElement) {
      const style = getComputedStyle(parent)
      const edge = parent.getBoundingClientRect()
      if (/auto|scroll|hidden|clip/.test(style.overflowX) && (box.left < edge.left - 1 || box.right > edge.right + 1)) return name(parent)
      if (/auto|scroll/.test(style.overflowY)) return
      if (/hidden|clip/.test(style.overflowY) && (box.top < edge.top - 1 || box.bottom > edge.bottom + 1)) return name(parent)
    }
    return box.left < -1 || box.right > innerWidth + 1 || box.bottom > innerHeight + 1 ? 'the frame' : undefined
  }
  const texts = all.filter(element => !element.matches('.chip') && [...element.childNodes].some(node => node.nodeType === Node.TEXT_NODE && node.textContent!.trim()))
  const said = (element: Element) => `${name(element)} "${(element.getAttribute('aria-label') ?? element.textContent ?? '').trim().slice(0, 30)}"`
  const cutText = [
    ...texts.filter(cutBy).map(element => `${said(element)} by ${cutBy(element)}`),
    ...texts.filter(element => {
      const style = getComputedStyle(element)
      return /hidden|clip/.test(style.overflowX) && style.textOverflow !== 'ellipsis' && style.webkitLineClamp === 'none' && element.scrollWidth > element.clientWidth + 1
    }).map(element => `${said(element)} inside itself, ${element.scrollWidth} px in ${element.clientWidth}`),
  ]
  const controls = [...document.querySelectorAll<HTMLButtonElement | HTMLInputElement>('main button, main input, main a[href], main [role="gridcell"][tabindex]')].filter(shown)
  const cut = controls.filter(cutBy).map(element => `${said(element)} by ${cutBy(element)}`)
  const small = controls.filter(control => !control.disabled).filter(control => {
    const { width, height } = control.getBoundingClientRect()
    return width < 44 || height < 44
  }).map(control => `${said(control)} ${Math.round(control.getBoundingClientRect().width)}x${Math.round(control.getBoundingClientRect().height)}`)
  const scroller = document.querySelector('main .list')
  const list = scroller?.getBoundingClientRect()
  const inList = (selector: string) => {
    const box = document.querySelector(selector)?.getBoundingClientRect()
    return Boolean(list && box && box.top >= list.top - 1 && box.top < list.bottom - 8)
  }
  // the list opens with the line at its top, unless it cannot scroll that far
  const mark = document.querySelector('main .now')?.getBoundingClientRect()
  const line = Boolean(scroller && list && mark && (Math.abs(mark.top - list.top) <= 1 || scroller.scrollTop >= scroller.scrollHeight - scroller.clientHeight - 1))
  return { sideways, cut, cutText, small, line, next: inList('main .ahead .item') }
})

/** The lowest contrast of any text the widget shows over the tile `ground`, measured on the computed colours. */
const contrast = (frame: Frame, ground: string) => frame.evaluate(tile => {
  const rgba = (text: string) => {
    const parts = text.match(/rgba?\(([^)]+)\)/)?.[1]!.split(/[\s,/]+/).filter(Boolean).map(Number) ?? [0, 0, 0, 0]
    return [parts[0]!, parts[1]!, parts[2]!, parts[3] ?? 1]
  }
  const over = (top: number[], under: number[]) => top.slice(0, 3).map((value, index) => value * top[3]! + under[index]! * (1 - top[3]!))
  const luminance = (color: number[]) => {
    const [r, g, b] = color.map(value => {
      const channel = value / 255
      return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
    })
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
  }
  const base = [1, 3, 5].map(index => parseInt(tile.slice(index, index + 2), 16))
  const groundOf = (element: Element) => {
    const layers: number[][] = []
    for (let box: Element | null = element; box; box = box.parentElement) {
      const color = rgba(getComputedStyle(box).backgroundColor)
      if (color[3]! > 0) layers.push(color)
      if (color[3]! >= 1) break
    }
    return layers.reverse().reduce((under, layer) => over(layer, under), base)
  }
  const texts = [...document.querySelectorAll('main *')].filter(element => {
    const { width, height } = element.getBoundingClientRect()
    return width > 0 && height > 0 && !element.closest(':disabled') && [...element.childNodes].some(node => node.nodeType === Node.TEXT_NODE && node.textContent!.trim())
  })
  return texts.map(element => {
    const back = groundOf(element)
    const ink = over(rgba(getComputedStyle(element).color), back)
    const [high, low] = [luminance(ink), luminance(back)].sort((a, b) => b - a)
    return { text: element.textContent!.trim().slice(0, 30), ratio: Math.round((high! + 0.05) / (low! + 0.05) * 100) / 100 }
  }).sort((a, b) => a.ratio - b.ratio)
}, ground)

/** Whether the focused control shows its keyboard ring, and each box whose clipping edge cuts that ring. */
const ring = (frame: Frame) => frame.evaluate(() => {
  const element = document.activeElement!
  const style = getComputedStyle(element)
  const width = parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset)
  const box = element.getBoundingClientRect()
  const cut: string[] = []
  for (let parent = element.parentElement; parent; parent = parent.parentElement) {
    if (getComputedStyle(parent).overflowX === 'visible' && getComputedStyle(parent).overflowY === 'visible') continue
    const edge = parent.getBoundingClientRect()
    const left = edge.left + parent.clientLeft
    const top = edge.top + parent.clientTop
    if (box.left - width < left - 0.5 || box.right + width > left + parent.clientWidth + 0.5
      || box.top - width < top - 0.5 || box.bottom + width > top + parent.clientHeight + 0.5) cut.push(`${parent.tagName.toLowerCase()}.${parent.className}`)
  }
  return { visible: element.matches(':focus-visible'), cut }
})

const items = (frame: Frame) => frame.locator('main .item .title')
/** The names of the views the bar's switch offers, none without one. */
const switched = (frame: Frame) => frame.locator('main .views button').evaluateAll(buttons => buttons.map(button => button.getAttribute('aria-label')))
const widgetFrame = (page: Page) => page.frame({ name: 'calendar' })!

test('Home opens separate title and episode links in each Calendar view', async ({ page, context }) => {
  await drawMontserrat(page)
  await serve(context, () => ({ ...week(3), covers: true }), { fkn: { opens: ['link'] } })
  for (const layout of ['rows', 'calendar', 'month']) {
    const frame = await open(page, { width: 884, height: 548, at: FKN_HOME, prefs: { ...SAVED, layout } })
    const row = frame.locator('main .item, main .event').filter({ hasText: 'Calendar show 1' }).filter({ hasText: 'Episode 3' }).first()
    const title = row.getByRole('link', { name: 'Calendar show 1', exact: true })
    const episode = row.getByRole('link', { name: /Episode 3.*Calendar show 1/ })
    await expect(title).toHaveAttribute('href', '/title/ag:(anilist:990002)/calendar-show-1', { timeout: 15_000 })
    await expect(episode).toHaveAttribute('href', '/watch/ag:(anilist:990002)/3')
    for (const link of [title, episode]) {
      await expect(link).toHaveAttribute('target', '_blank')
      await expect(link).toHaveAttribute('rel', 'noreferrer')
    }
    await title.focus()
    await page.keyboard.press('Tab')
    await expect(episode).toBeFocused()
    expect(await ring(frame)).toEqual({ visible: true, cut: [] })
    await expect.poll(() => fit(frame)).toMatchObject({ sideways: [], cut: [], cutText: [], small: [] })
    await frame.evaluate(() => {
      const clicked: string[] = []
      Object.assign(window, { clicked })
      document.addEventListener('click', event => {
        event.preventDefault()
        clicked.push((event.target as Element).closest('a')?.getAttribute('href') ?? '')
      })
    })
    await row.scrollIntoViewIfNeeded()
    const cover = (await row.locator('.cover').boundingBox())!
    await page.mouse.click(cover.x + cover.width / 2, cover.y + cover.height / 2)
    await title.click()
    await episode.click()
    const details = await title.getAttribute('href')
    expect(await frame.evaluate(() => (window as unknown as { clicked: string[] }).clicked)).toEqual([details, details, await episode.getAttribute('href')])
    expect(frame.url()).toBe(`${APP}/`)
  }
})

test('a Home without link support keeps release rows readable and inert', async ({ page, context }) => {
  await serve(context, () => week(3), { fkn: { opens: ['window'] } })
  const frame = await open(page, { width: 358, height: 240, at: FKN_HOME })
  await expect(items(frame)).toHaveCount(5, { timeout: 15_000 })
  await expect(frame.locator('main .item a')).toHaveCount(0)
})

test('episode links fit a narrow month list and the smallest tile with large text', async ({ page, context }) => {
  await drawMontserrat(page)
  await serve(context, () => week(8), { fkn: { opens: ['link'] } })
  for (const [width, height, text, layout] of [[884, 548, 1, 'month'], [246, 238, 2, 'rows']] as const) {
    const frame = await open(page, { width, height, text, at: FKN_HOME, prefs: { ...SAVED, layout } })
    const label = frame.locator('main a.watch .meta').filter({ hasText: 'Episode 3' }).first()
    await expect(label).toBeAttached({ timeout: 15_000 })
    await expect.poll(() => fit(frame)).toMatchObject({ sideways: [], cut: [], cutText: [], small: [] })
    expect(await label.evaluate(node => {
      const range = document.createRange()
      range.selectNodeContents(node)
      return range.getClientRects().length
    })).toBe(1)
  }
})

test('every frame of Home, at 100 and 200 percent text: nothing sideways, nothing cut, 44 px targets, the line at the time now and the next release in view at open', async ({ page, context }) => {
  test.setTimeout(480_000)
  await drawMontserrat(page)
  await serve(context, () => week(8))
  for (const text of [1, 2]) {
    for (const [width, height] of FRAMES) {
      const where = `${width}x${height} at ${text * 100}%`
      const frame = await open(page, { width, height, text })
      await expect(items(frame), where).toHaveCount(10, { timeout: 30_000 })
      await expect.poll(() => fit(frame), { message: where }).toEqual({ sideways: [], cut: [], cutText: [], small: [], line: true, next: true })
      const now = frame.locator('main .now')
      await expect(now, `${where}: the time now`).toHaveText('6:00 PM')
      await expect(now).toHaveAttribute('aria-hidden', 'true')
      expect(await frame.locator('main .item').evaluateAll(rows => rows.map(row => row.querySelector('.title')!.textContent)), `${where}: in time order, out above the line`)
        .toEqual([LONG, 'Calendar show 1', LONG, ...Array.from({ length: 7 }, (_, index) => `Calendar show ${index + 1}`)])
    }
  }
})

test('the tile dragged to any size follows without a reload, and a few releases are cards that fill it where many are rows', async ({ page, context }) => {
  test.setTimeout(240_000)
  await drawMontserrat(page)
  let count = 3
  await serve(context, () => week(count))
  const step = (frame: Frame) => frame.locator('main .ahead').evaluate(list => ({ step: list.getAttribute('data-step'), columns: getComputedStyle(list).gridTemplateColumns.split(' ').length }))
  let frame = await open(page, { width: 246, height: 238 })
  await expect(items(frame)).toHaveCount(5, { timeout: 30_000 })
  await expect.poll(() => step(frame), { message: 'three in the smallest frame are compact rows' }).toEqual({ step: 's', columns: 1 })
  for (const [width, height] of [[358, 548], [884, 548], [1400, 546], [2230, 546], [3526, 1162], [584, 240], [246, 238]] as const) {
    await resize(page, width, height)
    await expect.poll(() => fit(frame), { message: `dragged to ${width}x${height}` }).toMatchObject({ sideways: [], cut: [], cutText: [], small: [], next: true })
  }
  await resize(page, 2230, 546)
  await expect.poll(() => step(frame), { message: 'three on the owner\'s tile are three large cards' }).toEqual({ step: 'l', columns: 3 })
  expect(await frame.locator('main .ahead .item').evaluateAll(cards => cards.map(card => Math.round(card.getBoundingClientRect().top))), 'side by side')
    .toEqual(Array(3).fill(await frame.locator('main .ahead .item').first().evaluate(card => Math.round(card.getBoundingClientRect().top))))
  const room = await frame.locator('main .list').evaluate(list => ({ list: list.getBoundingClientRect().bottom, card: list.querySelector('.ahead .item')!.getBoundingClientRect().bottom }))
  expect(room.list - room.card, 'the cards reach down to the foot of the list').toBeLessThan(40)
  for (count of [1, 2, 8, 40, 400]) {
    for (const [width, height] of [[246, 238], [584, 548], [2230, 546]] as const) {
      frame = await open(page, { width, height })
      await expect(items(frame), `${count} at ${width}x${height}`).toHaveCount(count + 2, { timeout: 30_000 })
      await expect.poll(() => fit(frame), { message: `${count} at ${width}x${height}` }).toEqual({ sideways: [], cut: [], cutText: [], small: [], line: true, next: true })
    }
    const shape = await step(frame)
    expect(shape, `${count} on the owner's tile`).toEqual(count <= 8 ? { step: 'l', columns: Math.min(count, 4) } : { step: 's', columns: 7 })
  }
})

test('the small month: where it fits beside the list, a saved Calendar of 0.0.145 shows it, with one Tab stop, arrows, Home and End, and a press bringing the list to the day', async ({ page, context }) => {
  await drawMontserrat(page)
  const windows = await serve(context, () => week(120))
  const frame = await open(page, { width: 2230, height: 546, prefs: SAVED })
  const month = frame.locator('main .mini')
  const day = (date: string) => month.locator(`[data-day="${date}"]`)
  await expect(month).toBeVisible({ timeout: 30_000 })
  await expect(frame.getByRole('button', { name: 'Calendar', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(day('2026-12-16')).toHaveAttribute('aria-current', 'date')
  await expect(day('2026-12-16'), 'today, chosen at first').toHaveAttribute('aria-selected', 'true')
  await expect(day('2026-11-30'), 'a day of the month before is not drawn').toHaveCount(0)
  await expect(day('2026-12-30'), 'no release that day').toHaveAccessibleName('Wednesday, December 30, 2026')
  await expect(day('2026-12-18')).toHaveAccessibleName(/^\d+ releases, Friday, December 18$/)
  const grid = frame.getByRole('grid', { name: 'December', exact: true })
  await expect(grid.getByRole('row'), 'five Sunday weeks in American English').toHaveCount(5)
  await expect(grid.locator('[data-day]'), 'the month\'s days').toHaveCount(31)
  expect(await month.locator('[tabindex="0"]').count(), 'one Tab stop').toBe(1)
  expect(await frame.evaluate(() => getComputedStyle(document.querySelector('main .mini')!).getPropertyValue('direction')), 'left to right').toBe('ltr')
  const [monthBox, listBox] = await Promise.all([month.boundingBox(), frame.locator('main .list').boundingBox()])
  expect(monthBox!.x, 'at the start side of the list').toBeLessThan(listBox!.x)

  await frame.getByRole('button', { name: 'Settings', exact: true }).focus()
  for (const _ of [0, 1, 2, 3]) await page.keyboard.press('Tab')
  await expect(day('2026-12-16'), 'Tab reaches the month at today, past Rows, Calendar and Month').toBeFocused()
  const moves = [['ArrowRight', '17'], ['ArrowDown', '24'], ['Home', '20'], ['End', '26'], ['ArrowUp', '19'], ['ArrowLeft', '18']] as const
  for (const [key, date] of moves) {
    await page.keyboard.press(key)
    await expect(day(`2026-12-${date}`), key).toBeFocused()
  }
  await expect(day('2026-12-16'), 'the arrows move the focus, not the choice').toHaveAttribute('aria-selected', 'true')
  await page.keyboard.press('Enter')
  await expect(day('2026-12-18')).toHaveAttribute('aria-selected', 'true')
  await expect.poll(() => frame.locator('main .list').evaluate(list => {
    const first = [...list.querySelectorAll<HTMLElement>('.releases [data-day]')].find(item => item.dataset.day! >= '2026-12-18')!
    return [first.dataset.day, Math.abs(Math.round(first.getBoundingClientRect().top - list.getBoundingClientRect().top))]
  }), 'Enter brings the list to the day').toEqual(['2026-12-18', 0])
  await page.keyboard.press('Tab')
  await expect(frame.getByRole('region', { name: /^This month\s*Anime · All$/ }), 'the next Tab stop is the list, named by its range, which scrolls by keys').toBeFocused()
  await page.keyboard.press('Shift+Tab')
  await expect(day('2026-12-18'), 'back on the day last chosen').toBeFocused()

  // where the small month cannot fit, the bar leaves Calendar out, the settings always offer it, and it stays saved
  for (const [width, height] of [[584, 350], [884, 240]] as const) {
    await resize(page, width, height)
    await expect(month, `${width}x${height}`).toHaveCount(0)
    await expect.poll(() => switched(frame), 'Rows and Month draw apart there').toEqual(['Rows', 'Month'])
    await frame.getByRole('button', { name: 'Settings', exact: true }).click()
    await expect(frame.locator('main .editor')).toBeVisible()
    await expect(frame.locator('main .editor legend')).toHaveText(['View', 'Category', 'Status', 'Date range'])
    await expect(frame.locator('main .editor fieldset').first().getByRole('button')).toHaveText(['Rows', 'Calendar', 'Month'])
    await page.keyboard.press('Escape')
  }
  expect(JSON.parse((await frame.evaluate(key => localStorage.getItem(key), KEY))!)).toEqual(SAVED)
  await resize(page, 884, 548)
  await expect.poll(() => switched(frame)).toEqual(['Rows', 'Calendar', 'Month'])
  const asked = windows.length
  await frame.getByRole('button', { name: 'Settings', exact: true }).click()
  await frame.locator('main .editor').getByRole('button', { name: 'Rows', exact: true }).click()
  await frame.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(month).toHaveCount(0)
  await frame.getByRole('button', { name: 'Calendar', exact: true }).click()
  await expect(month).toBeVisible()
  expect(windows.length, 'Rows or Calendar draws the same releases, asking nothing again').toBe(asked)
})

test('a day of the small month says how many releases before its date, in the viewer\'s language, and a day with none its date alone', async ({ page, context }) => {
  await drawMontserrat(page)
  await serve(context, () => week(3))
  for (const [language, names] of [
    ['en', ['2 releases, Wednesday, December 16', '1 release, Friday, December 18', 'Thursday, December 17, 2026']],
    ['fr', ['2 sorties, mercredi 16 décembre', '1 sortie, vendredi 18 décembre', 'jeudi 17 décembre 2026']],
  ] as const) {
    const frame = await open(page, { width: 2230, height: 546, prefs: SAVED, language })
    const month = frame.locator('main .mini')
    await expect(month).toBeVisible({ timeout: 30_000 })
    await expect(items(frame)).toHaveCount(5, { timeout: 30_000 })
    for (const [date, name] of [['16', names[0]], ['18', names[1]], ['17', names[2]]] as const) {
      await expect(month.locator(`[data-day="2026-12-${date}"]`), language).toHaveAccessibleName(name)
    }
  }
})

test('right to left in Arabic: the month at the start side, its arrows mirrored, nothing sideways', async ({ page, context }) => {
  await drawMontserrat(page)
  await serve(context, () => week(12))
  const frame = await open(page, { width: 2230, height: 546, prefs: SAVED, language: 'ar' })
  await expect(frame.locator('html')).toHaveAttribute('dir', 'rtl')
  const month = frame.locator('main .mini')
  await expect(month).toBeVisible({ timeout: 30_000 })
  const [monthBox, listBox] = await Promise.all([month.boundingBox(), frame.locator('main .list').boundingBox()])
  expect(monthBox!.x, 'the start side is the right').toBeGreaterThan(listBox!.x)
  await month.locator('[data-day="2026-12-16"]').focus()
  await page.keyboard.press('ArrowRight')
  await expect(month.locator('[data-day="2026-12-15"]'), 'right goes back a day').toBeFocused()
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('ArrowLeft')
  await expect(month.locator('[data-day="2026-12-17"]')).toBeFocused()
  for (const [width, height, text] of [[2230, 546, 1], [584, 548, 1], [246, 238, 2]] as const) {
    const opened = await open(page, { width, height, language: 'ar', text })
    await expect(items(opened)).toHaveCount(14, { timeout: 30_000 })
    await expect.poll(() => fit(opened), { message: `${width}x${height} at ${text * 100}%` }).toEqual({ sideways: [], cut: [], cutText: [], small: [], line: true, next: true })
  }
})

test('with reduced motion a pressed day moves the list at once, and otherwise smoothly', async ({ page, context }) => {
  await drawMontserrat(page)
  await serve(context, () => week(120))
  for (const motion of ['reduce', 'no-preference'] as const) {
    await page.emulateMedia({ reducedMotion: motion })
    const frame = await open(page, { width: 2230, height: 546, prefs: SAVED })
    await expect(frame.locator('main .mini')).toBeVisible({ timeout: 30_000 })
    await expect(items(frame)).toHaveCount(122)
    const moved = await frame.evaluate(() => {
      const list = document.querySelector<HTMLElement>('main .list')!
      const before = list.scrollTop
      document.querySelector<HTMLButtonElement>('main .mini [data-day="2026-12-18"]')!.click()
      return list.scrollTop !== before
    })
    expect(moved, motion).toBe(motion === 'reduce')
    await expect.poll(() => frame.locator('main .list').evaluate(list => {
      const first = list.querySelector<HTMLElement>('.releases [data-day="2026-12-18"]')!
      return Math.abs(Math.round(first.getBoundingClientRect().top - list.getBoundingClientRect().top))
    }), `${motion}: the list ends at the day`).toBe(0)
  }
})

/** Month, saved by a person who keeps the 7 days of Rows as the range. */
const MONTH = { ...SAVED, layout: 'month', range: 'days' }
/**
 * How Month draws in each frame at 100, 125, 150 and 200 percent text, as monthLayout() in src/widget-calendar/month.ts
 * measures it for any month: the whole month or the chosen day's week, the list beside or under it, and its days
 * compact (marks) or roomy (titles); rows where not a week fits, from 308 px across.
 */
const MONTH_SHAPES = Object.fromEntries(Object.entries({
  '246x238': ['rows', 'rows', 'rows', 'rows'],
  '284x240': ['rows', 'rows', 'rows', 'rows'],
  '358x240': ['rows', 'rows', 'rows', 'rows'],
  '584x240': ['week beside compact', 'rows', 'rows', 'rows'],
  '284x548': ['rows', 'rows', 'rows', 'rows'],
  '358x548': ['month under compact', 'rows', 'rows', 'rows'],
  '584x548': ['month under compact', 'week under compact', 'week under compact', 'rows'],
  '884x548': ['month beside compact', 'month beside compact', 'week under compact', 'rows'],
  '2230x546': ['month beside roomy', 'month beside compact', 'week beside roomy', 'week beside roomy'],
  '3526x1162': ['month beside roomy', 'month beside roomy', 'month beside roomy', 'month beside roomy'],
  '318x318': ['week under compact', 'rows', 'rows', 'rows'],
  '308x320': ['week under compact', 'rows', 'rows', 'rows'],
  '296x296': ['rows', 'rows', 'rows', 'rows'],
  '478x318': ['week under compact', 'rows', 'rows', 'rows'],
  '456x296': ['week under compact', 'rows', 'rows', 'rows'],
  '318x638': ['month under compact', 'rows', 'rows', 'rows'],
  '296x616': ['rows', 'rows', 'rows', 'rows'],
  '478x638': ['month under compact', 'month under compact', 'week under compact', 'rows'],
  '456x616': ['month under compact', 'week under compact', 'rows', 'rows'],
  '640x360': ['week under compact', 'rows', 'rows', 'rows'],
  '1400x900': ['month beside roomy', 'month beside roomy', 'month beside compact', 'month beside compact'],
}).flatMap(([frame, shapes]) => shapes.map((shape, index) => [`${frame} at ${[100, 125, 150, 200][index]}%`, shape])))
/** Additional intermediate frames and a tighter fit around the month breakpoints. */
const SQUARES = [[318, 318], [308, 320], [296, 296], [478, 318], [456, 296], [318, 638], [296, 616], [478, 638], [456, 616]] as const
const monthDay = (frame: Frame, date: string) => frame.locator(`main .month-grid [data-day="${date}"]`)
/** How many releases the days of Month's grid name, all told. */
const monthReleases = (frame: Frame) => frame.locator('main .month-grid [data-day]')
  .evaluateAll(days => days.reduce((sum, day) => sum + Number(day.getAttribute('aria-label')!.match(/^(\d+) releases?, /)?.[1] ?? 0), 0))
/** The local midnights of December and January in Paris, as the schedule is asked for them. */
const DECEMBER = [Date.UTC(2026, 10, 30, 23) / 1000 - 1, Date.UTC(2026, 11, 31, 23) / 1000]
const JANUARY = [Date.UTC(2026, 11, 31, 23) / 1000 - 1, Date.UTC(2027, 0, 31, 23) / 1000]

/** How Month is drawn: the whole month or a week, beside or under the list, compact or roomy; rows where it drew Rows. */
const shapeOf = (frame: Frame) => frame.evaluate(() => {
  const body = document.querySelector<HTMLElement>('main .month-body')
  const grid = document.querySelector<HTMLElement>('main .month-grid')
  return body && grid ? `${body.dataset.shape} ${body.dataset.place} ${grid.dataset.density}` : document.querySelector('main .list') ? 'rows' : 'nothing'
})

test('Month follows the root text size settling without a one-pixel resize of the Home tile', async ({ page, context }) => {
  await serve(context, () => week(8))
  const frame = await open(page, { width: 522, height: 342, prefs: MONTH, text: 1.6 })
  await expect.poll(() => shapeOf(frame)).toBe('rows')
  await frame.addStyleTag({ content: 'html { font-size: 62.5% !important; }' })
  await expect(frame.locator('main .month-grid [data-day]')).toHaveCount(7, { timeout: 3000 })
  expect(await frame.evaluate(() => [innerWidth, innerHeight])).toEqual([522, 342])
  await frame.addStyleTag({ content: 'html { font-size: 100% !important; }' })
  await expect.poll(() => shapeOf(frame)).toBe('rows')
  expect(await frame.evaluate(key => JSON.parse(localStorage.getItem(key)!).layout, KEY)).toBe('month')
})

test('Home resizes the same Calendar through its suggested sizes, a custom size and a phone width', async ({ page, context }) => {
  test.setTimeout(90_000)
  await drawMontserrat(page)
  await serve(context, () => week(8))
  const manifest = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'))
  const sizes: string[] = manifest.fkn.widgets.find((entry: { id: string }) => entry.id === 'calendar').sizes
  const frame = await open(page, { width: 282, height: 242, prefs: MONTH })
  const original = await frame.locator('main').elementHandle()
  const layouts: Record<string, string> = {
    '30x30': 'rows', '60x30': 'week beside compact', '30x60': 'rows',
    '60x60': 'month under compact', '85x51': 'month beside compact', '30x15': 'rows',
  }
  // A step is 1 rem (10 px here). Home reserves 16 px per axis, a 1 px
  // border on each side and a 28 px heading with 12 px below it.
  for (const size of [...sizes.filter(size => size !== '1x1'), '85x51', '30x15', '60x60']) {
    const [columns, rows] = size.split('x').map(Number)
    const width = columns! * 10 - 18
    const height = rows! * 10 - 58
    await resize(page, width, height)
    await expect.poll(() => frame.evaluate(() => [innerWidth, innerHeight])).toEqual([width, height])
    await expect(frame.locator('main .event, main .item').first()).toBeVisible({ timeout: 30_000 })
    await expect.poll(() => fit(frame), { message: size }).toMatchObject({ sideways: [], cut: [], cutText: [], small: [] })
    await expect.poll(() => shapeOf(frame), { message: size }).toBe(layouts[size])
  }
  // Home stacks the pane on a phone and increases the heading by 12 px.
  await resize(page, 282, 530)
  await expect.poll(() => shapeOf(frame)).toBe('rows')
  await expect.poll(() => fit(frame)).toMatchObject({ sideways: [], cut: [], cutText: [], small: [] })
  expect(await original!.evaluate(element => element === document.querySelector('main'))).toBe(true)
  expect(await frame.evaluate(key => JSON.parse(localStorage.getItem(key)!).layout, KEY)).toBe('month')
})

test('the shortest Home pane leaves space to read the next release and open Settings, even with larger text', async ({ page, context }) => {
  test.setTimeout(120_000)
  await drawMontserrat(page)
  await serve(context, () => week(8))
  for (const text of [1, 2]) {
    const frame = await open(page, { width: 282, height: 92, text, prefs: MONTH })
    const settings = frame.getByRole('button', { name: 'Settings', exact: true })
    const title = frame.locator('.ahead .title').first()
    await expect(title).toBeAttached({ timeout: 30_000 })
    for (const [width, height] of [[282, 92], [246, 80], [582, 92]] as const) {
      await resize(page, width, height)
      await expect.poll(() => title.evaluate(node => {
        const box = node.getBoundingClientRect()
        const list = node.closest('.list')!.getBoundingClientRect()
        return box.top >= list.top - 1 && box.top + parseFloat(getComputedStyle(node).lineHeight) <= list.bottom + 1
      }), { message: `${width}x${height} at ${text * 100}% shows the next title` }).toBe(true)
      await expect.poll(() => fit(frame)).toMatchObject({ sideways: [], cut: [], cutText: [], small: [] })
    }
    await settings.click()
    await expect(frame.locator('.editor')).toBeVisible()
    await frame.getByRole('button', { name: 'Cancel', exact: true }).click()
    await expect(settings).toBeFocused()
  }
})

test('Month in a range of frames at 100, 125, 150 and 200 percent text: nothing sideways, nothing cut, 44 px days, Rows where not a week fits', async ({ page, context }) => {
  test.setTimeout(900_000)
  await drawMontserrat(page)
  await serve(context, () => week(40))
  const drawn: Record<string, string> = {}
  for (const text of [1, 1.25, 1.5, 2]) {
    for (const [width, height] of [...FRAMES, ...SQUARES, [640, 360], [1400, 900]] as const) {
      const where = `${width}x${height} at ${text * 100}%`
      const frame = await open(page, { width, height, text, prefs: MONTH })
      await expect(frame.locator('main .event, main .item').first(), where).toBeVisible({ timeout: 30_000 })
      await expect.poll(() => fit(frame), { message: where }).toMatchObject({ sideways: [], cut: [], cutText: [], small: [] })
      drawn[where] = await shapeOf(frame)
    }
  }
  expect(drawn).toEqual(MONTH_SHAPES)
})

test('Month is a grid a keyboard walks: one Tab stop at today, arrows, Home and End, Enter and Space to choose, Page Down and Page Up to the month after and before', async ({ page, context }) => {
  await drawMontserrat(page)
  await serve(context, () => week(40))
  const frame = await open(page, { width: 2230, height: 546, prefs: MONTH })
  const day = (date: string) => monthDay(frame, date)
  await expect(frame.locator('main .event').first()).toBeVisible({ timeout: 30_000 })
  await expect(frame.getByRole('heading', { name: 'December', level: 2 })).toBeVisible()
  const grid = frame.getByRole('grid', { name: 'December', exact: true })
  await expect(grid.locator('[data-day]'), 'the month\'s days, and no day of the months around it').toHaveCount(31)
  await expect(day('2026-12-16')).toHaveAttribute('aria-current', 'date')
  await expect(day('2026-12-16'), 'today, chosen at first').toHaveAttribute('aria-selected', 'true')
  await expect(day('2026-12-18')).toHaveAccessibleName(/^\d+ releases, Friday, December 18$/)
  expect(await grid.locator('[tabindex="0"]').count(), 'one Tab stop').toBe(1)
  await expect(frame.getByRole('button', { name: 'Today', exact: true }), 'no way back to a month already drawn').toHaveCount(0)

  await frame.getByRole('button', { name: 'Settings', exact: true }).focus()
  for (const _ of [0, 1, 2, 3, 4, 5]) await page.keyboard.press('Tab')
  await expect(day('2026-12-16'), 'past the three views and the months before and after').toBeFocused()
  expect(await ring(frame), 'its ring whole').toEqual({ visible: true, cut: [] })
  for (const [key, date] of [['ArrowRight', '17'], ['ArrowDown', '24'], ['Home', '20'], ['End', '26'], ['ArrowUp', '19'], ['ArrowLeft', '18']] as const) {
    await page.keyboard.press(key)
    await expect(day(`2026-12-${date}`), key).toBeFocused()
  }
  await expect(day('2026-12-16'), 'the arrows move the focus, not the choice').toHaveAttribute('aria-selected', 'true')
  await page.keyboard.press('Enter')
  await expect(day('2026-12-18')).toHaveAttribute('aria-selected', 'true')
  await expect(frame.getByRole('region', { name: 'Fri, Dec 18', exact: true }), 'the list, named by its day').toBeVisible()
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press(' ')
  await expect(day('2026-12-19')).toHaveAttribute('aria-selected', 'true')
  await page.keyboard.press('PageDown')
  await expect(frame.getByRole('grid', { name: 'January 2027', exact: true })).toBeVisible()
  await expect(day('2027-01-19'), 'the same date a month on').toBeFocused()
  await expect(frame.locator('main .month-grid').evaluate(grid => (grid as HTMLElement).dataset.density), 'six weeks, drawn as December is').resolves.toBe('roomy')
  await expect(frame.locator('main .weekday').first(), 'still a weekday\'s short name over a wide column').toHaveText('Sun')
  await expect(frame.getByRole('button', { name: 'Today', exact: true })).toBeVisible()
  await page.keyboard.press('PageUp')
  await expect(day('2026-12-19')).toBeFocused()
  await expect(day('2026-12-19'), 'the day chosen in December is still chosen').toHaveAttribute('aria-selected', 'true')
  for (const key of ['ArrowDown', 'ArrowRight', 'End']) await page.keyboard.press(key)
  await expect(day('2026-12-31'), 'End stops at the month\'s last day').toBeFocused()
  await page.keyboard.press('ArrowRight')
  await expect(day('2027-01-01'), 'the arrows go on into the month after').toBeFocused()
  await expect(frame.getByRole('heading', { name: 'January 2027', level: 2 })).toBeVisible()
  await page.keyboard.press('ArrowLeft')
  await expect(day('2026-12-31')).toBeFocused()
  await expect(frame.getByRole('button', { name: 'Today', exact: true })).toHaveCount(0)
})

test('a press on a day of Month chooses it and its list starts there, that day\'s releases by their time, each with its cover, and then each later day\'s under its line; a press on a release goes nowhere', async ({ page, context }) => {
  await drawMontserrat(page)
  await serve(context, () => ({ ...week(40), covers: true }))
  for (const [width, height] of [[2230, 546], [584, 548]] as const) {
    const frame = await open(page, { width, height, prefs: MONTH })
    await expect(frame.locator('main .event').first()).toBeVisible({ timeout: 30_000 })
    await expect(frame.getByRole('region', { name: 'Today Wed, Dec 16', exact: true }), 'today\'s list').toBeVisible()
    expect(await frame.evaluate(() => {
      const grid = document.querySelector('main .month-grid')!.getBoundingClientRect()
      const list = document.querySelector('main .day-list')!.getBoundingClientRect()
      return Math.round(document.querySelector('main .month-body.under') ? list.top - grid.bottom : list.left - grid.right)
    }), `${width}x${height}: the list right after the month, or 24 px of air beside it`).toBeLessThanOrEqual(width > 1000 ? 25 : 1)
    const day = monthDay(frame, '2026-12-20')
    await day.click()
    await expect(day).toHaveAttribute('aria-selected', 'true')
    await expect(monthDay(frame, '2026-12-16')).toHaveAttribute('aria-selected', 'false')
    const count = Number((await day.getAttribute('aria-label'))!.match(/^(\d+) releases?, /)![1])
    const list = frame.getByRole('region', { name: 'Sun, Dec 20', exact: true })
    const days = await list.locator('.event').evaluateAll(rows => rows.map(row => (row as HTMLElement).dataset.day!))
    expect(days.slice(0, count), `${width}x${height}: that day's first`).toEqual(Array(count).fill('2026-12-20'))
    expect(days, 'then the later days of the month, in order').toEqual([...days].sort())
    expect(days.at(-1)! > '2026-12-20' && days.at(-1)! <= '2026-12-31').toBe(true)
    await expect(list.getByRole('heading'), 'each day under its own line').toHaveText([...new Set(days)].map(date => new RegExp(`Dec ${Number(date.slice(8))}$`)))
    const times = await list.locator('.event time').evaluateAll(times => times.map(time => time.getAttribute('datetime')!))
    expect(times, 'by their time').toEqual([...times].sort())
    const covers = await list.locator('.event').evaluateAll(rows => rows.map(row => {
      const box = (part: string) => row.querySelector(part)!.getBoundingClientRect()
      const cover = box('.cover')
      const size = `${Math.round(cover.width)} by ${Math.round(cover.height * 10) / 10}`
      return `${size}, ${box('.stripe').right <= cover.left && cover.right <= box('.text').left ? 'between' : 'not between'}, ${getComputedStyle(row.querySelector('.cover')!).backgroundImage}`
    }))
    for (const cover of covers) expect(cover, `${width}x${height}: a release's cover between its stripe and its title`).toMatch(/^32 by 44\.8, between, url\("https:\/\/covers\.example\.test\/\d+\.svg"\)$/)
    await expect(list.locator('.event .when').first(), 'a time to come, and no Aired').not.toContainText('Aired')
    await list.locator('.event').first().click()
    expect(frame.url(), 'a release goes nowhere').toBe(`${APP}/`)
    await expect(day).toHaveAttribute('aria-selected', 'true')
  }
})

/** Twelve shows a day from the first of December to the last of January, hourly from 9:00 in Paris, ten of today's out. */
const twoMonths = (): World => ({
  titles: Array.from({ length: 12 }, (_, index) => `Calendar show ${index}`),
  airings: Array.from({ length: 62 * 12 }, (_, index) => ({ work: index % 12, episode: 1 + Math.floor(index / 12), at: Date.UTC(2026, 11, 1 + Math.floor(index / 12), 8 + index % 12) })),
  schedule: 'answers',
})

/**
 * How Month looks in a frame: its shape, the air between the bar's switch and the head's first button, the head's
 * height, whether the head is one line and its title whole.
 */
const looks = (frame: Frame) => frame.evaluate(() => {
  const head = document.querySelector('main .month-view .head')!
  const middles = [...head.children].map(child => child.getBoundingClientRect()).map(box => box.top + box.height / 2)
  const title = head.querySelector('h2')!
  const body = document.querySelector<HTMLElement>('main .month-body')!
  const views = document.querySelector('main .views')?.getBoundingClientRect()
  return {
    air: views ? Math.round(head.querySelector('button')!.getBoundingClientRect().top - views.bottom) : undefined,
    shape: `${body.dataset.shape} ${body.dataset.place} ${document.querySelector<HTMLElement>('main .month-grid')!.dataset.density}`,
    head: Math.round(head.getBoundingClientRect().height),
    line: Math.max(...middles) - Math.min(...middles) <= 2,
    whole: title.scrollWidth <= title.clientWidth,
  }
})

/**
 * Where Month's list ends: 'ends' with nothing below, else whether its end runs through a line of a release's text in
 * view under the day's line stuck at its top, as a person needs to see that more follows, or along the edge between two
 * lines. With `whole`, also how many releases are whole under the stuck line, and how much of the next shows.
 */
const listEnd = (frame: Frame, whole = false) => frame.locator('main .day-list').evaluate((list, whole) => {
  const top = list.getBoundingClientRect().top + list.clientTop
  const end = top + list.clientHeight
  const stuck = [...list.querySelectorAll('h3')].find(line => Math.abs(line.getBoundingClientRect().top - top) <= 1)
  const under = stuck ? stuck.getBoundingClientRect().bottom : top
  const rows = [...list.querySelectorAll('.event')].map(row => row.getBoundingClientRect()).filter(row => row.bottom > under + 1 && row.top < end - 1)
  const counted = whole ? `, ${rows.filter(row => row.top >= under - 2 && row.bottom <= end + 1).length} whole and ${rows.some(row => row.bottom > end + 1) ? 'part of the next' : 'no part'}` : ''
  if (list.scrollHeight - list.scrollTop - list.clientHeight < 1) return `ends${counted}`
  const through = [...list.querySelectorAll('.event .title, .event .meta')].some(text => {
    const { top, bottom } = text.getBoundingClientRect()
    return top >= under && end > top + 2 && end < bottom - 2
  })
  return `${through ? 'through a release' : 'on an edge'}${counted}`
}, whole)

/**
 * What Month's list shows first: the day's line stuck at its top over what is right under it, a release by its day and
 * whether it is out, or a day's line; 'hides part of' where the stuck line covers the top of the release under it.
 */
const listOpens = (frame: Frame) => frame.locator('main .day-list').evaluate(list => {
  const top = list.getBoundingClientRect().top + list.clientTop
  const stuck = [...list.querySelectorAll<HTMLElement>('h3')].find(line => Math.abs(line.getBoundingClientRect().top - top) <= 1)
  const under = stuck ? stuck.getBoundingClientRect().bottom : top
  const first = [...list.querySelectorAll<HTMLElement>('h3, .event')].find(row => row !== stuck && row.getBoundingClientRect().bottom > under + 1)!
  const said = first.matches('.event') ? `${first.dataset.day} ${first.hasAttribute('data-out') ? 'out' : 'to come'}` : first.textContent
  if (!stuck) return said
  // a release's hairline may sit under the line; scroll offsets snap to the device's pixels, so a pixel more may too
  return `${stuck.textContent} ${first.getBoundingClientRect().top + first.clientTop >= under - 1 ? 'over' : 'hides part of'} ${said}`
})

/** The tiles whose list under the month is the shortest: a day's line and about a release and a half. */
const SHORT = ['358x548', '584x548', '478x318', '640x360']

test('Month draws January\'s six weeks as it draws December\'s five on each tile, its head on one line with Today, and a list that shows it goes on', async ({ page, context }) => {
  test.setTimeout(360_000)
  await drawMontserrat(page)
  await serve(context, twoMonths)
  for (const [width, height] of [[358, 548], [584, 548], [2230, 546], [478, 638], [318, 318], [308, 320], [640, 360], [478, 318], [1400, 900]] as const) {
    const where = `${width}x${height}`
    const frame = await open(page, { width, height, prefs: MONTH })
    await expect(frame.locator('main .event').first()).toBeVisible({ timeout: 30_000 })
    const december = await looks(frame)
    expect(december, where).toMatchObject({ head: 52, line: true, whole: true })
    expect(december.air, `${where}: 0.8 rem under the switch`).toBeGreaterThanOrEqual(8)
    await expect.poll(() => listOpens(frame), `${where}: today's list opens on its first release still to come, right under today's line`)
      .toBe('Today Wed, Dec 16 over 2026-12-16 to come')
    await expect.poll(() => listEnd(frame), where).toBe('through a release')
    // the shortest lists keep a whole release and a part of the next under the stuck line
    if (SHORT.includes(where)) await expect.poll(() => listEnd(frame, true), where).toMatch(/^through a release, [1-9]\d* whole and part of the next$/)
    if (where === '584x548') {
      // scrolled by the person, a later day's line takes the place of the one before, on the tile's own ground
      await frame.locator('main .day-list').evaluate(list => {
        list.dispatchEvent(new WheelEvent('wheel', { bubbles: true }))
        const day = list.querySelector('h3[data-day="2026-12-20"]')!.parentElement!
        list.scrollTop += day.getBoundingClientRect().top - list.getBoundingClientRect().top - list.clientTop + 100
      })
      await expect.poll(() => listOpens(frame), where).toBe('Sun, Dec 20 hides part of 2026-12-20 to come')
      await expect(frame.locator('main .day-list h3[data-day="2026-12-20"]')).toHaveCSS('background-color', rgb(THEMES.dark.tile))
    }
    const next = frame.locator('main .month-view .head button').last()
    const january = frame.getByRole('heading', { name: 'January 2027', level: 2 })
    for (let step = 0; step < 6 && !await january.isVisible(); step++) await next.click()
    await expect(january).toBeVisible()
    await expect(frame.getByRole('button', { name: 'Today', exact: true }), where).toBeVisible()
    await expect(frame.locator('main .day-list .event').first()).toBeVisible()
    expect(await looks(frame), `${where}: January as December, Today beside the title`).toEqual(december)
    await expect.poll(() => listEnd(frame), `${where} in January`).toBe('through a release')
    await expect.poll(() => fit(frame), { message: where }).toMatchObject({ sideways: [], cut: [], cutText: [], small: [] })
  }

  // a hairline over each week, at most four marks a day, and the weekend dim
  const frame = await open(page, { width: 584, height: 548, prefs: MONTH })
  await expect(frame.locator('main .pill').first()).toBeVisible({ timeout: 30_000 })
  const drawn = await frame.evaluate(() => {
    const days = [...document.querySelectorAll<HTMLElement>('main .month-grid .day:not(.absent)')]
    const line = (element: Element) => {
      const style = getComputedStyle(element)
      return `${style.borderTopWidth} ${style.borderTopStyle} ${style.borderTopColor}`
    }
    const number = (day: Element) => getComputedStyle(day.querySelector('.number')!).color
    return {
      weeks: line(days[0]!), list: line(document.querySelector('main .day-list')!),
      marks: Math.max(...days.map(day => day.querySelectorAll('.pill').length)),
      most: Math.max(...days.map(day => Number(day.getAttribute('aria-label')!.match(/^(\d+) /)?.[1] ?? 0))),
      weekday: number(days.find(day => !day.matches('.weekend, .today, .chosen'))!),
      weekend: number(days.find(day => day.matches('.weekend') && !day.matches('.today, .chosen'))!),
    }
  })
  expect(drawn).toMatchObject({ weeks: '1px solid rgb(52, 58, 66)', list: '1px solid rgb(52, 58, 66)', marks: 4, weekday: DRAWN.dark.ink, weekend: rgb('#a8afb9') })
  expect(drawn.most, 'a day of more than four releases').toBeGreaterThan(4)
})

test('Month\'s list runs from the chosen day to the month\'s end: a quiet month shows each release under its day, today opens on the next day once all of it is out, and the list is a region named by its day', async ({ page, context }) => {
  await drawMontserrat(page)
  let world: World = {
    titles: ['Calendar show 0', 'Calendar show 1', 'Calendar show 2', 'Calendar show 3'],
    airings: [{ work: 0, episode: 4, at: paris(21, 23, 30) }, { work: 1, episode: 7, at: paris(25, 0) }, { work: 2, episode: 2, at: paris(28, 1) }, { work: 3, episode: 1, at: Date.UTC(2027, 0, 6, 20) }],
    schedule: 'answers',
  }
  await serve(context, () => world)
  for (const [width, height] of [[2230, 546], [584, 548], [358, 548]] as const) {
    const frame = await open(page, { width, height, prefs: MONTH })
    const list = frame.getByRole('region', { name: 'Today Wed, Dec 16', exact: true })
    await expect(list.getByRole('heading'), `${width}x${height}: today, then each day with a release`).toHaveText(['Today Wed, Dec 16', 'Mon, Dec 21', 'Fri, Dec 25', 'Mon, Dec 28'], { timeout: 30_000 })
    await expect(list.locator('.none'), 'today has none').toHaveText('No releases')
    await expect(list.locator('.event .title')).toHaveText(['Calendar show 0', 'Calendar show 1', 'Calendar show 2'])
    await expect(list.locator('h3').nth(1), 'the next one in view at once').toBeInViewport()
  }
  await monthDay(widgetFrame(page), '2026-12-26').click()
  const later = widgetFrame(page).getByRole('region', { name: 'Sat, Dec 26', exact: true })
  await expect(later.getByRole('heading'), 'a press starts the list at its day').toHaveText(['Sat, Dec 26', 'Mon, Dec 28'])
  await monthDay(widgetFrame(page), '2026-12-29').click()
  const last = widgetFrame(page).getByRole('region', { name: 'Tue, Dec 29', exact: true })
  await expect(last.getByRole('status'), 'nothing to the month\'s end: the next release after it').toHaveText(['No releases'], { timeout: 45_000 })
  await expect(last.locator('.next .label')).toHaveText('Next episode')

  // all of today out: the list opens on the next day's line, today's a scroll up
  world = { ...world, airings: [{ work: 0, episode: 3, at: paris(16, 9) }, { work: 1, episode: 6, at: paris(16, 12) }, ...world.airings, ...Array.from({ length: 6 }, (_, index) => ({ work: 2, episode: 3 + index, at: paris(17, 8 + index) }))] }
  const frame = await open(page, { width: 318, height: 318, prefs: MONTH })
  await expect(frame.locator('main .day-list .event').first()).toBeAttached({ timeout: 30_000 })
  await expect.poll(() => listOpens(frame)).toBe('Tomorrow Thu, Dec 17 over 2026-12-17 to come')
  await expect.poll(() => listEnd(frame)).toBe('through a release')
  await monthDay(frame, '2026-12-16').focus()
  await page.keyboard.press('Tab')
  await expect(frame.getByRole('region', { name: 'Today Wed, Dec 16', exact: true }), 'the next Tab stop is the list, named by its day').toBeFocused()
  expect(await ring(frame)).toEqual({ visible: true, cut: [] })
})

test('the three views round trip through the settings and the bar, the range hides while Month is chosen and keeps its value, and a view too large for the tile stays chosen', async ({ page, context }) => {
  await drawMontserrat(page)
  await serve(context, () => week(12))
  const frame = await open(page, { width: 884, height: 548, prefs: { ...SAVED, layout: 'rows', range: 'days' } })
  const saved = () => frame.evaluate(key => JSON.parse(localStorage.getItem(key)!), KEY)
  const settings = frame.getByRole('button', { name: 'Settings', exact: true })
  const save = frame.getByRole('button', { name: 'Save', exact: true })
  const editor = frame.locator('main .editor')
  const view = (name: string) => editor.locator('fieldset').first().getByRole('button', { name, exact: true })
  const bar = (name: string) => frame.locator('main .views').getByRole('button', { name, exact: true })
  await expect(items(frame).first()).toBeVisible({ timeout: 30_000 })
  expect(await switched(frame)).toEqual(['Rows', 'Calendar', 'Month'])
  await bar('Month').click()
  await expect(frame.locator('main .month-view')).toBeVisible()
  expect(await saved()).toEqual({ ...SAVED, layout: 'month', range: 'days' })
  await expect(bar('Month')).toHaveAttribute('aria-pressed', 'true')
  await expect(frame.locator('main .settings strong'), 'the filters, as a month has no range').toHaveText('Anime · All')

  await settings.click()
  await expect(editor.locator('legend'), 'no range while Month is chosen').toHaveText(['View', 'Category', 'Status'])
  await expect(view('Month')).toHaveAttribute('aria-pressed', 'true')
  await view('Rows').click()
  await expect(editor.locator('legend')).toHaveText(['View', 'Category', 'Status', 'Date range'])
  await expect(editor.getByRole('button', { name: '7 days', exact: true }), 'the range kept').toHaveAttribute('aria-pressed', 'true')
  await editor.getByRole('button', { name: 'Custom', exact: true }).click()
  await editor.getByLabel('End date').fill('2026-12-01')
  await expect(save, 'a range that ends before it starts').toBeDisabled()
  await view('Month').click()
  await expect(editor.locator('legend')).toHaveText(['View', 'Category', 'Status'])
  await expect(save, 'the hidden range stops nothing').toBeEnabled()
  await save.click()
  expect(await saved(), 'and is not saved half typed').toEqual({ ...SAVED, layout: 'month', range: 'days' })

  await bar('Calendar').click()
  await expect(frame.locator('main .mini')).toBeVisible()
  await settings.click()
  await view('Month').click()
  await save.click()
  await expect(frame.locator('main .month-view')).toBeVisible()
  await bar('Rows').click()
  await expect(frame.locator('main .list')).toBeVisible()
  expect(await saved()).toEqual({ ...SAVED, layout: 'rows', range: 'days' })

  // the settings offer all three at any size, and keep the choice the tile cannot draw
  await resize(page, 284, 548)
  await expect.poll(() => switched(frame), 'Rows alone draws here').toEqual([])
  await settings.click()
  await expect(editor.locator('fieldset').first().getByRole('button')).toHaveText(['Rows', 'Calendar', 'Month'])
  await view('Month').click()
  await save.click()
  expect((await saved()).layout).toBe('month')
  await expect(frame.locator('main .list'), 'Rows, where not a week fits').toBeVisible()
  await resize(page, 584, 548)
  await expect(frame.locator('main .month-view')).toBeVisible()
  await expect.poll(() => switched(frame)).toEqual(['Rows', 'Calendar', 'Month'])
  await expect(bar('Month')).toHaveAttribute('aria-pressed', 'true')
})

test('Month goes to the month before and after and back to today, asking AniList once for each month, and a week at a time where a week alone fits', async ({ page, context }) => {
  await drawMontserrat(page)
  const world: World = {
    titles: ['Calendar show 0', 'Calendar show 1', 'Calendar show 2'],
    airings: [{ work: 0, episode: 5, at: paris(20, 21) }, { work: 1, episode: 3, at: Date.UTC(2027, 0, 8, 20) }, { work: 2, episode: 9, at: Date.UTC(2027, 0, 15, 12) }],
    // A date from the season listing could let us leave the month before the schedule is cached.
    season: 'titles-only',
    schedule: 'answers',
  }
  const windows = await serve(context, () => world)
  const frame = await open(page, { width: 2230, height: 546, prefs: MONTH })
  const day = (date: string) => monthDay(frame, date)
  const today = frame.getByRole('button', { name: 'Today', exact: true })
  await expect(day('2026-12-20')).toHaveAccessibleName('1 release, Sunday, December 20', { timeout: 30_000 })
  expect([...windows], 'the month drawn, never the range Rows would draw').toEqual([DECEMBER])
  await frame.getByRole('button', { name: 'Next month', exact: true }).click()
  await expect(frame.getByRole('heading', { name: 'January 2027', level: 2 })).toBeVisible()
  await expect(day('2027-01-08')).toHaveAccessibleName('1 release, Friday, January 8, 2027')
  await expect(day('2027-01-08'), 'the first day with a release, away from today\'s month').toHaveAttribute('aria-selected', 'true')
  await expect(today).toBeVisible()
  await frame.getByRole('button', { name: 'Previous month', exact: true }).click()
  await expect(day('2026-12-16')).toHaveAttribute('aria-selected', 'true')
  await expect(today).toHaveCount(0)
  await frame.getByRole('button', { name: 'Next month', exact: true }).click()
  await expect(day('2027-01-15')).toHaveAccessibleName('1 release, Friday, January 15, 2027')
  await today.click()
  await expect(frame.getByRole('heading', { name: 'December', level: 2 })).toBeVisible()
  await expect(day('2026-12-16')).toBeVisible()
  expect([...windows], 'each month asked once').toEqual([DECEMBER, JANUARY])
  // past the four months stub's reader keeps, and back: never asked again while the widget is drawn
  for (const name of ['January 2027', 'February 2027', 'March 2027', 'April 2027', 'May 2027']) {
    await frame.getByRole('button', { name: 'Next month', exact: true }).click()
    await expect(frame.getByRole('heading', { name, level: 2 })).toBeVisible()
    await expect(frame.locator('main .month-grid')).not.toHaveAttribute('aria-busy', { timeout: 45_000 })
  }
  await today.click()
  await expect(day('2026-12-20')).toHaveAccessibleName('1 release, Sunday, December 20')
  await frame.getByRole('button', { name: 'Next month', exact: true }).click()
  await expect(day('2027-01-08')).toHaveAccessibleName('1 release, Friday, January 8, 2027')
  expect([...windows].length, 'six months, each asked once').toBe(6)
  await today.click()

  // a 2 by 1 tile draws the week of the chosen day, and steps through each week of a month as the month draws it
  await resize(page, 584, 240)
  const drawn = () => frame.locator('main .month-grid [data-day]').evaluateAll(days => days.map(day => (day as HTMLElement).dataset.day!.slice(5)))
  await expect.poll(drawn).toEqual(['12-13', '12-14', '12-15', '12-16', '12-17', '12-18', '12-19'])
  const next = frame.getByRole('button', { name: 'Next week', exact: true })
  await next.click()
  await expect.poll(drawn).toEqual(['12-20', '12-21', '12-22', '12-23', '12-24', '12-25', '12-26'])
  await expect(today).toBeVisible()
  await next.click()
  await expect.poll(drawn).toEqual(['12-27', '12-28', '12-29', '12-30', '12-31'])
  await next.click()
  await expect.poll(drawn, 'the same week, with January\'s days').toEqual(['01-01', '01-02'])
  await expect(frame.getByRole('heading', { name: 'January 2027', level: 2 })).toBeVisible()
  await frame.getByRole('button', { name: 'Previous week', exact: true }).click()
  await expect.poll(drawn).toEqual(['12-27', '12-28', '12-29', '12-30', '12-31'])
  await today.click()
  await expect.poll(drawn).toEqual(['12-13', '12-14', '12-15', '12-16', '12-17', '12-18', '12-19'])
  await expect.poll(() => fit(frame)).toMatchObject({ sideways: [], cut: [], cutText: [], small: [] })
  expect([...windows].length, 'nothing asked again').toBe(6)
})

test('Month steps to a month of 13 pages right after one of 13, and once the minute lets it, reads on by itself to every release of it', async ({ page, context }) => {
  await drawMontserrat(page)
  const windows = await serve(context, () => ({ ...twoMonths(), perPage: 29 }))
  const frame = await open(page, { width: 2230, height: 546, prefs: MONTH })
  const grid = frame.locator('main .month-grid')
  const status = frame.locator('main .day-list').getByRole('status')
  const asked = windows.pages!
  const pages = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, index) => from + index)
  await expect(grid).not.toHaveAttribute('aria-busy', { timeout: 45_000 })
  expect(asked, 'December in 13 pages').toEqual(pages(1, 13))
  await expect.poll(() => monthReleases(frame)).toBe(31 * 12)
  await frame.getByRole('button', { name: 'Next month', exact: true }).click()
  await expect(frame.getByRole('heading', { name: 'January 2027', exact: true, level: 2 })).toBeVisible()
  await expect(status, 'cut at the 20th request of the minute').toHaveText(['Some releases may be missing.'], { timeout: 45_000 })
  expect(asked.slice(13)).toEqual(pages(1, 7))
  // a minute on as the widget's clock reads it, and the wait the cut read armed
  await page.clock.setFixedTime(NOW + 61_000)
  await page.clock.fastForward(61_000)
  await expect(status, 'read on with no press').toHaveCount(0, { timeout: 30_000 })
  expect(asked.slice(20), 'from the page it stopped at').toEqual(pages(8, 13))
  await expect.poll(() => monthReleases(frame), 'every release of January').toBe(31 * 12)
})

test('Month left on today follows it past the month\'s last midnight, also after Today, and a day the person chose or walked to stays, with its month', async ({ page, context }) => {
  await drawMontserrat(page)
  await serve(context, twoMonths)
  /** 23:59:20 on 31 December in Paris. */
  const late = Date.UTC(2026, 11, 31, 22, 59, 20)
  const midnight = async (before = late) => {
    await page.clock.setFixedTime(before + 45_000)
    // the half minute at which the widget reads the clock
    await page.clock.fastForward(30_000)
  }
  const today = (frame: Frame) => frame.getByRole('button', { name: 'Today', exact: true })
  let frame = await open(page, { width: 2230, height: 546, prefs: MONTH, state: () => page.clock.setFixedTime(late) })
  await expect(frame.getByRole('region', { name: 'Today Thu, Dec 31', exact: true })).toBeVisible({ timeout: 30_000 })
  await expect(frame.getByRole('heading', { name: 'December', exact: true, level: 2 })).toBeVisible()
  await midnight()
  await expect(frame.getByRole('heading', { name: 'January', exact: true, level: 2 }), 'the new month, of the new year').toBeVisible()
  await expect(monthDay(frame, '2027-01-01'), 'today chosen').toHaveAttribute('aria-selected', 'true')
  await expect(frame.getByRole('region', { name: 'Today Fri, Jan 1', exact: true })).toBeVisible()
  await expect(today(frame), 'no way back to the month drawn').toHaveCount(0)

  frame = await open(page, { width: 2230, height: 546, prefs: MONTH, state: () => page.clock.setFixedTime(late) })
  await expect(frame.getByRole('region', { name: 'Today Thu, Dec 31', exact: true })).toBeVisible({ timeout: 30_000 })
  await monthDay(frame, '2026-12-30').click()
  await midnight()
  await expect(frame.getByRole('heading', { name: 'December 2026', exact: true, level: 2 }), 'the month of the day chosen').toBeVisible()
  await expect(monthDay(frame, '2026-12-30')).toHaveAttribute('aria-selected', 'true')
  await expect(today(frame)).toBeVisible()
  await today(frame).click()
  await expect(frame.getByRole('region', { name: 'Today Fri, Jan 1', exact: true }), 'and Today goes to the new one').toBeVisible()
  // 23:59:20 on 31 January in Paris
  await midnight(Date.UTC(2027, 0, 31, 22, 59, 20))
  await expect(frame.getByRole('heading', { name: 'February', exact: true, level: 2 }), 'after Today, the month follows today again').toBeVisible()

  frame = await open(page, { width: 2230, height: 546, prefs: MONTH, state: () => page.clock.setFixedTime(late) })
  await expect(frame.getByRole('region', { name: 'Today Thu, Dec 31', exact: true })).toBeVisible({ timeout: 30_000 })
  await monthDay(frame, '2026-12-31').focus()
  await page.keyboard.press('ArrowLeft')
  await expect(monthDay(frame, '2026-12-30')).toBeFocused()
  await midnight()
  await expect(frame.getByRole('heading', { name: 'December 2026', exact: true, level: 2 }), 'the month walked by keyboard').toBeVisible()
  await expect(monthDay(frame, '2026-12-30'), 'and the day the focus is on').toBeFocused()
})

test('Month says what the list says, in the chosen day\'s list: Loading, a refused month read on by itself, an empty month with the next release, and the settings open', async ({ page, context }) => {
  await drawMontserrat(page)
  let release = () => {}
  const waiting = new Promise<void>(resolve => { release = resolve })
  let holding = true
  let world: World = { ...twoMonths(), schedule: 'refuses', perPage: 100 }
  await serve(context, () => world, { held: () => holding ? waiting : Promise.resolve() })
  let frame = await open(page, { width: 584, height: 548, prefs: MONTH })
  const list = () => frame.locator('main .day-list')
  await expect(list().getByRole('status')).toHaveText(['Loading'])
  await expect(frame.locator('main .month-grid'), 'the month drawn while it loads').toHaveAttribute('aria-busy', 'true')
  holding = false
  release()
  await expect(list().getByRole('status'), 'the month AniList refused in part').toHaveText(['Some releases may be missing.'], { timeout: 45_000 })
  await expect(list().getByRole('button', { name: 'Retry' }), 'releases came: no Retry, as Rows').toHaveCount(0)
  world = { ...world, schedule: 'answers' }
  await expect(list().getByRole('status'), 'read on with no press once AniList\'s wait is over').toHaveCount(0, { timeout: 30_000 })
  await expect.poll(() => monthReleases(frame), 'every release of the month, those of the refused pages among them').toBe(31 * 12)
  // the season settles at about 31 s here, every source but AniList being cut off
  await expect(frame.locator('main .month-grid')).not.toHaveAttribute('aria-busy', { timeout: 45_000 })

  // a month with no release: No releases and the next one after it; with a partial answer the line and Retry too
  world = { ...week(3), airings: [{ work: 0, episode: 4, at: Date.UTC(2027, 0, 6, 20) }] }
  frame = await open(page, { width: 584, height: 548, prefs: MONTH })
  await expect(list().locator('.none')).toHaveText('No releases', { timeout: 45_000 })
  await expect(list().locator('.next .label')).toHaveText('Next episode')
  await expect(list().locator('.next .title')).toHaveText(LONG)
  await expect(list().locator('.next .when time'), 'its day over its time').toHaveText('Wed, Jan 6, 2027')
  await expect(frame.getByText('Some releases may be missing.')).toHaveCount(0)
  world = { ...world, schedule: 'fails' }
  frame = await open(page, { width: 2230, height: 546, prefs: MONTH })
  await expect(list().getByRole('status')).toHaveText(['No releases', 'Some releases may be missing.'], { timeout: 45_000 })
  await expect(list().getByRole('button', { name: 'Retry', exact: true })).toBeVisible()
  await expect.poll(() => fit(frame)).toMatchObject({ sideways: [], cut: [], cutText: [], small: [] })

  await frame.getByRole('button', { name: 'Settings', exact: true }).click()
  await expect(frame.locator('main .editor legend')).toHaveText(['View', 'Category', 'Status'])
  await expect(frame.locator('main .month-view')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(frame.locator('main .month-view')).toBeVisible()
})

test('Month names the trackers still loading and a list it could not read, with Retry, in the chosen day\'s list', async ({ page, context }) => {
  await drawMontserrat(page)
  await serve(context, () => week(3))
  const mine = { ...MONTH, statuses: ['LISTED'] }
  let frame = await open(page, { width: 2230, height: 546, prefs: mine, state: held })
  // the season settles at about 31 s here, every source but AniList being cut off
  await expect(frame.locator('main .day-list').getByRole('status'), 'past the wait').toHaveText(['Trackers loading'], { timeout: 45_000 })
  await expect(frame.getByRole('button', { name: 'Retry' })).toHaveCount(0)
  frame = await open(page, { width: 2230, height: 546, prefs: mine, state: unreadable })
  const note = frame.locator('main .day-list .note')
  await expect(note.getByRole('status')).toHaveText(['Could not read the list on Stub'], { timeout: 45_000 })
  await expect(note.getByRole('button', { name: 'Retry', exact: true })).toBeVisible()
})

/**
 * The month's marks measured on the tile `ground`: each pill and bar against it, each chip's title against its tint,
 * and the chosen day's circle against the tile and its number against the circle.
 */
const marks = (frame: Frame, ground: string) => frame.evaluate(tile => {
  const rgb = (text: string) => text.match(/rgba?\(([^)]+)\)/)![1]!.split(/[\s,/]+/).filter(Boolean).slice(0, 3).map(Number)
  const luminance = (color: number[]) => {
    const [r, g, b] = color.map(value => value / 255 <= 0.04045 ? value / 255 / 12.92 : ((value / 255 + 0.055) / 1.055) ** 2.4)
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
  }
  const ratio = (a: number[], b: number[]) => {
    const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x)
    return Math.round((high! + 0.05) / (low! + 0.05) * 100) / 100
  }
  const base = [1, 3, 5].map(index => parseInt(tile.slice(index, index + 2), 16))
  const all = (selector: string) => [...document.querySelectorAll(selector)].map(element => getComputedStyle(element))
  const least = (values: number[]) => values.length ? Math.min(...values) : undefined
  const circle = all('main .chosen .number')[0]
  return {
    pills: least(all('main .pill').map(style => ratio(rgb(style.backgroundColor), base))),
    bars: least(all('main .event .stripe').map(style => ratio(rgb(style.backgroundColor), base))),
    chips: least(all('main .chip').map(style => ratio(rgb(style.color), rgb(style.backgroundColor)))),
    circle: circle && { ring: ratio(rgb(circle.backgroundColor), base), number: ratio(rgb(circle.color), rgb(circle.backgroundColor)) },
  }
}, ground)

for (const [theme, computer] of [['dark', 'light'], ['light', 'dark']] as const) {
  test(`Month in a ${theme} Home on a computer set to ${computer}: pills, bars and the chosen circle 3 to 1 on the tile, chips and every text 4.5 to 1`, async ({ launchOptions }) => {
    const browser = await computerSet(launchOptions, computer)
    try {
      const { context, page } = await homePage(browser)
      await serve(context, () => week(40), { theme })
      for (const [width, height] of [[2230, 546], [584, 548]] as const) {
        const frame = await open(page, { width, height, prefs: MONTH })
        await expect(frame.locator('main .event').first()).toBeVisible({ timeout: 45_000 })
        await expect.poll(() => drawn(page, frame), { message: `${width}x${height}` }).toEqual(drawnIn(theme))
        const found = [await marks(frame, THEMES[theme].tile)]
        await monthDay(frame, '2026-12-20').click()
        found.push(await marks(frame, THEMES[theme].tile))
        for (const [index, { pills, bars, chips, circle }] of found.entries()) {
          const where = `${width}x${height}, ${index ? 'an ink circle' : 'today\'s circle'}: ${JSON.stringify(found[index])}`
          for (const mark of [pills, bars].filter(value => value !== undefined)) expect(mark, where).toBeGreaterThanOrEqual(3)
          if (chips !== undefined) expect(chips, where).toBeGreaterThanOrEqual(4.5)
          expect(circle!.ring, where).toBeGreaterThanOrEqual(3)
          expect(circle!.number, where).toBeGreaterThanOrEqual(4.5)
        }
        expect(found.some(({ pills }) => pills !== undefined) || found.some(({ chips }) => chips !== undefined), 'marks measured').toBe(true)
        const lowest = await contrast(frame, THEMES[theme].tile)
        expect(lowest[0]!.ratio, `${width}x${height}: ${JSON.stringify(lowest.slice(0, 3))}`).toBeGreaterThanOrEqual(4.5)
      }
    } finally {
      await browser.close()
    }
  })
}

test('Month right to left in Arabic: its first weekday at the right, the list at the left, its arrows and chevrons mirrored, nothing sideways', async ({ page, context }) => {
  await drawMontserrat(page)
  await serve(context, () => week(12))
  const frame = await open(page, { width: 2230, height: 546, prefs: MONTH, language: 'ar' })
  await expect(frame.locator('html')).toHaveAttribute('dir', 'rtl')
  await expect(frame.locator('main .event').first()).toBeVisible({ timeout: 30_000 })
  const [grid, list] = await Promise.all([frame.locator('main .month-grid').boundingBox(), frame.locator('main .day-list').boundingBox()])
  expect(list!.x, 'the list at the inline end, the left').toBeLessThan(grid!.x)
  const columns = await frame.locator('main .weekday').evaluateAll(days => days.map(day => day.getBoundingClientRect().x))
  expect(columns, 'the week runs from the right').toEqual([...columns].sort((a, b) => b - a))
  await monthDay(frame, '2026-12-16').focus()
  await page.keyboard.press('ArrowRight')
  await expect(monthDay(frame, '2026-12-15'), 'right goes back a day').toBeFocused()
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('ArrowLeft')
  await expect(monthDay(frame, '2026-12-17')).toBeFocused()
  expect(await frame.locator('main .month-view .head svg').first().evaluate(icon => getComputedStyle(icon).transform), 'the month before points right').toBe('matrix(-1, 0, 0, 1, 0, 0)')
  await expect.poll(() => fit(frame)).toMatchObject({ sideways: [], cut: [], cutText: [], small: [] })
})

test('the states: Loading, an empty range with the next release, a partial answer with Retry, and the line after releases', async ({ page, context }) => {
  await drawMontserrat(page)
  let release = () => {}
  const waiting = new Promise<void>(resolve => { release = resolve })
  let world: World = week(3)
  let holding = true
  const windows = await serve(context, () => world, { held: () => holding ? waiting : Promise.resolve() })
  const centred = (frame: Frame, selector: string) => frame.evaluate(selector => {
    const list = document.querySelector('main .list')!.getBoundingClientRect()
    const block = document.querySelector(selector)!.closest('.empty')!.getBoundingClientRect()
    return Math.abs((block.top + block.bottom) / 2 - (list.top + list.bottom) / 2) < 12 && Math.abs((block.left + block.right) / 2 - (list.left + list.right) / 2) < 12
  }, selector)

  let frame = await open(page, { width: 584, height: 240, prefs: { ...SAVED, layout: 'rows', range: 'days' } })
  const status = frame.locator('main [role="status"]')
  await expect(status).toHaveText(['Loading'])
  expect(await centred(frame, 'main [role="status"]'), 'Loading in the middle').toBe(true)
  holding = false
  release()
  await expect(items(frame)).toHaveCount(5, { timeout: 30_000 })
  await expect(status).toHaveCount(0)

  // nothing today: one block, No releases and the next episode after the range
  world = { ...week(3), airings: week(3).airings.filter(airing => airing.at > paris(18, 0)) }
  frame = await open(page, { width: 584, height: 240, prefs: { ...SAVED, layout: 'rows', range: 'today' } })
  await expect(frame.locator('main .empty')).toContainText('No releases', { timeout: 45_000 })
  await expect(frame.locator('main .empty .next .label')).toHaveText('Next episode')
  await expect(frame.locator('main .empty .next .title')).toHaveText(LONG)
  await expect(frame.locator('main .empty .next .when')).toHaveText('Fri, Dec 18 · 6:00 AM')
  expect(await centred(frame, 'main .none')).toBe(true)
  await expect(frame.locator('main .list'), 'no Tab stop where the list does not scroll').not.toHaveAttribute('tabindex')
  await expect(frame.getByText('Some releases may be missing.')).toHaveCount(0)

  // nothing today and a partial answer: never the line alone, and Retry asks again for what was missing
  world = { ...week(3), schedule: 'fails' }
  // on the 2 by 1 tile the block is taller than the list: the line and Retry come before the next release, whole at open
  frame = await open(page, { width: 584, height: 240, prefs: { ...SAVED, layout: 'rows', range: 'today' } })
  await expect(frame.locator('main .empty .next .title')).toHaveText(LONG, { timeout: 45_000 })
  expect(await frame.locator('main .empty').evaluate(block => {
    const list = block.closest('.list')!.getBoundingClientRect()
    return {
      order: [...block.children].map(child => child.className),
      whole: [...block.querySelectorAll('.note > *')].map(part => {
        const box = part.getBoundingClientRect()
        return part.textContent!.trim() + (box.top >= list.top - 1 && box.bottom <= list.bottom + 1 ? ' whole' : ' cut')
      }),
    }
  })).toEqual({ order: ['none', 'note', 'next'], whole: ['Some releases may be missing. whole', 'Retry whole'] })
  await expect(frame.locator('main .list'), 'a block taller than the list is a Tab stop, so keys scroll it in Safari').toHaveAttribute('tabindex', '0')
  frame = await open(page, { width: 2230, height: 546, prefs: { ...SAVED, range: 'today' } })
  await expect(frame.locator('main .empty .none')).toHaveText('No releases', { timeout: 45_000 })
  const line = frame.locator('main .empty .note')
  await expect(line.getByRole('status')).toHaveText('Some releases may be missing.')
  const again = line.getByRole('button', { name: 'Retry', exact: true })
  const [said, button] = await Promise.all([line.getByRole('status').boundingBox(), again.boundingBox()])
  expect(Math.abs(said!.y + said!.height / 2 - (button!.y + button!.height / 2)), 'on one line').toBeLessThan(4)
  expect(await centred(frame, 'main .none')).toBe(true)
  // the switch is offered where the month fits, so Calendar draws the month for an empty range too
  await expect(frame.getByRole('group', { name: 'View' })).toBeVisible()
  await expect(frame.locator('main .mini'), 'the month for an empty range').toBeVisible()
  await expect(frame.locator('main .mini [data-day="2026-12-16"]'), 'today, with no count').toHaveAccessibleName('Wednesday, December 16, 2026')
  const [asked, seasons] = [windows.length, windows.seasons]
  world = week(3)
  await again.click()
  await expect(items(frame), 'asked again: the two out earlier today').toHaveCount(2, { timeout: 45_000 })
  expect(windows.length).toBeGreaterThan(asked)
  expect(windows.seasons, 'the season, which answered, is not asked again').toBe(seasons)
  await expect(frame.getByText('Some releases may be missing.')).toHaveCount(0)

  // releases and a partial answer: the line after them, with no Retry
  world = { ...week(3), schedule: 'fails' }
  frame = await open(page, { width: 584, height: 548, prefs: { ...SAVED, layout: 'rows', range: 'days' } })
  await expect(frame.locator('main .note [role="status"]')).toHaveText('Some releases may be missing.', { timeout: 45_000 })
  await expect(items(frame)).toHaveCount(3)
  expect(await frame.locator('main .note').evaluate(note => note.previousElementSibling?.matches('ol.ahead')), 'after the releases').toBe(true)
  await expect(frame.getByRole('button', { name: 'Retry' })).toHaveCount(0)
})

test('a range AniList refused in part reads on by itself once AniList\'s wait is over, asking only for the pages it missed', async ({ page, context }) => {
  await drawMontserrat(page)
  let world: World = { ...week(8), schedule: 'refuses', perPage: 4 }
  const windows = await serve(context, () => world)
  const frame = await open(page, { width: 584, height: 548, prefs: { ...SAVED, layout: 'rows', range: 'days' } })
  const line = frame.getByText('Some releases may be missing.')
  await expect(line).toBeVisible({ timeout: 45_000 })
  world = { ...world, schedule: 'answers' }
  await expect(line, 'no reload, no press').toHaveCount(0, { timeout: 30_000 })
  await expect(items(frame)).toHaveCount(10)
  const pages = windows.pages!
  expect([pages[0], pages.at(-1), pages.filter(number => number === 1).length], 'the first page once, the last at the end').toEqual([1, 3, 1])
  expect(new Set(pages.slice(1, -1)), 'in between, only the refused page').toEqual(new Set([2]))
})

test('a season listing AniList refused, with airings in the range, says some releases may be missing with Retry, never No releases alone', async ({ page, context }) => {
  await drawMontserrat(page)
  await serve(context, () => ({ ...week(3), season: 'refuses' }))
  const frame = await open(page, { width: 584, height: 548, prefs: { ...SAVED, layout: 'rows', range: 'days' } })
  await expect(frame.locator('main .empty .none')).toHaveText('No releases', { timeout: 45_000 })
  const note = frame.locator('main .empty .note')
  await expect(note.getByRole('status')).toHaveText('Some releases may be missing.')
  await expect(note.getByRole('button', { name: 'Retry', exact: true })).toBeVisible()
})

test('a season listing AniList never answered is asked again on Retry, and the whole schedule is not', async ({ page, context }) => {
  await drawMontserrat(page)
  let release = () => {}
  const waiting = new Promise<void>(resolve => { release = resolve })
  let holding = true
  const windows = await serve(context, () => week(3), { held: () => holding ? waiting : Promise.resolve() })
  try {
    const frame = await open(page, { width: 584, height: 548, prefs: { ...SAVED, layout: 'rows', range: 'days' } })
    // the season settles empty after the worker's 30 s, every source but AniList being cut off
    await expect(frame.locator('main .empty .none')).toHaveText('No releases', { timeout: 45_000 })
    const note = frame.locator('main .empty .note')
    await expect(note.getByRole('status')).toHaveText('Some releases may be missing.')
    const [asked, seasons] = [windows.length, windows.seasons]
    holding = false
    await note.getByRole('button', { name: 'Retry', exact: true }).click()
    await expect(items(frame), 'the two out earlier today and the three to come').toHaveCount(5, { timeout: 30_000 })
    await expect(frame.getByText('Some releases may be missing.')).toHaveCount(0)
    expect(windows.seasons, 'the season asked again').toBeGreaterThan(seasons)
    expect(windows.length, 'the schedule, read whole, not asked again').toBe(asked)
  } finally {
    release()
  }
})

/** Holds stub's own list on the frame's origin: it waits on its device lock for as long as the document lives. */
const held = (frame: Frame) => frame.evaluate(() => new Promise<void>(taken => {
  void navigator.locks.request('stub:tracker-device', () => {
    taken()
    return new Promise(() => {})
  })
}))

/** Makes stub's own list on the frame's origin a file this version cannot read. */
const unreadable = (frame: Frame) => frame.evaluate(async () => {
  const write = async (path: string, text: string) => {
    let folder = await navigator.storage.getDirectory()
    const names = path.split('/')
    for (const name of names.slice(0, -1)) folder = await folder.getDirectoryHandle(name, { create: true })
    const file = await (await folder.getFileHandle(names.at(-1)!, { create: true })).createWritable()
    await file.write(text)
    await file.close()
  }
  await write('tracking/v1/device.json', JSON.stringify({ id: 'spec-device', scope: 'device', uploaded: 0 }))
  await write('tracking/v1/devices/spec-device.json', JSON.stringify({ version: 2, entries: [] }))
})

test('a list still read after the wait says Trackers loading, never No releases with a line that some may be missing', async ({ page, context }) => {
  await drawMontserrat(page)
  await serve(context, () => week(3))
  const mine = { ...SAVED, layout: 'rows', statuses: ['LISTED'] }
  let frame = await open(page, { width: 2230, height: 546, prefs: mine, state: held })
  const status = frame.locator('main [role="status"]')
  await expect(status).toHaveText(['Loading'])
  // the season settles at about 31 s here, every source but AniList being cut off
  await expect(status, 'past the wait').toHaveText(['Trackers loading'], { timeout: 45_000 })
  expect(await frame.locator('main .empty').evaluate(block => block.contains(document.querySelector('main [role="status"]'))), 'in the middle of the list').toBe(true)
  await expect(frame.getByRole('button', { name: 'Retry' })).toHaveCount(0)

  frame = await open(page, { width: 2230, height: 546, prefs: { ...SAVED, layout: 'rows' }, state: held })
  await expect(frame.locator('main .note [role="status"]'), 'after the releases, with All').toHaveText(['Trackers loading'], { timeout: 45_000 })
  await expect(items(frame)).toHaveCount(5)
  await expect(frame.getByText('Some releases may be missing.')).toHaveCount(0)
})

test('a list that could not be read is named with Retry, where it said No releases with no word of it', async ({ page, context }) => {
  await drawMontserrat(page)
  const windows = await serve(context, () => week(3))
  const mine = { ...SAVED, layout: 'rows', statuses: ['LISTED'] }
  let frame = await open(page, { width: 2230, height: 546, prefs: mine, state: unreadable })
  await expect(frame.locator('main .empty .none')).toHaveText('No releases', { timeout: 45_000 })
  const note = frame.locator('main .empty .note')
  await expect(note.getByRole('status')).toHaveText(['Could not read the list on Stub'])
  const [asked, seasons] = [windows.length, windows.seasons]
  const drawn = await note.elementHandle()
  await note.getByRole('button', { name: 'Retry', exact: true }).click()
  // the lists are read afresh, so the calendar is drawn anew; this file stays one this version cannot read
  await expect.poll(() => drawn!.evaluate(element => element.isConnected), { timeout: 30_000 }).toBe(false)
  await expect(note.getByRole('status')).toHaveText(['Could not read the list on Stub'], { timeout: 45_000 })
  expect([windows.length, windows.seasons], 'nothing asked of AniList, which answered').toEqual([asked, seasons])

  frame = await open(page, { width: 2230, height: 546, prefs: { ...SAVED, layout: 'rows' }, state: unreadable })
  await expect(items(frame)).toHaveCount(5, { timeout: 30_000 })
  await expect(frame.locator('main .note [role="status"]'), 'after the releases, with All').toHaveText(['Could not read the list on Stub'], { timeout: 45_000 })
  await expect(frame.getByRole('button', { name: 'Retry' })).toHaveCount(0)
})

/** The colour on screen at a point of `page`, read from a screenshot of that one pixel. */
const pixel = async (page: Page, x: number, y: number) => {
  const png = await page.screenshot({ clip: { x: Math.round(x), y: Math.round(y), width: 1, height: 1 } })
  return page.evaluate(async bytes => {
    const bitmap = await createImageBitmap(new Blob([new Uint8Array(bytes)], { type: 'image/png' }))
    const canvas = new OffscreenCanvas(1, 1).getContext('2d')!
    canvas.drawImage(bitmap, 0, 0)
    const [r, g, b] = canvas.getImageData(0, 0, 1, 1).data
    return `rgb(${r}, ${g}, ${b})`
  }, [...png])
}

/**
 * What the widget draws: the scheme its script reads, its ink and today's colour, the grounds of html and body, a
 * scheme set on its root, and on screen the pixel 2 px in from the frame's top left corner, where the widget draws
 * nothing, so an opaque backing behind the frame shows there.
 */
const drawn = async (page: Page, frame: Frame) => {
  const box = (await page.locator('iframe').boundingBox())!
  return {
    ...await frame.evaluate(() => ({
      dark: matchMedia('(prefers-color-scheme: dark)').matches,
      ink: getComputedStyle(document.body).color,
      today: getComputedStyle(document.querySelector('main .day.today, main .when.today')!).color,
      ground: [document.documentElement, document.body].map(element => getComputedStyle(element).backgroundColor),
      own: document.documentElement.style.colorScheme,
    })),
    corner: await pixel(page, box.x + 2, box.y + 2),
  }
}

/** What the widget draws in a Home of `theme`: FKN's, on the tile. */
const drawnIn = (theme: Theme) => ({ dark: theme === 'dark', ...DRAWN[theme], ground: ['rgba(0, 0, 0, 0)', 'rgba(0, 0, 0, 0)'], own: '', corner: rgb(THEMES[theme].tile) })

/**
 * A Chromium on a computer set to `computer`, by Chrome's own setting. Chrome applies only the last --blink-settings,
 * so the flag repeats Playwright's own headless one (hover and pointer types) before the scheme.
 */
const computerSet = (launchOptions: LaunchOptions, computer: Theme) => chromium.launch({
  ...launchOptions,
  args: [...launchOptions.args ?? [], `--blink-settings=primaryHoverType=2,availableHoverTypes=2,primaryPointerType=4,availablePointerTypes=4,preferredColorScheme=${computer === 'dark' ? 0 : 1}`],
})

const homePage = async (browser: Browser, computer?: Theme) => {
  const context = await browser.newContext({ timezoneId: 'Europe/Paris', locale: 'en-US', colorScheme: computer ?? null })
  const page = await context.newPage()
  await drawMontserrat(page)
  return { context, page }
}

const TILES = [[2230, 546, SAVED], [358, 548, undefined], [584, 240, { ...SAVED, range: 'today' }]] as const

// The widget sets no scheme and paints no ground, so its frame takes Home's theme from the iframe element: today in
// Chrome and Firefox, and in Safari with FKN-2356, which also hands the frame FKN's colours.
for (const [theme, computer] of [['dark', 'light'], ['light', 'dark']] as const) {
  test(`a ${theme} Home on a computer set to ${computer}: Home's theme on its tile at 4.5 to 1, before and after FKN-2356`, async ({ launchOptions }) => {
    const browser = await computerSet(launchOptions, computer)
    try {
      const { context, page } = await homePage(browser)
      for (const fkn2356 of [false, true]) {
        await context.unrouteAll()
        await serve(context, () => week(8), { theme, fkn2356 })
        for (const [width, height, prefs] of TILES) {
          const where = `${width}x${height}${fkn2356 ? ' with FKN-2356' : ''}`
          const frame = await open(page, { width, height, prefs })
          await expect(frame.locator('main .item').first(), where).toBeVisible({ timeout: 45_000 })
          await expect.poll(() => drawn(page, frame), { message: where }).toEqual(drawnIn(theme))
          const lowest = await contrast(frame, THEMES[theme].tile)
          expect(lowest[0]!.ratio, `${where}: ${JSON.stringify(lowest.slice(0, 3))}`).toBeGreaterThanOrEqual(4.5)
        }
        await widgetFrame(page).getByRole('button', { name: 'Settings', exact: true }).click()
        expect((await contrast(widgetFrame(page), THEMES[theme].tile))[0]!.ratio, 'the settings').toBeGreaterThanOrEqual(4.5)
      }
    } finally {
      await browser.close()
    }
  })
}

test('a switch of Home\'s theme while the widget is open: its ink, today and the tile follow at once, with no reload', async ({ launchOptions }) => {
  const browser = await computerSet(launchOptions, 'light')
  try {
    const { context, page } = await homePage(browser)
    for (const fkn2356 of [false, true]) {
      await context.unrouteAll()
      await serve(context, () => week(8), { fkn2356 })
      await homeTheme(page, 'dark')
      const frame = await open(page, { width: 2230, height: 546, prefs: SAVED })
      await expect(frame.locator('main .item').first()).toBeVisible({ timeout: 45_000 })
      await expect.poll(() => drawn(page, frame)).toEqual(drawnIn('dark'))
      await frame.evaluate(() => { document.documentElement.dataset.opened = 'once' })
      for (const theme of ['light', 'dark', 'light'] as const) {
        await homeTheme(page, theme)
        await expect.poll(() => drawn(page, frame), { message: `to ${theme}${fkn2356 ? ' with FKN-2356' : ''}` }).toEqual(drawnIn(theme))
        expect((await contrast(frame, THEMES[theme].tile))[0]!.ratio, theme).toBeGreaterThanOrEqual(4.5)
      }
      expect(await frame.evaluate(() => document.documentElement.dataset.opened), 'the same document').toBe('once')
    }
  } finally {
    await browser.close()
  }
})

// WebKit gives a frame its scheme only from a keyword on the iframe element, and resolves a root of `light dark` by the
// computer, so before FKN-2356 a Safari frame follows the computer. Its colorScheme emulation stands for the computer's
// own setting (fkn-client's FKN-2356 probe, WebKit 26.5).
test('in WebKit with FKN-2356: Home\'s theme on a computer set the other way, and a switch while open', async () => {
  test.skip(!process.env.PW_WEBKIT_WS, 'no WebKit server (PW_WEBKIT_WS)')
  const browser = await webkit.connect(process.env.PW_WEBKIT_WS!)
  try {
    for (const [theme, computer] of [['dark', 'light'], ['light', 'dark']] as const) {
      const { context, page } = await homePage(browser, computer)
      await serve(context, () => week(8), { theme, fkn2356: true })
      for (const [width, height, prefs] of TILES) {
        const frame = await open(page, { width, height, prefs })
        await expect(frame.locator('main .item').first()).toBeVisible({ timeout: 45_000 })
        await expect.poll(() => drawn(page, frame), { message: `${theme} ${width}x${height}` }).toEqual(drawnIn(theme))
        expect((await contrast(frame, THEMES[theme].tile))[0]!.ratio).toBeGreaterThanOrEqual(4.5)
      }
      const other = theme === 'dark' ? 'light' : 'dark'
      await homeTheme(page, other)
      await expect.poll(() => drawn(page, widgetFrame(page)), { message: `switched to ${other}` }).toEqual(drawnIn(other))
      await context.close()
    }
  } finally {
    await browser.close()
  }
})

test('the settings keep every choice of 0.0.145, fit the smallest frame with Cancel, Reset and Save in reach, and tell a chosen chip by more than colour', async ({ page, context }) => {
  await drawMontserrat(page)
  const world: World = {
    titles: Array.from({ length: 8 }, (_, index) => `Calendar show ${index}`),
    airings: [...Array.from({ length: 8 }, (_, work) => ({ work, episode: 11, at: Date.UTC(2026, 11, 16 + work, 22, 30) })), { work: 0, episode: 12, at: Date.UTC(2026, 11, 24, 20) }],
    schedule: 'answers',
  }
  const windows = await serve(context, () => world)
  for (const text of [1, 1.25, 2]) {
    const opened = await open(page, { width: 246, height: 238, language: 'fr', text })
    await expect(items(opened)).toHaveCount(7, { timeout: 30_000 })
    await opened.getByRole('button', { name: 'Paramètres', exact: true }).click()
    // by keyboard, each of the three shows its whole ring, where the panel scrolls and so clips too
    await page.keyboard.press('Tab')
    await page.keyboard.press('Shift+Tab')
    for (const name of ['Annuler', 'Réinitialiser', 'Enregistrer']) {
      await expect(opened.getByRole('button', { name, exact: true })).toBeFocused()
      expect(await ring(opened), `${name}'s ring at ${text * 100}%`).toEqual({ visible: true, cut: [] })
      await page.keyboard.press('Tab')
    }
    for (const name of ['Annuler', 'Réinitialiser', 'Enregistrer']) {
      const button = opened.getByRole('button', { name, exact: true })
      await button.scrollIntoViewIfNeeded()
      await expect(button, `${name} at ${text * 100}%`).toBeInViewport({ ratio: 1 })
    }
    const custom = opened.getByRole('button', { name: 'Personnalisée', exact: true })
    await custom.scrollIntoViewIfNeeded()
    await custom.click()
    await expect.poll(() => fit(opened), { message: `settings at ${text * 100}%` }).toMatchObject({ sideways: [], cut: [], cutText: [], small: [] })
    const chip = (name: string) => opened.getByRole('button', { name, exact: true }).evaluate(button => {
      const mark = getComputedStyle(button, '::before')
      return { mark: mark.content !== 'none' && parseFloat(mark.width) > 0, weight: getComputedStyle(button).fontWeight }
    })
    expect([await chip('Anime'), await chip('Mangas')], 'a check mark and a heavier word').toEqual([{ mark: true, weight: '600' }, { mark: false, weight: '500' }])
  }

  const opened = await open(page, { width: 284, height: 548, language: 'fr' })
  const main = opened.getByRole('main', { name: 'Calendrier' })
  const button = (name: string) => main.getByRole('button', { name, exact: true })
  const settings = button('Paramètres')
  const save = button('Enregistrer')
  await expect(items(opened)).toHaveText(Array.from({ length: 7 }, (_, index) => `Calendar show ${index}`), { timeout: 30_000 })
  await expect(opened.locator('a, header, #stub-root')).toHaveCount(0)
  await expect(main.locator('.item .meta').first()).toHaveText('Épisode 11')
  await expect(main.locator('.item .when').first()).toHaveText('Aujourd’hui · 23:30')
  await expect(main.locator('.item .when').nth(1)).toHaveText('Demain · 23:30')
  await expect(main.locator('.item .when').nth(2)).toHaveText('ven. 18 déc. · 23:30')

  await settings.click()
  await button('Mangas').click()
  await button('Webtoons').click()
  await button('Anime').click()
  await button('En cours').click()
  await button('À lire').click()
  await expect(button('Tous')).toHaveAttribute('aria-pressed', 'false')
  await save.click()
  await expect(main.locator('.item')).toHaveCount(0)
  await expect(main.locator('.settings small')).toContainText('Mangas')
  await settings.click()
  await expect(button('À lire')).toHaveAttribute('aria-pressed', 'true')
  await expect(button('Webtoons')).toHaveAttribute('aria-pressed', 'true')
  await button('Réinitialiser').click()
  await expect(main.locator('.item')).toHaveCount(7)

  await settings.click()
  await button('À voir').click()
  await save.click()
  await expect(main.locator('.item'), 'an empty list never falls back to the public schedule').toHaveCount(0)
  await settings.click()
  await button('Tous').click()
  await button('Personnalisée').click()
  await main.getByLabel('Date de début').fill('2026-12-23')
  await main.getByLabel('Date de fin').fill('2026-12-22')
  await expect(save).toBeDisabled()
  await main.getByLabel('Date de fin').fill('2027-03-01')
  await expect(save).toBeDisabled()
  await main.getByLabel('Date de fin').fill('2026-12-24')
  await expect(save).toBeEnabled()
  await save.click()
  await expect(main.locator('.settings strong')).toHaveText('23 déc. - 24 déc.')
  await expect(items(opened)).toHaveText(['Calendar show 7', 'Calendar show 0'])
  await expect(main.locator('.item .meta')).toHaveText(['Épisode 11', 'Épisode 12'])
  expect(windows.at(-1)).toEqual([Date.UTC(2026, 11, 22, 23) / 1000 - 1, Date.UTC(2026, 11, 24, 23) / 1000])
  await settings.click()
  await button('Ce mois-ci').click()
  await page.keyboard.press('Escape')
  await expect(settings).toBeFocused()
  await expect(items(opened)).toHaveCount(2)
  await settings.click()
  await button('Ce mois-ci').click()
  await save.click()
  await expect(main.locator('.settings strong')).toHaveText('Ce mois-ci')
  await expect(items(opened)).toHaveCount(9)
  await expect(opened.locator('a, header, #stub-root')).toHaveCount(0)
})

const trackerRow = (frame: Frame, id: string) => frame.locator(`main .tracker[data-tracker="${id}"]`)
/** Opens the settings and their Trackers page with a press on each. */
const openTrackers = async (frame: Frame) => {
  await frame.getByRole('button', { name: 'Settings', exact: true }).click()
  await frame.getByRole('button', { name: 'Trackers', exact: true }).click()
  await expect(frame.getByRole('heading', { name: 'Trackers', level: 2 })).toBeVisible()
}
const TRACKER_NAMES = [['anilist', 'AniList'], ['mal', 'MyAnimeList'], ['simkl', 'Simkl'], ['trakt', 'Trakt']] as const

test('the settings end with Trackers, a page of the same panel: a keyboard opens it on Settings, and Escape or Settings goes back to Trackers with the draft kept', async ({ page, context }) => {
  await drawMontserrat(page)
  await serve(context, () => week(3))
  const frame = await open(page, { width: 584, height: 548, prefs: { ...SAVED, layout: 'rows', range: 'days' } })
  await expect(items(frame).first()).toBeVisible({ timeout: 30_000 })
  const settings = frame.getByRole('button', { name: 'Settings', exact: true })
  const editor = frame.locator('main .editor')
  const trackers = editor.getByRole('button', { name: 'Trackers', exact: true })
  await settings.focus()
  await page.keyboard.press('Enter')
  const cancel = frame.getByRole('button', { name: 'Cancel', exact: true })
  await expect(cancel).toBeFocused()
  await editor.getByRole('button', { name: 'Manga', exact: true }).click()
  await cancel.focus()
  const stops: string[] = []
  for (let step = 0; step < 30 && !await trackers.evaluate(button => button === document.activeElement); step++) {
    await page.keyboard.press('Tab')
    stops.push(await frame.evaluate(() => document.activeElement!.getAttribute('aria-label') ?? document.activeElement!.textContent!))
  }
  await expect(trackers, `Tab reaches Trackers: ${stops.join(', ')}`).toBeFocused()
  expect(stops.slice(0, 3), 'after the actions and the fields').toEqual(['Reset', 'Save', 'Rows'])
  expect(await editor.evaluate(panel => [...panel.querySelectorAll('button:not(:disabled), input, a[href]')].at(-1)!.textContent), 'the last stop').toBe('Trackers')
  // what the page itself could ask of another site is a picture, a tracker's icon; the calendar behind it goes on
  // reading its own releases, which a slow machine has not finished when the page opens
  const away: string[] = []
  page.on('request', request => { if (request.resourceType() === 'image' && new URL(request.url()).origin !== APP) away.push(request.url()) })
  await page.keyboard.press('Enter')
  const back = frame.getByRole('button', { name: 'Settings', exact: true })
  await expect(back, 'the page opens on its way back').toBeFocused()
  await expect(frame.getByRole('heading', { name: 'Trackers', level: 2 })).toBeVisible()
  await expect(frame.getByRole('list', { name: 'Trackers' }).locator('.name')).toHaveText(['AniList', 'MyAnimeList', 'Simkl', 'Trakt', 'Stub'])
  await expect(frame.locator('main .tracker .state')).toHaveText(['Not connected', 'Not connected', 'Not connected', 'Not connected', 'This device'], { timeout: 30_000 })
  await expect(editor.locator('a'), 'no control where Home opens no link').toHaveCount(0)
  expect(await ring(frame), 'its ring whole').toEqual({ visible: true, cut: [] })
  const marks = await editor.locator('.tracker img').evaluateAll(marks => marks.map(mark => mark.getAttribute('src')!.slice(0, 5)))
  expect([...new Set(marks)], 'marks drawn from data alone, Stub\'s among them').toEqual(['data:'])
  expect(away, 'no picture asked of another site because the page opened, a tracker\'s icon on its own site').toEqual([])
  await page.keyboard.press('Escape')
  await expect(trackers, 'Escape goes back to the settings, on Trackers').toBeFocused()
  await expect(editor.getByRole('button', { name: 'Manga', exact: true }), 'the draft kept').toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('Enter')
  await expect(back).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(trackers, 'Settings goes back too').toBeFocused()
  await page.keyboard.press('Escape')
  await expect(editor, 'from the settings, Escape closes them').toHaveCount(0)
  await expect(settings).toBeFocused()
  expect(await frame.evaluate(key => JSON.parse(localStorage.getItem(key)!).categories, KEY), 'the draft was never saved').toEqual(['ANIME'])
})

test('a calendar of manga alone: its Trackers page has a row only for the trackers that keep books, not Simkl nor Trakt', async ({ page, context }) => {
  await drawMontserrat(page)
  await serve(context, () => week(3))
  const frame = await open(page, { width: 584, height: 548, prefs: { ...SAVED, layout: 'rows', range: 'days', categories: ['MANGA'] } })
  await openTrackers(frame)
  await expect(frame.getByRole('list', { name: 'Trackers' }).locator('.name')).toHaveText(['AniList', 'MyAnimeList', 'Stub'])
  await expect(frame.locator('main .tracker .state')).toHaveText(['Not connected', 'Not connected', 'This device'], { timeout: 30_000 })
})

test('where Home opens a link, each tracker not connected has the app card\'s Sign in: a real link to its card in the app\'s Settings, in a new tab, named with the tracker, a Tab stop of 44 px, and no sign-in is called', async ({ page, context }) => {
  await drawMontserrat(page)
  await serve(context, () => week(3), { fkn: { opens: ['link'] } })
  const windows: string[] = []
  page.on('request', request => { if (/attach-window/.test(request.url())) windows.push(request.url()) })
  const frame = await open(page, { width: 584, height: 548, at: FKN_HOME, state: frame => frame.evaluate(() => {
    const opened: string[] = []
    Object.assign(window, { opened })
    window.open = (url?: string | URL) => { opened.push(String(url)); return null }
  }) })
  await openTrackers(frame)
  const links = frame.locator('main .tracker a')
  await expect(links).toHaveCount(4, { timeout: 30_000 })
  for (const [index, [id, name]] of TRACKER_NAMES.entries()) {
    const link = links.nth(index)
    await expect(link, name).toHaveAccessibleName(`Sign in ${name}`)
    await expect(link).toHaveAttribute('href', `/settings?source=${id}#sources`)
    await expect(link).toHaveAttribute('target', '_blank')
    expect(await link.evaluate(anchor => (anchor as HTMLAnchorElement).href), 'on the widget\'s own origin').toBe(`${APP}/settings?source=${id}#sources`)
  }
  await expect(trackerRow(frame, 'stub').locator('a'), 'Stub\'s row has none').toHaveCount(0)
  await expect.poll(() => fit(frame)).toMatchObject({ sideways: [], cut: [], cutText: [], small: [] })
  await frame.getByRole('button', { name: 'Settings', exact: true }).focus()
  for (const [index] of TRACKER_NAMES.entries()) {
    await page.keyboard.press('Tab')
    await expect(links.nth(index), 'Tab reaches each control in turn').toBeFocused()
    expect(await ring(frame)).toEqual({ visible: true, cut: [] })
  }
  for (const [index] of TRACKER_NAMES.entries()) await links.nth(index).click()
  expect(frame.url(), 'never the widget\'s own frame').toBe(`${APP}/`)
  await expect(frame.getByRole('heading', { name: 'Trackers', level: 2 })).toBeVisible()
  expect(await frame.evaluate(() => (window as unknown as { opened: string[] }).opened), 'no window opened').toEqual([])
  expect(windows, 'no sign-in window asked of FKN').toEqual([])
})

for (const opens of [undefined, ['window']] as const) {
  test(`where Home opens no link (opens ${JSON.stringify(opens)}), the Trackers page draws no control`, async ({ page, context }) => {
    await drawMontserrat(page)
    await serve(context, () => week(3), { fkn: { opens } })
    const frame = await open(page, { width: 584, height: 548, at: FKN_HOME })
    await openTrackers(frame)
    await expect(frame.locator('main .tracker .state')).toHaveText(['Not connected', 'Not connected', 'Not connected', 'Not connected', 'This device'], { timeout: 30_000 })
    // past FKN's answer and the backend's
    await frame.waitForTimeout(1500)
    await expect(frame.locator('main .editor a')).toHaveCount(0)
  })
}

test('Home draws available releases while tracker access waits, then asks again only on Retry in that tile', async ({ page, context }) => {
  const requests: string[][] = []
  const first = Promise.withResolvers<boolean>()
  await page.exposeFunction('specWebsiteCard', (reasons: string[]) => {
    requests.push(reasons)
    return first.promise
  })
  await serve(context, () => week(3), { fkn: { opens: ['link'] } })
  const frame = await open(page, {
    width: 584, height: 548, at: FKN_HOME,
    state: frame => frame.evaluate(() => localStorage.setItem('stub.sessions', '["anilist"]')),
  })
  await expect.poll(() => requests, { timeout: 20000 }).toEqual([['Read and update your lists']])
  await expect(frame.locator('main .event, main .item').first()).toBeVisible({ timeout: 30000 })
  first.resolve(false)
  await openTrackers(frame)
  const retry = trackerRow(frame, 'anilist').getByRole('button', { name: 'Retry AniList' })
  await expect(retry).toBeVisible()
  await frame.evaluate(() => window.dispatchEvent(new Event('focus')))
  expect(requests).toHaveLength(1)
  await retry.click()
  await expect.poll(() => requests).toEqual([['Read and update your lists'], ['Read and update your lists']])
  await expect(retry).toBeEnabled()
})

test('a fresh Calendar takes the Home permission after a refusal without changing the full app choice', async ({ page, context }) => {
  const requests: string[][] = []
  await page.exposeFunction('specWebsiteCard', (reasons: string[]) => {
    requests.push(reasons)
    return requests.length === 3
  })
  const saved = JSON.stringify({ started: true, deferred: ['anilist', 'cr'] })
  await serve(context, () => week(3), { fkn: { opens: ['link'] } })
  const frame = await open(page, {
    width: 584, height: 548, at: FKN_HOME,
    state: frame => frame.evaluate(record => {
      localStorage.setItem('stub.sessions', '["anilist"]')
      localStorage.setItem('stub.website-prompts', record)
    }, saved),
  })
  for (const count of [1, 2, 3]) {
    if (count > 1) {
      await frame.goto(`${APP}/`)
      await frame.addScriptTag({ type: 'module', url: `${APP}/build/widget-calendar.js` })
    }
    await expect.poll(() => requests.length).toBe(count)
    await openTrackers(frame)
    const row = trackerRow(frame, 'anilist')
    if (count < 3) {
      await expect(row.getByRole('button', { name: 'Retry AniList' })).toBeVisible()
      await expect(row.getByRole('link')).toHaveCount(0)
    } else {
      await expect(row).toBeVisible()
      await expect(row.getByRole('button', { name: 'Retry AniList' })).toHaveCount(0)
    }
    expect(await frame.evaluate(() => localStorage.getItem('stub.website-prompts'))).toBe(saved)
  }
  expect(requests).toEqual(Array(3).fill(['Read and update your lists']))
})

test('a tracker connected in the app while the Trackers page is open leaves Not connected, and comes back to it with its Sign in when disconnected, with no reload', async ({ page, context }) => {
  await drawMontserrat(page)
  await serve(context, () => week(3), { fkn: { opens: ['link'] } })
  const frame = await open(page, { width: 584, height: 548, at: FKN_HOME })
  await frame.evaluate(() => { document.documentElement.dataset.opened = 'once' })
  await openTrackers(frame)
  const anilist = trackerRow(frame, 'anilist')
  await expect(anilist.locator('.state')).toHaveText('Not connected', { timeout: 30_000 })
  await expect(anilist.getByRole('link', { name: 'Sign in AniList' })).toBeVisible()
  // the app, in another frame of Home on the widget's origin, as fkn.app/app frames it
  await page.evaluate(src => new Promise(loaded => {
    const app = Object.assign(document.createElement('iframe'), { name: 'app', src, onload: loaded })
    document.body.append(app)
  }), `${APP}/`)
  const app = page.frame({ name: 'app' })!
  await app.evaluate(() => localStorage.setItem('stub.sessions', JSON.stringify(['anilist'])))
  // read on a session FKN does not give here: signed out, offering the app card's Sign in, or loading, or not read,
  // offering none. No extension shows itself here, so this is the cloud's Sign in (as above); that the extension offers
  // none to a signed out row is the unit test's (tests/unit/widget-calendar-trackers.test.ts)
  const said = () => anilist.evaluate(row => `${row.querySelector('.state')!.textContent}: ${row.querySelector('a')?.textContent ?? 'none'}`)
  await expect.poll(said).toMatch(/^(Signed out: Sign in|Trackers loading: none|Could not read the list on AniList: none)$/)
  await expect(trackerRow(frame, 'mal').locator('.state')).toHaveText('Not connected')
  await app.evaluate(() => localStorage.setItem('stub.sessions', '[]'))
  await expect(anilist.locator('.state')).toHaveText('Not connected')
  await expect(anilist.getByRole('link', { name: 'Sign in AniList' })).toBeVisible()
  expect(await frame.evaluate(() => document.documentElement.dataset.opened), 'the same document').toBe('once')
})

test('My list with no tracker connected and nothing in Stub\'s list: No releases, Not connected and Trackers in Rows, Calendar and Month, opening the trackers on Settings; with a tracker connected, no Trackers', async ({ page, context }) => {
  test.setTimeout(400_000)
  await drawMontserrat(page)
  await serve(context, () => week(3))
  for (const layout of ['rows', 'calendar', 'month'] as const) {
    const frame = await open(page, { width: 2230, height: 546, prefs: { ...SAVED, layout, statuses: ['LISTED'], range: 'days' } })
    const block = frame.locator(layout === 'month' ? 'main .day-list' : 'main .empty')
    // the season settles at about 31 s here, every source but AniList being cut off
    await expect(block.getByRole('status'), layout).toHaveText(['No releases', 'Not connected'], { timeout: 45_000 })
    await block.getByRole('button', { name: 'Trackers', exact: true }).click()
    await expect(frame.getByRole('button', { name: 'Settings', exact: true }), `${layout}: the trackers, on their way back`).toBeFocused()
    await expect(frame.getByRole('heading', { name: 'Trackers', level: 2 })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(frame.locator('main .editor').getByRole('button', { name: 'Trackers', exact: true })).toBeFocused()
  }
  const frame = await open(page, {
    width: 2230, height: 546, prefs: { ...SAVED, layout: 'rows', statuses: ['LISTED'], range: 'days' },
    state: frame => frame.evaluate(() => localStorage.setItem('stub.sessions', JSON.stringify(['trakt']))),
  })
  await expect(frame.locator('main .empty .none'), 'a tracker connected, the range merely empty').toHaveText('No releases', { timeout: 60_000 })
  await expect(frame.getByText('Not connected', { exact: true })).toHaveCount(0)
  await expect(frame.getByRole('button', { name: 'Trackers', exact: true })).toHaveCount(0)
})

test('the Trackers page at every size: at 246 by 238 it scrolls in the panel with each control under its name at 100, 150 and 200 percent text, wide its rows flow in columns, nothing sideways or cut', async ({ page, context }) => {
  test.setTimeout(300_000)
  await drawMontserrat(page)
  await serve(context, () => week(3), { fkn: { opens: ['link'] } })
  for (const [width, height, text] of [[246, 238, 1], [246, 238, 1.5], [246, 238, 2], [358, 548, 1.25], [584, 548, 1], [2230, 546, 1], [3526, 1162, 2]] as const) {
    const where = `${width}x${height} at ${text * 100}%`
    const frame = await open(page, { width, height, text, at: FKN_HOME })
    await openTrackers(frame)
    const back = frame.getByRole('button', { name: 'Settings', exact: true })
    await expect(back, `${where}: the page opens at its top, where the way back is`).toBeInViewport({ ratio: 1 })
    await expect(frame.locator('main .tracker a'), where).toHaveCount(4, { timeout: 30_000 })
    await expect.poll(() => fit(frame), { message: where }).toMatchObject({ sideways: [], cut: [], cutText: [], small: [] })
    const drawn = await frame.evaluate(() => {
      const box = (selector: string) => document.querySelector(selector)!.getBoundingClientRect()
      // the page's rows scroll, or in a frame too short for both the whole panel does
      const scrolls = ['main .editor .fields', 'main .editor'].some(selector => {
        const box = document.querySelector(selector)!
        return box.scrollHeight > box.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(box).overflowY)
      })
      const tops = [...document.querySelectorAll('main .tracker')].map(row => Math.round(row.getBoundingClientRect().top))
      return { under: box('main .tracker[data-tracker="anilist"] a').top >= box('main .tracker[data-tracker="anilist"] .name').bottom, scrolls, columns: new Set(tops).size < tops.length }
    })
    if (width === 246) expect(drawn, where).toEqual({ under: true, scrolls: true, columns: false })
    if (width === 2230) expect(drawn, where).toEqual({ under: false, scrolls: false, columns: true })
    await back.click()
    await expect(frame.locator('main .to-page'), `${where}: back on Trackers, in view`).toBeInViewport({ ratio: 1 })
  }
})

test('the Trackers page right to left in Arabic: its chevrons turn, the names stand apart, nothing sideways', async ({ page, context }) => {
  await drawMontserrat(page)
  await serve(context, () => week(3), { fkn: { opens: ['link'] } })
  const frame = await open(page, { width: 584, height: 548, language: 'ar', at: FKN_HOME })
  await expect(frame.locator('html')).toHaveAttribute('dir', 'rtl')
  await frame.locator('main .settings').click()
  const to = frame.locator('main .to-page')
  expect(await to.locator('svg').evaluate(icon => getComputedStyle(icon).transform), 'Trackers points left').toBe('matrix(-1, 0, 0, 1, 0, 0)')
  await to.click()
  expect(await frame.locator('main .back svg').evaluate(icon => getComputedStyle(icon).transform), 'the way back points right').toBe('matrix(-1, 0, 0, 1, 0, 0)')
  await expect(frame.locator('main .tracker a')).toHaveCount(4, { timeout: 30_000 })
  expect(await frame.locator('main .tracker .name').evaluateAll(names => names.map(name => name.tagName))).toEqual(Array(5).fill('BDI'))
  const [back, heading] = await Promise.all([frame.locator('main .back').boundingBox(), frame.locator('main .page-head h2').boundingBox()])
  expect(back!.x + back!.width, 'the way back at the right').toBeGreaterThan(heading!.x + heading!.width - 2)
  await expect.poll(() => fit(frame)).toMatchObject({ sideways: [], cut: [], cutText: [], small: [] })
})

for (const [theme, computer] of [['dark', 'light'], ['light', 'dark']] as const) {
  test(`the Trackers page in a ${theme} Home on a computer set to ${computer}: every text 4.5 to 1, its controls among them`, async ({ launchOptions }) => {
    const browser = await computerSet(launchOptions, computer)
    try {
      const { context, page } = await homePage(browser)
      await serve(context, () => week(3), { theme, fkn: { opens: ['link'] } })
      const frame = await open(page, { width: 584, height: 548, at: FKN_HOME })
      await openTrackers(frame)
      await expect(frame.locator('main .tracker a')).toHaveCount(4, { timeout: 30_000 })
      await expect(frame.locator('main .tracker .state').last()).toHaveText('This device', { timeout: 30_000 })
      const lowest = await contrast(frame, THEMES[theme].tile)
      expect(lowest[0]!.ratio, JSON.stringify(lowest.slice(0, 3))).toBeGreaterThanOrEqual(4.5)
      expect(lowest.map(({ text }) => text), 'the controls measured').toContain('Sign in')
    } finally {
      await browser.close()
    }
  })
}

test('Calendar lays out this week across the Home tile, even when the locale starts its weeks on Sunday', async ({ page, context }) => {
  await drawMontserrat(page)
  const windows = await serve(context, () => week(8), { theme: 'dark' })
  const prefs = { ...SAVED, range: 'week' }
  const frame = await open(page, { width: 2224, height: 344, prefs })
  const grid = frame.locator('main .mini .month-grid')
  const days = grid.locator('[data-day]')
  const list = frame.locator('main .list')
  await expect(days).toHaveCount(7)
  await expect(grid.getByRole('row')).toHaveCount(1)
  await expect(days.first()).toHaveAttribute('data-day', '2026-12-14')
  await expect(days.last()).toHaveAttribute('data-day', '2026-12-20')
  await expect(grid.locator('.weekday').first()).toHaveText('Monday')
  await expect(items(frame).first()).toBeVisible({ timeout: 30_000 })
  const asked = windows.length
  const geometry = async () => {
    const g = (await grid.boundingBox())!
    const l = (await list.boundingBox())!
    return g.width >= l.width - 1 && g.y + g.height <= l.y + 1 && l.height >= 65
  }
  await expect.poll(geometry).toBe(true)
  await resize(page, 584, 240)
  await expect.poll(() => frame.evaluate(() => {
    const list = document.querySelector('main .list')!.getBoundingClientRect()
    const next = document.querySelector('main .ahead .item')!.getBoundingClientRect()
    return next.top >= list.top - 1 && next.bottom <= list.bottom + 1
  }), 'even with the current time above it, the next release fits').toBe(true)
  const today = grid.locator('[aria-current="date"]')
  await today.focus()
  await page.keyboard.press('End')
  await expect(days.last()).toBeFocused()
  await page.keyboard.press('Home')
  await expect(days.first()).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(days.first()).toHaveAttribute('aria-selected', 'true')
  for (const [width, height] of [[884, 548], [584, 240], [358, 548], [324, 340], [2224, 344]] as const) {
    await resize(page, width, height)
    await expect.poll(geometry, { message: width + 'x' + height }).toBe(true)
    await expect.poll(() => fit(frame)).toMatchObject({ sideways: [], cut: [], cutText: [], small: [] })
    await expect(days.first()).toHaveAttribute('aria-selected', 'true')
  }
  expect(windows.length).toBe(asked)
  await resize(page, 284, 240)
  await expect(grid).toHaveCount(0)
  await expect(list).toBeVisible()
  await resize(page, 2224, 344)
  await expect(days).toHaveCount(7)
  expect(await frame.evaluate(key => JSON.parse(localStorage.getItem(key)!), KEY)).toEqual(prefs)
})

test('a wide, empty My list keeps its message below the dates and a narrow RTL week keeps all seven days', async ({ page, context }) => {
  await drawMontserrat(page)
  await serve(context, () => week(3), { theme: 'dark' })
  const prefs = { ...SAVED, range: 'week', statuses: ['LISTED'] }
  const frame = await open(page, { width: 2224, height: 344, prefs,
    state: frame => frame.evaluate(() => localStorage.setItem('stub.sessions', '["trakt"]')) })
  await expect(frame.locator('.empty .none')).toHaveText('No releases', { timeout: 60_000 })
  const box = (await frame.locator('.empty .none').boundingBox())!
  const grid = (await frame.locator('.mini .month-grid').boundingBox())!
  expect(box.y).toBeGreaterThanOrEqual(grid.y + grid.height)
  expect(Math.abs(box.x + box.width / 2 - (grid.x + grid.width / 2))).toBeLessThan(12)
  const rtl = await open(page, { width: 680, height: 570, prefs, language: 'ar', text: 2 })
  const days = rtl.locator('.mini .day[data-day]')
  await expect(days).toHaveCount(7)
  expect((await days.first().boundingBox())!.x).toBeGreaterThan((await days.last().boundingBox())!.x)
  await days.first().focus()
  await page.keyboard.press('ArrowLeft')
  await expect(days.nth(1)).toBeFocused()
  await expect.poll(() => fit(rtl)).toMatchObject({ sideways: [], cut: [], cutText: [], small: [] })
})
