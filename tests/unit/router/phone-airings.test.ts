import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'

import { PHONE_AIRINGS_KEY, phoneAirings } from '../../../src/router/calendar/phone-airings'
import { DAY_MS } from '../../../src/utils/release-date'
import { memoryStorage } from '../party/fake-room'

const now = Date.parse('2027-01-02T11:00:00Z')
const signal = new AbortController().signal
const episode = (at: number) => ({ mediaId: 13, idMal: 31, episode: 5, at })
const complete = (...times: number[]) => ({ incomplete: false, entries: times.map(episode) })

beforeEach(() => {
  vi.stubGlobal('localStorage', memoryStorage())
  vi.stubGlobal('navigator', {})
})
afterEach(() => { vi.unstubAllGlobals() })

test('the four-week window moves across a restart without losing the last day or extending the cache lifetime', async () => {
  const end = now + 28 * DAY_MS
  const read = vi.fn(async () => complete(now, end - 1, end, end + DAY_MS - 2))
  expect(await phoneAirings(read)(now, signal)).toEqual([episode(now), episode(end - 1)])
  expect(read).toHaveBeenCalledWith(now, end + DAY_MS, expect.any(AbortSignal))
  const reopened = phoneAirings(read)
  expect(await reopened(now + DAY_MS - 1, signal)).toEqual([episode(end - 1), episode(end), episode(end + DAY_MS - 2)])
  expect(read).toHaveBeenCalledOnce()
  read.mockResolvedValue(complete())
  expect(await reopened(now + DAY_MS, signal)).toEqual([])
  expect(read).toHaveBeenCalledTimes(2)
})

test.each(['partial', 'rejected', 'invalid'])('%s reads preserve existing alarms and cost no second read that day', async reason => {
  const read = vi.fn(async () => {
    if (reason === 'rejected') throw Error('offline')
    if (reason === 'invalid') return complete(1)
    return { ...complete(now + 1), incomplete: true }
  })
  const get = phoneAirings(read)
  expect(await get(now, signal)).toBeUndefined()
  expect(await get(now + 1, signal)).toBeUndefined()
  expect(await phoneAirings(read)(now + 2, signal)).toBeUndefined()
  expect(read).toHaveBeenCalledOnce()
  read.mockResolvedValue(complete())
  expect(await get(now + DAY_MS, signal)).toEqual([])
})

test('a cancelled viewer cannot consume or interrupt the next viewer’s public schedule', async () => {
  const old = new AbortController()
  const read = vi.fn(async (_start: number, _end: number, query: AbortSignal) => {
    old.abort()
    return { ...complete(now + 2), incomplete: query.aborted }
  })
  const get = phoneAirings(read)
  expect(await get(now, AbortSignal.abort())).toBeUndefined()
  expect(read).not.toHaveBeenCalled()
  const first = get(now, old.signal)
  const second = get(now + 1, signal)
  expect(await first).toBeUndefined()
  expect(await second).toEqual([episode(now + 2)])
  expect(read).toHaveBeenCalledOnce()
})

test('two tabs share one daily request even if both open before the first answer', async () => {
  let queue: Promise<unknown> = Promise.resolve()
  const request = (_key: string, run: () => Promise<unknown>) => (queue = queue.then(run))
  vi.stubGlobal('navigator', { locks: { request } })
  const read = vi.fn(async () => complete(now + 1))
  const both = await Promise.all([phoneAirings(read)(now, signal), phoneAirings(read)(now, signal)])
  expect(both).toEqual([[episode(now + 1)], [episode(now + 1)]])
  expect(read).toHaveBeenCalledOnce()
})

test('leaving while waiting for another tab does not start a new read or spend its daily allowance', async () => {
  const old = new AbortController()
  const request = async (_key: string, run: () => Promise<unknown>) => {
    old.abort()
    return run()
  }
  vi.stubGlobal('navigator', { locks: { request } })
  const read = vi.fn(async () => complete())
  const get = phoneAirings(read)
  expect(await get(now, old.signal)).toBeUndefined()
  expect(read).not.toHaveBeenCalled()
  expect(await get(now, signal)).toEqual([])
  expect(read).toHaveBeenCalledOnce()
})

test('the in-memory limit survives denied storage and locks, and a backwards clock invalidates future data', async () => {
  vi.stubGlobal('localStorage', undefined)
  vi.stubGlobal('navigator', { locks: { request: async () => { throw Error('denied') } } })
  const read = vi.fn(async (start: number) => complete(start + 1000))
  const get = phoneAirings(read)
  expect(await get(now, signal)).toEqual([episode(now + 1000)])
  expect(await get(now + 1, signal)).toEqual([episode(now + 1000)])
  expect(read).toHaveBeenCalledOnce()
  expect(await get(now - 1, signal)).toEqual([episode(now + 999)])
})

test('corrupt stored rows are replaced with public fields only', async () => {
  const row = episode(now + 500)
  localStorage.setItem(PHONE_AIRINGS_KEY, JSON.stringify({ start: now, entries: [{ ...row, episode: -1 }] }))
  const read = vi.fn(async () => ({ incomplete: false, entries: [{ ...row, title: 'extra field' }] }))
  expect(await phoneAirings(read)(now, signal)).toEqual([row])
  expect(read).toHaveBeenCalledOnce()
  expect(JSON.parse(localStorage.getItem(PHONE_AIRINGS_KEY)!)).toEqual({ start: now, entries: [row] })
})
