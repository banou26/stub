// Trakt's API as stub asks it: the host, the client id and the shapes it answers. Imports nothing at
// runtime, so the media source, the tracker and the page script inside app.trakt.tv share it.

import type { ExtractorServerContext } from '../../worker/extractor'
import type { TvmazeExternals } from './identity'

/** The host app.trakt.tv's own client asks (`production_private` in its bundle); api.trakt.tv answers the same reads. */
export const TRAKT_API = 'https://apiz.trakt.tv'
export const TVMAZE_API = 'https://api.tvmaze.com'
export const JUSTWATCH_API = 'https://apis.justwatch.com/graphql'

/**
 * app.trakt.tv's own client id, a public value in its bundle (chunk D5VL6z_E.js, read 2026-10-07).
 * Metadata needs no sign-in with it; without it every read answers 403. Signed in, the site sends it
 * beside the viewer's token, and so does the tracker's page script.
 */
export const TRAKT_CLIENT_ID = '201dc70c5ec6af530f12f079ea1922733f6e1085ad7b02f36d8e011b75bcea7d'

export const TRAKT_HEADERS = {
  'trakt-api-key': TRAKT_CLIENT_ID,
  'trakt-api-version': '2',
  'Content-Type': 'application/json',
}

export { TRAKT_ICON } from './icon'

export type TraktIds = {
  trakt?: number
  slug?: string
  imdb?: string
  tmdb?: number
  tvdb?: number
}

export type TraktShow = {
  title?: string
  year?: number
  overview?: string
  rating?: number
  first_aired?: string
  ids?: TraktIds
  genres?: string[]
  country?: string
  /** the languages `/translations` has the show in, which `extended=full` names */
  available_translations?: string[]
}

export type TraktMovie = {
  title?: string
  year?: number
  overview?: string
  rating?: number
  released?: string
  ids?: TraktIds
}

export type TraktTranslation = {
  title?: string | null
  overview?: string | null
  language?: string
  country?: string
}

export type TraktSearchResult = {
  type?: string
  score?: number
  show?: TraktShow
  movie?: TraktMovie
}

export type TraktEpisode = {
  season?: number
  number?: number
  title?: string
  overview?: string
  rating?: number
  first_aired?: string
  ids?: TraktIds
}

export type TraktSeason = {
  number?: number
  episodes?: TraktEpisode[]
}

/** A public read of Trakt's API, with no session. Undefined when it failed, answered non-2xx, or did not answer JSON. */
export const traktApi = <T>(path: string, ctx: Pick<ExtractorServerContext, 'fetch'>): Promise<T | undefined> =>
  ctx
    .fetch(`${TRAKT_API}${path}`, { headers: TRAKT_HEADERS })
    .then(r => r.ok === false ? undefined : r.json() as Promise<T>)
    .catch(() => undefined)

/** TVmaze external ids (`imdb`, `thetvdb`) for a show id. Undefined when absent; throws on transient failures. */
export const fetchTvmazeExternals = async (id: string, ctx: Pick<ExtractorServerContext, 'fetch'>): Promise<TvmazeExternals | undefined> => {
  const response = await ctx.fetch(`${TVMAZE_API}/shows/${encodeURIComponent(id)}`)
  if (response.status === 404) return undefined
  if (!response.ok) throw new Error(`TVmaze answered ${response.status}`)
  const data = await response.json() as { id?: unknown, externals?: { imdb?: unknown, thetvdb?: unknown } } | null
  if (!data || typeof data !== 'object') throw new Error('TVmaze answered invalid JSON')
  if (typeof data.id === 'number' && String(data.id) !== id) return undefined
  const imdb = typeof data.externals?.imdb === 'string' && /^tt\d+$/.test(data.externals.imdb) ? data.externals.imdb : null
  const thetvdb = typeof data.externals?.thetvdb === 'number' && Number.isInteger(data.externals.thetvdb) && data.externals.thetvdb > 0
    ? data.externals.thetvdb
    : null
  return { imdb, thetvdb }
}

export type JustWatchShowSeasons = {
  imdb: string | null
  tmdb: string | null
  seasons: ReadonlyMap<number, number>
}

const JUSTWATCH_SHOW_QUERY = `
  query GetTraktSeason($nodeId: ID!) {
    node(id: $nodeId) {
      ... on Show {
        objectId
        content(country: US, language: "en") {
          externalIds {
            imdbId
            tmdbId
          }
        }
        seasons(sortDirection: ASC) {
          objectId
          content(country: US, language: "en") {
            seasonNumber
          }
        }
      }
    }
  }
`

type JustWatchShowResponse = {
  data?: {
    node?: {
      objectId?: unknown
      content?: { externalIds?: { imdbId?: unknown, tmdbId?: unknown } | null } | null
      seasons?: { objectId?: unknown, content?: { seasonNumber?: unknown } | null }[] | null
    } | null
  } | null
  errors?: { message?: unknown }[] | null
}

/** JustWatch external ids and season objectId-to-seasonNumber map for a show. Undefined when absent; throws on transient failures. */
export const fetchJustWatchShow = async (showId: string, ctx: Pick<ExtractorServerContext, 'fetch'>): Promise<JustWatchShowSeasons | undefined> => {
  const response = await ctx.fetch(JUSTWATCH_API, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: '*/*' },
    body: JSON.stringify({ query: JUSTWATCH_SHOW_QUERY, variables: { nodeId: `ts${showId}` } }),
  })
  if (!response.ok) throw new Error(`JustWatch answered ${response.status}`)
  const body = await response.json() as JustWatchShowResponse | null
  if (!body || typeof body !== 'object' || !('data' in body)) throw new Error('JustWatch answered invalid JSON')
  const node = body.data?.node
  if (node == null) {
    // JustWatch answers HTTP 200 with data.node = null and a "no merge target found" error for unknown IDs.
    const errors = Array.isArray(body.errors) ? body.errors : []
    if (errors.length > 0 && !errors.some(error => typeof error?.message === 'string' && /no merge target found|not found/i.test(error.message))) {
      throw new Error('JustWatch lookup failed')
    }
    return undefined
  }
  if (typeof node.objectId === 'number' && String(node.objectId) !== showId) return undefined
  const rawImdb = node.content?.externalIds?.imdbId
  const imdb = typeof rawImdb === 'string' && /^tt\d+$/.test(rawImdb) ? rawImdb : null
  const rawTmdb = node.content?.externalIds?.tmdbId
  const tmdb = typeof rawTmdb === 'number' && Number.isInteger(rawTmdb) && rawTmdb > 0
    ? String(rawTmdb)
    : typeof rawTmdb === 'string' && /^[1-9]\d*$/.test(rawTmdb) ? rawTmdb : null
  const seasons = new Map<number, number>()
  for (const season of Array.isArray(node.seasons) ? node.seasons : []) {
    const objectId = season?.objectId
    const seasonNumber = season?.content?.seasonNumber
    if (
      typeof objectId === 'number' && Number.isInteger(objectId) && objectId > 0
      && typeof seasonNumber === 'number' && Number.isInteger(seasonNumber) && seasonNumber > 0
    ) {
      seasons.set(objectId, seasonNumber)
    }
  }
  return { imdb, tmdb, seasons }
}
