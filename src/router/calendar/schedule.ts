import type { FetchLike } from '../../worker/backoff'

import { browserFetch } from '../../worker/browser-fetch'

/** One public airing, with its time in milliseconds and no reference to anyone's list. */
export type Scheduled = { mediaId: number, idMal?: number, episode: number, at: number }
/**
 * `retryAt`, only when the read stopped short for AniList's refusal, for a failed request, for its share of the minute or
 * for its own 30 s, and the timer's reads of its dates have sent fewer than MOST_REQUESTS requests since anything else
 * read them: the device's time, at most an hour ahead as the read returns, from which a read of the same dates sends
 * again, from the page it stopped at. A failed request (a network error, a status neither ok nor 429) waits a minute
 * for this range's timer alone: unlike a refusal, it holds neither other dates nor a person's read of these.
 */
export type Schedule = { entries: Scheduled[], incomplete: boolean, retryAt?: number }
/** `automatic`: a timer started the read, at a retryAt, rather than a person or a view showing the dates. */
export type ReadOptions = { automatic?: boolean }

/**
 * The two clocks a reader counts in. `now`, a monotonic time in ms that a person cannot set, times the requests and every
 * wait. `wall`, the device's clock, is what a retryAt is given in, and what kept dates are also checked against.
 */
export type Clock = { now(): number, wall(): number }
// performance.now() stops while the system sleeps in Chromium, Firefox and Safari on macOS, Linux, Android and iOS, and
// runs on only on Windows (MDN's performance.now(), "Ticking during sleep"; crbug.com/1206450, bugzil.la/1709767,
// webkit.org/b/225610). MDN reads the High Resolution Time spec as asking it to run on; the spec says nothing of sleep
// (w3c/hr-time#115 is open). Both are safe here: a clock that stood still only waits longer, and what is kept is dropped
// by the device's clock, which a sleep moves on.
export const deviceClock: Clock = { now: () => performance.now(), wall: () => Date.now() }
/** When something was kept, on both clocks. */
export type Stamp = { now: number, wall: number }
export const stamp = (clock: Clock): Stamp => ({ now: clock.now(), wall: clock.wall() })
/**
 * Whether what was kept at `at` is still fresh for `ms`: both clocks have moved on less than `ms` since, and the device's
 * clock is not before it. So a clock set back, a clock set on past `ms`, and a sleep past `ms` that the monotonic clock
 * stood still in each drop it.
 */
export const fresh = (at: Stamp, ms: number, clock: Clock) => {
  const wall = clock.wall() - at.wall
  return clock.now() - at.now < ms && wall >= 0 && wall < ms
}

type Airing = { mediaId: number, media?: { idMal?: number | null } | null, episode: number, airingAt: number }
type Answer = {
  data?: { Page?: { pageInfo?: { hasNextPage?: boolean }, airingSchedules?: (Airing | null)[] } | null } | null
  errors?: { status?: number }[] | null
}
const isObject = (value: unknown): value is object => typeof value === 'object' && value !== null
const isAnswer = (value: unknown): value is Answer => isObject(value) &&
  (!('errors' in value) || value.errors == null || Array.isArray(value.errors) && value.errors.every(isObject))

// Public date bounds alone. AniList's Page has 50 entries at most. Its total and lastPage were 5000 and 100
// even for a week with 110 airings (2026-12-14), so follow hasNextPage. The id breaks ties at the page boundary.
const QUERY = `query CalendarAirings($page: Int!, $start: Int!, $end: Int!) {
  Page(page: $page, perPage: 50) {
    pageInfo { hasNextPage }
    airingSchedules(airingAt_greater: $start, airingAt_lesser: $end, sort: [TIME, ID]) {
      mediaId episode airingAt media { idMal }
    }
  }
}`

// Leave room in AniList's 30 requests a minute for the season's three pages and the rest of the site. December
// 2026 took 9 pages. A month grid can include the tail of the previous month and the start of the next one.
const REQUESTS_PER_MINUTE = 20
// The most requests, refused ones among them, the timer's reads of one range of dates send until something else reads
// it. A month is about 13 pages: this leaves room for refusals, and reads at most 80 pages with the read that showed it.
// A read cut by its own 30 s loses the request in flight, so 70 pages at 2.5 s each end short of the last one.
const MOST_REQUESTS = 60
const MINUTE = 60_000
const HOUR = 60 * MINUTE
const EMPTY: Schedule = { entries: [], incomplete: true }
type Window = { start: number, end: number, at: Stamp, entries: Scheduled[] }
/**
 * A range of dates read in part: `page`, the first page not read whole, the dates of the pages before it, and whether one
 * of their rows was unreadable. Kept `ms`, five minutes past the read, and past its retryAt.
 */
type Cut = { page: number, entries: Scheduled[], unreadable: boolean, at: Stamp, ms: number }

/**
 * How long AniList asks us to wait after a refusal, a date read on the device's clock. An absent or unreadable
 * Retry-After costs a minute. None costs more than an hour, so the timer's MOST_REQUESTS requests for a range end within
 * about 60 hours, and the timer that reads on stays far below its 2^31 - 1 ms limit.
 */
const waitOf = (response: Response, wall: number) => {
  const value = response.headers.get('retry-after')
  if (value && /^\d+$/.test(value)) return Math.min(Number(value) * 1_000, HOUR)
  const date = Date.parse(value ?? '')
  return date > wall ? Math.min(date - wall, HOUR) : MINUTE
}

/**
 * Reads the schedule of [start, end) one page at a time. Keeps the last four complete windows in memory for five
 * minutes, so returning to a month or looking at a week inside it costs no request. No work ids leave the device.
 * A refusal, failure, timeout or unreadable page leaves the dates already read usable, marked incomplete and never
 * cached; a read of the same dates within five minutes, or five minutes past its retryAt, while both clocks say it is
 * fresh, goes on from the page that was not read.
 * A row it cannot read costs that row alone: the read goes on to the last page and ends incomplete.
 */
export const scheduleReader = (fetch: FetchLike, clock: Clock = deviceClock) => {
  let windows: Window[] = []
  const cuts = new Map<string, Cut>()
  // for each range of dates, the requests the timer's reads sent since anything else read it
  const timed = new Map<string, number>()
  // on the monotonic clock: when each request of the last minute went, and when AniList lets the next one go
  let requests: number[] = []
  let resume = 0
  return async (start: number, end: number, signal: AbortSignal, { automatic = false }: ReadOptions = {}): Promise<Schedule> => {
    if (signal.aborted || !(start < end)) return EMPTY
    windows = windows.filter(window => fresh(window.at, 5 * MINUTE, clock))
    const held = windows.find(window => window.start <= start && end <= window.end)
    if (held) return { entries: held.entries.filter(({ at }) => start <= at && at < end), incomplete: false }
    // AniList's seconds comparisons are both strict. Include exactly midnight, even across a clock change.
    const lower = Math.floor(start / 1_000) - 1
    const upper = Math.ceil(end / 1_000)
    if (!(lower < upper && lower >= -2_147_483_648 && upper <= 2_147_483_647)) return EMPTY
    const range = `${start}:${end}`
    if (!automatic) timed.delete(range)
    for (const [key, cut] of cuts) if (!fresh(cut.at, cut.ms, clock)) cuts.delete(key)
    const kept = cuts.get(range)
    const entries = [...kept?.entries ?? []]
    let unreadable = kept?.unreadable ?? false
    const first = kept?.page ?? 1
    const stop = AbortSignal.any([signal, AbortSignal.timeout(30_000)])
    const spent = () => automatic && (timed.get(range) ?? 0) >= MOST_REQUESTS
    let refused = false
    let full = false
    // when a failed request (a network error, or a status neither ok nor 429) lets this read go on, as a refusal that names
    // no time: for this range alone, so a person's read of it, as Retry, asks at once
    let failed = 0
    let page = first
    // the dates of the pages read whole, which a read cut at `page` keeps
    let whole = entries.length
    for (; ; page++) {
      const now = clock.now()
      requests = requests.filter(at => now - at < MINUTE)
      refused = now < resume
      full = page >= first + REQUESTS_PER_MINUTE || requests.length >= REQUESTS_PER_MINUTE
      if (stop.aborted || refused || full || spent()) break
      requests.push(now)
      if (automatic) timed.set(range, (timed.get(range) ?? 0) + 1)
      let response: Response
      let answer: unknown
      try {
        response = await fetch('https://graphql.anilist.co/', {
          method: 'POST',
          headers: { 'content-type': 'application/json', accept: 'application/json' },
          credentials: 'omit',
          referrerPolicy: 'no-referrer',
          body: JSON.stringify({ query: QUERY, variables: { page, start: lower, end: upper } }),
          signal: stop,
        })
        if (response.ok) answer = await response.json()
      } catch (error) {
        // only the transport fails here: a body that is not JSON is the source's content, as a malformed page
        if (!stop.aborted && !(error instanceof SyntaxError)) failed = clock.now() + MINUTE
        break
      }
      if (!response.ok) {
        refused = response.status === 429
        if (refused) resume = clock.now() + waitOf(response, clock.wall())
        else failed = clock.now() + MINUTE
        void response.body?.cancel().catch(() => {})
        break
      }
      if (!isAnswer(answer)) break
      refused = Boolean(answer.errors?.some(error => error.status === 429))
      if (refused) resume = clock.now() + waitOf(response, clock.wall())
      const result = answer.data?.Page
      if (stop.aborted || !Array.isArray(result?.airingSchedules)) break
      let lost = false
      for (const row of result.airingSchedules) {
        if (!row || !Number.isInteger(row.mediaId) || row.mediaId <= 0 || !Number.isInteger(row.episode) ||
          row.episode <= 0 || !Number.isInteger(row.airingAt)) {
          lost = true
          continue
        }
        const { mediaId, episode, airingAt, media } = row
        const at = airingAt * 1_000
        if (start <= at && at < end) entries.push({ mediaId, episode, at, ...media?.idMal ? { idMal: media.idMal } : {} })
      }
      const more = result.pageInfo?.hasNextPage
      if (answer.errors?.length || typeof more !== 'boolean') break
      unreadable ||= lost
      if (!more) {
        cuts.delete(range)
        if (!unreadable) windows = [{ start, end, entries, at: stamp(clock) }, ...windows.slice(0, 3)]
        return { entries, incomplete: unreadable }
      }
      whole = entries.length
      if (!result.airingSchedules.length) break
      // a read of the same dates started while this one is in flight, as the timer's when it aborts a person's, goes on
      // from here
      cuts.set(range, { page: page + 1, entries: entries.slice(), unreadable, at: stamp(clock), ms: 5 * MINUTE })
    }
    // a read stopped by AniList's wait, by its share, by its own 30 s or by a failure goes on once all let a request go: a
    // full share is the minute's 20 requests, or this read's own, all made within its 30 s. The wait left is taken as the
    // read returns and given in the device's time, so a clock moved while a request was in flight cannot stretch it.
    const timedOut = stop.aborted && !signal.aborted
    const now = clock.now()
    const left = (refused || full || timedOut || failed > 0) && !spent()
      ? Math.min(Math.max(resume, requests.length >= REQUESTS_PER_MINUTE ? requests[0]! + MINUTE : 0, failed, now) - now, HOUR)
      : undefined
    const at = stamp(clock)
    cuts.set(range, { page, entries: entries.slice(0, whole), unreadable, at, ms: (left ?? 0) + 5 * MINUTE })
    return { entries, incomplete: true, ...left === undefined ? {} : { retryAt: at.wall + left } }
  }
}

/** Phone alerts and the calendar share AniList's request budget and partially read windows. */
export const readSchedule = scheduleReader(browserFetch)
