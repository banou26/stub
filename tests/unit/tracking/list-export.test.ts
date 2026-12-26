import type { ListItem, Medium } from '../../../src/generated/schema/types.generated'
import type { ExportResult } from '../../../src/tracking/list-export'

import { expect, test, vi } from 'vite-plus/test'

import { openJournal } from '../../../src/tracking/journal'
import { collectLists, stubLists } from '../../../src/tracking/list-export'
import { LISTS_DOCUMENT } from '../../../src/worker/tracking-document'
import { memoryStore } from './memory-store'

const signal = () => new AbortController().signal
const file = (result: ExportResult) => {
  if (result.state !== 'ready') throw Error('Expected a file')
  return JSON.parse(result.json)
}

const anime = { kind: 'catalogue' as const, ids: ['anilist:1', 'mal:23'], keys: [] }
const book = { kind: 'catalogue' as const, ids: ['malmanga:23'], keys: [], medium: 'BOOK' as const }
const dateWithExtraFields = { year: 2024, month: null, day: null, token: 'secret' }
const item = (tracker: string, progress: number, mediaUri = 'mal:23'): ListItem => ({
  entry: {
    _id: tracker + ':secret-viewer:1', tracker, mediaUri, title: 'Example', status: 'WATCHING', score: 0, progress,
    cover: 'file:///secret/poster', url: 'https://private.test/file?token=secret',
    startedAt: dateWithExtraFields,
  },
})

const provider = (origin: string, rows: ListItem[], media?: readonly Medium[], state = 'LISTED') => {
  const unsubscribe = vi.fn()
  const subscription = vi.fn((_query: string, { medium }: { medium: Medium }) => ({
    subscribe(next: (reply: unknown) => void) {
      const tracker = { id: origin, signedIn: true, account: 'secret-viewer' }
      const send = (state: string, items: ListItem[]) => next({ data: { viewerLists: { lists: [{ state, tracker, items }] } } })
      send('LOADING', [])
      send(state, medium === 'VIDEO' ? rows : [item(origin, 3, 'malmanga:23')])
      return { unsubscribe }
    },
  }))
  return { extractor: { origin, media }, client: { subscription, mutation: vi.fn() }, unsubscribe }
}

test('one private list per selected tracker and medium, keeping disagreements and only the selected fields', async () => {
  const ani = provider('anilist', [item('anilist', 6, 'anilist:1')], ['VIDEO', 'BOOK'])
  const mal = provider('mal', [item('mal', 1)], ['VIDEO', 'BOOK'])
  const simkl = provider('simkl', [item('simkl', 2, 'simkl:8')])
  const trakt = provider('trakt', [item('trakt', 5, 'tmdb:11-s2')])
  const unused = provider('cr', [])
  const result = await collectLists({ trackers: ['anilist', 'mal', 'simkl', 'trakt', 'mal'], history: false },
    undefined, [ani, mal, simkl, trakt, unused], signal())
  const data = file(result)
  expect(data.format).toBe('stub-list')
  expect(data.version).toBe(1)
  expect(data).not.toHaveProperty('history')
  expect(data.lists).toHaveLength(6)
  expect(data.lists[0]).toMatchObject({ tracker: 'anilist', medium: 'VIDEO', items: [{ mediaUri: 'anilist:1', progress: 6 }] })
  expect(data.lists[2]).toMatchObject({ tracker: 'mal', medium: 'VIDEO', items: [{ mediaUri: 'mal:23', progress: 1, score: 0, startedAt: { year: 2024 } }] })
  expect(data.lists[3]).toMatchObject({ tracker: 'mal', medium: 'BOOK', items: [{ mediaUri: 'malmanga:23', progress: 3 }] })
  expect(data.lists[5]).toMatchObject({ tracker: 'trakt', items: [{ mediaUri: 'tmdb:11-s2', progress: 5 }] })
  expect(JSON.stringify(data)).not.toMatch(/secret|private\.test|token|_id|account|file:|cover|url/)
  expect(unused.client.subscription).not.toHaveBeenCalled()
  for (const source of [ani, mal, simkl, trakt]) {
    expect(source.client.subscription).toHaveBeenCalledWith(LISTS_DOCUMENT, { medium: 'VIDEO' })
    expect(source.client.mutation).not.toHaveBeenCalled()
    expect(source.unsubscribe).toHaveBeenCalledTimes(source.extractor.media?.length ?? 1)
  }
})

test('Stub keeps only explicit dates and includes cleared, removed and rewatched entries correctly', async () => {
  const store = memoryStore('secret-device')
  let time = Date.UTC(2024, 9, 28)
  let seq = 0
  const journal = await openJournal(store, { uuid: () => 'private-' + ++seq, now: () => time })
  await journal.save(anime, { title: 'Series', progress: 4, status: 'COMPLETED', score: 80, type: 'TV' })
  await journal.clearHistory()
  expect(stubLists(journal, true).history).toEqual([])
  expect(stubLists(journal, true).lists[0]!.items).toHaveLength(1)
  const other = { kind: 'keys' as const, keys: ['tmdb:movie-90'] }
  time += 600_000
  await journal.save(other, { title: 'Film', progress: 1, type: 'MOVIE', rewatchCount: 0 })
  time += 600_000
  await journal.save(other, { rewatchCount: 1 })
  time += 600_000
  await journal.save(book, { title: 'Comic', bookType: 'MANGA', progress: 8, progressVolumes: 2 })
  time += 600_000
  await journal.remove(other)
  const before = store.text()
  const plain = stubLists(journal, false)
  expect(plain).not.toHaveProperty('history')
  expect(plain.lists[0]!.items).toMatchObject([{ title: 'Series', progress: 4, score: 80 }])
  expect(plain.lists[1]!.items).toMatchObject([{ title: 'Comic', progress: 8, progressVolumes: 2 }])
  const saved = file(await collectLists({ trackers: ['stub'], history: true }, stubLists(journal, true), [], signal()))
  expect(saved.history).toHaveLength(3)
  expect(saved.history[1]).toMatchObject({ title: 'Film', at: '2024-10-28T00:20:00.000Z', before: { rewatchCount: 0 }, changes: { rewatchCount: 1 } })
  expect(saved.history[2]).toMatchObject({ medium: 'BOOK', title: 'Comic' })
  expect(JSON.stringify(saved.history)).not.toContain('Series')
  expect(JSON.stringify(saved)).not.toMatch(/secret-device|private-|stamp|updatedAt|activityAt/)
  expect(store.text()).toBe(before)
})

test('private origins, filenames, links and session data never reach list or history fields', async () => {
  let seq = 0
  const journal = await openJournal(memoryStore(), { now: () => 1700000000000, uuid: () => 'id-' + ++seq })
  await journal.save({ kind: 'keys', keys: ['private:server-token'] }, { title: 'secret server', progress: 2, cover: 'https://private.test/cover' })
  await journal.save(anime, { title: 'file:///secret.mp4', progress: 8 })
  const saved = file(await collectLists({ trackers: ['stub'], history: true }, stubLists(journal, true), [], signal()))
  expect(saved.lists[0].items).toHaveLength(2)
  expect(saved.history).toHaveLength(2)
  expect(JSON.stringify(saved)).not.toMatch(/secret|private|token|server|mp4|file:|id-|device-/)
})

test.each(['SIGNED_OUT', 'ERROR', 'PAUSED'])('a selected tracker that answers %s is never presented as an empty list', async state => {
  const source = provider('mal', [], ['VIDEO'], state)
  const answer = await collectLists({ trackers: ['mal'], history: false }, undefined, [source], signal())
  expect(answer).toEqual({ state: 'missing', tracker: 'mal' })
  expect(source.unsubscribe).toHaveBeenCalledOnce()
})

test('aborting a pending tracker drops the subscription and starts no second read', async () => {
  const pending = provider('mal', [], ['VIDEO', 'BOOK'], 'LOADING')
  const other = provider('simkl', [])
  const control = new AbortController()
  const reading = collectLists({ trackers: ['mal', 'simkl'], history: false }, undefined, [pending, other], control.signal)
  control.abort()
  expect(await reading).not.toHaveProperty('json')
  expect(pending.unsubscribe).toHaveBeenCalledOnce()
  expect(pending.client.subscription).toHaveBeenCalledOnce()
  expect(other.client.subscription).not.toHaveBeenCalled()
})
