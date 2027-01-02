import type { NotificationState, PlannedNotification } from '@fkn/lib/contract'
import type { Scheduled } from '../calendar/schedule'
import type { Broadcasts, Schedule, Work } from './episode-alerts'

import { site, siteAsks } from '../../site'
import { DAY_MS } from '../../utils/release-date'
import { videoKeys } from '../../utils/watch-card-data'
import { isAnime } from '../../widget-calendar/listed-data'
import { bookCategoryOf } from '../../worker/graph/plugins/origins'
import { phoneAirings } from '../calendar/phone-airings'
import { readSchedule } from '../calendar/schedule'
import { getRoutePath, Route } from '../path'
import { deviceKey, episodeCandidates, EPISODE_CATEGORY, followsSeries } from './episode-alerts'

const airings = phoneAirings(readSchedule)

// Anime, like its calendar, needs an anime handle or format. A recent live-action
// show can have no type, and its off-site lookup would hold back the whole list.
export const phoneSeries = (row: Work) => {
  if (!followsSeries(row) || bookCategoryOf(row.type)) return false
  if (site === 'stub') return true
  return isAnime(row.uri, row.type) ? site === 'anime' : site === 'series'
}

const publicId = (row: Work) => {
  const ids = videoKeys(row.uri)
  return ids.find(id => /^anilist:[1-9]\d*$/.test(id)) ?? ids.find(id => /^mal:[1-9]\d*$/.test(id))
}

const broadcastsOf = (watching: readonly Work[], entries: Scheduled[]) => {
  const byId = new Map<string, Broadcasts>()
  for (const { mediaId, idMal, episode, at } of entries) {
    const handle = `anilist:${mediaId}`
    const run = byId.get(handle) ?? { handle, times: new Map<number, number>(), progress: 0 }
    run.times.set(episode, at)
    byId.set(handle, run)
    if (idMal) byId.set(`mal:${idMal}`, run)
  }
  // The public schedule can join list entries the offline catalogue has not paired yet.
  const result = new Map<string, Broadcasts>()
  for (const row of watching) {
    const run = byId.get(publicId(row) ?? '')
    if (!run) continue
    run.progress = Math.max(run.progress, row.summary.progress ?? 0)
    result.set(row.uri, run)
  }
  return result
}

/** The phone replaces the whole category at once. A failed or interrupted read leaves its previous list alone. */
export const phoneAlerts = ({ schedule, format, currentDevice, stop, read = airings }: {
  schedule: (category: string, list: PlannedNotification[]) => Promise<NotificationState>
  format: (episode: number) => string
  currentDevice: (signal: AbortSignal) => Promise<string | undefined>
  stop: () => void
  read?: typeof airings
}) => {
  let pending: AbortController | undefined
  let sent: string | undefined
  let generation = 0
  let writer = Promise.resolve()
  const cancel = () => pending?.abort()
  const clear = () => {
    cancel()
    generation++
    sent = undefined
  }
  const update = async (rows: readonly Work[], stored: Schedule, device: string, disabled: readonly string[]) => {
    cancel()
    pending = new AbortController()
    const { signal } = pending
    const watching = rows.filter(row => {
      const media = stored[row.uri]
      return followsSeries(row) && row.summary.title?.trim() && !bookCategoryOf(row.type)
        && row.mediaStatus !== 'FINISHED' && media?.type !== 'MOVIE' && !bookCategoryOf(media?.type)
        && media?.status !== 'CANCELLED'
    })
    const now = Date.now()
    const anime = siteAsks('anilist') && !disabled.includes('anilist') && watching.some(publicId)
    const entries = anime ? await read(now, signal) : []
    if (!entries || signal.aborted) return

    const upcoming = new Map<string, { at: number, episode: number, title: string, uri: string }>()
    const broadcasts = entries.length ? broadcastsOf(watching, entries) : undefined
    for (const { id, at, episode, title, uri } of episodeCandidates(watching, stored, now, broadcasts)) {
      if (at === undefined || at <= now || at >= now + 28 * DAY_MS) continue
      if (at < (upcoming.get(id)?.at ?? Infinity)) upcoming.set(id, { at, episode, title, uri })
    }
    const list = [...upcoming].sort(([a, x], [b, y]) => x.at - y.at || a.localeCompare(b))
    const signature = JSON.stringify([device, list])
    // Serialize calls already handed to FKN. An older replacement may still succeed after a new list arrives.
    writer = writer.then(async () => {
      if (signal.aborted || signature === sent) return
      const notices = await Promise.all(list.map(async ([id, { at, episode, title, uri }]) => ({
        at, title, text: format(episode), key: await deviceKey(id), path: getRoutePath(Route.TITLE, { uri }),
      })))
      if (signal.aborted || device !== await currentDevice(signal) || signal.aborted) return
      const owner = generation
      sent = undefined
      const state = await schedule(EPISODE_CATEGORY, notices)
      if (owner !== generation) return
      if (state === 'on') sent = signature
      else if (!signal.aborted) stop()
    }).catch(() => {})
    await writer
  }
  return { cancel, clear, update: (...args: Parameters<typeof update>) => update(...args).catch(() => {}) }
}
