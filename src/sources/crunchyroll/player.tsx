import type { DelegatedTracks } from '@banou/media-player'
import type { Frame, RemoteVideoElement } from '@fkn/lib'

import type { EmbedTracks } from '../../embed-tracks'
import type { PlayerProps } from '../players'
import type { CrunchyrollTrackKind, CrunchyrollTrackSelection, CrunchyrollTracks } from './cr-native-controls'
import type { CrunchyrollThumbnails } from './seek-thumbnails'

import { preferredSelection } from '@banou/media-player/language'
import { css, keyframes } from '@emotion/react'
import { attachFrame, isRelayUnavailable, relayOf } from '@fkn/lib'
import { useCallback, useEffect, useMemo, useRef, useState } from 'preact/hooks'
import { useIntl } from 'react-intl'

import { tellTriedRelay } from '../../embed-relays'
import { tellUnplayable } from '../../embed-unplayable'
import { serveEmbedTracks } from '../../embed-tracks'
import { CONNECTED_CHANNEL, createConnections } from '../../tracking/connections'
import { siteStatuses } from '../../tracking/site-status'
import { attachCookies, detectBackend, hasNativeWindow, type FknBackend } from '../../utils/fkn-backend'
import { signInThroughWindow } from '../login-window'
import CrunchyrollVideoJSPlayer from './cr-videojs-player'
import { discoverCrunchyrollTracks, selectCrunchyrollTrack } from './cr-native-controls'
import { checkIsLoggedIn } from './login-state'
import { CRUNCHYROLL_DOMAINS, CRUNCHYROLL_LOGIN_URL as LOGIN_URL, CRUNCHYROLL_PLAYER_REASON, CRUNCHYROLL_TRACKER_ID, crunchyrollSignedIn } from './session'
import { useCrunchyrollPictureInPicture } from './picture-in-picture'
import { loadCrunchyrollThumbnails } from './seek-thumbnails'
import { useCrunchyrollChapters } from './skip-events'
import { waitForUnavailablePage } from './unavailable-page'

// signing in to watch turns Crunchyroll's tracking on as Log in on its chip does (tracking/connections.ts).
// The player runs in the embed's own document, so the app's page hears it as a storage event, or on the
// channel when Crunchyroll was connected already (tracking/site-sessions.ts)
const channel = new BroadcastChannel(CONNECTED_CHANNEL)
const connections = createConnections(() => localStorage, channel)

// leave the scrubber (`.timeline-slider`) layout-measurable so the Bitmovin-seek adapter can drive it
const CRUNCHYROLL_OUTER_CSS = `
  html, body {
    margin: 0 !important;
    padding: 0 !important;
    width: 100% !important;
    height: 100% !important;
    background: #000 !important;
  }
  *:not(:has(.video-player-wrapper)):not(.video-player-wrapper):not(.video-player-wrapper *) {
    display: none !important;
  }
  div[data-testid="player-controls-root"] {
    display: none !important;
  }
  .video-player-wrapper,
  .video-player,
  .player-container,
  .video-player-wrapper > *,
  .video-player > *,
  .player-container > * {
    position: absolute !important;
    inset: 0 !important;
    width: 100% !important;
    height: 100% !important;
    z-index: 9999999;
  }
  .video-player-wrapper video,
  .video-player video,
  .player-container video {
    width: 100% !important;
    height: 100% !important;
    object-fit: contain !important;
  }
  .video-player-wrapper *:not(:has(video)):not(video):not(:has(.timeline-slider)):not(.timeline-slider) {
    display: none !important;
  }
  .timeline-container,
  .timeline-container *,
  .timeline-slider {
    opacity: 0 !important;
    pointer-events: none !important;
  }
  /* shows only where the frame takes pointer events: the player's picture in picture control, armed */
  html, html * {
    cursor: pointer !important;
  }
`

// the layout is picked BEFORE the iframe mounts: moving the iframe between parents would tear the attached frame down
type Backend = 'detecting' | FknBackend

const VIDEO_TIMEOUT = 30_000
const waitForVideoElement = async (frame: Frame, isCancelled: () => boolean) => {
  const deadline = Date.now() + VIDEO_TIMEOUT
  while (!isCancelled() && Date.now() < deadline) {
    try {
      if (await frame.locator('video').exists()) {
        if (isCancelled()) return null
        return await frame.locator('video').videoElement()
      }
    } catch (err) {
      if ((err as Error | null)?.name === 'LocatorUnsupportedError') throw err
    }
    await new Promise(r => setTimeout(r, 100))
  }
  return null
}

const spin = keyframes`
  to { transform: rotate(360deg); }
`

const styles = css`
  position: relative;
  width: 100%;
  height: 100%;
  background: #000;
  /* The double-tap-to-fullscreen gesture otherwise word-selects the
     skin's labels/time readouts, flashing them blue. Player chrome isn't
     meant to be selected, so suppress it across the whole player. */
  user-select: none;
  -webkit-user-select: none;

  .cr-frame {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    border: none;
    background: #000;
    /* CR's own chrome is hidden, so the iframe must not swallow clicks -
       taps belong to the videojs gesture layer stacked above it. The one
       exception is picture-in-picture.ts, which lifts this while the
       player's picture in picture control is under the pointer. */
    pointer-events: none;
  }

  .overlay {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 1.6rem;
    padding: 0 1.6rem;
    background: #000;
    font-size: 1.4rem;
    text-align: center;
    color: rgba(255, 255, 255, 0.8);
    /* Above the skin's own layers (its controls/error dialog top out at
       z-index 20) so the login/loading screen fully covers them. */
    z-index: 30;
  }

  .login-button {
    padding: 0.8rem 2rem;
    background: #f47521;
    color: #fff;
    border: none;
    border-radius: 0.4rem;
    font-family: inherit;
    font-size: 1.4rem;
    font-weight: 600;
    cursor: pointer;

    &:hover {
      background: #e0651a;
    }

    &:disabled {
      opacity: 0.6;
      cursor: default;
    }
  }

  /* @banou/media-player's own buffering spinner (overlay.tsx), same box and centre, so when the video
     arrives still buffering the player's spinner takes over from this one without a jump */
  .loading-spinner {
    box-sizing: border-box;
    width: calc(4 * var(--mp-unit, 10px));
    height: calc(4 * var(--mp-unit, 10px));
    border-radius: 50%;
    border: 3px solid rgba(255, 255, 255, 0.25);
    border-top-color: #fff;
    animation: ${spin} 0.8s linear infinite;
  }
`

const CrunchyrollPlayer = ({ url, title, triedRelays = [], unlistedRelays, languages = {}, tracker }: PlayerProps) => {
  const intl = useIntl()
  const [mode, setMode] = useState<Backend>('detecting')
  const account = tracker && !connections.isConnected(CRUNCHYROLL_TRACKER_ID) ? tracker : undefined
  const synced = !!account && mode === 'cloud'
  const [iframe, setIframe] = useState<HTMLIFrameElement | null>(null)
  const [frame, setFrame] = useState<Frame | null>(null)
  const [loading, setLoading] = useState(true)
  const [loggedOut, setLoggedOut] = useState(false)
  const [error, setError] = useState<string>()
  const [unavailable, setUnavailable] = useState(false)
  // read at each attach and never rendered: an attach effect keyed on it would run on the iframe being replaced
  const excluded = useRef(triedRelays)
  const [remoteVideo, setRemoteVideo] = useState<RemoteVideoElement | null>(null)
  // the video the watch page may drive, once the languages it starts in are switched to
  const [exposed, setExposed] = useState<RemoteVideoElement | null>(null)
  const [reloadKey, setReloadKey] = useState(0)
  const [attachKey, setAttachKey] = useState(0)
  const [popupOpen, setPopupOpen] = useState(false)
  const [popupBlocked, setPopupBlocked] = useState(false)
  const popupInterval = useRef<ReturnType<typeof setInterval> | null>(null)
  const popupRef = useRef<Window | null>(null)
  const [windowOpen, setWindowOpen] = useState(false)
  const windowPending = useRef(false)
  const [tracks, setTracks] = useState<CrunchyrollTracks>()
  const [switching, setSwitching] = useState(0)
  const [thumbnails, setThumbnails] = useState<CrunchyrollThumbnails>()
  const chapters = useCrunchyrollChapters(url, remoteVideo)
  const pictureInPicture = useCrunchyrollPictureInPicture(frame, remoteVideo, iframe)
  const trackGeneration = useRef(0)
  const trackQueue = useRef({ generation: 0, tail: Promise.resolve() })
  const mounted = useRef(true)

  const invalidateTracks = useCallback(() => {
    const generation = trackGeneration.current + 1
    trackGeneration.current = generation
    trackQueue.current = { generation, tail: Promise.resolve() }
    setTracks(undefined)
    return generation
  }, [])

  const runTrackOperation = useCallback(<T,>(generation: number, operation: () => Promise<T>) => {
    if (trackQueue.current.generation !== generation) {
      return Promise.reject(new Error('Crunchyroll track operation cancelled'))
    }
    const queue = trackQueue.current
    const next = queue.tail.then(operation)
    queue.tail = next.then(() => {}, () => {})
    return next
  }, [])

  useEffect(() => () => {
    mounted.current = false
    trackGeneration.current += 1
  }, [])

  useEffect(() => {
    if (tracker === null) return
    let cancelled = false
    void detectBackend().then(detected => { if (!cancelled) setMode(account?.linked ? 'cloud' : detected) })
    return () => { cancelled = true }
  }, [tracker, account?.linked])

  useEffect(() => {
    if (!iframe || mode === 'detecting') return
    let cancelled = false
    Promise.resolve(mode === 'cloud' ? unlistedRelays : undefined)
      .then(unlisted => {
        for (const relay of unlisted ?? []) if (!excluded.current.includes(relay)) excluded.current = [...excluded.current, relay]
        if (cancelled) return undefined
        // the jar picks the backend, so the frame always runs on the one the layout was built for
        return attachFrame({
          iframe,
          domains: CRUNCHYROLL_DOMAINS,
          cookies: synced ? 'synced' : attachCookies(mode),
          // none: the viewer's default relay
          relay: excluded.current.length ? { exclude: excluded.current } : undefined,
          permissions: [
            { category: 'evaluation', reason: CRUNCHYROLL_PLAYER_REASON }
          ]
        })
      })
      .then(f => {
        if (!cancelled && f) setFrame(f)
      })
      .catch(err => {
        if (cancelled) return
        setLoading(false)
        // no relay left to try
        if (isRelayUnavailable(err)) {
          setUnavailable(true)
          return tellUnplayable()
        }
        console.error('Failed to attach Crunchyroll frame', err)
        setError(err?.message || intl.formatMessage({ id: 'Failed to load player', defaultMessage: 'Failed to load player' }))
      })
    return () => { cancelled = true }
  }, [iframe, mode, synced])

  // bumping attachKey remounts the iframe so attachFrame runs against a fresh element: the cloud backend refuses to re-attach an iframe it already attached
  const remount = useCallback(() => {
    setFrame(null)
    setError(undefined)
    setRemoteVideo(null)
    invalidateTracks()
    setLoggedOut(false)
    setLoading(true)
    setAttachKey(k => k + 1)
  }, [invalidateTracks])

  useEffect(() => {
    if (!frame) return
    let cancelled = false
    let settled = false
    const isSettled = () => cancelled || settled
    setLoading(true)
    setError(undefined)
    setLoggedOut(false)
    setRemoteVideo(null)
    invalidateTracks()
    const load = async () => {
      if (mode !== 'cloud') await frame.addStyleTag({ content: CRUNCHYROLL_OUTER_CSS })
      // on the cloud, auth before styling: the chrome CSS hides a page with no player, so a wall must surface the login prompt, not go black
      const state = await checkIsLoggedIn(frame, isSettled)
      if (isSettled()) return null
      if (!state) throw new Error(intl.formatMessage({ id: '{name} did not answer. Try again.', defaultMessage: '{name} did not answer. Try again.' }, { name: 'Crunchyroll' }))
      siteStatuses.record('crunchyroll', state.isLoggedIn ? 'signed-in' : 'signed-out')
      if (!state.isLoggedIn) return 'signed-out' as const
      if (synced) void frame.flushCookies({ signedIn: true }).catch(() => {})
      if (mode === 'cloud') await frame.addStyleTag({ content: CRUNCHYROLL_OUTER_CSS })
      return isSettled() ? null : waitForVideoElement(frame, isSettled)
    }
    ;(async () => {
      // 'commit', never 'load': a signed-out page loads a consent script (cdn.ketchjs.com, 1.9 MB) that took
      // 19 s through the relay and kept the page's load past the 30 s deadline (measured 2026-09-26), so the
      // page's own markers decide, read once the new document holds the frame
      await frame.goto(url, { waitUntil: 'commit' })
      if (cancelled) return
      const loaded = load()
      const unavailablePage = waitForUnavailablePage(frame, isSettled).then(async found => found ? 'unavailable' as const : loaded)
      const outcome = await Promise.race([loaded, unavailablePage]).finally(() => { settled = true })
      if (cancelled) return
      if (outcome === 'unavailable') {
        // undefined when no relay served the frame, as on the extension: there is no other one to try
        const served = relayOf(frame)
        if (served && !excluded.current.includes(served)) {
          excluded.current = [...excluded.current, served]
          remount()
          return
        }
        setLoading(false)
        setUnavailable(true)
        tellUnplayable()
        return
      }
      setLoading(false)
      if (outcome === 'signed-out') {
        setLoggedOut(true)
        return
      }
      if (!outcome) throw new Error(intl.formatMessage({ id: 'The episode did not load a player.', defaultMessage: 'The episode did not load a player.' }))
      // only once another relay plays it: an episode no relay serves says nothing about the show's next one
      for (const relay of excluded.current) if (!triedRelays.includes(relay)) tellTriedRelay(relay)
      setRemoteVideo(outcome)
    })().catch(err => {
      if (cancelled) return
      console.error('Failed to load Crunchyroll player', err)
      setError(err?.message || intl.formatMessage({ id: 'Failed to load player', defaultMessage: 'Failed to load player' }))
      setLoading(false)
    })
    return () => { cancelled = true }
  }, [frame, url, reloadKey, mode, invalidateTracks, remount, synced])

  useEffect(() => {
    if (!frame || !remoteVideo) return
    const generation = invalidateTracks()
    let cancelled = false
    const isCancelled = () => cancelled || !mounted.current || generation !== trackGeneration.current

    // A switch puts the reloaded stream back where it was when the switch began, which would undo the page's seek to
    // where the viewer stopped, so the page drives the player only once the first look listing tracks has switched to
    // them, a look failed, or discovery ended. Switched before the tracks are shown, so a watch party hears the
    // preferred track as where this player starts.
    let holding = true
    const expose = () => { if (!isCancelled()) setExposed(remoteVideo) }
    const prefer = async (tracks: CrunchyrollTracks) => {
      let next = tracks
      for (const kind of ['audio', 'subtitles'] as const) {
        const id = preferredSelection(kind, next, languages)
        if (id === undefined) continue
        setSwitching(count => count + 1)
        try {
          next = await selectCrunchyrollTrack(frame, remoteVideo, kind, id, isCancelled)
        } catch (err) {
          if (isCancelled()) throw err
          console.warn(`[cr] the preferred ${kind} track could not be selected:`, err)
          next = await discoverCrunchyrollTracks(frame, isCancelled)
        } finally {
          setSwitching(count => count - 1)
        }
      }
      return next
    }

    void (async () => {
      let lastError: unknown
      let discovered: CrunchyrollTracks | undefined
      for (let attempt = 0; attempt < 5 && !isCancelled(); attempt += 1) {
        try {
          discovered = await runTrackOperation(generation, async () => {
            const found = await discoverCrunchyrollTracks(frame, isCancelled)
            if (!holding || !(found.audio || found.subtitles)) return found
            holding = false
            return prefer(found)
          })
          lastError = undefined
          if (isCancelled()) return
          setTracks(discovered)
          if (!holding) expose()
          if (discovered.audio && discovered.subtitles) return
        } catch (err) {
          lastError = err
          holding = false
          expose()
        }
        await new Promise(resolve => setTimeout(resolve, 500))
      }
      if (!discovered && lastError) throw lastError
    })().then(
      () => {},
      err => { if (!isCancelled()) console.warn('[cr] track discovery failed:', err) },
    ).finally(expose)

    return () => { cancelled = true }
  }, [frame, remoteVideo, invalidateTracks, runTrackOperation])

  // once per loaded episode, since every load replaces remoteVideo and a BIF url is per episode. A
  // refusal of any kind leaves the seek preview showing the time only
  useEffect(() => {
    if (!frame || !remoteVideo) return
    let cancelled = false
    let loaded: CrunchyrollThumbnails | undefined
    loadCrunchyrollThumbnails(frame).then(
      next => {
        if (cancelled) return next.dispose()
        loaded = next
        setThumbnails(next)
      },
      err => { if (!cancelled) console.warn('[cr] seek thumbnails unavailable:', err) },
    )
    return () => {
      cancelled = true
      loaded?.dispose()
      setThumbnails(undefined)
    }
  }, [frame, remoteVideo])

  const trackSession = trackGeneration.current
  const selectTrack = useCallback((kind: CrunchyrollTrackKind, id: string | null) => {
    if (!frame || !remoteVideo) return Promise.reject(new Error('Crunchyroll player is not ready'))
    const isCancelled = () => !mounted.current || trackSession !== trackGeneration.current

    setSwitching(count => count + 1)
    return runTrackOperation(trackSession, async () => {
      try {
        const nextTracks = await selectCrunchyrollTrack(frame, remoteVideo, kind, id, isCancelled)
        if (isCancelled()) throw new Error('Crunchyroll track operation cancelled')
        setTracks(nextTracks)
      } catch (err) {
        if (!isCancelled()) {
          try {
            const currentTracks = await discoverCrunchyrollTracks(frame, isCancelled)
            if (!isCancelled()) setTracks(currentTracks)
          } catch {}
        }
        throw err
      }
    }).finally(() => setSwitching(count => count - 1))
  }, [frame, remoteVideo, runTrackOperation, trackSession])

  // Crunchyroll's own track shape is already a DelegatedSelection but for the callback name, so this
  // is a rename rather than a translation. The `select` promise is handed over unresolved on purpose:
  // a switch here drives Crunchyroll's menu and takes seconds, and the player's menu is the only
  // thing that can hold itself open, withhold the tick, and report a failure.
  //
  // Memoized for the same reason the media is: a fresh object every render re-publishes the whole
  // track list to the store on every paint.
  const subtitles = useMemo<DelegatedTracks | undefined>(
    () => tracks?.subtitles && {
      selection: { ...tracks.subtitles, select: (id: string | null) => selectTrack('subtitles', id) },
    },
    [tracks?.subtitles, selectTrack],
  )
  const audioTracks = useMemo<DelegatedTracks | undefined>(
    () => tracks?.audio && {
      selection: { ...tracks.audio, select: (id: string | null) => selectTrack('audio', id) },
    },
    [tracks?.audio, selectTrack],
  )
  const quality = useMemo<DelegatedTracks | undefined>(
    () => tracks?.quality && {
      selection: { ...tracks.quality, select: (id: string | null) => selectTrack('quality', id) },
    },
    [tracks?.quality, selectTrack],
  )

  const served = useMemo<EmbedTracks>(() => {
    const listOf = (selection: CrunchyrollTrackSelection | undefined) => selection && {
      ids: selection.options.filter(option => !option.disabled).map(option => option.id),
      selected: selection.selectedId,
    }
    return { subtitles: listOf(tracks?.subtitles), audio: listOf(tracks?.audio), busy: switching > 0 }
  }, [tracks, switching])
  useEffect(
    () => serveEmbedTracks(served, (kind, id) => { selectTrack(kind, id).catch(() => {}) }),
    [served, selectTrack],
  )

  // On a host without window support, a plain popup shares the player's browser session.
  const openPopup = useCallback(() => {
    if (popupInterval.current !== null) return
    const popup = globalThis.open(LOGIN_URL, '_blank', 'width=500,height=700')
    if (!popup) {
      setPopupBlocked(true)
      setLoading(false)
      return
    }
    setPopupBlocked(false)
    setPopupOpen(true)
    popupRef.current = popup
    const interval = setInterval(() => {
      if (!popup.closed) return
      clearInterval(interval)
      connections.connect(CRUNCHYROLL_TRACKER_ID)
      if (popupInterval.current === interval) popupInterval.current = null
      if (popupRef.current === popup) popupRef.current = null
      setPopupOpen(false)
      setReloadKey(k => k + 1)
    }, 500)
    popupInterval.current = interval
  }, [])

  const openLoginWindow = useCallback(() => {
    if (windowPending.current) return
    windowPending.current = true
    // An existing browser sign-in can still play. A new sign-in uses the account
    // window even with the extension, and saving the link switches the embed to it.
    const attempt = account?.begin()
    const signingIn = signInThroughWindow({
      url: LOGIN_URL,
      domains: CRUNCHYROLL_DOMAINS,
      ...attempt && { cookies: 'synced' as const },
      isSignedIn: crunchyrollSignedIn,
    })
    setPopupBlocked(false)
    setWindowOpen(true)
    signingIn
      .then(async outcome => {
        if (attempt?.signal.aborted) return
        if (outcome === 'authed') {
          if (!attempt) connections.connect(CRUNCHYROLL_TRACKER_ID)
          else if (await attempt.save() && !attempt.signal.aborted) channel.postMessage(CRUNCHYROLL_TRACKER_ID)
        }
        if (!mounted.current) return
        if (outcome === 'blocked') {
          setPopupBlocked(true)
          return
        }
        if (outcome === 'unsupported') {
          setError(intl.formatMessage({ id: 'The Crunchyroll sign-in window could not be opened here.', defaultMessage: 'The Crunchyroll sign-in window could not be opened here.' }))
          return
        }
        // the window is closed and its cookies committed by now, so the whole player iframe reloads
        if (outcome === 'authed') {
          remount()
          return
        }
        // 'closed' reloads too: a read can still be pending when the viewer closes a window that already signed in
        setLoggedOut(false)
        setLoading(true)
        setReloadKey(k => k + 1)
      }, err => {
        if (!mounted.current) return
        console.error('Crunchyroll sign-in window failed', err)
        setError(err?.message || intl.formatMessage({ id: 'The sign-in window failed', defaultMessage: 'The sign-in window failed' }))
      })
      .finally(() => {
        windowPending.current = false
        if (mounted.current) setWindowOpen(false)
      })
  }, [remount, account])

  // leave the popup itself open: closing it mid sign-in would abort the SSO before the shared session cookie is set
  useEffect(() => () => {
    if (popupInterval.current !== null) {
      clearInterval(popupInterval.current)
      popupInterval.current = null
    }
  }, [])

  useEffect(() => {
    if (popupInterval.current !== null) {
      clearInterval(popupInterval.current)
      popupInterval.current = null
      setPopupOpen(false)
    }
    setPopupBlocked(false)
  }, [url])

  const retry = useCallback(() => {
    if (popupRef.current !== null) {
      popupRef.current.close()
      popupRef.current = null
    }
    if (popupInterval.current !== null) {
      clearInterval(popupInterval.current)
      popupInterval.current = null
    }
    setPopupBlocked(false)
    setPopupOpen(false)
    remount()
  }, [remount])

  const plainPopup = (loggedOut || popupBlocked) && mode === 'extension' && !account && !hasNativeWindow()
  const overlay = (loading || error || popupBlocked || loggedOut || unavailable) && (
    <div className="overlay">
      {unavailable && intl.formatMessage({ id: 'This episode is not available on Crunchyroll in your region. Try another source.', defaultMessage: 'This episode is not available on Crunchyroll in your region. Try another source.' })}
      {loggedOut && !error && !popupBlocked && (
        <>
          {intl.formatMessage({ id: 'Sign in to {name} to watch.', defaultMessage: 'Sign in to {name} to watch.' }, { name: 'Crunchyroll' })}
          {plainPopup
            ? (
              <button className="login-button" onClick={openPopup} disabled={popupOpen}>
                {popupOpen ? intl.formatMessage({ id: 'Finish signing in the popup...', defaultMessage: 'Finish signing in the popup...' }) : intl.formatMessage({ id: 'Open {name} Login Page', defaultMessage: 'Open {name} Login Page' }, { name: 'Crunchyroll' })}
              </button>
            )
            : (
              <button className="login-button" onClick={openLoginWindow} disabled={windowOpen}>
                {windowOpen ? intl.formatMessage({ id: 'Finish signing in the window...', defaultMessage: 'Finish signing in the window...' }) : intl.formatMessage({ id: 'Sign in to {name}', defaultMessage: 'Sign in to {name}' }, { name: 'Crunchyroll' })}
              </button>
            )
          }
        </>
      )}
      {popupBlocked && !error && (
        <>
          {intl.formatMessage({ id: 'The login popup was blocked. Allow popups for this page and try again.', defaultMessage: 'The login popup was blocked. Allow popups for this page and try again.' })}
          <button className="login-button" onClick={plainPopup ? openPopup : openLoginWindow}>{intl.formatMessage({ id: 'Open {name} Login Page', defaultMessage: 'Open {name} Login Page' }, { name: 'Crunchyroll' })}</button>
        </>
      )}
      {error && (
        <>
          {error}
          <button className="login-button" onClick={retry}>{intl.formatMessage({ id: 'Retry', defaultMessage: 'Retry' })}</button>
        </>
      )}
      {loading && !error && !loggedOut && <div className="loading-spinner" role="status" aria-label={intl.formatMessage({ id: 'Loading', defaultMessage: 'Loading' })} />}
    </div>
  )

  return (
    <div css={styles}>
      {mode !== 'detecting' && (
        <CrunchyrollVideoJSPlayer
          title={title}
          remote={remoteVideo}
          frame={frame}
          subtitles={subtitles}
          audioTracks={audioTracks}
          quality={quality}
          thumbnails={thumbnails}
          chapters={chapters}
          pictureInPicture={pictureInPicture}
          expose={exposed === remoteVideo}
        >
          <iframe
            key={`${mode}-${attachKey}`}
            ref={setIframe}
            className="cr-frame"
            referrerPolicy="no-referrer"
            allow="encrypted-media; autoplay; fullscreen;"
          />
        </CrunchyrollVideoJSPlayer>
      )}
      {overlay}
    </div>
  )
}

export default CrunchyrollPlayer
