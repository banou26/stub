// Carrying a field through aggregation takes THREE separate edits: `mediaToGQL`, which the one-row
// path returns whole, and the reduce over a multi-row cluster, which has to say per field whether the
// highest-scored source wins it or the cluster unions it. Missing any one is silent for a nullable
// field: no type error, no thrown read, just a page that filters to nothing because every row lost the
// season it was filtered on.
import { beforeEach, expect, test } from 'vite-plus/test'

import { aggregateFields } from '../../../../src/worker/graph/plugins/fields'
import { makeMedia } from '../../../../src/sources/utils'
import { aggregateEpisode, aggregateMedia } from '../../../../src/worker/store/aggregate'
import { resetStore } from '../../../../src/worker/store/db'
import { normalizeToStoreMedia } from '../../../../src/worker/store/normalize'

const row = (uri: string, fields: Record<string, unknown> = {}) => ({
  uri,
  origin: uri.slice(0, uri.indexOf(':')),
  id: uri.slice(uri.indexOf(':') + 1),
  url: null,
  score: null,
  type: null,
  categories: [],
  status: null,
  titles: [],
  descriptions: [],
  shortDescriptions: [],
  trailers: [],
  covers: [],
  banners: [],
  season: null,
  seasonYear: null,
  genres: [],
  tags: [],
  scope: 'RUN',
  ...fields,
}) as any

beforeEach(() => { resetStore() })

test('a one-row cluster carries season, seasonYear, genres and tags through', () => {
  const aggregated = aggregateMedia([row('anilist:108465', {
    season: 'SUMMER', seasonYear: 2026, genres: ['Sci-Fi'], tags: ['Time Skip'],
  })], 'https://x')
  expect(aggregated.season).toBe('SUMMER')
  expect(aggregated.seasonYear).toBe(2026)
  expect(aggregated.genres).toEqual(['Sci-Fi'])
  expect(aggregated.tags).toEqual(['Time Skip'])
})

// Handed lowest-scored first on purpose: the sort inside aggregateMedia is what decides, never the
// caller's order, and passing them pre-sorted would pass with the sort deleted.
test('a cluster takes season and seasonYear from the highest-scored source that names one', () => {
  const anilist = row('anilist:108465', { score: 0.9, season: 'SUMMER', seasonYear: 2026 })
  const kitsu = row('kitsu:42323', { score: 0.5, season: 'FALL', seasonYear: 2025 })
  const aggregated = aggregateMedia([kitsu, anilist], 'https://x')
  expect(aggregated.season).toBe('SUMMER')
  expect(aggregated.seasonYear).toBe(2026)
})

// The season pair is quoted from ONE member, unlike every other scalar here, which is won field by
// field. SUMMER and 2026 only mean anything together, and store/filter.ts matches on both, so a pair
// assembled from two disagreeing members would answer a season page that no source put the media in.
test('the season pair comes from one source, not one field at a time', () => {
  const anilist = row('anilist:108465', { score: 0.9, season: null, seasonYear: 2026 })
  const kitsu = row('kitsu:42323', { score: 0.5, season: 'FALL', seasonYear: 2025 })
  const aggregated = aggregateMedia([kitsu, anilist], 'https://x')
  expect(aggregated.season, 'the only source that named one').toBe('FALL')
  expect(aggregated.seasonYear, 'its year, not the higher-scored source\u2019s').toBe(2025)
})

test('and the highest-scored source that names a season wins the whole pair', () => {
  const anilist = row('anilist:108465', { score: 0.9, season: 'SUMMER', seasonYear: 2026 })
  const kitsu = row('kitsu:42323', { score: 0.5, season: 'FALL', seasonYear: 2025 })
  const aggregated = aggregateMedia([kitsu, anilist], 'https://x')
  expect(aggregated.season).toBe('SUMMER')
  expect(aggregated.seasonYear).toBe(2026)
})

// A year on its own cannot be mixed with anything, so it is still won field by field: jikan publishes
// one for a film that has no season at all, and dropping it would cost the year filter that row.
test('a year with no season anywhere in the cluster is still carried', () => {
  const jikan = row('mal:1', { score: 0.9, season: null, seasonYear: 2026 })
  const kitsu = row('kitsu:2', { score: 0.5, season: null, seasonYear: null })
  const aggregated = aggregateMedia([kitsu, jikan], 'https://x')
  expect(aggregated.season).toBeNull()
  expect(aggregated.seasonYear).toBe(2026)
})

// Genres and tags are the one pair that UNIONS rather than being won, because a catalogue publishing
// three genres is not contradicting one publishing five, and a filter is only as good as the labels
// the cluster kept.
test('genres and tags union across a cluster', () => {
  const anilist = row('anilist:108465', { score: 0.9, genres: ['Sci-Fi', 'Action'], tags: ['Time Skip'] })
  const kitsu = row('kitsu:42323', { score: 0.5, genres: ['Comedy'], tags: ['Male Protagonist'] })
  const aggregated = aggregateMedia([kitsu, anilist], 'https://x')
  expect(aggregated.genres).toEqual(['Sci-Fi', 'Action', 'Comedy'])
  expect(aggregated.tags).toEqual(['Time Skip', 'Male Protagonist'])
})

// The same genre in two cases is one genre. Listed twice it reads as a bug in the chip row, and it
// doubles the list a user picks from.
test('genres and tags dedupe case-insensitively, keeping the highest-scored spelling', () => {
  const anilist = row('anilist:108465', { score: 0.9, genres: ['Sci-Fi'], tags: ['Time Skip'] })
  const kitsu = row('kitsu:42323', { score: 0.5, genres: ['sci-fi', 'Comedy'], tags: ['TIME SKIP'] })
  const aggregated = aggregateMedia([kitsu, anilist], 'https://x')
  expect(aggregated.genres).toEqual(['Sci-Fi', 'Comedy'])
  expect(aggregated.tags).toEqual(['Time Skip'])
})

// JustWatch's Sport and Science-Fiction are AniList's Sports and Sci-Fi, so a merged title lists each once
test('a genre two sources spell two ways is listed once, in the highest-scored spelling', () => {
  const anilist = row('anilist:1', { score: 0.9, genres: ['Comedy', 'Sports', 'Sci-Fi'] })
  const justwatch = row('justwatch:2', { score: 0.5, genres: ['Animation', 'Sport', 'Science-Fiction'] })
  expect(aggregateMedia([justwatch, anilist], 'https://x').genres).toEqual(['Comedy', 'Sports', 'Sci-Fi', 'Animation'])
})

// The three-edit rule this file opens with, applied to the field the search page's card and list modes
// lead with. Only AniList publishes a schedule, and it is NOT the highest-scored source in a cluster
// jikan also answered, so a field won by the top source alone would lose it on exactly the media that
// have one.
test('the next airing and the schedule are carried through, from whichever source has them', () => {
  const airing = { episodeNumber: 11, airingAt: 'Sun, 06 Sep 2026 15:30:00 GMT' }
  const schedule = [airing, { episodeNumber: 12, airingAt: 'Sun, 13 Sep 2026 15:30:00 GMT' }]

  const alone = aggregateMedia([row('anilist:1', { nextAiringEpisode: airing, airingSchedule: schedule })], 'https://x')
  expect(alone.nextAiringEpisode).toEqual(airing)
  expect(alone.airingSchedule).toEqual(schedule)

  const jikan = row('mal:1', { score: 0.9, nextAiringEpisode: null, airingSchedule: null })
  const anilist = row('anilist:1', { score: 0.8, nextAiringEpisode: airing, airingSchedule: schedule })
  expect(aggregateMedia([jikan, anilist], 'https://x').nextAiringEpisode).toEqual(airing)
  expect(aggregateMedia([jikan, anilist], 'https://x').airingSchedule).toEqual(schedule)
})

test('a cluster nobody scheduled anything for carries none', () => {
  const aggregated = aggregateMedia([row('mal:1', { score: 0.9 }), row('anilist:1', { score: 0.8 })], 'https://x')
  expect(aggregated.nextAiringEpisode ?? null).toBeNull()
})

/**
 * episodeCount is the one field resolved by the TIER rather than by the single best row, and the
 * reason is that it is a claim about the world rather than a spelling.
 *
 * It cannot answer worse than the reduce: the tier it reads is the same top score the sort puts
 * first, so the two differ only when that tier disagrees with itself, where the reduce takes whichever
 * row arrived first. Cluster order is HTTP arrival order, so that case is non-deterministic today.
 *
 * A weighted SUM was written first and measured wrong three ways, including publishing Crunchyroll's
 * folded 24 once four streaming catalogues echoed it. See store/consensus.ts.
 */
test('a better source is not outvoted by any number of worse ones', () => {
  const echoed = aggregateMedia([
    row('mal:1', { score: 0.9, episodeCount: 11 }),
    row('cr:1', { score: 0.5, episodeCount: 24 }),
    row('jw:1', { score: 0.2, episodeCount: 24 }),
    row('nf:1', { score: 0.2, episodeCount: 24 }),
    row('appletv:1', { score: 0.2, episodeCount: 24 }),
    row('paramount:1', { score: 0.2, episodeCount: 24 }),
  ], 'https://stub.moe')
  expect(echoed.episodeCount).toBe(11)
})

// and agreement decides among equals, which is the half the reduce resolves by arrival order
test('and agreement decides among equals', () => {
  const agreed = aggregateMedia([
    row('other:1', { score: 0.9, episodeCount: 24 }),
    row('mal:1', { score: 0.9, episodeCount: 11 }),
    row('anizip:1', { score: 0.9, episodeCount: 11 }),
  ], 'https://stub.moe')
  expect(agreed.episodeCount).toBe(11)
})

// the one-row path returns mediaToGQL whole and never reaches the reduce, so it needs its own case
test('a single source is its own answer', () => {
  expect(aggregateMedia([row('anizip:1', { score: null, episodeCount: 11 })], 'https://stub.moe').episodeCount)
    .toBe(11)
})

// the old store, still read on `?store=legacy`, takes the same day the graph does (graph/plugins/partial-dates.test.ts)
test('a day a lower-scored source names wins over a year or month it falls in, and kitsu\'s last of the month does not', () => {
  const mal = row('mal:1', { score: 0.9, startDate: '2027-10', endDate: '2027' })
  const anilist = row('anilist:1', { score: 0.8, startDate: 'Fri, 15 Oct 2027 00:00:00 GMT', endDate: 'Fri, 17 Dec 2027 00:00:00 GMT' })
  const kitsu = row('kitsu:1', { score: 0.3, startDate: '2027-10-31', endDate: '2027-12-31' })
  const aggregated = aggregateMedia([kitsu, anilist, mal], 'https://stub.moe')
  expect([aggregated.startDate, aggregated.endDate]).toEqual(['Fri, 15 Oct 2027 00:00:00 GMT', 'Fri, 17 Dec 2027 00:00:00 GMT'])
  const placeholders = aggregateMedia([kitsu, mal], 'https://stub.moe')
  expect([placeholders.startDate, placeholders.endDate]).toEqual(['2027-10', '2027'])
  const kitsuDay = aggregateMedia([row('kitsu:1', { score: 0.3, startDate: '2027-10-15' }), mal], 'https://stub.moe')
  expect(kitsuDay.startDate, 'nor kitsu\'s mid-month day').toBe('2027-10')
})

test('the old store takes AniList\'s first of a month, and a month inside a year, as the graph does', () => {
  const mal = row('mal:1', { score: 0.9, startDate: '2027-10', endDate: '2027' })
  const anilist = row('anilist:1', { score: 0.8, startDate: 'Fri, 01 Oct 2027 00:00:00 GMT', endDate: '2027-12' })
  const aggregated = aggregateMedia([anilist, mal], 'https://stub.moe')
  expect([aggregated.startDate, aggregated.endDate]).toEqual(['Fri, 01 Oct 2027 00:00:00 GMT', '2027-12'])
})

// HOR-1011: what a stream offers is one source's, so each source's episode handle carries its own, which
// the watch page's cards read, and the merged episode, which speaks for every source, carries none
const episode = (uri: string, score: number, audioLanguages: string[]) => ({
  uri,
  origin: uri.slice(0, uri.indexOf(':')),
  id: uri.slice(uri.indexOf(':') + 1),
  mediaUri: 'anilist:1',
  score,
  episodeNumber: 2,
  titles: [],
  videoQualities: ['HD'],
  audioQualities: ['5.1'],
  audioLanguages,
  subtitleLanguages: ['en'],
}) as any

test('each source\'s episode keeps what its stream offers, and the merged episode claims none of it', () => {
  const crunchyroll = episode('cr:GX1', 0.5, ['ja-JP', 'en-US', 'de-DE'])
  const prime = episode('amazon:B1', 0.2, ['ja'])
  const facts = (node: { videoQualities?: unknown, audioQualities?: unknown, audioLanguages?: unknown, subtitleLanguages?: unknown }) =>
    [node.videoQualities, node.audioQualities, node.audioLanguages, node.subtitleLanguages]

  const merged = aggregateEpisode([prime, crunchyroll], 'https://x')
  expect(merged.handles?.map(handle => [handle.node.uri, ...facts(handle.node)])).toEqual([
    ['cr:GX1', ['HD'], ['5.1'], ['ja-JP', 'en-US', 'de-DE'], ['en']],
    ['amazon:B1', ['HD'], ['5.1'], ['ja'], ['en']],
  ])
  expect(facts(merged), 'not the top source\'s as the whole episode\'s').toEqual([null, null, null, null])

  const alone = aggregateEpisode([prime], 'https://x')
  expect(facts(alone.handles![0]!.node), 'one source, the same').toEqual([['HD'], ['5.1'], ['ja'], ['en']])
  expect(facts(alone)).toEqual([null, null, null, null])
})

test('aggregateEpisode picks the highest-scored non-null episode averageScore', () => {
  const top = { ...episode('omdb:e1', 0.8, []), averageScore: 91 }
  const low = { ...episode('tvmaze:e1', 0.3, []), averageScore: 76 }
  expect(aggregateEpisode([low, top], 'https://x').averageScore).toBe(91)
  expect(aggregateEpisode([{ ...episode('omdb:e1', 0.8, []), averageScore: null }, low], 'https://x').averageScore).toBe(76)
})

test('aggregateMedia keeps only the highest-scored non-empty relations list', () => {
  const first = row('anilist:513', {
    score: 0.8,
    relations: [{ relation: 'ADAPTATION', format: 'MANGA', uri: 'anilist:999', origin: 'anilist', id: '999', url: null, status: null, titles: [], covers: [], startDate: null, episodeCount: null }],
  })
  const second = row('omdb:tt0092067', {
    score: 0.3,
    relations: [{ relation: 'ALTERNATIVE', format: 'MOVIE', uri: 'omdb:tt888', origin: 'omdb', id: 'tt888', url: null, status: null, titles: [], covers: [], startDate: null, episodeCount: null }],
  })
  const merged = aggregateMedia([second, first], 'https://stub.moe')
  expect(merged.relations?.map(r => r.node.uri)).toEqual(['anilist:999'])
})

// AniList alone names them and only Post to Social reads them, so a row that names none gains no key, on both read paths
test("AniList's spoiler tags are kept apart from tags, from its answer to one row, a cluster and the graph's row", () => {
  const answer = makeMedia({ origin: 'anilist', id: '108465', tags: ['Time Skip'], spoilerTags: ['Twist'] })
  expect(normalizeToStoreMedia(answer).spoilerTags).toEqual(['Twist'])
  expect('spoilerTags' in normalizeToStoreMedia({ ...answer, spoilerTags: [] }), 'none').toBe(false)
  const anilist = row('anilist:108465', { score: 0.9, tags: ['Time Skip'], spoilerTags: ['Twist'] })
  const kitsu = row('kitsu:42323', { score: 0.5, tags: ['Male Protagonist'] })
  expect(aggregateMedia([anilist], 'https://x').spoilerTags).toEqual(['Twist'])
  const merged = aggregateMedia([kitsu, anilist], 'https://x')
  expect([merged.tags, merged.spoilerTags]).toEqual([['Time Skip', 'Male Protagonist'], ['Twist']])
  expect('spoilerTags' in aggregateMedia([kitsu], 'https://x'), 'none named').toBe(false)

  const member = (uri: string, score: number, raw: Record<string, unknown>) =>
    ({ uri, origin: uri.slice(0, uri.indexOf(':')), id: uri.slice(uri.indexOf(':') + 1), owned: true, score, raw: { uri, ...raw }, fieldSeq: {} })
  const graph = (...members: ReturnType<typeof member>[]) => aggregateFields({
    cluster: { id: 'cl', aggUri: 'ag:()', scope: 'RUN', runLength: null, runLengthTier: null, runLengthWitnesses: 0, runLengthFrom: [], anomalies: [] },
    members, related: [], relations: [], locationOrigin: '',
  })
  const graphRow = graph(member('kitsu:42323', 0.5, { tags: ['Male Protagonist'] }), member('anilist:108465', 0.9, { tags: ['Time Skip'], spoilerTags: ['Twist'] }))
  expect([graphRow.tags, graphRow.spoilerTags]).toEqual([['Time Skip', 'Male Protagonist'], ['Twist']])
  expect('spoilerTags' in graph(member('kitsu:42323', 0.5, { tags: ['Male Protagonist'] })), 'none named on the graph').toBe(false)
})
