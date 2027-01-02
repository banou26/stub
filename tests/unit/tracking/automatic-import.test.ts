import { expect, test, vi } from 'vite-plus/test'

import type { Medium, Tracker, TrackerList } from '../../../src/generated/schema/types.generated'
import type { ListProvider } from '../../../src/tracking/read-list'

import { automaticImport, type ListWriter } from '../../../src/tracking/automatic-import'
import { ownList } from '../../../src/tracking/lists'
import { identify } from '../../../src/tracking/identity'
import { openJournal } from '../../../src/tracking/journal'
import { memoryStore } from './memory-store'

const catalog = async () => ({ lookup: () => undefined })
const tracker: Tracker = { id: 'anilist', name: 'AniList', signedIn: true, canWrite: true, scoreScale: 'POINT_100' }
const list = (medium: Medium, progress = 4) => ownList(tracker, 'LISTED', [{
  entry: {
    _id: 'private', tracker: 'anilist', mediaUri: medium === 'VIDEO' ? 'anilist:1' : 'anilist:2',
    progress, status: 'WATCHING', updatedAt: '2026-01-01T00:00:00.000Z',
  },
  type: medium === 'VIDEO' ? 'TV' : 'MANGA',
}], medium).viewerLists.lists[0]!

const provider = (respond: (medium: Medium, send: (list: TrackerList) => void) => void) => {
  const unsubscribe = vi.fn()
  const subscription = vi.fn((_query: string, { medium }: { medium: Medium }) => ({
    subscribe(sink: (result: unknown) => void) {
      respond(medium, answer => sink({ data: { viewerLists: { lists: [answer] } } }))
      return { unsubscribe }
    },
  }))
  const source: ListProvider = { extractor: { origin: tracker.id, media: ['VIDEO', 'BOOK'] }, client: { subscription } }
  return { source, unsubscribe, subscription }
}

test('a sign-in away from Home imports both lists into Stub, even when a provider answers synchronously', async () => {
  const { source, unsubscribe } = provider((medium, send) => {
    send({ ...list(medium), state: 'LOADING' })
    send(list(medium))
  })
  const journal = await openJournal(memoryStore(), { now: Date.now, uuid: () => crypto.randomUUID() })
  const login = new AbortController()
  const copies = automaticImport(async () => (rows, current) => journal.importList(journal.device, rows, current), catalog, () => login.signal)
  await copies.connected(source, login.signal)
  expect(unsubscribe).toHaveBeenCalledTimes(2)
  expect(journal.find(identify('anilist:1'))).toMatchObject({ values: { status: 'WATCHING', progress: 4, type: 'TV' } })
  expect(journal.find(identify('anilist:2', undefined, 'BOOK'))).toMatchObject({ values: { progress: 4, bookType: 'MANGA' } })
  expect(journal.history()).toEqual([])
})

test('a visible list is reused, and Stub’s reply, repeated results and errors never start new writes', async () => {
  const login = new AbortController()
  const write = vi.fn<ListWriter>(async () => 1)
  const { source, subscription } = provider((medium, send) => send(list(medium)))
  const copies = automaticImport(async () => write, catalog, () => login.signal)
  const view = copies.observe('VIDEO', new AbortController().signal)
  await copies.connected(source, login.signal)
  expect(subscription.mock.calls.map(([, args]) => args.medium)).toEqual(['BOOK'])
  const answer = list('VIDEO')
  await view.receive('anilist', answer)
  await view.receive('stub', { ...answer, tracker: { ...tracker, id: 'stub' } })
  await view.receive('anilist', answer)
  await view.receive('mal', answer)
  await view.receive('anilist', { ...answer, state: 'ERROR' })
  await view.receive('anilist', { ...answer, items: [] })
  expect(write).toHaveBeenCalledTimes(2)
  await view.receive('anilist', list('VIDEO', 9))
  expect(write).toHaveBeenCalledTimes(3)
  expect(write.mock.calls.at(-1)![0][0]?.values.progress).toBe(9)
  view.close()
})

test('a failed video read still allows the reading list and a disconnect cancels a pending read', async () => {
  const login = new AbortController()
  const write = vi.fn<ListWriter>(async () => 1)
  const copies = automaticImport(async () => write, catalog, () => login.signal)
  const { source } = provider((medium, send) => {
    if (medium === 'VIDEO') throw new Error('service unavailable')
    send(list(medium))
  })
  await copies.connected(source, login.signal)
  expect(write).toHaveBeenCalledOnce()
  const stalled = provider(() => login.abort())
  await copies.connected(stalled.source, login.signal)
  expect(stalled.unsubscribe).toHaveBeenCalledOnce()
  expect(write).toHaveBeenCalledOnce()
})

test('a retired source, an intervening sign-out and a device-only connection cannot populate this account', async () => {
  const write = vi.fn<ListWriter>(async () => 1)
  const ready = Promise.withResolvers<ListWriter>()
  let scope: AbortSignal | undefined = new AbortController().signal
  const view = automaticImport(() => ready.promise, catalog, () => scope).observe('VIDEO', new AbortController().signal)
  const previous = view.receive('anilist', list('VIDEO'))
  scope = new AbortController().signal
  const retired = view.receive('anilist', list('VIDEO'))
  await view.receive('anilist', { ...list('VIDEO'), state: 'SIGNED_OUT' })
  ready.resolve(write)
  await Promise.all([previous, retired])
  scope = undefined
  await view.receive('anilist', list('VIDEO'))
  expect(write).not.toHaveBeenCalled()
  view.close()
})
