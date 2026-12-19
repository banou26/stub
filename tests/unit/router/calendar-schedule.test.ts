import type { Schedule } from '../../../src/router/calendar/schedule'
import type { FetchLike } from '../../../src/worker/backoff'

import { afterEach, beforeAll, describe, expect, test, vi } from 'vite-plus/test'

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

test('a lost page keeps the earlier dates, names a retryAt a minute later as a refusal that names no time, and the next read goes on from that page', async () => {
  vi.useFakeTimers()
  const ask = vi.fn<FetchLike>(async () => page([row(end - 1_000, 12)]))
    .mockResolvedValueOnce(page([row(start)], true))
    .mockRejectedValueOnce(new TypeError('Failed to fetch'))
    .mockRejectedValueOnce(new TypeError('Failed to fetch'))
  const read = scheduleReader(ask)
  const partial = await read(start, end, stop())
  expect(partial).toEqual({ entries: [{ mediaId: 123, idMal: 88, episode: 11, at: start }], incomplete: true, retryAt: Date.now() + 60_000 })
  vi.advanceTimersByTime(1_000)
  expect(await read(start, end, stop()), 'a person\'s read within the minute, as Retry, asks at once').toEqual({ ...partial, retryAt: Date.now() + 60_000 })
  vi.advanceTimersByTime(60_000)
  expect(await read(start, end, stop(), { automatic: true }), 'the timer\'s at retryAt').toStrictEqual({ entries: [...partial.entries, { mediaId: 123, idMal: 88, episode: 12, at: end - 1_000 }], incomplete: false })
  expect(ask.mock.calls.map(([, init]) => pageOf(init)), 'the page read once is not asked again').toEqual([1, 2, 2, 2])
})

test('a page with errors is asked again rather than kept, and a cut read starts over after five minutes', async () => {
  vi.useFakeTimers()
  const broken = Response.json({ data: { Page: { pageInfo: { hasNextPage: false }, airingSchedules: [row(end - 1_000, 12)] } }, errors: [{ status: 500 }] })
  const ask = vi.fn<FetchLike>(async () => page([row(end - 1_000, 12)]))
    .mockResolvedValueOnce(page([row(start)], true))
    .mockResolvedValueOnce(broken)
    .mockResolvedValueOnce(page([row(start)], true))
    .mockResolvedValueOnce(new Response('unreadable'))
  const read = scheduleReader(ask)
  const first = { mediaId: 123, idMal: 88, episode: 11, at: start }
  expect(await read(start, end, stop()), 'the dates of the page with errors are shown').toEqual({ entries: [first, { ...first, episode: 12, at: end - 1_000 }], incomplete: true })
  expect(await read(start, end, stop()), 'but not kept for the next read').toEqual({ entries: [first, first], incomplete: true })
  expect(ask.mock.calls.map(([, init]) => pageOf(init))).toEqual([1, 2, 2, 3])
  vi.advanceTimersByTime(5 * 60_000)
  expect(await read(start, end, stop())).toEqual({ entries: [{ mediaId: 123, idMal: 88, episode: 12, at: end - 1_000 }], incomplete: false })
  expect(pageOf(ask.mock.calls.at(-1)![1])).toBe(1)
})

test('a malformed page or partial GraphQL answer is distinct from a complete, empty week', async () => {
  for (const failure of [
    new Response('unreadable'), Response.json({ data: null }),
    Response.json({ data: { Page: { airingSchedules: [] } } }),
    Response.json({ data: { Page: { pageInfo: { hasNextPage: false }, airingSchedules: [] } }, errors: [{ status: 500 }] }),
    page([null, row(start, -1), { ...row(start), airingAt: 'unknown' }]), page([], true),
    Response.json(null), Response.json({ errors: 5 }), Response.json({ errors: [null], data: null }),
  ]) {
    const read = scheduleReader(async () => failure)
    expect(await read(start, end, stop())).toEqual({ entries: [], incomplete: true })
  }
  for (const empty of [page([]), Response.json({ data: { Page: { pageInfo: { hasNextPage: false }, airingSchedules: [] } }, errors: null })]) {
    expect(await scheduleReader(async () => empty)(start, end, stop())).toEqual({ entries: [], incomplete: false })
  }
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
  // a 200 whose connection drops after half its body
  const dropped = async () => {
    let sent = false
    return new Response(new ReadableStream({ pull: controller => {
      if (sent) controller.error(new TypeError('network error'))
      else controller.enqueue(new TextEncoder().encode('{"da'))
      sent = true
    } }))
  }
  for (const failed of [async () => new Response(null, { status: 503 }), async () => new Response(null, { status: 404 }), async () => { throw new TypeError('Failed to fetch') }, dropped]) {
    expect(await scheduleReader(failed)(start, end, stop()), 'a 503, a 404, a network error or one while the body is read: a minute, as a refusal that names no time')
      .toStrictEqual({ entries: [], incomplete: true, retryAt: Date.now() + 60_000 })
  }
  const caller = new AbortController()
  const aborted = scheduleReader(async () => {
    caller.abort()
    throw new DOMException('The operation was aborted.', 'AbortError')
  })
  expect(await aborted(start, end, caller.signal), 'a read its caller stopped names no time').toStrictEqual({ entries: [], incomplete: true })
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

test('a timer\'s read started while a person\'s read of the same dates is in flight goes on from the newest page read whole', async () => {
  const answers: ((response: Response) => void)[] = []
  const read = scheduleReader((_url, init) => new Promise((resolve, reject) => {
    answers.push(resolve)
    init?.signal?.addEventListener('abort', () => reject(init.signal!.reason), { once: true })
  }))
  const asked = (count: number) => vi.waitFor(() => expect(answers).toHaveLength(count))
  const person = new AbortController()
  void read(start, end, person.signal)
  await asked(1)
  answers[0]!(page([row(start + 60_000, 1)], true))
  await asked(2)
  answers[1]!(page([row(start + 120_000, 2)], true))
  await asked(3)
  // useAirings aborts the person's read as its timer starts its own
  person.abort()
  const timer = read(start, end, stop(), { automatic: true })
  await asked(4)
  answers[3]!(page([row(start + 180_000, 3)]))
  expect(await timer).toEqual({ entries: [1, 2, 3].map(episode => ({ mediaId: 123, idMal: 88, episode, at: start + episode * 60_000 })), incomplete: false })
})

const HOUR = 3_600_000

/**
 * Reads [from, to) as useAirings does for an hour: shown once, then again by the timer at retryAt, at least a second
 * later, until a read names no retryAt. Each page takes 400 ms, on both clocks. Returns the last answer, and each page
 * asked with its time.
 */
const driven = async (answer: (page: number, from: number) => Response) => {
  const asked: { page: number, from: number, at: number }[] = []
  const read = scheduleReader(async (_url, init) => {
    const { page: number, start: from } = JSON.parse(init?.body as string).variables as { page: number, start: number }
    asked.push({ page: number, from: (from + 1) * 1_000, at: Date.now() })
    vi.advanceTimersByTime(400)
    return answer(number, (from + 1) * 1_000)
  })
  const hour = Date.now() + HOUR
  const drive = async (from: number, to: number) => {
    let last = await read(from, to, stop())
    while (last.retryAt !== undefined && Date.now() < hour) {
      vi.advanceTimersByTime(Math.max(last.retryAt - Date.now(), 1_000))
      last = await read(from, to, stop(), { automatic: true })
    }
    return last
  }
  const mostInAMinute = () => Math.max(0, ...asked.map(({ at }) => asked.filter(other => at <= other.at && other.at < at + 60_000).length))
  return { drive, asked, mostInAMinute }
}

test('dates that AniList answers with more pages forever are read on by the timer for 60 requests at most, then wait for a person', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(start)
  const { drive, asked, mostInAMinute } = await driven(number => page([row(start + number * 1_000, number)], true))
  const last = await drive(start, end)
  expect([asked.length, last.incomplete, last.retryAt], 'in an hour: the 20 of the read that showed them, then the timer\'s 60').toEqual([80, true, undefined])
  expect(mostInAMinute(), 'never more than 20 in a minute').toBe(20)
  expect(asked.map(({ page }) => page), 'each page once').toEqual(Array.from({ length: 80 }, (_, index) => index + 1))
})

test('two months of 13 pages read one right after the other are both read whole by themselves, each page once', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(start)
  const { drive, asked, mostInAMinute } = await driven((number, from) => page([row(from + number * 60_000, number)], number < 13))
  const later = end + 7 * 86_400_000
  const months = [await drive(start, end), await drive(end, later)]
  const thirteen = Array.from({ length: 13 }, (_, index) => index + 1)
  expect(months.map(month => [month.incomplete, month.retryAt, month.entries.map(entry => entry.episode)])).toEqual([[false, undefined, thirteen], [false, undefined, thirteen]])
  expect([start, end].map(from => asked.filter(each => each.from === from).map(each => each.page))).toEqual([thirteen, thirteen])
  expect(mostInAMinute()).toBe(20)
})

test('a month with an unreadable row, stopped by its share right after another, reads on by itself to its last page, each page once', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(start)
  const later = end + 7 * 86_400_000
  const { drive, asked } = await driven((number, from) =>
    page([row(from + number * 60_000, from === end && number === 2 ? 0 : number)], number < 13))
  expect((await drive(start, end)).incomplete).toBe(false)
  const month = await drive(end, later)
  const thirteen = Array.from({ length: 13 }, (_, index) => index + 1)
  expect([month.incomplete, month.retryAt, month.entries.map(entry => entry.episode)], 'every row but the unreadable one, still incomplete')
    .toEqual([true, undefined, thirteen.filter(number => number !== 2)])
  expect(asked.filter(each => each.from === end).map(each => each.page), 'pages 1 to 7, the share the first month left, then 8 to 13').toEqual(thirteen)
  expect((await drive(end, later)).entries, 'never kept as whole: shown again, it is read again').toHaveLength(12)
  expect(asked.filter(each => each.from === end)).toHaveLength(26)
})

test('dates AniList fails every time are asked again a minute after each failure, by the timer 60 times at most, and at once by a person', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(start)
  const asked: number[] = []
  const read = scheduleReader(async () => {
    asked.push(Date.now())
    vi.advanceTimersByTime(400)
    return new Response(null, { status: 503 })
  })
  let last = await read(start, end, stop())
  const waits: number[] = []
  while (last.retryAt !== undefined && waits.length < 100) {
    waits.push(last.retryAt - Date.now())
    vi.advanceTimersByTime(last.retryAt - Date.now())
    last = await read(start, end, stop(), { automatic: true })
  }
  expect([asked.length, waits.length, new Set(waits)], 'the person\'s request and the timer\'s 60, each a minute after the last failed').toEqual([61, 60, new Set([60_000])])
  expect(last).toStrictEqual({ entries: [], incomplete: true })
  expect(await read(start, end, stop()), 'a person reading them again asks at once').toStrictEqual({ entries: [], incomplete: true, retryAt: Date.now() + 60_000 })
  expect(asked).toHaveLength(62)
})

/** A reader on clocks the test moves: `mono` stands for performance.now(), `wall` for the device's clock. */
const clocked = (fetch: FetchLike) => {
  const clock = { mono: 0, wall: start }
  return { clock, read: scheduleReader(fetch, { now: () => clock.mono, wall: () => clock.wall }) }
}
// how far each clock moved between two reads, and whether what the first read kept is still fresh
const moved: [string, number, number, boolean][] = [
  ['2 s on both clocks', 2_000, 2_000, true],
  ['the clock set on 61 s', 2_000, 61_000, true],
  ['the clock set back 1 s', 2_000, -1_000, false],
  ['the clock set back 1 s, 5 s after', 5_000, 4_000, true],
  ['the clock set on 2 h', 2_000, 2 * 3_600_000, false],
  ['ten real days after the clock went back 30 days', 10 * 86_400_000, -20 * 86_400_000, false],
  ['six minutes on, with the clock set back six minutes', 360_000, 0, false],
  ['a sleep of ten minutes the monotonic clock stood still in', 2_000, 600_000, false],
]

test('a cut read is kept only while both clocks say it is fresh, and is read again from page 1 once they do not', async () => {
  for (const [said, mono, wall, fresh] of moved) {
    let refuse = true
    const ask = vi.fn<FetchLike>(async (_url, init) => refuse && pageOf(init) === 2
      ? new Response(null, { status: 429, headers: { 'retry-after': '1' } })
      : page([row(start + pageOf(init) * 60_000, pageOf(init))], pageOf(init) < 2))
    const { clock, read } = clocked(ask)
    expect((await read(start, end, stop())).retryAt, said).toBe(start + 1_000)
    refuse = false
    clock.mono += mono
    clock.wall += wall
    const again = await read(start, end, stop())
    expect([ask.mock.calls.slice(2).map(([, init]) => pageOf(init)), again.incomplete], said).toEqual([fresh ? [2] : [1, 2], false])
  }
})

test('a whole window is kept only while both clocks say it is fresh', async () => {
  for (const [said, mono, wall, fresh] of moved) {
    const ask = vi.fn<FetchLike>(async () => page([row(start)]))
    const { clock, read } = clocked(ask)
    await read(start, end, stop())
    clock.mono += mono
    clock.wall += wall
    expect(await read(start, end, stop()), said).toEqual({ entries: [{ mediaId: 123, idMal: 88, episode: 11, at: start }], incomplete: false })
    expect(ask, said).toHaveBeenCalledTimes(fresh ? 1 : 2)
  }
})

test('a retryAt is the device\'s time as the read returns and the wait left, whatever the clock did while the request was in flight', async () => {
  for (const by of [-30 * 86_400_000, -2 * 3_600_000, -1_000, 1_000, 2 * 3_600_000]) {
    const { clock, read } = clocked(async () => {
      clock.mono += 400
      clock.wall += 400 + by
      return new Response(null, { status: 429, headers: { 'retry-after': '60' } })
    })
    expect((await read(start, end, stop())).retryAt, `the clock set by ${by} ms`).toBe(clock.wall + 60_000)
  }
})

// THE CONTRACT, over a table of fake AniLists. In each run a person shows a range of dates, and the range is then read
// again as useAirings reads it: by its timer, at retryAt and at least a second later, marked automatic, and at once when
// the delay overflows a timer. Each page takes 400 ms unless said, and the reader's 30 s timeout runs on the same fake
// clock. A run ends once no read is due, or after 3000 reads or ten fake days. Every line of the contract that applies
// to a row is a test of its own, so a failure names the behaviour and the line it broke. The reader's monotonic clock is
// real time while the page runs, and C1 counts in it; the device's clock is what a row sets.

const DAY = 86_400_000
const WEEK = 7 * DAY
const MOST_REQUESTS = 60

type Behaviour = {
  name: string
  /** The pages each range of dates holds, one airing on each. Infinity: AniList always says there is one more. */
  pages: number
  /** The Retry-After AniList refuses the nth request of the run with, which asks for `page`, or undefined to answer it. */
  refuses?: (page: number, n: number) => string | undefined
  /** The status the nth request fails with, or 'throw' for a network error, or undefined to answer it. */
  fails?: (page: number, n: number) => number | 'throw' | undefined
  /** The page of range 0 or 1 whose row cannot be read. */
  unreadable?: { range: number, page: number }
  /**
   * A person shows a second range once the first stops ('after'), or `at` ms after the first and then every `every` ms,
   * for a day or until `until` ms after the first.
   */
  second?: 'after' | { at: number, every?: number, until?: number }
  /** A person presses Retry at once where a range stops short with no retryAt, once for each range. */
  press?: true
  /** C4 applies: AniList answers every page in the end. */
  honest?: true
  /** How long each page takes, 400 ms unless said. The reader's own 30 s timeout runs on the same fake clock. */
  slow?: number
  /** How long a laptop sleeps past each timer's time before the timer's read. */
  sleeps?: number
  /** The monotonic clock stands still while the laptop sleeps, as it does outside Windows. */
  stands?: true
  /**
   * The device's clock is set `by` ms on, back when negative, once `at` real ms have passed, for each move in turn. Timers
   * keep their real time.
   */
  clock?: { at: number, by: number } | { at: number, by: number }[]
  /** The device's clock is set `by` ms on while the nth request of the run is in flight. */
  inFlight?: { request: number, by: number }
}

const always = <T>(wait: T) => () => wait
const everyTime = (k: number, wait: string) => (page: number) => page === k ? wait : undefined
const once = <T>(k: number, wait: T) => {
  let done = false
  return (page: number) => {
    if (page !== k || done) return undefined
    done = true
    return wait
  }
}

// the device's clock set on or back by these, written as a row's name says them
const MOVES = [[1_000, '1 s'], [59_000, '59 s'], [61_000, '61 s'], [2 * HOUR, '2 h'], [2 * DAY, '2 days'], [30 * DAY, '30 days']] as const
const set = (by: number, said: string) => `${by < 0 ? 'back' : 'on'} ${said}`

const behaviours: Behaviour[] = [
  { name: 'always one more page', pages: Infinity, press: true },
  ...['0', '60', '299', '300', '600', '3600', '2592000', 'soon (unreadable)'].map(wait => ({
    name: `refuses always, Retry-After ${wait}`, pages: 13, refuses: always(wait.split(' ')[0]!), press: true as const,
  })),
  { name: 'refuses always, Retry-After of 400 digits', pages: 13, refuses: always('9'.repeat(400)), press: true },
  { name: 'refuses always, Retry-After the last day of 9999', pages: 13, refuses: always('Fri, 31 Dec 9999 23:59:59 GMT'), press: true },
  { name: 'refuses page 13 once, Retry-After 600', pages: 13, refuses: once(13, '600'), honest: true },
  { name: 'refuses page 2 once, Retry-After 3600', pages: 13, refuses: once(2, '3600'), honest: true },
  { name: 'refuses page 13 every time, Retry-After 600', pages: 13, refuses: everyTime(13, '600'), press: true },
  { name: 'refuses page 20 every time, Retry-After 300', pages: 30, refuses: everyTime(20, '300'), press: true },
  { name: 'refuses one request in four, Retry-After 60', pages: 13, refuses: (_page, n) => n % 4 === 0 ? '60' : undefined, honest: true },
  { name: 'an unreadable row on page 2', pages: 13, unreadable: { range: 0, page: 2 }, honest: true },
  { name: 'two ranges of 13 pages, one right after the other', pages: 13, second: 'after', honest: true },
  { name: 'two ranges of 13 pages, one right after the other, the second with an unreadable row on page 2', pages: 13, second: 'after', unreadable: { range: 1, page: 2 }, honest: true },
  { name: 'one range of 70 pages', pages: 70, honest: true },
  { name: 'a second range shown while the first waits on a refusal of page 2, Retry-After 600', pages: 13, refuses: once(2, '600'), second: { at: 60_000 }, honest: true },
  { name: 'refuses page 20 once, Retry-After 5, the minute full, and a second range shown during the wait', pages: 30, refuses: once(20, '5'), second: { at: 9_000 }, honest: true },
  { name: 'always one more page, while a person shows a second range every ten minutes for a day', pages: Infinity, second: { at: 60_000, every: 600_000 } },
  { name: 'always one more page, refuses one request in seven, Retry-After 1', pages: Infinity, refuses: (_page, n) => n % 7 === 0 ? '1' : undefined, press: true },
  { name: 'refuses always, Retry-After 60, and the laptop sleeps 6 minutes before each timer read', pages: 13, refuses: always('60'), sleeps: 360_000, press: true },
  { name: 'a slow source, 2.4 s a page', pages: 13, slow: 2_400, honest: true },
  { name: 'one range of 70 pages at 2 s a page', pages: 70, slow: 2_000, honest: true },
  { name: 'refuses page 3 once, Retry-After 60, and the clock goes back 30 days 5 s in', pages: 13, refuses: once(3, '60'), clock: { at: 5_000, by: -30 * DAY }, honest: true },
  { name: 'refuses page 3 once, Retry-After 60, and the clock goes back 2 days 5 s in', pages: 13, refuses: once(3, '60'), clock: { at: 5_000, by: -2 * DAY }, honest: true },
  { name: 'one range of 30 pages, the clock going back 30 days once the minute is full', pages: 30, clock: { at: 9_000, by: -30 * DAY }, honest: true },
  { name: 'one range of 30 pages, the clock going back 1 s 2 s after the minute is full', pages: 30, clock: { at: 10_000, by: -1_000 }, honest: true },
  { name: 'refuses always, Retry-After 3600, and the clock goes back 30 days 5 s in', pages: 13, refuses: always('3600'), clock: { at: 5_000, by: -30 * DAY }, press: true },
  { name: 'a 503 on page 5 once', pages: 13, fails: once(5, 503), honest: true },
  { name: 'a network error on page 5 once', pages: 13, fails: once(5, 'throw' as const), honest: true },
  { name: 'a 404 on page 5 once', pages: 13, fails: once(5, 404), honest: true },
  { name: 'a 503 every time', pages: 13, fails: always(503), press: true },
  { name: 'a network error every time', pages: 13, fails: always('throw' as const), press: true },
  { name: 'a 503 for one request in three', pages: 13, fails: (_page, n) => n % 3 === 0 ? 503 : undefined, honest: true },
  { name: 'an unreadable row on page 2 and a 503 on page 3 once', pages: 13, unreadable: { range: 0, page: 2 }, fails: once(3, 503), honest: true },
  { name: 'one range of 30 pages and a 503 on page 25 once, during the timer\'s read', pages: 30, fails: once(25, 503), honest: true },
  { name: 'one range of 30 pages, a 503 on page 10 once, and a second range shown 1 s after the read it cut returns', pages: 30, fails: once(10, 503), second: { at: 5_000 }, honest: true },
  { name: 'refuses page 3 once, Retry-After 60, then a network error on page 4 once', pages: 13, refuses: once(3, '60'), fails: once(4, 'throw' as const), honest: true },
  { name: 'two ranges of 13 pages, one right after the other, the second with a 503 on page 4 once', pages: 13, second: 'after', fails: (() => {
    const fourth = once(4, 503)
    return (page: number, n: number) => n > 13 ? fourth(page) : undefined
  })(), honest: true },
  ...MOVES.flatMap(([by, said]) => [-by, by].map(by => ({
    name: `refuses page 20 once, Retry-After 60, the clock set ${set(by, said)} while that request is in flight`,
    pages: 30, refuses: once(20, '60'), inFlight: { request: 20, by }, honest: true as const,
  }))),
  ...[-2 * HOUR, -30 * DAY, 2 * HOUR].map(by => ({
    name: `a slow source, 2.4 s a page, the clock set ${set(by, by === -30 * DAY ? '30 days' : '2 h')} while the request its own 30 s cut is in flight`,
    pages: 13, slow: 2_400, inFlight: { request: 13, by }, honest: true as const,
  })),
  ...MOVES.map(([by, said]) => ({
    name: `two ranges of 20 pages, the clock set back ${said} once the first fills the minute and on again 11 s later, the second shown between and after`,
    pages: 20, clock: [{ at: 9_000, by: -by }, { at: 20_000, by }], second: { at: 10_000, every: 11_000, until: 22_000 }, honest: true as const,
  })),
  ...MOVES.flatMap(([by, said]) => [-by, by].map(by => ({
    name: `two ranges of 20 pages, the clock set ${set(by, said)} once the first fills the minute, the second shown 1 s later`,
    pages: 20, clock: { at: 9_000, by }, second: { at: 10_000 }, honest: true as const,
  }))),
  { name: 'refuses always, Retry-After 60, and the laptop sleeps 6 minutes before each timer read, the monotonic clock standing still', pages: 13, refuses: always('60'), sleeps: 360_000, stands: true, press: true },
  { name: 'refuses page 3 once, Retry-After 60, and the laptop sleeps 4 minutes before each timer read, the monotonic clock standing still', pages: 13, refuses: once(3, '60'), sleeps: 240_000, stands: true, honest: true },
  { name: 'one range of 70 pages, the laptop sleeping 4 minutes before each timer read, the monotonic clock standing still', pages: 70, sleeps: 240_000, stands: true, honest: true },
]

type Asked = { range: number, page: number, at: number, automatic: boolean, answered: boolean }
type Read = { range: number, at: number, automatic: boolean, sent: number, answer: Schedule, ahead?: number, done: number }

const simulate = async (behaviour: Behaviour) => {
  vi.useFakeTimers()
  vi.setSystemTime(start)
  const ranges = [[start, start + WEEK], [start + WEEK, start + 2 * WEEK]] as const
  const asked: Asked[] = []
  let automatic = false
  // how far the clock was set on, so that Date.now() - moved is the real time, and how long the monotonic clock stood
  // still, so that Date.now() - moved - stood is the monotonic time every check counts in
  let moved = 0
  let stood = 0
  // the device's time as the reader last kept something of each range, and the index in `asked` of the first request
  // after each clock move that leaves nothing it kept of a range fresh: a clock set back further than the time since it
  // kept it, or set on past the longest anything is kept (an hour's wait and five minutes). The range of a read in
  // flight is kept again as that read returns.
  const kept = [-Infinity, -Infinity]
  const drops: { index: number, range: number }[] = []
  const drop = (index: number, at: number, by: number, busy?: number) => {
    for (const range of [0, 1]) {
      if (range !== busy && (by < 0 ? at - kept[range]! < -by : by > HOUR + 5 * 60_000)) drops.push({ index, range })
    }
  }
  // the reader's own timeout, on the fake clock: reads come one at a time, so the last one made is the read's
  let timeout = { at: Infinity, controller: new AbortController() }
  const timeouts = vi.spyOn(AbortSignal, 'timeout').mockImplementation(ms => {
    timeout = { at: Date.now() + ms, controller: new AbortController() }
    return timeout.controller.signal
  })
  const read = scheduleReader(async (_url, init) => {
    const { page: number, start: lower } = JSON.parse(init?.body as string).variables as { page: number, start: number }
    const from = (lower + 1) * 1_000
    const range = ranges.findIndex(([at]) => at === from)
    const wait = behaviour.refuses?.(number, asked.length + 1)
    const failure = behaviour.fails?.(number, asked.length + 1)
    const request = { range, page: number, at: Date.now() - moved - stood, automatic, answered: false }
    asked.push(request)
    const done = Date.now() + (behaviour.slow ?? 400)
    const inFlight = () => {
      if (behaviour.inFlight?.request !== asked.length) return
      const { by } = behaviour.inFlight
      drop(asked.length - 1, Date.now(), by, range)
      vi.setSystemTime(Date.now() + by)
      moved += by
      timeout.at += by
      for (const each of due) each.at += by
    }
    if (done >= timeout.at) {
      vi.setSystemTime(timeout.at)
      inFlight()
      timeout.controller.abort(new DOMException('The operation timed out.', 'TimeoutError'))
      throw init?.signal?.reason
    }
    vi.setSystemTime(done)
    inFlight()
    request.answered = wait === undefined && failure === undefined
    if (wait !== undefined) return new Response(null, { status: 429, headers: { 'retry-after': wait } })
    if (failure === 'throw') throw new TypeError('Failed to fetch')
    if (failure !== undefined) return new Response(null, { status: failure })
    const lost = behaviour.unreadable?.range === range && behaviour.unreadable.page === number
    return page([row(from + number * 60_000, lost ? 0 : number)], number < behaviour.pages)
  }, { now: () => Date.now() - moved - stood, wall: () => Date.now() })
  const reads: Read[] = []
  let due = [{ at: start, range: 0, automatic: false }]
  const { second } = behaviour
  if (typeof second === 'object') {
    for (let at = start + second.at; at < start + (second.until ?? DAY); at += second.every ?? DAY) due.push({ at, range: 1, automatic: false })
  }
  const pressed = new Set<number>()
  const moves = [behaviour.clock ?? []].flat()
  while (due.length && reads.length < 3_000 && Date.now() - moved < start + 10 * DAY) {
    due.sort((a, b) => a.at - b.at)
    const next = due.shift()!
    // a person showing a range again replaces its timer, as useAirings does
    if (!next.automatic) due = due.filter(each => each.range !== next.range || !each.automatic)
    while (moves.length && next.at - moved - start >= moves[0]!.at) {
      const { at, by } = moves.shift()!
      const was = Math.max(Date.now(), start + moved + at)
      drop(asked.length, was, by)
      vi.setSystemTime(was + by)
      moved += by
      for (const each of [next, ...due]) each.at += by
    }
    const sleep = next.automatic ? behaviour.sleeps ?? 0 : 0
    vi.setSystemTime(Math.max(Date.now(), next.at) + sleep)
    if (behaviour.stands) stood += sleep
    automatic = next.automatic
    const at = Date.now() - moved
    const before = asked.length
    const answer = await read(...ranges[next.range]!, stop(), next.automatic ? { automatic: true } : undefined)
    // every read keeps its range as it returns, but one a whole window it held answered
    if (answer.incomplete || asked.length > before) kept[next.range] = Date.now()
    reads.push({ ...next, at, sent: asked.length - before, answer, ahead: answer.retryAt === undefined ? undefined : answer.retryAt - Date.now(), done: Date.now() - moved })
    if (answer.retryAt !== undefined) {
      // a timer's delay past 2^31 - 1 ms overflows: browsers run it at once, Node in 1 ms
      const delay = Math.max(answer.retryAt - Date.now(), 1_000)
      due.push({ at: Date.now() + (delay > 2 ** 31 - 1 ? 1 : delay), range: next.range, automatic: true })
    } else if (next.range === 0 && second === 'after' && !reads.some(each => each.range === 1)) {
      due.push({ at: Date.now() + 5_000, range: 1, automatic: false })
    } else if (behaviour.press && answer.incomplete && !pressed.has(next.range)) {
      pressed.add(next.range)
      due.push({ at: Date.now(), range: next.range, automatic: false })
    }
  }
  vi.useRealTimers()
  timeouts.mockRestore()
  return { asked, reads, ended: due.length === 0, drops }
}

type Run = Awaited<ReturnType<typeof simulate>>

/** The numbers a failure shows: requests on the first day and in all, and how often page 1 of the first range was asked. */
const numbers = ({ asked }: Run) => `${asked.filter(({ at }) => at < start + DAY).length} requests on the first day, ` +
  `${asked.length} in all, page 1 of the first range asked ${asked.filter(each => each.range === 0 && each.page === 1).length} times`

/** For each range, the most requests the timer's reads sent between two reads of it by a person. */
const timedRequests = ({ reads }: Run) => [0, 1].map(range => {
  let most = 0
  let count = 0
  for (const read of reads.filter(each => each.range === range)) {
    count = read.automatic ? count + read.sent : 0
    most = Math.max(most, count)
  }
  return most
})

/**
 * Each request a timer's read sent for a page AniList had answered since a person's read last asked page 1, or since a
 * clock move left nothing the reader kept fresh: what it kept is fresh only while both clocks say so.
 */
const askedAgain = ({ asked, drops }: Run) => {
  const held = new Set<string>()
  const again: string[] = []
  const forget = (range: number) => { for (const key of held) if (key.startsWith(`${range}:`)) held.delete(key) }
  for (const [index, { range, page, automatic, answered }] of asked.entries()) {
    for (const drop of drops) if (drop.index === index) forget(drop.range)
    if (!automatic && page === 1) forget(range)
    if (automatic && held.has(`${range}:${page}`)) again.push(`range ${range} page ${page}`)
    if (answered) held.add(`${range}:${page}`)
  }
  return again
}

describe.each(behaviours)('AniList $name', behaviour => {
  let run: Run
  beforeAll(async () => { run = await simulate(behaviour) })

  test('C1: one reader never sends more than 20 requests in any 60 s', () => {
    const most = Math.max(0, ...run.asked.map(({ at }) => run.asked.filter(other => at <= other.at && other.at < at + 60_000).length))
    expect(most, numbers(run)).toBeLessThanOrEqual(20)
  })

  test(`C2: the timer's reads of one range send at most ${MOST_REQUESTS} requests until a person reads it, then name no retryAt`, () => {
    expect(timedRequests(run).every(most => most <= MOST_REQUESTS), `the timer's requests of each range: ${timedRequests(run).join(' and ')}; ${numbers(run)}`).toBe(true)
    expect(run.ended, `the reading stops by itself, whatever the wait: ${numbers(run)}`).toBe(true)
  })

  test('C3: by itself the reader asks no page it holds again, and holds it past its own retryAt', () => {
    const again = askedAgain(run)
    expect(again.slice(0, 3), `${again.length} pages asked again; ${numbers(run)}`).toEqual([])
  })

  if (behaviour.honest) {
    test('C4: every readable row of every page is in the last answer of each range, with nobody pressing anything', () => {
      const shown = behaviour.second ? [0, 1] : [0]
      const last = shown.map(range => {
        const { entries, incomplete, retryAt } = run.reads.filter(read => read.range === range).at(-1)!.answer
        return { range, episodes: entries.map(entry => entry.episode), incomplete, retryAt }
      })
      const whole = shown.map(range => ({
        range,
        episodes: Array.from({ length: behaviour.pages }, (_, index) => index + 1)
          .filter(page => !(behaviour.unreadable?.range === range && behaviour.unreadable.page === page)),
        incomplete: behaviour.unreadable?.range === range,
        retryAt: undefined,
      }))
      expect(last, numbers(run)).toEqual(whole)
    })
  }

  test('a retryAt is at most an hour ahead, as Schedule says, even after the clock is set back', () => {
    const far = run.reads.filter(read => read.ahead! > HOUR).map(read => `range ${read.range} at ${(read.at - start) / 1_000} s: ${read.ahead! / 1_000} s ahead`)
    expect(far.slice(0, 3), `${far.length} reads; ${numbers(run)}`).toEqual([])
  })

  test('C5: a read a person starts sends requests now, or names a retryAt after which the next read sends some', () => {
    const stranded = run.reads.flatMap((read, index) => {
      if (read.automatic || read.sent > 0 || !read.answer.incomplete) return []
      // the next read of the range after its retryAt, or one before it that sends some
      const next = run.reads.slice(index + 1).find(each => each.range === read.range && (each.sent > 0 || each.at >= read.done + (read.ahead ?? 0)))
      return read.answer.retryAt !== undefined && next && next.sent > 0 ? [] : [`range ${read.range} at ${(read.at - start) / 1_000} s`]
    })
    expect(stranded, numbers(run)).toEqual([])
  })
})
