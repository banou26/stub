import type { ExtractorServerContext } from '../../worker/extractor'
import { hasCoverImage } from '../cover'
import { airedDate } from '../aired-date'
import { percentScore } from '../average-score'
import { withSeasonPopularity } from '../popularity'
import type { Resolvers, Media as GQLMedia, MediaCategory as GQLMediaCategory, MediaPageInput, RequestContext } from '../../generated/schema/types.generated'
import { MediaRelation as GQLMediaRelation, MediaStatus as GQLMediaStatus, MediaType as GQLMediaType } from '../../generated/graphql'
import { extractAggregatedUriOrigin, isAggregatedUri, isUri } from '../../utils/uri'
import { ExternalLinkType, Maybe, Media, MediaExternalLink, MediaStatus, MediaTag, Page } from './types'
import { desc, img, makeEpisode, makeMedia, makeMovieEpisode, normalizePage } from '../utils'
import { MEDIA_SEASONS, MediaSeasonName } from '../season'
import { createAnilistFrontendSession } from './frontend'
import { FRANCHISE_EDGES, foldFranchises, franchiseDate, publishedDate, recommendedPicks } from './franchise'
import { ANILIST_KINDS, scheduledEpisodes, type AnilistType } from './kinds'
import { anilistTitles } from './titles'
import { languageCode, type SourceCredits, type SourcePerson } from '../credits'
import { readingHandles } from '../reading/links'
import { BOOK_CATEGORIES, BOOK_CATEGORY_OF, bookCategoryOf, isWebtoon } from '../../worker/graph/plugins/origins'

export const icon = 'https://anilist.co/img/icons/favicon-32x32.png'
export const originUrl = 'https://anilist.co'
export const categories = ['ANIME', 'SERIES', 'MOVIE', ...BOOK_CATEGORIES] as const
export const name = 'AniList'
export const origin = 'anilist'
export const official = true
export const metadataOnly = true
export const isApiOnly = false
export const supportedUris = ['anilist']

const MEDIA_FIELDS = `
  id
  idMal
  title {
    romaji
    native
    english
  }
  startDate {
    year
    month
    day
  }
  endDate {
    year
    month
    day
  }
  season
  seasonYear
  status
  format
  type
  genres
  tags {
    name
    isMediaSpoiler
    isGeneralSpoiler
  }
  synonyms
  duration
  popularity
  episodes
  source(version: 2)
  averageScore
  siteUrl
  description
  bannerImage
  coverImage {
    medium
    large
    extraLarge
    color
  }
  trailer {
    id
    site
    thumbnail
  }
  airingSchedule {
    edges {
      node {
        airingAt
        episode
        id
        media {
          id
          idMal
        }
        mediaId
        timeUntilAiring
      }
    }
  }
  nextAiringEpisode {
    airingAt
    episode
  }
`

/**
 * The one browse, covering search and every filter a `mediaPage` input can name.
 *
 * Every argument is optional, so an unnamed filter is an absent variable rather than a second query.
 *
 * `type: ANIME` is fixed rather than a variable: the season query this replaces omitted it, and a
 * Page with no type argument answers manga formats too.
 *
 * `top`, asked with `$top`, is the season's most followed work AniList does not mark adult, whatever
 * else the browse narrows on, in the same request so it costs none of the per minute budget.
 */
const animeBrowseQuery = (season: boolean) => `
  query (
    $search: String
    $season: MediaSeason
    $seasonYear: Int
    $format_in: [MediaFormat]
    $status: MediaStatus
    $genre_in: [String]
    $tag_in: [String]
    $sort: [MediaSort]
    $page: Int
    $top: Boolean = false
  ) {
    Page(page: $page) {
      pageInfo {
        lastPage
        hasNextPage
        total
      }
      media(
        type: ANIME
        search: $search
        season: $season
        seasonYear: $seasonYear
        format_in: $format_in
        status: $status
        genre_in: $genre_in
        tag_in: $tag_in
        sort: $sort
      ) {
        isAdult${season ? '\n        studios(isMain: true) { nodes { name } }' : ''}
        ${MEDIA_FIELDS.split('\n').join('\n      ')}
      }
    }
    top: Page(perPage: 1) @include(if: $top) {
      media(type: ANIME, season: $season, seasonYear: $seasonYear, isAdult: false, sort: POPULARITY_DESC) {
        popularity
      }
    }
  }
`

/**
 * What a related work needs to be drawn without being fetched.
 *
 * Deliberately NOT `MEDIA_FIELDS`: a franchise is dozens of entries, this would recurse if it carried
 * `relations` itself, and a relation card shows a cover, a title, a format and a status. Everything
 * else waits until somebody opens that work, at which point it is an ordinary media request.
 */
const RELATION_NODE_FIELDS = `
  id
  idMal
  type
  format
  status
  episodes
  siteUrl
  title {
    romaji
    english
    native
  }
  coverImage {
    medium
    large
    color
  }
  startDate {
    year
    month
    day
  }
`

type AskedBy = 'id' | 'idMal'

/**
 * Relations, external links and a book's counts and country ride on the SINGLE media query only, never on the browse
 * query. So does the adult mark, which Post to Social's 18+ reads, where the browse asks it for itself.
 *
 * The browse query runs for every card of a season listing, and none of them draws a relation. Asking
 * there would multiply a listing's payload by the size of each franchise for something nothing reads.
 *
 * `relationType(version: 2)` rather than the bare field: version 1 is AniList's older vocabulary,
 * where what is now SOURCE was reported as ADAPTATION in the other direction.
 *
 * Asked by AniList's id, or by a MyAnimeList manga id, which only `type: MANGA` keeps from naming the anime that
 * MyAnimeList numbers the same.
 */
const mediaQuery = (credits: string, by: AskedBy = 'id') => `
  query GetMedia ($${by}: Int) {
    Media(${by === 'id' ? 'id: $id' : 'idMal: $idMal, type: MANGA'}) {
      ${MEDIA_FIELDS.split('\n').join('\n    ')}
      chapters
      volumes
      countryOfOrigin
      isAdult
      externalLinks {
        site
        siteId
        url
        type
        icon
        isDisabled
        language
      }
      upcoming: airingSchedule(notYetAired: true, perPage: 25) {
        nodes {
          episode
          airingAt
        }
      }
      relations {
        edges {
          relationType(version: 2)
          node {
            ${RELATION_NODE_FIELDS.split('\n').join('\n            ')}
            relations {
              edges {
                relationType(version: 2)
                node {
                  ${RELATION_NODE_FIELDS.split('\n').join('\n                  ')}
                }
              }
            }
          }
        }
      }${credits}
    }
  }
`

/**
 * The title page's form, a different body from the modal's, so the modal never pays for it: 85 KB
 * against 23 KB on Frieren. AniList pages credits at 25 and the page asks no more. No language
 * argument on `voiceActors`, so every dub comes back.
 */
const CREDITS = `
      characters(page: 1, perPage: 25, sort: [ROLE, RELEVANCE, ID]) {
        edges {
          role
          node {
            id
            name {
              full
              native
              alternative
            }
            image {
              large
            }
            siteUrl
            age
            gender
          }
          voiceActors(sort: [RELEVANCE, ID]) {
            id
            name {
              full
            }
            image {
              large
            }
            siteUrl
            languageV2
          }
        }
      }
      staff(page: 1, perPage: 25, sort: [RELEVANCE, ID]) {
        edges {
          role
          node {
            id
            name {
              full
            }
            image {
              large
            }
            siteUrl
          }
        }
      }
      studios(isMain: true) {
        nodes {
          name
        }
      }
      recommendations(perPage: 12, sort: [RATING_DESC, ID]) {
        nodes {
          rating
          mediaRecommendation {
            ${RELATION_NODE_FIELDS.split('\n').join('\n            ')}
            isAdult
            relations {
              edges {
                relationType(version: 2)
                node {
                  id
                }
              }
            }
          }
        }
      }`

const GET_MEDIA: Record<AskedBy, string> = { id: mediaQuery(''), idMal: mediaQuery('', 'idMal') }
const GET_MEDIA_CREDITS: Record<AskedBy, string> = { id: mediaQuery(CREDITS), idMal: mediaQuery(CREDITS, 'idMal') }

// Below MyAnimeList and AniZip (0.9). The default merge prefers AniList portraits separately
// in graph/plugins/fields.ts so that titles, descriptions and other fields keep this score.
const SCORE = 0.8

// below every other source's banner, JustWatch's 0.1 backdrops included (a tie goes to the higher scored
// member, AniList), so it stands in only where no other source has one: AniList's is a 1900x400 strip, and
// at 0.8 the title page kept it over Kitsu's 3840x1129 for Witch on the Holy Night and 2896x876 for Dragon
// Ball Super: Beerus (measured 2026-10-25)
const BANNER_SCORE = 0.05

/** What this source knows about the run it is describing, handed to the origin it asks. */
type RunEvidence = { startDate?: string, titles: string[], episodeCount?: number }

// The show id comes off AniList's own externalLinks, a first-party mapping and not a fuzzy union, so
// WHICH SHOW is settled here and the answering source settles which season. Until 2026-09-05 this
// called crunchyroll's `closestSeason` directly and took the nearest season inside 45 days; Rule 1 of
// `pickSimilarSeason` refuses when two seasons sit inside the window (two cours released together), so
// this path loses that hit and gains the fold and year vetoes it never had.
const siteMappings = [
  {
    siteId: 5,
    mapper: async (
      externalLink: MediaExternalLink,
      evidence: RunEvidence,
      requestContext: RequestContext | null | undefined,
      context: ExtractorServerContext
    ): Promise<GQLMedia | undefined> => {
      const match = externalLink.url?.match(/https:\/\/www\.crunchyroll\.com\/series\/(\w+)/)
      const crunchyrollSeriesId = match?.[1]
      if (!crunchyrollSeriesId) return undefined
      const answer = await context.similarMedia('cr', {
        showId: crunchyrollSeriesId,
        startDate: evidence.startDate,
        titles: evidence.titles,
        episodeCount: evidence.episodeCount,
        context: requestContext ?? undefined
      })
      // attached by IDENTITY alone. The funnel's answer is the selection in worker/similar-document.ts,
      // a partial view of crunchyroll's row, and a handle node is written to the store as a row: its
      // titles, one field each, replaced crunchyroll's own of equal length, language and score gone
      // (2026-09-05). Crunchyroll's insertion is the row; this handle only names it.
      return answer && makeMedia({ origin: answer.origin, id: answer.id, url: answer.url, scope: answer.scope })
    }
  }
]

type AnilistResponse<T> = {
  data?: T | null
  errors?: { message?: string, status?: number }[]
}

/**
 * Use the frontend alone during an explicit service pause or when it answered in
 * place of the public API. A network interruption affecting both must leave Retry usable.
 */
const PUBLIC_API_RETRY_MS = 5 * 60 * 1000
let publicApiDownUntil = 0

/**
 * One frontend session for the module, so the CSRF pair is acquired once rather than per query.
 *
 * The fetch is read at call time rather than captured, because the session outlives any single
 * request context. In practice every context shares the one bridge in ../../worker/fetch.ts, so
 * this only ever guards against that stopping being true.
 */
let latestFetch: ExtractorServerContext['fetch'] | undefined
const frontend = createAnilistFrontendSession((input, init) => {
  if (!latestFetch) throw new Error('AniList frontend: queried before any request context bound a fetch')
  return latestFetch(input, init)
})

// AniList reports failures with an HTTP 200 and a `{ data: null, errors: [...] }` body, rate limits above all
const fetchPublicAnilist = async <T>({ query, variables }: { query: string, variables: any }, context: ExtractorServerContext, optional = false): Promise<T | undefined> => {
  const response = await context.fetch('https://graphql.anilist.co/', {
    method: 'POST',
    ...optional ? { retry: false as const, signal: context.request?.signal } : {},
    // The public API meters per source address, 30 a minute measured. A page asks it from the browser
    // (worker/direct-fetch.ts), so those are the viewer's own; the link preview relays it, where every
    // preview behind one FKN node would share them, and spreading across nodes multiplies it by the
    // fleet. The frontend fallback is NOT spread: its CSRF pair was minted through one node and
    // anilist.co may well bind it to the address, which is not something to find out from a gate
    // refusal in production.
    spread: true,
    headers: {
      'content-type': 'application/json'
    },
    body: JSON.stringify({
      query,
      variables
    })
  })
  const body = await response.json().catch(() => undefined) as AnilistResponse<T> | undefined
  if (body?.errors?.length) {
    const reason = body.errors.map(error => error.message).filter(Boolean).join('; ')
    console.error(`AniList request failed (HTTP ${response.status}): ${reason || 'no message'}`)
  }
  if (body?.data == null) {
    if (!body?.errors?.length) console.error(`AniList returned no data (HTTP ${response.status})`)
    if (!optional) {
      const now = Date.now()
      const retry = response.headers?.get('retry-after')
      const until = retry && !Number.isFinite(Number(retry)) ? Date.parse(retry) : now + Number(retry) * 1000
      const paused = [response.status, ...body?.errors?.map(error => error.status) ?? []].some(status => status === 403 || status === 429)
      if (until > now || paused) publicApiDownUntil = Math.max(publicApiDownUntil, until > now ? until : now + PUBLIC_API_RETRY_MS)
    }
    return undefined
  }
  return body.data
}

/**
 * The public API, falling back to AniList's own frontend endpoint when it is not answering.
 *
 * Measured 2026-08-16: graphql.anilist.co returned 403 "The AniList API has been temporarily
 * disabled due to severe stability issues" to everyone, while anilist.co/graphql served this exact
 * query with every field populated. See ./frontend.ts for what the fallback has to satisfy.
 */
const fetchAnilist = async <T>(request: { query: string, variables: any }, context: ExtractorServerContext): Promise<T | undefined> => {
  latestFetch = context.fetch
  if (Date.now() < publicApiDownUntil) return frontend.query<T>(request)
  const data = await fetchPublicAnilist<T>(request, context).catch(() => undefined)
  if (data != null) return data
  const fallback = await frontend.query<T>(request)
  if (fallback != null && Date.now() >= publicApiDownUntil) publicApiDownUntil = Date.now() + PUBLIC_API_RETRY_MS
  return fallback
}

const FALLBACK_EPISODE_SCORE = 0.1

const fallbackEpisodes = (media: Media, normalized: GQLMedia, startDate: string | undefined) => {
  if (media.status === MediaStatus.NotYetReleased) return []
  if ((media.format === 'MOVIE' || media.format === 'SPECIAL') && media.episodes === 1) {
    return [makeMovieEpisode({
      ...normalized,
      score: FALLBACK_EPISODE_SCORE,
      titles: (normalized.titles ?? []).map(title => ({ ...title, score: FALLBACK_EPISODE_SCORE })),
      descriptions: (normalized.descriptions ?? []).map(entry => ({ ...entry, score: FALLBACK_EPISODE_SCORE })),
      shortDescriptions: (normalized.shortDescriptions ?? []).map(entry => ({ ...entry, score: FALLBACK_EPISODE_SCORE })),
      covers: (normalized.covers ?? []).map(cover => ({ ...cover, score: FALLBACK_EPISODE_SCORE })),
    }, { url: undefined, releaseDate: startDate })]
  }
  if (media.episodes != null && media.episodes > 1) {
    return scheduledEpisodes(media.episodes, media.airingSchedule)
      .map(([episodeNumber, airingAt]) => makeEpisode({
        origin,
        id: `${media.id}-${episodeNumber}`,
        mediaUri: normalized.uri,
        score: FALLBACK_EPISODE_SCORE,
        episodeNumber,
        releaseDate: new Date(airingAt * 1000).toISOString(),
      }))
  }
  return []
}

const fetchMedia = async (
  [by, id]: [AskedBy, number],
  context: ExtractorServerContext,
  requestContext?: RequestContext | null,
  details?: boolean | null
): Promise<GQLMedia | undefined> => {
  const query = (details ? GET_MEDIA_CREDITS : GET_MEDIA)[by]
  const data = await fetchAnilist<{ Media: Media }>({ query, variables: { [by]: id } }, context)
  if (!data?.Media) return undefined

  // The same date `normalizeMedia` publishes, rather than a second one built here. A date hand-rolled
  // here fabricated a day (`day ?? 1` invents the 1st for the 2355 of 29722 entries whose day AniList
  // does not know, while `airedDate` finds the airing schedule's episode 1 timestamp in exactly that
  // case) and built it in local time (`new Date(y, m, d)` rolls day 4 back to `Fri, 03 Jul 2026
  // 15:00:00 GMT` under JST; `airedDate` uses Date.UTC throughout).
  const evidence: RunEvidence = {
    startDate: airedDate(data.Media.startDate, data.Media.airingSchedule, 'first'),
    titles: [data.Media.title?.english, data.Media.title?.romaji, data.Media.title?.native].filter((title): title is string => Boolean(title)),
    episodeCount: data.Media.episodes ?? undefined
  }

  const externalLinks = data.Media.externalLinks
    ?.filter((link): link is NonNullable<typeof link> => Boolean(link))
    .filter(externalLink => externalLinkHasSiteId(externalLink))
    ?? []

  const handles = (await Promise.all(
    externalLinks.map(async (externalLink) => {
      const mapper = siteMappings.find(m => m.siteId === externalLink.siteId)
      if (!mapper) return undefined
      try {
        return await mapper.mapper(externalLink, evidence, requestContext, context)
      } catch (error) {
        console.error(`anilist mapper for siteId ${externalLink.siteId} failed:`, error)
        return undefined
      }
    })
  )).filter((handle): handle is GQLMedia => Boolean(handle))

  const media = normalizeMedia(data.Media, handles)
  const episodes = fallbackEpisodes(data.Media, media, media.startDate ?? undefined)
  if (episodes.length) media.episodes = episodes
  return media
}

const fetchBrowsePage = (type: AnilistType, variables: BrowseVariables, page: number, context: ExtractorServerContext) =>
  fetchAnilist<{ Page: Page, top?: Page }>({
    query: variables.season && !variables.search ? SEASON_BROWSE_QUERY : BROWSE_QUERIES[type],
    variables: { ...variables, page },
  }, context)

// AniList mixes both kinds of comics. The home carousel needs illustrated
// manga. Search also includes books that have only portraits.
const rankedBooks = async (first: Page | undefined, { variables, shelf, webtoons }: Browse, context: ExtractorServerContext) => {
  const target = webtoons ? 1 : shelf === 'TRENDING' ? 7 : 0
  const books = new Map<number, Media>()
  let matches = 0
  let page = first
  for (let n = 1; page?.media?.length && n <= 3; n++) {
    for (const book of page.media) {
      if (!book?.id || book.isAdult || books.has(book.id)) continue
      if (shelf === 'RECENT') {
        const date = publishedDate(book.startDate)
        if (!date || date.length !== 10 || book.status === MediaStatus.NotYetReleased) continue
        const day = Number(date.replaceAll('-', ''))
        if (!(day > variables.startDate_greater! && day < variables.startDate_lesser!)) continue
      }
      books.set(book.id, book)
      const comic = isWebtoon({ type: bookType(book.format), countryOfOrigin: book.countryOfOrigin })
      if (webtoons ? comic : !comic && hasCoverImage(book.bannerImage)) matches++
    }
    const more = page.pageInfo?.hasNextPage ?? (page.pageInfo?.lastPage ?? 1) > n
    if (!more || n === 3 || matches >= target || context.request?.signal.aborted || Date.now() < publicApiDownUntil) break
    const answer = await fetchPublicAnilist<{ Page: Page }>({
      query: BOOK_BROWSE_QUERY, variables: { ...variables, page: n + 1 },
    }, context, true).catch(() => undefined)
    page = answer?.Page
  }
  return [...books.values()]
}

/**
 * One browse, paged.
 *
 * THE PAGE COUNT IS A BUDGET, not a style choice: AniList answers 30 requests a minute per address
 * (measured in scripts/measure-start-date-window.mjs), the viewer's own, and a single listing that
 * spent more of it would starve every other call in the same minute. So a filtered browse takes 3
 * pages, which `sort` makes the 150 most popular rather than an arbitrary slice, and a search takes 1,
 * since its own ranking already puts the answer on the first page. Reading shelves use one page
 * each unless Webtoons is empty or Manga Trending needs more candidates for the carousel.
 *
 * A season listed without a search leaves out what AniList marks adult, after the read, as the bundled
 * season does with the same 150 (scripts/season-popularity.mjs), and so does a listing of books without a search,
 * which home's Popular reads row is. A browse of one season sets `popularity` over the season's `top`, never over its
 * own first row: a genre's or a format's most followed work is not the season's, and a share of it would overstate
 * every row.
 */
const browse = async (request: Browse, context: ExtractorServerContext) => {
  const { type, variables, shelf } = request
  const data = await fetchBrowsePage(type, type === 'ANIME' ? { ...variables, top: Boolean(variables.season && variables.seasonYear) } : variables, 1, context)
  const lastPage = data?.Page?.pageInfo?.lastPage
  const most = data?.top?.media?.[0]?.popularity
  const listing = !variables.search && (Boolean(variables.season) || type === 'MANGA')

  const rows = await normalizePage(
    shelf ? await rankedBooks(data?.Page, request, context) : [
      ...data?.Page?.media ?? [],
      ...!variables.search && lastPage
        ? (await Promise.all(
          Array.from({ length: Math.min(2, lastPage - 1) }, (_, i) => fetchBrowsePage(type, variables, i + 2, context).then(data => data?.Page?.media ?? []))
        )).flat()
        : []
    ].filter(media => !listing || !media?.isAdult),
    media => normalizeMedia(media as Media),
    'AniList browse'
  )
  return most ? withSeasonPopularity(rows, most) : rows
}

const externalLinkHasSiteId =
  (externalLink: Maybe<MediaExternalLink>): externalLink is MediaExternalLink & { siteId: number } =>
    Boolean(externalLink?.siteId)

// A tag names a theme, and AniList flags the ones that name a twist instead. Those are kept out of `tags`, which reach
// a listing, where a row is read before the show is watched, and go to `spoilerTags`, which only Post to Social reads.
const isSpoiler = (tag: MediaTag) => Boolean(tag.isMediaSpoiler || tag.isGeneralSpoiler)

// AniList spells the four seasons exactly as the schema does, so this is a guard rather than a
// mapping: an upstream value the schema has no member for is dropped instead of reaching the store.
const knownSeason = (season: Maybe<string> | undefined): MediaSeasonName | undefined =>
  MEDIA_SEASONS.find(name => name === season)

/**
 * The relation names this store understands, which are AniList's own under `version: 2`.
 *
 * Checked against the list rather than passed through, because an unknown value would reach a
 * non-null enum field in the graphql layer and null the whole media payload with it. A name nobody
 * here knows is carried as OTHER, which is what the reader would have been told anyway.
 */
const RELATIONS = new Set([
  'ADAPTATION', 'PREQUEL', 'SEQUEL', 'PARENT', 'SIDE_STORY', 'CHARACTER', 'SUMMARY',
  'ALTERNATIVE', 'SPIN_OFF', 'SOURCE', 'COMPILATION', 'CONTAINS', 'OTHER',
])

/**
 * Every work AniList says this one is related to, as edges a card or a graph node can be drawn from.
 *
 * The node is a SNAPSHOT of another work rather than a row this store has fetched, so it is built at
 * the SAME score as everything else here: if the reader opens it, the ordinary media path answers with
 * the real row and this contributes nothing it should not.
 *
 * Non-anime relations are KEPT. The novel a show adapts and the manga beside it are most of what a
 * relations list is for, and dropping them would leave the common case (a light novel adaptation with
 * one sequel) showing one entry. They carry no `type`, which is anime formats only, and their kind
 * travels on the edge's `format` instead.
 */
const normalizeRelations = (media: Media) =>
  (media.relations?.edges ?? [])
    .flatMap(edge => {
      const node = edge?.node
      if (!node?.id) return []
      const relation = String(edge?.relationType ?? '')
      return [{
        relation: (RELATIONS.has(relation) ? relation : 'OTHER') as GQLMediaRelation,
        format: node.format ?? undefined,
        node: makeMedia(snapshotOf(node)),
      }]
    })

/** Another work as a card draws it, out of `RELATION_NODE_FIELDS`. */
const snapshotOf = (node: Media) => ({
  origin,
  id: node.id.toString(),
  url: node.siteUrl ?? undefined,
  score: SCORE,
  episodeCount: node.episodes ?? undefined,
  startDate: franchiseDate(node.startDate),
  titles: anilistTitles(node.title, SCORE),
  covers:
    hasCoverImage(node.coverImage?.large)
      ? [{ language: 'jp', url: node.coverImage.large, color: node.coverImage.color ?? undefined, score: SCORE }]
      : [],
  status:
    node.status === MediaStatus.NotYetReleased ? GQLMediaStatus.NotYetReleased
    : node.status === MediaStatus.Releasing ? GQLMediaStatus.Releasing
    : node.status === MediaStatus.Finished ? GQLMediaStatus.Finished
    : undefined,
})

/**
 * The works AniList's users recommend beside this one, as `foldFranchises` keeps them. Each carries its MyAnimeList
 * id, which the merge joins MyAnimeList's own picks on.
 */
const normalizeRecommendations = (media: Media) =>
  foldFranchises(recommendedPicks(media.recommendations?.nodes ?? [])).map(({ pick, rating }) => ({
    rating,
    node: makeMedia({
      ...snapshotOf(pick),
      type: typed(kindOf(pick.type), pick.format).type,
      handles: malHandles(kindOf(pick.type), pick.idMal),
    }),
  }))

/** How far a franchise walk may run. Two hops is what the query fetches; this guards the traversal. */
const FRANCHISE_HOPS = 2

type AnilistRelated = NonNullable<NonNullable<NonNullable<Media['relations']>['edges']>[number]>

/**
 * Every work in one series, and the arrows between them, out of the two hops the query fetched.
 *
 * Breadth first from the media itself, following only `FRANCHISE_EDGES`, deduplicated by uri. AniList
 * publishes BOTH directions of a pair (108465 says SEQUEL to 127720, and 127720 says PREQUEL back),
 * so an edge set built without dedup draws every arrow twice; the pair is keyed on from, to and
 * relation together, which keeps a genuine second relationship between the same two works.
 *
 * Answers `undefined` rather than an empty graph when there is nothing to draw, so a media with no
 * relations renders no panel instead of an empty one.
 */
const buildFranchise = (media: Media) => {
  const uriOf = (id: number | string) => `${origin}:${id}`
  const nodes = new Map<string, ReturnType<typeof franchiseNode>>()
  const edges = new Map<string, { from: string, to: string, relation: GQLMediaRelation }>()

  const relationsOf = (node: { relations?: Media['relations'] }): AnilistRelated[] =>
    ((node.relations?.edges ?? []).filter(Boolean) as AnilistRelated[])

  const add = (node: Parameters<typeof franchiseNode>[0]) => {
    const uri = uriOf(node.id!)
    if (!nodes.has(uri)) nodes.set(uri, franchiseNode(node))
    return uri
  }

  add(media as Parameters<typeof franchiseNode>[0])
  let frontier: { uri: string, node: { id?: number | null, relations?: Media['relations'] } }[] =
    [{ uri: uriOf(media.id), node: media }]

  for (let hop = 0; hop < FRANCHISE_HOPS && frontier.length; hop++) {
    const next: typeof frontier = []
    for (const current of frontier) {
      for (const edge of relationsOf(current.node)) {
        const node = edge.node
        const relation = String(edge.relationType ?? '')
        if (!node?.id || !FRANCHISE_EDGES.has(relation)) continue
        const to = add(node as Parameters<typeof franchiseNode>[0])
        const key = `${current.uri}\u0000${to}\u0000${relation}`
        if (!edges.has(key)) edges.set(key, { from: current.uri, to, relation: relation as GQLMediaRelation })
        next.push({ uri: to, node })
      }
    }
    frontier = next
  }

  // one node is the media itself, so a graph of one is a media with nothing to draw
  if (nodes.size < 2) return undefined
  return { nodes: [...nodes.values()], edges: [...edges.values()] }
}

const franchiseNode = (node: { id?: number | null, format?: string | null, status?: MediaStatus | null, episodes?: number | null, startDate?: { year?: number | null, month?: number | null, day?: number | null } | null, title?: Media['title'], coverImage?: Media['coverImage'] }) => ({
  uri: `${origin}:${node.id}`,
  format: node.format ?? undefined,
  episodeCount: node.episodes ?? undefined,
  startDate: publishedDate(node.startDate),
  status:
    node.status === MediaStatus.NotYetReleased ? GQLMediaStatus.NotYetReleased
    : node.status === MediaStatus.Releasing ? GQLMediaStatus.Releasing
    : node.status === MediaStatus.Finished ? GQLMediaStatus.Finished
    : undefined,
  titles: anilistTitles(node.title, SCORE),
  covers:
    hasCoverImage(node.coverImage?.large)
      ? [{ language: 'jp', url: node.coverImage.large, color: node.coverImage.color ?? undefined, score: SCORE }]
      : [],
})

const CHARACTER_ROLES = ['MAIN', 'SUPPORTING', 'BACKGROUND'] as const

type AnilistPerson = { id: number, name?: Maybe<{ full?: Maybe<string> }>, image?: Maybe<{ large?: Maybe<string> }>, siteUrl?: Maybe<string> }

const personOf = (staff: Maybe<AnilistPerson> | undefined): SourcePerson | undefined =>
  staff?.id && staff.name?.full
    ? { id: `${origin}:${staff.id}`, name: staff.name.full, image: staff.image?.large ?? undefined, url: staff.siteUrl ?? undefined }
    : undefined

// AniList writes an age it does not know as "Unknown", in English whatever the language shown
const knownAge = (age: string | null | undefined): string | undefined => {
  const trimmed = age?.trim()
  return trimmed && trimmed.toLowerCase() !== 'unknown' ? trimmed : undefined
}

/** The credits the details query asked for, or nothing when it was not asked. */
const normalizeCredits = (media: Media): SourceCredits | undefined => {
  if (!media.characters && !media.staff) return undefined
  return {
    characters: (media.characters?.edges ?? []).flatMap(edge => {
      const node = edge?.node
      if (!node?.id || !node.name?.full) return []
      return [{
        id: `${origin}:${node.id}`,
        names: [node.name.full, ...(node.name.alternative ?? []).filter((name): name is string => Boolean(name))],
        image: node.image?.large ?? undefined,
        url: node.siteUrl ?? undefined,
        role: CHARACTER_ROLES.find(role => role === edge?.role),
        age: knownAge(node.age),
        gender: node.gender?.trim() || undefined,
        voiceActors: (edge?.voiceActors ?? []).flatMap(actor => {
          const person = personOf(actor)
          return person && actor?.languageV2 ? [{ language: languageCode(actor.languageV2), person }] : []
        }),
      }]
    }),
    staff: (media.staff?.edges ?? []).flatMap(edge => {
      const person = personOf(edge?.node)
      return person ? [{ person, roles: edge?.role ? [edge.role] : [] }] : []
    }),
  }
}

const mediaType = (format: Media['format']) =>
  format === 'TV' ? GQLMediaType.Tv
  : format === 'TV_SHORT' ? GQLMediaType.TvShort
  : format === 'MOVIE' ? GQLMediaType.Movie
  : format === 'SPECIAL' ? GQLMediaType.Special
  : format === 'OVA' ? GQLMediaType.Ova
  : format === 'ONA' ? GQLMediaType.Ona
  : undefined

const bookType = (format: Media['format']) =>
  format === 'NOVEL' ? GQLMediaType.Novel
  : format === 'ONE_SHOT' ? GQLMediaType.OneShot
  : GQLMediaType.Manga

type Kind = (typeof ANILIST_KINDS)[AnilistType]

const kindOf = (type: Media['type']): Kind => ANILIST_KINDS[type === 'MANGA' ? 'MANGA' : 'ANIME']

/** Stub's type and categories for an entry of `kind`: a book's follow its format, a null one filed as a manga. */
const typed = (kind: Kind, format: Media['format']): { type: GQLMediaType | undefined, categories: GQLMediaCategory[] } => {
  if (kind.medium === 'VIDEO') return { type: mediaType(format), categories: format === 'MOVIE' ? ['ANIME', 'MOVIE'] : ['ANIME', 'SERIES'] }
  const type = bookType(format)
  return { type, categories: [BOOK_CATEGORY_OF[type] as GQLMediaCategory] }
}

const malHandles = (kind: Kind, idMal: Media['idMal']) =>
  idMal ? [makeMedia({ origin: kind.malOrigin, id: idMal.toString(), url: `https://myanimelist.net/${kind.malPath}/${idMal}` })] : []

/**
 * A book's pages: its official readers, which AniList types STREAMING, and its publisher's and official pages, typed
 * INFO, each in the language AniList says its text is in. Look Back's MANGA Plus, VIZ and Shonen Jump Plus are
 * STREAMING, So I'm a Spider, So What?'s Yen Press INFO (read 2026-12-06).
 */
const bookLinks = (links: Media['externalLinks']) =>
  (links ?? []).flatMap(link =>
    (link?.type === ExternalLinkType.Streaming || link?.type === ExternalLinkType.Info) && !link.isDisabled && link.url
      ? [{ site: link.site, url: link.url, icon: link.icon, reads: link.type === ExternalLinkType.Streaming, language: link.language ? languageCode(link.language) : undefined }]
      : [])

const normalizeMedia = (media: Media & { upcoming?: Media['airingSchedule'] }, extraHandles: GQLMedia[] = []) => {
  const kind = kindOf(media.type)
  const { type, categories } = typed(kind, media.format)
  const book = kind.medium === 'BOOK'
  const startDate = airedDate(media.startDate, media.airingSchedule, 'first')
  const endDate = airedDate(media.endDate, media.airingSchedule, 'last')
  const credits = normalizeCredits(media)
  const tags = (media.tags ?? []).filter((tag): tag is MediaTag => Boolean(tag?.name))
  const spoilerTags = tags.filter(isSpoiler).map(tag => tag.name)

  return makeMedia({
    _id: crypto.randomUUID(),
    uri: `${origin}:${media.id}`,
    origin,
    id: media.id.toString(),
    url: media.siteUrl,
    categories,
    genres: (media.genres ?? []).filter((genre): genre is string => Boolean(genre)),
    tags: tags.filter(tag => !isSpoiler(tag)).map(tag => tag.name),
    ...spoilerTags.length ? { spoilerTags } : {},
    season: knownSeason(media.season),
    seasonYear: media.seasonYear,
    type,
    isAdult: media.isAdult,
    handles: [...extraHandles, ...malHandles(kind, media.idMal), ...book ? readingHandles(media.externalLinks, media.format).map(makeMedia) : []],
    relations: normalizeRelations(media),
    franchise: buildFranchise(media),
    ...media.recommendations ? { recommendations: normalizeRecommendations(media) } : {},
    score: SCORE,
    averageScore: percentScore(media.averageScore, 100),
    // not read off `airingSchedule`, whose page holds AniList's 25 oldest entries: all aired on a long run
    nextAiringEpisode: media.nextAiringEpisode
      ? { episodeNumber: media.nextAiringEpisode.episode, airingAt: new Date(media.nextAiringEpisode.airingAt * 1000).toUTCString() }
      : undefined,
    ...media.upcoming
      ? { airingSchedule: (media.upcoming.nodes ?? []).flatMap(node => node ? [{ episodeNumber: node.episode, airingAt: new Date(node.airingAt * 1000).toUTCString() }] : []) }
      : {},
    ...desc(media.description, SCORE),
    titles: anilistTitles(media.title, SCORE),
    covers:
      hasCoverImage(media.coverImage?.extraLarge)
        ? [{ language: 'jp', url: media.coverImage.extraLarge, color: media.coverImage.color ?? undefined, score: SCORE }]
        : [],
    banners: img(media.bannerImage, BANNER_SCORE),
    episodeCount: media.episodes,
    ...book ? { chapterCount: media.chapters, volumeCount: media.volumes, countryOfOrigin: media.countryOfOrigin } : {},
    duration: media.duration,
    sourceMaterial: media.source,
    ...media.studios ? { studios: (media.studios.nodes ?? []).flatMap(studio => studio?.name ? [studio.name] : []) } : {},
    ...credits ? { credits } : {},
    followers: media.popularity,
    status:
      media.status === MediaStatus.NotYetReleased ? GQLMediaStatus.NotYetReleased
      : media.status === MediaStatus.Releasing ? GQLMediaStatus.Releasing
      : media.status === MediaStatus.Finished ? GQLMediaStatus.Finished
      : media.status === MediaStatus.Cancelled ? GQLMediaStatus.Cancelled
      : media.status === MediaStatus.Hiatus ? GQLMediaStatus.Hiatus
      : undefined,
    startDate,
    endDate,
    // a page and no identity, Crunchyroll's too, which `siteMappings` also turns into a handle; none of the 86 over
    // Fall 2026's 50 most popular names a country or a language (2026-10-29)
    streamingLinks: book ? bookLinks(media.externalLinks) : (media.externalLinks ?? []).flatMap(link =>
      link?.type === ExternalLinkType.Streaming && !link.isDisabled && link.url ? [{ site: link.site, url: link.url, icon: link.icon }] : []),
    trailers:
      media.trailer?.site === 'youtube' && media.trailer.id
        ? [{
          uri: `yt:${media.trailer.id}`,
          language: 'en',
          origin: 'yt',
          id: media.trailer.id.toString(),
          url: `https://www.youtube.com/watch?v=${media.trailer.id}`,
          thumbnail: media.trailer.thumbnail
        }]
        : [],
  })
}

/** The arguments the browse documents declare, spelled as AniList spells them. */
type BrowseVariables = {
  search?: string
  season?: MediaSeasonName
  seasonYear?: number
  startDate_like?: string
  startDate_greater?: number
  startDate_lesser?: number
  status_not?: string
  isAdult?: boolean
  format_in?: string[]
  status?: string
  genre_in?: string[]
  tag_in?: string[]
  sort?: string[]
  top?: boolean
}

/** A browse: the AniList type it asks for, which picks its document (`BROWSE_QUERIES`), and its variables. */
type Browse = { type: AnilistType, variables: BrowseVariables, shelf?: MediaPageInput['bookShelf'], webtoons: boolean }

// The catalogue accepts exclusive YYYYMMDD bounds. The lower bound also keeps undated
// titles out of the first page, where AniList otherwise puts them ahead of dated ones.
const publicationWindow = (now = Date.now()) => {
  const day = (offset: number) => Number(new Date(now + offset * 86_400_000).toISOString().slice(0, 10).replaceAll('-', ''))
  return { startDate_greater: day(-90), startDate_lesser: day(1), status_not: 'NOT_YET_RELEASED' }
}

/**
 * The browse a `mediaPage` input asks for, or nothing when it names none this source can answer.
 *
 * Answering nothing is the honest reply to an unfiltered page: AniList is asked for a listing, never
 * for the catalogue. A book format makes it a browse of MANGA, which the search page never pairs with a video format.
 */
const browseOf = (
  input: Pick<MediaPageInput, 'bookShelf' | 'categories' | 'search' | 'status' | 'season' | 'seasonYear' | 'formats' | 'genres' | 'tags'>
): Browse | undefined => {
  const search = input.search || undefined
  const namesABrowse =
    Boolean(input.status)
    || Boolean(search)
    || Boolean(input.season)
    || Boolean(input.seasonYear)
    || Boolean(input.formats?.length)
    || Boolean(input.genres?.length)
    || Boolean(input.tags?.length)
  if (!namesABrowse) return undefined

  // A RELEASING page used to mean "the current season" here, because the home page said RELEASING and
  // meant exactly that, so this substituted the clock's season and dropped the status. The home page
  // now names its season (router/home/index.tsx), which leaves nothing that wants the substitution and
  // one caller that is ruined by it: picking Airing on the search page asked AniList which shows are
  // in this season rather than which are releasing, so no long-running show could ever match, and the
  // page came back byte for byte identical to an unfiltered season.
  const type: AnilistType = input.formats?.some(format => bookCategoryOf(format)) ? 'MANGA' : 'ANIME'
  // stub's MediaType holds two members AniList has no format for: ANIME names a category and LIVE_ACTION names a
  // catalogue this one does not carry. Sending either, or a format of the other type, is an invalid value, which fails
  // the WHOLE document, so they are dropped rather than passed on.
  const kept: readonly string[] = ANILIST_KINDS[type].formats
  const formats = (input.formats ?? []).filter(format => kept.includes(format))

  const shelf = type === 'MANGA' && !search ? input.bookShelf : undefined
  return {
    type,
    shelf,
    // Search can explicitly narrow the Manga category to this same format.
    webtoons: formats.length === 1 && formats[0] === 'MANGA' && !input.categories?.includes('MANGA'),
    variables: {
      search,
      ...shelf ? { isAdult: false } : {},
      ...shelf === 'RECENT' ? publicationWindow() : {},
      ...type === 'MANGA'
        ? { startDate_like: input.seasonYear ? `${input.seasonYear}%` : undefined }
        : { season: input.season ?? undefined, seasonYear: input.seasonYear ?? undefined },
      // an empty list is not a filter: every format the caller named is one AniList has no name for
      format_in: formats.length ? formats : undefined,
      status: input.status ?? undefined,
      genre_in: input.genres?.length ? input.genres : undefined,
      tag_in: input.tags?.length ? input.tags : undefined,
      // A season browse must say POPULARITY_DESC: AniList orders by id otherwise, which makes the three
      // page window an arbitrary slice of a ~400 title season rather than its most popular 150.
      // SEARCH_MATCH is carried across because the old search query held it as a literal, not because a
      // search is broken without it: measured on anilist.co/graphql, an unsorted search still answers
      // sensibly. Saying it keeps the ranking a property of this file rather than of a server default.
      sort: search ? ['SEARCH_MATCH']
        : shelf === 'TRENDING' ? ['TRENDING_DESC']
        : shelf === 'RECENT' ? ['START_DATE_DESC', 'POPULARITY_DESC']
        : ['POPULARITY_DESC']
    }
  }
}

/**
 * The same browse for books: AniList dates a manga by its start and lists it in no season, so a year is a start date
 * like `2019%` and there is no season's most followed to measure against. A book's counts and country ride along, for
 * the card that tags a Korean or Chinese comic Webtoon.
 */
const BOOK_BROWSE_QUERY = `
  query (
    $search: String
    $startDate_like: String
    $startDate_greater: FuzzyDateInt
    $startDate_lesser: FuzzyDateInt
    $status_not: MediaStatus
    $isAdult: Boolean
    $format_in: [MediaFormat]
    $status: MediaStatus
    $genre_in: [String]
    $tag_in: [String]
    $sort: [MediaSort]
    $page: Int
  ) {
    Page(page: $page) {
      pageInfo {
        lastPage
        hasNextPage
        total
      }
      media(
        type: MANGA
        search: $search
        startDate_like: $startDate_like
        startDate_greater: $startDate_greater
        startDate_lesser: $startDate_lesser
        status_not: $status_not
        isAdult: $isAdult
        format_in: $format_in
        status: $status
        genre_in: $genre_in
        tag_in: $tag_in
        sort: $sort
      ) {
        isAdult
        ${MEDIA_FIELDS.split('\n').join('\n      ')}
        chapters
        volumes
        countryOfOrigin
      }
    }
  }
`

const SEASON_BROWSE_QUERY = animeBrowseQuery(true)
const BROWSE_QUERIES: Record<AnilistType, string> = { ANIME: animeBrowseQuery(false), MANGA: BOOK_BROWSE_QUERY }

// One page per row. The full airing schedule and credits wait until a viewer opens a title.
const HOME_ANIME = `query HomeAnime($sort: [MediaSort], $genre_in: [String]) {
  Page(perPage: 40) {
    media(type: ANIME, isAdult: false, status_not: NOT_YET_RELEASED, sort: $sort, genre_in: $genre_in) {
      id idMal type format status isAdult episodes duration genres averageScore popularity siteUrl
      title { romaji native english }
      startDate { year month day }
      endDate { year month day }
      season seasonYear
      coverImage { extraLarge large color }
      bannerImage description
      studios(isMain: true) { nodes { name } }
      trailer { id site thumbnail }
      nextAiringEpisode { airingAt episode }
    }
  }
}`

const homeAnime = async (input: MediaPageInput, ctx: ExtractorServerContext) => {
  const sort = input.animeShelf === 'TRENDING' ? 'TRENDING_DESC' : 'POPULARITY_DESC'
  const variables = { sort: [sort], genre_in: input.genres?.length ? input.genres : undefined }
  const result = await fetchPublicAnilist<{ Page: Page }>({ query: HOME_ANIME, variables }, ctx, true)
  const rows = result?.Page?.media ?? []
  return normalizePage(rows.filter(row => row?.isAdult === false && row.status !== MediaStatus.NotYetReleased),
    row => normalizeMedia(row as Media), 'AniList home')
}

// Opening Search from a shelf starts a different subscription. Keep the three
// public rankings briefly so following the link costs no second catalogue read.
type Ranking = 'anime' | 'manga' | 'webtoons'
const rankings = new WeakMap<ExtractorServerContext['fetch'], Partial<Record<Ranking, { at: number, nodes: GQLMedia[] }>>>()

const sharedRanking = (input: MediaPageInput): Ranking | undefined => {
  if (input.search || input.season || input.seasonYear || input.status || input.genres?.length || input.tags?.length) return
  if (input.animeShelf === 'TRENDING' && !input.formats?.length) return 'anime'
  if (input.bookShelf !== 'TRENDING' || !input.formats?.includes('MANGA')) return
  if (input.formats.length === 2 && input.formats.includes('ONE_SHOT')) return 'manga'
  if (input.formats.length === 1 && !input.categories?.length) return 'webtoons'
}

const mediaPage = async (input: MediaPageInput, ctx: ExtractorServerContext) => {
  const key = sharedRanking(input)
  const held = key && rankings.get(ctx.fetch)?.[key]
  if (held && Date.now() - held.at < 60_000) return held.nodes

  const asked = input.animeShelf ? undefined : browseOf(input)
  const nodes = input.animeShelf ? await homeAnime(input, ctx) : asked ? await browse(asked, ctx) : []
  // A mixed page without a match must leave Retry free to ask again.
  if (key && nodes.some(row => key === 'anime' || isWebtoon(row) === (key === 'webtoons'))) {
    rankings.set(ctx.fetch, { ...rankings.get(ctx.fetch), [key]: { at: Date.now(), nodes } })
  }
  return nodes
}

export const resolvers: Resolvers = {
  Subscription: {
    media: {
      subscribe: async function*(_, { input: { uri: _uri, context, details } }, ctx: ExtractorServerContext) {
        if (!_uri || !(isUri(_uri) || isAggregatedUri(_uri))) return yield { media: null }
        // a book only MyAnimeList names, as a row of its reading list, is asked by that manga id. `malmanga` stays out
        // of `supportedUris`: it joins a cluster from this source's own answer, and a re-ask then would ask again
        const uri = extractAggregatedUriOrigin(_uri, origin)
        const manga = uri ? undefined : extractAggregatedUriOrigin(_uri, 'malmanga')
        if (!uri && !manga) return yield { media: null }
        const media = await fetchMedia(uri ? ['id', Number(uri.id)] : ['idMal', Number(manga!.id)], ctx, context, details)
        yield {
          media
        }
      }
    },
    mediaPage: {
      subscribe: async function*(_, { input }, ctx: ExtractorServerContext) {
        yield { mediaPage: { nodes: await mediaPage(input, ctx) } }
      }
    }
  }
}
