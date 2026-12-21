import type { Access, LiveActivity, Social } from '@banou/social'
import type { PartyStore } from '../party/store'

import { partyLink } from '../party/invite'
import { nudgeOf } from '../party/playback'
import { readPluginUris, writePluginUris } from '../utils/plugin-links'
import { SHORT_PATH, shortenPath } from '../utils/share-link'
import { httpsLink, titleLink } from './activity'

/** Stub's application on the Discord Developer Portal, the one Discord shows the activity as. */
export const STUB_DISCORD_APPLICATION_ID = '1580328645589864680'

/**
 * How long a pause shows, as Social shows one. A session sets nothing once it is over: the library sets a session's
 * last activity again each time Social tells it live activity is allowed (as the page shows again, over a new
 * connection, at a change), which would show a pause that ended for as long again.
 */
export const PAUSED_FOR_MS = 120_000

/**
 * How often a session reads Social's access again while Social answers not ready. Where the page shows, Social's
 * package tells each change and the library tries again while Social is out of reach (@banou/social 0.1.2), but in a
 * hidden page neither reads it until the page shows, and a package older than 0.1.2, under the same connect tag, has no
 * watch at all, so Social back while a video plays would share nothing of it until the page is hidden and shown.
 */
export const ACCESS_AGAIN_MS = 45_000

// the longest link Social keeps for a line or a picture (`titleLink`, `imageLink`), and for any other (`link`, `image`,
// a button's)
const MAX_FIELD_LINK = 256
const MAX_LINK = 512

/** Metadata describing the work and episode being watched. */
export type WatchingMeta = {
  /** The current watch route. Only the source list travels with it. */
  watchPath?: string
  discordParty?: boolean
  uri?: string | null
  title?: string | null
  episodeName?: string | null
  singleFilm?: boolean
  cover?: string | null
  thumbnail?: string | null
  pausedLabel: string
  buttonLabel: string
  /** Used only while this playback has an automatic party invitation. */
  joinLabel?: string
}

/** What the viewer is doing: watching a video, or reading a chapter, which is shared with no playback. */
export type WatchingKind = Extract<LiveActivity['kind'], 'watching' | 'reading'>

/** Snapshot of the player's transport state, in seconds. */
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

// Share package addresses only. A pasted server URL can contain credentials or a query.
const packageAddress = (uri: string) =>
  /^npm:(?:@[\w.-]+\/)?[\w.-]+(?:@[\w.+-]+)?$/.test(uri) ||
  /^https:[\w.-]+(?::\d+)?(?:@[\w-]+)?$/.test(uri) ||
  /^https-pkg:[\w.-]+(?::\d+)?\/[\w.-]+(?:@[\w.+-]+)?$/.test(uri)

// Keep the episode and source IDs intact. Party fragments and unrelated query fields are private.
const watchAddress = (path: string | undefined, origin: string) => {
  if (!path?.startsWith('/watch/')) return
  const url = URL.parse(path, origin)
  if (url?.protocol !== 'https:' || !/^\/watch\/[^/]+\/[^/]+\/[^/]+$/.test(url.pathname)) return
  const plugins = readPluginUris(url.href).filter(packageAddress)
  return writePluginUris(url.pathname, plugins, origin)
}

/**
 * Builds a `@banou/social` `LiveActivity` of `kind` for the video being watched, or the chapter being read, or
 * `undefined` when no title is known yet, shown on Discord as Stub's own application, with canonical `https://` links.
 * A watch carries its playback, from which Social draws the clock; a read carries none, and paused only the pause at a
 * position of 0, so nothing it sends tells where the reader is.
 */
export const watchingActivityOf = (
  input: WatchingMeta & WatchingPlayback,
  origin: string,
  kind: WatchingKind = 'watching',
  invite?: string,
): LiveActivity | undefined => {
  const title = input.title?.trim()
  if (!title) return undefined

  const detail = input.singleFilm ? undefined : input.episodeName?.trim()
  const paused = input.paused ? input.pausedLabel.trim() || true : undefined
  const duration = known(input.duration)
  const playback = kind === 'reading'
    ? paused && { position: 0, paused }
    : { position: timeOf(input), ...duration ? { duration } : {}, rate: rateOf(input), ...paused ? { paused } : {} }

  const watch = kind === 'watching' ? watchAddress(input.watchPath, origin) : undefined
  const code = watch && watch.length > MAX_FIELD_LINK ? shortenPath(watch.slice(origin.length)) : undefined
  const activityUrl = (max: number) => {
    if (watch && watch.length <= max) return watch
    if (code && origin.length + SHORT_PATH.length + code.length <= max) return origin + SHORT_PATH + code
    return input.uri ? titleLink(input.uri, title, origin, max) : undefined
  }
  // All clickable parts of the activity lead to the same room. Drop optional
  // sources before dropping a short field. Never truncate or shorten an invite,
  // or send its fragment to the artwork host.
  const bare = input.discordParty && watch && invite ? httpsLink(partyLink(origin, invite), MAX_LINK) : undefined
  const join = bare && watch ? httpsLink(writePluginUris(bare, readPluginUris(watch), origin), MAX_LINK) ?? bare : undefined
  const fieldUrl = join && bare ? httpsLink(join, MAX_FIELD_LINK) ?? httpsLink(bare, MAX_FIELD_LINK) : activityUrl(MAX_FIELD_LINK)
  const pageUrl = join ?? activityUrl(MAX_LINK)
  const buttonLabel = join && input.joinLabel?.trim() ? input.joinLabel : input.buttonLabel
  const image = [input.cover, input.thumbnail].map(url => url ? httpsLink(url, MAX_LINK) : undefined).find(Boolean)

  return {
    kind,
    title,
    ...(detail ? { detail } : {}),
    ...(fieldUrl ? { titleLink: fieldUrl } : {}),
    ...(detail && watch && fieldUrl ? { detailLink: fieldUrl } : {}),
    ...(image ? { image, imageText: title, ...(fieldUrl ? { imageLink: fieldUrl } : {}) } : {}),
    ...(pageUrl ? { link: pageUrl } : {}),
    ...(pageUrl && buttonLabel.trim() ? { buttons: [{ label: buttonLabel, url: pageUrl }] } : {}),
    ...(playback ? { playback } : {}),
    discord: { applicationId: STUB_DISCORD_APPLICATION_ID, name: 'Stub', show: 'title' },
  }
}

/**
 * Shows one watch, or a read with `kind` reading, in a live activity session of its own (`social.activity()`), never
 * installing Social: from the first report that plays, then at each report, Social showing nothing new for one equal to
 * what shows; a pause once, which shows until the next play or for PAUSED_FOR_MS; nothing at the end, nor at once with
 * no title given (`updateMeta(undefined)`, a title the viewer keeps out). A read is never first shown paused. Its speed
 * is the one the viewer picked, which a watch party's catch-up nudge (`nudgeOf`) leaves as it was, or each nudge would
 * move Discord's end time and back. From the first report that plays with a title it listens to Social's access until
 * `dispose`, which Social tells at each change, and reads it again itself at a report that plays while Social
 * answers not ready, at most every ACCESS_AGAIN_MS: it sets nothing until Social answers that live
 * activity is allowed, and shows what plays as soon as it does. `dispose` ends the session.
 */
export const createLiveActivitySession = (
  calls: Pick<Social, 'activity' | 'onAccess' | 'access'>,
  { origin, now = Date.now, kind = 'watching', party }: { origin: () => string, now?: () => number, kind?: WatchingKind, party?: Pick<PartyStore, 'hostActivity'> },
) => {
  const live = calls.activity()
  let disposed = false
  let meta: WatchingMeta | undefined
  let last: (WatchingPlayback & { at: number }) | undefined
  let shows: 'nothing' | 'playing' | 'paused' = 'nothing'
  // the pause reported last has been shown, which it is only once
  let pauseShown = false
  let pause: ReturnType<typeof setTimeout> | undefined
  let unlisten: (() => void) | undefined
  let access: Access | undefined
  // when the access was last read, and the answers heard so far, so that a read answered after a newer answer is dropped
  let readAt = 0
  let heard = 0

  let invite: string | undefined
  let stopParty: (() => void) | undefined
  const release = () => {
    invite = undefined
    stopParty?.()
    stopParty = undefined
  }

  // A pause may outlast its public activity. Guests stay connected while the player is open.
  const hideActivity = () => {
    clearTimeout(pause)
    if (shows !== 'nothing') live.set(null)
    shows = 'nothing'
  }

  const hide = () => {
    release()
    hideActivity()
  }

  const hear = (next: Access) => {
    heard++
    access = next
    show()
  }

  const readAgain = () => {
    if (!access || access.ready || now() - readAt < ACCESS_AGAIN_MS) return
    readAt = now()
    const before = heard
    void calls.access().then(next => { if (heard === before) hear(next) })
  }

  const show = (refreshButton = false) => {
    if (disposed) return
    if (!meta || !last) return hide()
    if (!unlisten) {
      readAt = now()
      unlisten = calls.onAccess(hear)
    }
    if (!access?.ready || !access.activity) return hide()
    const site = origin()
    const watch = kind === 'watching' && meta.discordParty && meta.title?.trim() && meta.buttonLabel.trim()
      ? watchAddress(meta.watchPath, site) : undefined
    if (!watch && stopParty) {
      refreshButton = !!invite
      release()
    }
    if (last.paused && pauseShown && !(refreshButton && shows === 'paused')) return
    if (last.paused && kind === 'reading' && shows !== 'playing') return
    // Keep the disposer after End party or a failed start. A player reports often and must not reopen the room.
    if (watch && !last.paused && !stopParty && party) {
      stopParty = party.hostActivity(new URL(watch).pathname, next => {
        invite = next
        show(true)
      })
    }
    const time = last.paused ? last.time : last.time + (now() - last.at) / 1000 * last.rate
    const activity = watchingActivityOf({ ...meta, ...last, time }, site, kind, invite)
    if (!activity) return hide()
    live.set(activity)
    if (last.paused && pauseShown) return
    clearTimeout(pause)
    shows = last.paused ? 'paused' : 'playing'
    pauseShown = last.paused
    if (last.paused) pause = setTimeout(hideActivity, PAUSED_FOR_MS)
  }

  return {
    updateMeta: (next: WatchingMeta | undefined) => {
      meta = next
      show()
    },

    report: (playback: WatchingPlayback) => {
      if (disposed) return
      if (playback.ended) {
        last = undefined
        return hide()
      }
      if (!last && playback.paused) return
      if (!playback.paused) pauseShown = false
      const rate = last && nudgeOf(rateOf(playback), last.rate) ? last.rate : rateOf(playback)
      last = { ...playback, time: timeOf(playback), rate, at: now() }
      if (!playback.paused) readAgain()
      show()
    },

    dispose: () => {
      if (disposed) return
      disposed = true
      release()
      clearTimeout(pause)
      unlisten?.()
      live.end()
    },
  }
}
