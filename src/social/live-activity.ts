import type { LiveActivity, LiveActivityAnswer, LiveActivityState } from '@banou/social'

import { getRoutePath, Route } from '../router/path'
import { asAggregatedUri, isAggregatedUri } from '../utils/uri'
import { httpsLink, subjectOf } from './activity'

/** Stub's registered Discord Developer Portal Application ID (APP-1361 / APP-1371). */
export const STUB_DISCORD_APPLICATION_ID = '1580328645589864680'

/** How long a live playback entry stays active without a heartbeat refresh. */
export const LIVE_ACTIVITY_TTL_MS = 90_000
/** Interval between keepalive refreshes while video is actively playing. */
export const LIVE_ACTIVITY_HEARTBEAT_MS = 45_000
/** Short TTL when paused so Discord clears stale presence automatically without polling. */
export const PAUSED_ACTIVITY_TTL_MS = 120_000
/** Playback time jump past which a new `setActivity` update is emitted immediately for seeks. */
export const SEEK_DRIFT_S = 3

const MAX_LIVE_TEXT = 128
const MAX_LIVE_FIELD_URL = 256
const MAX_ENTRY_LINK = 300
const MAX_LIVE_URL = 512
const MAX_BUTTON_LABEL = 32
const LONE_SURROGATE = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g
// Social's checkText rejects C0/C1 controls, DEL, and Unicode bidi isolates/embeddings (e.g. from entryLabelParts)
const FORBIDDEN_TEXT = /[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g

/** Metadata describing the work and episode being watched. */
export type WatchingMeta = {
  uri?: string | null
  title?: string | null
  episodeName?: string | null
  singleFilm?: boolean
  cover?: string | null
  thumbnail?: string | null
  pausedLabel: string
  buttonLabel: string
}

/** Snapshot of player transport state used to derive Discord Rich Presence timestamps. */
export type WatchingPlayback = {
  paused: boolean
  time: number
  rate: number
  duration?: number
  ended?: boolean
}

export type WatchingInput = WatchingMeta & WatchingPlayback

/** Normalizes a line of text for `@banou/social` `checkText` (`NFC`, single line, no controls/bidi, bounded code points). */
export const cleanLine = (text: string, max: number): string => {
  const sanitized = text
    .replace(LONE_SURROGATE, '\ufffd')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(FORBIDDEN_TEXT, '')
    .replace(/\s+/g, ' ')
    .normalize('NFC')
    .trim()
  return [...sanitized].slice(0, max).join('').trim()
}

const pausedDetail = (episodeName: string | null | undefined, pausedLabel: string): string | undefined => {
  const paused = cleanLine(pausedLabel, MAX_LIVE_TEXT)
  const episode = episodeName ? cleanLine(episodeName, MAX_LIVE_TEXT) : ''
  if (!paused) return episode || undefined
  if (!episode) return paused
  const suffix = ` (${paused})`
  const suffixLength = [...suffix].length
  if (suffixLength >= MAX_LIVE_TEXT) return paused
  const prefix = [...episode].slice(0, MAX_LIVE_TEXT - suffixLength).join('').trimEnd()
  return prefix ? `${prefix}${suffix}` : paused
}

const timestampsOf = (playback: WatchingPlayback, now: number): LiveActivity['timestamps'] => {
  if (playback.paused) return undefined
  const safeTime = Number.isFinite(playback.time) && playback.time >= 0 ? playback.time : 0
  const safeRate = Number.isFinite(playback.rate) && playback.rate > 0 ? playback.rate : 1
  if (Number.isFinite(playback.duration) && playback.duration! > 0) {
    const duration = playback.duration!
    const clamped = Math.min(safeTime, duration)
    const start = Math.max(0, Math.round(now - (clamped / safeRate) * 1000))
    const end = Math.max(start, Math.round(now + ((duration - clamped) / safeRate) * 1000))
    return { start, end }
  }
  return { start: Math.max(0, Math.round(now - safeTime * 1000)) }
}

/**
 * Builds a `@banou/social` `LiveActivity` payload for the currently watching video, or `undefined`
 * when no title is known yet. Uses `Stub`'s registered Discord app ID and canonical `https://` links.
 */
export const watchingActivityOf = (input: WatchingInput, origin: string, now = Date.now()): LiveActivity | undefined => {
  const title = cleanLine(input.title ?? '', MAX_LIVE_TEXT)
  if (!title) return undefined

  const episodeLine = !input.singleFilm && input.episodeName ? cleanLine(input.episodeName, MAX_LIVE_TEXT) : ''
  const detail = input.paused
    ? pausedDetail(episodeLine, input.pausedLabel)
    : episodeLine || undefined

  const timestamps = timestampsOf(input, now)

  const subject = input.uri ? subjectOf(input.uri) : undefined
  const page = subject && asAggregatedUri(subject)
  const titleUrl = (max: number) => page && isAggregatedUri(page)
    ? [title, undefined].map(name => httpsLink(`${origin}${getRoutePath(Route.TITLE, { uri: page, name })}`, max)).find(Boolean)
    : undefined

  const fieldUrl = titleUrl(MAX_LIVE_FIELD_URL)
  const entryLink = titleUrl(MAX_ENTRY_LINK)
  const buttonUrl = titleUrl(MAX_LIVE_URL)
  const image = (input.cover ? httpsLink(input.cover, MAX_LIVE_URL) : undefined)
    ?? (input.thumbnail ? httpsLink(input.thumbnail, MAX_LIVE_URL) : undefined)
  const buttonText = cleanLine(input.buttonLabel, MAX_BUTTON_LABEL)

  return {
    kind: 'watching',
    name: 'Stub',
    statusDisplay: 'details',
    title,
    ...(detail ? { detail } : {}),
    ...(timestamps ? { timestamps } : {}),
    ...(fieldUrl ? { detailsUrl: fieldUrl } : {}),
    ...(image ? { image, imageText: title, ...(fieldUrl ? { imageUrl: fieldUrl } : {}) } : {}),
    ...(entryLink ? { link: entryLink } : {}),
    ...(buttonUrl && buttonText ? { buttons: [{ label: buttonText, url: buttonUrl }] } : {}),
    discord: { applicationId: STUB_DISCORD_APPLICATION_ID },
    ttlMs: input.paused ? PAUSED_ACTIVITY_TTL_MS : LIVE_ACTIVITY_TTL_MS,
  }
}

const activityShapeKey = (activity: LiveActivity) => JSON.stringify({
  kind: activity.kind,
  name: activity.name,
  statusDisplay: activity.statusDisplay,
  title: activity.title,
  detail: activity.detail,
  paused: !activity.timestamps,
  detailsUrl: activity.detailsUrl,
  image: activity.image,
  imageUrl: activity.imageUrl,
  link: activity.link,
  buttons: activity.buttons,
  ttlMs: activity.ttlMs,
})

const durationChanged = (a: number | undefined, b: number | undefined) => {
  const hasA = typeof a === 'number' && Number.isFinite(a) && a > 0
  const hasB = typeof b === 'number' && Number.isFinite(b) && b > 0
  if (hasA !== hasB) return true
  return hasA && hasB && Math.abs(a - b) > 1
}

export type LiveActivityCalls = {
  liveActivity: () => Promise<LiveActivityState>
  setActivity: (activity: LiveActivity) => Promise<LiveActivityAnswer>
  clearActivity: () => Promise<LiveActivityAnswer>
}

export type LiveActivitySessionOptions = {
  origin: () => string
  now?: () => number
  setTimer?: (fn: () => void, ms: number) => ReturnType<typeof setTimeout>
  clearTimer?: (timer: ReturnType<typeof setTimeout>) => void
}

/**
 * Manages live playback reporting for one active watch session without ever forcing Social install.
 * Waits until playback starts, coalesces continuous progress reports to heartbeats while reacting
 * immediately to seeks, pauses, rate changes, and metadata updates, and clears on end or dispose. With no title given
 * (`updateMeta(undefined)`, a title the viewer keeps out) it neither sends nor asks Social anything, and clears at once
 * what it sent.
 */
export const createLiveActivitySession = (
  calls: LiveActivityCalls,
  { origin, now = Date.now, setTimer = setTimeout, clearTimer = clearTimeout }: LiveActivitySessionOptions,
) => {
  let disposed = false
  let hasPlayed = false
  let published = false
  let permission: 'unknown' | 'allowed' | 'blocked' = 'unknown'
  let checking: Promise<'allowed' | 'blocked'> | undefined
  let meta: WatchingMeta | undefined
  let lastPlayback: (WatchingPlayback & { reportedAt: number }) | undefined
  let lastSent: { sentAt: number, reportedTime: number, reportedAt: number, rate: number, duration?: number, key: string } | undefined
  let heartbeatTimer: ReturnType<typeof setTimeout> | undefined
  let seq = 0
  let pushing = false
  let pendingPush: { force: boolean } | undefined

  const stopHeartbeat = () => {
    if (heartbeatTimer !== undefined) {
      clearTimer(heartbeatTimer)
      heartbeatTimer = undefined
    }
  }

  const estimateCurrent = (playback: WatchingPlayback & { reportedAt: number }, at: number): WatchingPlayback => {
    if (playback.paused) return playback
    const safeRate = Number.isFinite(playback.rate) && playback.rate > 0 ? playback.rate : 1
    const elapsedS = Math.max(0, (at - playback.reportedAt) / 1000)
    const advanced = (Number.isFinite(playback.time) && playback.time >= 0 ? playback.time : 0) + elapsedS * safeRate
    const time = Number.isFinite(playback.duration) && playback.duration! > 0
      ? Math.min(advanced, playback.duration!)
      : advanced
    return { ...playback, time }
  }

  const clearPublished = (invalidate = true) => {
    stopHeartbeat()
    pendingPush = undefined
    if (invalidate) seq += 1
    lastSent = undefined
    if (!published) return
    published = false
    try {
      void calls.clearActivity().catch(() => {})
    } catch {}
  }

  const scheduleHeartbeat = () => {
    stopHeartbeat()
    if (disposed || !hasPlayed || !lastPlayback || lastPlayback.paused || permission !== 'allowed') return
    heartbeatTimer = setTimer(() => {
      heartbeatTimer = undefined
      if (disposed || !hasPlayed || !lastPlayback || lastPlayback.paused || permission !== 'allowed') return
      const at = now()
      void push(estimateCurrent(lastPlayback, at), at, true)
    }, LIVE_ACTIVITY_HEARTBEAT_MS)
  }

  const ensurePermission = async (forceRefresh = false): Promise<'allowed' | 'blocked'> => {
    if (!forceRefresh && permission !== 'unknown') return permission
    if (checking) return checking
    checking = (async (): Promise<'allowed' | 'blocked'> => {
      try {
        const state = await calls.liveActivity()
        const resolved = state.state === 'allowed' ? 'allowed' : 'blocked'
        if (!disposed) permission = resolved
        return resolved
      } catch {
        if (!disposed) permission = 'blocked'
        return 'blocked'
      } finally {
        checking = undefined
      }
    })()
    return checking
  }

  const shouldSend = (playback: WatchingPlayback, activity: LiveActivity, at: number, force: boolean) => {
    const key = activityShapeKey(activity)
    if (!lastSent) return { send: true, key }
    if (force || key !== lastSent.key) return { send: true, key }
    if (playback.paused) return { send: false, key }
    if (playback.rate !== lastSent.rate) return { send: true, key }
    if (durationChanged(playback.duration, lastSent.duration)) return { send: true, key }
    const expected = lastSent.reportedTime + ((at - lastSent.reportedAt) / 1000) * lastSent.rate
    if (Math.abs(playback.time - expected) > SEEK_DRIFT_S) return { send: true, key }
    if (at - lastSent.sentAt >= LIVE_ACTIVITY_HEARTBEAT_MS) return { send: true, key }
    return { send: false, key }
  }

  const push = async (playback: WatchingPlayback, at: number, force = false): Promise<void> => {
    if (disposed || !hasPlayed || playback.ended || !meta) return
    if (pushing) {
      pendingPush = { force: pendingPush?.force || force }
      return
    }
    pushing = true
    const currentSeq = seq
    try {
      const perm = await ensurePermission(false)
      if (disposed || currentSeq !== seq || perm !== 'allowed' || !hasPlayed) return
      if (!lastPlayback || lastPlayback.ended || !meta) return

      const sendAt = now()
      const currentPlayback = estimateCurrent(lastPlayback, sendAt)
      const activity = watchingActivityOf({ ...meta, ...currentPlayback }, origin(), sendAt)
      if (!activity) return

      const decision = shouldSend(currentPlayback, activity, sendAt, force)
      if (!decision.send) {
        if (!currentPlayback.paused && heartbeatTimer === undefined) scheduleHeartbeat()
        return
      }

      const answer = await calls.setActivity(activity)
      if (disposed || currentSeq !== seq) {
        if (answer.ok) await calls.clearActivity()
        return
      }
      if (!answer.ok) {
        if (answer.reason === 'not-allowed') {
          permission = 'blocked'
          published = false
          lastSent = undefined
          stopHeartbeat()
        }
        return
      }
      published = true
      lastSent = {
        sentAt: sendAt,
        reportedTime: currentPlayback.time,
        reportedAt: sendAt,
        rate: currentPlayback.rate,
        duration: currentPlayback.duration,
        key: decision.key,
      }
      if (currentPlayback.paused) stopHeartbeat()
      else scheduleHeartbeat()
    } catch {} finally {
      pushing = false
      const queued = pendingPush
      pendingPush = undefined
      if (queued && !disposed && hasPlayed && lastPlayback && !lastPlayback.ended && permission !== 'blocked') {
        const nextAt = now()
        void push(estimateCurrent(lastPlayback, nextAt), nextAt, queued.force)
      }
    }
  }

  return {
    updateMeta: (next: WatchingMeta | undefined) => {
      meta = next
      if (!next) return clearPublished()
      if (disposed || !hasPlayed || !lastPlayback || lastPlayback.ended || permission === 'blocked') return
      const at = now()
      void push(estimateCurrent(lastPlayback, at), at)
    },

    report: (playback: WatchingPlayback) => {
      if (disposed) return
      if (playback.ended) {
        hasPlayed = false
        lastPlayback = undefined
        clearPublished()
        return
      }
      if (!hasPlayed) {
        if (playback.paused) return
        hasPlayed = true
      }
      const at = now()
      lastPlayback = { ...playback, reportedAt: at }
      if (playback.paused) stopHeartbeat()
      void push(playback, at)
    },

    refreshPermission: async () => {
      if (disposed) return
      const prev = permission
      const resolved = await ensurePermission(true)
      if (disposed || resolved !== 'allowed') {
        if (resolved === 'blocked' && prev === 'allowed') {
          published = false
          lastSent = undefined
          stopHeartbeat()
        }
        return
      }
      if (hasPlayed && lastPlayback && !lastPlayback.ended && !lastSent) {
        const at = now()
        void push(estimateCurrent(lastPlayback, at), at, true)
      }
    },

    dispose: () => {
      if (disposed) return
      disposed = true
      hasPlayed = false
      lastPlayback = undefined
      clearPublished()
    },
  }
}
