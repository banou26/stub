import type { FetchLike } from '../../worker/backoff'

/** One public airing, with its time in milliseconds and no reference to anyone's list. */
export type Scheduled = { mediaId: number, idMal?: number, episode: number, at: number }
export type Schedule = { entries: Scheduled[], incomplete: boolean }

type Airing = { mediaId: number, media?: { idMal?: number | null } | null, episode: number, airingAt: number }
type Answer = {
  data?: { Page?: { pageInfo?: { hasNextPage?: boolean }, airingSchedules?: (Airing | null)[] } | null } | null
  errors?: { status?: number }[]
}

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
const MINUTE = 60_000
const EMPTY: Schedule = { entries: [], incomplete: true }
type Window = { start: number, end: number, until: number, entries: Scheduled[] }

/** How long AniList asks us to wait after a refusal. An absent or unreadable Retry-After costs a minute. */
const retryAt = (response: Response) => {
  const value = response.headers.get('retry-after')
  const now = Date.now()
  if (value && /^\d+$/.test(value)) return now + Number(value) * 1_000
  const date = Date.parse(value ?? '')
  return date > now ? date : now + MINUTE
}

/**
 * Reads the schedule of [start, end) one page at a time. Keeps the last four complete windows in memory for five
 * minutes, so returning to a month or looking at a week inside it costs no request. No work ids leave the device.
 * A refusal, timeout or unreadable page leaves the dates already read usable, marked incomplete and never cached.
 */
export const scheduleReader = (fetch: FetchLike) => {
  let windows: Window[] = []
  let requests: number[] = []
  let resume = 0
  return async (start: number, end: number, signal: AbortSignal): Promise<Schedule> => {
    if (signal.aborted || !(start < end)) return EMPTY
    windows = windows.filter(window => window.until > Date.now())
    const held = windows.find(window => window.start <= start && end <= window.end)
    if (held) return { entries: held.entries.filter(({ at }) => start <= at && at < end), incomplete: false }
    const entries: Scheduled[] = []
    // AniList's seconds comparisons are both strict. Include exactly midnight, even across a clock change.
    const lower = Math.floor(start / 1_000) - 1
    const upper = Math.ceil(end / 1_000)
    if (!(lower < upper && lower >= -2_147_483_648 && upper <= 2_147_483_647)) return EMPTY
    const stop = AbortSignal.any([signal, AbortSignal.timeout(30_000)])
    let incomplete = false
    for (let page = 1; page <= REQUESTS_PER_MINUTE; page++) {
      const now = Date.now()
      requests = requests.filter(at => now - at < MINUTE)
      if (stop.aborted || now < resume || requests.length >= REQUESTS_PER_MINUTE) break
      requests.push(now)
      try {
        const response = await fetch('https://graphql.anilist.co/', {
          method: 'POST',
          headers: { 'content-type': 'application/json', accept: 'application/json' },
          credentials: 'omit',
          referrerPolicy: 'no-referrer',
          body: JSON.stringify({ query: QUERY, variables: { page, start: lower, end: upper } }),
          signal: stop,
        })
        if (!response.ok) {
          if (response.status === 429) resume = retryAt(response)
          void response.body?.cancel().catch(() => {})
          break
        }
        const answer = await response.json() as Answer
        if (answer.errors?.some(error => error.status === 429)) resume = retryAt(response)
        const result = answer.data?.Page
        if (stop.aborted || !Array.isArray(result?.airingSchedules)) break
        for (const row of result.airingSchedules) {
          if (!row || !Number.isInteger(row.mediaId) || row.mediaId <= 0 || !Number.isInteger(row.episode) ||
            row.episode <= 0 || !Number.isInteger(row.airingAt)) {
            incomplete = true
            continue
          }
          const { mediaId, episode, airingAt, media } = row
          const at = airingAt * 1_000
          if (start <= at && at < end) entries.push({ mediaId, episode, at, ...media?.idMal ? { idMal: media.idMal } : {} })
        }
        const more = result.pageInfo?.hasNextPage
        if (answer.errors?.length || typeof more !== 'boolean') break
        if (!more) {
          if (!incomplete) windows = [{ start, end, entries, until: Date.now() + 5 * MINUTE }, ...windows.slice(0, 3)]
          return { entries, incomplete }
        }
        if (!result.airingSchedules.length) break
      } catch {
        break
      }
    }
    return { entries, incomplete: true }
  }
}
