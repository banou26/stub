import type { AppNotification, NotificationResult } from '@fkn/lib/contract'
import type { ListedWork, StoredWork } from './new-episodes'

import { DAY_MS, isDateOnly, parseReleaseDate } from '../../utils/release-date'
import { videoKeys } from '../../utils/watch-card-data'
import { getRoutePath, Route } from '../path'
import { releasedAtOf } from './episodes'
import { isWatching, releasedOf } from './new-episodes'

export const EPISODE_CATEGORY = 'new-episodes'

export type Work = ListedWork & { type?: string | null, summary: { title?: string | null } }
type Media = StoredWork & { type?: string | null }
export type Schedule = Readonly<Record<string, Media | undefined>>
export type Broadcasts = { handle: string, times: Map<number, number>, progress: number }
type Alarm = { at: number, episode: number, sending: boolean, retry: number }
type Send = (message: AppNotification) => Promise<NotificationResult>

export const followsSeries = (work: Work) =>
  isWatching(work) && work.type !== 'MOVIE' && work.mediaStatus !== 'CANCELLED'

// A tracker and the catalogue can split seasons differently. Keep their numbering separate.
const timesOf = (work: Work, media?: StoredWork) => {
  const times = new Map<number, number>()
  const add = (number?: number | null, date?: string | null) => {
    if (!number || !Number.isSafeInteger(number) || number <= (work.summary.progress ?? 0) || isDateOnly(date)) return
    const at = parseReleaseDate(date)?.getTime()
    if (at !== undefined) times.set(number, at)
  }
  const count = work.summary.episodeCount
  const aligned = count == null || media?.episodeCount == null || count === media.episodeCount
  const next = work.nextAiringEpisode ?? (aligned ? media?.nextAiringEpisode : undefined)
  if (next) add(next.episodeNumber, next.airingAt)
  else if (aligned && media && work.mediaStatus !== 'FINISHED') {
    for (const episode of media.episodes) add(episode.episodeNumber, releasedAtOf(episode))
  }
  return times
}

// FKN keeps this key on the device for a day to coordinate tabs. Keep titles and addresses out of it.
export const deviceKey = async (id: string) => {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(id))
  return Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, '0')).join('')
}

/** Every candidate comes from the current viewer's lists, even after a scheduled page starts cold. */
export function* episodeCandidates(
  rows: readonly Work[], stored: Schedule, now: number, broadcasts?: ReadonlyMap<string, Broadcasts>,
) {
  for (const row of rows) {
    const title = row.summary.title?.trim()
    if (!title || !followsSeries(row)) continue
    const handles = videoKeys(row.uri).sort()
    const airings = broadcasts?.get(row.uri)
    const handle = airings?.handle ?? handles.find(id => id.startsWith('anilist:')) ?? handles[0]
    if (!handle) continue
    const media = stored[row.uri]
    if (media?.type === 'MOVIE') continue
    const times = timesOf(row, media)
    // The public schedule supplies the whole run and corrects a stale next-episode time.
    for (const [episode, at] of airings?.times ?? []) {
      if (episode <= (row.summary.episodeCount ?? row.episodeCount ?? Infinity)) times.set(episode, at)
    }
    const out = releasedOf(row, media, new Date(now))
    const uri = encodeURI(row.uri).length <= 1800 ? row.uri : handle
    for (const [episode, at] of times) {
      if (airings && episode <= airings.progress) continue
      if (now - at < DAY_MS) yield { id: `${handle}:${episode}`, episode, at, uri, title, released: !!out && out.count >= episode }
    }
    // The source may already name next week's episode, or mark the season finished.
    // Only recover the new count if this episode was previously scheduled.
    if (out && out.count > (row.summary.progress ?? 0) && !times.has(out.count)) {
      yield { id: `${handle}:${out.count}`, episode: out.count, at: undefined, uri, title, released: true }
    }
  }
}

export const episodeNotice = (key: string, uri: string, title: string, text: string) => ({
  category: EPISODE_CATEGORY, title, text, path: getRoutePath(Route.TITLE, { uri }), key,
})

/**
 * Arm only releases seen in the future while permission is on. Each update comes from
 * the same list, catalogue or clock as Continue watching. Opening a new tab, adding an
 * old title or granting permission never replays the backlog.
 */
export const episodeAlerts = (send: Send, format: (episode: number) => string, stop?: () => void) => {
  const pending = new Map<string, Alarm>()
  const deliver = async (id: string, alarm: Alarm, uri: string, title: string, now: number) => {
    alarm.sending = true
    try {
      const key = await deviceKey(id)
      // An account switch, an edit to progress or a delay can withdraw an alert during the digest.
      if (pending.get(id) !== alarm) return
      const result = await send(episodeNotice(key, uri, title, format(alarm.episode)))
      if (pending.get(id) !== alarm) return
      if (result === 'off' || result === 'denied') {
        // The person can turn off the category in another tab or on a different device.
        pending.clear()
        stop?.()
      } else if (result !== 'limited') pending.delete(id)
    } catch {
      // A connection can be renewed while a notice is sent. Retrying the same key is safe.
    } finally {
      alarm.sending = false
      alarm.retry = now + 60_000
    }
  }
  return {
    clear: () => pending.clear(),
    update: (rows: readonly Work[], stored: Schedule, now: number) => {
      const kept = new Set<string>()
      const sending: Promise<void>[] = []
      for (const candidate of episodeCandidates(rows, stored, now)) {
        const { id, episode, uri, title, released } = candidate
        const alarm = pending.get(id)
        const at = candidate.at ?? alarm?.at
        if (at === undefined || now - at >= DAY_MS || (candidate.at === undefined && at > now)) continue
        kept.add(id)
        if (at > now) {
          if (alarm?.at !== at) pending.set(id, { episode, at, sending: false, retry: 0 })
        } else if (alarm && !alarm.sending && alarm.retry <= now && released) {
          sending.push(deliver(id, alarm, uri, title, now))
        }
      }
      for (const id of pending.keys()) if (!kept.has(id)) pending.delete(id)
      return Promise.all(sending)
    },
  }
}
