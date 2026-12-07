// The `mediaPage` filters and sorts that can be decided from an aggregated row, kept out of
// ../resolvers/media/index.ts so they can be tested. That module reaches urql and dies under vitest
// with a CommonJS `require('react')`, which is the same reason `sameAsHandleUris` lives in
// ./aggregate.ts and `normalizeToStoreMedia` in ./normalize.ts. A filter nothing can pin is a filter
// nobody can prove empties a page, and a sort nothing can pin spent a year pointing the wrong way.

import type { Media as GQLMedia } from '../../generated/schema/types.generated'

import { site, siteAllows, siteLists, type Site } from '../../site'
import { genreKey } from '../../sources/justwatch/genres'
import { parseReleaseDate } from '../../utils/release-date'
import { SEARCH_RELEVANCE_THRESHOLD, searchRelevance, stripTitle, titleSimilarity } from '../../sources/utils'
import { idParentCandidate } from '../graph/plugins/profile'

/**
 * The subset of `MediaPageInput` decided here, as plain data.
 *
 * `search` is absent on purpose: it is scored with a wasm-backed similarity pass and is therefore
 * async, and folding it in would make every caller await a predicate that is otherwise pure.
 *
 * `status` is absent for a different and more important reason. See `applyMediaFilters`.
 */
export type MediaPageFilters = {
  categories?: readonly string[] | null
  formats?: readonly string[] | null
  status?: string | null
  season?: string | null
  seasonYear?: number | null
  genres?: readonly string[] | null
  tags?: readonly string[] | null
}

/** A season and its year as an answer named them for a row, and the share of that season it gave the row. */
export type SeasonPair = { season: string | null, seasonYear: number | null, popularity: number | null }

type Seasoned = Pick<GQLMedia, 'categories' | 'season' | 'seasonYear' | 'popularity' | 'startDate'> & { seasonPairs?: readonly SeasonPair[] }

/** The year a start names: a date written year first as it reads, AniList's (`Mon, 03 Dec 2018 00:00:00 GMT`) in UTC. */
const startYear = (date: string | null | undefined) =>
  date && /^\d{4}/.test(date) ? Number(date.slice(0, 4)) : parseReleaseDate(date)?.getUTCFullYear()

/**
 * The pair a season or a year filter matches: on the graph store any a member was listed in, the row's own first when
 * a year alone matches two, and else the row's own. A year alone matches a film or a show as the live-action sources
 * answer them, which name no season, by the year it started. Not an anime, whose year is its season's, but on
 * movies.fkn.app, which asks no anime catalogue, every film is listed by the year it came out.
 */
const listedIn = (media: Seasoned, { season, seasonYear }: MediaPageFilters, current: Site): Seasoned | SeasonPair | undefined => {
  const own = (pair: { season?: string | null, seasonYear?: number | null }) => Number(pair.season === media.season && pair.seasonYear === media.seasonYear)
  const pairs = media.seasonPairs?.length ? [...media.seasonPairs].sort((a, b) => own(b) - own(a)) : [media]
  const byStart = !season && (current === 'movie' || !media.categories?.includes('ANIME'))
  return pairs.find(pair => (!season || pair.season === season) && (!seasonYear || pair.seasonYear === seasonYear))
    ?? (byStart && startYear(media.startDate) === seasonYear ? media : undefined)
}

const labelSet = (labels: readonly string[] | null | undefined, key = (label: string) => label.toLowerCase()): Set<string> =>
  new Set((labels ?? []).map(key))

/**
 * The medias an aggregated page should keep, given the filters the caller set.
 *
 * STRICT: a filter names values, and a row that cannot show it carries one of them does not match. A
 * media with no `type` fails a format filter, a media with no genres fails a genre filter. The
 * alternative, letting an absent field pass, means a "Movies" filter lists every row no source typed,
 * which is the failure a user reads as broken.
 *
 * Genres and tags are ALL-match, case-insensitively: adding a second genre narrows, which is what
 * every browse UI does and what a user adding one expects. A genre two sources spell two ways is one
 * (`genreKey`), so Sports keeps a title JustWatch calls Sport. Formats and categories are ANY-match,
 * because they are alternatives rather than refinements.
 *
 * `status` IS filtered here, and it could only become filterable once the home page stopped using it
 * to mean something else. That page asked for RELEASING to mean "the current season", every seasonal
 * source read it that way, and a listing of a season legitimately holds runs that have not aired yet,
 * so enforcing it would have emptied a third of the front page. The home page now names its season
 * (router/home/index.tsx), which leaves this free to mean what it says.
 *
 * It is strict like the rest, and that has a real cost worth knowing: the bundled offline catalogue
 * publishes no status at all, on purpose, because its dump's own value decays within weeks (192 of 219
 * SUMMER 2026 rows read UPCOMING in a dump cut six weeks before they aired). So a status filter drops
 * every row only that catalogue describes. That is the honest answer to "which of these is airing" and
 * it is why status is a filter rather than a default.
 *
 * A season and a year match any pair in `seasonPairs`, every season a member was listed in, so a run two seasons
 * list is on both pages whichever of them a tab opened first. A row with none matches on its own pair, and a year alone
 * on its `startDate` when it is not an anime, whose year is its season's.
 *
 * The SITE comes first (src/site.ts), and it is a parameter rather than a field of `filters` because a
 * field is something any caller could widen: no page and no address can ask this past it.
 */
export const applyMediaFilters = <T extends Pick<GQLMedia, 'categories' | 'type' | 'status' | 'genres' | 'tags'> & Seasoned>(
  medias: readonly T[],
  filters: MediaPageFilters,
  current: Site = site
): T[] => {
  const categories = filters.categories ?? []
  const formats = filters.formats ?? []
  const genres = labelSet(filters.genres, genreKey)
  const tags = labelSet(filters.tags)
  const { status, season, seasonYear } = filters

  return medias.filter(media => {
    if (!siteLists(media.categories ?? [], current)) return false
    if (categories.length && !(media.categories ?? []).some(category => categories.includes(category))) return false
    if (formats.length && !(media.type && formats.includes(media.type))) return false
    if (status && media.status !== status) return false
    if ((season || seasonYear) && !listedIn(media, filters, current)) return false
    if (genres.size) {
      const carried = labelSet(media.genres, genreKey)
      for (const genre of genres) if (!carried.has(genre)) return false
    }
    if (tags.size) {
      const carried = labelSet(media.tags)
      for (const tag of tags) if (!carried.has(tag)) return false
    }
    return true
  })
}

/** A title as this site answers it: nothing for a title the site does not keep. */
export const siteMedia = <T extends Pick<GQLMedia, 'categories'>>(media: T, current: Site = site): T | undefined =>
  siteAllows(media.categories ?? [], current) ? media : undefined

/**
 * A page that names one category and nothing else is a source's own list: the movie and series home
 * rows, which only JustWatch answers, with its most popular titles. Such a page draws what the
 * sources answered and never the rest of the store, which would list under "Popular" every title of
 * that category a viewer happened to open.
 */
export const isListing = ({ search, categories, formats, status, season, seasonYear, genres, tags }: MediaPageFilters & { search?: string | null }) =>
  categories?.length === 1 && !search && !status && !season && !seasonYear && !formats?.length && !genres?.length && !tags?.length

/**
 * Rows in the order the sources answered them, each placed by the first of its uris answered: its own, a member's
 * (SAME_AS), or the show a season card stands in for (PART_OF), since a listed show the store holds a season of is
 * drawn as that season.
 */
export const inAnswerOrder = <T extends { uri: string, handles?: { relation: string, node: { uri: string } }[] | null }>(
  rows: readonly T[],
  answered: readonly string[]
): T[] => {
  const rank = new Map(answered.map((uri, index) => [uri, index]))
  const place = (row: T) => Math.min(
    rank.get(row.uri) ?? Infinity,
    ...(row.handles ?? [])
      .filter(handle => handle.relation === 'SAME_AS' || handle.relation === 'PART_OF')
      .map(handle => rank.get(handle.node.uri) ?? Infinity)
  )
  return [...rows].sort((a, b) => place(a) - place(b))
}

type Hit = Pick<GQLMedia, 'seasonYear' | 'startDate' | 'covers' | 'banners' | 'handles'>

const isThin = (media: Hit): boolean =>
  !media.seasonYear && !media.startDate && !media.covers.length && !media.banners.length &&
  new Set(media.handles.map(handle => handle.node.origin)).size < 2

/**
 * Search hits in the order given, those with no year, no picture and no handle naming a second source moved after
 * every other, never dropped, as one can be the title sought.
 */
export const thinLast = <T extends Hit>(medias: readonly T[]): T[] =>
  [...medias.filter(media => !isThin(media)), ...medias.filter(isThin)]

/**
 * The rows less every season whose live-action show is among them: the show stands for its seasons, and a search over
 * a store holding the season the show was opened at listed both. A season is told by its own ids, each source's
 * extending the show's (`tmdb:<show>-s<n>`, `nf:<title>-<n>`), and not by what the graph attached it to: a season a
 * source answered alone is attached to nothing yet, and a film a title match hung under a show is no season. An anime
 * show is hidden behind its runs where it has any, and is left as it is. `members` is the graph store's.
 */
const lessShownSeasons = <T extends { _id?: unknown, categories?: readonly string[] | null, members?: readonly string[] }>(
  rows: readonly T[]
): T[] => {
  const showOf = new Map(rows
    .filter(row => !(row.categories ?? []).includes('ANIME'))
    .flatMap(row => (row.members ?? []).map(uri => [uri, row._id] as const)))
  return rows.filter(row => !(row.members ?? []).some(uri => {
    const show = showOf.get(idParentCandidate(uri) ?? '')
    return show !== undefined && show !== row._id
  }))
}

/**
 * The rows a page keeps, a listing's in the order its sources answered them. On a page of a season or a year each
 * reads as listed there, with the season, year and share of the pair it matched: a show two seasons list is labelled
 * and ranked as the page's own on both.
 */
export const pageRows = <T extends Pick<GQLMedia, 'uri' | 'handles' | 'categories' | 'type' | 'status' | 'genres' | 'tags'> & Seasoned>(
  rows: readonly T[],
  input: MediaPageFilters & { search?: string | null },
  answered: readonly string[],
  current: Site = site
): T[] => applyMediaFilters(isListing(input) ? inAnswerOrder(rows, answered) : rows, input, current).map(row => {
  const pair = (input.season || input.seasonYear) && listedIn(row, input, current)
  return pair && pair !== row ? { ...row, season: pair.season, seasonYear: pair.seasonYear, popularity: pair.popularity } : row
})

const primaryTitle = (media: GQLMedia) => stripTitle(media.titles?.[0]?.title ?? '')

/**
 * A page as `mediaPage` draws it, the same on both stores: `pageRows`, a search's relevance cut and order, the seasons
 * whose show is drawn left off, then the sorts. It runs after the hide, which on the graph path is store-wide and
 * written into the cluster: dropping a run before the hide leaves its container behind as an orphan card. A season
 * is left off only after the cut, as a show the search drops stands for none of its seasons.
 */
export const sortPage = async <T extends GQLMedia & Seasoned>(
  rows: readonly T[],
  input: MediaPageFilters & { search?: string | null, sorts?: readonly string[] | null },
  answered: readonly string[],
  current: Site = site
): Promise<T[]> => {
  let page = pageRows(rows, input, answered, current)
  const { search } = input
  if (search) {
    const queryKey = stripTitle(search)
    const scored = await Promise.all(page.map(async media => {
      const titles = (media.titles ?? []).map(title => title.title)
      return {
        media,
        score: await searchRelevance(search, titles),
        exact: Boolean(queryKey) && titles.some(title => stripTitle(title) === queryKey),
        similarity: titles.length ? Math.max(...await Promise.all(titles.map(title => titleSimilarity(search, title)))) : 0,
      }
    }))
    page = thinLast(scored
      .filter(entry => entry.score >= SEARCH_RELEVANCE_THRESHOLD)
      .sort((a, b) =>
        b.score - a.score
        || (b.media.followers ?? 0) - (a.media.followers ?? 0)
        || Number(b.exact) - Number(a.exact)
        || b.similarity - a.similarity
        || (b.media.averageScore ?? 0) - (a.media.averageScore ?? 0)
        || primaryTitle(a.media).localeCompare(primaryTitle(b.media))
        || (b.media.startDate ?? '').localeCompare(a.media.startDate ?? '')
        || a.media.uri.localeCompare(b.media.uri))
      .map(entry => entry.media))
  }
  return applyMediaSorts(lessShownSeasons(page), input)
}

// Nulls are decided BEFORE the direction, so reversing the order does not reverse where an unranked
// row lands. A media with no count is unranked rather than unpopular, so it sorts last either way, the
// same call `relation-labels.ts` makes for a relation the list does not name.
const compareCount = (a: number | null | undefined, b: number | null | undefined, direction: 1 | -1) => {
  if (a == null) return b == null ? 0 : 1
  if (b == null) return -1
  return (a - b) * direction
}

/**
 * The page in the order `sorts` names, applied left to right so the last member decides.
 *
 * `POPULARITY` is ASCENDING and `POPULARITY_DESC` DESCENDING, which is what the `X` / `X_DESC` pair
 * means everywhere it appears, AniList's own `MediaSort` included: this enum holds two of its members
 * and `sources/anilist/extractor.ts` sends `POPULARITY_DESC` upstream to get the most popular first.
 *
 * On a page of one season (the input names `season` and `seasonYear`) popular means `popularity`, the
 * share of the season, which ranks a show only Kitsu counts beside one MyAnimeList counts; ties and the
 * media with none go by `followers`.
 * Across seasons it means `followers` alone: a share of one season says nothing about another, and a
 * genre listing would put the few shows an earlier season page shared out above every other.
 *
 * A media with no value sorts LAST in both directions.
 *
 * Returns a new array. The input is left alone so a caller can keep the unsorted page.
 */
export const applyMediaSorts = <T extends Pick<GQLMedia, 'popularity' | 'followers'>>(
  medias: readonly T[],
  { sorts, season, seasonYear }: { sorts?: readonly string[] | null, season?: string | null, seasonYear?: number | null }
): T[] => {
  const oneSeason = Boolean(season && seasonYear)
  const sorted = [...medias]
  const by = (direction: 1 | -1) => (a: T, b: T) =>
    (oneSeason ? compareCount(a.popularity, b.popularity, direction) : 0) || compareCount(a.followers, b.followers, direction)
  for (const sort of sorts ?? []) {
    if (sort === 'POPULARITY') sorted.sort(by(1))
    else if (sort === 'POPULARITY_DESC') sorted.sort(by(-1))
  }
  return sorted
}
