import type { Result } from '@banou/magni'

import { css } from '@emotion/react'
import { Music, X } from 'lucide-react'
import { useLayoutEffect, useRef, useState } from 'preact/hooks'
import { useIntl } from 'react-intl'

import { playerAudio, tabAudio } from '../../components/player/music-sample'
import { identify } from './identify'

const separator = '·'
const provider = 'Shazam'

const style = css`
  position: absolute;
  inset-block-start: max(1.2rem, env(safe-area-inset-top));
  inset-inline-end: 1.2rem;
  max-width: calc(100% - 2.4rem);
  max-height: calc(100% - 2.4rem);
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: .6rem;
  color: white;
  font-family: Montserrat, system-ui, sans-serif;
  font-size: 1.35rem;
  line-height: 1.4;
  pointer-events: none;

  button, a {
    font: inherit;
    color: inherit;
    cursor: pointer;
    border: none;
    border-radius: .7rem;
    display: inline-flex;
    gap: .7rem;
    align-items: center;
    justify-content: center;
    padding: .8rem 1rem;
    background: #ffffff17;
    overflow-wrap: anywhere;
    &:hover { background: #ffffff30; }
    &:focus-visible { outline: 2px solid white; outline-offset: -2px; }
  }
  svg { flex: none; }
  .music-trigger {
    pointer-events: auto;
    max-width: min(40rem, 100%);
    min-height: 3.6rem;
    font-weight: 600;
    background: #111c;
    bdi { min-width: 0; white-space: nowrap; text-overflow: ellipsis; overflow: hidden; }
    bdi:last-child { max-width: 44%; flex-shrink: 0; color: #ddd; }
    &:hover, &[aria-expanded=true] { background: #242424f5; }
  }
  @media (hover: hover) {
    .player-container:not(:hover) &:not(:focus-within) .music-trigger[aria-expanded=false] { opacity: 0; }
  }
  .music-panel {
    pointer-events: auto;
    width: min(29rem, 100%);
    padding: 1.2rem;
    background: #191919fa;
    box-shadow: 0 .3rem 1.5rem #0005;
    border-radius: .9rem;
    overflow: auto;
    overscroll-behavior: contain;
    overflow-wrap: anywhere;

    header { display: flex; align-items: center; gap: 1rem; justify-content: space-between; }
    header button { background: transparent; padding: .6rem; }
    p { margin: .6rem 0; color: #ddd; }
    bdi { display: block; }
    a { text-decoration: underline; padding: 0; background: transparent; }
    > button { margin-top: .5rem; width: 100%; font-weight: 600; }
  }
`

/** One request per click, owned by one episode and source. Closing always releases the capture. */
export const MusicControl = ({ embed }: { embed?: HTMLIFrameElement | null }) => {
  const intl = useIntl()
  const root = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const active = useRef<AbortController | undefined>(undefined)
  const [open, setOpen] = useState(false)
  const [phase, setPhase] = useState<'listening' | 'searching'>()
  const [result, setResult] = useState<Result>()
  const label = intl.formatMessage({ id: 'Identify music', defaultMessage: 'Identify music' })
  const close = intl.formatMessage({ id: 'Close', defaultMessage: 'Close' })
  const cancel = intl.formatMessage({ id: 'Cancel', defaultMessage: 'Cancel' })
  const song = result?.status === 'match' ? result.track : undefined
  const shazam = song?.url && /(^|\.)shazam\.com$/.test(new URL(song.url).hostname) ? song.url : undefined
  const match = song && [song.title, song.artist].join(' · ')
  const unheard = result?.status === 'error' && ['no-audio', 'sparse', 'too-short', 'unreadable', 'unsupported'].includes(result.reason)
  const status = phase === 'listening' ? intl.formatMessage({ id: 'Listening…', defaultMessage: 'Listening…' })
    : phase === 'searching' ? intl.formatMessage({ id: 'Searching...', defaultMessage: 'Searching...' })
    : result?.status === 'no-match' ? intl.formatMessage({ id: 'No results found.', defaultMessage: 'No results found.' })
    : unheard ? intl.formatMessage({ id: 'No audio detected.', defaultMessage: 'No audio detected.' })
    : result?.status === 'error' ? intl.formatMessage({ id: 'Search did not answer.', defaultMessage: 'Search did not answer.' })
    : undefined
  const stop = () => {
    active.current?.abort()
    active.current = undefined
    setPhase(undefined)
  }
  const dismiss = () => {
    stop()
    setResult(previous => previous?.status === 'match' ? previous : undefined)
    setOpen(false)
  }
  useLayoutEffect(() => {
    if (!open) return
    const outside = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) dismiss() }
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      dismiss()
      trigger.current?.focus({ preventScroll: true })
    }
    document.addEventListener('keydown', escape, true)
    document.addEventListener('pointerdown', outside)
    window.addEventListener('pagehide', dismiss)
    return () => {
      active.current?.abort()
      document.removeEventListener('keydown', escape, true)
      document.removeEventListener('pointerdown', outside)
      window.removeEventListener('pagehide', dismiss)
    }
  }, [open])

  const canShare = typeof navigator.mediaDevices?.getDisplayMedia === 'function'
  const direct = open && !(canShare && unheard) && playerAudio(embed)
  const share = !direct && canShare
  const start = async () => {
    if (active.current) return stop()
    const controller = active.current = new AbortController()
    const { signal } = controller
    setResult(undefined)
    setPhase('listening')
    const answer = await identify(direct || tabAudio, signal, () => setPhase('searching'))
    if (signal.aborted) return
    active.current = undefined
    setPhase(undefined)
    setResult(answer)
  }
  return (
    <div css={style} ref={root} data-music>
      <button className="music-trigger" type="button" ref={trigger} aria-label={match ?? label} title={match ?? label}
        aria-expanded={open} onClick={() => open ? dismiss() : setOpen(true)}>
        <Music size={19} aria-hidden="true"/>
        {song && <><bdi>{song.title}</bdi>{separator}<bdi>{song.artist}</bdi></>}
      </button>
      {open && (
        <div className="music-panel" role="group" aria-label={label}>
          <header>
            <strong>{label}</strong>
            <button type="button" aria-label={close} onClick={dismiss}><X size={17} aria-hidden="true"/></button>
          </header>
          <div role="status" aria-atomic="true">
            {song ? <p>
              <bdi><strong>{song.title}</strong></bdi>
              <bdi>{song.artist}</bdi>
              {shazam && <a href={shazam} target="_blank" rel="noopener noreferrer">{provider}</a>}
            </p> : status && <p>{status}</p>}
          </div>
          {!phase && (direct || share)
            ? <p>{intl.formatMessage({ id: 'Magni sends an 8-second audio fingerprint to Shazam.', defaultMessage: 'Magni sends an 8-second audio fingerprint to Shazam.' })}</p>
            : !phase && <p>{intl.formatMessage({ id: 'This browser can’t capture player audio.', defaultMessage: 'This browser can’t capture player audio.' })}</p>}
          {(direct || share || phase) && <button type="button" onClick={() => { void start() }}>
            {phase ? cancel : share ? intl.formatMessage({ id: 'Share tab audio', defaultMessage: 'Share tab audio' })
              : intl.formatMessage({ id: 'Listen', defaultMessage: 'Listen' })}
          </button>}
        </div>
      )}
    </div>
  )
}
