// Where the page's scroll goes after a navigation, and the home rows' sideways scroll.
//
// A single page app moves nothing on its own: wouter swaps the route component and the document
// keeps whatever scroll it had, so "Current season" clicked 1,200px down the home page opened the
// season listing 1,200px down, and nothing in this app ever reset it (2026-09-08). This is the rule,
// kept pure so every navigation in the app can be tabled against it in tests/unit/router; the
// component that applies it is components/scroll-reset.tsx.

import { previewFromHere, type Over } from './page-under'

/** How the document reached its current url. Back and forward are `pop`. */
export type NavigationKind = 'push' | 'replace' | 'pop'

export type Place = {
  pathname: string
  search: string
  /** The page a preview was opened over, if any. See `pageOver` in ./page-under.ts. */
  over?: Over
}

export type Navigation = {
  from: Place
  to: Place
  kind: NavigationKind
  /** The link itself asked for the top, whatever the rule would say: see `askForTop`. */
  asked?: boolean
}

/**
 * `/` and `/media/...` are ONE page. The media route renders the home page with a modal over it (a
 * fixed overlay that locks the body and scrolls inside itself), so opening a card, closing it, or
 * a canonical uri replacing the one in the address bar has to leave the home page exactly where it
 * was: it is still there under the modal, and it is what the person comes back to. A modal opened
 * from a search, the calendar or My list is drawn over that page instead, see `Place.over`.
 */
export const isHomeFamily = (pathname: string): boolean =>
  pathname === '/' || pathname === '/media' || pathname.startsWith('/media/')

const isTitle = (pathname: string) => pathname.startsWith('/title/')

const address = ({ pathname, search }: Place) => `${pathname}${search}`

/**
 * Whether a navigation resets the page to the top.
 *
 * - Back and forward are the browser's. It restores the position the entry had, and a reset on top
 *   of that would send every back button to the top of a page the person had already read.
 * - Anything within the home family stays: the modal rides over the page, see `isHomeFamily`. So
 *   does a modal opened over a search, the calendar or My list, and closing it returns to where that page
 *   was, see `returnTop`.
 * - A replace is the url as state (the search filters, the calendar's week, the header's typing, a
 *   canonical media uri) rather than the person going somewhere, so it resets only when it changes
 *   the page. The title page growing its address as sources merge is the same page.
 * - Everything else is somebody going somewhere, and a page somebody asked for starts at the top.
 *   That includes the same page again: the next episode or another source from the watch page.
 */
export const resetsScroll = ({ from, to, kind, asked = false }: Navigation): boolean => {
  if (asked) return true
  if (kind === 'pop') return false
  if (isHomeFamily(from.pathname) && isHomeFamily(to.pathname)) return false
  if (to.over?.under === address(from) || from.over?.under === address(to)) return false
  if (kind === 'replace') return from.pathname !== to.pathname && !(isTitle(from.pathname) && isTitle(to.pathname))
  return true
}

const shown = new Map<string, () => number>()

/**
 * Where the home row `row` was when the viewer left the history entry the page shows, as `keepRows` kept it, or the
 * place of anything else kept the same way under its name: the reader's, the window's (`WINDOW`) and a preview's own
 * (`PREVIEW`). Undefined on an entry never left, so a page somebody asked for starts each row at its first card.
 */
export const rowLeft = (row: string): number | undefined =>
  (globalThis.navigation?.currentEntry?.getState() as { rows?: Record<string, number> } | undefined)?.rows?.[row]

/** The names the window's scroll, and a book's preview's own, are kept under on each entry, beside the rows'. */
export const WINDOW = 'window'
export const PREVIEW = 'preview'

/**
 * Lets `keepRows` read a home row's place, or another's (`rowLeft`), while it is drawn. Returns the function that ends
 * that, for its unmount.
 */
export const showRow = (row: string, left: () => number) => {
  shown.set(row, left)
  return () => { shown.delete(row) }
}

const page = () => document.scrollingElement

const heightOf = (name: string) => `${name} height`

/**
 * Lets `keepRows` keep where `box`, the page unless given, is scrolled under `name`, and how tall it is, for `holdAt`.
 * Returns the function that ends that, for its unmount.
 */
export const showBox = (name: string, box: () => Element | null | undefined = page) => {
  const ends = [showRow(name, () => box()?.scrollTop ?? 0), showRow(heightOf(name), () => box()?.scrollHeight ?? 0)]
  return () => { for (const end of ends) end() }
}

/**
 * Keeps `at` as where `row` was on the entry the page shows, beside the places kept there already, so a page drawn on
 * that entry, or on the one a replace puts in its place (`carryRows`), opens it there (`rowLeft`).
 */
export const keepRow = (row: string, at: number) => {
  const rows = (globalThis.navigation?.currentEntry?.getState() as { rows?: Record<string, number> } | undefined)?.rows
  globalThis.navigation?.updateCurrentEntry({ state: { rows: { ...rows, [row]: at } } })
}

let replacing: unknown

/**
 * For the Navigation API's `navigate` event, which fires while the entry being left is still the current one: keeps
 * the drawn rows' places in it. History holds them per entry, through a reload too, so Back draws every row where that
 * page had it. A replace leaves no entry: it keeps the places already kept, for `carryRows` to hand to the new entry.
 */
export const keepRows = (event?: { navigationType?: string, destination?: { url: string | null, sameDocument: boolean } }) => {
  if (event?.navigationType === 'replace') {
    replacing = navigation.currentEntry?.getState()
    return
  }
  const rows = Object.fromEntries([...shown].map(([row, left]) => [row, left()]))
  const preview = event?.navigationType === 'push' && event.destination?.sameDocument && event.destination.url
    ? previewFromHere(event.destination.url) : undefined
  navigation.updateCurrentEntry({ state: preview ? { rows, preview } : { rows } })
}

/**
 * For `currententrychange`. A replace starts an entry with no state in every engine, and a preview's address grows by
 * replace right after Back reaches it, before the home rows under it have their cards: without this, they drew at
 * their first cards (measured on production 2026-11-11).
 */
export const carryRows = (event: { navigationType?: string | null }) => {
  if (event.navigationType !== 'replace' || replacing === undefined) return
  navigation.updateCurrentEntry({ state: replacing })
  replacing = undefined
}

/**
 * Where closing a modal puts the page it was drawn over: where that page was when the modal
 * opened. The page may have been drawn again under the modal since (Back from a title or watch
 * page, a reload), and the browser's own restore stops short while its results load. Undefined for
 * every other navigation. Back from a reloaded list preview can have a browser position of zero,
 * even while the preview's entry still knows the place it was opened from.
 */
export const returnTop = ({ from, to, kind }: Navigation): number | undefined =>
  (kind !== 'pop' || to.pathname === '/list') && from.over?.under === address(to) ? from.over.top : undefined

/**
 * Whether the navigation is Back from the reader, which holds the page it returns to where it was left (`WINDOW`), and
 * a preview over it at its own place (`PREVIEW`), once drawn again. The browser's own restore lands short of a page
 * still drawing, a book's page asks its chapters again when it comes back, and a preview opens again at its top. Every
 * other navigation keeps the browser's.
 */
export const backFromReader = ({ from, to, kind }: Navigation): boolean =>
  kind === 'pop' && from.pathname.startsWith('/read/') && !to.pathname.startsWith('/read/')

const TAKEOVER_EVENTS = ['wheel', 'touchstart', 'keydown', 'pointerdown'] as const

/** How long a page is held while it draws again, at most. */
const HOLD_MS = 5_000

/**
 * Jumped, never glided. `instant` rather than `auto`, because `auto` defers to whatever
 * `scroll-behavior` a stylesheet sets and would animate the reset across the whole of the old page.
 */
const jumpTo = (top: number) => { window.scrollTo({ top, left: 0, behavior: 'instant' }) }

/** The top of the page, for a link that goes there itself. */
export const scrollToTop = () => { jumpTo(0) }

/**
 * Puts `box`, the page unless given, where `showBox` kept it under `name` on the entry the page shows, on each frame
 * until it is there and as tall as it was then, the viewer scrolls themselves, or HOLD_MS pass, whichever comes first; a
 * frame with no box yet waits for it. Nothing for a box kept at its top, or never kept. Its place alone is not enough:
 * at 390 px a book's page reached it once its details drew, its chapter list drew above the screen 34 ms later, and
 * Chromium's scroll anchoring moved the window down by the list's 1,311 px (measured in the rig, 2026-12-11).
 */
export const holdAt = (name: string, box: () => Element | null | undefined = page) => {
  const top = rowLeft(name)
  if (!top) return
  const height = rowLeft(heightOf(name)) ?? 0
  const until = Date.now() + HOLD_MS
  let frame = 0
  const stop = () => {
    cancelAnimationFrame(frame)
    for (const event of TAKEOVER_EVENTS) removeEventListener(event, stop)
  }
  const step = () => {
    const element = box()
    element?.scrollTo({ top, behavior: 'instant' })
    if ((element && element.scrollTop >= top - 1 && element.scrollHeight >= height) || Date.now() > until) stop()
    else frame = requestAnimationFrame(step)
  }
  for (const event of TAKEOVER_EVENTS) addEventListener(event, stop, { passive: true })
  frame = requestAnimationFrame(step)
}

let frame = 0

/**
 * Reset, to `top` when given, on the NEXT frame rather than now, because two things follow the
 * navigation and both have to come first. The re-render, so the new page is not painted at the old
 * position and then jumped. And a modal the old page had, whose unlock on unmount restores the
 * position it captured when it locked (floating-ui does this on iOS); a reset before that unlock is
 * undone by it, and nothing on a desktop shows it.
 */
export const scheduleReset = (top = 0) => {
  cancelReset()
  frame = requestAnimationFrame(() => { frame = 0; jumpTo(top) })
}

/**
 * Drop a reset that has not run yet, because something else has just decided where this page belongs.
 *
 * The watch party is the caller. A follower placed where the host is arrives through a navigation,
 * and the reset that navigation scheduled would fire a frame later and undo the placement. The
 * placement is the more specific instruction, so it wins. Safe to call when nothing is pending.
 */
export const cancelReset = () => { cancelAnimationFrame(frame); frame = 0 }

/** Whether a reset is waiting for its frame. For tests, and for anyone who has to reason about order. */
export const resetPending = () => frame !== 0

let wanted = false

/**
 * For a link whose destination the rule would leave alone: the wordmark. Home is where the person
 * already is, or the page under the modal they have open, and the rule keeps both; clicking the
 * wordmark means "home, from the top". Consumed by the very next navigation, whatever it decides,
 * and only by it: a modifier click that opens a new tab never reaches the link's handler, so it
 * cannot leave a request behind.
 */
export const askForTop = () => { wanted = true }

/** Read and clear the request, once, by whoever handles the navigation. */
export const takeAskedTop = (): boolean => {
  const asked = wanted
  wanted = false
  return asked
}
