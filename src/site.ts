// Which of stub's four sites this page or worker serves, read once from its own address. It imports
// only the import free origin tables, so the page, the worker and the tests share it.

import { BOOK_CATEGORIES, READING_ORIGINS } from './worker/graph/plugins/origins'

export type Site = 'anime' | 'movie' | 'series' | 'stub'

const SITE_HOST = /^(anime|movies|series|stub)\.(fkn\.app|localhost)$/

/**
 * The site an address serves: anime.fkn.app, movies.fkn.app and series.fkn.app by their first label,
 * and `movies.localhost` the same way in development. Any other host, stub.fkn.app, a pages.dev preview
 * or a sandbox tenant, is `stub`, which shows everything.
 */
export const siteOf = (hostname: string): Site => {
  const label = hostname.match(SITE_HOST)?.[1]
  return label === 'movies' ? 'movie' : (label as Site | undefined) ?? 'stub'
}

/**
 * Whether a host is one of the four sites' own, on fkn.app or `localhost`, which is where stub's own
 * deploys are served. A pages.dev preview or a sandbox tenant is not.
 */
export const isSiteHost = (hostname: string) => SITE_HOST.test(hostname)

export let site: Site = siteOf(globalThis.location?.hostname ?? '')

/** Serves `next` from here on, for the link preview, whose one isolate answers all four sites' hosts. */
export const setSite = (next: Site) => { site = next }

const SITE_LINKS: { site: Site, host: string }[] = [
  { site: 'movie', host: 'movies' },
  { site: 'series', host: 'series' },
  { site: 'anime', host: 'anime' },
  { site: 'stub', host: 'stub' },
]

/**
 * The four sites' homes as seen from an address, in the header's order: the same domain, protocol and
 * port with the first label swapped. Only on the four sites' own hosts, on fkn.app or `localhost`;
 * anywhere else (a pages.dev preview, a sandbox tenant, an IP) there are none, since a link there would
 * leave a preview for production or navigate an embedded frame away.
 */
export const siteLinksOf = ({ protocol, hostname, port }: Pick<URL, 'protocol' | 'hostname' | 'port'>) => {
  const domain = hostname.match(SITE_HOST)?.[2]
  if (!domain) return []
  return SITE_LINKS.map(({ site: to, host }) => ({ site: to, href: `${protocol}//${host}.${domain}${port ? `:${port}` : ''}/` }))
}

export const siteLinks = globalThis.location ? siteLinksOf(globalThis.location) : []

/** The sites where a book's title page answers: stub.fkn.app, and anime.fkn.app beside the anime it relates to. */
const BOOK_PAGES: readonly Site[] = ['anime', 'stub']

/** The sites whose listings (search, home rows) draw books: stub.fkn.app alone, anime.fkn.app drawing them as relations. */
const BOOK_LISTINGS: readonly Site[] = ['stub']

/**
 * The book category no list draws, a listing's nor My list's, on any site: a novel, light novels included, whose page
 * answers at its address and as another work's relation alone.
 */
export const UNLISTED_CATEGORY = 'NOVEL'

/** The sites whose My list holds the viewer's reading lists beside the watched ones: stub.fkn.app alone. */
const BOOK_LISTS: readonly Site[] = ['stub']

/** The sites with a release calendar: those that list anime, the one kind whose next episodes stub knows with no request of its own. */
export const offersCalendar = (current: Site = site): boolean => current === 'anime' || current === 'stub'

/** Whether a site's My list asks the viewer's reading lists, and so lists books. */
export const listsBooks = (current: Site = site): boolean => BOOK_LISTS.includes(current)

const isBook = (categories: readonly string[]) => categories.some(category => BOOK_CATEGORIES.includes(category))

/**
 * What a title with these categories is: a BOOK once a source files it under a book category, a VIDEO under any other,
 * and nothing while no source has filed it, as a relation no source has described yet.
 */
export const mediumOfCategories = (categories: readonly string[] | null | undefined): 'VIDEO' | 'BOOK' | undefined =>
  !categories?.length ? undefined : isBook(categories) ? 'BOOK' : 'VIDEO'

/**
 * Whether a site keeps a title with these categories. Anime keeps anime, film or series; movie keeps
 * every film, anime films included; series keeps every series but anime. A book is kept only where
 * its title page answers.
 */
export const siteAllows = (categories: readonly string[], current: Site = site): boolean =>
  isBook(categories) ? BOOK_PAGES.includes(current)
  : current === 'anime' ? categories.includes('ANIME')
  : current === 'movie' ? categories.includes('MOVIE')
  : current === 'series' ? categories.includes('SERIES') && !categories.includes('ANIME')
  : true

/** Whether a site's listings draw a title with these categories: what it keeps, books only where it lists them, no novel. */
export const siteLists = (categories: readonly string[], current: Site = site): boolean =>
  siteAllows(categories, current) && !categories.includes(UNLISTED_CATEGORY) && (!isBook(categories) || BOOK_LISTINGS.includes(current))

/** The sources that catalogue anime alone: movie and series never ask them. */
export const ANIME_CATALOGUES = ['anilist', 'mal', 'kitsu', 'livechart', 'anizip', 'offline', 'cr']

/**
 * Whether a site asks a built-in source anything: movie and series never ask the anime catalogues, and only the site
 * that lists books, stub.fkn.app, asks the reading platforms.
 */
export const siteAsks = (origin: string, current: Site = site): boolean =>
  READING_ORIGINS.has(origin) ? BOOK_LISTINGS.includes(current)
  : (current !== 'movie' && current !== 'series') || !ANIME_CATALOGUES.includes(origin)

/** Whether a site asks a reading platform, and so lists a book's chapters on its page and preview. */
export const asksReading = (current: Site = site): boolean => [...READING_ORIGINS].some(origin => siteAsks(origin, current))
