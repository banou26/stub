import { afterEach, describe, expect, test, vi } from 'vite-plus/test'

import type { SimklTitle } from '../../../../src/sources/simkl/identity'
import type { SimklRow } from '../../../../src/sources/simkl/list-api'
import type { SimklPageApi } from '../../../../src/sources/simkl/session-page'
import type { CallOptions } from '../../../../src/tracking/site-session'

import { simklTrackerResolvers } from '../../../../src/sources/simkl/tracker-resolvers'
import { listEntryOf } from '../../../../src/sources/simkl/list-api'
import { DELETE_LIST_ENTRY_DOCUMENT, LISTS_DOCUMENT, SAVE_LIST_ENTRY_DOCUMENT, TRACKING_DOCUMENT } from '../../../../src/worker/tracking-document'
import { providerServer, subscribe, yogaClient } from '../../worker/yoga-client'

const active: { close: () => void }[] = []
afterEach(() => { while (active.length) active.pop()!.close() })
const title: SimklTitle = { type: 'anime', id: '40002' }
const initial: SimklRow = { ...title, status: 'WATCHING', progress: 3, lastEpisode: 3, episodeCount: 12, score: 60 }
const uri = 'simkl:40002'

const setup = (start: SimklRow | null = initial) => {
  const account = { connected: true, row: start, viewer: '123' }
  const listeners = new Set<() => void>()
  const refreshes = new Set<() => void>()
  const returned = () => { for (const refresh of refreshes) refresh() }
  const refresh = () => { for (const change of listeners) change() }
  const calls: string[] = []
  const edits: { at: number, options?: CallOptions }[] = []
  let now = 0
  const api: SimklPageApi = {
    whoami: async () => ({ kind: 'data', data: account.viewer }),
    item: async ({ viewer }) => account.viewer === viewer ? { kind: 'data', data: account.row } : { kind: 'changed' },
    list: async ({ type, viewer }) => ({
      kind: 'data', data: account.row?.type === type ? [{ entry: listEntryOf(viewer, account.row) }] : [],
    }),
    write: async ({ change }) => {
      switch (change.kind) {
        case 'remove': account.row = null; break
        case 'status':
          account.row = { ...account.row ?? { ...initial, progress: 0, lastEpisode: 0, score: null }, status: change.status }
          break
        case 'rating':
          account.row = { ...account.row!, score: change.stars ? change.stars * 10 : null }
          break
        case 'progress':
          account.row = { ...account.row!, progress: change.progress, lastEpisode: change.progress }
          break
        case 'previous': {
          const progress = account.row!.progress! - 1
          account.row = { ...account.row!, progress, lastEpisode: progress }
          break
        }
      }
      return { kind: 'data', data: true }
    },
  }
  const own = {
    call: async (method: keyof SimklPageApi, arg: never, options?: CallOptions) => {
      calls.push(method)
      if (!account.connected) return { kind: 'not-connected' }
      if (method === 'write') edits.push({ at: now, options })
      return { kind: 'response', response: await api[method](arg) }
    },
    onChange: (listener: () => void, onReturn?: () => void) => {
      listeners.add(listener)
      if (onReturn) refreshes.add(onReturn)
      return () => { listeners.delete(listener); if (onReturn) refreshes.delete(onReturn) }
    },
  }
  const lookup = vi.fn(async () => ({ kind: 'title' as const, title: start ?? title }))
  const resolvers = simklTrackerResolvers({
    lookup, now: () => now,
    wait: async delay => {
      if (delay >= 60_000) return await new Promise<void>(() => {})
      now += delay
    },
  })
  const server = providerServer('simkl', resolvers, { session: (site: string) => {
    expect(site).toBe('simkl')
    return own
  } })
  const mutation = async (entry: object | 'remove', address = uri) => {
    const input = { uri: address, trackers: ['simkl'], ...entry === 'remove' ? {} : { entry } }
    const key = entry === 'remove' ? 'deleteListEntry' : 'saveListEntry'
    const document = entry === 'remove' ? DELETE_LIST_ENTRY_DOCUMENT : SAVE_LIST_ENTRY_DOCUMENT
    const result = await yogaClient(server).mutation(document, { input }).toPromise()
    expect(result.error).toBeFalsy()
    return result.data[key][0]
  }
  const watch = (list = false, address = uri) => {
    const subscription = subscribe(server, list ? LISTS_DOCUMENT : TRACKING_DOCUMENT, list ? {} : { input: { uri: address } })
    active.push(subscription)
    return async () => {
      const result = await subscription.next()
      expect(result.error).toBeFalsy()
      return list ? result.data.viewerLists.lists[0] : result.data.tracking.answers[0]
    }
  }
  return { account, refresh, returned, advance: (ms: number) => { now += ms }, calls, edits, lookup, api, mutation, watch }
}

describe('Simkl through the worker GraphQL documents', () => {
  test('Calendar refreshes only stale lists and clears them immediately on an account switch', async () => {
    const { account, calls, refresh, returned, advance, watch } = setup()
    const list = watch(true)
    expect((await list()).items[0].entry.progress).toBe(3)
    account.row = { ...initial, progress: 4 }
    calls.length = 0
    advance(10 * 60_000 - 1)
    returned()
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(calls).toEqual([])
    advance(1)
    returned()
    returned()
    expect((await list()).items[0].entry.progress).toBe(4)
    expect(calls).toEqual(['whoami', 'list', 'list', 'list'])
    account.viewer = '456'
    refresh()
    expect(await list()).toMatchObject({ state: 'LOADING', items: [], tracker: { account: null } })
    expect((await list()).tracker.account).toBe('456')
  })

  test('does no public lookup until connected and updates the open row on account changes', async () => {
    const { account, refresh, lookup, watch } = setup()
    account.connected = false
    const next = watch()
    expect(await next()).toMatchObject({ state: 'SIGNED_OUT', tracker: { canWrite: false } })
    expect(lookup).not.toHaveBeenCalled()
    account.connected = true
    refresh()
    expect(await next()).toMatchObject({
      state: 'LISTED', entry: { progress: 3, score: 60 },
      tracker: { canWriteProgress: true, canWrite: true, account: '123', scoreScale: 'POINT_10' },
    })
    account.connected = false
    refresh()
    expect(await next()).toMatchObject({ state: 'SIGNED_OUT', entry: null, tracker: { account: null } })
  })

  test('refuses conflicting IDs and unsupported addresses before asking a site', async () => {
    const { calls, watch } = setup()
    expect(await watch(false, 'ag:(simkl:123,simkl:456)')()).toMatchObject({ state: 'AMBIGUOUS' })
    expect(await watch(false, 'unknown:1')()).toMatchObject({ state: 'NO_ID' })
    expect(calls).toEqual([])
  })

  test('a confirmed add updates the list and title, then a removal clears them', async () => {
    const { watch, mutation, edits } = setup(null)
    const next = watch()
    const list = watch(true)
    expect(await next()).toMatchObject({ state: 'NOT_LISTED' })
    expect(await list()).toMatchObject({ state: 'LISTED', items: [] })
    expect(await mutation({ status: 'WATCHING', progress: 2, score: 80 })).toMatchObject({ outcome: 'SAVED', entry: { progress: 2, score: 80 } })
    expect(await next()).toMatchObject({ state: 'LISTED', entry: { progress: 2 } })
    expect((await list()).items).toHaveLength(1)
    expect(await mutation('remove')).toMatchObject({ outcome: 'SAVED', entry: null })
    expect(await next()).toMatchObject({ state: 'NOT_LISTED', entry: null })
    expect((await list()).items).toEqual([])
    expect(edits.map(edit => edit.at)).toEqual([0, 1000, 2000, 3000])
    expect(edits.every(edit => edit.options?.once)).toBe(true)
  })

  test('serializes changes against fresh state and never sends the same decrement twice', async () => {
    const { api, mutation, edits } = setup()
    const write = api.write
    api.write = async args => { await write(args); throw new TypeError('interrupted after applying') }
    const outcomes = await Promise.all([mutation({ progress: 2 }), mutation({ progress: 2 })])
    expect(outcomes.map(result => result.outcome)).toEqual(['SAVED', 'SAVED'])
    expect(edits).toEqual([{ at: 0, options: { once: true } }])
  })

  test('an acknowledgement alone is insufficient, including after a partial multi-field edit', async () => {
    const { api, mutation, edits } = setup()
    api.write = async () => ({ kind: 'data', data: true })
    expect(await mutation({ score: 90 })).toMatchObject({ outcome: 'FAILED' })
    api.write = async () => ({ kind: 'changed' })
    expect(await mutation({ status: 'PAUSED', score: 80 })).toMatchObject({ outcome: 'FAILED' })
    expect(edits).toHaveLength(2)
  })

  test('a disconnect in the middle of an edit cancels all later steps', async () => {
    const { api, mutation, edits, refresh } = setup()
    api.write = async () => { refresh(); return { kind: 'data', data: true } }
    expect(await mutation({ status: 'PAUSED', score: 80 })).toMatchObject({ outcome: 'FAILED' })
    expect(edits).toHaveLength(1)
  })

  test('if the account changed outside Stub, do not apply an edit from the previous account', async () => {
    const { account, watch, mutation, edits } = setup()
    const next = watch()
    expect(await next()).toMatchObject({ tracker: { account: '123' } })
    account.viewer = '456'
    expect(await mutation('remove')).toMatchObject({ outcome: 'REFUSED' })
    expect(edits).toEqual([])
    expect(await next()).toMatchObject({ tracker: { account: '456' }, state: 'LISTED' })
  })

  test('a stale response cannot replace a disconnected state', async () => {
    const { api, watch, refresh, account } = setup()
    const pending = Promise.withResolvers<void>()
    const started = Promise.withResolvers<void>()
    api.item = async () => { started.resolve(); await pending.promise; return { kind: 'data', data: initial } }
    const next = watch()
    await started.promise
    account.connected = false
    refresh()
    pending.resolve()
    expect(await next()).toMatchObject({ state: 'SIGNED_OUT', entry: null })
  })

  test('TV totals are read-only, while a movie offers only movie states', async () => {
    const tv = setup({ ...initial, type: 'tv' })
    expect(await tv.watch()()).toMatchObject({ tracker: { canWriteProgress: false } })
    expect(await tv.mutation({ progress: 4 })).toMatchObject({ outcome: 'REFUSED' })
    expect(tv.edits).toHaveLength(0)
    const movie = setup({ ...initial, type: 'movies', progress: 0, episodeCount: 1, status: 'PLANNING' })
    expect(await movie.watch()()).toMatchObject({ tracker: { statuses: ['PLANNING', 'COMPLETED', 'DROPPED'], canWriteProgress: true } })
  })

  test('blocks the rest of a list and concurrent requests after a rate limit response', async () => {
    const { api, calls, watch } = setup()
    api.list = async () => ({ kind: 'blocked', retryAfter: 90 })
    expect(await watch(true)()).toMatchObject({ state: 'PAUSED', items: [] })
    expect(await watch()()).toMatchObject({ state: 'PAUSED' })
    expect(calls).toEqual(['whoami', 'list'])
  })
})
