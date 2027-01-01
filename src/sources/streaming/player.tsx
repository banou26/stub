import type { Frame, RemoteVideoElement } from '@fkn/lib'
import type { PlayerProps } from '../players'
import type { resolveVideo } from './resolve'

import { css } from '@emotion/react'
import { attachFrame, createVideoElementHandle } from '@fkn/lib'
import { useCallback, useEffect, useRef, useState } from 'preact/hooks'
import { useIntl } from 'react-intl'

import { tellUnplayable } from '../../embed-unplayable'
import { attachCookies, detectBackend } from '../../utils/fkn-backend'
import HostedPlayer from '../hosted-player'
import { watchProviderVideo } from './player-controls'
import { regionalServices } from './services'

type Edition = NonNullable<Awaited<ReturnType<typeof resolveVideo>>>

const style = css`
  width: 100%;
  height: 100%;
  display: grid;
  place-items: center;
  background: #000;
  color: #fff;
  font-size: 1.4rem;
`

const credit = css`
  position: absolute;
  inset-block-start: .8rem;
  inset-inline-start: 1.2rem;
  max-width: 86%;
  color: white;
  font: 12px system-ui;
  padding: .3rem .6rem;
  background: #111c;
  pointer-events: auto;
  overflow-wrap: anywhere;
`

const media = css`
  display: block;
  width: 100%;
  height: 100%;
  border: none;
`

const Film = ({ edition, fail }: { edition: Edition, fail: () => void }) => {
  const element = useRef<HTMLVideoElement>(null)
  const [remote, setRemote] = useState<RemoteVideoElement | null>(null)
  useEffect(() => {
    const video = element.current!
    if (!video.canPlayType('video/webm')) return fail()
    let stopped = false
    const timer = setTimeout(fail, 20_000)
    const ready = () => {
      clearTimeout(timer)
      // Stub's volume and party wrappers use a Proxy. A native element refuses its getters
      // through a Proxy, so the local film uses the same FKN handle as the sites' videos.
      setRemote(createVideoElementHandle(video))
      void video.play().catch(error => {
        // An immediate pause or seek can abort play() after the viewer already has a picture.
        if (!stopped && error?.name !== 'NotAllowedError' && error?.name !== 'AbortError') fail()
      })
    }
    video.addEventListener('loadeddata', ready, { once: true })
    video.addEventListener('error', fail, { once: true })
    video.src = edition.url
    return () => {
      stopped = true
      clearTimeout(timer)
      video.removeEventListener('loadeddata', ready)
      video.removeEventListener('error', fail)
      video.pause()
      video.removeAttribute('src')
      video.load()
    }
  }, [edition, fail])

  const attribution = <a css={credit} href={edition.creditUrl} target="_blank" rel="noopener noreferrer">{edition.attribution}</a>
  return (
    <HostedPlayer remote={remote} frame={null} video={{ video: 'video' }} overlay={attribution} controls={!!remote}>
      <video css={media} crossOrigin="anonymous" playsInline preload="auto" ref={element}/>
    </HostedPlayer>
  )
}

const Provider = ({ edition, title, fail, account }: { edition: Edition, title?: string, fail: () => void, account: boolean }) => {
  const element = useRef<HTMLIFrameElement>(null)
  const [frame, setFrame] = useState<Frame | null>(null)
  const [remote, setRemote] = useState<RemoteVideoElement | null>(null)
  const address = new URL(edition.url)
  const nfb = ['www.nfb.ca', 'www.onf.ca'].includes(address.hostname) && address.pathname.endsWith('/embed/player/')
  useEffect(() => {
    const iframe = element.current!
    let stopped = false
    let stop: (() => void) | undefined
    const open = async () => {
      const cookies = attachCookies(await detectBackend())
      if (stopped) return
      const attached = await attachFrame({
        iframe,
        domains: [address.hostname],
        cookies,
        ...cookies === 'native' && !account ? { signIn: false } : {},
      })
      if (stopped) return
      await attached.goto(address.href, { waitUntil: 'commit', timeout: 20_000 })
      if (stopped) return
      setFrame(attached)
      stop = watchProviderVideo(attached, nfb, setRemote)
    }
    void open().catch(() => { if (!stopped) fail() })
    return () => {
      stopped = true
      stop?.()
    }
  }, [edition, fail, account])

  // Keep the iframe at the same position when the controls change. Moving it reloads the publisher.
  return (
    <HostedPlayer remote={remote} frame={frame} video={{ video: 'video' }} title={remote ? title ?? edition.title : undefined} controls={!!remote}>
      <iframe css={media} ref={element} title={edition.title} referrerPolicy="no-referrer"
        style={{ pointerEvents: remote && nfb ? 'none' : undefined }} allow="autoplay; fullscreen; encrypted-media; picture-in-picture"/>
    </HostedPlayer>
  )
}

const Selection = ({ sourceUri, url, title }: PlayerProps) => {
  const intl = useIntl()
  const [edition, setEdition] = useState<Edition | null>()
  const fail = useCallback(() => {
    setEdition(null)
    tellUnplayable()
  }, [])
  const origin = sourceUri.split(':')[0]!
  const commons = origin === 'wikicommons'
  const account = Boolean(regionalServices.get(origin)?.account)
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    const resolve = async () => {
      const { resolveVideo } = await import('./resolve')
      if (signal.aborted) return
      const item = await resolveVideo(origin, sourceUri, url, undefined, signal)
      if (!item || signal.aborted) return
      const address = new URL(item.url)
      if (address.protocol !== 'https:' || address.username || address.password || address.port) return
      if (commons) {
        if (address.hostname !== 'upload.wikimedia.org' || !address.pathname.toLowerCase().endsWith('.webm') ||
          !item.attribution || item.creditUrl !== url || new URL(url).origin !== 'https://commons.wikimedia.org') return
      } else if (new URL(url).origin !== address.origin) return
      return item
    }
    void resolve().catch(() => undefined).then(item => {
      if (signal.aborted) return
      if (item) setEdition(item)
      else fail()
    })
    return () => controller.abort()
  }, [sourceUri, url])

  if (!edition) return <div css={style} role="status">{edition === null
    ? intl.formatMessage({ id: 'Failed to load player', defaultMessage: 'Failed to load player' })
    : intl.formatMessage({ id: 'Loading...', defaultMessage: 'Loading...' })}</div>
  return commons ? <Film edition={edition} fail={fail}/> : <Provider edition={edition} fail={fail} title={title} account={account}/>
}

/** Each selection validates its release before opening a page or file. Late title changes preserve playback. */
const StreamingPlayer = (props: PlayerProps) => <Selection key={JSON.stringify([props.sourceUri, props.url])} {...props}/>

export default StreamingPlayer
