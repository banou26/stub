import { READING_SITES, type ReadingSite } from './sites'

/** The fields of an AniList external link this module reads. */
export type ReadingLink = { url?: string | null, type?: string | null, isDisabled?: boolean | null }

/** A reading platform's id for a book, in the shape `makeMedia` takes. */
export type ReadingHandle = { origin: string, id: string, url: string, scope: 'RUN' }

// The edition a link names, `<language>.<id>`. WEBTOON's path starts with its edition's language (`/zh-hant/...`), and
// the shared reader's sites publish in Japanese, its id an episode's rather than the series' the episode is in.
// WEBTOON's Canvas (once `challenge`) numbers its works apart: the episode list Originals are read from answers Canvas
// 1122791 with no result, and only `/api/v1/canvas/` lists it (measured signed out, 2026-12-10). Tapas publishes in
// English, and its id is the slug with each `-` turned to `_`: a `-` in an id names a part of the id before it
// (`idParentCandidate`, src/worker/graph/plugins/profile.ts), and `solo-leveling-comic` is no part of `solo-leveling`.
const EDITIONS: Record<ReadingSite['family'], (path: string, id: string) => string | undefined> = {
  webtoon: (path, id) => {
    const [, language, section] = /^\/([a-z]{2,3})(?:-[a-z]+)?\/([^/]+)\//.exec(path) ?? []
    return language && section !== 'canvas' && section !== 'challenge' ? `${language}.${id}` : undefined
  },
  tapas: (_, id) => `en.${id.replaceAll('-', '_')}`,
  naver: (_, id) => `ko.${id}`,
  gigaviewer: (_, id) => `ja.e${id}`,
}

const siteOf = (host: string) => READING_SITES.find(site => (site.linkHosts ?? [site.host]).includes(host))

/**
 * The edition of the book `url` links to whose chapters stub's own reader shows, by its site's `origin` and its
 * `language` as the edition's chapters carry them: a link to a site with a form stub reads it in (`reads`), naming an
 * edition the site lists, which a WEBTOON Canvas work's does not. None for any other link.
 */
export const readEdition = (url: string): { origin: string, language: string } | undefined => {
  if (!URL.canParse(url)) return undefined
  const { host, pathname, search } = new URL(url)
  const site = siteOf(host)
  const id = site?.reads && site.idPattern.exec(pathname + search)?.[1]
  const edition = id && EDITIONS[site.family](pathname, id)
  return edition ? { origin: site.origin, language: edition.slice(0, edition.indexOf('.')) } : undefined
}

/**
 * A handle for each of a book's AniList links that a reading site reads: a STREAMING link, not disabled, on a site
 * whose `types` hold the book's format, whose path and query the site's `idPattern` reads. Each id is minted once,
 * however many links name it. A link on another host, of another format or that names no id mints nothing.
 */
export const readingHandles = (links: readonly (ReadingLink | null)[] | null | undefined, format: string | null | undefined): ReadingHandle[] => {
  const handles = new Map<string, ReadingHandle>()
  for (const link of links ?? []) {
    if (link?.type !== 'STREAMING' || link.isDisabled || !link.url || !URL.canParse(link.url)) continue
    const { host, pathname, search } = new URL(link.url)
    const site = siteOf(host)
    const id = site?.types.includes(format ?? '') && site.idPattern.exec(pathname + search)?.[1]
    const edition = site && id && EDITIONS[site.family](pathname, id)
    if (edition && !handles.has(`${site.origin}:${edition}`)) handles.set(`${site.origin}:${edition}`, { origin: site.origin, id: edition, url: link.url, scope: 'RUN' })
  }
  return [...handles.values()]
}
