import type { AppNotification, NotificationResult } from '@fkn/lib/contract'
import type { ListedWork, StoredWork } from './new-episodes'

import { DAY_MS, isDateOnly, parseReleaseDate } from '../../utils/release-date'
import { videoKeys } from '../../utils/watch-card-data'
import { getRoutePath, Route } from '../path'
import { releasedAtOf } from './episodes'
import { isWatching, releasedOf } from './new-episodes'

export const EPISODE_CATEGORY = 'new-episodes'

type Work = ListedWork & { type?: string | null, summary: { title?: string | null } }
type Media = StoredWork & { type?: string | null }
type Schedule = Readonly<Record<string, Media | undefined>>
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
const deviceKey = async (id: string) => {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(id))
  return Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, '0')).join('')
}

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
      const result = await send({
        category: EPISODE_CATEGORY, title, text: format(alarm.episode),
        path: getRoutePath(Route.TITLE, { uri }), key,
      })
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
      for (const row of rows) {
        const title = row.summary.title?.trim()
        if (!title || !followsSeries(row)) continue
        const handles = videoKeys(row.uri).sort()
        const handle = handles.find(id => id.startsWith('anilist:')) ?? handles[0]
        if (!handle) continue
        const media = stored[row.uri]
        if (media?.type === 'MOVIE') continue
        const times = timesOf(row, media)
        // The source may already name next week's episode, or mark the series finished.
        // Only an episode we saw scheduled can be recovered from its new release count.
        const out = releasedOf(row, media, new Date(now))
        if (out && out.count > (row.summary.progress ?? 0) && !times.has(out.count)) {
          const old = pending.get(`${handle}:${out.count}`)
          if (old && old.at <= now) times.set(old.episode, old.at)
        }
        for (const [episode, at] of times) {
          // A suspended tab can wake after FKN has already forgotten the key from another tab.
          if (now - at >= DAY_MS) continue
          const id = `${handle}:${episode}`
          kept.add(id)
          const alarm = pending.get(id)
          if (at > now) {
            if (alarm?.at !== at) pending.set(id, { episode, at, sending: false, retry: 0 })
            continue
          }
          if (!alarm || alarm.sending || alarm.retry > now) continue
          if (out && out.count >= episode) {
            const uri = encodeURI(row.uri).length <= 1800 ? row.uri : handle
            sending.push(deliver(id, alarm, uri, title, now))
          }
        }
      }
      for (const id of pending.keys()) if (!kept.has(id)) pending.delete(id)
      return Promise.all(sending)
    },
  }
}
