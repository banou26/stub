// The viewer's merge order (Settings), as aggregateFields follows it. The default tuning is pinned over the merge corpus's
// cases and 42 clusters of the recorded Summer 2026 season (one pass, 2026-09-12 answers, inputs as the pass
// handed them, handles, episodes and relations cut and descriptions cut to 120 characters).
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { expect, test } from 'vite-plus/test'

import { DEFAULT_MERGE_ORDER } from '../../../../../src/sources/merge-order'
import { TITLE_SOURCES } from '../../../../../src/sources/offline/normalize'
import { aggregateFields, type MemberRow } from '../../../../../src/worker/graph/plugins/fields'
import { fromGoodSource } from '../../../../../src/utils/theater'

type Options = Parameters<typeof aggregateFields>[0]

const CASES = new URL('../../../../corpus/cases/', import.meta.url)

const corpusClusters = (): [string, Options][] => readdirSync(CASES).sort().map(file => {
  const rows = (JSON.parse(readFileSync(new URL(file, CASES), 'utf8')) as { rows: Record<string, unknown>[] }).rows
  const members: MemberRow[] = rows.map(row => ({
    uri: String(row.uri),
    origin: String(row.origin),
    id: String(row.id),
    owned: true,
    score: typeof row.score === 'number' ? row.score : null,
    raw: row,
    fieldSeq: {},
  }))
  return [file, {
    cluster: { id: `cl:${file}`, aggUri: 'ag:()', scope: 'RUN', runLength: null, runLengthTier: null, runLengthWitnesses: 0, runLengthFrom: [], anomalies: [] },
    members,
    related: [],
    relations: [],
    locationOrigin: '',
  }]
})

const seasonClusters = (): [string, Options][] =>
  (JSON.parse(readFileSync(new URL('./__fixtures__/summer-2026-clusters.json', import.meta.url), 'utf8')) as Omit<Options, 'locationOrigin'>[])
    .map(options => [options.cluster.id, { ...options, locationOrigin: '' }])

const CLUSTERS = [...corpusClusters(), ...seasonClusters()]

const digests = (merge: (options: Options) => unknown) =>
  CLUSTERS.map(([name, options]) => `${name} ${createHash('sha256').update(JSON.stringify(merge(options))).digest('hex')}`).join('\n') + '\n'

test('the default order matches the recorded field choices', async () => {
  expect(CLUSTERS.length, 'the corpus and the season sample are read').toBe(296)
  await expect(digests(options => aggregateFields(options))).toMatchFileSnapshot('./__snapshots__/merge-default.txt')
})

test('an order the default one follows merges as no order does', () => {
  const unset = digests(options => aggregateFields(options))
  for (const order of [[], DEFAULT_MERGE_ORDER, DEFAULT_MERGE_ORDER.slice(0, 3), ['extsrc', ...DEFAULT_MERGE_ORDER, 'other']]) {
    expect(digests(options => aggregateFields({ ...options, order })), order.join()).toBe(unset)
  }
})

const member = (uri: string, score: number | null, raw: Record<string, unknown>): MemberRow => {
  const origin = uri.slice(0, uri.indexOf(':'))
  return { uri, origin, id: uri.slice(origin.length + 1), owned: true, score, raw: { uri, origin, ...raw }, fieldSeq: {} }
}
const text = (field: string, value: string, score: number, language = 'en') => ({ language, [field]: value, score })
const image = (url: string, score: number) => ({ url, score })

// one show as each source answers it, with the scores their extractors give
const SHOW = [
  member('mal:1', 0.9, {
    titles: [text('title', 'MyAnimeList English', 0.9), text('title', 'MyAnimeList Romaji', 0.4, 'jp-en')],
    descriptions: [text('description', 'MyAnimeList synopsis', 0.9)],
    covers: [image('https://mal.test/cover.jpg', 0.9)],
    status: 'FINISHED',
    startDate: '2020-01-05',
  }),
  member('anilist:1', 0.8, {
    titles: [text('title', 'AniList English', 0.8), text('title', 'AniList Romaji', 0.8, 'jp-en')],
    descriptions: [text('description', 'AniList description', 0.8)],
    covers: [image('https://anilist.test/cover.jpg', 0.8)],
    banners: [image('https://anilist.test/strip.jpg', 0.05)],
    status: 'RELEASING',
    startDate: '2020-01-04',
  }),
  member('kitsu:1', 0.3, { titles: [text('title', 'Kitsu English', 0.3)], banners: [image('https://kitsu.test/banner.jpg', 0.3)] }),
  member('anizip:1', null, { titles: [text('title', 'AniZip English', 0.9)], banners: [image('https://anizip.test/fanart.jpg', 0.9)], status: 'CANCELLED' }),
  member('extsrc:1', 0.85, { titles: [text('title', 'ExtSource English', 0.85)] }),
]

const merged = (members: MemberRow[], order?: readonly string[], off?: readonly string[]) => aggregateFields({
  cluster: { id: 'cl', aggUri: 'ag:()', scope: 'RUN', runLength: 12, runLengthTier: 0.8, runLengthWitnesses: 2, runLengthFrom: [], anomalies: [] },
  members,
  related: [],
  relations: [],
  locationOrigin: '',
  order,
  off,
})
const pick = (media: ReturnType<typeof merged>, field: string, key: string) => (media[field] as Record<string, string>[]).map(entry => entry[key])

test('AniList portraits lead by default while other covers keep their order and a custom order still wins', () => {
  const anilist = image('https://anilist.test/cover.jpg', 0.8)
  const mal = image('https://mal.test/cover.jpg', 0.9)
  const kitsu = image('https://kitsu.test/cover.jpg', 0.3)
  const members = [...SHOW, member('kitsu:2', 0.3, { covers: [kitsu] })]
  expect(merged(members).covers).toEqual([anilist, mal, kitsu])
  expect(merged(members.toReversed()).covers).toEqual([anilist, mal, kitsu])
  expect(pick(merged(members, ['kitsu']), 'covers', 'url')).toEqual([kitsu.url, mal.url, anilist.url])
  expect(merged(members, [], ['anilist']).covers).toEqual([mal, anilist, kitsu])
})

test('a bundled AniList poster keeps its place until the live AniList artwork arrives', () => {
  const bundled = image('https://s4.anilist.co/cover.jpg', 0.2)
  const other = image('https://anilist.co.example/other.jpg', 0.2)
  const offline = member('offline:1', 0.2, { covers: [other, bundled] })
  const mal = SHOW[0]!
  expect(pick(merged([mal, offline]), 'covers', 'url')).toEqual([bundled.url, 'https://mal.test/cover.jpg', other.url])
  expect(pick(merged([...SHOW, offline]), 'covers', 'url')[0]).toBe('https://anilist.test/cover.jpg')
  expect(pick(merged([mal, offline], ['kitsu']), 'covers', 'url')[0]).toBe('https://mal.test/cover.jpg')
  expect(pick(merged([mal, offline], ['anilist']), 'covers', 'url')[0]).toBe(bundled.url)
  expect(pick(merged([mal, offline], ['cr', 'anilist']), 'covers', 'url')[0]).toBe(bundled.url)
  expect(pick(merged([mal, offline], ['anilist'], ['anilist']), 'covers', 'url')[0]).toBe('https://mal.test/cover.jpg')
  expect(pick(merged([mal, offline], [], ['anilist']), 'covers', 'url')[0]).toBe('https://mal.test/cover.jpg')
})

test('moving AniList above MyAnimeList promotes its titles, description and status, and keeps its strip banner last', () => {
  const tuned = merged(SHOW)
  expect(pick(tuned, 'titles', 'title')).toEqual(['MyAnimeList English', 'AniZip English', 'ExtSource English', 'AniList English', 'AniList Romaji', 'MyAnimeList Romaji', 'Kitsu English'])
  expect([pick(tuned, 'descriptions', 'description')[0], tuned.status, tuned.startDate]).toEqual(['MyAnimeList synopsis', 'FINISHED', '2020-01-05'])

  const moved = merged(SHOW, ['anilist', 'mal'])
  expect(pick(moved, 'titles', 'title')).toEqual(['AniList English', 'AniList Romaji', 'MyAnimeList English', 'ExtSource English', 'AniZip English', 'MyAnimeList Romaji', 'Kitsu English'])
  expect(pick(moved, 'descriptions', 'description')).toEqual(['AniList description', 'MyAnimeList synopsis'])
  expect(pick(moved, 'covers', 'url')).toEqual(['https://anilist.test/cover.jpg', 'https://mal.test/cover.jpg'])
  expect([moved.status, moved.startDate], 'the scalars follow, and AniZip\'s unscored row still supplies none').toEqual(['RELEASING', '2020-01-04'])
  expect(pick(moved, 'banners', 'url'), 'AniList\'s strip under every other banner').toEqual(['https://anizip.test/fanart.jpg', 'https://kitsu.test/banner.jpg', 'https://anilist.test/strip.jpg'])
  expect(pick(merged(SHOW, ['anilist', 'cr', 'offline', 'kitsu']), 'banners', 'url'), 'even with AniList first, and Kitsu moved above AniZip')
    .toEqual(['https://kitsu.test/banner.jpg', 'https://anizip.test/fanart.jpg', 'https://anilist.test/strip.jpg'])
  expect([moved.score, moved.episodeCount], 'the order stays out of the score and the length').toEqual([tuned.score, tuned.episodeCount])
})

test('a source moved past another of the same score wins the tie', () => {
  const pair = [member('kitsu:2', 0.3, { titles: [text('title', 'Kitsu Title', 0.3)], status: 'FINISHED' }), member('tmdb:2', 0.3, { titles: [text('title', 'TMDB Title', 0.3)], status: 'RELEASING' })]
  expect([pick(merged(pair), 'titles', 'title')[0], merged(pair).status]).toEqual(['Kitsu Title', 'FINISHED'])
  const order = DEFAULT_MERGE_ORDER.filter(origin => origin !== 'tmdb').toSpliced(DEFAULT_MERGE_ORDER.indexOf('kitsu'), 0, 'tmdb')
  expect([pick(merged(pair, order), 'titles', 'title')[0], merged(pair, order).status]).toEqual(['TMDB Title', 'RELEASING'])
})

test('LiveChart moved to the top takes MyAnimeList\'s score exactly, so the earlier place wins their tie', () => {
  const pair = [member('mal:3', 0.9, { titles: [text('title', 'MyAnimeList Title', 0.9)] }), member('livechart:3', 0.6, { titles: [text('title', 'LiveChart Title', 0.6)] })]
  expect(pick(merged(pair, ['livechart']), 'titles', 'title')).toEqual(['LiveChart Title', 'MyAnimeList Title'])
})

test('AniZip moved above MyAnimeList leads the titles, though its row carries no score', () => {
  const pair = [member('mal:6', 0.9, { titles: [text('title', 'MyAnimeList Title', 0.9)] }), member('anizip:6', null, { titles: [text('title', 'AniZip Title', 0.9)] })]
  expect(pick(merged(pair), 'titles', 'title')).toEqual(['MyAnimeList Title', 'AniZip Title'])
  expect(pick(merged(pair, ['anizip']), 'titles', 'title')).toEqual(['AniZip Title', 'MyAnimeList Title'])
})

test('an added source tied with a ranked one comes after it', () => {
  const trio = [
    member('mal:4', 0.9, { titles: [text('title', 'MyAnimeList Title', 0.9)], status: 'FINISHED' }),
    member('extsrc:4', 0.9, { titles: [text('title', 'ExtSource Title', 0.9)], status: 'CANCELLED' }),
    member('anilist:4', 0.8, { titles: [text('title', 'AniList Title', 0.8)] }),
  ]
  const moved = merged(trio, ['anilist'])
  expect([pick(moved, 'titles', 'title'), moved.status]).toEqual([['AniList Title', 'MyAnimeList Title', 'ExtSource Title'], 'FINISHED'])
})

test('a source moved down leads the characters only after the sources above it', () => {
  const actor = { language: 'ja', person: { id: 'x:1', name: 'Kouichi Yamadera' } }
  const spike = (origin: string) => ({ id: `${origin}:c1`, names: ['Spike Spiegel'], image: `https://${origin}.test/spike.jpg`, role: 'MAIN', voiceActors: [actor] })
  const pair = [
    member('mal:5', 0.9, { credits: { score: 0.7, characters: [spike('mal')], staff: [] } }),
    member('anilist:5', 0.8, { credits: { characters: [spike('anilist')], staff: [] } }),
  ]
  expect(pick(merged(pair), 'characters', 'image'), 'AniList\'s faces lead by default').toEqual(['https://anilist.test/spike.jpg'])
  const last = [...DEFAULT_MERGE_ORDER.filter(origin => origin !== 'anilist'), 'anilist']
  expect(pick(merged(pair, last), 'characters', 'image')).toEqual(['https://mal.test/spike.jpg'])
})

test('the leading description reads at its place in the order, so the home hero takes a show the first source described', () => {
  const kitsu = [member('kitsu:1', 0.3, { titles: [text('title', 'Kitsu English', 0.3)], shortDescriptions: [text('shortDescription', 'Kitsu synopsis', 0.3)] })]
  const descriptions = (media: ReturnType<typeof merged>) => media.shortDescriptions as { shortDescription: string, score: number }[]
  expect(fromGoodSource({ shortDescriptions: descriptions(merged(kitsu)) }), 'Kitsu is no good source by default').toBe(false)
  const first = descriptions(merged(kitsu, ['kitsu']))
  expect(first[0]).toEqual({ language: 'en', shortDescription: 'Kitsu synopsis', score: 0.9 })
  expect(fromGoodSource({ shortDescriptions: first })).toBe(true)
})

// A bundled season title is the one a live source gives (src/sources/offline/normalize.ts `TITLE_SOURCES`).
test('a bundled title ranks as the source the build took it from, wherever the viewer puts that source, unless it is off', () => {
  const bundled = { ...text('title', 'AniList English', 0.2), rankedAs: TITLE_SOURCES.al }
  const card = [
    member('offline:mal-7', 0.2, { titles: [bundled] }),
    member('kitsu:7', 0.3, { titles: [text('title', 'Kitsu English', 0.3)] }),
  ]
  expect(pick(merged(card), 'titles', 'title')).toEqual(['AniList English', 'Kitsu English'])
  expect(pick(merged(card, ['mal', 'anizip', 'livechart', 'cr', 'kitsu']), 'titles', 'title'), 'Kitsu put above AniList').toEqual(['Kitsu English', 'AniList English'])
  expect(merged(card, [], ['anilist']).titles, 'AniList turned off').toEqual([text('title', 'Kitsu English', 0.3), bundled])
})
