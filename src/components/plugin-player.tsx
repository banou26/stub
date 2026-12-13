import type { ExternalSubtitleSelection, RemoteExternalSubtitleTrack } from '@banou/media-player'
import type { RefObject } from 'preact'

import type { MountedPackage } from '@fkn/lib/packages'

import { css } from '@emotion/react'
import { packages } from '@fkn/lib'
import { useEffect, useRef, useState } from 'preact/hooks'
import { useIntl } from 'react-intl'

import type { PlaybackLink } from '../party/bridge'

import { STUB_SOURCE_PROTOCOL, type PluginSettings, type StubSource } from '../plugin-api'
import {
  pluginPlaybackLink,
  servePluginAutoplay,
  servePluginBrowseSubtitles,
  servePluginEpisodeNavigation,
  servePluginExternalSubtitles,
  servePluginFullscreen,
  servePluginSourceSwitch,
  type PlaybackSource,
} from '../party/plugin-link'
import { loadPluginValues } from '../plugin-list'
import { fromUri } from '../utils/uri'
import { viewerLanguages } from '../viewer-languages'
import { handValues } from '../worker/plugin-sources'

const style = css`
  position: relative;
  width: 100%;
  flex: 1;
  min-height: 0;
  background: #000;

  iframe {
    display: block;
    width: 100%;
    height: 100%;
    border: none;
  }

  .failed {
    position: absolute;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 2rem;
    text-align: center;
    background: #000;
    color: rgba(255, 255, 255, 0.55);
    font-size: 1.4rem;
  }
`

type PlayableSource = PlaybackSource & Pick<StubSource, 'play'> & { origin?: string }

type PluginPayload = PlayableSource & Pick<PluginSettings, 'configure'> & { sources?: PlayableSource[] }

export type PluginPlayerEpisodeNavigation = {
  previous?: string
  next?: string
  onStep: (direction: 'previous' | 'next') => void
}

export type PluginPlayerExternalSubtitles = {
  tracks: RemoteExternalSubtitleTrack[]
  load: (trackId: string) => Promise<string>
}

export type PluginPlayerSourceSwitch = {
  title?: string
  onRequest: () => void
}

export type PluginPlayerBrowseSubtitles = {
  title?: string
  onRequest: () => void
}

export type PluginPlayerProps = {
  /** the package, the same for the component's life: the page keys it on this */
  pluginUri: string
  /** the handle stub already holds for this release; the source reads whatever it put there */
  release: { uri: string, url?: string }
  /** The current title's categories, which may still be arriving when the source mounts. */
  categories?: readonly string[]
  onUnplayable: () => void
  /** the player's link once it is up, and undefined again when it goes; only for a source that serves one */
  onPlayback?: (link: PlaybackLink | undefined) => void
  /** what goes fullscreen when the player asks, for a source that hands its player's fullscreen over */
  stage?: RefObject<HTMLElement | null>
  /** previous/next episode controls served to the plugin's player without restarting playback */
  episodeNavigation?: PluginPlayerEpisodeNavigation
  /** quick source/subsource switch control served to the plugin's player without restarting playback */
  sourceSwitch?: PluginPlayerSourceSwitch
  /** subtitle browser action served to the plugin's player without restarting playback */
  browseSubtitles?: PluginPlayerBrowseSubtitles
  /** external subtitle tracks served to the plugin's player without restarting playback */
  externalSubtitles?: PluginPlayerExternalSubtitles
  /** one-shot request to activate an external subtitle track by id */
  externalSubtitleSelection?: ExternalSubtitleSelection
}

const NO_SUBTITLES: RemoteExternalSubtitleTrack[] = []

/**
 * Plays a release inside the source package's own frame.
 *
 * `mount` rather than `show`: the frame is ours, so it lays out in the player box, scrolls with the page
 * and fullscreens natively. `show` would paint it in FKN's overlay at the top of the stacking order,
 * which is fine for a modal picker and wrong for a player sitting in a page that has its own chrome
 * over it.
 *
 * The connection is this component's own, separate from the worker's: they are two documents of one
 * package, so calling `play` on the worker's connection would render into a frame nobody can see.
 *
 * The package's document is mounted for the first release and kept for the next ones, each played in
 * it in turn: WebKit lets a cross-origin frame move the keys only once the viewer has clicked in it or
 * in a frame inside it (WebKit 26.4 and 27.2, 2026-10-26), so a package mounted afresh for each episode
 * could never hand them on to the next one's player. A mount that failed is tried again for the next.
 */
export const PluginPlayer = ({ pluginUri, release, categories, onUnplayable, onPlayback, stage, episodeNavigation, sourceSwitch, browseSubtitles, externalSubtitles, externalSubtitleSelection }: PluginPlayerProps) => {
  const intl = useIntl()
  const slot = useRef<HTMLIFrameElement>(null)
  const [failed, setFailed] = useState(false)
  const [active, setActive] = useState<{ uri: string, url?: string, source: PlayableSource }>()
  // read at call time: effects below stay keyed on primitive/source values so closure updates do not replay
  const callbacks = useRef({
    onUnplayable,
    onPlayback,
    onStep: episodeNavigation?.onStep,
    onSourceSwitch: sourceSwitch?.onRequest,
    onBrowseSubtitles: browseSubtitles?.onRequest,
    loadSubtitle: externalSubtitles?.load,
  })
  callbacks.current = {
    onUnplayable,
    onPlayback,
    onStep: episodeNavigation?.onStep,
    onSourceSwitch: sourceSwitch?.onRequest,
    onBrowseSubtitles: browseSubtitles?.onRequest,
    loadSubtitle: externalSubtitles?.load,
  }
  const mounted = useRef<Promise<MountedPackage<PluginPayload>>>(undefined)
  // Sample at play time, including after a delayed mount. A metadata update alone must not restart a video.
  const anime = useRef<boolean | undefined>(undefined)
  anime.current = categories?.includes('ANIME') ? true
    : categories?.includes('MOVIE') || categories?.includes('SERIES') ? false
    : undefined

  useEffect(() => {
    const iframe = slot.current
    if (!iframe) return
    let done = false
    let attempt = 0
    let closes = 0
    let link: PlaybackLink | undefined
    let stopFullscreen: (() => void) | undefined
    let stopAutoplay: (() => void) | undefined
    const stop = () => {
      setActive(undefined)
      stopFullscreen?.()
      stopAutoplay?.()
      if (link) { link.dispose(); callbacks.current.onPlayback?.(undefined) }
      link = stopFullscreen = stopAutoplay = undefined
    }

    const run = async () => {
      const own = ++attempt
      const stale = () => done || own !== attempt
      setFailed(false)
      setActive(undefined)
      try {
        // the SAME contract tag the worker connects under. Both are stub asking for `stub-source@1`, and
        // this is the hop that renders the package into stub's own document, so it is the last one that
        // should arrive unnamed: a package reading `protocol` to decide what it serves would otherwise
        // see null here and have to guess.
        const mount = mounted.current ??= packages.mount<PluginPayload>(pluginUri, { iframe, protocol: STUB_SOURCE_PROTOCOL })
          .catch(error => { mounted.current = undefined; throw error })
        const connection = await mount
        if (stale()) return
        // the package's page started again (a reload, its own navigation, a library update): its old
        // connection is dead, so the release is played on a fresh mount. A page that closes again
        // before it plays is left: its frame is blanked and the player says it failed
        void connection.closed.then(() => {
          if (done || mounted.current !== mount) return
          mounted.current = undefined
          attempt++
          stop()
          if (++closes > 1) {
            void Promise.resolve(connection.unmount()).catch(() => {})
            setFailed(true)
          } else void run()
        })
        // one package may ship a family of sources, so the one that owns this release is picked by the
        // origin its uri carries. The single-source shape is the same payload without the list, which
        // is what every plugin written before source families sends.
        const { origin } = fromUri(release.uri as `${string}:${string}`)
        const payload = connection.remote
        // this document is not the one the worker's connection configured
        if (payload.configure) await handValues(payload.configure, loadPluginValues(pluginUri))
        if (stale()) return
        const source = payload.sources?.find(entry => entry.origin === origin) ?? payload
        const played = await source.play?.({
          uri: release.uri, url: release.url, languages: viewerLanguages(),
          ...anime.current === undefined ? {} : { anime: anime.current },
        })
        if (stale()) return
        // false is the source saying it cannot play THIS release, which is a fallback, not a failure
        if (!played) { callbacks.current.onUnplayable(); return }
        link = pluginPlaybackLink(source, iframe)
        if (link) callbacks.current.onPlayback?.(link)
        if (stage?.current) stopFullscreen = servePluginFullscreen(source, stage.current, window, iframe)
        stopAutoplay = servePluginAutoplay(source)
        closes = 0
        setActive({ uri: release.uri, url: release.url, source })
      } catch (error) {
        if (stale()) return
        console.warn(`Source '${pluginUri}' could not start playback:`, error)
        setFailed(true)
      }
    }
    void run()

    return () => {
      done = true
      stop()
    }
  }, [pluginUri, release.uri, release.url])

  const currentSource = active && active.uri === release.uri && active.url === release.url ? active.source : undefined
  const prevNav = episodeNavigation?.previous
  const nextNav = episodeNavigation?.next
  useEffect(() => {
    if (!currentSource) return
    return servePluginEpisodeNavigation(
      currentSource,
      { previous: prevNav ?? false, next: nextNav ?? false },
      direction => callbacks.current.onStep?.(direction),
    )
  }, [currentSource, prevNav, nextNav])

  const hasSourceSwitch = Boolean(sourceSwitch)
  const sourceSwitchTitle = sourceSwitch?.title
  useEffect(() => {
    if (!currentSource) return
    return servePluginSourceSwitch(
      currentSource,
      hasSourceSwitch ? (sourceSwitchTitle || true) : false,
      () => callbacks.current.onSourceSwitch?.(),
    )
  }, [currentSource, hasSourceSwitch, sourceSwitchTitle])

  const hasBrowseSubtitles = Boolean(browseSubtitles)
  const browseSubtitlesTitle = browseSubtitles?.title
  useEffect(() => {
    if (!currentSource) return
    return servePluginBrowseSubtitles(
      currentSource,
      hasBrowseSubtitles ? (browseSubtitlesTitle || true) : false,
      () => callbacks.current.onBrowseSubtitles?.(),
    )
  }, [currentSource, hasBrowseSubtitles, browseSubtitlesTitle])

  const tracks = externalSubtitles?.tracks ?? NO_SUBTITLES
  const lastSelectSeqRef = useRef<number | undefined>(undefined)
  const pendingSelectIdRef = useRef<string | null>(null)
  const selectId = externalSubtitleSelection?.id
  const selectSeq = externalSubtitleSelection?.seq
  if (selectId !== undefined && selectSeq !== undefined && lastSelectSeqRef.current !== selectSeq) {
    lastSelectSeqRef.current = selectSeq
    pendingSelectIdRef.current = selectId
  }

  useEffect(() => {
    if (!currentSource) return
    return servePluginExternalSubtitles(
      currentSource,
      tracks,
      trackId => callbacks.current.loadSubtitle?.(trackId) ?? Promise.reject(new Error('No subtitle loader')),
    )
  }, [currentSource, tracks])

  useEffect(() => {
    if (!currentSource || !pendingSelectIdRef.current) return
    const targetId = pendingSelectIdRef.current
    if (!tracks.some(track => track.id === targetId)) return
    pendingSelectIdRef.current = null
    void currentSource.selectExternalSubtitle?.(targetId)?.catch(() => {})
  }, [currentSource, tracks, selectId, selectSeq])

  useEffect(() => () => { void mounted.current?.then(connection => connection.unmount(), () => {}) }, [])

  return (
    <div css={style}>
      {/*
        Rendered unconditionally, and the failure message covers it rather than replacing it. The effect
        needs this ref to exist to mount at all, so swapping the frame out on failure would mean a source
        that failed once could never be retried, not even for a different release.

        The capabilities are granted HERE because permissions policy is read at navigation and is not
        inherited. The plugin passes the same set down to whatever player frame it nests inside itself,
        and it can only pass on what this frame was granted.

        SANDBOX FLAGS ARE THE SAME STORY and go one worse: a nested frame INHERITS this set and can only
        add to it, so a player two frames down cannot ask for anything back.

        Measured 2026-09-09 on Chrome 149 driving a three-frame nested player chain and clicking an
        external-open link inside the nested player frame:

          allow-scripts allow-same-origin            NOTHING HAPPENS. "Blocked opening external URL in a
                                                     new window because the request was made in a sandboxed
                                                     frame whose 'allow-popups' permission is not set", in
                                                     the console and nowhere else.
          + allow-popups                             the tab opens, still sandboxed: measured over the
                                                     same chain, a download is refused and a form
                                                     submit does nothing.
          + allow-popups-to-escape-sandbox           the tab opens as an ordinary page, and both work.

        So both flags are load bearing, because the player offers exactly those two links: one opens a
        page that navigates, the other saves a file.
      */}
      <iframe
        ref={slot}
        sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox"
        allow="fullscreen; autoplay; encrypted-media; cross-origin-isolated"
      />
      {failed ? <div className="failed">{intl.formatMessage({ id: 'This source could not start playback.', defaultMessage: 'This source could not start playback.' })}</div> : null}
    </div>
  )
}

export default PluginPlayer
