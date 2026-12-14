import { expect, test } from 'vite-plus/test'

import {
  aggregateEpisodeFields, aggregateFields, type MemberRow, type RelationRow,
} from '../../../../src/worker/graph/plugins/fields'

const member = (uri: string, score: number, raw: Record<string, unknown>): MemberRow => ({
  uri, origin: uri.slice(0, uri.indexOf(':')), id: uri.slice(uri.indexOf(':') + 1),
  owned: true, score, raw: { uri, ...raw }, fieldSeq: {},
})
const aggregate = (members: MemberRow[], relations: RelationRow[] = []) => aggregateFields({
  cluster: {
    id: 'cl', aggUri: 'ag:()', scope: 'RUN', runLength: null, runLengthTier: null, runLengthWitnesses: 0,
    runLengthFrom: [], anomalies: [],
  },
  members, related: [], relations, locationOrigin: '',
})

test('a season and its year stay together even when a higher-ranked source gives only the year', () => {
  const fall = member('kitsu:1', 0.5, { season: 'FALL', seasonYear: 2025 })
  const year = member('anilist:1', 0.9, { seasonYear: 2026 })
  expect(aggregate([fall, year])).toMatchObject({ season: 'FALL', seasonYear: 2025 })
  expect(aggregate([year])).toMatchObject({ season: null, seasonYear: 2026 })
})

test('genres and tags combine across members, keeping one spelling and keeping spoilers distinct', () => {
  const low = member('jw:1', 0.5, { genres: ['Animation', 'Sport', 'Science-Fiction'], tags: ['TIME SKIP', 'Comedy'] })
  const high = member('anilist:1', 0.9, { genres: ['Sports', 'Sci-Fi'], tags: ['Time Skip'], spoilerTags: ['Twist'] })
  expect(aggregate([low, high])).toMatchObject({
    genres: ['Sports', 'Sci-Fi', 'Animation'], tags: ['Time Skip', 'Comedy'], spoilerTags: ['Twist'],
  })
  expect(aggregate([low])).not.toHaveProperty('spoilerTags')
})

test('a source without a schedule cannot hide the next airing from one with a schedule', () => {
  const airing = { episodeNumber: 11, airingAt: 'Sun, 06 Sep 2026 15:30:00 GMT' }
  const scheduled = member('anilist:1', 0.8, { nextAiringEpisode: airing, airingSchedule: [airing] })
  const high = member('mal:1', 0.9, { nextAiringEpisode: null, airingSchedule: null })
  expect(aggregate([high, scheduled])).toMatchObject({ nextAiringEpisode: airing, airingSchedule: [airing] })
  expect(aggregate([high]).nextAiringEpisode).toBeNull()
})

test('narrative relations come from the highest-ranked member with a nonempty list', () => {
  const low = member('omdb:tt1', 0.3, {})
  const high = member('anilist:1', 0.8, {})
  const edges = [low, high].map(source => ({
    fromUri: source.uri, toUri: source.uri + '2', relation: 'ADAPTATION', format: 'MANGA', claimer: source.origin, node: {},
  }))
  expect(aggregate([low, high], edges).relations).toMatchObject([{ node: { uri: 'anilist:12' } }])
  expect(aggregate([low, high], edges.slice(0, 1)).relations).toMatchObject([{ node: { uri: 'omdb:tt12' } }])
})

test('each stream keeps its own languages and qualities while the episode takes the best available rating', () => {
  const facts = { videoQualities: ['HD'], audioQualities: ['5.1'], subtitleLanguages: ['en'] }
  const low = { ...member('amazon:B1', 0.2, { ...facts, audioLanguages: ['ja'], averageScore: 76 }), via: 'member' }
  const high = { ...member('cr:GX1', 0.5, { ...facts, audioLanguages: ['ja', 'de'], averageScore: 91 }), via: 'member' }
  const slot = { id: 'slot', number: 2 }
  const merged = aggregateEpisodeFields({ slot, clusterUri: 'anilist:1', rows: [low, high] })
  expect(merged.averageScore).toBe(91)
  expect(merged.handles).toMatchObject([
    { node: { uri: 'cr:GX1', ...facts, audioLanguages: ['ja', 'de'] } },
    { node: { uri: 'amazon:B1', ...facts, audioLanguages: ['ja'] } },
  ])
  for (const key of [...Object.keys(facts), 'audioLanguages']) expect(merged[key] ?? null).toBeNull()
  expect(aggregateEpisodeFields({
    slot, clusterUri: 'anilist:1', rows: [low, { ...high, raw: { ...high.raw, averageScore: null } }],
  }).averageScore).toBe(76)
})
