import { afterEach, expect, test, vi } from 'vite-plus/test'

import { scheduleReader } from '../../../src/router/calendar/schedule'

const start = Date.parse('2026-12-14T00:00:00+09:00')
const end = Date.parse('2026-12-21T00:00:00+09:00')
const stop = () => new AbortController().signal
const row = (at: number, episode = 11) => ({ mediaId: 123, media: { idMal: 88 }, episode, airingAt: at / 1_000 })
const page = (airingSchedules: unknown[], more = false) =>
  Response.json({ data: { Page: { pageInfo: { hasNextPage: more, total: 5000, lastPage: 100 }, airingSchedules } } })

afterEach(() => { vi.useRealTimers() })

test('the public schedule asks by date alone, one page at a time, including midnight and excluding the next week', async () => {
  let pages = 0
  const next = scheduleReader(async (url, init) => {
    const { query, variables } = JSON.parse(init?.body as string)
    expect(url).toBe('https://graphql.anilist.co/')
    expect(init).toMatchObject({ credentials: 'omit', referrerPolicy: 'no-referrer', method: 'POST' })
    expect(init?.headers).toEqual({ 'content-type': 'application/json', accept: 'application/json' })
    expect(query).toContain('Page(page: $page, perPage: 50)')
    expect(query).toContain('airingSchedules(airingAt_greater: $start, airingAt_lesser: $end, sort: [TIME, ID])')
    expect(query).toContain('mediaId episode airingAt media { idMal }')
    expect(variables).toEqual({ page: ++pages, start: start / 1_000 - 1, end: end / 1_000 })
    return pages === 1 ? page([row(start - 1_000), row(start)], true) : page([row(end - 1_000, 12), row(end, 13)])
  })
  expect(await next(start, end, stop())).toEqual({ entries: [
    { mediaId: 123, idMal: 88, episode: 11, at: start }, { mediaId: 123, idMal: 88, episode: 12, at: end - 1_000 },
  ], incomplete: false })
  expect(pages).toBe(2)
})

test('a complete month answers a week inside it, expires, and holds nothing from a different week', async () => {
  vi.useFakeTimers()
  const ask = vi.fn(async () => page([row(start - 1_000, 10), row(start), row(end, 12)]))
  const read = scheduleReader(ask)
  expect((await read(start - 60_000, end + 60_000, stop())).entries).toHaveLength(3)
  expect((await read(start, end, stop())).entries.map(entry => entry.episode)).toEqual([11])
  expect(ask).toHaveBeenCalledTimes(1)
  await read(end, end + 120_000, stop())
  expect(ask).toHaveBeenCalledTimes(2)
  vi.advanceTimersByTime(5 * 60_000)
  await read(start, end, stop())
  expect(ask).toHaveBeenCalledTimes(3)
})

test('a lost page keeps the earlier dates and the next read tries again', async () => {
  const ask = vi.fn(async () => page([row(start)]))
    .mockResolvedValueOnce(page([row(start)], true))
    .mockRejectedValueOnce(new Error('offline'))
  const read = scheduleReader(ask)
  const partial = await read(start, end, stop())
  expect(partial).toEqual({ entries: [{ mediaId: 123, idMal: 88, episode: 11, at: start }], incomplete: true })
  expect(await read(start, end, stop())).toEqual({ ...partial, incomplete: false })
  expect(ask).toHaveBeenCalledTimes(3)
})

test('a refusal, malformed page or partial GraphQL answer is distinct from a complete, empty week', async () => {
  for (const failure of [
    new Response(null, { status: 503 }), new Response('unreadable'), Response.json({ data: null }),
    Response.json({ data: { Page: { airingSchedules: [] } } }),
    Response.json({ data: { Page: { pageInfo: { hasNextPage: false }, airingSchedules: [] } }, errors: [{ status: 500 }] }),
    page([null, row(start, -1), { ...row(start), airingAt: 'unknown' }]), page([], true),
  ]) {
    const read = scheduleReader(async () => failure)
    expect(await read(start, end, stop())).toEqual({ entries: [], incomplete: true })
  }
  expect(await scheduleReader(async () => page([]))(start, end, stop())).toEqual({ entries: [], incomplete: false })
})

test('a stopped read goes no further, even if the transport resolves after cancellation', async () => {
  const controller = new AbortController()
  const ask = vi.fn(async () => {
    controller.abort()
    return page([row(start)], true)
  })
  const read = scheduleReader(ask)
  expect(await read(start, end, controller.signal)).toEqual({ entries: [], incomplete: true })
  await read(start, end, controller.signal)
  expect(ask).toHaveBeenCalledTimes(1)
})

test('a 429 pauses other dates too, even when the wait is longer than a minute or given as a date', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(start)
  for (const value of ['90', new Date(start + 90_000).toUTCString()]) {
    vi.setSystemTime(start)
    const ask = vi.fn(async () => page([])).mockResolvedValueOnce(new Response(null, { status: 429, headers: { 'retry-after': value } }))
    const read = scheduleReader(ask)
    expect((await read(start, end, stop())).incomplete).toBe(true)
    vi.advanceTimersByTime(89_999)
    expect((await read(end, end + 60_000, stop())).incomplete).toBe(true)
    expect(ask).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(1)
    expect((await read(start, end, stop())).incomplete).toBe(false)
    expect(ask).toHaveBeenCalledTimes(2)
  }
})

test('a schedule that claims more pages forever stops within its share of the minute', async () => {
  vi.useFakeTimers()
  let count = 0
  const read = scheduleReader(async () => page([row(start)], ++count <= 25))
  expect((await read(start, end, stop())).incomplete).toBe(true)
  expect(count).toBe(20)
  expect((await read(end, end + 60_000, stop())).incomplete).toBe(true)
  expect(count).toBe(20)
  vi.advanceTimersByTime(60_000)
  expect((await read(start, end, stop())).incomplete).toBe(false)
  expect(count).toBe(26)
})
