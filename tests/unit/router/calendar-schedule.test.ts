import type { FetchLike } from '../../../src/worker/backoff'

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

const pageOf = (init?: { body?: unknown }) => JSON.parse(init?.body as string).variables.page as number

test('a lost page keeps the earlier dates and the next read goes on from that page', async () => {
  const ask = vi.fn<FetchLike>(async () => page([row(end - 1_000, 12)]))
    .mockResolvedValueOnce(page([row(start)], true))
    .mockRejectedValueOnce(new Error('offline'))
  const read = scheduleReader(ask)
  const partial = await read(start, end, stop())
  expect(partial).toEqual({ entries: [{ mediaId: 123, idMal: 88, episode: 11, at: start }], incomplete: true })
  expect(await read(start, end, stop())).toEqual({ entries: [...partial.entries, { mediaId: 123, idMal: 88, episode: 12, at: end - 1_000 }], incomplete: false })
  expect(ask.mock.calls.map(([, init]) => pageOf(init)), 'the page read once is not asked again').toEqual([1, 2, 2])
})

test('a page with errors is asked again rather than kept, and a cut read starts over after five minutes', async () => {
  vi.useFakeTimers()
  const broken = Response.json({ data: { Page: { pageInfo: { hasNextPage: false }, airingSchedules: [row(end - 1_000, 12)] } }, errors: [{ status: 500 }] })
  const ask = vi.fn<FetchLike>(async () => page([row(end - 1_000, 12)]))
    .mockResolvedValueOnce(page([row(start)], true))
    .mockResolvedValueOnce(broken)
    .mockResolvedValueOnce(page([row(start)], true))
    .mockRejectedValueOnce(new Error('offline'))
  const read = scheduleReader(ask)
  const first = { mediaId: 123, idMal: 88, episode: 11, at: start }
  expect(await read(start, end, stop()), 'the dates of the page with errors are shown').toEqual({ entries: [first, { ...first, episode: 12, at: end - 1_000 }], incomplete: true })
  expect(await read(start, end, stop()), 'but not kept for the next read').toEqual({ entries: [first, first], incomplete: true })
  expect(ask.mock.calls.map(([, init]) => pageOf(init))).toEqual([1, 2, 2, 3])
  vi.advanceTimersByTime(5 * 60_000)
  expect(await read(start, end, stop())).toEqual({ entries: [{ mediaId: 123, idMal: 88, episode: 12, at: end - 1_000 }], incomplete: false })
  expect(pageOf(ask.mock.calls.at(-1)![1])).toBe(1)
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

test('a refused read says when AniList lets it go on, and then goes on from the refused page', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(start)
  const refused = () => new Response(null, { status: 429, headers: { 'retry-after': '60' } })
  const ask = vi.fn<FetchLike>(async () => page([row(end - 1_000, 12)]))
    .mockResolvedValueOnce(page([row(start)], true))
    .mockResolvedValueOnce(refused())
  const read = scheduleReader(ask)
  const cut = { entries: [{ mediaId: 123, idMal: 88, episode: 11, at: start }], incomplete: true, retryAt: start + 60_000 }
  expect(await read(start, end, stop())).toEqual(cut)
  vi.advanceTimersByTime(59_999)
  expect(await read(start, end, stop()), 'still waiting: nothing asked').toEqual(cut)
  expect(ask).toHaveBeenCalledTimes(2)
  vi.advanceTimersByTime(1)
  expect(await read(start, end, stop())).toStrictEqual({ entries: [...cut.entries, { mediaId: 123, idMal: 88, episode: 12, at: end - 1_000 }], incomplete: false })
  expect(ask.mock.calls.map(([, init]) => pageOf(init))).toEqual([1, 2, 2])

  const said = scheduleReader(async () => Response.json({ data: null, errors: [{ status: 429 }] }, { headers: { 'retry-after': '30' } }))
  expect(await said(start, end, stop()), 'a refusal in the answer, as AniList also words one').toEqual({ entries: [], incomplete: true, retryAt: Date.now() + 30_000 })
  expect(await scheduleReader(async () => new Response(null, { status: 503 }))(start, end, stop()), 'any other failure names no time').toStrictEqual({ entries: [], incomplete: true })
})

test('a read stopped by its share of the minute goes on after it, keeping every page it read', async () => {
  vi.useFakeTimers()
  const ask = vi.fn<FetchLike>(async (_url, init) => {
    const number = pageOf(init)
    return page([row(start + number * 60_000, number)], number < 25)
  })
  const read = scheduleReader(ask)
  const cut = await read(start, end, stop())
  expect([cut.entries.length, cut.retryAt], 'when the minute lets it go on').toEqual([20, Date.now() + 60_000])
  vi.advanceTimersByTime(60_000)
  const all = await read(start, end, stop())
  expect([all.incomplete, all.entries.map(entry => entry.episode)]).toEqual([false, Array.from({ length: 25 }, (_, index) => index + 1)])
  expect(ask).toHaveBeenCalledTimes(25)
})

test('a month read right after another stops at the share the first left, says when the minute lets it go on, and then reads on from its cut page', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(start)
  const ask = vi.fn<FetchLike>(async (_url, init) => {
    const { page: number, start: from } = JSON.parse(init?.body as string).variables as { page: number, start: number }
    return page([row((from + 1) * 1_000 + number * 60_000, number)], number < 13)
  })
  const read = scheduleReader(ask)
  const later = end + 7 * 86_400_000
  expect((await read(start, end, stop())).incomplete, 'the first month, 13 pages').toBe(false)
  vi.advanceTimersByTime(5_000)
  const cut = await read(end, later, stop())
  expect([cut.incomplete, cut.entries.length, cut.retryAt], 'the next, cut at the 20th request of the minute').toEqual([true, 7, start + 60_000])
  vi.advanceTimersByTime(cut.retryAt! - Date.now() - 1)
  expect(await read(end, later, stop()), 'a moment early: nothing asked').toEqual(cut)
  vi.advanceTimersByTime(1)
  const all = await read(end, later, stop())
  expect([all.incomplete, all.entries.map(entry => entry.episode)]).toEqual([false, Array.from({ length: 13 }, (_, index) => index + 1)])
  const pages = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, index) => from + index)
  expect(ask.mock.calls.map(([, init]) => pageOf(init)), 'each page asked once').toEqual([...pages(1, 13), ...pages(1, 7), ...pages(8, 13)])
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
