import type { readSchedule, Scheduled } from './schedule'

import { DAY_MS } from '../../utils/release-date'

/** A site's public broadcast schedule, independent of any viewer's list. */
export const PHONE_AIRINGS_KEY = 'stub.phone-airings'

const WINDOW = 28 * DAY_MS
// Keep an extra day so even the last call before the next refresh sees four full weeks.
const RANGE = WINDOW + DAY_MS
type Day = { start: number, entries: Scheduled[] | null }
const fresh = (day: Day | undefined, now: number) =>
  day && Number.isSafeInteger(day.start) && day.start <= now && now - day.start < DAY_MS

const positive = (value: number) => Number.isSafeInteger(value) && value > 0
const publicEntries = (entries: Scheduled[], start: number) => {
  if (!Array.isArray(entries) || entries.some(row => !row || !positive(row.mediaId) || !positive(row.episode)
    || (row.idMal !== undefined && !positive(row.idMal)) || !Number.isSafeInteger(row.at)
    || row.at < start || row.at >= start + RANGE)) return
  return entries.map(({ mediaId, idMal, episode, at }) => ({ mediaId, idMal, episode, at }))
}

/** A partial read must never replace the phone's alarms. Only a complete empty answer can clear them. */
export const phoneAirings = (read: typeof readSchedule) => {
  const refresh = async (start: number): Promise<Day> => {
    try {
      const kept: Day = JSON.parse(localStorage.getItem(PHONE_AIRINGS_KEY) ?? 'null')
      if (fresh(kept, start)) {
        const entries = kept.entries === null ? null : publicEntries(kept.entries, kept.start)
        if (entries !== undefined) return { start: kept.start, entries }
      }
    } catch {}

    // The public read belongs to the site. One viewer leaving cannot cancel another's request.
    const day: Day = { start, entries: null }
    try {
      const answer = await read(start, start + RANGE, new AbortController().signal)
      if (answer.incomplete === false) day.entries = publicEntries(answer.entries, start) ?? null
    } catch {}
    try { localStorage.setItem(PHONE_AIRINGS_KEY, JSON.stringify(day)) } catch {}
    return day
  }

  let last = Promise.resolve<Day | undefined>(undefined)
  return async (now: number, signal: AbortSignal): Promise<Scheduled[] | undefined> => {
    if (signal.aborted || !Number.isSafeInteger(now)) return
    last = last.then(async held => {
      if (signal.aborted || fresh(held, now)) return held
      const load = () => signal.aborted ? held : refresh(now)
      try {
        if (globalThis.navigator?.locks) return await navigator.locks.request(PHONE_AIRINGS_KEY, load)
      } catch {}
      return load()
    })
    const day = await last
    if (!signal.aborted) return day?.entries?.filter(row => now <= row.at && row.at < now + WINDOW)
  }
}
