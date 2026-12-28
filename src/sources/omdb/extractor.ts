import type { ExtractorServerContext } from '../../worker/extractor'
import type { Resolvers, Media as GQLMedia, Episode as GQLEpisode, MediaScope } from '../../generated/schema/types.generated'

import { extractAggregatedUriOrigin, isAggregatedUri, isUri, originsOfUri, toUri } from '../../utils/uri'
import { makeMedia, makeEpisode, makeMovieEpisode, isMovie, desc, img, partOf } from '../utils'
import { seasonScopedId, splitSeasonScopedId } from '../season'
import { catalogueCards, POPULAR_FIRST, popularFilter, type PopularFilter } from '../popular'
import { JUSTWATCH_GENRES } from '../justwatch/genres'
import { site } from '../../site'
import { percentScore } from '../average-score'
import { charactersByName, type SourceCredits, type SourcePerson } from '../credits'
import { CONNECTION_CATEGORIES, imdbThumbUrl, parseImdbRelations, type ConnectionDay, type ConnectionEdgeNode } from './relations'
import { askedLocale, withTranslation } from '../translation-requests'
import { bestLanguage, localeOf } from '../../i18n/best-language'

const SCORE = 0.3
// IMDb's own GraphQL, which imdb.com's web app calls. It needs no key and answers 403 without the web
// app's client name (measured 2026-10-07). Every answer carries IMDb's notice that public, commercial
// or non-private use of its data is not allowed.
const GRAPHQL = 'https://caching.graphql.imdb.com/'
const CLIENT_NAME = 'imdb-web-next-localized'

// The origin stays `omdb`, so every uri minted under it still resolves; the data was always IMDb's.
export const icon = 'https://www.imdb.com/favicon.ico'
export const originUrl = 'https://www.imdb.com'
export const categories = ['SERIES', 'MOVIE'] as const
export const name = 'IMDb'
export const origin = 'omdb'
export const official = false
export const metadataOnly = true
export const isApiOnly = true
export const supportedUris = ['omdb']
export const color = '#f5c518'

type Day = ConnectionDay
type Plot = { plotText?: { plainText?: string | null } | null, language?: { id?: string | null } | null } | null
type EpisodeNode = {
  id?: string
  titleText?: { text?: string } | null
  plot?: Plot
  releaseDate?: Day
  ratingsSummary?: { aggregateRating?: number | null } | null
  primaryImage?: { url?: string } | null
  series?: { episodeNumber?: { seasonNumber?: number | null, episodeNumber?: number | null } | null } | null
}
type Title = {
  id?: string
  titleText?: { text?: string } | null
  titleType?: { id?: string } | null
  releaseYear?: { year?: number | null } | null
  releaseDate?: Day
  ratingsSummary?: { aggregateRating?: number | null, voteCount?: number | null } | null
  plot?: Plot
  primaryImage?: { url?: string } | null
  genres?: { genres?: { text: string }[] }
  countriesOfOrigin?: { countries?: { id: string }[] }
  episodes?: { seasons?: { number?: number }[] | null, episodes?: { edges?: { node?: EpisodeNode | null }[] | null } | null } | null
  connections?: { edges?: ({ node?: ConnectionEdgeNode | null } | null)[] | null } | null
  cast?: { edges?: { node?: { name?: Name | null, characters?: { name?: string }[] | null } | null }[] | null } | null
  stills?: { edges?: { node?: { url?: string | null, names?: { id?: string | null }[] | null } | null }[] | null } | null
  crew?: { category?: { id?: string } | null, credits?: { name?: Name | null }[] | null }[] | null
}
type Name = { id?: string, nameText?: { text?: string } | null, primaryImage?: { url?: string } | null }

const TITLE_FIELDS = 'id titleText { text } titleType { id } releaseYear { year } primaryImage { url }'
const POPULAR_QUERY = `query PopularTitles($filter: AdvancedTitleSearchConstraints!) {
  advancedTitleSearch(first: ${POPULAR_FIRST}, constraints: $filter, sort: { sortBy: POPULARITY, sortOrder: ASC }) {
    edges { node { title {
      ${TITLE_FIELDS}
      plot { plotText { plainText } }
      genres { genres { text } }
      countriesOfOrigin { countries { id } }
    } } }
  }
}`
const SEARCH_QUERY = `query Search($q: String!) { mainSearch(first: 10, options: { searchTerm: $q, type: TITLE }) { edges { node { entity { ... on Title { ${TITLE_FIELDS} ratingsSummary { aggregateRating voteCount } } } } } } }`
const CONN_CATS = JSON.stringify(CONNECTION_CATEGORIES)
const CONN_NODE = `${TITLE_FIELDS} releaseDate { year month day }`
const CONN_BLOCK = `connections(first: 50, filter: { categories: ${CONN_CATS} }) { edges { node { category { id } associatedTitle { ${CONN_NODE} connections(first: 40, filter: { categories: ${CONN_CATS} }) { edges { node { category { id } associatedTitle { ${CONN_NODE} } } } } } } } }`
const titleQuery = (details: string, season = 1) => `query Title($id: ID!) { title(id: $id) { ${TITLE_FIELDS} releaseDate { year month day } ratingsSummary { aggregateRating } plot { plotText { plainText } } episodes { seasons { number } episodes(first: 250, filter: { includeSeasons: ["${season}"] }) { edges { node { id titleText { text } plot { plotText { plainText } } releaseDate { year month day } ratingsSummary { aggregateRating } primaryImage { url } series { episodeNumber { seasonNumber episodeNumber } } } } } } ${CONN_BLOCK}${details} } }`
// The relay caches on the whole body, so the modal's leaves out what only the title page's `details` reads
const NAME_FIELDS = 'id nameText { text } primaryImage { url }'
const CREDITS_SELECTION = `cast: credits(first: 100, filter: { categories: ["cast"] }) { edges { node { name { ${NAME_FIELDS} } ... on Cast { characters { name } } } } } stills: images(first: 100, filter: { types: ["still_frame"] }) { edges { node { url names { id } } } } crew: principalCredits(filter: { categories: ["director", "writer", "creator"] }) { category { id } credits { name { ${NAME_FIELDS} } } }`
const TITLE_CREDITS_QUERY = `query TitleCredits($id: ID!) { title(id: $id) { ${CREDITS_SELECTION} } }`

const graphql = <T>(query: string, variables: Record<string, unknown>, ctx: ExtractorServerContext, headers?: Record<string, string>): Promise<T | undefined> =>
  ctx
    .fetch(GRAPHQL, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-imdb-client-name': CLIENT_NAME, ...headers },
      body: JSON.stringify({ query, variables }),
    })
    .then(r => r.json() as Promise<{ data?: T }>)
    .then(answer => answer.data)
    .catch(() => undefined)

// The languages imdb.com is offered in, and so the only ones it is asked in
const LANGUAGES = ['fr-FR', 'fr-CA', 'de-DE', 'es-MX', 'es-ES', 'hi-IN', 'it-IT', 'pt-BR']
const TRANSLATION_QUERY = 'query Title($id: ID!) { title(id: $id) { titleText { text } plot { plotText { plainText } language { id } } } }'

/** The title and plot of `id` in the viewer's language, a plot only where IMDb says it is in that language. */
const translationOf = async (id: string, ctx: ExtractorServerContext) => {
  const locale = askedLocale(ctx.language)
  const asked = locale && bestLanguage([locale.baseName], LANGUAGES)
  if (!asked) return undefined
  const headers = { 'x-imdb-user-language': asked, 'x-imdb-user-country': asked.slice(3) }
  const title = (await graphql<{ title?: Title | null }>(TRANSLATION_QUERY, { id }, ctx, headers))?.title
  const plot = localeOf(title?.plot?.language?.id ?? '')?.language === locale.language ? title?.plot?.plotText?.plainText : undefined
  return { language: locale.language, title: title?.titleText?.text, synopsis: plot }
}

const FILM_TYPES = new Set(['movie', 'tvMovie'])
const SERIES_TYPES = new Set(['tvSeries', 'tvMiniSeries'])

const pad = (value: number) => String(value).padStart(2, '0')
const dayOf = (date: Day | undefined): string | undefined =>
  date?.year && date.month && date.day ? `${date.year}-${pad(date.month)}-${pad(date.day)}` : undefined

// The row is keyed by an IMDb id and IMDb models no seasons, so a series row names the whole show
// and is CONTAINER, as is the imdb handle minted beside it. A film's id names the film: RUN. Anything
// else IMDb lists (an episode, a game, a short) is no row of this source.
const normalizeMedia = (title: Title, season?: number): GQLMedia | undefined => {
  const type = title.titleType?.id ?? ''
  const film = FILM_TYPES.has(type)
  if (!title.id || !(film || SERIES_TYPES.has(type))) return undefined
  if (film && season != null) return undefined
  const scope: MediaScope = film || season != null ? 'RUN' : 'CONTAINER'
  const url = `https://www.imdb.com/title/${title.id}`
  const year = title.releaseYear?.year
  return makeMedia({
    origin,
    id: season == null ? title.id : seasonScopedId(title.id, season),
    url,
    scope,
    handles: season == null ? [makeMedia({ origin: 'imdb', id: title.id, url, scope })] : [
      partOf(makeMedia({ origin, id: title.id, url })),
      partOf(makeMedia({ origin: 'imdb', id: title.id, url })),
    ],
    // the type is what tells the graph's guards this is a film, which a category alone does not
    type: film ? 'MOVIE' : undefined,
    categories: film ? ['MOVIE'] : ['SERIES'],
    score: SCORE,
    titles: title.titleText?.text ? [{ language: 'en', title: title.titleText.text, score: SCORE }] : [],
    ...desc(title.plot?.plotText?.plainText, SCORE),
    covers: img(title.primaryImage?.url, SCORE),
    averageScore: percentScore(title.ratingsSummary?.aggregateRating, 10),
    followers: title.ratingsSummary?.voteCount ?? undefined,
    startDate: dayOf(title.releaseDate) ?? (year ? String(year) : undefined),
  })
}

// IMDb's url names the full-size original, 749 KB for one face (2026-10-12); `UY256` asks a copy 256 px
// tall, 9 KB
const personOf = (name: Name | null | undefined): SourcePerson | undefined =>
  name?.id && name.nameText?.text
    ? { id: `imdb:${name.id}`, name: name.nameText.text, image: imdbThumbUrl(name.primaryImage?.url), url: `https://www.imdb.com/name/${name.id}` }
    : undefined

/**
 * A title's first 100 actors, each under the first part IMDb lists for them with solo in-character
 * still frames when available, and its directors, writers and creators as staff. One part only: on
 * a sketch or variety show one actor has hundreds.
 */
export const parseCredits = ({ cast, stills, crew }: Title): SourceCredits => {
  const soloStills = new Map<string, string>()
  for (const edge of stills?.edges ?? []) {
    const names = edge?.node?.names ?? []
    const thumb = imdbThumbUrl(edge?.node?.url)
    if (names.length === 1 && names[0]?.id && thumb && !soloStills.has(names[0].id)) {
      soloStills.set(names[0].id, thumb)
    }
  }
  return {
    characters: charactersByName((cast?.edges ?? []).flatMap(({ node }) => {
      const person = personOf(node?.name)
      const image = node?.name?.id ? soloStills.get(node.name.id) : undefined
      return person ? (node?.characters ?? []).slice(0, 1).flatMap(({ name }) => (name ? [{ name, image, language: null, person }] : [])) : []
    })),
    staff: (crew ?? []).flatMap(({ category, credits }) => (credits ?? []).flatMap(({ name }) => {
      const person = personOf(name)
      return person && category?.id ? [{ person, roles: [category.id.charAt(0).toUpperCase() + category.id.slice(1)] }] : []
    })),
  }
}

/** Fetches IMDb cast, solo character stills, and principal crew for a title ID. */
export const fetchImdbTitleCredits = async (
  imdbId: string,
  fetchFn: Pick<ExtractorServerContext, 'fetch'>['fetch'],
): Promise<SourceCredits | undefined> => {
  if (!/^tt\d+$/.test(imdbId)) return undefined
  const data = await graphql<{ title?: Title | null }>(TITLE_CREDITS_QUERY, { id: imdbId }, { fetch: fetchFn } as ExtractorServerContext)
  return data?.title ? parseCredits(data.title) : undefined
}

const normalizeEpisode = (node: EpisodeNode, mediaId: string, mediaUri: string): GQLEpisode => {
  const season = node.series?.episodeNumber?.seasonNumber ?? 1
  const number = node.series?.episodeNumber?.episodeNumber ?? undefined
  return makeEpisode({
    origin,
    id: node.id ?? `${mediaId}-s${season}e${number}`,
    mediaUri,
    score: SCORE,
    titles: node.titleText?.text ? [{ language: 'en', title: node.titleText.text, score: SCORE }] : [],
    ...desc(node.plot?.plotText?.plainText, SCORE),
    thumbnails: img(node.primaryImage?.url, SCORE),
    seasonNumber: season,
    episodeNumber: number,
    releaseDate: dayOf(node.releaseDate),
    averageScore: percentScore(node.ratingsSummary?.aggregateRating, 10),
  })
}

const getMedia = async (id: string, ctx: ExtractorServerContext, details?: boolean | null, standalone = false): Promise<GQLMedia | undefined> => {
  const { showId, seasonNumber } = splitSeasonScopedId(id)
  if (seasonNumber != null && (!Number.isSafeInteger(seasonNumber) || seasonNumber < 1)) return undefined
  const query = titleQuery(details ? ` ${CREDITS_SELECTION}` : '', seasonNumber)
  const title = (await graphql<{ title?: Title | null }>(query, { id: showId }, ctx))?.title
  const media = title ? normalizeMedia(title, seasonNumber) : undefined
  if (!title || !media) return undefined
  const { relations, franchise } = parseImdbRelations(title)
  if (relations.length) media.relations = relations
  if (franchise) media.franchise = franchise
  if (details) Object.assign(media, { credits: parseCredits(title) })
  if (isMovie(media)) {
    media.episodes = [makeMovieEpisode(media)]
    media.episodeCount = 1
    return media
  }
  // An IMDb series id identifies the whole show. Its episode numbers restart each season, so
  // publishing all seasons as a single run would put unrelated episodes in the same slot.
  const seasons = (title.episodes?.seasons ?? []).flatMap(({ number }) => number && number > 0 ? [number] : [])
  if (seasonNumber != null && !seasons.includes(seasonNumber)) return undefined
  if ((standalone || seasonNumber != null) && site !== 'anime' && seasons.length > 1) {
    media.seasons = seasons.map(number => ({ number, uri: toUri({ origin, id: seasonScopedId(showId, number) }) }))
  }
  if (seasonNumber != null || seasons.length === 1) {
    media.episodes = (title.episodes?.episodes?.edges ?? []).flatMap(edge => {
      const node = edge?.node
      return node && (seasonNumber == null || node.series?.episodeNumber?.seasonNumber === seasonNumber)
        ? [normalizeEpisode(node, id, media.uri)] : []
    })
    media.episodeCount = media.episodes.length
    if (seasonNumber != null) media.startDate = media.episodes[0]?.releaseDate
  }
  return media
}

// Stub's picker combines some of IMDb's narrower genres.
const grouped: Record<string, string[]> = {
  act: ['Action', 'Adventure'], fml: ['Family'], msc: ['Music', 'Musical'], trl: ['Mystery', 'Thriller'],
  rly: ['Reality-TV'], scf: ['Sci-Fi'], war: ['War'],
}
const genres = Object.entries(JUSTWATCH_GENRES).map(([label, code]) => ({ label, code, names: grouped[code] ?? [label] }))

const popularTitles = async (filter: PopularFilter, ctx: ExtractorServerContext) => {
  const { objectTypes, releaseYear } = filter
  const anyTitleTypeIds = [
    ...objectTypes.includes('SHOW') || !objectTypes.length ? SERIES_TYPES : [],
    ...objectTypes.includes('MOVIE') || !objectTypes.length ? FILM_TYPES : [],
  ]
  const anyGenreIds = genres.find(genre => genre.code === filter.genres?.[0])?.names
  const constraints = {
    titleTypeConstraint: { anyTitleTypeIds },
    ...anyGenreIds && { genreConstraint: { anyGenreIds } },
    ...releaseYear && { releaseDateConstraint: { releaseDateRange: { start: `${releaseYear.min}-01-01`, end: `${releaseYear.max}-12-31` } } },
  }
  type Page = { advancedTitleSearch?: { edges?: { node?: { title?: Title } }[] } }
  const data = await graphql<Page>(POPULAR_QUERY, { filter: constraints }, ctx)
  const edges = data?.advancedTitleSearch?.edges
  if (!Array.isArray(edges)) return []
  return catalogueCards(edges, edge => {
    const title = edge?.node?.title
    if (typeof title?.titleText?.text !== 'string' || !title.titleText.text.trim() || !title.titleType?.id || !anyTitleTypeIds.includes(title.titleType.id)) return
    const media = normalizeMedia(title)
    if (!media) return
    const names = new Set(title.genres?.genres?.map(genre => genre.text))
    media.genres = genres.filter(genre => genre.names.some(name => names.has(name))).map(genre => genre.label)
    const countries = title.countriesOfOrigin?.countries
    if (names.has('Animation') && countries?.length && countries.every(country => ['JP', 'CN', 'KR'].includes(country.id))) {
      media.categories.push('ANIME')
    }
    return media
  })
}

const searchApi = async (query: string, ctx: ExtractorServerContext): Promise<GQLMedia[]> => {
  const search = await graphql<{ mainSearch?: { edges?: { node?: { entity?: Title | null } | null }[] } | null }>(SEARCH_QUERY, { q: query }, ctx)
  const edges = search?.mainSearch?.edges
  return Array.isArray(edges) ? catalogueCards(edges, edge => edge?.node?.entity ? normalizeMedia(edge.node.entity) : undefined) : []
}

export const resolvers: Resolvers = {
  Subscription: {
    media: {
      subscribe: async function* (_, { input: { uri, details } }, ctx: ExtractorServerContext) {
        if (!uri || !(isUri(uri) || isAggregatedUri(uri))) return yield { media: null }
        const omdbUri = extractAggregatedUriOrigin(uri, origin)
        if (!omdbUri) return yield { media: null }
        const standalone = originsOfUri(uri).every(source => source === origin || source === 'imdb')
        const [media, translation] = await Promise.all([
          getMedia(omdbUri.id, ctx, details, standalone), translationOf(splitSeasonScopedId(omdbUri.id).showId, ctx),
        ])
        // after a film's episode copies the media's title and synopsis, which pair it with other sources' episodes
        yield { media: media && translation ? withTranslation(media, translation.language, SCORE, translation) : media ?? null }
      }
    },
    mediaPage: {
      resolve: (parent: { mediaPage: { nodes: GQLMedia[] } }) => parent.mediaPage,
      subscribe: async function* (_, { input }, ctx: ExtractorServerContext) {
        const popular = popularFilter(input)
        const nodes = input.search ? await searchApi(input.search, ctx) : popular ? await popularTitles(popular, ctx) : []
        yield { mediaPage: { nodes } }
      }
    }
  },
  Media: {
    episodes: async (parent, _, ctx: ExtractorServerContext) => {
      if (parent.origin !== origin) return parent.episodes ?? []
      if (parent.episodes?.length) return parent.episodes
      if (isMovie(parent)) return [makeMovieEpisode(parent)]
      return (await getMedia(parent.id, ctx))?.episodes ?? []
    }
  }
}
