import type { ImportedListEntry } from '../../../src/tracking/import-list'
import type { Patch } from '../../../src/tracking/journal'

import { expect, test } from 'vite-plus/test'
import { identify } from '../../../src/tracking/identity'
import { emptyFile, openJournal } from '../../../src/tracking/journal'
import { memoryStore } from './memory-store'

const row = (uri: string, values: Patch, updatedAt?: number, medium?: 'BOOK'): ImportedListEntry =>
  ({ identity: identify(uri, undefined, medium), values, updatedAt })
const open = () => {
  let next = 0
  return openJournal(memoryStore(), { now: () => 1000, uuid: () => String(++next) })
}

test('two aliases and a bridge import one work in either arrival order, preserving per-field dates', async () => {
  const rows = [
    row('mal:10', { status: 'WATCHING', score: 90, progress: 10, episodeCount: 12 }, 100),
    row('anilist:20', { status: 'PAUSED', progress: 4, title: 'New', episodeCount: 12 }, 200),
    row('ag:(anilist:20,mal:10)', { rewatchCount: 0, score: null }, 300),
  ]
  for (const batch of [rows, rows.toReversed()]) {
    const journal = await open()
    expect(await journal.importList(journal.device, [...batch, ...batch])).toBe(1)
    expect(await journal.importList(journal.device, rows)).toBe(0)
    expect(journal.entries()).toHaveLength(1)
    expect(journal.find(identify('mal:10'))).toEqual(journal.find(identify('anilist:20')))
    expect(journal.entries()[0]).toMatchObject({
      ids: ['anilist:20', 'mal:10'],
      fields: {
        progress: { value: 4, stamp: { at: 200 } }, status: { value: 'PAUSED' },
        score: { value: 90, stamp: { at: 100 } }, rewatchCount: { value: 0, stamp: { at: 300 } },
      },
    })
  }
})

test('only comparable tracker counts contribute, including against an existing local count', async () => {
  const journal = await open()
  const work = identify('mal:20')
  await journal.importList(journal.device, [
    row('mal:20', { episodeCount: 24, score: 93, progress: 19 }, 100),
    row('mal:20', { episodeCount: 12, progress: 3 }, 200),
    row('mal:20', { status: 'WATCHING' }, 50),
  ])
  expect(journal.find(work)).toMatchObject({ values: { progress: 3, episodeCount: 12, status: 'WATCHING' } })
  expect(journal.entries()[0]?.fields.score).toBeUndefined()
  expect(await journal.importList(journal.device, [row('mal:20', { progress: 22, episodeCount: 24 }, 300)])).toBe(0)
})

test('invalid dates, metadata alone, missing ids and contradictory catalogue pairings create nothing', async () => {
  const journal = await open()
  expect(await journal.importList(journal.device, [
    row('', { progress: 1 }), row('ag:(mal:1,mal:2)', { progress: 2 }),
    row('ag:(mal:2,anilist:3)', { progress: 3 }), row('ag:(mal:4,anilist:3)', { progress: 4 }),
    row('anilist:5', { title: 'Title only' }), row('mal:6', { progress: 1 }, Number.NaN),
    row('mal:7', { progress: 1 }, 999999),
  ])).toBe(0)
  expect(journal.entries()).toEqual([])
})

test('a book and video stay separate, and a conflicting book pairing cannot add another entry', async () => {
  const journal = await open()
  const book = 'ag:(anilist:20,malmanga:10)'
  expect(await journal.importList(journal.device, [
    row(book, { bookType: 'MANGA', progressVolumes: 3, progress: 24 }, 100, 'BOOK'),
    row('ag:(anilist:20,mal:10)', { type: 'TV', progress: 5 }, 200),
  ])).toBe(2)
  expect(await journal.importList(journal.device, [row('ag:(anilist:20,malmanga:99)', { progress: 88 }, 300, 'BOOK')])).toBe(0)
  expect(journal.find(identify(book, undefined, 'BOOK'))).toMatchObject({ values: { progress: 24, progressVolumes: 3 } })
  expect(journal.find(identify('mal:10'))).toMatchObject({ values: { progress: 5 } })
  expect(journal.listEntries()).toHaveLength(2)
})

test('a second tracker can supply a missing book alias even if its values are older', async () => {
  const journal = await open()
  const manga = row('malmanga:2', { bookType: 'MANGA', progress: 33 }, 450, 'BOOK')
  const alias = row('ag:(anilist:7,malmanga:2)', { bookType: 'MANGA', progress: 1 }, 100, 'BOOK')
  expect(await journal.importList(journal.device, [manga])).toBe(1)
  expect(await journal.importList(journal.device, [alias])).toBe(1)
  expect(await journal.importList(journal.device, [alias])).toBe(0)
  expect(journal.entries()).toHaveLength(1)
  expect(journal.find(identify('anilist:7', undefined, 'BOOK'))).toMatchObject({ values: { progress: 33 }, updatedAt: 450 })
})

test('a book with only a shared catalogue id needs a book type, and cannot replace a known video', async () => {
  const journal = await open()
  const uri = 'anilist:5'
  expect(await journal.importList(journal.device, [row(uri, { progress: 3 }, 100, 'BOOK')])).toBe(0)
  expect(await journal.importList(journal.device, [row(uri, { type: 'TV', progress: 4 }, 200)])).toBe(1)
  expect(await journal.importList(journal.device, [row(uri, { bookType: 'MANGA', progress: 8 }, 300, 'BOOK')])).toBe(0)
  expect(journal.find(identify(uri))).toMatchObject({ values: { type: 'TV', progress: 4 } })
  expect(journal.listEntries()).toHaveLength(1)
})

test('a playback key shared between contradictory provider addresses cannot join two seasons', async () => {
  const journal = await open()
  expect(await journal.importList(journal.device, [
    row('ag:(cr:show-1,trakt:999)', { progress: 7 }),
    row('ag:(cr:show-2,trakt:999)', { progress: 1 }),
  ])).toBe(0)
  expect(journal.listEntries()).toHaveLength(0)
})

test('another device’s edits prevent an older import but still allow new fields on the same entry', async () => {
  const journal = await open()
  const remote = emptyFile('tablet')
  remote.entries.push({ id: 'there', ids: ['mal:1'], fields: { progress: { value: 4, stamp: { at: 900, by: 'tablet' } } } })
  journal.absorb(journal.device, [remote])
  expect(await journal.importList(journal.device, [row('mal:1', { progress: 1, score: 85 }, 300)])).toBe(1)
  expect(journal.entries()).toEqual([{ id: 'there', ids: ['mal:1'], fields: { score: { value: 85, stamp: { at: 300, by: journal.device } } } }])
  expect(journal.find(identify('mal:1'))).toMatchObject({ values: { progress: 4, score: 85 } })
})

test('two seasons may share the key of their show, and an exact key can gain a catalogue id', async () => {
  const journal = await open()
  expect(await journal.importList(journal.device, [
    row('ag:(cr:show,anilist:2)', { progress: 1 }), row('ag:(cr:show,anilist:3)', { progress: 2 }),
    row('trakt:20', { score: 60 }),
  ])).toBe(3)
  expect(await journal.importList(journal.device, [row('ag:(trakt:20,mal:1)', { progress: 5 }, 400)])).toBe(1)
  expect(journal.entries()).toHaveLength(3)
  expect(journal.find(identify('mal:1'))).toMatchObject({ values: { progress: 5, score: 60 } })
})
