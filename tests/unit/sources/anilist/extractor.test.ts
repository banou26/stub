// The Crunchyroll mapper used to import crunchyroll's `matchSeasonByDate` and `getMedia`, so one source
// walked another's API from inside its own resolver: outside the worker's budget, deduplicated by
// nothing, and reading only the date rule. It now asks `ctx.similarMedia`, which is budgeted,
// deduplicated and verified in one place (worker/extractor.ts) and reads every rule in sources/similar.ts.
//
// Driven through the real `media` subscription so the request context travels the way the consumer
// stamps it: `similarMediaFrom` reads a real hop off `input.context` and descends it with 'anilist' on
// the chain, instead of counting a context miss.
import { afterEach, describe, expect, test, vi } from 'vite-plus/test'

import { createHash } from 'node:crypto'

import { withBackoff } from '../../../../src/worker/backoff'
import { closeRoot, openRoot } from '../../../../src/worker/request-context'
import { origin, resolvers, supportedUris } from '../../../../src/sources/anilist/extractor'
import { shouldAskOnOrigins } from '../../../../src/sources/supported'
import { aggregateFields } from '../../../../src/worker/graph/plugins/fields'
import { unreleasedEpisodes } from '../../../../src/router/home/episodes'
import { neighbours } from '../../../../src/router/watch/neighbours'
import { mediumOf } from '../../../../src/worker/graph/plugins/origins'
import { applyMediaFilters, siteMedia } from '../../../../src/worker/store/filter'
import BEBOP from '../../../fixtures/credits/anilist-bebop.json'
import SAMPLES from '../../../fixtures/descriptions/samples.json'
import MUSHOKU from './__fixtures__/anilist-recommendations-108465.json'
import TENKI_FILM from './__fixtures__/anilist-movie-106286.json'
import TENKI_MANGA from './__fixtures__/anilist-manga-110218.json'
import KUMO_NOVEL from './__fixtures__/anilist-novel-86406.json'
import LOOK_BACK from './__fixtures__/anilist-one-shot-136807.json'
import CHAINSAW_MAN from './__fixtures__/anilist-manga-105778.json'
import OMNISCIENT_READER from './__fixtures__/anilist-webtoon-119257.json'
import SOLO_LEVELING from './__fixtures__/anilist-webtoon-105398.json'
import MUSHOKU_NOVEL from './__fixtures__/anilist-novel-85470.json'

const ANILIST = 'https://graphql.anilist.co/'

const ENGLISH = 'Mushoku Tensei: Jobless Reincarnation Season 3'
const ROMAJI = 'Mushoku Tensei III: Isekai Ittara Honki Dasu'
const NATIVE = '無職転生 Ⅲ ～異世界行ったら本気だす～'

// AniList's own shape for the season 3 record, trimmed to what fetchMedia reads. The external link is
// the one fact that makes the mapper run at all: siteId 5 is Crunchyroll, and the series id is in the url.
const MEDIA_178789 = {
  id: 178789,
  idMal: 59193,
  title: { english: ENGLISH, romaji: ROMAJI, native: NATIVE },
  startDate: { year: 2026, month: 7, day: 4 },
  endDate: { year: null, month: null, day: null },
  episodes: 14,
  format: 'TV',
  type: 'ANIME',
  status: 'RELEASING',
  siteUrl: 'https://anilist.co/anime/178789',
  externalLinks: [{ site: 'Crunchyroll', siteId: 5, url: 'https://www.crunchyroll.com/series/G24H1N3MP/mushoku-tensei-jobless-reincarnation' }],
  airingSchedule: { edges: [] },
  coverImage: {},
  trailer: null,
  description: 'A show.',
  popularity: 1,
  averageScore: 80,
}

const CR_SEASON_3 = {
  uri: 'cr:G24H1N3MP-GS00374452',
  origin: 'cr',
  id: 'G24H1N3MP-GS00374452',
  scope: 'RUN',
  titles: [{ title: 'Mushoku Tensei: Jobless Reincarnation' }],
  handles: [],
}

// Every url the resolver reaches, recorded. Only AniList's endpoint is answered: anything else throws,
// so a mapper that still reaches for another source's API fails loudly and leaves the url in the list.
const context = (similarMedia: (...args: unknown[]) => Promise<unknown>) => {
  const urls: string[] = []
  const fetch = async (url: string) => {
    urls.push(url)
    if (url === ANILIST) return { status: 200, json: async () => ({ data: { Media: MEDIA_178789 } }) }
    throw new Error(`fixture has no route for ${url}`)
  }
  return { ctx: { fetch, similarMedia } as never, urls }
}

const roots: string[] = []
afterEach(() => {
  for (const rootId of roots.splice(0)) closeRoot(rootId)
  vi.useRealTimers()
})

const openMedia = async (ctx: never) => {
  const root = openRoot('MEDIA')
  roots.push(root.rootId)
  const subscribe = (resolvers.Subscription as any).media.subscribe
  const { value } = await subscribe(undefined, { input: { uri: 'anilist:178789', context: root } }, ctx).next()
  return { root, media: value.media }
}

const handleUris = (media: { handles: { node: { uri: string } }[] }) => media.handles.map(handle => handle.node.uri)

test('the crunchyroll link is handed to similarMedia with what anilist knows, and the answer is the handle', async () => {
  const similarMedia = vi.fn(async () => CR_SEASON_3)
  const { ctx, urls } = context(similarMedia)

  const { root, media } = await openMedia(ctx)

  expect(similarMedia).toHaveBeenCalledTimes(1)
  expect(similarMedia).toHaveBeenCalledWith('cr', expect.objectContaining({
    showId: 'G24H1N3MP',
    startDate: 'Sat, 04 Jul 2026 00:00:00 GMT',
    titles: [ENGLISH, ROMAJI, NATIVE],
    episodeCount: 14,
    context: root,
  }))
  expect(handleUris(media)).toContain('cr:G24H1N3MP-GS00374452')
  expect(handleUris(media)).toContain('mal:59193')
  expect([...new Set(urls)], 'the only API this source reaches is its own').toEqual([ANILIST])

  // The handle names the row and does not describe it. A handle node is written to the store as a row,
  // where an array of equal length replaces the one it finds: attached whole, the funnel's answer (titles
  // selected as `{ title }`) replaced crunchyroll's own titles, language and score gone (2026-09-05).
  const cr = media.handles.find((handle: { node: { uri: string } }) => handle.node.uri === 'cr:G24H1N3MP-GS00374452')
  expect(cr.relation).toBe('SAME_AS')
  expect(cr.node.titles, 'an identity handle carries no copy of the row it names').toEqual([])
  expect(cr.node.scope).toBe('RUN')
})

// The control: a refusal from the ask is not a failure of the resolver, which still answers with
// everything else it holds.
test('a refusal leaves the media with its other handles', async () => {
  const similarMedia = vi.fn(async () => undefined)
  const { ctx } = context(similarMedia)

  const { media } = await openMedia(ctx)

  expect(similarMedia).toHaveBeenCalledTimes(1)
  expect(media.uri).toBe('anilist:178789')
  expect(handleUris(media)).toEqual(['mal:59193'])
})

// anilist:191656's links on 2026-10-29, and a streaming one marked disabled
const ICON = 'https://s4.anilist.co/file/anilistcdn/link/icon'
const LINKS_191656 = [
  { site: 'Official Site', siteId: 1, url: 'https://nama-anaru.com/', type: 'INFO', icon: null, isDisabled: false },
  { site: 'Twitter', siteId: 219, url: 'https://x.com/nama_anaru', type: 'SOCIAL', icon: `${ICON}/219-EwrfceXsqIWg.png`, isDisabled: false },
  { site: 'OceanVeil', siteId: 249, url: 'https://oceanveil.net/anime_titles/542', type: 'STREAMING', icon: `${ICON}/249-CFCxdC7MiNX3.png`, isDisabled: false },
  { site: 'Bilibili TV', siteId: 119, url: 'https://www.bilibili.tv/en/media/2433041', type: 'STREAMING', icon: `${ICON}/119-NCwGvCjFADGQ.png`, isDisabled: false },
  { site: 'iQ', siteId: 122, url: 'https://www.iq.com/album/28ki6pjn6a1', type: 'STREAMING', icon: `${ICON}/122-EPBJ2E0oPt5C.png`, isDisabled: false },
  { site: 'Netflix', siteId: 10, url: 'https://www.netflix.com/title/1', type: 'STREAMING', icon: `${ICON}/10-rVGPom8RCiwH.png`, isDisabled: true },
]

test('AniList\'s streaming links are the media\'s, and its other links and a disabled one are not', async () => {
  const fetch = async () => ({ status: 200, json: async () => ({ data: { Media: { ...MEDIA_178789, externalLinks: LINKS_191656 } } }) })
  const { media } = await openMedia({ fetch, similarMedia: async () => undefined } as never)
  expect(media.streamingLinks).toEqual([
    { site: 'OceanVeil', url: 'https://oceanveil.net/anime_titles/542', icon: `${ICON}/249-CFCxdC7MiNX3.png` },
    { site: 'Bilibili TV', url: 'https://www.bilibili.tv/en/media/2433041', icon: `${ICON}/119-NCwGvCjFADGQ.png` },
    { site: 'iQ', url: 'https://www.iq.com/album/28ki6pjn6a1', icon: `${ICON}/122-EPBJ2E0oPt5C.png` },
  ])
})

// The browse path, driven through the real `mediaPage` subscription. Every request body is kept, so a
// test reads the exact variables the resolver built rather than a helper's idea of them: the argument
// NAMES are AniList's (`format_in`, `genre_in`), and a wrong one costs the whole document.
// `top` is the season's most followed count, answered only to a request that asks for it
const browseContext = (pageInfo: { lastPage?: number }, media: unknown[] = [], top?: number) => {
  const requests: { query: string, variables: Record<string, unknown> }[] = []
  const fetch = async (url: string, init?: { body?: string }) => {
    if (url !== ANILIST) throw new Error(`fixture has no route for ${url}`)
    const request = JSON.parse(init?.body ?? '{}')
    requests.push(request)
    const asked = request.variables?.top && top ? { top: { media: [{ popularity: top }] } } : {}
    return { status: 200, json: async () => ({ data: { Page: { pageInfo, media }, ...asked } }) }
  }
  return { ctx: { fetch } as never, requests }
}

const openMediaPage = (ctx: never, input: Record<string, unknown>) =>
  (resolvers.Subscription as any).mediaPage.subscribe(undefined, { input }, ctx).next()

const browsedNodes = async (media: unknown[], input: Record<string, unknown> = { season: 'SUMMER', seasonYear: 2026 }, top?: number) => {
  const { ctx } = browseContext({ lastPage: 1 }, media, top)
  const { value } = await openMediaPage(ctx, input)
  return value.mediaPage.nodes
}

// One AniList row carrying the four fields the browse filters read. Two of its tags are flagged, one
// per flag, and one genre is empty: both are what the normalizer has to drop.
const PAGE_MEDIA = {
  id: 1,
  title: { romaji: 'A show' },
  format: 'TV',
  type: 'ANIME',
  status: 'FINISHED',
  season: 'SUMMER',
  seasonYear: 2026,
  genres: ['Action', 'Adventure', null, ''],
  tags: [
    { name: 'Isekai', isMediaSpoiler: false, isGeneralSpoiler: false },
    { name: 'Dead Protagonist', isMediaSpoiler: true, isGeneralSpoiler: false },
    { name: 'Time Loop', isMediaSpoiler: false, isGeneralSpoiler: true },
  ],
  startDate: { year: null, month: null, day: null },
  endDate: { year: null, month: null, day: null },
  externalLinks: [],
  airingSchedule: { edges: [] },
  coverImage: {},
  siteUrl: 'https://anilist.co/anime/1',
}

test.each([
  ['TRENDING', 'TRENDING_DESC', undefined],
  ['POPULAR', 'POPULARITY_DESC', undefined],
  ['POPULAR', 'POPULARITY_DESC', 'Sci-Fi'],
] as const)('the %s anime shelf asks for a single ranked page, sorted by %s, genre %s', async (animeShelf, sort, genre) => {
  const shows = [
    { ...PAGE_MEDIA, id: 14, isAdult: false, studios: { nodes: [{ name: 'Sample Studio' }] } },
    { ...PAGE_MEDIA, id: 4, isAdult: true },
    { ...PAGE_MEDIA, id: 8, isAdult: false, status: 'NOT_YET_RELEASED' },
    { ...PAGE_MEDIA, id: 21, isAdult: false },
  ]
  const { ctx, requests } = browseContext({ lastPage: 20 }, shows)
  const { value } = await openMediaPage(ctx, { categories: ['ANIME'], animeShelf, genres: genre ? [genre] : undefined })
  expect(requests).toHaveLength(1)
  expect(requests[0]?.variables.sort).toEqual([sort])
  expect(requests[0]?.variables.genre_in).toEqual(genre ? [genre] : undefined)
  expect(requests[0]?.query).toContain('isAdult: false')
  expect(requests[0]?.query).toContain('status_not: NOT_YET_RELEASED')
  expect(requests[0]?.query).toContain('studios(isMain: true)')
  expect(value.mediaPage.nodes.map((item: { uri: string }) => item.uri)).toEqual(['anilist:14', 'anilist:21'])
  expect(value.mediaPage.nodes[0].studios).toEqual(['Sample Studio'])
})

test('Trending reuses its public ranking when Search opens, then refreshes after a minute', async () => {
  vi.useFakeTimers()
  const { ctx, requests } = browseContext({ lastPage: 1 }, [{ ...PAGE_MEDIA, isAdult: false }])
  const input = { categories: ['ANIME'], animeShelf: 'TRENDING' }
  await openMediaPage(ctx, input)
  vi.advanceTimersByTime(59_000)
  expect((await openMediaPage(ctx, input)).value.mediaPage.nodes).toHaveLength(1)
  expect(requests).toHaveLength(1)
  await openMediaPage(ctx, { ...input, genres: ['Comedy'] })
  await openMediaPage(ctx, { ...input, animeShelf: 'POPULAR' })
  expect(requests).toHaveLength(3)
  vi.advanceTimersByTime(1000)
  await openMediaPage(ctx, input)
  expect(requests).toHaveLength(4)
})

test.each([429, 503])('a %s response to an optional shelf leaves retries to the viewer and follows the request lifetime', async status => {
  const gate = Promise.withResolvers<Response>()
  const controller = new AbortController()
  const attempts: RequestInit[] = []
  const fetch = withBackoff(async (_, init) => {
    attempts.push(init!)
    return attempts.length === 1 ? gate.promise : Response.json({ data: { Page: { media: [PAGE_MEDIA] } } })
  }, { wait: async () => {} })
  const ctx = { fetch, request: { signal: controller.signal } }
  const answer = openMediaPage(ctx as never, { animeShelf: 'POPULAR', genres: ['Action'] })
  gate.resolve(Response.json({ data: { Page: { media: [] } } }, { status }))
  expect((await answer).value.mediaPage.nodes).toEqual([])
  expect(attempts).toHaveLength(1)
  expect(attempts[0]).not.toHaveProperty('retry')
  expect(attempts[0]?.signal?.aborted).toBe(false)
  controller.abort()
  expect(attempts[0]?.signal?.aborted).toBe(true)
})

test('a filtered browse carries anilist own argument names, and drops the formats it has no name for', async () => {
  const { ctx, requests } = browseContext({ lastPage: 1 })

  await openMediaPage(ctx, {
    season: 'SUMMER',
    seasonYear: 2026,
    status: 'FINISHED',
    formats: ['TV', 'ANIME', 'MOVIE', 'LIVE_ACTION', 'TV_SHORT'],
    genres: ['Action'],
    tags: ['Isekai'],
  })

  expect(requests).toHaveLength(1)
  expect(requests[0]!.variables).toEqual({
    season: 'SUMMER',
    seasonYear: 2026,
    status: 'FINISHED',
    format_in: ['TV', 'MOVIE', 'TV_SHORT'],
    genre_in: ['Action'],
    tag_in: ['Isekai'],
    sort: ['POPULARITY_DESC'],
    page: 1,
    top: true,
  })
  expect(requests[0]!.query, 'a Page with no type argument answers manga formats too').toContain('type: ANIME')
})

test('a browse naming only formats anilist has no name for sends no format_in at all', async () => {
  const { ctx, requests } = browseContext({ lastPage: 1 })

  await openMediaPage(ctx, { formats: ['ANIME', 'LIVE_ACTION'] })

  expect(requests).toHaveLength(1)
  expect('format_in' in requests[0]!.variables, 'an empty list would filter everything out upstream').toBe(false)
})

test('genres, non spoiler tags, season and seasonYear survive normalization', async () => {
  const [node] = await browsedNodes([PAGE_MEDIA])

  expect(node.genres).toEqual(['Action', 'Adventure'])
  expect(node.tags).toEqual(['Isekai'])
  expect(node.tags, 'a tag flagged for this media names a twist').not.toContain('Dead Protagonist')
  expect(node.tags, 'and so does one flagged in general').not.toContain('Time Loop')
  expect(node.spoilerTags, 'kept apart, for Post to Social alone').toEqual(['Dead Protagonist', 'Time Loop'])
  expect((await browsedNodes([{ ...PAGE_MEDIA, tags: PAGE_MEDIA.tags.slice(0, 1) }]))[0].spoilerTags, 'none: no key').toBeUndefined()
  expect(node.season).toBe('SUMMER')
  expect(node.seasonYear).toBe(2026)
})

test('a description arrives without the source credit ending it', async () => {
  const [node] = await browsedNodes([{ ...PAGE_MEDIA, description: SAMPLES.anilistFrieren.description }])

  expect(node.descriptions[0].description).toMatch(/new adventure…$/)
  expect(node.shortDescriptions[0].shortDescription).toMatch(/new adventure…$/)
})

test('a season the schema has no member for never reaches the store', async () => {
  const [node] = await browsedNodes([{ ...PAGE_MEDIA, season: 'AUTUMN' }])

  expect(node.season).toBeUndefined()
})

test('a tv short is emitted as TV_SHORT and still reads as a series', async () => {
  const [node] = await browsedNodes([{ ...PAGE_MEDIA, format: 'TV_SHORT' }])

  expect(node.type).toBe('TV_SHORT')
  expect(node.categories).toEqual(['ANIME', 'SERIES'])
})

test('cancelled and hiatus map through, so a filter naming either can match', async () => {
  const nodes = await browsedNodes([
    { ...PAGE_MEDIA, id: 1, status: 'CANCELLED' },
    { ...PAGE_MEDIA, id: 2, status: 'HIATUS' },
  ])

  expect(nodes.map((node: { status?: string }) => node.status)).toEqual(['CANCELLED', 'HIATUS'])
})

// Two clocks, deliberately in different seasons: one alone would pass on a clock that was never
// faked at all, for the three months the real date happens to agree with it.
// RELEASING used to be substituted here with the season the clock was in, because the home page said
// RELEASING and meant that. It names its season now, so the substitution had exactly one caller left,
// the search page's Airing control, where it was the whole bug: asking which shows are IN this season
// instead of which are releasing returned a page identical to an unfiltered season, and no
// long-running show could ever match.
test('a releasing browse asks for the status, not for the season the clock is in', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-02-10T12:00:00Z'))
  const { ctx, requests } = browseContext({ lastPage: 12 })

  await openMediaPage(ctx, { status: 'RELEASING' })

  expect(requests[0]!.variables.status).toBe('RELEASING')
  expect('season' in requests[0]!.variables).toBe(false)
  expect('seasonYear' in requests[0]!.variables).toBe(false)
  // no free text, so it still walks the three pages a listing gets
  expect(requests.map(request => request.variables.page)).toEqual([1, 2, 3])
})

// The home page's own ask, which is what the substitution used to serve. It names the pair outright,
// so the season reaches AniList as a season and no status rides along to narrow it: a season listing
// carries the runs that have not aired yet.
test('a named season is asked for as a season, with no status attached', async () => {
  const { ctx, requests } = browseContext({ lastPage: 12 })

  await openMediaPage(ctx, { season: 'SUMMER', seasonYear: 2026 })

  expect(requests[0]!.variables.season).toBe('SUMMER')
  expect(requests[0]!.variables.seasonYear).toBe(2026)
  expect('status' in requests[0]!.variables).toBe(false)
  expect(requests.map(request => request.variables.page)).toEqual([1, 2, 3])
})

test('a search asks for exactly one page, ranked by SEARCH_MATCH, and names no season', async () => {
  const { ctx, requests } = browseContext({ lastPage: 12 })

  await openMediaPage(ctx, { search: 'mushoku tensei' })

  expect(requests, 'a search is one request whatever the last page says').toHaveLength(1)
  expect(requests[0]!.variables.search).toBe('mushoku tensei')
  // the old search query carried `sort: SEARCH_MATCH` as a literal inside the document; folding the
  // two queries into one moved it into the variables, where it is easy to drop. Without it AniList
  // orders by id, and the one page a search fetches may not hold the title that was asked for.
  expect(requests[0]!.variables.sort).toEqual(['SEARCH_MATCH'])
  expect('season' in requests[0]!.variables).toBe(false)
})

// An answer with no payload reaches the page as urql's "No Content", logged as a network error on every load of
// the general site's popular movies and shows rows, which ask with only a category
test('an input naming nothing this source can browse answers an empty list and asks nothing', async () => {
  const { ctx, requests } = browseContext({ lastPage: 12 })

  for (const input of [{}, { formats: [] }, { genres: [] }, { tags: [] }, { after: 3 }, { categories: ['MOVIE'] }, { categories: ['SERIES'] }]) {
    const { done, value } = await openMediaPage(ctx, input)
    expect(done, `${JSON.stringify(input)} names no filter`).toBe(false)
    expect(value).toEqual({ mediaPage: { nodes: [] } })
  }
  expect(requests).toEqual([])
})

// The bundled season leaves these out (scripts/season-popularity.mjs), so a live season that kept them
// added them 1 to 5 s after its first paint: AniList marks 11 of the 16 cards Fall 2026 added late as
// adult (2026-10-17).
test('a season leaves out what AniList marks adult, and a search or a listing with no season keeps it', async () => {
  const shows = [{ ...PAGE_MEDIA, id: 1, isAdult: false }, { ...PAGE_MEDIA, id: 2, isAdult: true }]
  const { ctx, requests } = browseContext({ lastPage: 3 }, shows)
  const uris = (nodes: { uri: string }[]) => nodes.map(node => node.uri)

  const { value } = await openMediaPage(ctx, { season: 'FALL', seasonYear: 2026 })

  expect(requests[0]!.query, 'AniList answers only the fields asked for').toMatch(/\bisAdult\b/)
  expect(uris(value.mediaPage.nodes), 'one show from each of the 3 pages').toEqual(['anilist:1', 'anilist:1', 'anilist:1'])
  expect(uris(await browsedNodes(shows, { search: 'a show', season: 'FALL', seasonYear: 2026 }))).toEqual(['anilist:1', 'anilist:2'])
  expect(uris(await browsedNodes(shows, { genres: ['Romance'] }))).toEqual(['anilist:1', 'anilist:2'])
  expect(uris(await browsedNodes(shows, { seasonYear: 2026 }))).toEqual(['anilist:1', 'anilist:2'])
})

// AniList's Summer 2026 browse of 2026-10-16: Mushoku Tensei III leads with 171,252 users, Saga of Tanya the Evil II
// has 97,874 and Echo 345
const SUMMER = [[178789, 171_252], [135865, 97_874], [214068, 345]].map(([id, popularity]) => ({ ...PAGE_MEDIA, id, popularity }))

test('a whole season\'s browse gives each show its users over the most any show of the season has', async () => {
  const nodes = await browsedNodes(SUMMER, undefined, 171_252)

  expect(nodes.map((node: { followers: number, popularity: number }) => [node.followers, node.popularity]))
    .toEqual([[171_252, 1], [97_874, 97_874 / 171_252], [345, 345 / 171_252]])
})

// a narrowed browse's own most followed show is only the narrowed list's, so a share of it would overstate every show
test('a browse anything narrows measures each show against the season\'s most followed, not its own', async () => {
  for (const narrowed of [{ genres: ['Action'] }, { tags: ['Isekai'] }, { formats: ['TV'] }, { status: 'FINISHED' }, { search: 'tanya' }]) {
    const nodes = await browsedNodes(SUMMER.slice(1), { season: 'SUMMER', seasonYear: 2026, ...narrowed }, 171_252)
    expect(nodes.map((node: { followers: number, popularity?: number }) => [node.followers, node.popularity]), JSON.stringify(narrowed))
      .toEqual([[97_874, 97_874 / 171_252], [345, 345 / 171_252]])
  }
})

test('a browse that names no whole season gives its counts and no share', async () => {
  for (const input of [{ seasonYear: 2026 }, { season: 'SUMMER' }, { genres: ['Action'] }]) {
    const nodes = await browsedNodes(SUMMER, input, 171_252)
    expect(nodes.map((node: { followers: number, popularity?: number }) => [node.followers, node.popularity]), JSON.stringify(input))
      .toEqual([[171_252, undefined], [97_874, undefined], [345, undefined]])
  }
})

// Three fields the search page's card and list modes lead with, all of them already inside the query
// AniList was answering, all of them dropped on the floor by the normalizer until 2026-09-06.
describe('what the card and list modes read', () => {
  const AIRING = {
    ...PAGE_MEDIA,
    status: 'RELEASING',
    averageScore: 84,
    coverImage: { extraLarge: 'https://img.test/cover.jpg', color: '#e4a15d' },
    airingSchedule: {
      edges: [
        { node: { airingAt: Date.parse('2026-09-13T15:30:00Z') / 1000, episode: 12 } },
        { node: { airingAt: Date.parse('2026-08-30T15:30:00Z') / 1000, episode: 10 } },
        { node: { airingAt: Date.parse('2026-09-06T15:30:00Z') / 1000, episode: 11 } },
      ],
    },
    nextAiringEpisode: { airingAt: Date.parse('2026-09-06T15:30:00Z') / 1000, episode: 11 },
  }

  afterEach(() => { vi.useRealTimers() })

  test('the next airing is the one anilist names', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-09-06T12:00:00Z'))

    const [node] = await browsedNodes([AIRING])

    expect(node.nextAiringEpisode).toEqual({
      episodeNumber: 11,
      airingAt: new Date('2026-09-06T15:30:00Z').toUTCString(),
    })
  })

  // One Piece, measured 2026-10-15: the schedule's first page is its 25 oldest entries, 1123 to 1147,
  // all aired, and the next is 1181 on 2027-01-03. AniZip dates 1 to 1180 and lists 1181 to 1184 bare,
  // Kitsu lists 1 to 1410 bare.
  test('a long run\'s next airing lies past the schedule\'s first page, and no row from it on is out', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-10-15T22:14:00Z'))
    const ONE_PIECE = {
      ...AIRING,
      id: 21,
      airingSchedule: {
        edges: Array.from({ length: 25 }, (_, i) => ({ node: { airingAt: 1743854400 + i * 7 * 86400, episode: 1123 + i } })),
      },
      nextAiringEpisode: { airingAt: 1798985760, episode: 1181 },
    }

    const [node] = await browsedNodes([ONE_PIECE])

    expect(node.nextAiringEpisode).toEqual({ episodeNumber: 1181, airingAt: 'Sun, 03 Jan 2027 14:16:00 GMT' })
    const episodes = Array.from({ length: 1410 }, (_, i) => ({ episodeNumber: i + 1, releaseDate: i < 1180 ? '2026-09-27' : undefined }))
    const media = { uri: 'anilist:21', status: node.status, nextAiringEpisode: node.nextAiringEpisode, episodes }
    expect(unreleasedEpisodes(media).indexOf(true), 'the first dimmed row').toBe(1180)
    expect(unreleasedEpisodes(media).slice(1180).every(Boolean)).toBe(true)
    expect(neighbours([undefined, media, undefined], 1179).next, 'Next from 1180').toBeUndefined()
  })

  test('a run with nothing left scheduled carries no next airing', async () => {
    const [node] = await browsedNodes([PAGE_MEDIA])
    expect(node.nextAiringEpisode).toBeUndefined()
  })

  // AniList is the ONLY source that publishes a cover colour, and the card and row tint every chip
  // with it, so losing it here is losing it everywhere.
  test('the cover carries anilist own average colour', async () => {
    const [node] = await browsedNodes([AIRING])
    expect(node.covers[0].color).toBe('#e4a15d')
  })

  test('the seasonal listing asks for the main studios without fetching credits per title', async () => {
    const { ctx, requests } = browseContext({ lastPage: 1 }, [
      { ...AIRING, studios: { nodes: [null, { name: 'Studio Bind' }, { name: 'Second studio' }] } },
    ])
    const { value } = await openMediaPage(ctx, { season: 'SUMMER', seasonYear: 2026 })
    expect(requests).toHaveLength(1)
    expect(requests[0]!.query).toMatch(/studios\(isMain: true\)\s*\{\s*nodes\s*\{\s*name\s*\}/)
    expect(requests[0]!.query).not.toMatch(/characters\(|staff\(/)
    expect(value.mediaPage.nodes[0].studios).toEqual(['Studio Bind', 'Second studio'])
  })

  test('the default AniList image leaves the portrait to another source', async () => {
    const extraLarge = 'https://s4.anilist.co/file/anilistcdn/media/anime/cover/medium/default.jpg'
    const [node] = await browsedNodes([{ ...AIRING, coverImage: { extraLarge } }])
    expect(node.covers).toEqual([])
  })

  test('averageScore stays the percentage anilist publishes', async () => {
    const [node] = await browsedNodes([AIRING])
    expect(node.averageScore).toBe(84)
  })
})

// Measured 2026-10-25 on anime.fkn.app: with no other banner the home hero drew MyAnimeList's 425x600
// poster at 1920x1080 (Even the Student Council Has Its Holes!), while AniList's 1900x400 banner was
// asked for and dropped. Ranked at AniList's 0.8, it hid Kitsu's sharper ones on the title page.
test('AniList\'s banner comes after every other source\'s', async () => {
  const banner = 'https://s4.anilist.co/file/anilistcdn/media/anime/banner/195604-lQpCzTziSA17.jpg'
  const [node, bare] = await browsedNodes([{ ...PAGE_MEDIA, bannerImage: banner }, { ...PAGE_MEDIA, id: 2, bannerImage: null }])
  expect(bare.banners).toEqual([])

  const member = (uri: string, score: number, raw: Record<string, unknown>) => ({
    uri, origin: uri.slice(0, uri.indexOf(':')), id: uri.slice(uri.indexOf(':') + 1), owned: true, score, raw, fieldSeq: {},
  })
  const row = aggregateFields({
    cluster: {
      id: 'cl:anilist:1', aggUri: 'ag:(anilist:1,jw:1,kitsu:1)', scope: 'RUN', runLength: null, runLengthTier: null,
      runLengthWitnesses: 0, runLengthFrom: [], anomalies: [],
    },
    // the lowest banner scores of the other sources: the bundle's Kitsu banners, and JustWatch's backdrops
    members: [
      member('anilist:1', 0.8, node),
      member('kitsu:1', 0.2, { banners: [{ url: 'bundle-kitsu-banner', score: 0.2 }] }),
      member('jw:1', 0.2, { banners: [{ url: 'jw-backdrop', score: 0.1 }] }),
    ],
    related: [],
    relations: [],
    locationOrigin: '',
  })
  expect((row.banners as { url: string }[]).map(({ url }) => url)).toEqual(['bundle-kitsu-banner', 'jw-backdrop', banner])
})

// Cowboy Bebop as AniList's details query answers it, trimmed to three characters and three staff, with `details` on it
const creditsContext = (details: Record<string, unknown> = {}) => {
  const bodies: string[] = []
  const fetch = async (url: string, init?: { body?: string }) => {
    if (url !== ANILIST) throw new Error(`fixture has no route for ${url}`)
    bodies.push(init?.body ?? '')
    const { query } = JSON.parse(init?.body ?? '{}') as { query: string }
    const { characters, staff, studios, ...media } = BEBOP
    return { status: 200, json: async () => ({ data: { Media: query.includes('characters(') ? { ...BEBOP, ...details } : media } }) }
  }
  return { ctx: { fetch, similarMedia: async () => undefined } as never, bodies }
}

const openBebop = async (ctx: never, details?: boolean) => {
  const subscribe = (resolvers.Subscription as any).media.subscribe
  const { value } = await subscribe(undefined, { input: { uri: 'anilist:1', details } }, ctx).next()
  return value.media
}

test('the details answer carries the characters, their voice actors by language, the studios, length and source', async () => {
  const media = await openBebop(creditsContext().ctx, true)

  const spike = media.credits.characters[0]
  expect(spike.id).toBe('anilist:1')
  expect(spike.names[0]).toBe('Spike Spiegel')
  expect(spike.role).toBe('MAIN')
  expect(spike.voiceActors.filter((actor: { language: string }) => actor.language === 'ja').map((actor: { person: { id: string, name: string } }) => actor.person))
    .toEqual([expect.objectContaining({ id: 'anilist:95011', name: 'Kouichi Yamadera' })])
  expect(spike.voiceActors.filter((actor: { language: string }) => actor.language === 'en').map((actor: { person: { id: string } }) => actor.person.id))
    .toEqual(['anilist:95012'])
  expect(media.credits.staff[1]).toEqual(expect.objectContaining({ person: expect.objectContaining({ name: 'Shinichirou Watanabe' }), roles: ['Director'] }))
  expect(media.studios).toEqual(['Sunrise'])
  expect(media.duration).toBe(24)
  expect(media.sourceMaterial).toBe('ORIGINAL')
})

// AniList's age is free text, "Unknown" where it has none, and its gender usually Male, Female or Non-binary
test('the page body asks each character\'s age and gender, which a character carries as AniList writes them, an unknown age left out', async () => {
  const [spike, faye, ed] = BEBOP.characters.edges
  const { ctx, bodies } = creditsContext({ characters: { edges: [
    { ...spike, node: { ...spike!.node, age: '27', gender: 'Male' } },
    { ...faye, node: { ...faye!.node, age: 'Unknown', gender: 'Female' } },
    { ...ed, node: { ...ed!.node, age: ' 13 ', gender: null } },
  ] } })
  const media = await openBebop(ctx, true)
  expect(JSON.parse(bodies[0]!).query).toMatch(/siteUrl\s+age\s+gender\s+\}\s+voiceActors/)
  expect(media.credits.characters.map(({ age, gender }: { age?: string, gender?: string }) => [age, gender]))
    .toEqual([['27', 'Male'], [undefined, 'Female'], ['13', undefined]])
})

test('length and source ride on every answer, and the credits only on a details one', async () => {
  const media = await openBebop(creditsContext().ctx)

  expect(media.duration).toBe(24)
  expect(media.sourceMaterial).toBe('ORIGINAL')
  expect(media.credits).toBeUndefined()
  expect(media.studios).toBeUndefined()
})

type Pick = { rating: number, node: { uri: string, type?: string, startDate?: string, titles: { title: string }[], handles: { node: { uri: string } }[] } }
const picksOf = async (recommendations: unknown): Promise<Pick[]> => (await openBebop(creditsContext({ recommendations }).ctx, true)).recommendations

// Mushoku Tensei's twelve as AniList answered them (108465, 2026-10-29), three of them Slime: the first season reaches
// the others through the manga all three name as their SOURCE. Mutation: give each pick a group of its own.
test('one franchise\'s picks are one card, its earliest work at its best pick\'s place, carrying its MyAnimeList id', async () => {
  const picks = await picksOf(MUSHOKU.data.mushoku.recommendations)
  expect(picks.map(({ node }) => node.uri)).toEqual([
    'anilist:101280', 'anilist:99263', 'anilist:129898', 'anilist:21355', 'anilist:130298',
    'anilist:183161', 'anilist:108268', 'anilist:132473', 'anilist:154587', 'anilist:21428',
  ])
  expect(picks[0]).toMatchObject({ rating: 457, node: { type: 'TV', startDate: '2018-10-02' } })
  expect(picks[0]!.node.titles[0]!.title).toBe('That Time I Got Reincarnated as a Slime')
  expect(handleUris(picks[0]!.node)).toEqual(['mal:37430'])
})

test('an adult pick and a pick rated 0 or below are left out', async () => {
  const [, , shieldHero, assassin, reZero, eminence] = MUSHOKU.data.mushoku.recommendations.nodes
  const picks = await picksOf({ nodes: [
    { ...shieldHero, mediaRecommendation: { ...shieldHero!.mediaRecommendation, isAdult: true } },
    { ...assassin, rating: 0 },
    { ...eminence, rating: -3 },
    reZero,
  ] })
  expect(picks.map(({ node }) => node.uri)).toEqual(['anilist:21355'])
})

test('the modal\'s answer carries no recommendations', async () => {
  expect((await openBebop(creditsContext({ recommendations: MUSHOKU.data.mushoku.recommendations }).ctx)).recommendations).toBeUndefined()
})

// AniList's own schedule page holds a run's 25 oldest entries, all aired on a long one such as One Piece
test('the media query asks for the episodes AniList has not aired yet, and the media carries them in order', async () => {
  const bodies: string[] = []
  const upcoming = { nodes: [
    { episode: 4, airingAt: Date.parse('2026-10-23T14:00:00Z') / 1000 },
    null,
    { episode: 5, airingAt: Date.parse('2026-10-30T14:00:00Z') / 1000 },
  ] }
  const fetch = async (url: string, init?: { body?: string }) => {
    bodies.push(init?.body ?? '')
    return { status: 200, json: async () => ({ data: { Media: { ...MEDIA_178789, upcoming } } }) }
  }
  const { media } = await openMedia({ fetch, similarMedia: async () => undefined } as never)
  expect(JSON.parse(bodies[0]!).query).toMatch(/upcoming: airingSchedule\(notYetAired: true, perPage: 25\) \{\s*nodes \{\s*episode\s*airingAt\s*\}/)
  expect(media.airingSchedule).toEqual([
    { episodeNumber: 4, airingAt: 'Fri, 23 Oct 2026 14:00:00 GMT' },
    { episodeNumber: 5, airingAt: 'Fri, 30 Oct 2026 14:00:00 GMT' },
  ])
})

const sha256 = (body: string) => createHash('sha256').update(body).digest('hex')

// The relay caches on the whole request body, so a change to the modal's or the listing's body sends
// every title's cached answer cold once. Hashes taken from 0.0.53's GET_MEDIA and BROWSE_QUERY plus the
// `nextAiringEpisode` field, the listing's `isAdult`, the modal's `upcoming` schedule, and `externalLinks`
// with what a streaming link needs, moved to the modal's alone since nothing reads them off a listing, a book's
// counts, country and each link's language, asked by id alone, the modal's `isAdult` and the season's main studios.
test('the details query goes out only when asked, and the modal and listing bodies are pinned', async () => {
  const { ctx, bodies } = creditsContext()
  await openBebop(ctx)
  await openBebop(ctx, true)
  expect(bodies).toHaveLength(2)
  expect(JSON.parse(bodies[0]!).query, 'the next airing is asked, not read off the schedule').toMatch(/nextAiringEpisode \{\s*airingAt\s*episode\s*\}/)
  expect(sha256(bodies[0]!), 'the modal body').toBe('2450938415f8fdbe961463bd939d163ed7a8a7f2e1d021c132a115f8bc2548ec')
  expect(bodies[1], 'the page body').toContain('characters(page: 1, perPage: 25')
  expect(bodies[1]).not.toBe(bodies[0])

  const browse = browseContext({ lastPage: 1 })
  await openMediaPage(browse.ctx, { season: 'SUMMER', seasonYear: 2026 })
  expect(sha256(JSON.stringify(browse.requests[0])), 'the listing body').toBe('23a0cc1bc373017bf52eb6e7dfbb92b2a11a785672c28a31e95f91e43d127fb3')
})

test('STUB-390 & STUB-411: media fallback builds 1-episode specials/movies and multi-episode airing schedules without altering browse or unreleased entries', async () => {
  const subscribe = (resolvers.Subscription as any).media.subscribe
  const baseMedia = (overrides: Record<string, unknown>) => ({
    ...MEDIA_178789,
    externalLinks: [],
    ...overrides,
  })
  const fetchMedia = async (media: Record<string, unknown>) => {
    const fetch = async () => ({ status: 200, json: async () => ({ data: { Media: media } }) })
    const { value } = await subscribe(undefined, { input: { uri: `anilist:${media.id}` } }, { fetch, similarMedia: async () => undefined }).next()
    return value.media
  }

  const special = await fetchMedia(baseMedia({
    id: 162314,
    format: 'SPECIAL',
    episodes: 1,
    status: 'FINISHED',
    startDate: { year: 2023, month: 11, day: 5 },
    title: { english: 'Attack on Titan Special 2', romaji: 'Shingeki no Kyojin', native: null },
  }))
  expect(special.episodes).toHaveLength(1)
  expect(special.episodes[0].score).toBe(0.1)
  expect(special.episodes[0].episodeNumber).toBe(1)
  expect(special.episodes[0].url).toBeUndefined()

  const unreleased = await fetchMedia(baseMedia({ id: 999001, format: 'SPECIAL', episodes: 1, status: 'NOT_YET_RELEASED' }))
  expect(unreleased.episodes ?? []).toEqual([])

  const singleOna = await fetchMedia(baseMedia({
    id: 190327,
    format: 'ONA',
    episodes: 1,
    status: 'FINISHED',
    airingSchedule: { edges: [{ node: { episode: 1, airingAt: 1773903600 } }] },
  }))
  expect(singleOna.episodes ?? []).toEqual([])

  const stage2 = await fetchMedia(baseMedia({
    id: 210482,
    format: 'ONA',
    episodes: 11,
    status: 'RELEASING',
    airingSchedule: {
      edges: Array.from({ length: 11 }, (_, i) => ({
        node: { episode: 11 - i, airingAt: 1790323200 + (10 - i) * 7 * 86400 },
      })),
    },
  }))
  expect(stage2.episodes).toHaveLength(11)
  expect(stage2.episodes[0].episodeNumber).toBe(1)
  expect(stage2.episodes[0].score).toBe(0.1)
  expect(stage2.episodes[10].episodeNumber).toBe(11)
  expect(stage2.episodes.every((ep: { url?: string }) => ep.url === undefined)).toBe(true)

  const pageSubscribe = (resolvers.Subscription as any).mediaPage.subscribe
  const browseFetch = async () => ({
    status: 200,
    json: async () => ({
      data: {
        Page: {
          pageInfo: { lastPage: 1, hasNextPage: false, total: 1 },
          media: [baseMedia({ id: 162314, format: 'SPECIAL', episodes: 1, status: 'FINISHED' })],
        },
      },
    }),
  })
  const page = await pageSubscribe(undefined, { input: { search: 'Attack' } }, { fetch: browseFetch, similarMedia: async () => undefined }).next()
  expect(page.value.mediaPage.nodes[0].episodes ?? []).toEqual([])
})

const answering = (answer: unknown) => {
  const bodies: { query: string, variables: Record<string, unknown> }[] = []
  const fetch = async (_url: string, init?: { body?: string }) => {
    bodies.push(JSON.parse(init?.body ?? '{}'))
    return { status: 200, json: async () => answer }
  }
  return { ctx: { fetch, similarMedia: async () => undefined } as never, bodies }
}

const openRecorded = async (answer: { data: { Media: { id: number } } }, details = false) => {
  const { ctx, bodies } = answering(answer)
  const subscribe = (resolvers.Subscription as any).media.subscribe
  const { value } = await subscribe(undefined, { input: { uri: `anilist:${answer.data.Media.id}`, details } }, ctx).next()
  return { media: value.media, bodies }
}

// AniList's answer for the film Tenki no Ko (106286, idMal 38826) with its details, read signed out on 2026-12-06, and
// every field AniList's type decides, as the normalizer wrote them before AniList's books
test('an anime answer keeps every field its type decides as before', async () => {
  const { media, bodies } = await openRecorded(TENKI_FILM, true)
  expect(bodies.map(body => body.variables)).toEqual([{ id: 106286 }])
  expect(media).toMatchObject({ type: 'MOVIE', categories: ['ANIME', 'MOVIE'] })
  expect(media.handles.map(({ relation, node }: { relation: string, node: { uri: string, url: string } }) => [relation, node.uri, node.url]))
    .toEqual([['SAME_AS', 'mal:38826', 'https://myanimelist.net/anime/38826']])
  expect(media.streamingLinks).toEqual([
    { site: 'Netflix', url: 'https://www.netflix.com/title/81172898', icon: 'https://s4.anilist.co/file/anilistcdn/link/icon/10-rVGPom8RCiwH.png' },
    { site: 'Amazon Prime Video', url: 'https://www.primevideo.com/detail/0NUC5220USWNG1K1PGLDXDEE7U/', icon: 'https://s4.anilist.co/file/anilistcdn/link/icon/21-bDoNIomehkOx.png' },
    { site: 'Max', url: 'https://www.max.com/movies/87cba30c-2349-4276-95c1-011ade9eaff3', icon: 'https://s4.anilist.co/file/anilistcdn/link/icon/211-S2C1vx1Ex5N7.png' },
    { site: 'Max', url: 'https://www.max.com/movies/ba3f075a-bd48-4985-9e89-1469e6a7338a', icon: 'https://s4.anilist.co/file/anilistcdn/link/icon/211-S2C1vx1Ex5N7.png' },
  ])
  const picks: Pick[] = media.recommendations
  expect(picks.map(({ node }) => [node.uri, node.type, handleUris(node)]).slice(0, 6)).toEqual([
    ['anilist:21519', 'MOVIE', ['mal:32281']],
    ['anilist:16782', 'MOVIE', ['mal:16782']],
    ['anilist:1689', 'MOVIE', ['mal:1689']],
    ['anilist:142770', 'MOVIE', ['mal:50594']],
    ['anilist:114963', 'MOVIE', ['mal:41168']],
    ['anilist:142455', 'ONA', ['mal:50549']],
  ])
  const pickHandles = picks.flatMap(({ node }) => node.handles.map(({ node }) => node as { uri: string, url: string }))
  expect(pickHandles).toHaveLength(12)
  expect(pickHandles.filter(({ uri, url }) => url !== `https://myanimelist.net/anime/${uri.slice('mal:'.length)}`)).toEqual([])
  expect(Object.keys(media).filter(key => ['chapterCount', 'volumeCount', 'countryOfOrigin'].includes(key))).toEqual([])
})

// Post to Social's 18+ keeps out what AniList marks adult, read off the details a title page and the preview already ask
test("a title's details ask AniList's adult mark and keep it, true or false", async () => {
  const adult = { data: { Media: { ...TENKI_FILM.data.Media, isAdult: true } } }
  const unmarked = { data: { Media: { ...TENKI_MANGA.data.Media, isAdult: false } } }
  const marked = await openRecorded(adult)
  expect(marked.bodies[0]!.query).toMatch(/\n\s*isAdult\n/)
  expect(marked.media.isAdult).toBe(true)
  expect((await openRecorded(unmarked)).media.isAdult).toBe(false)
})

// Read signed out on 2026-12-06: Tenki no Ko's manga (110218, idMal 123968) with its details, Kumo desu ga, Nani ka?'s
// light novel (86406, idMal 95012) and Look Back (136807, idMal 138673). AniList showed no MANGA entry with a null
// format, so that one is the manga's answer with its format nulled by hand.
describe('a book AniList answers', () => {
  const BOOKS = [
    [TENKI_MANGA, 'MANGA', ['MANGA'], 'malmanga:123968', 13, 3],
    [{ data: { Media: { ...TENKI_MANGA.data.Media, format: null } } }, 'MANGA', ['MANGA'], 'malmanga:123968', 13, 3],
    [KUMO_NOVEL, 'NOVEL', ['NOVEL'], 'malmanga:95012', 384, 16],
    [LOOK_BACK, 'ONE_SHOT', ['MANGA'], 'malmanga:138673', 1, 1, 'jumpplus:ja.e3269754496401369355'],
  ] as const

  test('is typed and filed as a book by its AniList type, with its counts, its country, a manga id and its reading ids', async () => {
    for (const [answer, type, categories, handle, chapterCount, volumeCount, ...reading] of BOOKS) {
      const { media } = await openRecorded(answer)
      const label = `${media.uri} ${answer.data.Media.format}`
      expect(media, label).toMatchObject({ type, categories, chapterCount, volumeCount, countryOfOrigin: 'JP' })
      expect(handleUris(media), label).toEqual([handle, ...reading])
      expect(media.handles[0].node.url, label).toBe(`https://myanimelist.net/manga/${handle.slice('malmanga:'.length)}`)
      expect(mediumOf(media.origin, media.type), label).toBe('BOOK')
    }
  })

  test('is asked for by its id alone, with no type', async () => {
    const { bodies } = await openRecorded(TENKI_MANGA)
    expect(bodies.map(body => body.variables)).toEqual([{ id: 110218 }])
  })

  // a row of MyAnimeList's reading list that AniList has not joined names the book by its MyAnimeList manga id alone
  describe('at an address of its MyAnimeList manga id', () => {
    const ask = async (uri: string, details = false) => {
      const { ctx, bodies } = answering(CHAINSAW_MAN)
      const { value } = await (resolvers.Subscription as any).media.subscribe(undefined, { input: { uri, details } }, ctx).next()
      return { media: value.media, bodies }
    }

    test('is asked for once by that id as a manga, and answers as the book with its AniList id', async () => {
      for (const [uri, details] of [['malmanga:116778', false], ['ag:(malmanga:116778)', true]] as const) {
        const { media, bodies } = await ask(uri, details)
        expect(bodies.map(body => body.variables), uri).toEqual([{ idMal: 116778 }])
        expect(bodies[0]!.query, uri).toContain('Media(idMal: $idMal, type: MANGA)')
        expect(bodies[0]!.query.includes('characters('), uri).toBe(details)
        expect(media, uri).toMatchObject({ uri: 'anilist:105778', type: 'MANGA', categories: ['MANGA'], chapterCount: 232, volumeCount: 24 })
        expect(handleUris(media), uri).toEqual(['malmanga:116778', 'jumpplus:ja.e10834108156650024834', 'jumpplus:ja.e3270375685341574016'])
      }
    })

    test('an address naming its AniList id too is asked by the AniList id alone', async () => {
      const { bodies } = await ask('ag:(anilist:105778,malmanga:116778)')
      expect(bodies.map(body => body.variables)).toEqual([{ id: 105778 }])
      expect(bodies[0]!.query).toContain('Media(id: $id)')
    })

    test('a MyAnimeList anime id asks nothing, and the manga id joining the cluster asks AniList no second time', async () => {
      const { media, bodies } = await ask('ag:(mal:116778)')
      expect(media).toBeNull()
      expect(bodies).toEqual([])
      expect(shouldAskOnOrigins({ origin, supportedUris }, ['malmanga'])).toBe(false)
      expect(shouldAskOnOrigins({ origin, supportedUris }, ['anilist']), 'the control: its own id joining').toBe(true)
    })
  })

  // AniList's picks beside a manga are manga, and their `idMal` is a manga id: 53419's is 23419
  test('a recommended manga carries its MyAnimeList manga id and never an anime one', async () => {
    const { media } = await openRecorded(TENKI_MANGA, true)
    const picks: Pick[] = media.recommendations
    expect(picks.map(({ node }) => [node.uri, node.type, handleUris(node)])).toContainEqual(['anilist:53419', 'MANGA', ['malmanga:23419']])
    const handles = picks.flatMap(({ node }) => node.handles.map(({ node }) => node as { uri: string, url: string }))
    expect(handles.length).toBeGreaterThan(0)
    expect(handles.filter(({ uri, url }) => !uri.startsWith('malmanga:') || !url.includes('/manga/'))).toEqual([])
  })

  // Read signed out on 2026-12-07 with each link's language: Chainsaw Man (105778), finished, Omniscient Reader
  // (119257), a Korean webtoon still releasing, and Mushoku Tensei's light novel (85470), whose two pages are its
  // publisher's and its official site
  test('carries its readers and its publisher\'s pages, each with its language, and a count only once AniList has one', async () => {
    const chainsaw = (await openRecorded(CHAINSAW_MAN, true)).media
    expect(chainsaw).toMatchObject({ type: 'MANGA', status: 'FINISHED', chapterCount: 232, volumeCount: 24, countryOfOrigin: 'JP' })
    expect(chainsaw.streamingLinks.slice(0, 2)).toEqual([
      { site: 'Shonen Jump', url: 'https://www.shonenjump.com/j/rensai/chainsaw.html', icon: 'https://s4.anilist.co/file/anilistcdn/link/icon/236-6kySTdL3n20h.png', reads: true, language: 'ja' },
      { site: 'MANGA Plus', url: 'https://mangaplus.shueisha.co.jp/titles/100037', icon: null, reads: true, language: 'en' },
    ])
    expect(chainsaw.streamingLinks.filter((link: { reads: boolean }) => !link.reads).map((link: { site: string }) => link.site)).toEqual(['Official Site', 'Official Site', 'Official Site'])

    const webtoon = (await openRecorded(OMNISCIENT_READER, true)).media
    expect(webtoon).toMatchObject({ type: 'MANGA', categories: ['MANGA'], status: 'RELEASING', chapterCount: null, volumeCount: null, countryOfOrigin: 'KR' })

    const novel = (await openRecorded(MUSHOKU_NOVEL, true)).media
    expect(novel).toMatchObject({ type: 'NOVEL', categories: ['NOVEL'], chapterCount: 334, volumeCount: 26 })
    expect(novel.streamingLinks).toEqual([
      { site: 'Seven Seas Entertainment', url: 'https://sevenseasentertainment.com/series/mushoku-tensei-jobless-reincarnation-light-novel/', icon: 'https://s4.anilist.co/file/anilistcdn/link/icon/184-9V3yXRmfN9w3.png', reads: false, language: 'en' },
      { site: 'Official Site', url: 'https://mfbooks.jp/special/mushoku/mushoku.html', icon: null, reads: false, language: 'ja' },
    ])
  })

  // the reading links' rules are tests/unit/sources/reading/links.test.ts's; here, that the page's answer carries them
  test('names each reading platform\'s id its links give, the same for every viewer, and an anime none', async () => {
    const reading = (media: { handles: { relation: string, node: { uri: string, url: string, scope?: string } }[] }) =>
      media.handles.filter(({ node }) => !node.uri.startsWith('malmanga:')).map(({ relation, node }) => [relation, node.uri, node.scope, node.url])
    expect(reading((await openRecorded(CHAINSAW_MAN, true)).media)).toEqual([
      ['SAME_AS', 'jumpplus:ja.e10834108156650024834', 'RUN', 'https://shonenjumpplus.com/episode/10834108156650024834'],
      ['SAME_AS', 'jumpplus:ja.e3270375685341574016', 'RUN', 'https://shonenjumpplus.com/episode/3270375685341574016'],
    ])
    expect(reading((await openRecorded(OMNISCIENT_READER)).media).map(([, uri]) => uri)).toEqual(
      ['naver:ko.747269', 'webtoon:en.2154', 'webtoon:th.2106', 'webtoon:zh.2089', 'webtoon:es.2208', 'webtoon:fr.2175', 'webtoon:de.2582', 'webtoon:id.2109'])
    // read signed out on 2026-12-11: Solo Leveling (105398), which links Tapas among eleven reading sites
    expect(reading((await openRecorded(SOLO_LEVELING, true)).media)).toEqual([
      ['SAME_AS', 'tapas:en.solo_leveling_comic', 'RUN', 'https://tapas.io/series/solo-leveling-comic/info'],
    ])
    const anime = { data: { Media: { ...TENKI_FILM.data.Media, externalLinks: OMNISCIENT_READER.data.Media.externalLinks } } }
    expect(handleUris((await openRecorded(anime as never)).media).filter(uri => /^(webtoon|naver):/.test(uri)), 'an anime linking WEBTOON and Naver Webtoon').toEqual([])
  })

  test('is drawn on anime and stub alone and listed on stub alone', async () => {
    const { media } = await openRecorded(TENKI_MANGA, true)
    const sites = ['anime', 'movie', 'series', 'stub'] as const
    expect(sites.filter(site => siteMedia(media, site))).toEqual(['anime', 'stub'])
    expect(sites.filter(site => applyMediaFilters([media], {}, site).length)).toEqual(['stub'])
  })

  // AniList's start as the normalizer writes it, a UTC date string (`Mon, 03 Dec 2018 00:00:00 GMT`): a Year picked
  // beside a book format on stub.fkn.app's search listed no book
  test('is listed under the year it started', async () => {
    const { media } = await openRecorded(CHAINSAW_MAN)
    expect(applyMediaFilters([media], { seasonYear: 2018, formats: ['MANGA'] }, 'stub').map(row => row.uri)).toEqual(['anilist:105778'])
    expect(applyMediaFilters([media], { seasonYear: 2019, formats: ['MANGA'] }, 'stub'), 'the control: another year').toEqual([])
  })
})

// stub.fkn.app's search with a book format picked, and home's Popular reads row
describe('a browse of books', () => {
  // the bodies 0.0.115's extractor sent for an anime search and a filtered anime browse of three pages (2026-12-07):
  // the books' document is another one, so an anime browse asks AniList exactly what it asked before books
  test('an anime search and an anime browse ask exactly what they asked before', async () => {
    const sha = (input: Record<string, unknown>) => {
      const { ctx, requests } = browseContext({ lastPage: 3 })
      return openMediaPage(ctx, input).then(() => requests.map(request => sha256(JSON.stringify(request))))
    }
    expect(await sha({ search: 'frieren', formats: ['TV'], status: 'RELEASING' }))
      .toEqual(['386b14225b41a113fc15b91e824aa8d6d55630a7cafb6a15f5605d12df54c29e'])
    expect(await sha({ formats: ['TV', 'MOVIE'], status: 'FINISHED', genres: ['Action'], seasonYear: 2026 })).toEqual([
      'c519dbaab4581803e9cf8e4b529baf6c0f2ae69b2f0e098a5605b4b18f8de4d3',
      '88398cce6c60bb65569cd4ebae3104d40bac7dbfcf53ca301654a3233cff2cde',
      '73ee804cefd5fe474ad3b646ca7cebbf05b4fe0959f2e73c8d18f1c06e3a301a',
    ])
  })

  test('a book format asks for MANGA with the book formats alone, a year as a start date and no season', async () => {
    const { ctx, requests } = browseContext({ lastPage: 12 })

    await openMediaPage(ctx, { formats: ['MANGA', 'NOVEL'], status: 'RELEASING', season: 'SUMMER', seasonYear: 2019, genres: ['Action'], tags: ['Isekai'] })

    expect(requests.map(request => request.variables)).toEqual([1, 2, 3].map(page => ({
      startDate_like: '2019%',
      format_in: ['MANGA', 'NOVEL'],
      status: 'RELEASING',
      genre_in: ['Action'],
      tag_in: ['Isekai'],
      sort: ['POPULARITY_DESC'],
      page,
    })))
    expect(requests[0]!.query).toContain('type: MANGA')
    expect(requests[0]!.query, 'no season\'s most followed to measure a book against').not.toContain('top: Page')
    expect(requests[0]!.query, 'the card tags a Korean manga Webtoon').toMatch(/\bcountryOfOrigin\b/)
  })

  test('a search for a book asks one page of MANGA, ranked by SEARCH_MATCH', async () => {
    const { ctx, requests } = browseContext({ lastPage: 12 })

    await openMediaPage(ctx, { search: 'chainsaw man', formats: ['MANGA'] })

    expect(requests.map(request => request.variables)).toEqual([{ search: 'chainsaw man', format_in: ['MANGA'], sort: ['SEARCH_MATCH'], page: 1 }])
    expect(requests[0]!.query).toContain('type: MANGA')
  })

  // the search page never sends one, since one AniList browse asks for one type
  test('a format of each medium asks for the books alone', async () => {
    const { ctx, requests } = browseContext({ lastPage: 1 })

    await openMediaPage(ctx, { formats: ['TV', 'MANGA', 'ONE_SHOT'] })

    expect(requests[0]!.variables.format_in).toEqual(['MANGA', 'ONE_SHOT'])
    expect(requests[0]!.query).toContain('type: MANGA')
  })

  test('reading rankings stop on an empty page and limit new releases to 90 days through today', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-03-31T15:00:00Z'))
    const { ctx, requests } = browseContext({ lastPage: 10 })
    for (const bookShelf of ['TRENDING', 'RECENT', 'POPULAR']) {
      await openMediaPage(ctx, { formats: ['MANGA', 'ONE_SHOT'], bookShelf })
    }
    const common = { format_in: ['MANGA', 'ONE_SHOT'], isAdult: false, page: 1 }
    expect(requests.map(request => request.variables)).toEqual([
      { ...common, sort: ['TRENDING_DESC'] },
      { ...common, sort: ['START_DATE_DESC', 'POPULARITY_DESC'], status_not: 'NOT_YET_RELEASED', startDate_greater: 20251231, startDate_lesser: 20260401 },
      { ...common, sort: ['POPULARITY_DESC'] },
    ])
    expect(requests[1]!.query).toContain('startDate_lesser: $startDate_lesser')
    expect(requests[1]!.query).toContain('startDate_greater: $startDate_greater')
  })

  const mangaRanking = async (pages: unknown[][], options: { formats?: string[], categories?: string[], shelf?: string, more?: boolean } = {}) => {
    const requests: { page: number, sort: string[], retry?: boolean }[] = []
    const fetch = async (url: string, init: { body: string, retry?: boolean }) => {
      if (url !== ANILIST) throw new Error('Unexpected request')
      const { page, sort } = JSON.parse(init.body).variables
      requests.push({ page, sort, retry: init.retry })
      const media = pages[page - 1]
      if (!media) throw new Error('Page unavailable')
      return Response.json({ data: { Page: { media, pageInfo: { hasNextPage: options.more ?? true, lastPage: 100 } } } })
    }
    const { value } = await openMediaPage({ fetch } as never, {
      formats: options.formats ?? ['MANGA', 'ONE_SHOT'], categories: options.categories, bookShelf: options.shelf ?? 'TRENDING',
    })
    return { requests, ids: value.mediaPage.nodes.map((node: { id: string }) => Number(node.id)) }
  }
  const bookWithArt = (id: number, countryOfOrigin = 'JP', format = 'MANGA') => ({
    ...PAGE_MEDIA, type: 'MANGA', id, format, countryOfOrigin, isAdult: false, bannerImage: `https://s4.anilist.co/banner-${id}.jpg`,
  })

  test('Manga Trending reads on past webtoons and poster-only books, then stops at seven different illustrated titles', async () => {
    const first = [
      bookWithArt(100, 'KR'), bookWithArt(101, 'CN'), { ...bookWithArt(102), bannerImage: null },
      { ...bookWithArt(103), isAdult: true }, ...[4, 5, 6, 7, 8, 9].map(id => bookWithArt(id)),
    ]
    const { requests, ids } = await mangaRanking([first, [bookWithArt(9), bookWithArt(10, 'KR', 'ONE_SHOT')]])
    expect(requests.map(r => r.page)).toEqual([1, 2])
    expect(requests[1]).toEqual({ page: 2, sort: ['TRENDING_DESC'], retry: false })
    expect(ids).toEqual([100, 101, 102, 4, 5, 6, 7, 8, 9, 10])
  })

  test('Manga Trending counts each book once and spends at most three pages', async () => {
    const first = [1, 2, 3, 4, 5, 6].map(id => bookWithArt(id))
    const { requests, ids } = await mangaRanking([first, [bookWithArt(6)], [bookWithArt(12, 'US')], [bookWithArt(13)]])
    expect(requests.map(r => r.page)).toEqual([1, 2, 3])
    expect(ids).toEqual([1, 2, 3, 4, 5, 6, 12])
    const short = await mangaRanking([[bookWithArt(1)], [bookWithArt(2)], [bookWithArt(3)], [bookWithArt(4)]])
    expect(short.requests.map(r => r.page)).toEqual([1, 2, 3])
  })

  test('Manga Trending preserves the first page when the next fails and leaves other rankings alone', async () => {
    const first = [[bookWithArt(8)]]
    const failed = await mangaRanking(first)
    expect(failed.requests.map(r => r.page)).toEqual([1, 2])
    expect(failed.ids).toEqual([8])
    for (const options of [{ more: false }, { shelf: 'POPULAR' }, { shelf: 'RECENT' }]) {
      expect((await mangaRanking(first, options)).requests).toHaveLength(1)
    }
  })

  test.each(['TRENDING', 'POPULAR', 'RECENT'])('Webtoons %s stops at the first page with a matching comic', async shelf => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-03-31T15:00:00Z'))
    const options = { formats: ['MANGA'], shelf }
    const book = (id: number, country: string) => ({ ...bookWithArt(id, country), startDate: { year: 2026, month: 3, day: 31 } })
    const first = [book(1, 'JP'), { ...book(2, 'KR'), isAdult: true }]
    const next = [book(1, 'JP'), book(3, 'CN'), { ...book(4, 'KR'), bannerImage: null }]
    const { requests, ids } = await mangaRanking([first, next, [book(5, 'KR')]], options)
    expect(requests.map(r => r.page)).toEqual([1, 2])
    expect(requests[1]).toMatchObject({ sort: requests[0]!.sort, retry: false })
    expect(ids).toEqual([1, 3, 4])
    expect((await mangaRanking([next], options)).requests).toHaveLength(1)
    expect((await mangaRanking([first], { ...options, more: false })).requests).toHaveLength(1)
  })

  test('a Trending Manga search with a single format continues past a page of webtoons', async () => {
    const { requests, ids } = await mangaRanking([
      [bookWithArt(1, 'KR')], [bookWithArt(2, 'JP')], [bookWithArt(3, 'CN')],
    ], { formats: ['MANGA'], categories: ['MANGA'] })
    expect(requests.map(r => r.page)).toEqual([1, 2, 3])
    expect(ids).toContain(2)
  })

  test('Trending keeps the two reading categories separate and never reuses an empty result', async () => {
    const { ctx, requests } = browseContext({ lastPage: 1 }, [bookWithArt(1, 'JP'), bookWithArt(2, 'KR')])
    const manga = { bookShelf: 'TRENDING', formats: ['MANGA', 'ONE_SHOT'] }
    const webtoons = { bookShelf: 'TRENDING', formats: ['MANGA'] }
    await openMediaPage(ctx, manga)
    await openMediaPage(ctx, { ...manga, categories: ['MANGA'] })
    await openMediaPage(ctx, webtoons)
    await openMediaPage(ctx, webtoons)
    expect(requests).toHaveLength(2)
    await openMediaPage(ctx, { ...webtoons, genres: ['Action'] })
    expect(requests).toHaveLength(3)
    const empty = browseContext({ lastPage: 1 }, [bookWithArt(3, 'JP')])
    await openMediaPage(empty.ctx, webtoons)
    await openMediaPage(empty.ctx, webtoons)
    expect(empty.requests).toHaveLength(2)
  })

  test('Webtoons skips ineligible recent titles and retains earlier answers if a later page fails', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-03-31T15:00:00Z'))
    const options = { formats: ['MANGA'], shelf: 'RECENT' }
    const book = { ...bookWithArt(1, 'KR'), startDate: { year: 2026, month: 3, day: 24 } }
    const pages = [
      [{ ...book, status: 'NOT_YET_RELEASED' }, { ...book, id: 2, countryOfOrigin: 'JP' }],
      [{ ...book, id: 3, startDate: { year: 2020, month: 3, day: 24 } }, { ...book, id: 4, startDate: { year: 2026, month: 3, day: null } }],
    ]
    const { requests, ids } = await mangaRanking(pages, options)
    expect(requests.map(r => r.page)).toEqual([1, 2, 3])
    expect(ids).toEqual([2])
    const capped = await mangaRanking([...pages, [{ ...book, id: 5, countryOfOrigin: 'JP' }], [book]], options)
    expect(capped.requests.map(r => r.page)).toEqual([1, 2, 3])
    expect(capped.ids).toEqual([2, 5])
  })

  test.each([
    { status: 0, wait: 0 },
    { status: 503, wait: 0 },
    { status: 403, wait: 300 },
    { status: 429, wait: 300 },
    { status: 200, error: 429, wait: 300 },
    { status: 503, retry: '12', wait: 12 },
    { status: 429, retry: 'Wed, 01 Jan 2020 00:07:00 GMT', wait: 420 },
  ])('reading shelf retries after $status with a $wait second pause when both sources fail', async ({ status, error, retry, wait }) => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2020-01-01T00:00:00Z'))
    vi.resetModules()
    const { resolvers: isolated } = await import('../../../../src/sources/anilist/extractor')
    let calls = 0
    const fetch = async (url: string) => {
      if (url !== ANILIST) return new Response('', { status: 503 })
      if (++calls === 1) {
        if (!status) throw new Error('Network interrupted')
        return Response.json({ data: null, errors: [{ status: error ?? status }] }, { status, headers: retry ? { 'Retry-After': retry } : {} })
      }
      return Response.json({ data: { Page: { media: [bookWithArt(1, 'KR')] } } })
    }
    const input = { formats: ['MANGA'], bookShelf: 'TRENDING' }
    const read = async () => (await (isolated.Subscription as any).mediaPage.subscribe(undefined, { input }, { fetch }).next()).value.mediaPage.nodes
    expect(await read()).toHaveLength(0)
    if (wait) {
      vi.advanceTimersByTime(wait * 1000 - 1)
      expect(await read()).toHaveLength(0)
      expect(calls).toBe(1)
      vi.advanceTimersByTime(1)
    }
    expect(await read()).toHaveLength(1)
    expect(calls).toBe(2)
  })

  test('an incomplete date, an upcoming work or an older book cannot pass as a recent release', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-03-31T15:00:00Z'))
    const book = { ...CHAINSAW_MAN.data.Media, isAdult: false, startDate: { year: 2026, month: 3, day: 31 } }
    const rows = await browsedNodes([
      book,
      { ...book, id: 2, startDate: { year: 2026, month: 3, day: null } },
      { ...book, id: 3, startDate: { year: 2026, month: 4, day: 1 } },
      { ...book, id: 4, startDate: { year: 2025, month: 12, day: 31 } },
      { ...book, id: 5, status: 'NOT_YET_RELEASED' },
      { ...book, id: 6, isAdult: true },
      { ...book, id: 7, startDate: { year: 2026, month: 1, day: 1 } },
    ], { formats: ['MANGA'], bookShelf: 'RECENT' })
    expect(rows.map((row: { uri: string }) => row.uri)).toEqual(['anilist:105778', 'anilist:7'])
  })

  test('a listing of books leaves out what AniList marks adult, and a search for one keeps it', async () => {
    const books = [{ ...CHAINSAW_MAN.data.Media, isAdult: false }, { ...CHAINSAW_MAN.data.Media, id: 2, isAdult: true }]
    const uris = (nodes: { uri: string }[]) => nodes.map(node => node.uri)

    expect(uris(await browsedNodes(books, { formats: ['MANGA'], sorts: ['POPULARITY_DESC'] }))).toEqual(['anilist:105778'])
    expect(uris(await browsedNodes(books, { search: 'chainsaw man', formats: ['MANGA'] }))).toEqual(['anilist:105778', 'anilist:2'])
  })
})
