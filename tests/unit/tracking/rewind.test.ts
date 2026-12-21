import { expect, test } from 'vite-plus/test'

import type { Activity } from '../../../src/tracking/history'
import { type EntryValues, type JournalEntry, openJournal, parseJournal } from '../../../src/tracking/journal'
import { rewindYear } from '../../../src/tracking/rewind'
import { memoryStore } from './memory-store'

const local = (year: number, month = 1, day = 1, hour = 0, minute = 0) => new Date(year, month - 1, day, hour, minute).getTime()
const day = local(2024, 2, 29, 12)
const now = local(2026, 12, 21)
const stamp = { at: day, by: 'a' }
const entry = (id: string, fields: Partial<EntryValues>, ids = ['anilist:' + id]): JournalEntry => ({
  id, ids, fields: Object.fromEntries(Object.entries(fields).map(([name, value]) => [name, { value, stamp }])),
})
const show = entry('1', { type: 'TV', title: 'The Show', status: 'REWATCHING' })
const film = entry('2', { type: 'MOVIE', title: 'A film' })
const book = entry('3', { bookType: 'MANGA', title: 'A book' })
const change = (entry: string, changes: Activity['changes'], before: Activity['before'] = {}, at = day, by = 'a'): Activity =>
  ({ entry, changes, before, at, stamp: { at, by } })
const imported = (entry: string, changes: Activity['changes'], at = day): Activity => ({
  ...change(entry, changes, {}, at), sourceId: 'anilist:' + entry + ':' + at, stamp: { at: now, by: 'other' },
})
const summary = (events: Activity[], entries: JournalEntry[] = [show, film, book]) =>
  rewindYear(entries, events, 2024, now).records.map(row => [row.kind, row.unit, row.number])

test('one local year is selected, including leap day and the final millisecond, with no date from list snapshots', () => {
  const first = local(2023, 12, 31, 23, 59)
  const rows = [
    change('1', { progress: 3 }, { progress: 2 }, local(2025) - 1),
    change('1', { progress: 4 }, { progress: 3 }, local(2025)),
    change('1', { progress: 1 }, { progress: null }, first),
    change('1', { progress: 2 }, { progress: 1 }),
  ]
  const report = rewindYear([show], rows, 2024, now)
  expect(report.records.map(row => [row.at, row.number])).toEqual([[day, 2], [local(2025) - 1, 3]])
  expect(report).toMatchObject({ firstAt: first, year: 2024, years: [2026, 2025, 2024, 2023] })
  expect(rewindYear([show], rows, undefined, now).year).toBe(2025)
  expect(rewindYear([show], rows, 2026, now).records).toEqual([])
  expect(rewindYear([entry('1', { progress: 12, completedAt: { year: 2021 } })], [], undefined, now))
    .toEqual({ year: 2026, years: [2026], records: [] })
})

test('one step logs one unit, films never also count as episodes, and volume-only progress stays an update', () => {
  expect(summary([
    change('1', { progress: 8, status: 'COMPLETED' }, { progress: 7 }),
    change('2', { status: 'COMPLETED', progress: 1 }, {}, day + 1),
    change('3', { progress: 12, progressVolumes: 2 }, { progress: 11 }, day + 2),
    change('3', { progressVolumes: 3 }, { progressVolumes: 2 }, day + 3),
  ])).toEqual([
    ['episode', 'episode', 8], ['film', 'film', undefined], ['chapter', 'chapter', 12], ['update', 'volume', 3],
  ])
  expect(summary([change('2', { status: 'COMPLETED' })])).toEqual([['film', 'film', undefined]])
  expect(summary([change('2', { progress: 1 })])).toEqual([['film', 'film', undefined]])
  expect(summary([change('1', { progress: 1 })], [entry('1', { type: 'TV', episodeCount: 1 })])).toEqual([['episode', 'episode', 1]])
})

test('legacy snapshots, missing titles and jumps never supply guessed units', () => {
  expect(summary([
    change('1', { progress: 8 }, { progress: 3 }),
    change('3', { progress: 8 }, {}, day + 1),
    change('4', { progress: 1 }, {}, day + 2),
    change('5', { progress: 1 }, {}, day + 3),
    change('6', { progress: 1 }, {}, day + 4),
    change('7', { progress: 1 }, {}, day + 5),
  ], [show, book, entry('4', { episodeCount: 1 }), entry('5', { episodeCount: 12 }, ['mal:7']), entry('6', {}, ['malmanga:7'])]))
    .toEqual([
      ['update', 'episode', 8], ['update', 'chapter', 8], ['update', undefined, 1], ['episode', 'episode', 1],
      ['chapter', 'chapter', 1], ['update', undefined, 1],
    ])
  expect(rewindYear([], [change('e', { progress: 8 })], undefined, now)).toMatchObject({
    year: 2024, years: [2026, 2024], records: [{ entry: 'e', at: day, kind: 'update', number: 8 }],
  })
})

test('sparse local statuses cross years in time order and a new status ends that repeat', () => {
  expect(summary([
    change('1', { progress: 4 }, { progress: 3 }, day + 5),
    change('1', { progress: 3 }, { progress: 2 }, day + 3),
    change('1', { status: 'REWATCHING' }, {}, local(2023, 12, 31)),
    change('1', { status: 'COMPLETED', progress: 2 }, { progress: 1 }, day + 2),
    change('1', { progress: 1 }, {}, day),
    imported('1', { status: 'REWATCHING', progress: 9 }, day + 4),
  ])).toEqual([
    ['rewatch', 'episode', 1], ['rewatch', 'episode', 2], ['episode', 'episode', 3],
    ['update', 'episode', 9], ['episode', 'episode', 4],
  ])
  expect(summary([change('1', { progress: 1 })])).toEqual([['episode', 'episode', 1]])
})

test('only explicit repeats count and a saved increase never multiplies the work or the step', () => {
  expect(summary([
    change('1', { rewatchCount: 3 }, { rewatchCount: 2 }),
    change('2', { rewatchCount: 2, status: 'COMPLETED', progress: 1 }, { rewatchCount: 1 }, day + 1),
    change('3', { progress: 42, status: 'REWATCHING' }, { progress: 41 }, day + 2),
    change('3', { rewatchCount: 1 }, { rewatchCount: 0 }, day + 3),
    change('1', { status: 'COMPLETED', progress: 4, rewatchCount: 5 }, { status: 'REWATCHING', progress: 3, rewatchCount: 4 }, day + 4),
  ])).toEqual([
    ['rewatch', undefined, undefined], ['rewatch', 'film', undefined], ['reread', 'chapter', 42],
    ['reread', undefined, undefined], ['rewatch', 'episode', 4],
  ])
  expect(summary([
    change('1', { score: 90 }), change('1', { status: 'PLANNING' }), change('1', { status: 'PAUSED' }),
    change('1', { rewatchCount: 7 }), change('1', { status: 'REWATCHING' }),
    change('1', { progress: 2 }, { progress: 3 }), change('1', { rewatchCount: 2 }, { rewatchCount: 3 }), change('1', {}),
  ])).toEqual([])
})

test('imported endpoints use activity time, never a later write stamp or an inferred range', () => {
  const rows = [
    imported('1', { status: 'WATCHING', progress: 1 }),
    imported('1', { status: 'WATCHING', progress: 8 }, day + 1),
    imported('3', { status: 'REWATCHING', progress: 1 }, day + 2),
    imported('2', { status: 'COMPLETED' }, day + 3),
  ]
  expect(summary(rows)).toEqual([
    ['update', 'episode', 1], ['update', 'episode', 8], ['update', 'chapter', 1], ['film', 'film', undefined],
  ])
  const result = rewindYear([show, film, book], rows, undefined, now)
  expect(result.year).toBe(2024)
  expect(result.firstAt).toBe(day)
  expect(result.records.every(item => item.imported)).toBe(true)
})

test('one local match wins an import, ambiguous film imports stay out of totals and independent repeats survive', () => {
  expect(summary([
    imported('1', { progress: 2 }, day - 1),
    change('1', { progress: 2 }, { progress: 1 }),
    change('1', { progress: 3 }, { progress: 2 }, day + 400_000),
    change('1', { progress: 2, status: 'REWATCHING' }, { progress: 1 }, day + 800_000),
    imported('2', { status: 'COMPLETED' }, day + 900_000),
    imported('2', { status: 'COMPLETED' }, day + 1_900_000),
    change('2', { rewatchCount: 2 }, { rewatchCount: 1 }, day + 2_900_000),
    change('2', { rewatchCount: 3 }, { rewatchCount: 2 }, day + 3_900_000),
  ])).toEqual([
    ['episode', 'episode', 2], ['episode', 'episode', 3], ['rewatch', 'episode', 2],
    ['update', 'film', undefined], ['rewatch', 'film', undefined], ['rewatch', 'film', undefined],
  ])
  expect(summary([imported('1', { progress: 2 }, local(2024, 2, 28, 23, 59)), change('1', { progress: 2 }, { progress: 1 }, local(2024, 2, 29))]))
    .toEqual([['update', 'episode', 2], ['episode', 'episode', 2]])
})

test('identical units on two devices count once without dropping other titles or units', () => {
  expect(summary([
    change('1', { progress: 4 }, { progress: 3 }, day, 'a'),
    change('1', { progress: 4 }, { progress: 3 }, day + 100, 'b'),
    change('1', { progress: 5 }, { progress: 4 }, day + 200, 'b'),
    change('3', { progress: 4 }, { progress: 3 }, day + 300, 'b'),
  ])).toEqual([['episode', 'episode', 4], ['episode', 'episode', 5], ['chapter', 'chapter', 4]])
})

test('the journal’s original correction time, removal barrier and undo survive the merged view', async () => {
  const store = memoryStore()
  let clock = local(2023, 12, 31, 23, 59)
  const journal = await openJournal(store, { now: () => clock, uuid: () => '1' })
  const series = { kind: 'catalogue' as const, ids: ['anilist:1'], keys: [] }
  await journal.save(series, { title: 'The Show', type: 'TV', progress: 8, status: 'REWATCHING' })
  clock += 300_000
  await journal.save(series, { progress: 1 })
  expect(rewindYear(journal.listEntries(), journal.history(), 2023, now).records).toMatchObject([
    { kind: 'rewatch', number: 1, at: local(2023, 12, 31, 23, 59) },
  ])
  clock++
  await journal.save(series, { progress: 2 })
  clock++
  await journal.save(series, { progress: 1 })
  await journal.remove(series)
  const before = store.text()
  const { records } = rewindYear(journal.listEntries(), journal.history(), 2023, now)
  expect(records).toMatchObject([{ title: 'The Show', uri: 'ag:(anilist:1)', kind: 'rewatch' }])
  expect(rewindYear(journal.listEntries(), journal.history(), 2024, now).records).toEqual([])
  expect(store.text()).toEqual(before)
  expect(journal.find(series).state).toBe('NOT_LISTED')
  clock++
  await journal.save(series, { progress: 1 })
  expect(rewindYear(journal.listEntries(), journal.history(), 2024, now).records).toMatchObject([{ kind: 'episode', number: 1 }])
  const old = parseJournal(store.text(), journal.device)
  await journal.clearHistory()
  journal.absorb(journal.device, [old])
  expect(rewindYear(journal.listEntries(), journal.history(), 2023, now).records).toEqual([])
  expect(journal.find(series).state).toBe('LISTED')
})

test('only safe title paths and public cache keys cross the boundary, with no account details or write stamps', () => {
  const cover = 'https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/1.jpg'
  const rows = rewindYear([
    entry('1', { type: 'TV', title: 'Example', cover }),
    { ...entry('2', { type: 'TV', cover: 'https://private.invalid/poster.jpg?token=secret' }, []), key: 'private:server?token=secret' },
    entry('3', { type: 'MOVIE', cover: 'https://user:secret@images.justwatch.com/poster/123.jpg' }, ['anilist:1/../../private']),
  ], [change('1', { progress: 1 }), change('2', { progress: 1 }, {}, day + 1), imported('3', { status: 'COMPLETED' }, day + 2)], 2024, now).records
  expect(rows[0]).toMatchObject({ title: 'Example', cover, uri: 'ag:(anilist:1)' })
  for (const row of rows.slice(1)) {
    expect(row.uri).toBeUndefined()
    expect(row.cover).toBeUndefined()
  }
  expect(JSON.stringify(rows)).not.toMatch(/secret|stamp|sourceId|before|changes|private/)
})

test('a film’s separate progress and completed edits are one completion, independent repeats are separate', () => {
  expect(summary([
    change('2', { progress: 1 }),
    change('2', { status: 'COMPLETED' }, {}, day + 360_000),
    change('2', { status: 'REWATCHING', progress: 0 }, { status: 'COMPLETED', progress: 1 }, day + 720_000),
    change('2', { progress: 1 }, { progress: 0 }, day + 1_080_000),
    change('2', { status: 'COMPLETED' }, { status: 'REWATCHING' }, day + 1_440_000),
  ])).toEqual([['film', 'film', undefined], ['rewatch', 'film', undefined]])
  expect(summary([
    change('2', { status: 'COMPLETED' }),
    change('2', { progress: 1 }, {}, day + 360_000),
  ])).toEqual([['film', 'film', undefined]])
})

test('a matching imported repeat never creates another record and conflicting device evidence is kept out of totals', () => {
  expect(summary([
    change('1', { progress: 3, status: 'REWATCHING' }, { progress: 2 }),
    imported('1', { status: 'REWATCHING', progress: 3 }, day + 1),
    change('3', { progress: 4 }, { progress: 3 }, day + 2, 'a'),
    change('3', { progress: 4 }, { progress: 1 }, day + 3, 'b'),
  ])).toEqual([['rewatch', 'episode', 3], ['update', 'chapter', 4]])
})

test('duplicate work repeats are compared by counter, not discarded for sharing a day', () => {
  expect(summary([
    change('1', { rewatchCount: 2 }, { rewatchCount: 1 }, day, 'a'),
    change('1', { rewatchCount: 2 }, { rewatchCount: 1 }, day + 1, 'b'),
    change('1', { rewatchCount: 3 }, { rewatchCount: 2 }, day + 2, 'b'),
  ])).toEqual([['rewatch', undefined, undefined], ['rewatch', undefined, undefined]])
})

test('an explicitly selected empty year remains in the picker after a clear', () => {
  expect(rewindYear([], [], 2020, now)).toEqual({ year: 2020, years: [2026, 2020], records: [] })
})

test('the same work started on two offline devices produces one title with distinct units, ambiguous handles give no link', () => {
  const left = entry('left', { type: 'TV', title: 'One' }, ['anilist:42'])
  const right = entry('right', { type: 'TV', title: 'One' }, ['anilist:42', 'mal:5'])
  const confused = entry('two', { type: 'TV' }, ['anilist:1', 'anilist:2'])
  const { records } = rewindYear([left, right, confused], [
    change('left', { progress: 1 }, {}, day, 'a'),
    change('right', { progress: 1 }, {}, day + 10, 'b'),
    change('right', { progress: 2 }, { progress: 1 }, day + 400_000, 'b'),
    change('two', { progress: 3 }, { progress: 2 }, day + 500_000),
  ], undefined, now)
  expect(records).toHaveLength(3)
  expect(records.map(row => row.number)).toEqual([1, 2, 3])
  expect(records[0]?.entry).toBe(records[1]?.entry)
  expect(records[2]?.uri).toBeUndefined()
})

test('the exact event at local New Year can start another year even if its unit also appears the previous day', () => {
  const rows = [
    change('1', { progress: 2 }, { progress: 1 }, local(2025) - 1, 'a'),
    change('1', { progress: 2 }, { progress: 1 }, local(2025), 'b'),
  ]
  for (const year of [2024, 2025]) expect(rewindYear([show], rows, year, now).records).toHaveLength(1)
})

test('known history starts at the first surviving edit, even if no completed unit was logged that day', () => {
  const rows = [
    change('1', {}, {}, local(2021)),
    change('1', { status: 'WATCHING' }, {}, local(2023, 3, 4)),
    change('1', { progress: 1 }),
    change('1', { score: 90 }, {}, local(2025)),
  ]
  const summary = rewindYear([show], rows, undefined, now)
  expect(summary.firstAt).toBe(local(2023, 3, 4))
  expect(summary.year).toBe(2024)
  expect(summary.records).toHaveLength(1)
})
