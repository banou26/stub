import type { BaseLocationHook, BaseSearchHook } from 'wouter'

import { navigate, useLocationProperty, usePathname, useSearch } from 'wouter/use-browser-location'

const isPreview = (pathname: string) => pathname === '/media' || pathname.startsWith('/media/')

/**
 * The page a preview was opened from, a search, the calendar, My list or a reading homepage,
 * and where that page was scrolled to, as the preview's history entry keeps them. The page is drawn under the preview,
 * so Back, Forward and a reload draw it again, and closing the preview returns to that place in it.
 */
export type Over = { under: string, top: number }

/** The page under a preview's entry. Undefined everywhere else, and for a preview opened from any other page, which is drawn over the home page. */
export const pageOver = (pathname: string, state: unknown): Over | undefined => {
  const over = isPreview(pathname) ? state as Partial<Over> | null : undefined
  return typeof over?.under === 'string' && typeof over.top === 'number' ? { under: over.under, top: over.top } : undefined
}

// each keeps what it shows in its address, so the address is all it needs to be drawn again
const UNDER = ['/search', '/calendar', '/list', '/manga', '/webtoons']

const drawnOver = (): Over | undefined =>
  pageOver(location.pathname, history.state)
  ?? (UNDER.includes(location.pathname) ? { under: `${location.pathname}${location.search}`, top: scrollY } : undefined)

/** A reload can start on a short preview URL just as the worker replaces it with more IDs.
 * Chromium then opens the short URL with an empty history.state. The entry the viewer left
 * still has its scroll positions, so keep the exact destination alongside them. */
export const previewFromHere = (url: string) => {
  const path = new URL(url, location.href).pathname
  const over = isPreview(path) && drawnOver()
  return over ? { path, over } : undefined
}

/** Only recover the same in-app preview on reload. Direct links keep their usual background. */
export const restoreReloadedPreview = () => {
  const nav = globalThis.navigation
  if (history.state != null || !isPreview(location.pathname) || nav?.activation?.navigationType !== 'reload') return
  const previous = nav.entries()[(nav.currentEntry?.index ?? 0) - 1]
  const saved = (previous?.getState() as { preview?: ReturnType<typeof previewFromHere> } | undefined)?.preview
  if (saved?.path === location.pathname) history.replaceState(saved.over, '')
}

/**
 * Every navigation made through wouter. One to a preview keeps the page drawn now under it, so a preview opened from
 * any of those pages stays over it through another preview it links to and through its address growing.
 */
export const navigateOver = (to: string, { replace, state }: { replace?: boolean, state?: unknown } = {}) => {
  const over = state === undefined ? previewFromHere(to)?.over : undefined
  navigate(to, { replace, state: over ?? state ?? null })
}

/** The page under the preview open now, if there is one. */
export const usePageUnder = () => useLocationProperty(() => pageOver(location.pathname, history.state)?.under, () => undefined)

/** The browser's location, navigating through `navigateOver`. */
export const useAppLocation: BaseLocationHook = options => [usePathname(options), navigateOver]

/** The location the pages are drawn at: the page under a preview while one is open over it. */
export const usePageLocation: BaseLocationHook = options => {
  const pathname = usePathname(options)
  const under = usePageUnder()
  return [under ? new URL(under, location.origin).pathname : pathname, navigateOver]
}

export const usePageSearch: BaseSearchHook = options => {
  const search = useSearch(options)
  const under = usePageUnder()
  return under ? new URL(under, location.origin).search : search
}
