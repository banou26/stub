import { bounded, type Destination, type CataloguePage, type TitleRecord, type PartRecord } from './host'
import type { Media } from '../sources/anilist/types'
import type { FetchLike } from '../worker/backoff'

import { AbortSignal } from '@banou/ponyfill/abort-signal'

import { site, siteAsks, siteLists, listsBooks } from '../site'
import { readDisabledSources } from '../sources/disabled-sources'
import { scheduledEpisodes } from '../sources/anilist/kinds'
import { fetchAnizipJsonMappings, normalizeMedia } from '../sources/anizip/extractor'
import { categoriesOf } from '../sources/justwatch/categories'
import { jwId, splitJwId } from '../sources/justwatch/id'
import { decodeEntities } from '../sources/entities'
import { readingHandles } from '../sources/reading/links'
import { unitsOf as webtoon } from '../sources/webtoon/extractor'
import { publicUnits as tapas } from '../sources/tapas/extractor'
import { publicUnits as naver } from '../sources/naver/extractor'
import { fetch as relay } from '../utils/fetch'
import { asAggregatedUri, toAggregatedUri } from '../utils/uri'
import { bookCategoryOf } from '../worker/graph/plugins/origins'
import { browserFetch } from '../worker/browser-fetch'
import { withDirectFetch } from '../worker/direct-fetch'

const transport = withDirectFetch(relay, browserFetch)
const ANILIST = 'https://graphql.anilist.co/'
const JUSTWATCH = 'https://apis.justwatch.com/graphql'
const CARDS = 24
const PARTS = 40

type Scope = {
  enabled: (origin: string) => boolean
  fetch: FetchLike
}
type Listing = { cards: TitleRecord[], more: boolean }
const positive = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n > 0
const unavailable = (): never => { throw new Error('Unavailable') }

const query = async <T>({ fetch }: Scope, endpoint: string, query: string, variables: Record<string, unknown>): Promise<T> => {
  const response = await fetch(endpoint, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ query, variables }),
  })
  if (!response.ok) return unavailable()
  const { data } = await response.json() as { data?: T }
  return data ?? unavailable()
}

const ANILIST_CARD = 'id type format status isAdult title { english romaji native } startDate { year } coverImage { large }'
const ANILIST_TITLE = `query PublicTitle($id: Int!) {
  Media(id: $id, isAdult: false) {
    ${ANILIST_CARD}
    idMal episodes description(asHtml: false)
    externalLinks { type isDisabled url }
    airingSchedule { edges { node { episode airingAt } } }
  }
}`

const animeCard = (row: Media): TitleRecord[] => {
  const title = row?.title?.english || row?.title?.romaji || row?.title?.native
  if (typeof title !== 'string' || !title || !positive(row.id) || row.isAdult !== false || row.status === 'NOT_YET_RELEASED') return []
  const book = row.type === 'MANGA' && bookCategoryOf(row.format)
  const film = row.format === 'MOVIE'
  const categories = book ? [book] : row.type === 'ANIME' ? ['ANIME', film ? 'MOVIE' : 'SERIES'] : []
  if (!categories.length || !siteLists(categories)) return []
  return [{
    source: 'anilist', id: row.id, title, format: book ? 'book' : film ? 'film' : 'series',
    year: positive(row.startDate?.year) ? row.startDate.year : undefined, art: row.coverImage?.large ?? undefined,
  }]
}

const animeList = async (scope: Scope, page: number, size: number, search?: string): Promise<Listing[]> => {
  const section = (type: 'ANIME' | 'MANGA') => `Page(page: $page, perPage: $size) {
    pageInfo { hasNextPage }
    media(type: ${type}, ${type === 'MANGA' ? 'format_in: [MANGA, ONE_SHOT],' : ''}
      isAdult: false, status_not: NOT_YET_RELEASED, search: $search, sort: ${search ? 'SEARCH_MATCH' : 'POPULARITY_DESC'}) {
      ${ANILIST_CARD}
    }
  }`
  type Page = { media: Media[], pageInfo?: { hasNextPage: boolean } }
  const { anime, books } = await query<{ anime: Page, books?: Page }>(scope, ANILIST, `
    query PublicBrowse($page: Int!, $size: Int!, $search: String) {
      anime: ${section('ANIME')}
      ${listsBooks() ? 'books: ' + section('MANGA') : ''}
    }`, { page, size, search })
  return [anime, books].flatMap(row => row ? [{ cards: row.media.slice(0, size).flatMap(animeCard), more: !!row.pageInfo?.hasNextPage }] : [])
}

const episodes = async (scope: Scope, row: Media): Promise<PartRecord[]> => {
  const parts = new Map<number, PartRecord>()
  const mediaUri = toAggregatedUri(`anilist:${row.id}`)
  const schedule = row.episodes === 1 && (row.format === 'MOVIE' || row.format === 'SPECIAL') ? [[1, 0] as const]
    : row.episodes && row.episodes > 1 ? scheduledEpisodes(row.episodes, row.airingSchedule) : []
  for (const [number, at] of schedule) {
    if (at * 1000 <= Date.now()) parts.set(number, { kind: 'episode', number, mediaUri, uri: toAggregatedUri(`anilist:${row.id}-${number}`) })
  }

  // Many older shows have no AniList schedule. Use the same mapping and episode IDs as the player.
  if (positive(row.idMal) && scope.enabled('anizip')) {
    const data = await fetchAnizipJsonMappings('mal', String(row.idMal), scope).catch(() => undefined)
    if (data?.mappings?.anilist_id === row.id && data.mappings.mal_id === row.idMal && positive(data.mappings.anidb_id)) {
      for (const ep of normalizeMedia(data).episodes) {
        const number = ep.episodeNumber
        if (!positive(number) || !ep.releaseDate || !(Date.parse(ep.releaseDate) <= Date.now())) continue
        const uri = parts.get(number)?.uri ?? asAggregatedUri(ep.uri)
        parts.set(number, { kind: 'episode', number, mediaUri, uri, title: ep.titles[0]?.title })
      }
    }
  }
  return [...parts.values()].sort((a, b) => a.number - b.number)
}

const readers = { webtoon, tapas, naver }
const chapters = async (scope: Scope, row: Media): Promise<PartRecord[]> => {
  // An edition is derived from an approved publisher link. Never fetch the link itself or open a chapter by count.
  const editions = readingHandles(row.externalLinks, row.format)
    .filter(handle => Object.hasOwn(readers, handle.origin) && scope.enabled(handle.origin))
    .sort((a, b) => Number(b.id.startsWith('en.')) - Number(a.id.startsWith('en.')))
  for (const { origin, id } of editions.slice(0, 3)) {
    const units = await readers[origin as keyof typeof readers](id, scope).catch(() => [])
    const mediaUri = toAggregatedUri([`anilist:${row.id}`, `${origin}:${id}`])
    const parts = units.flatMap((unit): PartRecord[] => {
      const number = unit.unitNumber
      if (number == null || !Number.isFinite(number) || !/^[a-z]+:[a-z]{2,3}\.[a-zA-Z0-9_]+-\d+$/.test(unit.uri)) return []
      return [{ kind: 'chapter', number, uri: unit.uri, mediaUri, title: unit.titles[0]?.title }]
    })
    if (parts.length) return parts
  }
  return []
}

const animeTitle = async (scope: Scope, title: TitleRecord) => {
  if (!positive(title.id) || (title.format === 'book' && !listsBooks())) return unavailable()
  const { Media: row } = await query<{ Media: Media }>(scope, ANILIST, ANILIST_TITLE, { id: title.id })
  const [card] = animeCard(row)
  if (!card || card.id !== title.id || card.format !== title.format) return unavailable()
  const parts = card.format === 'book' ? await chapters(scope, row) : await episodes(scope, row)
  return { card, parts, synopsis: row.description ? decodeEntities(row.description.replace(/<br\s*\/?>/gi, '\n')) : undefined }
}

type Release = { isReleased: boolean, seasonNumber: number }
type Season = {
  objectId: number, content: Release,
  episodes?: { objectId: number, content: Release & { episodeNumber: number, title: string } }[]
}
type FilmOrShow = {
  objectId: number, objectType: 'MOVIE' | 'SHOW', seasons?: Season[]
  content: {
    title: string, originalReleaseYear?: number, isReleased: boolean, shortDescription?: string, posterUrl?: string
    genres?: { shortName: string }[], productionCountries?: string[], externalIds?: { imdbId?: string }
  }
}

const justWatchFields = (details: boolean) => `
  objectId objectType
  content(country: US, language: "en") {
    title originalReleaseYear isReleased posterUrl(profile: S718, format: JPG) genres { shortName } productionCountries
    ${details ? 'shortDescription externalIds { imdbId }' : ''}
  }
  ... on Show {
    seasons(sortDirection: ASC) {
      objectId content(country: US, language: "en") { seasonNumber isReleased }
      ${details ? 'episodes(limit: 50) { objectId content(country: US, language: "en") { title episodeNumber seasonNumber isReleased } }' : ''}
    }
  }`

const released = (season: Season) => positive(season.objectId) && positive(season.content.seasonNumber) && season.content.isReleased
const jwCard = (node: FilmOrShow): TitleRecord[] => {
  if (!node?.content?.isReleased || !positive(node.objectId) || !siteLists(categoriesOf(node))) return []
  if (typeof node.content.title !== 'string' || !node.content.title) return []
  const film = node.objectType === 'MOVIE'
  const first = node.objectType === 'SHOW' && node.seasons?.find(released)
  if (!film && !first) return []
  const { title, originalReleaseYear: year, posterUrl } = node.content
  const art = posterUrl?.startsWith('/poster/') ? 'https://images.justwatch.com' + posterUrl : undefined
  return [{ source: 'jw', id: first ? jwId(node.objectId, first.objectId) : String(node.objectId), title, format: film ? 'film' : 'series', year: positive(year) ? year : undefined, art }]
}

const justWatchList = async (scope: Scope, page: number, size: number, search?: string): Promise<Listing[]> => {
  const objectTypes = site === 'movie' ? ['MOVIE'] : site === 'series' ? ['SHOW'] : ['MOVIE', 'SHOW']
  type Page = { edges: { node: FilmOrShow }[], pageInfo: { hasNextPage: boolean } }
  const { popularTitles } = await query<{ popularTitles: Page }>(scope, JUSTWATCH, `
    query PublicBrowse($filter: TitleFilter!, $first: Int!, $after: String) {
      popularTitles(country: US, filter: $filter, first: $first, after: $after, sortBy: POPULAR, sortRandomSeed: 0) {
        pageInfo { hasNextPage }
        edges { node { ${justWatchFields(false)} } }
      }
    }`, { filter: { searchQuery: search, objectTypes }, first: size, after: page > 1 ? btoa(String((page - 1) * size)) : undefined })
  const cards = popularTitles.edges.slice(0, size).flatMap(({ node }) => jwCard(node))
  return [{ cards, more: popularTitles.pageInfo.hasNextPage }]
}

// A show and a film can have the same JustWatch number. A cold Watch link has no title slug,
// so on the mixed site it needs the film's own IMDb identity, as in JustWatch's normal resolver.
const filmParts = (scope: Scope, node: FilmOrShow): PartRecord[] => {
  const id = node.objectId
  const imdb = node.content.externalIds?.imdbId
  if (site === 'movie') return [{ kind: 'episode', number: 1, mediaUri: toAggregatedUri(`jw:${id}`), uri: toAggregatedUri(`jw:${id}-1`) }]
  if (!scope.enabled('omdb') || !imdb || !/^tt\d+$/.test(imdb)) return []
  return [{
    kind: 'episode', number: 1,
    mediaUri: toAggregatedUri([`jw:${id}`, `omdb:${imdb}`]),
    uri: toAggregatedUri([`jw:${id}-1`, `omdb:${imdb}-1`]),
  }]
}

const justWatchTitle = async (scope: Scope, title: TitleRecord) => {
  const film = title.format === 'film'
  if (typeof title.id !== 'string' || !(film ? /^\d+$/ : /^\d+-\d+$/).test(title.id) || title.format === 'book'
    || (site === 'series' && film) || (site === 'movie' && !film)) return unavailable()
  const { objectId } = splitJwId(title.id)
  const { node } = await query<{ node: FilmOrShow }>(scope, JUSTWATCH, `
    query PublicTitle($id: ID!) {
      node(id: $id) { ... on MovieOrShow { ${justWatchFields(true)} } }
    }`, { id: (film ? 'tm' : 'ts') + objectId })
  const [card] = jwCard(node)
  if (!card || title.id !== card.id || title.format !== card.format) return unavailable()
  const parts: PartRecord[] = film
    ? filmParts(scope, node)
    : (node.seasons ?? []).filter(released).flatMap(run => {
      const mediaUri = toAggregatedUri(`jw:${jwId(node.objectId, run.objectId)}`)
      return (run.episodes ?? []).flatMap(({ objectId: id, content }): PartRecord[] => {
        const { seasonNumber: season, episodeNumber: number, isReleased, title } = content
        if (!isReleased || !positive(id) || !positive(number) || season !== run.content.seasonNumber) return []
        return [{ kind: 'episode', season, number, title, mediaUri, uri: toAggregatedUri(`jw:${id}`) }]
      })
    })
  return { card, parts, synopsis: node.content.shortDescription }
}

/**
 * A separate public catalogue for browsing interfaces. The normal graph fans out to installed providers and
 * merges personal results, so even a field-filtered graph query would cross the interface's permission boundary.
 */
export async function readCatalogue(screen: Destination, page: number, signal: AbortSignal): Promise<CataloguePage> {
  const current = site
  const disabled = readDisabledSources()
  const check = () => {
    signal.throwIfAborted()
    const now = readDisabledSources()
    if (site !== current || disabled.length !== now.length || disabled.some((origin, i) => origin !== now[i])) unavailable()
  }
  check()
  const scope: Scope = {
    enabled: origin => siteAsks(origin) && !disabled.includes(origin) && !(origin === 'jw' && current === 'anime'),
    fetch(input, init) {
      check()
      // One unavailable provider must not hide another provider's working page.
      const request = AbortSignal.any([signal, AbortSignal.timeout(9000)])
      return bounded(transport(input, { ...init, credentials: 'omit', referrerPolicy: 'no-referrer', signal: request }), request)
    },
  }
  if (screen.kind === 'title') {
    const { title } = screen
    if (!scope.enabled(title.source)) return unavailable()
    const answer = title.source === 'anilist' ? await animeTitle(scope, title)
      : title.source === 'jw' ? await justWatchTitle(scope, title) : unavailable()
    check()
    const end = page * PARTS
    return { ...answer, parts: answer.parts.slice(end - PARTS, end), more: answer.parts.length > end }
  }

  const search = screen.kind === 'search' ? screen.text : undefined
  const anime = scope.enabled('anilist')
  const justWatch = scope.enabled('jw')
  if (!anime && !justWatch) return { cards: [], more: false }
  const size = CARDS / (Number(anime) + Number(anime && listsBooks()) + Number(justWatch))
  const batches = await Promise.allSettled([
    ...anime ? [animeList(scope, page, size, search)] : [],
    ...justWatch ? [justWatchList(scope, page, size, search)] : [],
  ])
  check()
  const rows = batches.flatMap(result => result.status === 'fulfilled' ? result.value : [])
  if (!rows.length) return unavailable()
  const cards: TitleRecord[] = []
  for (let i = 0; i < size; i++) {
    for (const row of rows) {
      const card = row.cards[i]
      if (card) cards.push(card)
    }
  }
  return { cards, more: rows.some(row => row.more) }
}
