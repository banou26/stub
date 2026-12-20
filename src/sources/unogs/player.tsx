import type { Frame, RemoteVideoElement } from '@fkn/lib'

import type { PlayerProps } from '../players'

import { css } from '@emotion/react'
import { attachFrame, isExtensionExposed } from '@fkn/lib'
import { useCallback, useEffect, useState } from 'preact/hooks'
import { useIntl } from 'react-intl'

import NetflixVideoJSPlayer from './nf-videojs-player'

const NETFLIX_DOMAINS = [
  'netflix.com',
  'www.netflix.com',
  'nflxvideo.net',
  'nflxso.net',
  'nflxext.com',
  'nflximg.net',
  'assets.nflxext.com'
]

const NETFLIX_LOGIN_URL = 'https://www.netflix.com/login'

// selectors are best-effort: Netflix ships obfuscated, frequently-renamed classes
const NETFLIX_OUTER_CSS = `
  html, body {
    margin: 0 !important;
    padding: 0 !important;
    width: 100% !important;
    height: 100% !important;
    overflow: hidden !important;
    background: #000 !important;
  }
  /* Truly-unwanted chrome - collapse it entirely. */
  .watch-video--evidence-overlay-container,
  .watch-video--skip-content,
  .watch-video--nextEpisode-seamless-button,
  .watch-video--back-container,
  [data-uia="player-back-to-browse"],
  [data-uia="control-nav-back"],
  [data-uia="control-flag"] {
    display: none !important;
    pointer-events: none !important;
  }
  /* Keep the controls bar in LAYOUT (so the seek adapter can locate + click the
     [data-uia="timeline"] scrubber) but invisible and inert to real taps. NEVER
     display:none here, or the scrubber loses its box and the seek no-ops - mirrors
     Crunchyroll's opacity:0 timeline trick. The skin draws the visible controls. */
  [data-uia="controls-standard"],
  .watch-video--bottom-controls-container,
  .PlayerControlsNeo__layout,
  .PlayerControlsNeo__core-controls,
  .PlayerControlsNeo__button-control-row {
    opacity: 0 !important;
    pointer-events: none !important;
  }
  [data-uia="timeline"],
  [data-uia="timeline"] * {
    pointer-events: auto !important;
  }
  .watch-video,
  [data-uia="video-canvas"] {
    position: fixed !important;
    inset: 0 !important;
    width: 100% !important;
    height: 100% !important;
    z-index: 9999999 !important;
  }
  .watch-video video,
  [data-uia="video-canvas"] video {
    width: 100% !important;
    height: 100% !important;
    object-fit: contain !important;
  }
`

const waitForContentScript = async <T,>(fn: () => Promise<T>, retries = 10, delay = 500): Promise<T> => {
  for (let i = 0; i < retries; i++) {
    try {
      return await fn()
    } catch (err) {
      if (i === retries - 1 || !(err instanceof Error) || !err.message.includes('not registered')) throw err
      await new Promise(r => setTimeout(r, delay))
    }
  }
  throw new Error('unreachable')
}

// Netflix can leave its player and a stopped video mounted behind the error page.
// Test the visible interruption before treating either one as proof of playback.
const interruption = async (frame: Frame) => {
  const errors = frame.locator('[data-uia="error-container"], [data-uia="nfp-error"], .nfp-fatal-error-view')
  // A visibility check requires a matching element. Netflix also has an older error page
  // with the session code but no player error container.
  return (await errors.exists() && await errors.first().isVisible())
    || await frame.locator('body').getByText('F7111-1957-205002').exists()
}

const login = '[data-uia="header"] a[href*="/login"], [data-uia="login-field"], form[action*="/login"] input[type="password"]'

const styles = css`
  position: relative;
  width: 100%;
  height: 100%;
  background: #000;
  user-select: none;
  -webkit-user-select: none;

  .nf-frame {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    border: none;
    background: #000;
    /* Netflix's own chrome is hidden, so the iframe must not swallow taps -
       they belong to the skin's gesture layer stacked above it. */
    pointer-events: none;
  }

  /* Keep the attached frame in place so Netflix can finish its own Sign Out flow. */
  &[data-netflix-error] {
    .media-default-skin > :not(.nf-frame) { display: none !important; }
    .nf-frame { pointer-events: auto; z-index: 30; }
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
    z-index: 30;
  }

  .login-button {
    padding: 0.8rem 2rem;
    background: #e50914;
    color: #fff;
    border: none;
    border-radius: 0.4rem;
    font-family: inherit;
    font-size: 1.4rem;
    font-weight: 600;
    cursor: pointer;

    &:hover {
      background: #c11119;
    }
  }
`

const NetflixPlayer = ({ url }: PlayerProps) => {
  const intl = useIntl()
  const [iframe, setIframe] = useState<HTMLIFrameElement | null>(null)
  const [frame, setFrame] = useState<Frame | null>(null)
  const [interrupted, setInterrupted] = useState(false)
  const [loading, setLoading] = useState(true)
  const [loggedOut, setLoggedOut] = useState(false)
  const [error, setError] = useState<string>()
  const [remoteVideo, setRemoteVideo] = useState<RemoteVideoElement | null>(null)
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    if (!iframe) return
    let cancelled = false
    void (async () => {
      for (let attempt = 0; !cancelled; attempt++) {
        try {
          // The extension and Desktop can use native cookies. Cloud playback is unavailable.
          const f = await attachFrame({ iframe, domains: NETFLIX_DOMAINS, cookies: 'native' })
          if (cancelled) return
          setFrame(f)
          return
        } catch (err) {
          if (cancelled) return
          // with no extension the lib already showed its install prompt, so no retry shows it again
          if (!isExtensionExposed()) {
            setError(intl.formatMessage({ id: 'Netflix playback currently needs the FKN browser extension.', defaultMessage: 'Netflix playback currently needs the FKN browser extension.' }))
            setLoading(false)
            return
          }
          if (attempt >= 4) {
            console.error('Failed to attach Netflix frame', err)
            setError(err instanceof Error ? err.message : intl.formatMessage({ id: 'Failed to load player', defaultMessage: 'Failed to load player' }))
            setLoading(false)
            return
          }
          await new Promise(resolve => setTimeout(resolve, 300 * (attempt + 1)))
        }
      }
    })()
    return () => { cancelled = true }
  }, [iframe])

  useEffect(() => {
    if (!frame) return
    let cancelled = false
    setLoading(true)
    setError(undefined)
    setLoggedOut(false)
    setInterrupted(false)
    setRemoteVideo(null)
    ;(async () => {
      await frame.goto(url, { waitUntil: 'load' })
      await waitForContentScript(() => frame.addStyleTag({ content: NETFLIX_OUTER_CSS }))
      if (cancelled) return
      setLoading(false)
      let failures = 0
      let waiting = 0
      let playing = false
      let native = false
      while (!cancelled) {
        try {
          const failed = await interruption(frame)
          if (cancelled) return
          if (failed) {
            if (!native) {
              native = true
              playing = false
              setRemoteVideo(null)
              setInterrupted(true)
            }
          } else if (!playing) {
            const signedOut = await frame.locator(login).exists()
            if (cancelled) return
            if (signedOut) {
              setInterrupted(false)
              setLoggedOut(true)
              return
            }
            if (await frame.locator('video').exists()) {
              const video = await frame.locator('video').videoElement()
              if (cancelled) return
              native = false
              playing = true
              setInterrupted(false)
              setRemoteVideo(video)
            } else if (!native && ++waiting >= 50 && !await frame.locator('.watch-video, [data-uia="video-canvas"]').exists()) {
              if (!cancelled) setLoggedOut(true)
              return
            }
          }
          failures = 0
        } catch (error) {
          // A redirect during Sign Out briefly removes the document. The same frame follows it.
          if ((error as Error | null)?.name === 'LocatorUnsupportedError' || ++failures >= 10) {
            if (playing || native) return
            throw error
          }
        }
        await new Promise(resolve => setTimeout(resolve, playing ? 5000 : native ? 500 : 200))
      }
    })().catch(err => {
      if (cancelled) return
      console.error('Failed to load Netflix player', err)
      setError(err?.message ?? intl.formatMessage({ id: 'Failed to load player', defaultMessage: 'Failed to load player' }))
      setLoading(false)
    })
    return () => { cancelled = true }
  }, [frame, url, reloadKey])

  const openLogin = useCallback(() => {
    const popup = globalThis.open(NETFLIX_LOGIN_URL, '_blank', 'width=500,height=700')
    if (!popup) return
    const interval = setInterval(() => {
      if (!popup.closed) return
      clearInterval(interval)
      setReloadKey(k => k + 1)
    }, 500)
  }, [])

  const overlay = (loggedOut || error || loading) && (
    <div className="overlay">
      {loggedOut && (
        <>
          {intl.formatMessage({ id: 'Sign in to {name} to watch.', defaultMessage: 'Sign in to {name} to watch.' }, { name: 'Netflix' })}
          <button className="login-button" onClick={openLogin}>
            {intl.formatMessage({ id: 'Open {name} Login Page', defaultMessage: 'Open {name} Login Page' }, { name: 'Netflix' })}
          </button>
        </>
      )}
      {error && !loggedOut && error}
      {loading && !error && !loggedOut && intl.formatMessage({ id: 'Loading Netflix player...', defaultMessage: 'Loading Netflix player...' })}
    </div>
  )

  // the iframe is always mounted inside the skin's Container so attachFrame has it from the start
  return (
    <div css={styles} data-netflix-error={interrupted || undefined}>
      <NetflixVideoJSPlayer remote={remoteVideo} frame={frame}>
        <iframe
          ref={setIframe}
          className="nf-frame"
          referrerPolicy="no-referrer"
          allow="encrypted-media; autoplay; fullscreen;"
        />
      </NetflixVideoJSPlayer>
      {overlay}
    </div>
  )
}

export default NetflixPlayer
export { NETFLIX_DOMAINS, NETFLIX_OUTER_CSS }
