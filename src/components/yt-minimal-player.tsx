import type { MountedPackage } from '@fkn/lib/packages'
import type { Path } from 'wouter'
import type { HTMLAttributes } from 'react'

import { css } from '@emotion/react'
// its packages entry alone: the library's root brings its whole cloud side, which a page built without the app's own
// build setup cannot even load. Imported here and not on demand, which would split it into chunks of its own: the
// app loads the library at its start in any case, and a release may list only so many files
import * as packages from '@fkn/lib/packages'
import { Link } from 'wouter'
import { useState, useCallback, useEffect, useRef } from 'preact/compat'
import { useIntl } from 'react-intl'

import { inFknSandbox } from '../utils/fkn-sandbox'
import { youtubeVideoId } from './youtube-url'

// Trailer playback through FTube without any external script, by one of two ways.
//
// On a website of stub's own, FTube's page is framed (`https://youtube.fkn.app/embed/<id>`). An FKN sandbox tenant
// enforces `script-src 'self'`, so loading `https://www.youtube.com/iframe_api` or any third-party player script in
// this frame is refused by policy. FTube implements the same JSON-string `postMessage` widget bridge inside its own
// cross-origin frame: post `{event: 'listening'}` until FTube answers, send `{event: 'command', func, args}` for
// playback, and read `{event: 'onReady' | 'onStateChange' | 'onError'}` back, checking `FTUBE_ORIGIN`.
//
// Inside fkn.app, framing a website asks the viewer to let it reach any site ("youtube.fkn.app wants to connect to any
// device on the internet"). So there FTube is mounted as the package it is (`packages.mount`), which reaches the sites
// its own release names and no other: the same options go as `initial`, the same commands as calls on the connection,
// and the same three events come back as the payload's callbacks.

const FTUBE_ORIGIN = 'https://youtube.fkn.app'
const FTUBE_PACKAGE = 'npm:@banou/ftube'
/**
 * The FTube release a mounted trailer plays on. FKN keeps the version an app installed until the app installs another
 * and has no update of its own, so a later FTube reaches a viewer inside fkn.app only when this moves.
 */
const FTUBE_VERSION = '0.0.78'
/** The contract FTube serves a page that mounts it, from its 0.0.78 on. */
const FTUBE_PROTOCOL = 'ftube-embed@1'
/**
 * How long a mounted trailer has to say it is ready, from the moment it is asked for: twice the framed embed's, since
 * it covers an install too. FKN answers a list and an install with no deadline, and waits 30 s for a page to start.
 */
const MOUNT_BUDGET_MS = 20_000
const STATE_ENDED = 0
const STATE_PLAYING = 1
/** The handshake is not answered until the embed's own script is running, so it is repeated. */
const LISTEN_INTERVAL_MS = 250
const LISTEN_ATTEMPTS = 40

// Absolutely fills its positioned parent so a hidden frame never shifts layout before ready.
const minimalPlayerStyle = css`
position: absolute;
top: 0;
inset-inline-start: 0;
width: 100%;
height: 100%;
overflow: hidden;

/* the frame takes no pointer events, so a redirectTo link has to fill the box itself to be clicked */
& > a {
  position: absolute;
  inset: 0;
}
`

// FTube's `ui=0&fit=cover` renders chromeless video with object-fit cover inside the frame, so the
// iframe fills the container box directly without overscan cropping.
const embedStyle = css`
position: absolute;
inset: 0;
width: 100%;
height: 100%;
pointer-events: none;
border: 0;
`

/** The player state out of an `infoDelivery` payload, or null when it carries none. */
const playerStateOf = (info: unknown): number | null =>
  typeof info === 'object' && info !== null && typeof (info as { playerState?: unknown }).playerState === 'number'
    ? (info as { playerState: number }).playerState
    : null

type Command = 'playVideo' | 'pauseVideo' | 'mute' | 'unMute' | 'setVolume'
/** The commands this component sends, of the many a mounted FTube answers. */
type FtubeRemote = Record<Command, (...args: unknown[]) => unknown>
/** What a mounted FTube is handed: the video to open, and the callbacks it reports through. */
type FtubePayload = {
  initial: {
    videoId: string
    playlist: readonly string[]
    chromeless: boolean
    fit: 'cover'
    autoplay: boolean
    mute: boolean
    loop: boolean
    controls: boolean
    disableKeyboard: boolean
    ivLoadPolicy: 3
    rel: 0
    playsInline: boolean
  }
  onReady: () => void
  onStateChange: (state: number) => void
  onError: (code: number) => void
}

/** The framed embed's query, as a mounted FTube's options. */
const mountedOptions = (id: string): FtubePayload['initial'] => ({
  videoId: id,
  playlist: [id],
  chromeless: true,
  fit: 'cover',
  autoplay: true,
  mute: true,
  loop: true,
  controls: false,
  disableKeyboard: true,
  ivLoadPolicy: 3,
  rel: 0,
  playsInline: true,
})

let installed: Promise<void> | undefined
/**
 * FKN mounts only a package this app installed (`packages.mount` rejects `not-installed`). Asked once a page. FKN
 * keeps the install and asks the viewer nothing: it shows its "Package installed" notice when the version held is not
 * `FTUBE_VERSION`, so once a device for each version, and never for the version it already holds. (Asking for its
 * `latest` instead shows the notice on every call, measured 2026-12-08.)
 */
const ftubeInstalled = (): Promise<void> => installed ??= (async () => {
  if ((await packages.list()).some(({ uri, version }) => uri === FTUBE_PACKAGE && version === FTUBE_VERSION)) return
  if (!await packages.install(FTUBE_PACKAGE, { noConfirm: true, version: FTUBE_VERSION })) throw new Error(`FKN did not install '${FTUBE_PACKAGE}'`)
})().catch(error => {
  installed = undefined
  throw error
})

/** `loop` on a single video repeats via `playlist`, following the YouTube embed contract FTube
 *  implements. Muted at load because unmuted autoplay is refused; volume and play/pause apply
 *  over `postMessage` once FTube answers `onReady`. */
const embedSrc = (id: string): string => {
  const params = new URLSearchParams({
    enablejsapi: '1',
    ui: '0',
    fit: 'cover',
    autoplay: '1',
    mute: '1',
    loop: '1',
    playlist: id,
    controls: '0',
    disablekb: '1',
    iv_load_policy: '3',
    rel: '0',
    playsinline: '1',
    origin: location.origin,
  })
  return `${FTUBE_ORIGIN}/embed/${encodeURIComponent(id)}?${params.toString()}`
}

export const YoutubeMinimalPlayer = (
  { url, redirectTo, volume = 1, paused = false, waitForPlayback = false, onError, ...rest }:
  HTMLAttributes<HTMLDivElement> & {
    url: string
    redirectTo?: Path
    volume?: number
    paused?: boolean
    /** Keep the parent's artwork visible until the embed starts playing. Ready only means it accepts commands. */
    waitForPlayback?: boolean
    /** Called on an embed error, on a url that names no video, and on an embed that has not answered
     *  `LISTEN_ATTEMPTS` handshakes after its frame loaded. The latest onError passed is the one
     *  called, so a parent may pass a new function on every render. Every call site takes no
     *  argument, so it takes none: an error event object here would be invented rather than real. */
    onError?: () => void
  }
) => {
  const intl = useIntl()
  const frameRef = useRef<HTMLIFrameElement | null>(null)
  const loadedFrameRef = useRef<HTMLIFrameElement | null>(null)
  // the connection to a mounted FTube, once it has one: commands go over it rather than as messages to a frame
  const remoteRef = useRef<FtubeRemote | undefined>(undefined)
  const [mounts] = useState(() => inFknSandbox())
  const [isReady, setIsReady] = useState(false)
  const [started, setStarted] = useState(false)
  const videoId = youtubeVideoId(url)
  // a mounted FTube whose page started again is mounted into a new frame: `restarts` names the frame, and `left`
  // counts the times this video's page went before it played
  const [restarts, setRestarts] = useState(0)
  const left = useRef({ videoId, times: 0 })
  // READ THROUGH A REF, never a dependency: every parent keys its callback on live data the store
  // keeps re-emitting, so a new one arrives long after the embed is ready. Re-running the handshake
  // effect would reset `isReady` to false and hide a playing trailer until the frame answers again
  // (and previously on YouTube, later `listening` calls returned `alreadyInitialized`, not `onReady`).
  const onErrorRef = useRef(onError)
  onErrorRef.current = onError

  const command = useCallback((func: Command, args: unknown[] = []) => {
    const remote = remoteRef.current
    if (remote) {
      // a call on a connection its page has just left rejects, or throws: the next mount hears the command again
      try { void Promise.resolve(remote[func](...args)).catch(() => {}) } catch {}
      return
    }
    if (mounts) return
    frameRef.current?.contentWindow?.postMessage(
      JSON.stringify({ event: 'command', func, args }),
      FTUBE_ORIGIN,
    )
  }, [mounts])

  const playerState = useCallback((state: number | null) => {
    if (state === STATE_PLAYING && waitForPlayback) setStarted(true)
    if (state === STATE_ENDED) command('playVideo')
  }, [command, waitForPlayback])

  // a url no shape matched is a miss the caller has to hear about, the same as a player error: every
  // caller moves to the media's next trailer rather than showing a dead frame. Keyed on the url, so
  // the next one is reported too when it is unaddressable as well.
  useEffect(() => {
    if (!videoId) onErrorRef.current?.()
  }, [url, videoId])

  useEffect(() => {
    if (!mounts) return
    setIsReady(false)
    setStarted(false)
    remoteRef.current = undefined
    const frame = frameRef.current
    if (!videoId || !frame) return
    if (left.current.videoId !== videoId) left.current = { videoId, times: 0 }
    // set by the cleanup and by an error: FTube's later words then show and report nothing, and a mount FKN hands
    // back late is let go
    let done = false
    let heard = false
    let current: MountedPackage<FtubeRemote> | undefined
    const release = () => {
      done = true
      clearTimeout(budget)
      remoteRef.current = undefined
      // FKN holds a mounted page until it is let go
      try { current?.unmount() } catch {}
      current = undefined
    }
    const fail = () => {
      if (done) return
      release()
      setIsReady(false)
      onErrorRef.current?.()
    }
    // an FKN that never answered is asked again by the next trailer
    const budget = setTimeout(() => { installed = undefined; fail() }, MOUNT_BUDGET_MS)
    // shown once FTube said it is ready AND its connection is held, whichever comes last
    const show = () => {
      if (done || !heard || !remoteRef.current) return
      clearTimeout(budget)
      left.current.times = 0
      setIsReady(true)
    }

    void (async () => {
      try {
        await ftubeInstalled()
        if (done) return
        const mounted = await packages.mount<FtubeRemote>(FTUBE_PACKAGE, {
          iframe: frame,
          protocol: FTUBE_PROTOCOL,
          payload: {
            initial: mountedOptions(videoId),
            onReady: () => { heard = true; show() },
            onStateChange: state => { if (!done) playerState(state) },
            onError: fail,
          } satisfies FtubePayload,
        })
        if (done) { mounted.unmount(); return }
        current = mounted
        remoteRef.current = mounted.remote
        show()
        // FTube's page started again (a reload, an update of its library): the connection is dead, so the trailer
        // is opened once more, in a new frame as every trailer is. A page that leaves again before it plays is an error
        void mounted.closed.then(() => {
          if (done) return
          if (++left.current.times > 1) fail()
          else setRestarts(count => count + 1)
        })
      } catch (error) {
        if (done) return
        // the viewer took FTube out of stub's packages while this page was open: the next trailer installs it again
        if ((error as { code?: unknown } | null)?.code === 'not-installed') installed = undefined
        console.warn('The trailer player could not start:', error)
        fail()
      }
    })()

    return release
  }, [mounts, videoId, restarts, playerState])

  useEffect(() => {
    if (mounts) return
    setIsReady(false)
    setStarted(false)
    const frame = frameRef.current
    if (!videoId || !frame) return

    const onMessage = (event: MessageEvent) => {
      if (event.origin !== FTUBE_ORIGIN) return
      if (event.source !== frame.contentWindow) return
      let payload: { event?: string, info?: unknown }
      try {
        payload = typeof event.data === 'string' ? JSON.parse(event.data) : event.data
      } catch { return }
      // left running, the silence budget below would report a PLAYING trailer as an error about
      // 10 s after its frame's `load`
      if (payload?.event === 'onReady') { clearInterval(handshake); setIsReady(true); return }
      // an unavailable video sends this right after its `onReady` (error 150, measured 2026-10-09),
      // as a separate message, so a commit showing the frame can land between the two
      if (payload?.event === 'onError') { setIsReady(false); onErrorRef.current?.(); return }
      // BOTH SHAPES. Measured against a live embed on 2026-09-14: the current player reports state
      // through `infoDelivery` carrying `{ playerState }` and never sends `onStateChange` at all, so
      // reading only the documented event left this branch dead. Older embeds do send it.
      const state = payload?.event === 'onStateChange' && typeof payload.info === 'number'
        ? payload.info
        : playerStateOf(payload?.info)
      playerState(state)
    }
    addEventListener('message', onMessage)

    // Repeated because the embed cannot answer until its own script is running, and no event says
    // when that is. Measured 2026-10-09: a working embed answers before the frame's `load` or within
    // about 50 ms of it (throttled, the answer came at 12 s and `load` at 22 s), while a nonexistent
    // id sometimes stays silent after `load` for good (8 loads in 30). So the budget counts from
    // `load`, and running out of it is an error the parent has to hear, or it shows a dead frame.
    let attempts = 0
    const handshake = setInterval(() => {
      if (loadedFrameRef.current === frame && ++attempts > LISTEN_ATTEMPTS) {
        clearInterval(handshake)
        onErrorRef.current?.()
        return
      }
      frame.contentWindow?.postMessage(
        JSON.stringify({ event: 'listening', id: 1, channel: 'widget' }),
        FTUBE_ORIGIN,
      )
    }, LISTEN_INTERVAL_MS)

    return () => {
      removeEventListener('message', onMessage)
      clearInterval(handshake)
    }
  }, [mounts, videoId, playerState])

  useEffect(() => {
    if (!isReady) return
    if (volume === 0) command('mute')
    else {
      command('unMute')
      // the embed takes 0 to 100 where this component's prop is 0 to 1, as react-player's was
      command('setVolume', [Math.round(Math.min(Math.max(volume, 0), 1) * 100)])
    }
  }, [isReady, volume, command])

  useEffect(() => {
    if (!isReady) return
    command(paused ? 'pauseVideo' : 'playVideo')
  }, [isReady, paused, command])

  if (!videoId) return null

  const style = { display: isReady ? '' : 'none', opacity: waitForPlayback && !started ? '0' : '' }
  const player = mounts
    ? (
      <iframe
        // a new element per video and per mount, as below: FKN gives the frame its address, so it has none here
        key={`${videoId}:${restarts}`}
        ref={frameRef}
        css={embedStyle}
        title={intl.formatMessage({ id: 'Trailer', defaultMessage: 'Trailer' })}
        // read when FKN navigates the frame and never inherited. Inside fkn.app this page may be cross-origin
        // isolated, and FKN mounts nothing in a frame of such a page that does not say it may be too
        allow="autoplay; encrypted-media; picture-in-picture; cross-origin-isolated"
        tabIndex={-1}
        inert
        style={style}
      />
    )
    : (
      <iframe
        // a new element per video: changing `src` on a loaded frame pushes a session history entry,
        // so Back would step the trailer instead of the app (history.length 2 to 3, measured 2026-10-09)
        key={videoId}
        ref={frameRef}
        // recorded here rather than by a listener the effect adds: effects run after paint, which a busy
        // main thread or a hidden tab delays past a fast `load`, and a missed one never starts the budget
        onLoad={event => { loadedFrameRef.current = event.currentTarget }}
        css={embedStyle}
        src={embedSrc(videoId)}
        title={intl.formatMessage({ id: 'Trailer', defaultMessage: 'Trailer' })}
        // autoplay has to be granted explicitly to a cross-origin frame, and a nested frame can never
        // re-grant what an ancestor withheld: inside an FKN tenant this depends on the tenant frame
        // carrying `autoplay` too
        allow="autoplay; encrypted-media; picture-in-picture"
        referrerPolicy="strict-origin-when-cross-origin"
        loading="eager"
        tabIndex={-1}
        inert
        style={style}
      />
    )

  return (
    <div css={minimalPlayerStyle} {...rest}>
      {
        redirectTo
          ? <Link to={redirectTo}>{player}</Link>
          : player
      }
    </div>
  )
}

export default YoutubeMinimalPlayer
