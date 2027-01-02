// The stub tracker's journal: per field stamps from a hybrid logical clock, tombstones that clear what
// they follow, and a read, merge and write that never loses what another tab wrote.
import { describe, expect, test } from 'vite-plus/test'

import {
  combine,
  entryMedium,
  isListed,
  liveValues,
  mergeEntries,
  mergeFiles,
  openJournal,
  patchFrom,
  tick,
  type JournalEntry,
  type JournalFile,
  type Patch,
} from '../../../src/tracking/journal'
import { identify, type MediaIdentity } from '../../../src/tracking/identity'
import { memoryStore } from './memory-store'
import * as old from './journal-0.0.111'
import * as oldIdentity from './identity-0.0.111'

const clock = (...times: number[]) => {
  let index = 0
  return () => times[Math.min(index++, times.length - 1)]!
}

let minted = 0
const uuid = () => `entry-${++minted}`

const writable = (uri: string, medium?: 'BOOK') => identify(uri, undefined, medium) as Extract<MediaIdentity, { kind: 'catalogue' | 'keys' }>
// what an older tab asks: it names no medium, and 0.0.111's identity reads its address
const oldWritable = (uri: string) => oldIdentity.identify(uri) as Extract<oldIdentity.MediaIdentity, { kind: 'catalogue' | 'keys' }>
const MEDIA = writable('ag:(anilist:1)')

describe('importing a tracker list', () => {
  test('a batch writes and notifies once, without adding plays, and a repeat does neither', async () => {
    const store = memoryStore()
    let writes = 0, notices = 0
    const journal = await openJournal({ ...store, write: text => { writes++; return store.write(text) } }, { now: () => 5000, uuid })
    journal.onChange(() => { notices++ })
    const rows = Array.from({ length: 2000 }, (_, i) => ({
      identity: writable('anilist:' + (i + 1)), values: { progress: i + 1 }, updatedAt: 250,
    }))
    expect(await journal.importList(journal.device, rows)).toBe(rows.length)
    const first = store.text()
    expect(await journal.importList(journal.device, rows)).toBe(0)
    expect([notices, writes]).toEqual([1, 1])
    expect(store.text()).toBe(first)
    expect(journal.history()).toEqual([])
    expect(journal.entries()).toHaveLength(rows.length)
    expect(journal.find(MEDIA)).toMatchObject({ values: { progress: 1 }, updatedAt: 250 })
    expect((JSON.parse(first!) as JournalFile).clock).toBe(5000)
  })

  test('the latest available value of each field keeps its own timestamp, including local edits and clears', async () => {
    const journal = await openJournal(memoryStore(), { now: clock(200, 300, 500), uuid })
    await journal.save(MEDIA, { progress: 7, score: 30 })
    await journal.save(MEDIA, { score: null })
    const history = journal.history()
    await journal.importList(journal.device, [
      { identity: MEDIA, values: { status: 'WATCHING', progress: 8, score: 70, title: 'Older' }, updatedAt: 200 },
      { identity: MEDIA, values: { status: null, title: 'Newer', score: 80 }, updatedAt: 250 },
      { identity: MEDIA, values: { status: 'PAUSED', score: 90, cover: 'cover' } },
    ])
    expect(journal.history()).toEqual(history)
    expect(journal.find(MEDIA)).toMatchObject({
      values: { progress: 7, status: 'WATCHING', score: null, title: 'Newer', cover: 'cover' }, updatedAt: 300,
    })
    expect(journal.entries()[0]!.fields.cover?.stamp.at).toBe(0)
    expect(journal.entries()[0]!.fields.title?.stamp.at).toBe(250)
  })

  test('an older import never revives a removal from another tab, but newer updates can', async () => {
    const store = memoryStore()
    const a = await openJournal(store, { now: clock(100, 200), uuid })
    const b = await openJournal(store, { now: () => 500, uuid })
    await a.save(MEDIA, { progress: 3 })
    await a.remove(MEDIA)
    for (const updatedAt of [undefined, 100, 200]) {
      expect(await b.importList(b.device, [{ identity: MEDIA, values: { progress: 8 }, updatedAt }])).toBe(0)
      expect(b.find(MEDIA).state).toBe('NOT_LISTED')
    }
    expect(await b.importList(b.device, [{ identity: MEDIA, values: { progress: 9 }, updatedAt: 300 }])).toBe(1)
    expect(b.find(MEDIA)).toMatchObject({ state: 'LISTED', values: { progress: 9 }, updatedAt: 300 })
  })

  test('a stale device or an invalidated tracker session cannot write', async () => {
    const store = memoryStore()
    const journal = await openJournal(store, { now: () => 500, uuid })
    const rows = [{ identity: MEDIA, values: { progress: 8 }, updatedAt: 200 }]
    await expect(journal.importList(journal.device, rows, () => false)).rejects.toThrow('account changed')
    expect(store.text()).toBeUndefined()
    store.move('device-b')
    await expect(journal.importList(journal.device, rows)).rejects.toThrow('account changed')
    expect(store.text()).toBeUndefined()
    expect(journal.device).toBe('device-b')
  })
})

describe('the hybrid logical clock', () => {
  test('never goes back, and never repeats a stamp it has seen', () => {
    expect(tick(1_000, 2_000)).toBe(2_000)
    expect(tick(1_000, 500), 'a clock running behind still moves forward').toBe(1_001)
    expect(tick(1_000, 1_000)).toBe(1_001)
  })

  test('a tab whose clock runs behind still writes AFTER what it read, so its write survives the next merge', async () => {
    const store = memoryStore()
    const ahead = await openJournal(store, { now: clock(10_000), uuid })
    const behind = await openJournal(store, { now: clock(5_000), uuid })

    await ahead.save(MEDIA, { progress: 3 })
    // `behind` opened before that write, so it learns of it only by merging the file on its own write
    await behind.save(MEDIA, { progress: 5 })
    // and `ahead`, which still remembers progress 3 at 10 000, merges `behind`'s file on its next write
    await ahead.save(MEDIA, { score: 80 })

    const found = ahead.find(MEDIA)
    expect(found.state).toBe('LISTED')
    expect(found.state === 'LISTED' && found.values.progress, 'the later write, whatever the wall clock said').toBe(5)
  })
})

describe('tombstones', () => {
  test('clear every field stamped before them, and a later write brings back only what it sets', async () => {
    const journal = await openJournal(memoryStore(), { now: clock(1_000, 2_000, 3_000), uuid })
    await journal.save(MEDIA, { status: 'WATCHING', progress: 3, score: 80, title: 'Frieren' })
    await journal.remove(MEDIA)

    expect(journal.find(MEDIA).state).toBe('NOT_LISTED')

    await journal.save(MEDIA, { progress: 1 })
    const found = journal.find(MEDIA)
    expect(found.state).toBe('LISTED')
    expect(found.state === 'LISTED' && found.values).toEqual({ progress: 1 })
  })

  test('a tombstone from another copy clears the older fields of this one, and a newer field survives it', () => {
    const base: JournalEntry = { id: 'e', ids: ['anilist:1'], fields: {} }
    const here: JournalEntry = { ...base, fields: { progress: { value: 4, stamp: { at: 100, by: 'a' } }, score: { value: 90, stamp: { at: 300, by: 'a' } } } }
    const there: JournalEntry = { ...base, fields: {}, deleted: { at: 200, by: 'b' } }

    const merged = mergeEntries(here, there)
    expect(combine([merged]).values).toEqual({ score: 90 })
    expect(mergeEntries(there, here), 'the merge is the same whichever copy it starts from').toEqual(merged)
  })
})

describe('merging copies', () => {
  test('per field the newer write, ties broken by device, and every id either copy knows', () => {
    const a: JournalEntry = { id: 'e', ids: ['anilist:1'], fields: { progress: { value: 2, stamp: { at: 100, by: 'a' } }, status: { value: 'WATCHING', stamp: { at: 50, by: 'a' } } } }
    const b: JournalEntry = { id: 'e', ids: ['mal:10'], fields: { progress: { value: 7, stamp: { at: 100, by: 'b' } }, status: { value: 'PAUSED', stamp: { at: 20, by: 'b' } } } }
    const file = (device: string, entries: JournalEntry[]): JournalFile => ({ version: 1, device, clock: 0, entries })

    const merged = mergeFiles(file('a', [a]), file('b', [b]))
    expect(merged.entries).toHaveLength(1)
    expect(merged.entries[0]!.ids).toEqual(['anilist:1', 'mal:10'])
    expect(combine(merged.entries).values).toEqual({ progress: 7, status: 'WATCHING' })
    expect(merged.clock, 'the clock learns the highest stamp either copy holds').toBe(100)
  })

  test('two entries for one media, made on two devices, read as one', () => {
    const one: JournalEntry = { id: 'one', ids: ['anilist:1'], fields: { progress: { value: 2, stamp: { at: 100, by: 'a' } } } }
    const two: JournalEntry = { id: 'two', ids: ['anilist:1', 'mal:10'], fields: { score: { value: 70, stamp: { at: 150, by: 'b' } } } }

    expect(combine([one, two]).values).toEqual({ progress: 2, score: 70 })
  })

  test('a write another tab made since this one opened is merged, not overwritten', async () => {
    const store = memoryStore()
    const first = await openJournal(store, { now: clock(1_000, 3_000), uuid })
    const second = await openJournal(store, { now: clock(2_000), uuid })
    await first.save(MEDIA, { progress: 4 })
    await second.save(writable('ag:(anilist:2)'), { progress: 9 })
    await first.save(MEDIA, { score: 60 })

    const reopened = await openJournal(store, { now: clock(4_000), uuid })
    expect(reopened.find(writable('ag:(anilist:2)')).state, 'the other tab\'s entry is still on disk').toBe('LISTED')
    const found = reopened.find(MEDIA)
    expect(found.state === 'LISTED' && found.values).toEqual({ progress: 4, score: 60 })
  })
})

// A newer version may write a field this one has no name for, and every merge here must hand it back.
describe('a field this version does not know', () => {
  const stamped = (value: unknown, at: number, by: string) => ({ value, stamp: { at, by } })
  const entry = (fields: Record<string, unknown>): JournalEntry => ({ id: 'e', ids: ['anilist:1'], fields: fields as JournalEntry['fields'] })
  const file = (device: string, entries: JournalEntry[]): JournalFile => ({ version: 1, device, clock: 0, entries })
  const here = entry({ progress: stamped(2, 100, 'a'), pageCount: stamped(3, 300, 'a') })
  const there = entry({ pageCount: stamped(1, 200, 'b'), chaptersRead: stamped(40, 250, 'b') })

  test('is kept through a merge in either order, the newer write winning, and is never read as a known field', () => {
    const merged = mergeEntries(here, there)
    expect(merged.fields).toEqual({ progress: stamped(2, 100, 'a'), pageCount: stamped(3, 300, 'a'), chaptersRead: stamped(40, 250, 'b') })
    expect(mergeEntries(there, here)).toEqual(merged)
    expect(liveValues(merged).values).toEqual({ progress: 2 })
    expect(isListed(liveValues(there).values), 'only the known list fields list an entry').toBe(false)
  })

  test('named __proto__ is kept as an own field and never becomes the prototype', () => {
    const crafted = JSON.parse('{"id":"e","ids":["anilist:1"],"fields":{"__proto__":{"status":{"value":"COMPLETED","stamp":{"at":100,"by":"a"}}}}}') as JournalEntry
    const merged = mergeEntries(crafted, entry({}))
    expect(Object.getPrototypeOf(merged.fields)).toBe(Object.prototype)
    expect(Object.keys(merged.fields)).toEqual(['__proto__'])
    expect(liveValues(merged).values).toEqual({})
  })

  test('is kept through merging two files, in either order', () => {
    const merged = mergeFiles(file('a', [here]), file('b', [there]))
    expect(merged.entries[0]!.fields).toMatchObject({ pageCount: stamped(3, 300, 'a'), chaptersRead: stamped(40, 250, 'b') })
    expect(mergeFiles(file('b', [there]), file('a', [here])).entries).toEqual(merged.entries)
  })

  test('is kept when this version writes the entry again', async () => {
    const store = memoryStore()
    await store.write(JSON.stringify({ ...file('device-a', [here]), clock: 300 }))
    const journal = await openJournal(store, { now: clock(400), uuid })
    await journal.save(MEDIA, { score: 70 })

    const [written] = (JSON.parse(store.text()!) as JournalFile).entries
    expect(written!.fields).toEqual({ ...here.fields, score: stamped(70, 400, 'device-a') })
    expect(journal.find(MEDIA)).toMatchObject({ state: 'LISTED', values: { progress: 2, score: 70 } })
  })
})

describe('the other devices\' files', () => {
  const theirs = (device: string, entries: JournalEntry[]): JournalFile => ({ version: 1, device, clock: 900, entries })
  const made: JournalEntry = { id: 'made-there', ids: ['anilist:1'], fields: { progress: { value: 6, stamp: { at: 900, by: 'phone' } } } }

  test('are read beside this device\'s own, and a write here lands after them and in this file only', async () => {
    const store = memoryStore()
    const journal = await openJournal(store, { now: clock(100), uuid })
    expect(journal.absorb('device-a', [theirs('phone', [made])])).toBe(true)
    expect(journal.find(MEDIA)).toMatchObject({ state: 'LISTED', values: { progress: 6 } })

    await journal.save(MEDIA, { score: 70 })
    const own = JSON.parse(store.text()!) as JournalFile
    expect(own.entries, 'the other device\'s entry, with only this write in it').toEqual([
      { id: 'made-there', ids: ['anilist:1'], fields: { score: { value: 70, stamp: { at: 901, by: 'device-a' } } } },
    ])
    expect(journal.find(MEDIA)).toMatchObject({ values: { progress: 6, score: 70 } })
  })

  test('a device another tab started takes nothing of the previous one into its file', async () => {
    const store = memoryStore()
    const stale = await openJournal(store, { now: clock(1_000, 2_000), uuid })
    await stale.save(MEDIA, { progress: 3 })
    stale.absorb('device-a', [theirs('phone', [{ ...made, ids: ['anilist:2'] }])])

    // another tab signed out: this worker still holds the old list in memory
    store.move('device-b')
    await stale.save(writable('ag:(anilist:5)'), { progress: 1 })

    expect((JSON.parse(store.text()!) as JournalFile).entries.map(entry => entry.ids)).toEqual([['anilist:5']])
    expect(stale.find(MEDIA).state).toBe('NOT_LISTED')
    expect(stale.find(writable('ag:(anilist:2)')).state).toBe('NOT_LISTED')
    expect(stale.absorb('device-a', [theirs('phone', [made])]), 'files read for the device that ended').toBe(false)
    expect(stale.device).toBe('device-b')
  })
})

describe('reading this device\'s file again', () => {
  test('tells the listeners what another tab wrote, and nothing when nothing changed', async () => {
    const store = memoryStore()
    const seen = await openJournal(store, { now: clock(1_000), uuid })
    const other = await openJournal(store, { now: clock(2_000), uuid })
    let told = 0
    seen.onChange(() => { told += 1 })

    await seen.reload()
    expect(told, 'nothing changed').toBe(0)

    await other.save(MEDIA, { progress: 2 })
    await seen.reload()
    expect(told).toBe(1)
    expect(seen.find(MEDIA)).toMatchObject({ state: 'LISTED', values: { progress: 2 } })
  })
})

describe('reading a file back', () => {
  test('an unreadable file refuses to open rather than being overwritten', async () => {
    const store = memoryStore()
    await store.write('{"version":9}')

    await expect(openJournal(store, { now: clock(1), uuid })).rejects.toThrow('cannot read')
    expect(store.text(), 'the file is left as it was').toBe('{"version":9}')
  })
})

describe('a video entry', () => {
  test('is written byte for byte as stub 0.0.113 writes it', async () => {
    const store = memoryStore()
    let made = 0
    const journal = await openJournal(store, { now: clock(1_000, 2_000, 3_000, 4_000), uuid: () => `video-${++made}` })
    const shown = { title: 'Frieren', cover: 'frieren.jpg', episodeCount: 28, type: 'TV' as const }
    const patch = (input: Parameters<typeof patchFrom>[0]) => (patchFrom(input, shown) as { patch: Patch }).patch

    await journal.save(MEDIA, patch({ score: 80 }))
    await journal.save(MEDIA, patch({ status: 'WATCHING', progress: 3, rewatchCount: null }))
    await journal.save(writable('ag:(anilist:2)'), patch({ status: 'PLANNING' }))
    await journal.remove(writable('ag:(anilist:2)'))

    const { history, ...legacy } = JSON.parse(store.text()!)
    expect(history.events).toHaveLength(2)
    expect(old.parseJournal(store.text(), 'device-a')).toEqual(legacy)
    expect(JSON.stringify(legacy)).toBe('{"version":1,"device":"device-a","clock":4000,"entries":[{"id":"video-1","ids":["anilist:1"],"fields":{"score":{"value":80,"stamp":{"at":1000,"by":"device-a"}},"title":{"value":"Frieren","stamp":{"at":2000,"by":"device-a"}},"cover":{"value":"frieren.jpg","stamp":{"at":2000,"by":"device-a"}},"episodeCount":{"value":28,"stamp":{"at":2000,"by":"device-a"}},"type":{"value":"TV","stamp":{"at":2000,"by":"device-a"}},"status":{"value":"WATCHING","stamp":{"at":2000,"by":"device-a"}},"progress":{"value":3,"stamp":{"at":2000,"by":"device-a"}},"rewatchCount":{"value":null,"stamp":{"at":2000,"by":"device-a"}}}},{"id":"video-2","ids":["anilist:2"],"fields":{"status":{"value":"PLANNING","stamp":{"at":3000,"by":"device-a"}},"title":{"value":"Frieren","stamp":{"at":3000,"by":"device-a"}},"cover":{"value":"frieren.jpg","stamp":{"at":3000,"by":"device-a"}},"episodeCount":{"value":28,"stamp":{"at":3000,"by":"device-a"}},"type":{"value":"TV","stamp":{"at":3000,"by":"device-a"}}},"deleted":{"at":4000,"by":"device-a"}}]}')
  })
})

describe('patchFrom', () => {
  test('an absent field is left alone and an explicit null clears it', () => {
    expect(patchFrom({ progress: 3 })).toEqual({ patch: { progress: 3 } })
    expect(patchFrom({ score: null })).toEqual({ patch: { score: null } })
    expect(patchFrom({ progress: 3 }, { title: 'Frieren', episodeCount: 28 })).toEqual({ patch: { progress: 3, title: 'Frieren', episodeCount: 28 } })
  })

  test('refuses what no tracker could hold', () => {
    expect(patchFrom({ progress: -1 })).toHaveProperty('error')
    expect(patchFrom({ progress: 1.5 })).toHaveProperty('error')
    expect(patchFrom({ score: 101 })).toHaveProperty('error')
    expect(patchFrom({ progressVolumes: -1 })).toHaveProperty('error')
    expect(patchFrom({ progressVolumes: 1.5 })).toHaveProperty('error')
  })

  test('writes a book type as bookType and never as type, and any other type as type', () => {
    for (const type of ['MANGA', 'NOVEL', 'ONE_SHOT'] as const) {
      expect(patchFrom({ progress: 12, progressVolumes: 2 }, { title: 'Monster', type })).toEqual({ patch: { progress: 12, progressVolumes: 2, title: 'Monster', bookType: type } })
    }
    expect(patchFrom({ progress: 1 }, { type: 'MOVIE' })).toEqual({ patch: { progress: 1, type: 'MOVIE' } })
  })
})

const MONSTER = writable('ag:(anilist:30001)', 'BOOK')
const BOOK_SHOWN = { title: 'Monster', episodeCount: 162, type: 'MANGA' as const }
const bookPatch = (input: Parameters<typeof patchFrom>[0]) => (patchFrom(input, BOOK_SHOWN) as { patch: Patch }).patch
const stamped = <T>(value: T, at: number, by = 'device-a') => ({ value, stamp: { at, by } })
const onDisk = (store: ReturnType<typeof memoryStore>) => (JSON.parse(store.text()!) as JournalFile).entries
// an entry whose ids hold `malmanga`, which no save writes yet
const seedMonster = (store: ReturnType<typeof memoryStore>) =>
  store.write(JSON.stringify({ version: 1, device: 'device-a', clock: 0, entries: [{ id: 'monster', ids: ['anilist:30001', 'malmanga:1'], fields: {} }] }))

describe('a book entry', () => {
  test('keeps bookType and progressVolumes as stamped fields, and never a type', async () => {
    const store = memoryStore()
    const journal = await openJournal(store, { now: clock(1_000), uuid })
    await journal.save(MONSTER, bookPatch({ status: 'WATCHING', progress: 12, progressVolumes: 2 }))

    const [entry] = onDisk(store)
    expect(Object.keys(entry!).sort()).toEqual(['fields', 'id', 'ids'])
    expect(entry!.fields).toEqual({
      status: stamped('WATCHING', 1_000), progress: stamped(12, 1_000), progressVolumes: stamped(2, 1_000),
      title: stamped('Monster', 1_000), episodeCount: stamped(162, 1_000), bookType: stamped('MANGA', 1_000),
    })
    expect(entryMedium(entry!, liveValues(entry!).values)).toBe('BOOK')
  })

  test("keeps the country its page showed as a stamped field, which a save naming none leaves alone", async () => {
    const store = memoryStore()
    const journal = await openJournal(store, { now: clock(1_000, 2_000), uuid })
    await journal.save(MONSTER, (patchFrom({ progress: 1 }, { ...BOOK_SHOWN, countryOfOrigin: 'KR' }) as { patch: Patch }).patch)
    await journal.save(MONSTER, bookPatch({ progress: 2 }))
    expect(onDisk(store)[0]!.fields).toMatchObject({ countryOfOrigin: stamped('KR', 1_000), progress: stamped(2, 2_000) })
  })

  test('is listed on its volumes alone', () => {
    expect(isListed({ progressVolumes: 1 })).toBe(true)
  })

  test('reads as a book on its bookType or on any book id, and as a video otherwise', () => {
    expect(entryMedium({ ids: ['anilist:30001'] }, { bookType: 'NOVEL' })).toBe('BOOK')
    expect(entryMedium({ ids: ['anilist:30001', 'malmanga:1'] }, {})).toBe('BOOK')
    expect(entryMedium({ ids: [], key: 'malmanga:1' }, {})).toBe('BOOK')
    expect(entryMedium({ ids: ['anilist:1', 'mal:1'] }, { type: 'TV' })).toBe('VIDEO')
  })

  test('reads a bookType that names no book type as absent', () => {
    for (const value of ['FOO', 42, 'TV', 'hasOwnProperty']) {
      const entry: JournalEntry = { id: 'e', ids: ['anilist:30001'], fields: { progress: stamped(1, 100), bookType: stamped(value, 100) } as JournalEntry['fields'] }
      expect(liveValues(entry).values).toEqual({ progress: 1 })
      expect(combine([entry]).values).toEqual({ progress: 1 })
      expect(entryMedium(entry, liveValues(entry).values)).toBe('VIDEO')
    }
  })

  test('a copy without bookType and with newer progress combines with one holding it: a book at the newer progress', () => {
    const here: JournalEntry = { id: 'e', ids: ['anilist:30001'], fields: { progress: stamped(3, 100, 'a'), bookType: stamped('MANGA', 100, 'a'), progressVolumes: stamped(1, 100, 'a') } }
    const there: JournalEntry = { id: 'e', ids: ['anilist:30001'], fields: { progress: stamped(5, 200, 'b') } }

    const merged = mergeEntries(here, there)
    expect(mergeEntries(there, here)).toEqual(merged)
    expect(liveValues(merged).values).toEqual({ progress: 5, bookType: 'MANGA', progressVolumes: 1 })
    expect(entryMedium(merged, liveValues(merged).values)).toBe('BOOK')
    const values = combine([here, { ...there, id: 'f' }]).values
    expect(values).toEqual({ progress: 5, bookType: 'MANGA', progressVolumes: 1 })
  })

  // the anime under the book's AniList id, as an address that mixed a wrong one could have saved it
  test('answers a question of its own medium only, whatever ids it shares with an entry of the other', async () => {
    const store = memoryStore()
    await store.write(JSON.stringify({ version: 1, device: 'device-a', clock: 0, entries: [
      { id: 'anime', ids: ['anilist:30001', 'mal:10'], fields: { progress: stamped(3, 100) } },
      { id: 'book', ids: ['anilist:30001', 'malmanga:10'], fields: { progress: stamped(12, 100) } },
    ] }))
    const journal = await openJournal(store, { now: clock(1_000), uuid })
    const found = (identity: MediaIdentity) => { const result = journal.find(identity); return 'entries' in result ? result.entries.map(entry => entry.id) : [] }

    expect(found(writable('ag:(anilist:30001,malmanga:10)', 'BOOK'))).toEqual(['book'])
    expect(found(writable('ag:(anilist:30001,mal:10)'))).toEqual(['anime'])
  })

  test('a tombstone clears its book fields', async () => {
    const store = memoryStore()
    const journal = await openJournal(store, { now: clock(1_000, 2_000), uuid })
    await journal.save(MONSTER, bookPatch({ progress: 12, progressVolumes: 2 }))
    await journal.remove(MONSTER)

    const [entry] = onDisk(store)
    expect(liveValues(entry!).values).toEqual({})
    expect(journal.find(MONSTER).state).toBe('NOT_LISTED')
    expect(entryMedium(entry!, liveValues(entry!).values)).toBe('VIDEO')
  })
})

// journal-0.0.111.ts is the journal every version up to 0.0.111 runs, 0.0.109 included
describe('stub 0.0.111 and 0.0.109 against a file holding a book entry', () => {
  test('read it as a listed entry with its own fields, and no book field', async () => {
    const store = memoryStore()
    const journal = await openJournal(store, { now: clock(1_000), uuid })
    await journal.save(MONSTER, bookPatch({ status: 'WATCHING', progress: 12, progressVolumes: 2 }))

    const older = await old.openJournal(store, { now: clock(2_000), uuid })
    const found = older.find(oldWritable('ag:(anilist:30001)'))
    expect(found.state).toBe('LISTED')
    expect(found.state === 'LISTED' && found.values).toEqual({ status: 'WATCHING', progress: 12, title: 'Monster', episodeCount: 162 })
    expect(old.listedCount({ version: 1, device: 'device-a', clock: 0, entries: older.entries() })).toBe(1)
  })

  // what My list writes of a book, its volumes raised by its + and the country its page named
  test('read a book entry holding its country and volumes as a listed entry, and drop both as they drop its type, which its page writes back', async () => {
    const store = memoryStore()
    const shown = { ...BOOK_SHOWN, countryOfOrigin: 'KR', volumeCount: 18 }
    const journal = await openJournal(store, { now: clock(1_000, 2_000, 5_000), uuid })
    await journal.save(MONSTER, (patchFrom({ status: 'WATCHING', progress: 1 }, shown) as { patch: Patch }).patch)
    await journal.save(MONSTER, bookPatch({ progressVolumes: 3 }))

    const older = await old.openJournal(store, { now: clock(3_000), uuid })
    expect(older.find(oldWritable('ag:(anilist:30001)'))).toMatchObject({ state: 'LISTED', values: { status: 'WATCHING', progress: 1, title: 'Monster' } })
    expect(old.listedCount({ version: 1, device: 'device-a', clock: 0, entries: older.entries() })).toBe(1)
    await older.save(oldWritable('ag:(anilist:2)'), { status: 'PLANNING' })
    const book = () => onDisk(store).find(entry => entry.ids.includes('anilist:30001'))!
    expect(Object.keys(book().fields).sort()).toEqual(['episodeCount', 'progress', 'status', 'title'])

    const reopened = await openJournal(store, { now: clock(6_000), uuid })
    await reopened.save(MONSTER, (patchFrom({ progress: 2 }, shown) as { patch: Patch }).patch)
    expect(liveValues(book()).values).toMatchObject({ progress: 2, bookType: 'MANGA', countryOfOrigin: 'KR', volumeCount: 18 })
  })

  test('merge it with a copy of their own: an entry in one file only is kept whole, one in both loses its book fields', () => {
    const book: JournalEntry = { id: 'e', ids: ['anilist:30001', 'malmanga:1'], fields: { progress: stamped(12, 100), bookType: stamped('MANGA', 100), progressVolumes: stamped(2, 100) } }
    const file = (entries: JournalEntry[]) => ({ version: 1 as const, device: 'device-a', clock: 0, entries })

    expect(old.mergeFiles(file([]), file([book])).entries).toEqual([book])
    const [both] = old.mergeFiles(file([book]), file([{ ...book, fields: { progress: stamped(13, 200) } }])).entries
    expect(both!.fields).toEqual({ progress: stamped(13, 200) })
    expect(entryMedium(both!, liveValues(both!).values), 'still a book through malmanga').toBe('BOOK')
  })

  test('write it back: an old tab\'s first commit keeps the book fields, its second strips them, and only a save from the book page or a tab holding them restores them', async () => {
    const store = memoryStore()
    const oldTab = await old.openJournal(store, { now: clock(2_000, 3_000), uuid })
    await seedMonster(store)
    const newTab = await openJournal(store, { now: clock(1_000, 5_000), uuid })
    await newTab.save(MONSTER, bookPatch({ status: 'WATCHING', progress: 12, progressVolumes: 2 }))

    await oldTab.save(oldWritable('ag:(anilist:2)'), { status: 'PLANNING' })
    expect(onDisk(store).find(entry => entry.id === 'monster')!.fields, 'an entry only on disk is copied whole').toMatchObject({ bookType: stamped('MANGA', 1_000), progressVolumes: stamped(2, 1_000) })

    await oldTab.save(oldWritable('ag:(anilist:2)'), { score: 70 })
    const stripped = onDisk(store).find(entry => entry.id === 'monster')!
    expect(Object.keys(stripped.fields).sort()).toEqual(['episodeCount', 'progress', 'status', 'title'])
    expect(stripped.ids).toEqual(['anilist:30001', 'malmanga:1'])
    expect(entryMedium(stripped, liveValues(stripped).values), 'the medium heals through malmanga').toBe('BOOK')

    const reopened = await openJournal(store, { now: clock(4_000), uuid })
    await reopened.save(MONSTER, bookPatch({ progress: 13 }))
    const healed = onDisk(store).find(entry => entry.id === 'monster')!
    expect(liveValues(healed).values).toMatchObject({ progress: 13, bookType: 'MANGA' })
    expect(healed.fields.progressVolumes, 'a tab that never held the volumes cannot write them back').toBeUndefined()

    await newTab.save(MONSTER, bookPatch({ progress: 14 }))
    expect(onDisk(store).find(entry => entry.id === 'monster')!.fields.progressVolumes, 'the tab that wrote them still holds them').toEqual(stamped(2, 1_000))
  })

  test('an old tab that has read the book entry strips it on its first commit', async () => {
    const store = memoryStore()
    const newTab = await openJournal(store, { now: clock(1_000), uuid })
    await newTab.save(MONSTER, bookPatch({ progress: 12, progressVolumes: 2 }))
    const oldTab = await old.openJournal(store, { now: clock(2_000), uuid })

    await oldTab.save(oldWritable('ag:(anilist:2)'), { status: 'PLANNING' })
    const book = onDisk(store).find(entry => entry.ids.includes('anilist:30001'))!
    expect(Object.keys(book.fields).sort()).toEqual(['episodeCount', 'progress', 'title'])
  })

  test('find an entry holding a manga id from an address of its AniList id alone', async () => {
    const store = memoryStore()
    await store.write(JSON.stringify({ version: 1, device: 'device-a', clock: 100, entries: [{ id: 'monster', ids: ['anilist:30001', 'malmanga:1'], fields: { progress: stamped(12, 100) } }] }))
    const older = await old.openJournal(store, { now: clock(1_000), uuid })

    expect(older.find(oldWritable('ag:(anilist:30001)'))).toMatchObject({ state: 'LISTED', values: { progress: 12 } })
  })

  test('key an address of a manga id alone on that id, which this version\'s book question finds and a video question cannot ask', async () => {
    const store = memoryStore()
    const oldTab = await old.openJournal(store, { now: clock(1_000), uuid })
    await oldTab.save(oldWritable('ag:(malmanga:1)'), { progress: 3 })
    expect(onDisk(store).map(({ ids, key }) => ({ ids, key }))).toEqual([{ ids: [], key: 'malmanga:1' }])

    const newTab = await openJournal(store, { now: clock(2_000), uuid })
    expect(newTab.find(writable('ag:(malmanga:1)', 'BOOK'))).toMatchObject({ state: 'LISTED', values: { progress: 3 } })
    expect(newTab.find(identify('ag:(malmanga:1)')).state).toBe('NO_ID')
  })

  test('save from a book\'s address an entry a book question finds, a book save marks and a book remove takes off', async () => {
    const store = memoryStore()
    const oldTab = await old.openJournal(store, { now: clock(1_000), uuid })
    await oldTab.save(oldWritable('ag:(anilist:30001,malmanga:1)'), { status: 'WATCHING', progress: 3, title: 'Monster' })
    const [saved] = onDisk(store)
    expect(saved!.ids, 'the manga id was a key there, and a catalogue entry keeps no key').toEqual(['anilist:30001'])

    const newTab = await openJournal(store, { now: clock(2_000, 3_000), uuid })
    const book = writable('ag:(anilist:30001,malmanga:1)', 'BOOK')
    expect(newTab.find(book)).toMatchObject({ state: 'LISTED', values: { progress: 3 } })
    expect(newTab.find(writable('ag:(anilist:30001)')), 'still a video until a book save marks it').toMatchObject({ state: 'LISTED', values: { progress: 3 } })

    await newTab.save(book, bookPatch({ progress: 4 }))
    const [marked, ...others] = onDisk(store)
    expect(others).toEqual([])
    expect(marked!.ids).toEqual(['anilist:30001', 'malmanga:1'])
    expect(entryMedium(marked!, liveValues(marked!).values)).toBe('BOOK')
    expect(newTab.find(book)).toMatchObject({ state: 'LISTED', values: { progress: 4, bookType: 'MANGA' } })
    expect(newTab.find(writable('ag:(anilist:30001)')).state).toBe('NOT_LISTED')

    await newTab.remove(book)
    expect(newTab.find(book).state).toBe('NOT_LISTED')
  })
})

describe('this version against files stub 0.0.111 and 0.0.109 wrote', () => {
  const run = async (journal: Pick<typeof old, 'openJournal' | 'patchFrom'>, writableOf: (uri: string) => ReturnType<typeof oldWritable> = writable) => {
    const store = memoryStore()
    let made = 0
    const opened = await journal.openJournal(store, { now: clock(1_000, 2_000, 3_000, 4_000), uuid: () => `video-${++made}` })
    const patch = (input: Parameters<typeof old.patchFrom>[0]) => (journal.patchFrom(input, { title: 'Frieren', episodeCount: 28, type: 'MOVIE' }) as { patch: Patch }).patch
    await opened.save(writableOf('ag:(anilist:1)'), patch({ status: 'COMPLETED', progress: 1, score: 90, startedAt: { year: 2024, month: 1, day: 2 } }))
    await opened.save(writableOf('ag:(anilist:1)'), patch({ progress: null, completedAt: { year: 2024 } }))
    await opened.save(writableOf('ag:(jw:5)'), patch({ status: 'PAUSED' }))
    await opened.remove(writableOf('ag:(jw:5)'))
    return store.text()
  }

  // the same JSON, not the same bytes: this merge keeps fields in the order first written, theirs in FIELDS order
  test('writes the same video entry as they do', async () => {
    const { history, ...legacy } = JSON.parse((await run({ openJournal, patchFrom }))!)
    expect(history.events.length).toBeGreaterThan(0)
    expect(legacy).toEqual(JSON.parse((await run(old, oldWritable))!))
  })

  test('reads their file as they do and writes it back keeping their entries byte for byte', async () => {
    const store = memoryStore()
    const older = await old.openJournal(store, { now: clock(1_000, 2_000), uuid })
    await older.save(oldWritable('ag:(anilist:1)'), { status: 'WATCHING', progress: 3, title: 'Frieren', type: 'TV' })
    await older.save(oldWritable('ag:(jw:5)'), { status: 'PLANNING' })
    const before = onDisk(store)

    const newer = await openJournal(store, { now: clock(3_000), uuid })
    expect(newer.find(MEDIA)).toEqual(older.find(oldWritable('ag:(anilist:1)')))
    await newer.save(writable('ag:(anilist:2)'), { score: 50 })
    expect(JSON.stringify(onDisk(store).slice(0, 2))).toBe(JSON.stringify(before))
  })
})
