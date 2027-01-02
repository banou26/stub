import { expect, test, vi } from 'vite-plus/test'

import type { Session } from '../../../../src/tracking/account-link'

import { offlineList } from '../../../../src/sources/stub/offline-list'
import { openJournal } from '../../../../src/tracking/journal'
import { memoryStore } from '../../tracking/memory-store'

const setup = async () => {
  const store = memoryStore('local')
  const journal = await openJournal(store, { now: Date.now, uuid: () => crypto.randomUUID() })
  const disk = { session: vi.fn(async (): Promise<Session> => ({ id: await store.device(), scope: 'device', uploaded: 0 })) }
  const stops = vi.fn()
  let changed = () => {}
  const link = {
    canBrowseOffline: vi.fn(({ id }: Session) => id === 'local'),
    onStatus: (run: () => void) => { changed = run; return stops },
  }
  const notify = vi.fn(async () => {})
  const view = offlineList({ disk, journal, link }, notify)
  return { store, journal, disk, link, notify, view, stops, changed }
}

test('local browsing preserves filters, counts and scores without transmitting account or provider data', async () => {
  const { journal, store, view, notify, stops, changed } = await setup()
  await journal.save({ kind: 'catalogue', ids: ['mal:1'], keys: [] }, { title: 'Anime', progress: 5, status: 'WATCHING', episodeCount: 24, type: 'TV', score: 83 })
  await journal.save({ kind: 'catalogue', ids: ['malmanga:1'], medium: 'BOOK', keys: [] }, { title: 'Manga', progress: 4, progressVolumes: 1, status: 'PAUSED', volumeCount: 10, bookType: 'MANGA' })
  await journal.save({ kind: 'catalogue', ids: ['malmanga:2'], medium: 'BOOK', keys: [] }, { title: 'Novel', progress: 4, status: 'WATCHING', bookType: 'NOVEL' })
  expect(notify).toHaveBeenCalledTimes(3)
  const file = store.text()
  const rows = await view.read(true)
  expect(rows).toMatchObject([
    { book: false, uri: 'mal:1', episodeCount: 24, answers: [], summary: { title: 'Anime', progress: 5, status: 'WATCHING', score: 83 } },
    { book: true, uri: 'ag:(malmanga:1)', volumeCount: 10, answers: [], summary: { title: 'Manga', progress: 4, progressVolumes: 1, status: 'PAUSED' } },
  ])
  expect(JSON.stringify(rows)).not.toMatch(/account|device|mediaUri|streamingLinks|notes|journal/i)
  expect(await view.read(false)).toEqual(rows?.slice(0, 1))
  expect(store.text()).toBe(file)
  notify.mockClear()
  changed()
  expect(notify).toHaveBeenCalledTimes(1)
  view.close()
  expect(stops).toHaveBeenCalledTimes(1)
  await journal.save({ kind: 'catalogue', ids: ['mal:1'], keys: [] }, { progress: 6 })
  expect(notify).toHaveBeenCalledTimes(1)
})

test('a list is refused if its scope changes under the reader or in flight', async () => {
  const { journal, view, disk, link, store } = await setup()
  await journal.save({ kind: 'catalogue', ids: ['mal:1'], keys: [] }, { title: 'Anime', progress: 5 })
  const held = Promise.withResolvers<Session>()
  disk.session.mockImplementationOnce(() => held.promise)
  const pending = view.read(true)
  await vi.waitFor(() => expect(disk.session).toHaveBeenCalledTimes(1))
  link.canBrowseOffline.mockReturnValueOnce(false)
  held.resolve({ id: 'local', scope: 'device', uploaded: 0 })
  expect(await pending).toBeNull()
  expect(await view.read(true)).toHaveLength(1)
  store.move('next')
  expect(await view.read(true)).toBeNull()
  view.close()
})

test('a closed view never returns an earlier read', async () => {
  const { view, disk } = await setup()
  const held = Promise.withResolvers<Session>()
  disk.session.mockImplementationOnce(() => held.promise)
  const pending = view.read(true)
  await vi.waitFor(() => expect(disk.session).toHaveBeenCalledTimes(1))
  view.close()
  held.resolve({ id: 'local', scope: 'device', uploaded: 0 })
  expect(await pending).toBeNull()
})
