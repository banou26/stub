import type { Path } from 'wouter'
import type { HTMLAttributes } from 'react'

import { css } from '@emotion/react'
import { Link } from 'wouter'
import { useState, useCallback, useEffect, useRef } from 'preact/compat'
import { useIntl } from 'react-intl'

import { youtubeVideoId } from './youtube-url'

// Trailer playback through FTube (`https://youtube.fkn.app/embed/<id>`) without any external script.
//
// An FKN sandbox tenant enforces `script-src 'self'`, so loading `https://www.youtube.com/iframe_api`
// or any third-party player script in this frame is refused by policy. FTube implements the same
// JSON-string `postMessage` widget bridge inside its own cross-origin frame: post
// `{event: 'listening'}` until FTube answers, send `{event: 'command', func, args}` for playback,
// and read `{event: 'onReady' | 'onStateChange' | 'onError'}` back, checking `FTUBE_ORIGIN`.

const FTUBE_ORIGIN = 'https://youtube.fkn.app'
/** ENDED, from the player state enum, the only state this component acts on. */
const STATE_ENDED = 0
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
  { url, redirectTo, volume = 1, paused = false, onError, ...rest }:
  HTMLAttributes<HTMLDivElement> & {
    url: string
    redirectTo?: Path
    volume?: number
    paused?: boolean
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
  const [isReady, setIsReady] = useState(false)
  const videoId = youtubeVideoId(url)
  // READ THROUGH A REF, never a dependency: every parent keys its callback on live data the store
  // keeps re-emitting, so a new one arrives long after the embed is ready. Re-running the handshake
  // effect would reset `isReady` to false and hide a playing trailer until the frame answers again
  // (and previously on YouTube, later `listening` calls returned `alreadyInitialized`, not `onReady`).
  const onErrorRef = useRef(onError)
  onErrorRef.current = onError

  const command = useCallback((func: string, args: unknown[] = []) => {
    frameRef.current?.contentWindow?.postMessage(
      JSON.stringify({ event: 'command', func, args }),
      FTUBE_ORIGIN,
    )
  }, [])

  // a url no shape matched is a miss the caller has to hear about, the same as a player error: every
  // caller moves to the media's next trailer rather than showing a dead frame. Keyed on the url, so
  // the next one is reported too when it is unaddressable as well.
  useEffect(() => {
    if (!videoId) onErrorRef.current?.()
  }, [url, videoId])

  useEffect(() => {
    setIsReady(false)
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
      // `loop` already restarts it; this is the belt for a player that reports ENDED anyway
      if (state === STATE_ENDED) command('playVideo')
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
  }, [videoId, command])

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

  const player = (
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
      style={{ display: isReady ? '' : 'none' }}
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
