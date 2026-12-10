/**
 * A book's units in `plugin:aggregate`: the slots a reading platform's chapters fill, on hand-built rows.
 *
 * A unit row sets no `episodeNumber`, so every video rule passes it by. It joins another row only on its unit and
 * number, and only a reading origin's row is read as a unit.
 */
import { afterAll, beforeAll, expect, test } from 'vite-plus/test'

import { enableGraph, episodesOf as readEpisodes } from '../../../../../src/worker/graph'
import { closeGraph } from '../../../../../src/worker/graph/engine'
import { ingestAnswers } from '../../../../../src/worker/graph/ingest'
import { aggregatePlugin } from '../../../../../src/worker/graph/plugins/aggregate'
import { directPlugin } from '../../../../../src/worker/graph/plugins/direct'
import { profilePlugin } from '../../../../../src/worker/graph/plugins/profile'
import { runPlugins } from '../../../../../src/worker/graph/plugins/runner'
import { answer, episode, media, rowsOf, sameAs, title } from './fixtures'

const manga = (uri: string, claims: string[], fields: Record<string, unknown> = {}) => media(uri, {
  type: 'MANGA', categories: ['MANGA'], titles: [title('en', uri)], handles: claims.map(claim => sameAs(media(claim))), ...fields,
})

/** One platform's list: each row `[episode id, title, unitNumber]`, a special with no number. */
const edition = (uri: string, rows: [string, string, number | null][], fields: Record<string, unknown> = {}) => media(uri, {
  episodes: rows.map(([id, text, unitNumber]) => episode(`${uri}-${id}`, uri, {
    unit: 'CHAPTER', ...unitNumber === null ? {} : { unitNumber }, titles: [title('en', text)], ...fields,
  })),
})

const OMNISCIENT_EN: [string, string, number | null][] = [
  ['1', 'Episode 0 - Prologue', 0], ['2', 'Episode 1', 1], ['3', 'Episode 2', 2], ['4', 'Episode 3', 3],
  ['314', '(S2) Ep. 312 - Chapter 51, Colossal Story (1)', 312], ['315', '(S2) Ep. 313 - Chapter 51, Colossal Story (2)', 313],
  ['200', 'Season 1 Afterword', null],
]
const OMNISCIENT_FR: [string, string, number | null][] = [
  ['1', 'Prologue', 0], ['2', 'Ep.1', 1], ['3', 'Ep.2', 2], ['4', 'Ep.3', 3], ['314', 'Ep.312', 312], ['315', 'Ep.313', 313],
  ['201', 'Postface de la saison 1', null],
]

/** Every slot of one uri's cluster: its id, its `number` column, and the rows that fill it. */
const slotsOf = async (uri: string) =>
  (await rowsOf(
    `MATCH (m:Media {uri: $uri})-[:MEMBER_OF]->(c:Cluster)<-[:SLOT_OF]-(s:Slot)
     OPTIONAL MATCH (e:Episode)-[f:FILLS]->(s)
     RETURN s.id AS id, s.number AS number, e.uri AS episode, f.number AS fills
     ORDER BY id, episode`,
    { uri }
  )).reduce<Record<string, { number: unknown, fills: string[], numbers: unknown[] }>>((slots, row) => {
    const slot = slots[String(row.id)] ??= { number: row.number, fills: [], numbers: [] }
    slot.fills.push(String(row.episode))
    slot.numbers.push(row.fills)
    return slots
  }, {})

const clusterIdOf = async (uri: string) =>
  String((await rowsOf('MATCH (m:Media {uri: $uri})-[:MEMBER_OF]->(c:Cluster) RETURN c.id AS id', { uri }))[0]!.id)

beforeAll(async () => {
  await enableGraph(true)
  await ingestAnswers([
    // Omniscient Reader in English and in French: the two lists join row for row
    await answer('media', manga('anilist:119257', ['webtoon:en.2154', 'webtoon:fr.2175'])),
    await answer('media', edition('webtoon:en.2154', OMNISCIENT_EN)),
    await answer('media', edition('webtoon:fr.2175', OMNISCIENT_FR)),
    // two lists numbered by their platform's own sequence, which name different chapters by one number
    await answer('media', manga('anilist:900', ['webtoon:en.9001', 'webtoon:fr.9002'])),
    await answer('media', edition('webtoon:en.9001', [['1', '[Season 1] Ep. 1', 1], ['2', '[Season 1] Ep. 2', 2]], { unitSequence: true })),
    await answer('media', edition('webtoon:fr.9002', [['1', '[Saison 1] Ep. 1', 1], ['2', '[Saison 1] Ep. 2', 2]], { unitSequence: true })),
    // AniList counts 232 chapters, and the platform lists 315
    await answer('media', manga('anilist:1000', ['webtoon:en.1000'], { chapterCount: 232 })),
    await answer('media', edition('webtoon:en.1000', Array.from({ length: 315 }, (_, index) => [String(index + 1), `Episode ${index + 1}`, index + 1]))),
    // a unit that sets an episode number by mistake
    await answer('media', manga('anilist:1100', ['webtoon:en.1100'])),
    await answer('media', edition('webtoon:en.1100', [['7', 'Episode 2', 2]], { episodeNumber: 7 })),
    // a video row that sets `unit`, which no rule reads off a video's origin
    await answer('media', media('kitsu:300', {
      type: 'TV', categories: ['ANIME', 'SERIES'], titles: [title('en', 'Three hundred')],
      episodes: [
        episode('kitsu:300-1', 'kitsu:300', { episodeNumber: 1, unit: 'CHAPTER', unitNumber: 7, titles: [title('en', 'One')] }),
        episode('kitsu:300-2', 'kitsu:300', { episodeNumber: 2, titles: [title('en', 'Two')] }),
      ],
    })),
  ])
  const report = await runPlugins([profilePlugin, directPlugin, aggregatePlugin], { reason: 'manual' })
  expect(report.runs.filter(run => run.failed)).toEqual([])
})

afterAll(async () => {
  await closeGraph()
})

test('two editions\' chapters join by number, chapter 0 included, and each special keeps a slot of its own', async () => {
  const id = await clusterIdOf('anilist:119257')
  const both = (number: number, en: string, fr = en) => ({
    [`${id}#CHAPTER:${number}`]: { number: null, fills: [`webtoon:en.2154-${en}`, `webtoon:fr.2175-${fr}`], numbers: [null, null] },
  })
  expect(await slotsOf('anilist:119257')).toEqual({
    ...both(0, '1'), ...both(1, '2'), ...both(2, '3'), ...both(3, '4'), ...both(312, '314'), ...both(313, '315'),
    [`${id}#s:webtoon:en.2154-200`]: { number: null, fills: ['webtoon:en.2154-200'], numbers: [null] },
    [`${id}#s:webtoon:fr.2175-201`]: { number: null, fills: ['webtoon:fr.2175-201'], numbers: [null] },
  })
})

test('two lists numbered by their own sequence never join', async () => {
  const slots = await slotsOf('anilist:900')
  expect(Object.values(slots).map(slot => slot.fills)).toEqual([
    ['webtoon:en.9001-1'], ['webtoon:en.9001-2'], ['webtoon:fr.9002-1'], ['webtoon:fr.9002-2'],
  ])
})

test('the episode list runs from the lowest unit up, the specials last', async () => {
  const [cluster] = await rowsOf('MATCH (m:Media {uri: \'anilist:119257\'})-[:MEMBER_OF]->(c:Cluster) RETURN c.episodes AS episodes')
  const ids = (JSON.parse(String(cluster!.episodes)) as { _id: string }[]).map(entry => entry._id.slice(entry._id.indexOf('#') + 1))
  expect(ids).toEqual([
    'CHAPTER:0', 'CHAPTER:1', 'CHAPTER:2', 'CHAPTER:3', 'CHAPTER:312', 'CHAPTER:313',
    's:webtoon:en.2154-200', 's:webtoon:fr.2175-201',
  ])
})

test('a unit\'s episode says its unit, and a video episode gains no key', async () => {
  const episodesOf = async (uri: string) => {
    const [cluster] = await rowsOf('MATCH (m:Media {uri: $uri})-[:MEMBER_OF]->(c:Cluster) RETURN c.episodes AS episodes', { uri })
    return JSON.parse(String(cluster!.episodes)) as Record<string, unknown>[]
  }
  const pick = ({ episodeNumber, unit, unitNumber, unitSequence }: Record<string, unknown>) => ({ episodeNumber, unit, unitNumber, unitSequence })
  const omniscient = await episodesOf('anilist:119257')
  expect(pick(omniscient.at(5)!)).toEqual({ episodeNumber: null, unit: 'CHAPTER', unitNumber: 313, unitSequence: false })
  expect(pick(omniscient.at(-1)!), 'a special').toEqual({ episodeNumber: null, unit: 'CHAPTER', unitNumber: null, unitSequence: false })
  expect(pick((await episodesOf('anilist:900'))[0]!)).toEqual({ episodeNumber: null, unit: 'CHAPTER', unitNumber: 1, unitSequence: true })
  const video = await episodesOf('kitsu:300')
  expect(video.map(entry => entry.episodeNumber)).toEqual([1, 2])
  expect(video.flatMap(entry => Object.keys(entry)).filter(key => key.startsWith('unit'))).toEqual([])
})

// what the page reads: the cluster's list as `Media.episodes` answers it, which drops a video's special for parity
test('the episode list a page reads keeps a book\'s every unit, its specials too', async () => {
  const listed = await readEpisodes(await clusterIdOf('anilist:119257'))
  expect(listed.map(entry => entry.unitNumber ?? entry.uri)).toEqual([0, 1, 2, 3, 312, 313, 'ag:(webtoon:en.2154-200)', 'ag:(webtoon:fr.2175-201)'])
  expect((await readEpisodes(await clusterIdOf('kitsu:300'))).map(entry => entry.episodeNumber), 'the control: a video\'s, as before').toEqual([1, 2])
})

// A guard, green before units too: AniList's chapter count is no episode count, so no unit is trimmed against it.
test('a platform listing more units than AniList counts keeps every one', async () => {
  expect(Object.keys(await slotsOf('anilist:1000'))).toHaveLength(315)
})

test('a unit that sets an episode number by mistake is numbered by its unit alone', async () => {
  const id = await clusterIdOf('anilist:1100')
  expect(await slotsOf('anilist:1100')).toEqual({ [`${id}#CHAPTER:2`]: { number: null, fills: ['webtoon:en.1100-7'], numbers: [null] } })
})

test('a video row that sets `unit` keeps the slot its number gives it', async () => {
  const id = await clusterIdOf('kitsu:300')
  expect(await slotsOf('kitsu:300')).toEqual({
    [`${id}#1`]: { number: 1, fills: ['kitsu:300-1'], numbers: [1] },
    [`${id}#2`]: { number: 2, fills: ['kitsu:300-2'], numbers: [2] },
  })
})
