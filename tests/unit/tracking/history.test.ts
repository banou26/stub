import { expect, test } from 'vite-plus/test'
import { openJournal, parseJournal } from '../../../src/tracking/journal'
import { memoryStore } from './memory-store'

const film = { kind: 'catalogue' as const, ids: ['anilist:42'], keys: [] }
const book = { kind: 'catalogue' as const, ids: ['malmanga:37'], keys: [], medium: 'BOOK' as const }

const fixture = async (device = 'a') => {
  const disk = memoryStore(device)
  let now = Date.UTC(2026, 11, 1)
  let id = 0
  const deps = { now: () => now, uuid: () => device + ++id }
  const journal = await openJournal(disk, deps)
  return { journal, disk, deps, read: () => parseJournal(disk.text(), device), advance: (ms: number) => { now += ms } }
}

test('the Stub journal records meaningful tracking changes but no title edits, duplicates or list removals', async () => {
  const { journal, advance, disk, deps } = await fixture()
  await journal.save(film, { progress: 2, status: 'WATCHING', title: 'Example' })
  await journal.save(book, { progress: 4, progressVolumes: 1, bookType: 'MANGA' })
  advance(310_000)
  await journal.save(film, { title: 'Updated', progress: 2, status: 'WATCHING' })
  await journal.save(film, { progress: 3, status: 'COMPLETED', score: 80, rewatchCount: 2 })
  await journal.remove(film)
  const restored = await openJournal(disk, deps)
  expect(restored.history().map(event => [event.entry, event.changes])).toEqual([
    ['a1', { progress: 2, status: 'WATCHING' }],
    ['a2', { progress: 4, progressVolumes: 1 }],
    ['a1', { progress: 3, status: 'COMPLETED', score: 80, rewatchCount: 2 }],
  ])
  expect(restored.find(film).state).toBe('NOT_LISTED')
})

test('quick corrections coalesce independently by title, and an undo does not survive as a new watch', async () => {
  const { journal, advance } = await fixture()
  await journal.save(film, { progress: 2 })
  advance(400_000)
  await journal.save(film, { progress: 3 })
  await journal.save(book, { progress: 6 })
  advance(1000)
  await journal.save(film, { progress: 2 })
  expect(journal.history().map(event => event.changes)).toEqual([{ progress: 2 }, { progress: 6 }])
  await journal.save(book, { progress: 7, score: 10 })
  await journal.save(book, { score: 80 })
  expect(journal.history().at(-1)?.changes).toEqual({ progress: 7, score: 80 })
  advance(301_000)
  await journal.save(book, { progress: 8 })
  expect(journal.history()).toHaveLength(3)
})

test('a clear survives stale tabs and files from other devices, preserving lists and subsequent changes', async () => {
  const a = await fixture()
  const b = await fixture('b')
  const tab = await openJournal(a.disk, a.deps)
  await a.journal.save(film, { progress: 1 })
  await b.journal.save(book, { progress: 2 })
  const old = b.read()
  a.journal.absorb('a', [old, old])
  expect(a.journal.history()).toHaveLength(2)
  await a.journal.clearHistory()
  await tab.reload()
  expect(tab.history()).toEqual([])
  expect(tab.find(film)).toMatchObject({ values: { progress: 1 } })
  b.journal.absorb('b', [a.read()])
  expect(b.journal.history()).toEqual([])
  expect(b.journal.find(book).state).toBe('LISTED')
  await b.journal.save(book, { progress: 3 })
  a.journal.absorb('a', [old, b.read()])
  expect(a.journal.history().map(event => event.changes)).toEqual([{ progress: 3 }])
  a.disk.move('next')
  await a.journal.reload()
  expect(a.journal.history()).toEqual([])
})

test('legacy devices get no invented watch dates, and a pending clear cannot cross an account switch', async () => {
  const { disk, deps } = await fixture()
  await disk.write(JSON.stringify({ version: 1, device: 'a', clock: 3, entries: [{ id: 'e', ids: ['anilist:42'], fields: { progress: { value: 2, stamp: { at: 3, by: 'a' } } } }] }))
  const journal = await openJournal(disk, deps)
  expect(journal.history()).toEqual([])
  disk.move('b')
  await expect(journal.clearHistory()).rejects.toThrow()
  expect(disk.text()).toBeUndefined()
})

test('import uses original dates, exact Stub entries and medium, never replaying or changing progress', async () => {
  const a = await fixture()
  await a.journal.save(film, { progress: 3 })
  const item = { id: 'anilist:99', uri: 'anilist:42', medium: 'VIDEO' as const, at: 1715000000000, changes: { progress: 1 } }
  expect(await a.journal.importHistory('a', [item, item, { ...item, id: 'anilist:100', medium: 'BOOK' }, { ...item, id: 'anilist:101', uri: 'anilist:11' }])).toBe(1)
  expect(await a.journal.importHistory('a', [item])).toBe(0)
  const restored = await openJournal(a.disk, a.deps)
  expect(restored.history()).toHaveLength(2)
  expect(restored.history()[0]).toMatchObject({ sourceId: 'anilist:99', at: item.at, changes: { progress: 1 } })
  expect(restored.find(film)).toMatchObject({ values: { progress: 3 } })
  expect(restored.listEntries()).toHaveLength(1)
  await restored.clearHistory()
  expect(restored.history()).toHaveLength(0)
  await restored.remove(film)
  expect(await restored.importHistory('a', [item])).toBe(0)
  expect(restored.history()).toEqual([])
  a.disk.move('b')
  await expect(restored.importHistory('a', [item])).rejects.toThrow()
  expect(a.disk.text()).toBeUndefined()
})

test('re-adding a title even within five minutes keeps the history from before removal', async () => {
  const { journal, advance } = await fixture()
  await journal.save(film, { progress: 8, score: 90 })
  advance(1_000)
  await journal.remove(film)
  advance(1_000)
  await journal.save(film, { progress: 1 })
  expect(journal.history().map(event => event.changes)).toEqual([{ progress: 8, score: 90 }, { progress: 1 }])
})

test('the five minute limit includes a correction at exactly five minutes but not the next one', async () => {
  const { journal, advance } = await fixture()
  await journal.save(film, { progress: 2 })
  advance(300_000)
  await journal.save(film, { progress: 3 })
  advance(1)
  await journal.save(film, { progress: 4 })
  expect(journal.history().map(event => event.changes)).toEqual([{ progress: 3 }, { progress: 4 }])
})

test('two devices with distinct Stub entries for the same AniList title leave the imported event unmatched', async () => {
  const a = await fixture()
  const b = await fixture('b')
  await a.journal.save(film, { progress: 1 })
  await b.journal.save(film, { progress: 2 })
  a.journal.absorb('a', [b.read()])
  const item = { id: 'anilist:42:900', uri: 'anilist:42', medium: 'VIDEO' as const, at: 900000, changes: { progress: 5 } }
  expect(await a.journal.importHistory('a', [item])).toBe(0)
  expect(a.journal.history()).toHaveLength(2)
})
