import type { LiveActivity, LiveActivityAnswer, LiveActivityState } from '@banou/social'

import { nudgeOf } from '../party/playback'
import { clip, httpsLink, titleLink } from './activity'

/** Stub's application on the Discord Developer Portal, the one Discord shows the activity as. */
export const STUB_DISCORD_APPLICATION_ID = '1580328645589864680'

/** How often a playing activity is sent again while nothing else about it changed. */
export const LIVE_ACTIVITY_HEARTBEAT_MS = 45_000
// how long Social keeps a playing activity with no beat: two beats, so one missed does not drop it
const LIVE_ACTIVITY_TTL_MS = 90_000
/** How long a paused activity stays up: it is sent once at the pause, with no beat, and expires after this. */
export const PAUSED_ACTIVITY_TTL_MS = 120_000
// how far, in seconds, playback may be from where the last activity put it before it is sent again, as a seek
const SEEK_DRIFT_S = 3

// Social's caps on a live activity: code points of a line, characters of a link (its fields' links, its own link, its
// picture and its button's link)
const MAX_LIVE_TEXT = 128
const MAX_LIVE_FIELD_URL = 256
const MAX_ENTRY_LINK = 300
const MAX_LIVE_URL = 512
const MAX_BUTTON_LABEL = 32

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

/** What the viewer is doing: watching a video, or reading a chapter, which is shared with no timestamps. */
export type WatchingKind = Extract<LiveActivity['kind'], 'watching' | 'reading'>

/** Snapshot of player transport state used to derive Discord Rich Presence timestamps. */
export type WatchingPlayback = {
  paused: boolean
  time: number
  rate: number
  duration?: number
  ended?: boolean
}

const rateOf = ({ rate }: WatchingPlayback) => Number.isFinite(rate) && rate > 0 ? rate : 1
const timeOf = ({ time }: WatchingPlayback) => Number.isFinite(time) && time >= 0 ? time : 0
const known = (duration: number | undefined) => duration !== undefined && Number.isFinite(duration) && duration > 0 ? duration : undefined

const pausedDetail = (episode: string, pausedLabel: string): string | undefined => {
  const paused = clip(pausedLabel, MAX_LIVE_TEXT)
  if (!paused) return episode || undefined
  if (!episode) return paused
  const suffix = ` (${paused})`
  const room = MAX_LIVE_TEXT - Array.from(suffix).length
  return room > 0 ? `${Array.from(episode).slice(0, room).join('').trimEnd()}${suffix}` : paused
}

// in the viewer's own time, which the speed divides: at 2x a 24 minute episode reads as 12 minutes
const timestampsOf = (playback: WatchingPlayback, now: number): LiveActivity['timestamps'] => {
  if (playback.paused) return undefined
  const duration = known(playback.duration)
  const time = Math.min(timeOf(playback), duration ?? Infinity)
  const start = Math.max(0, Math.round(now - time / rateOf(playback) * 1000))
  return duration === undefined ? { start } : { start, end: Math.max(start, Math.round(now + (duration - time) / rateOf(playback) * 1000)) }
}

/**
 * Builds a `@banou/social` `LiveActivity` payload of `kind` for the video being watched, or the chapter being read, or
 * `undefined` when no title is known yet. Uses `Stub`'s registered Discord app ID and canonical `https://` links. A
 * reading carries no timestamps, playing or paused.
 */
export const watchingActivityOf = (
  input: WatchingMeta & WatchingPlayback,
  origin: string,
  now = Date.now(),
  kind: WatchingKind = 'watching',
): LiveActivity | undefined => {
  const title = clip(input.title ?? '', MAX_LIVE_TEXT)
  if (!title) return undefined

  const episodeLine = !input.singleFilm && input.episodeName ? clip(input.episodeName, MAX_LIVE_TEXT) : ''
  const detail = input.paused
    ? pausedDetail(episodeLine, input.pausedLabel)
    : episodeLine || undefined

  const timestamps = kind === 'watching' ? timestampsOf(input, now) : undefined

  const titleUrl = (max: number) => input.uri ? titleLink(input.uri, title, origin, max) : undefined

  const fieldUrl = titleUrl(MAX_LIVE_FIELD_URL)
  const entryLink = titleUrl(MAX_ENTRY_LINK)
  const buttonUrl = titleUrl(MAX_LIVE_URL)
  const image = [input.cover, input.thumbnail].map(url => url ? httpsLink(url, MAX_LIVE_URL) : undefined).find(Boolean)
  const buttonText = clip(input.buttonLabel, MAX_BUTTON_LABEL)

  return {
    kind,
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

const durationChanged = (a: number | undefined, b: number | undefined) => {
  const [was, is] = [known(a), known(b)]
  return was === undefined || is === undefined ? was !== is : Math.abs(was - is) > 1
}

// where playback is at `at`, moved on from where it was reported
const estimate = (playback: WatchingPlayback & { at: number }, at: number): WatchingPlayback =>
  playback.paused ? playback : { ...playback, time: timeOf(playback) + Math.max(0, at - playback.at) / 1000 * rateOf(playback) }

/** What a session calls on Social: `social`'s live activity calls. */
export type LiveActivityCalls = {
  liveActivity: () => Promise<LiveActivityState>
  setActivity: (activity: LiveActivity) => Promise<LiveActivityAnswer>
  clearActivity: () => Promise<LiveActivityAnswer>
}

// the session that sent last over each connection, the one session that may clear it: Social keeps one activity per
// connection, so a clear from a page left while its send was on the way would drop the next page's
const senders = new WeakMap<LiveActivityCalls, object>()

// Social's answers that may change while the page stays open
const PASSING: readonly LiveActivityState['state'][] = ['no-name', 'locked', 'unavailable']

/**
 * Reports one watch, or a read with `kind` reading, to Social's live activity, never installing Social: from the first
 * play, once Social says it may; while it plays, at once on a seek, a speed or a title changed and otherwise every
 * LIVE_ACTIVITY_HEARTBEAT_MS; once at a pause, whatever changes until the next play, though a read is never first sent
 * paused; cleared at the end or on `dispose`. An answer from Social stands until `refreshPermission`, except no Social
 * name yet, the account's key locked and Social out of reach: those, and a send Social refused for any reason but not
 * allowed, are asked again at the next beat. With no title given (`updateMeta(undefined)`, a title the viewer keeps out)
 * it neither sends nor asks Social anything, and clears at once what it sent.
 */
export const createLiveActivitySession = (
  calls: LiveActivityCalls,
  { origin, now = Date.now, kind = 'watching' }: { origin: () => string, now?: () => number, kind?: WatchingKind },
) => {
  const self = {}
  let disposed = false
  let published = false
  // `later`: Social is asked again at the next beat
  let permission: 'unknown' | 'allowed' | 'blocked' | 'later' = 'unknown'
  let meta: WatchingMeta | undefined
  let lastPlayback: (WatchingPlayback & { at: number }) | undefined
  let lastSent: (WatchingPlayback & { at: number, key: string }) | undefined
  let beat: ReturnType<typeof setTimeout> | undefined
  // moved on by each clear, so that a send started before it is dropped
  let seq = 0
  let pushing = false
  let pending: { force: boolean } | undefined

  const stopBeat = () => {
    clearTimeout(beat)
    beat = undefined
  }
  const startBeat = () => {
    stopBeat()
    beat = setTimeout(() => {
      beat = undefined
      if (permission === 'later') permission = 'unknown'
      if (permission !== 'blocked' && !lastPlayback?.paused) void push(true)
    }, LIVE_ACTIVITY_HEARTBEAT_MS)
  }

  const clear = () => {
    if (senders.get(calls) === self) void calls.clearActivity().catch(() => {})
  }
  const clearPublished = () => {
    stopBeat()
    pending = undefined
    seq += 1
    lastSent = undefined
    if (published) clear()
    published = false
  }

  const ask = async () => {
    const { state } = await calls.liveActivity().catch(() => ({ state: 'unavailable' as const }))
    permission = state === 'allowed' ? 'allowed' : PASSING.includes(state) ? 'later' : 'blocked'
  }

  // the activity's key when it is to be sent: the first, unless a read's paused one, which sent then could show for longer
  // than PAUSED_ACTIVITY_TTL_MS after its pause; the first at a pause; and while it plays one forced, changed, or with
  // playback moved off where the last one put it, a watch party's catch-up nudge of the speed aside
  const sendKey = (playback: WatchingPlayback, activity: LiveActivity, at: number, force: boolean) => {
    const key = JSON.stringify({ ...activity, timestamps: undefined })
    if (!lastSent) return playback.paused && kind === 'reading' ? undefined : key
    if (playback.paused) return lastSent.paused ? undefined : key
    if (force || key !== lastSent.key) return key
    const expected = lastSent.time + (at - lastSent.at) / 1000 * lastSent.rate
    const moved = !nudgeOf(playback.rate, lastSent.rate) || durationChanged(playback.duration, lastSent.duration)
      || Math.abs(playback.time - expected) > SEEK_DRIFT_S || at - lastSent.at >= LIVE_ACTIVITY_HEARTBEAT_MS
    return moved ? key : undefined
  }

  const push = async (force = false): Promise<void> => {
    if (disposed || !lastPlayback || !meta) return
    if (pushing) {
      pending = { force: pending?.force || force }
      return
    }
    pushing = true
    const current = seq
    try {
      if (permission === 'unknown') await ask()
      if (disposed || current !== seq || !lastPlayback || !meta) return
      if (permission === 'later' && beat === undefined) startBeat()
      if (permission !== 'allowed') return
      const at = now()
      const playback = estimate(lastPlayback, at)
      const activity = watchingActivityOf({ ...meta, ...playback }, origin(), at, kind)
      const key = activity && sendKey(playback, activity, at, force)
      if (!activity || !key) return
      senders.set(calls, self)
      const answer = await calls.setActivity(activity)
      if (disposed || current !== seq) {
        if (answer.ok) clear()
        return
      }
      if (!answer.ok) {
        permission = answer.reason === 'not-allowed' ? 'blocked' : 'later'
        lastSent = undefined
        return
      }
      published = true
      lastSent = { ...playback, at, key }
      if (playback.paused) stopBeat()
      else startBeat()
    } catch {} finally {
      pushing = false
      const queued = pending
      pending = undefined
      if (queued) void push(queued.force)
    }
  }

  return {
    updateMeta: (next: WatchingMeta | undefined) => {
      meta = next
      if (next) void push()
      else clearPublished()
    },

    report: (playback: WatchingPlayback) => {
      if (disposed) return
      if (playback.ended) {
        lastPlayback = undefined
        return clearPublished()
      }
      if (!lastPlayback && playback.paused) return
      lastPlayback = { ...playback, at: now() }
      if (playback.paused) stopBeat()
      void push()
    },

    /** Asks Social again whether it may share, as when the page comes back into view, once something has played. */
    refreshPermission: () => {
      permission = 'unknown'
      void push()
    },

    dispose: () => {
      if (disposed) return
      disposed = true
      lastPlayback = undefined
      clearPublished()
    },
  }
}
