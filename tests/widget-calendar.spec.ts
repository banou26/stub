import type { Browser, BrowserContext, Frame, LaunchOptions, Page, Route } from '@playwright/test'

import { chromium, expect, test, webkit } from '@playwright/test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { build } from 'vite-plus'

import { drawMontserrat } from './montserrat'

// APP-1743 and APP-1744 (the Home calendar looked bad on the dark theme, silly with few releases, and scrolled
// sideways in a narrow tile): the package's own widget-calendar.js, built as npm ships it, in a stand-in of FKN Home
// whose tile it must sit on. AniList answers from here, on the wire; nothing else is reached.

const ROOT = join(import.meta.dirname, '..')
const HOME = 'https://home.example.test'
const APP = 'https://calendar.example.test'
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
 * `season: 'refuses'`, AniList refuses the season's listing, asking to wait no time.
 */
type World = { titles: string[], airings: Airing[], schedule: 'answers' | 'fails' | 'refuses', perPage?: number, season?: 'refuses' }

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

// No colorScheme emulation: in Chromium it decides a framed page's scheme, where a person's frame takes it from the
// iframe element (Chromium 151, 2026-12-18). Home's theme is the stand-in's, and the computer's is a launch flag.
test.use({ timezoneId: 'Europe/Paris', colorScheme: null })
test.describe.configure({ timeout: 240_000 })

test.beforeAll(async () => {
  test.setTimeout(240_000)
  // Keep the package's actual entry graph. The test relay's dynamic import of @fkn/lib pulls in the app entry in a
  // multi-entry build. Intercept AniList on the wire instead.
  dir = mkdtempSync(join(tmpdir(), 'stub-widget-calendar-'))
  await build({ configFile: join(ROOT, 'vite.lib.config.ts'), root: ROOT, logLevel: 'error', build: { outDir: dir } })
})

test.afterAll(() => {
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
const sandbox = (fkn2356: boolean) => `<!doctype html><style>html, body { margin: 0; height: 100%; color-scheme: light dark; background: light-dark(#f3f4f6, #141619); color: light-dark(#15181c, #eceef1); font: 500 15px/1.4 system-ui, sans-serif; }</style>${fkn2356 ? `<style>
  html, body { background: transparent; }
  @media (prefers-color-scheme: dark) { html, body { color-scheme: dark; } }
  @media (prefers-color-scheme: light) { html, body { color-scheme: light; } }
  html { --fkn-surface: light-dark(#e4e7eb, #23272c); --fkn-ink: light-dark(#15181c, #eceef1); --fkn-ink-dim: light-dark(#4c5461, #a8afb9); --fkn-border: light-dark(#dcdfe4, #2a2e34); --fkn-focus: light-dark(#2a5cab, #7fb0f0); }
</style>` : ''}<body></body>`

/**
 * Answers AniList from `world()`, counting each schedule window asked (and, in `windows.pages`, each page of it, in
 * `windows.seasons`, each ask of the season's listing), and holds the season while `held()`. Home opens in `theme`, and
 * the frame's page is FKN's sandbox page as it is, or with `fkn2356` as FKN-2356 makes it.
 */
const serve = async (context: BrowserContext, world: () => World, { theme = 'dark', fkn2356 = false, held }: {
  theme?: Theme, fkn2356?: boolean, held?: () => Promise<void>,
} = {}) => {
  const windows: number[][] & { pages?: number[], seasons: number } = Object.assign([], { seasons: 0 })
  const pages: number[] = windows.pages = []
  const anilist = async (route: Route) => {
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type, accept', 'access-control-allow-methods': 'POST, OPTIONS' }
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers, body: '' })
    const { variables } = route.request().postDataJSON() as { variables: { season?: string, seasonYear?: number, page?: number, start?: number, end?: number } }
    const { titles, airings, schedule, perPage = Infinity, season } = world()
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
      const next = airings.find(airing => airing.work === work && airing.at > NOW)
      return {
        id: 990_001 + work, type: 'ANIME', format: 'TV', status: 'RELEASING', episodes: 24, isAdult: false, popularity: 100_000 - work,
        title: { english: title }, season: variables.season, seasonYear: variables.seasonYear,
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
    if (origin !== APP) return route.abort()
    if (pathname === '/') return route.fulfill({ contentType: 'text/html', body: sandbox(fkn2356) })
    if (pathname.startsWith('/build/')) return route.fulfill({ path: join(dir, pathname.slice('/build/'.length)) })
    return route.abort()
  })
  return windows
}

/**
 * Opens Home with the widget's frame `width` by `height`, its saved settings, language and text size, makes `state` in
 * the frame's document, and loads the widget.
 */
const open = async (page: Page, { width, height, prefs, language, text = 1, state }: {
  width: number, height: number, prefs?: object, language?: string, text?: number, state?: (frame: Frame) => Promise<unknown>,
}) => {
  await page.setViewportSize({ width: Math.max(1280, width + 64), height: Math.max(720, height + 64) })
  if (page.url() !== `${HOME}/`) {
    await page.clock.setFixedTime(NOW)
    await page.goto(HOME)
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
  await expect(frame.locator('main .bar, main .editor')).toBeVisible({ timeout: 30_000 })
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
 * shortening on purpose: an LTR title clamped in an RTL page reads wider than its box by its hidden rest); pressable
 * controls under 44 by 44 px; whether the list is at the line at the time now, and the next release in its view.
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
  const texts = all.filter(element => [...element.childNodes].some(node => node.nodeType === Node.TEXT_NODE && node.textContent!.trim()))
  const said = (element: Element) => `${name(element)} "${(element.getAttribute('aria-label') ?? element.textContent ?? '').trim().slice(0, 30)}"`
  const cutText = [
    ...texts.filter(cutBy).map(element => `${said(element)} by ${cutBy(element)}`),
    ...texts.filter(element => {
      const style = getComputedStyle(element)
      return /hidden|clip/.test(style.overflowX) && style.textOverflow !== 'ellipsis' && style.webkitLineClamp === 'none' && element.scrollWidth > element.clientWidth + 1
    }).map(element => `${said(element)} inside itself, ${element.scrollWidth} px in ${element.clientWidth}`),
  ]
  const controls = [...document.querySelectorAll<HTMLButtonElement | HTMLInputElement>('main button, main input')].filter(shown)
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
const widgetFrame = (page: Page) => page.frame({ name: 'calendar' })!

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
  await expect(day('2026-11-30'), 'a day outside the month').toBeDisabled()
  await expect(day('2026-12-30'), 'no release that day').toHaveAccessibleName('Wednesday, December 30, 2026')
  await expect(day('2026-12-18')).toHaveAccessibleName(/^\d+ releases, Friday, December 18$/)
  await expect(frame.getByRole('group', { name: 'Calendar', exact: true }).getByRole('button'), 'the month\'s days, in a group').toHaveCount(35)
  expect(await month.locator('button[tabindex="0"]').count(), 'one Tab stop').toBe(1)
  expect(await frame.evaluate(() => getComputedStyle(document.querySelector('main .mini')!).getPropertyValue('direction')), 'left to right').toBe('ltr')
  const [monthBox, listBox] = await Promise.all([month.boundingBox(), frame.locator('main .list').boundingBox()])
  expect(monthBox!.x, 'at the start side of the list').toBeLessThan(listBox!.x)

  await frame.getByRole('button', { name: 'Settings', exact: true }).focus()
  for (const _ of [0, 1, 2]) await page.keyboard.press('Tab')
  await expect(day('2026-12-16'), 'Tab reaches the month at today').toBeFocused()
  const moves = [['ArrowRight', '17'], ['ArrowDown', '24'], ['Home', '21'], ['End', '27'], ['ArrowUp', '20'], ['ArrowLeft', '19']] as const
  for (const [key, date] of moves) {
    await page.keyboard.press(key)
    await expect(day(`2026-12-${date}`), key).toBeFocused()
  }
  await page.keyboard.press('Enter')
  await expect.poll(() => frame.locator('main .list').evaluate(list => {
    const first = [...list.querySelectorAll<HTMLElement>('.releases [data-day]')].find(item => item.dataset.day! >= '2026-12-19')!
    return [first.dataset.day, Math.abs(Math.round(first.getBoundingClientRect().top - list.getBoundingClientRect().top))]
  }), 'Enter brings the list to the day').toEqual(['2026-12-19', 0])
  await page.keyboard.press('Tab')
  await expect(frame.getByRole('region', { name: /^This month\s*Anime · All$/ }), 'the next Tab stop is the list, named by its range, which scrolls by keys').toBeFocused()
  await page.keyboard.press('Shift+Tab')
  await expect(day('2026-12-19'), 'back on the day last chosen').toBeFocused()

  // where the month cannot fit, neither does the choice: the bar and the settings both leave it out, and it stays saved
  for (const [width, height] of [[584, 548], [884, 240]] as const) {
    await resize(page, width, height)
    await expect(month, `${width}x${height}`).toHaveCount(0)
    await expect(frame.getByRole('group', { name: 'View' })).toHaveCount(0)
    await frame.getByRole('button', { name: 'Settings', exact: true }).click()
    await expect(frame.locator('main .editor')).toBeVisible()
    await expect(frame.locator('main .editor legend')).toHaveText(['Category', 'Status', 'Date range'])
    await page.keyboard.press('Escape')
  }
  expect(JSON.parse((await frame.evaluate(key => localStorage.getItem(key), KEY))!)).toEqual(SAVED)
  await resize(page, 884, 548)
  await expect(frame.getByRole('group', { name: 'View' })).toBeVisible()
  const asked = windows.length
  await frame.getByRole('button', { name: 'Settings', exact: true }).click()
  await expect(frame.locator('main .editor legend')).toHaveText(['Category', 'Status', 'Date range', 'View'])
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
