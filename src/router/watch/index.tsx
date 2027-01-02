import type { RouteParams } from '../path'
import type { CatalogItem } from '../../plugin-sdk'
import type { WatchSource } from '../../components/source-selector'

import { css } from '@emotion/react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks'
import { useIntl } from 'react-intl'
import { useSubscription } from 'urql'
import { Link, useLocation, useParams, useSearch } from 'wouter'

import { fetchRemoteCatalogItems, remoteAccount, remotePicker, remotePlayer, runRemoteCatalogAction } from '../../worker'

import { OriginFilter } from '../../generated/graphql'
import { gql } from '../../generated'
import { pluginAccounts } from '../../plugin-accounts'
import { builtInSources, NON_WATCH_ORIGINS } from '../../sources/built-in'
import { crunchyrollEpisodeId, skipEventsToChapters, useSkipEvents } from '../../sources/crunchyroll/skip-events'
import { readDisabledSources, watchDisabledSources } from '../../sources/disabled-sources'
import { regionalServices } from '../../sources/streaming/services'
import { canPlay, EXTENSION_ONLY_ORIGINS, PLAYABLE_ORIGINS, playbackRequirement, sourceAccess } from '../../sources/playable'
import { playOrder, readPlayOrder, watchPlayOrder } from '../../sources/play-order'
import { useSetting } from '../../utils/use-setting'
import { safeHttpUrl } from '../../utils/url'
import { readWatchSourceView, setWatchSourceView, watchWatchSourceView } from '../../utils/watch-source-view'
import { addExtension, canAddExtension, detectBackend, type FknBackend } from '../../utils/fkn-backend'
import SourceBrowser from '../../components/source-browser'
import SourcePopup from '../../components/source-popup'
import QuickSourceSwitcher from '../../components/quick-source-switcher'
import SubtitleBrowser, { type SubtitleBrowserPluginPicker } from '../../components/subtitle-browser'
import SubtitlePluginPopup from '../../components/subtitle-plugin-popup'
import PluginPlayer from '../../components/plugin-player'
import { usePlayerFrame } from '../../components/player/frame'
import PartyPlayback from '../../components/party-playback'
import PartyArrival from '../../components/party-arrival'
import { PartyPositions } from '../../components/party-positions'
import Placeholder from '../../components/placeholder'
import ShareButton from '../../components/share-button'
import MediaTracking from '../../components/media-tracking'
import { labelsOf } from '../../social/choices'
import MediaSeasons, { firstSeasonRedirect } from '../../components/media-seasons'
import { attachPlaybackBridge, type PlaybackLink } from '../../party/bridge'
import { useParty } from '../../party/use-party'
import { MusicControl } from './music'
import { Minimize, MiniplayerBar, miniplayerStyle, type WatchViewport } from './miniplayer'
import { serveEmbedEpisodeNavigation } from '../../embed-episode'
import { serveEmbedExternalSubtitles } from '../../embed-subtitles'
import { serveEmbedSourceSwitch } from '../../embed-source-switch'
import { serveEmbedFullscreen } from '../../embed-fullscreen'
import { hearTrackLanguages, trackLanguagesParams } from '../../embed-languages'
import { hearTriedRelays, triedRelaysParams } from '../../embed-relays'
import { hearUnplayable } from '../../embed-unplayable'
import { serveEmbedTitle } from '../../embed-title'
import { embedTracks, type TracksLink } from '../../embed-tracks'
import { entryLabel, entryLabelParts, isSingleFilm } from '../../utils/episode-label'
import { hideEpisodeSpoilers } from '../../utils/episode-spoilers'
import { autoSkipSegments, skipFiller } from '../../utils/episode-skips'
import { readAutoplay, watchAutoplay } from '../../utils/autoplay'
import { useNow } from '../../utils/use-now'
import { useDocumentTitle } from '../../utils/use-document-title'
import { useDisplayTitle } from '../../utils/use-title-preference'
import { declaredAccess, usePluginStatuses } from '../../utils/use-plugin-statuses'
import { AggregatedUri, asAggregatedUri, extractAggregatedUriOrigin, fromAggregatedUri, fromUri, matchAggregatedUris, decodeRouteUri, routeMediaUri } from '../../utils/uri'
import { Episodes, EpisodesPlaceholder, episodeProgress, useTrackingSummary } from '../home/media-details'
import { unreleasedOf } from '../home/episodes'
import { currentMedia, notKept } from '../home/modal-media'
import { isMovieMedia } from '../home/movie'
import NotFound from '../not-found'
import { getRoutePath, Route } from '../path'
import { foundSignedIn, missingPlan, neverSignedIn as neverSignedInTo, offersSignIn } from '../settings/accounts'
import { crunchyroll, prime, sites, status } from '../settings/wiring'
import { firstPermissions } from '../../tracking/permission-batch'
import { bestSource, playPick, useAutoPick, type Ways } from './auto-pick'
import { EpisodeTabs, FilmComments, useWatchComments } from './comments'
import { useExternalSubtitles } from './external-subtitles'
import { useFallbackEnding } from './fallback-ending'
import { useAutoSkip } from './auto-skip'
import { adjacentRun, isFiller, neighbours, sourceFor } from './neighbours'
import { hasEnding } from '../../utils/next-offer'
import NoSource from './no-source'
import SourceChecks from './source-checks'
import { startOf, useResume } from './resume'
import { useWatchLiveActivity } from './live-activity'
import UpNext from './up-next'

/**
 * The episode rows this episode claims to BE, unwrapped from their edges.
 *
 * Everything on this page routes into PLAYBACK: a uri picked here is handed to the player and to the
 * embed. A node that is only PART_OF this episode would play a different one, so it is filtered out
 * rather than merely unhandled. No source emits a PART_OF episode handle today; the filter is here so
 * that the day one does it shows up as a missing row rather than a wrong stream.
 */
const playableHandlesOf = <T extends { relation: string, node: unknown }>(handles: T[] | undefined) =>
  (handles ?? []).filter(handle => handle.relation === 'SAME_AS').map(handle => handle.node as T['node'])

// A source the address names but this session has not matched to the episode (a shared link, or the
// reload a click used to be) still plays when its watch url follows from its id.
const watchUrl = (origin: string, id: string) =>
  origin === 'nf' && /^\d+$/.test(id) ? `https://www.netflix.com/watch/${id}` : undefined

const GET_WATCH_MEDIA = gql(`
  subscription GetWatchMedia($input: MediaInput!) {
    media(input: $input) {
      _id
      uri
      origin
      id
      titles {
        language
        title
      }
      covers {
        url
      }
      type
      categories
      genres
      tags
      spoilerTags
      isAdult
      episodeCount
      status
      startDate
      settled
      nextAiringEpisode {
        episodeNumber
        airingAt
      }
      airingSchedule {
        episodeNumber
        airingAt
      }
      seasons {
        number
        uri
      }
      relations {
        relation
        format
        node {
          _id
          uri
        }
      }
      episodes {
        ...EpisodeFragment
        episodeNumber
        filler
        recap
        releaseDate
        runtime
        averageScore
        titles {
          title
        }
        shortDescriptions {
          language
          shortDescription
        }
        thumbnails {
          url
        }
        handles {
          relation
          node {
            _id
            uri
            origin
            id
            url
            mediaUri
            episodeNumber
            releaseDate
            titles {
              title
            }
            shortDescriptions {
              language
              shortDescription
            }
            thumbnails {
              url
            }
            videoQualities
            audioQualities
            audioLanguages
            subtitleLanguages
          }
        }
      }
      handles {
        relation
        node {
          ...MediaFragment
          handles {
            relation
            node {
              ...MediaFragment
              episodes {
                ...EpisodeFragment
              }
            }
          }
          episodes {
            ...EpisodeFragment
            episodeNumber
          }
        }
      }
    }
  }
`)

const GET_WATCH_ORIGINS = gql(`
  subscription GetWatchOrigins($input: OriginPageInput!) {
    originPage(input: $input) {
      nodes {
        id
        url
        name
        icon
        color
        isApiOnly
      }
    }
  }
`)

/** The run of episodes beside the one playing, while `uri` names it. */
const useRun = (uri: string | undefined, episodeGuide = false) => {
  const [state] = useSubscription({ query: GET_WATCH_MEDIA, variables: { input: { uri: uri ?? '', episodeGuide } }, pause: !uri })
  return currentMedia(state, uri)
}

const style = css`
  display: flex;
  flex-direction: column;
  /* The bar is fixed, so it takes no room in the flow and every other route pads itself out from
     under it. This one has to as well: without the reservation the header floats over the top strip
     of the player, which is exactly where the source puts its own title and controls. */
  padding-top: var(--stub-header-height);
  color: var(--stub-text, #fff);

  /* The player and the episode's row fill the first screen, the player giving up height to the row
     rather than going past 16:9, and the sources follow below, so a source never takes its height from
     the video. Not on a window too short to keep 20rem of player above the row, where the row would
     spill over the sources. */
  .watch-container {
    display: flex;
    flex-direction: column;

    @media (min-height: 600px) {
      max-height: calc(100vh - var(--stub-header-height));
    }
  }

  /* What goes fullscreen, so that the fullscreen outlasts the player in it. Outside fullscreen it draws no box of its
     own, and what it holds is laid out as the page's own; with no box it still goes fullscreen (Chrome 155, Firefox 157,
     WebKit 26.4, 2026-10-26, tests/watch-stage.spec.ts). */
  .stage {
    display: contents;
    color: #fff;
    color-scheme: dark;
  }

  .stage:fullscreen {
    display: flex;
    flex-direction: column;
    background: #000;

    > .player-container {
      flex: 1;
      aspect-ratio: auto;
      min-height: 0;
      max-height: none;
    }
  }

  /* the episode, in fullscreen while no player is in the stage yet */
  .episode-card {
    display: none;
  }

  .stage:fullscreen > .episode-card:only-child {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 1.6rem;
    font-size: 2rem;
    font-weight: 600;

    img {
      width: min(48rem, 60vw);
      border-radius: 1rem;
    }
  }

  .player-container {
    position: relative;
    display: flex;
    flex-direction: column;
    /* Firefox otherwise takes the width from the ratio and the column's height before the column
       shrinks it, 1838 of 2000 px (Firefox 157, 2026-10-26) */
    width: 100%;
    aspect-ratio: 16 / 9;
    min-height: 20rem;
    max-height: calc(100vh - var(--stub-header-height));

    /* With two control rows, Skip Ending reaches 178px from the bottom. Leave 8px
       between it and the music button, including while the player is loading. */
    @media (pointer: coarse) and (max-width: 430px) {
      min-height: max(20rem, calc(186px + 3.6rem + max(1.2rem, env(safe-area-inset-top)) + env(safe-area-inset-bottom)));
    }

    &.holding {
      border-radius: 0;
    }

    &.still {
      background: #000;

      img {
        flex: 1;
        min-height: 0;
        width: 100%;
        object-fit: cover;
      }
    }
  }

  /* The prompt in the player's place starts at the player's 16:9 and grows to fit what it holds where that is too
     short, as on a phone. Not by the ratio itself: a flex item's automatic minimum is then the ratio's height,
     and min-content is too, so it neither grows nor gives the row its height (Chrome 155, 2026-10-26). */
  .no-source {
    aspect-ratio: auto;
    flex-basis: calc(100vw * 9 / 16);
    min-height: auto;
  }

  .fix {
    align-items: center;
    justify-content: center;
    background: #000;

    button {
      margin: 0 1.6rem;
      padding: 0.8rem 2rem;
      border: none;
      border-radius: 0.6rem;
      background: #fff;
      color: #000;
      font-family: inherit;
      font-size: 1.4rem;
      font-weight: 600;
      cursor: pointer;
    }
  }

  .watch-body {
    width: 100%;
    max-width: 2200px;
    margin: 0 auto;
    box-sizing: border-box;
    display: flex;
    flex-direction: column;

    @media (min-width: 1024px) {
      &.with-episodes {
        display: grid;
        grid-template-areas: 'episodes sources';
        grid-template-columns: minmax(0, 1fr) minmax(34rem, 42%);
        align-items: start;
        gap: 0 2.4rem;
        reading-flow: grid-rows;
      }

      &.with-episodes > .watch-info.episodes {
        grid-area: episodes;
        padding-inline-end: 0;
        padding-top: 0.8rem;
      }

      &.with-episodes > .watch-info.sources {
        grid-area: sources;
        padding-inline-start: 0;
      }
    }
  }

  .watch-info {
    padding: 1.6rem 2.4rem;
    width: 100%;
    max-width: 2200px;
    margin: 0 auto;
    box-sizing: border-box;
    min-width: 0;

    &.sources {
      padding-top: 0.8rem;
      padding-bottom: 4rem;
    }

    &.episodes {
      display: flex;
      flex-direction: column;
      gap: 4rem;
      padding-top: 0;
      padding-bottom: 4rem;

      h2:not([role="presentation"]) {
        margin: 0 0 1.5rem;
        font-size: 2rem;
      }
    }
  }

  /* Previous at the far left, Next at the far right, the episode between them; below 1100px, where the
     two would squeeze the title and tracking into a narrow column, they sit side by side under it */
  .episode-row {
    display: grid;
    grid-template-areas: 'prev main next';
    grid-template-columns: auto minmax(0, 1fr) auto;
    align-items: stretch;
    /* Tab in the order drawn: the page lists Previous, the episode and Next as a wide window draws
       them, and the stacked layout, which draws the episode first, needs the grid's rows (Chrome 137) */
    reading-flow: grid-rows;

    @media (max-width: 1100px) {
      grid-template-areas: 'main main' 'prev next';
      grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
      gap: 1.2rem 1rem;
    }
  }

  .episode-main {
    grid-area: main;
    display: flex;
    flex-direction: column;
    gap: 1rem;
    min-width: 0;
  }

  .episode-info {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 0.4rem 1rem;
    /* Montserrat's own, set so that a line in a fallback font is as tall, and so is the 1lh of a line's placeholder */
    line-height: 1.22;

    &:has(> .minimize) { grid-template-columns: minmax(0, 1fr) auto auto; }
    & > .minimize { grid-area: 1 / 2 / span 2; align-self: center; }
    & > .share { grid-area: 1 / -2 / span 2; }

    .episode-title {
      font-size: 1.8rem;
      font-weight: 600;

      /* a film's, where its title opens its page */
      & > a {
        color: inherit;

        &:hover {
          text-decoration: underline;
        }
      }
    }

    .episode-title > .pending {
      width: min(24rem, 60vw);
      height: 1lh;
    }

    .media-title {
      justify-self: start;
      font-size: 1.4rem;
      color: var(--stub-muted, rgba(255, 255, 255, 0.6));

      &:hover {
        color: var(--stub-text, #fff);
        text-decoration: underline;
      }
    }

    .media-title.pending {
      width: min(16rem, 40vw);
      height: 1lh;
    }
  }

  /* the trackers, score, status and episodes run on from the title's left edge, where the row
     elsewhere sits at its right end */
  .tracking .tracking-compact {
    margin-top: 0;

    .row, .platforms {
      justify-content: flex-start;
    }

    @media (min-width: 1101px) and (max-width: 1559px) {
      .platforms { column-gap: 0.6rem; }
    }
  }

  .episode-step {
    display: flex;
    align-items: center;
    gap: 1rem;
    min-width: 18rem;
    max-width: 24rem;
    padding: 1.2rem 2rem;
    border: 1px solid var(--stub-edge, rgba(255, 255, 255, 0.08));
    border-radius: 1rem;
    background: var(--stub-surface, rgb(28, 28, 30));
    color: var(--stub-text, #fff);
    text-decoration: none;
    transition: background 0.15s ease;

    /* Keep five tracker chips beside the episode controls on a laptop. */
    @media (min-width: 1101px) and (max-width: 1559px) {
      max-width: 21rem;
      padding-inline: 1.1rem;
    }

    &:hover {
      background: var(--stub-hover, rgb(34, 34, 37));
    }

    &.previous {
      grid-area: prev;
      margin-inline-end: 2rem;
    }

    &.next {
      grid-area: next;
      justify-content: flex-end;
      margin-inline-start: 2rem;
      text-align: end;

      .step-target {
        justify-content: flex-end;
      }
    }

    svg {
      flex-shrink: 0;
      width: 2.8rem;
      height: 2.8rem;
    }

    .step {
      display: flex;
      flex-direction: column;
      gap: 0.2rem;
      min-width: 0;
    }

    .step-label {
      font-size: 1.6rem;
      font-weight: 700;
      /* a word longer than a phone's half of the row, as some languages' are, wraps inside it */
      overflow-wrap: anywhere;
    }

    .step-target {
      display: flex;
      min-width: 0;
      overflow: hidden;
      font-size: 1.2rem;
      color: var(--stub-muted, rgba(255, 255, 255, 0.6));
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .step-prefix {
      flex-shrink: 0;
      white-space: pre;
    }

    .step-title {
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    @media (max-width: 1100px) {
      min-width: 0;
      max-width: none;
      padding: 1rem 1.2rem;

      &.previous,
      &.next {
        margin: 0;
      }
    }
  }
`

type EpisodeLink = { href: string, title?: string, parts?: ReturnType<typeof entryLabelParts> }

const EpisodeStep = ({ link, previous = false }: { link: EpisodeLink, previous?: boolean }) => {
  const intl = useIntl()
  return (
    <Link className={`episode-step ${previous ? 'previous' : 'next'}`} href={link.href} title={link.title}>
      {previous ? <ChevronLeft/> : undefined}
      <span className="step">
        <span className="step-label">
          {previous ? intl.formatMessage({ id: 'Previous episode', defaultMessage: 'Previous episode' }) : intl.formatMessage({ id: 'Next episode', defaultMessage: 'Next episode' })}
        </span>
        {
          link.title
            ? (
              <span className="step-target">
                {
                  link.parts
                    ? (
                      <>
                        {link.parts.prefix ? <span className="step-prefix">{link.parts.prefix}</span> : undefined}
                        <span className="step-title" dir="auto">{link.parts.title}</span>
                        {link.parts.suffix ? <span className="step-prefix">{link.parts.suffix}</span> : undefined}
                      </>
                    )
                    : link.title
                }
              </span>
            )
            : undefined
        }
      </span>
      {previous ? undefined : <ChevronRight/>}
    </Link>
  )
}

const Watch = ({ viewport }: { viewport?: WatchViewport, params?: unknown } = {}) => {
  const intl = useIntl()
  const docked = viewport?.docked
  const miniLabel = intl.formatMessage({ id: 'Miniplayer', defaultMessage: 'Miniplayer' })
  const rawParams = useParams<RouteParams['WATCH']>()
  // wouter hands the segments through undecoded, and an encoded uri is a page that never subscribes
  const params = {
    ...rawParams,
    mediaUri: routeMediaUri(rawParams.mediaUri),
    episodeUri: decodeRouteUri(rawParams.episodeUri),
    sourceUri: decodeRouteUri(rawParams.sourceUri),
  }
  const [, navigate] = useLocation()
  const embedFrame = usePlayerFrame()
  const stage = useRef<HTMLDivElement>(null)
  // the player the page can hear and move, from whichever of the two below is up, and the source it plays
  const [playback, setPlayback] = useState<{ link: PlaybackLink, sourceUri?: string }>()
  const [tracksLink, setTracksLink] = useState<TracksLink | undefined>(undefined)

  const [watchMedia] = useSubscription({
    query: GET_WATCH_MEDIA,
    variables: { input: { uri: params.mediaUri, episodeGuide: true } },
    pause: !params.mediaUri
  })

  const media = watchMedia.data?.media
  const episode = useMemo(
    () =>
      media?.episodes?.find(ep =>
        // BOTH SPELLINGS: a one-row episode's uri is `ag:(<row uri>)` now that the singleton path is
        // gone, while a saved or shared `/watch` path still names the row itself
        ep.uri && params.episodeUri
          ? matchAggregatedUris(
            asAggregatedUri(ep.uri) as AggregatedUri,
            asAggregatedUri(params.episodeUri) as AggregatedUri
          )
          : false
      )
      // an address names few of an episode's rows, and those can leave its list while the release it plays is still on it
      ?? media?.episodes?.find(ep => playableHandlesOf(ep.handles).some(handle => handle.uri === params.sourceUri)),
    [media?.episodes, params.episodeUri, params.sourceUri]
  )

  const trackingOnly = missingPlan('cr', status)
  // Keep the episode from a saved link. An account without Premium cannot play any of its releases.
  const selectedSourceUri = trackingOnly && params.sourceUri?.startsWith('cr:') ? undefined : params.sourceUri
  // Handed out on its own source only: on the render naming the next one, the last player is still up
  // until its effect closes it, and a link tells each new listener where its player is.
  const playbackLink = playback?.sourceUri === selectedSourceUri ? playback?.link : undefined
  const episodeHandles = useMemo(() => {
    const own = playableHandlesOf(episode?.handles)
    if (!selectedSourceUri || episode?.handles?.some(h => h.node.uri === selectedSourceUri)) return own
    const { origin, id } = fromUri(selectedSourceUri as `${string}:${string}`)
    const url = watchUrl(origin, id)
    return url ? [...own, { uri: selectedSourceUri, origin, url } as typeof own[number]] : own
  }, [episode?.handles, selectedSourceUri])

  const origins = useMemo(
    () =>
      episode?.uri
        ? fromAggregatedUri(episode.uri as AggregatedUri)?.handleUrisValues
        : undefined,
    [episode?.uri]
  )

  // an origin contributing several handles repeats in the aggregated uri, and originsOf maps ids positionally, so without this the same origin renders once per handle
  const originIds = useMemo(
    () => origins && [...new Set([...origins, ...episodeHandles].map(o => o.origin))],
    [origins, episodeHandles]
  )

  const [{ data: originData }] = useSubscription({
    query: GET_WATCH_ORIGINS,
    variables: { input: { ids: originIds!, filters: [OriginFilter.IsNotApiOnly] } },
    pause: !originIds
  })

  const mediaTitle = useDisplayTitle(media?.titles)?.title
  useDocumentTitle(mediaTitle, !docked)
  const film = Boolean(media && isMovieMedia(media))
  const singleFilm = isSingleFilm(media)
  const titlePath = mediaTitle && getRoutePath(Route.TITLE, { uri: params.mediaUri, name: media?.titles.at(0)?.title })
  const episodeNumber = episode?.episodeNumber
  const episodeName = singleFilm && mediaTitle ? mediaTitle : entryLabel(media, episode)
  const thumbnail = episode?.thumbnails?.at(0)?.url

  const [backend, setBackend] = useState<FknBackend>()
  useEffect(() => {
    let cancelled = false
    void detectBackend().then(detected => { if (!cancelled) setBackend(detected) })
    return () => { cancelled = true }
  }, [])

  // read once per source: a handles update later in the episode would otherwise change the url and reload the player,
  // and so would a language the viewer picks in it
  const triedRelays = useMemo(() => selectedSourceUri ? triedRelaysParams(selectedSourceUri) : {}, [selectedSourceUri])
  const languages = useMemo(() => selectedSourceUri ? trackLanguagesParams() : {}, [selectedSourceUri])

  const embedUrl = useMemo(() => {
    if (!selectedSourceUri) return undefined
    const handle = episodeHandles.find(h => h.uri === selectedSourceUri)
    if (!handle) return undefined
    const { origin } = fromUri(selectedSourceUri as `${string}:${string}`)
    if (handle.origin !== origin || !handle.url || !canPlay(origin, handle.url, backend) || (backend !== 'extension' && EXTENSION_ONLY_ORIGINS.has(origin))) return undefined
    const embedParams = new URLSearchParams({
      mediaUri: params.mediaUri,
      episodeUri: params.episodeUri,
      sourceUri: selectedSourceUri,
      url: handle.url,
      ...triedRelays,
      ...languages,
    })
    // the page sits beside the running build's html, which under fkn.app/app is /build/ and not the origin root
    return `${__STUB_EMBED_PAGE__}?${embedParams}`
  }, [selectedSourceUri, episodeHandles, params.mediaUri, params.episodeUri, triedRelays, languages, backend])

  const plugins = usePluginStatuses()
  const disabledSources = useSetting(readDisabledSources, watchDisabledSources)
  const connectedSources = plugins.flatMap(plugin => plugin.state === 'connected' ? plugin.sources ?? [] : [])
  const addedSources = connectedSources.filter(source => !source.subtitlesOnly)
  const subtitlePickers = useMemo(
    () => plugins.flatMap(plugin => plugin.state === 'connected'
      ? (plugin.sources ?? [])
          .filter(source => source.hasSubtitlePicker && !disabledSources.includes(source.origin))
          .map(source => ({ origin: source.origin, name: source.name, icon: source.icon, pluginUri: plugin.uri }))
      : []),
    [plugins, disabledSources],
  )
  const added = addedSources.map(source => source.origin)
  const accessOf = (origin: string) => declaredAccess(plugins, origin)

  // a plugin source renders its own picker; which added sources do is only known to the worker holding
  // the plugin connection, so it is resolved here and folded into the source list
  const lookupOrigins = added.join(',')
  const keptPlayOrder = useSetting(readPlayOrder, watchPlayOrder)
  const sourceView = useSetting(readWatchSourceView, watchWatchSourceView)
  const orderedOrigins = useMemo(() => playOrder(keptPlayOrder, added), [keptPlayOrder, lookupOrigins])
  const [pickers, setPickers] = useState<Record<string, string>>({})
  // and separately, which origins play their own releases: stub mounts the package in the player box
  // and the source renders whatever it wants there. Read together, in one pass over the same origins.
  const [players, setPlayers] = useState<Record<string, string>>()
  const [lookedUp, setLookedUp] = useState<string>()
  useEffect(() => {
    let cancelled = false
    const ids = lookupOrigins ? lookupOrigins.split(',') : []
    const collect = async (lookup: (id: string) => Promise<{ pluginUri: string } | null>) =>
      Object.fromEntries(
        (await Promise.all(ids.map(async id => [id, (await lookup(id))?.pluginUri] as const)))
          .filter((entry): entry is [string, string] => !!entry[1])
      )
    Promise.all([collect(remotePicker), collect(remotePlayer)])
      .then(([picked, played]) => {
        if (cancelled) return
        setPickers(picked)
        setPlayers(played)
        setLookedUp(lookupOrigins)
      })
      .catch(() => { if (!cancelled) setLookedUp(lookupOrigins) })
    return () => { cancelled = true }
  }, [lookupOrigins])

  // an added source that needs an account is asked for the viewer's on every episode, and is neither settled nor
  // free until it answered for this one
  const accountOrigins = added.filter(origin => accessOf(origin) !== 'none').join(',')
  const accountsKey = `${params.episodeUri} ${accountOrigins}`
  const [accountsFor, setAccountsFor] = useState<string>()
  const accountKnown = (origin: string) => accessOf(origin) === 'none' || accountsFor === accountsKey
  useEffect(() => {
    if (!accountOrigins) return
    let cancelled = false
    void Promise.all(accountOrigins.split(',').map(origin => remoteAccount(origin).catch(() => undefined)
      .then(state => { pluginAccounts.record(origin, state) })))
      .then(() => { if (!cancelled) setAccountsFor(accountsKey) })
    return () => { cancelled = true }
  }, [accountsKey])

  // The source's own player wins over stub's built-in ones: it is the source saying how its entries
  // are played, and an entry stub cannot open any other way is exactly the case for it.
  // A background worker disconnect/reconnect clears `players[origin]` while the mounted player frame
  // itself is still alive, so hold the active mount until the plugin is removed or the viewer moves on.
  const activePluginPlayer = useRef<{ pluginUri: string, release: { uri: string, url?: string } } | undefined>(undefined)
  const pluginPlayer = useMemo(() => {
    if (!selectedSourceUri) {
      activePluginPlayer.current = undefined
      return undefined
    }
    const { origin } = fromUri(selectedSourceUri as `${string}:${string}`)
    const pluginUri = players && Object.hasOwn(players, origin) ? players[origin] : undefined
    // mounted without its handle, the source is asked to play a release it cannot read and declines it for good
    const handle = episodeHandles.find(h => h.uri === selectedSourceUri)
    if (pluginUri && handle) {
      const next = { pluginUri, release: { uri: selectedSourceUri, url: handle.url ?? undefined } }
      activePluginPlayer.current = next
      return next
    }
    const held = activePluginPlayer.current
    if (held && held.release.uri === selectedSourceUri && plugins.some(plugin => plugin.uri === held.pluginUri)) {
      return held
    }
    activePluginPlayer.current = undefined
    return undefined
  }, [selectedSourceUri, players, episodeHandles, plugins])

  // A source that declines a release leaves the other in-app picks available.
  const [declined, setDeclined] = useState<string>()
  useEffect(() => { setDeclined(undefined) }, [selectedSourceUri])

  const viaPlugin = Boolean(pluginPlayer && declined !== selectedSourceUri)
  const selected = episodeHandles.find(h => h.uri === selectedSourceUri)
  const selectedOrigin = selectedSourceUri ? fromUri(selectedSourceUri as `${string}:${string}`).origin : undefined
  const needsPlayerPermission = !viaPlugin && !!embedUrl && firstPermissions.active()
    && (selectedOrigin === 'cr' || selectedOrigin === 'amazon')
  const [access, setAccess] = useState<{ url: string, state: 'ready' | 'paused' | 'asking' }>()
  const permission = access?.url === embedUrl ? access?.state : undefined
  // A packaged app's frame policy is set when its document loads. Request only the chosen service
  // before opening embed.html. Permission for a previous selection cannot start another player.
  const service = selectedOrigin && embedUrl ? regionalServices.get(selectedOrigin) : undefined
  const [allowed, setAllowed] = useState<string>()
  const readyEmbedUrl = embedUrl && (!needsPlayerPermission || permission === 'ready')
    && (!service || allowed === embedUrl) ? embedUrl : undefined

  useEffect(() => {
    const iframe = embedFrame.current
    if (viaPlugin || !readyEmbedUrl || !iframe) return
    const link = attachPlaybackBridge(iframe)
    const tracks = embedTracks(iframe)
    setPlayback({ link, sourceUri: selectedSourceUri })
    setTracksLink(tracks)
    const release = embedFrame.onDetach(() => {
      link.dispose()
      tracks.dispose()
    })
    return () => {
      release()
      setPlayback(undefined)
      setTracksLink(undefined)
    }
  }, [viaPlugin, readyEmbedUrl])

  useEffect(() => {
    const iframe = embedFrame.current
    if (viaPlugin || !readyEmbedUrl || !iframe || !episodeName) return
    return serveEmbedTitle(iframe, episodeName)
  }, [viaPlugin, readyEmbedUrl, episodeName])

  useEffect(() => {
    const iframe = embedFrame.current
    if (viaPlugin || !readyEmbedUrl || !iframe || !selectedSourceUri) return
    return hearTriedRelays(iframe, selectedSourceUri)
  }, [viaPlugin, readyEmbedUrl, selectedSourceUri])

  useEffect(() => {
    const iframe = embedFrame.current
    if (viaPlugin || !readyEmbedUrl || !iframe) return
    return hearTrackLanguages(iframe)
  }, [viaPlugin, readyEmbedUrl])

  useEffect(() => {
    const iframe = embedFrame.current
    if (viaPlugin || !readyEmbedUrl || !iframe || !stage.current) return
    return serveEmbedFullscreen(iframe, stage.current)
  }, [viaPlugin, readyEmbedUrl])

  // A frame in place of another takes the keys: the one they were in went with its frame, and a press on Next left
  // them on a button that went too, which in fullscreen is the page's only control. When UpNext advances, keys are
  // moved back onto the player unless the viewer is typing in a text field.
  const framed = useRef(false)
  const autoAdvanced = useRef(false)
  const autoplayTarget = useRef<string | undefined>(undefined)
  const prevEpisodeUri = useRef(params.episodeUri)
  const isTextControl = (element: Element | null) =>
    Boolean(element && ((element as HTMLElement).isContentEditable || /^(input|textarea|select)$/i.test(element.tagName)))
  useEffect(() => {
    const iframe = embedFrame.current
    if (docked || viaPlugin || !readyEmbedUrl || !iframe) return
    if (!framed.current) {
      framed.current = true
      return
    }
    const focus = () => {
      const forced = autoAdvanced.current
      autoAdvanced.current = false
      const active = document.activeElement
      if (forced ? !isTextControl(active) : (!active || active === document.body)) iframe.focus()
    }
    iframe.addEventListener('load', focus)
    return () => iframe.removeEventListener('load', focus)
  }, [docked, viaPlugin, readyEmbedUrl])
  // A source package's player takes them through the package, which holds it a frame further down, once it first
  // reports: in Chrome 155 a focus given while the player's frame still loads can leave the package's document again
  // at once (2026-10-26). The package's frame stays for its next release, so keys still on it, or on a button over it,
  // go on as well.
  const pluginLink = viaPlugin ? playbackLink : undefined
  useEffect(() => {
    if (docked || !pluginLink) return
    const replaced = framed.current
    framed.current = true
    if (!replaced) return
    const stop = pluginLink.onReport(() => {
      stop()
      const forced = autoAdvanced.current
      autoAdvanced.current = false
      const active = document.activeElement
      const canTake = forced ? !isTextControl(active) : (!active || active === document.body || stage.current?.contains(active))
      if (canTake) {
        if (pluginLink.focus) pluginLink.focus()
        else stage.current?.querySelector('iframe')?.focus()
      }
    })
    return stop
  }, [docked, pluginLink, params.episodeUri, selectedSourceUri])

  const [unplayable, setUnplayable] = useState<readonly string[]>([])
  useEffect(() => {
    if (!service || viaPlugin || !embedUrl || !selectedSourceUri) return
    let active = true
    void import('@fkn/lib').then(({ network }) => network.request([service.host])).catch(() => false).then(granted => {
      if (!active) return
      if (granted) setAllowed(embedUrl)
      else setUnplayable(previous => [...previous, selectedSourceUri])
    })
    return () => { active = false }
  }, [service, viaPlugin, embedUrl, selectedSourceUri])
  useEffect(() => {
    const iframe = embedFrame.current
    if (viaPlugin || !readyEmbedUrl || !iframe || !selectedSourceUri) return
    return hearUnplayable(iframe, () => setUnplayable(uris => [...uris, selectedSourceUri]))
  }, [viaPlugin, readyEmbedUrl, selectedSourceUri])

  const sources: WatchSource[] = useMemo(
    () => {
      const rank = (id: string) => {
        const at = orderedOrigins.indexOf(id)
        return at === -1 ? orderedOrigins.length : at
      }
      return (originData?.originPage?.nodes ?? [])
        .filter(origin => !NON_WATCH_ORIGINS.has(origin.id))
        .map(origin => {
        const handles = episodeHandles.filter(h => h.origin === origin.id)
        const selfPlaying = Boolean(players && Object.hasOwn(players, origin.id))
        const releases = handles.map(handle => {
          const playable = !(trackingOnly && origin.id === 'cr') && (selfPlaying || canPlay(origin.id, handle.url, 'extension'))
          return {
            uri: handle.uri,
            label:
              handle.shortDescriptions?.at(0)?.shortDescription
              ?? handle.titles?.at(0)?.title
              ?? fromUri(handle.uri as `${string}:${string}`).id,
            href: playable
              ? getRoutePath(Route.WATCH, { mediaUri: params.mediaUri, episodeUri: params.episodeUri, sourceUri: handle.uri })
              : safeHttpUrl(handle.url),
            external: !playable,
            active: playable && selectedSourceUri === handle.uri,
            videoQualities: handle.videoQualities,
            audioQualities: handle.audioQualities,
            audioLanguages: handle.audioLanguages,
            subtitleLanguages: handle.subtitleLanguages,
          }
        })

        const first = handles.at(0)
        // the release playing, else the one the card opens
        const shown = handles.find(handle => handle.uri === selectedSourceUri) ?? first
        return {
          id: origin.id,
          uri: first?.uri,
          name: origin.name ?? origin.id,
          icon: origin.icon,
          color: origin.color,
          href: releases[0]?.href,
          external: releases[0]?.external ?? true,
          active: releases.some(release => release.active),
          releases: releases.length > 1 && !(trackingOnly && origin.id === 'cr') ? releases : undefined,
          picker: Object.hasOwn(pickers, origin.id) ? { pluginUri: pickers[origin.id]! } : undefined,
          hasCatalog: addedSources.some(addedSource => addedSource.origin === origin.id && addedSource.hasCatalog) ? true as const : undefined,
          thumbnails: [...shown?.thumbnails ?? [], ...episode?.thumbnails ?? []],
          videoQualities: shown?.videoQualities,
          audioQualities: shown?.audioQualities,
          audioLanguages: shown?.audioLanguages,
          subtitleLanguages: shown?.subtitleLanguages,
          access: sourceAccess(origin.id, accessOf(origin.id)),
          requirement: playbackRequirement(origin.id, shown?.url),
        }
      }).filter(source => source.href || source.releases)
        .sort((a, b) => rank(a.id) - rank(b.id))
    },
    [originData, episodeHandles, episode?.thumbnails, params.mediaUri, params.episodeUri, selectedSourceUri, pickers, players, orderedOrigins, addedSources, trackingOnly]
  )

  const [catalogItems, setCatalogItems] = useState<ReadonlyMap<string, CatalogItem>>(() => new Map())
  const [catalogRefresh, setCatalogRefresh] = useState(0)
  const catalogTargets = useMemo(() => {
    const targets: { origin: string, uris: string[] }[] = []
    for (const source of sources) {
      if (!source.hasCatalog) continue
      const uris = [...new Set([
        ...(source.releases?.map(release => release.uri) ?? []),
        ...(source.uri ? [source.uri] : []),
      ])]
      if (uris.length) targets.push({ origin: source.id, uris })
    }
    return targets
  }, [sources])
  const activeCatalogUrisRef = useRef<Set<string>>(new Set())
  activeCatalogUrisRef.current = new Set(catalogTargets.flatMap(target => target.uris))
  const localeRef = useRef(intl.locale)
  localeRef.current = intl.locale
  const unmountedRef = useRef(false)
  useEffect(() => {
    unmountedRef.current = false
    return () => { unmountedRef.current = true }
  }, [])
  const fetchedCatalogRef = useRef<Map<string, string>>(new Map())
  const catalogKey = `${catalogRefresh}:${intl.locale}:${catalogTargets.map(target => `${target.origin}=${target.uris.join(',')}`).join('|')}`

  useEffect(() => {
    setCatalogItems(prev => {
      if (!prev.size) return prev
      let changed = false
      const next = new Map<string, CatalogItem>()
      for (const [uri, item] of prev) {
        if (activeCatalogUrisRef.current.has(uri)) next.set(uri, item)
        else changed = true
      }
      return changed ? next : prev
    })
    const activeOrigins = new Set(catalogTargets.map(target => target.origin))
    for (const origin of fetchedCatalogRef.current.keys()) {
      if (!activeOrigins.has(origin)) fetchedCatalogRef.current.delete(origin)
    }
    if (!catalogTargets.length) return

    const timer = setTimeout(() => {
      const requestLocale = localeRef.current
      for (const target of catalogTargets) {
        const signature = `${catalogRefresh}:${requestLocale}:${target.uris.join(',')}`
        if (fetchedCatalogRef.current.get(target.origin) === signature) continue
        fetchedCatalogRef.current.set(target.origin, signature)
        void fetchRemoteCatalogItems(target.origin, target.uris, { locale: requestLocale })
          .then(items => {
            if (unmountedRef.current || localeRef.current !== requestLocale) return
            if (!items.length) return
            setCatalogItems(prev => {
              const next = new Map<string, CatalogItem>()
              for (const [uri, item] of prev) {
                if (activeCatalogUrisRef.current.has(uri)) next.set(uri, item)
              }
              for (const item of items) {
                if (activeCatalogUrisRef.current.has(item.uri)) next.set(item.uri, item)
              }
              return next
            })
          })
          .catch(() => {
            if (fetchedCatalogRef.current.get(target.origin) === signature) {
              fetchedCatalogRef.current.delete(target.origin)
            }
          })
      }
    }, 80)

    return () => {
      clearTimeout(timer)
    }
  }, [catalogKey])

  const runCatalogActionHandler = (origin: string, uri: string, actionId: string) =>
    runRemoteCatalogAction(origin, uri, actionId)

  // a stream stub plays here only with the extension: Netflix, and Prime Video outside Japan
  const extensionOnly = (handle: { origin: string, url?: string | null }) =>
    backend !== 'extension' && !!playbackRequirement(handle.origin, handle.url)
  const skipEvents = useSkipEvents(embedUrl && selected?.origin === 'cr' && selected.url ? crunchyrollEpisodeId(selected.url) : undefined)
  const chapters = useMemo(() => skipEventsToChapters(skipEvents), [skipEvents])
  const needsExtension = backend === 'cloud' && selected && extensionOnly(selected)
    ? builtInSources.find(source => source.origin === selected.origin)?.name
    : undefined

  // a stream that needs the extension, on a browser that cannot add it, cannot play here either
  useEffect(() => {
    if (needsExtension && selectedSourceUri && !canAddExtension()) setUnplayable(uris => [...uris, selectedSourceUri])
  }, [needsExtension, selectedSourceUri])

  // The answer on screen when each added source's package connected. A `settled` on it was reached before
  // the worker asked that source, and the worker answers again only once that source has.
  const connectedOn = useRef(new Map<string, unknown>())
  for (const origin of connectedOn.current.keys()) if (!added.includes(origin)) connectedOn.current.delete(origin)
  for (const origin of added) if (!connectedOn.current.has(origin)) connectedOn.current.set(origin, media)
  const answered = Boolean(media?.settled) && lookedUp === lookupOrigins
  const connecting = plugins.some(plugin => plugin.state === 'connecting')

  const party = useParty()
  const addable = backend === 'extension' || canAddExtension()
  const off = (origin: string) => (trackingOnly && origin === 'cr') || readDisabledSources().includes(origin)
  const ways: Ways = {
    // on the extension's terms: a stream that needs a sign in or the extension here is still the viewer's to open
    builtIn: (origin, url) => canPlay(origin, url, 'extension'),
    selfPlaying: players && (origin => Object.hasOwn(players, origin)),
    off,
    order: orderedOrigins,
    possible: origin => !off(origin) && (PLAYABLE_ORIGINS.has(origin)
      ? addable || !EXTENSION_ONLY_ORIGINS.has(origin)
      : connecting || added.includes(origin)),
    settled: origin => answered && (PLAYABLE_ORIGINS.has(origin) || (connectedOn.current.has(origin) && connectedOn.current.get(origin) !== media))
      && accountKnown(origin),
  }
  const guest = party.status === 'joining' || (party.status === 'active' && party.role === 'guest')
  const search = useSearch()

  // a sign in or out, on this page, in its player or in another tab, changes what plays
  const [, setSignIns] = useState(0)
  useEffect(() => {
    const changed = () => setSignIns(count => count + 1)
    const stops = (['crunchyroll', 'prime'] as const).map(site => status.watch(site, changed))
    return () => { for (const stop of stops) stop() }
  }, [])
  // A native player can already have a browser session even before Stub has seen it.
  // Until detection finishes, apply the cloud rules as canPlay does.
  const owes = (handle: { origin: string, url?: string | null }) =>
    Boolean(backend !== 'extension' && handle.url && canPlay(handle.origin, handle.url, backend) && offersSignIn(handle.origin, backend ?? 'cloud', status))
  // a stream that needs the extension plays nowhere on a browser that cannot add it
  const plays = (handle: { origin: string, url?: string | null }) => !owes(handle) && (addable || !extensionOnly(handle))
  // the owner, 2026-10-26: "if we know that the user has previously logged into CR, then we should ask him to
  // re-log into his account, otherwise we wait for the free source"; a stream that needs the extension asks for it
  const neverSignedIn = (handle: { origin: string, url?: string | null }) =>
    (neverSignedInTo(handle.origin, status) && !extensionOnly(handle)) || pluginAccounts.neverSignedIn(handle.origin, accessOf(handle.origin))
  // Built-in free editions and signed-in services can play without another sign-in.
  const free = (handle: { origin: string, url?: string | null }) => PLAYABLE_ORIGINS.has(handle.origin)
    ? (sourceAccess(handle.origin, 'none') === 'none' || foundSignedIn(handle.origin, status)) && !extensionOnly(handle)
    : accountKnown(handle.origin) && pluginAccounts.free(handle.origin, accessOf(handle.origin))
  const open = episodeHandles.filter(handle => !unplayable.includes(handle.uri))
  // Play's own pick of a site never signed in to gives way too, once a source plays with nothing to fix
  const cannotPlay = Boolean(selectedSourceUri && (unplayable.includes(selectedSourceUri)
    || (selected && neverSignedIn(selected) && bestSource(open.filter(free), ways))))
  // every source has answered, an added one since its package connected
  const everyAnswered = Boolean(episode && backend) && answered && !connecting
    && ways.order.every(origin => !ways.possible(origin) || ways.settled(origin))
  const pending = connecting || added.some(origin => ways.possible(origin) && !ways.settled(origin))
  // the episode the page last asked the viewer to sign in or add a source for
  const asked = useRef<string | undefined>(undefined)
  const { pick, stuck } = playPick(open, ways, { plays, free, neverSignedIn }, { answered: everyAnswered, asked: asked.current === params.episodeUri, moving: cannotPlay, pending })
  if (stuck) asked.current = params.episodeUri
  const episodes = media?.episodes ?? []
  const index = episode ? episodes.indexOf(episode) : -1
  const now = useNow()
  // on an episode out now, or one that lists sources, as one not out yet often lists none; an address naming a source
  // the episode does not hold keeps the episode's still while it lists others to pick
  const out = Boolean(media && index >= 0 && !unreleasedOf(media, new Date(now))[index])
  const noSource = stuck && !guest && !selected && (sources.length ? !selectedSourceUri : out)
  // the player's box from the first frame, loading until something is in it or the page knows nothing is coming, and
  // kept with the episode's picture then, so the page under it never moves
  const deferred = needsPlayerPermission && (permission === 'paused' || permission === 'asking')
  const empty = !noSource && !viaPlugin && !readyEmbedUrl && !needsExtension && !deferred
  const holding = empty && !(media?.settled && !episode) && (guest || !(selectedSourceUri ? everyAnswered : stuck))
  useEffect(() => {
    if (!needsPlayerPermission || !embedUrl || !selectedOrigin) return
    let cancelled = false
    void firstPermissions.before(selectedOrigin)?.then(granted => {
      if (cancelled) return
      setAccess({ url: embedUrl, state: granted ? 'ready' : 'paused' })
    })
    return () => { cancelled = true }
  }, [needsPlayerPermission, embedUrl, selectedOrigin])
  const playing = currentMedia(watchMedia, params.mediaUri)
  const playingEpisode = playing ? episode : undefined
  const playingUris = (playing?.handles ?? []).map(handle => handle.node.uri)
  const bareSeason = !guest && !docked && playing
    ? firstSeasonRedirect(playing.seasons, [playing.uri, ...playingUris])
    : undefined
  const redirect = useMemo(() => {
    // Schedules can name an episode before its catalogue IDs are known. Never guess the season or array index.
    if (!guest && !params.sourceUri && /^[1-9]\d*$/.test(params.episodeUri)) {
      if (!playing?.settled) return
      const number = Number(params.episodeUri)
      const matches = playing.episodes.filter(item => item.episodeNumber === number)
      if (!bareSeason && matches.length === 1 && matches[0]?.uri) {
        return getRoutePath(Route.WATCH, { mediaUri: params.mediaUri, episodeUri: matches[0].uri })
      }
      if (pending && !matches.length) return
      return getRoutePath(Route.TITLE, { uri: params.mediaUri, name: playing.titles?.[0]?.title })
    }
    if (bareSeason) return getRoutePath(Route.WATCH, {
      mediaUri: asAggregatedUri(bareSeason),
      episodeUri: params.episodeUri,
      sourceUri: params.sourceUri,
    })
  }, [bareSeason, guest, params.episodeUri, params.mediaUri, params.sourceUri, pending, playing])
  useEffect(() => {
    if (!docked && redirect) navigate(search ? `${redirect}?${search}` : redirect, { replace: true })
  }, [docked, redirect, search, navigate])
  useAutoPick(redirect || docked ? undefined : pick, { ...params, sourceUri: selectedSourceUri, guest, cannotPlay, search }, navigate)
  const playingTitle = playing?.titles?.at(0)?.title
  const playingNumber = playingEpisode?.episodeNumber ?? (singleFilm ? 1 : undefined)
  const resuming = useResume(playbackLink, selectedSourceUri, episodeHandles.map(handle => handle.uri), guest, startOf(search),
    playing && playingTitle && playingEpisode?.uri && selectedSourceUri && playingNumber != null ? {
      uri: playing.uri,
      video: {
        title: playingTitle,
        cover: playing.covers?.at(0)?.url ?? undefined,
        categories: playing.categories,
        episode: playingNumber,
        episodeUri: playingEpisode.uri,
        source: selectedSourceUri,
        runtime: playingEpisode.runtime ?? undefined,
        episodeCount: playing.episodeCount ?? undefined,
      },
    } : undefined)
  useWatchLiveActivity(playbackLink, selectedSourceUri, {
    watchPath: `${getRoutePath(Route.WATCH, params)}?${search}`,
    uri: playing?.uri,
    title: playing?.titles?.at(0)?.title,
    episodeName: playingEpisode ? entryLabel(playing, playingEpisode) : undefined,
    singleFilm: isSingleFilm(playing),
    cover: playing?.covers?.at(0)?.url,
    thumbnail: playingEpisode?.thumbnails?.at(0)?.url,
    pausedLabel: intl.formatMessage({ id: 'Paused#live activity', defaultMessage: 'Paused', description: 'live activity' }),
    buttonLabel: intl.formatMessage({ id: 'Watch on Stub', defaultMessage: 'Watch on Stub' }),
    joinLabel: intl.formatMessage({ id: 'Join watch together', defaultMessage: 'Join watch together' }),
    categories: playing?.categories,
    type: playing?.type,
    labels: labelsOf(playing),
  })

  // When UpNext advances to the next episode, start playback once the next player reports paused.
  // Keyed on the target episode uri so it survives useAutoPick's replace navigation, ignores any
  // stale report from the previous episode, never fires for party guests, and runs at most once.
  useEffect(() => {
    const target = autoplayTarget.current
    const prev = prevEpisodeUri.current
    prevEpisodeUri.current = params.episodeUri
    if (!target) return
    if (params.episodeUri !== target) {
      if (prev !== params.episodeUri) autoplayTarget.current = undefined
      return
    }
    if (guest || !playbackLink) return
    let stopped = false
    const stop = playbackLink.onReport(state => {
      if (stopped || playbackLink.ended?.()) return
      stopped = true
      stop?.()
      if (autoplayTarget.current !== target) return
      autoplayTarget.current = undefined
      if (state.paused) playbackLink.play?.()
    })
    return () => { stopped = true; stop?.() }
  }, [playbackLink, params.episodeUri, selectedSourceUri, guest])

  const solo = !guest && (party.status !== 'active' || party.members === 1)
  const autoplay = useSetting(readAutoplay, watchAutoplay)
  const omitFiller = useSetting(skipFiller.read, skipFiller.watch) && solo && autoplay && !disabledSources.includes('mal')
  const autoSkip = useSetting(autoSkipSegments.read, autoSkipSegments.watch) && solo && Number.isInteger(playingNumber) && (playingNumber ?? 0) > 1
  // A run may finish with several filler episodes. Only ask for its sequel when it could be next.
  const atEnd = index === episodes.length - 1 || (omitFiller && media?.episodeCount != null
    && media.episodeCount === episodes.at(-1)?.episodeNumber && episodes.slice(index + 1).every(isFiller))
  const before = useRun(media && index === 0 ? adjacentRun(media, -1) : undefined)
  const after = useRun(media && index >= 0 && atEnd ? adjacentRun(media, 1) : undefined, omitFiller)
  // The episode list can show another season while the original episode keeps playing.
  const [season, setSeason] = useState<{ uri: string, on: string }>()
  const picked = season?.on === params.episodeUri ? playing?.seasons?.find(each => each.uri === season.uri && !playingUris.includes(each.uri)) : undefined
  const pickedUri = picked && asAggregatedUri(picked.uri)
  const pickedRun = useRun(pickedUri, true)
  const listed = picked ? pickedRun : playing
  const tracked = useTrackingSummary(listed?.uri, listed?.categories)
  const hideSpoilers = useSetting(hideEpisodeSpoilers.read, hideEpisodeSpoilers.watch)
  // the address's own spelling of this run, so a link inside it keeps the page's subscription
  const { previous, next, afterFiller } = neighbours([before, media ? { ...media, uri: params.mediaUri } : undefined, after], index, new Date(now))
  const playingOrigin = selectedSourceUri ? fromUri(selectedSourceUri as `${string}:${string}`).origin : undefined
  const playingUrl = episodeHandles.find(handle => handle.uri === selectedSourceUri)?.url ?? undefined
  const sourceOf = (handles: Parameters<typeof sourceFor>[0]) => sourceFor(handles, playingOrigin, ways, playingUrl)
  const linkTo = (target: typeof next): EpisodeLink | undefined => {
    if (!target?.episode.uri) return undefined
    const run = [before, media, after].find(each => each?.episodes.includes(target.episode))
    const hidden = hideSpoilers && !isSingleFilm(run)
      && !episodeProgress(target.episode, run?.uri === listed?.uri ? tracked : undefined, run?.episodeCount).watched
    const label = hidden ? { episodeNumber: target.episode.episodeNumber } : target.episode
    return {
      href: getRoutePath(Route.WATCH, {
        mediaUri: target.mediaUri,
        episodeUri: target.episode.uri,
        sourceUri: sourceOf(playableHandlesOf(target.episode.handles)),
      }),
      title: entryLabel(run, label),
      parts: entryLabelParts(run, label),
    }
  }
  const previousLink = linkTo(previous)
  const nextLink = linkTo(next)
  const previousNav = guest || docked || !previousLink
    ? undefined
    : (previousLink.title ?? intl.formatMessage({ id: 'Previous episode', defaultMessage: 'Previous episode' }))
  const nextNav = guest || docked || !nextLink
    ? undefined
    : (nextLink.title ?? intl.formatMessage({ id: 'Next episode', defaultMessage: 'Next episode' }))
  const stepEpisode = (direction: 'previous' | 'next') => {
    const link = direction === 'previous' ? previousLink : nextLink
    const target = direction === 'previous' ? previous : next
    if (docked || !link) return
    autoAdvanced.current = true
    autoplayTarget.current = target?.episode.uri
    const leaving = document.fullscreenElement && document.fullscreenElement !== stage.current
      ? document.exitFullscreen().catch(() => {})
      : undefined
    if (leaving) void leaving.then(() => navigate(link.href))
    else navigate(link.href)
  }
  const latestStep = useRef(stepEpisode)
  latestStep.current = stepEpisode
  const pluginEpisodeNav = useMemo(
    () => previousNav || nextNav
      ? {
        ...previousNav ? { previous: previousNav } : {},
        ...nextNav ? { next: nextNav } : {},
        onStep: (direction: 'previous' | 'next') => latestStep.current(direction),
      }
      : undefined,
    [previousNav, nextNav],
  )
  useEffect(() => {
    const iframe = embedFrame.current
    if (viaPlugin || !readyEmbedUrl || !iframe) return
    return serveEmbedEpisodeNavigation(
      iframe,
      { previous: previousNav ?? false, next: nextNav ?? false },
      direction => latestStep.current(direction),
    )
  }, [viaPlugin, readyEmbedUrl, previousNav, nextNav])
  const canSwitchSource = !guest && !docked && (sources.length > 1 || sources.some(source => (source.releases?.length ?? 0) > 1))
  const [quickSwitcherOpen, setQuickSwitcherOpen] = useState(false)
  const [stagePicker, setStagePicker] = useState<WatchSource | null>(null)
  const [subtitleBrowserOpen, setSubtitleBrowserOpen] = useState(false)
  const [subtitlePluginPicker, setSubtitlePluginPicker] = useState<(SubtitleBrowserPluginPicker & { pluginUri: string }) | null>(null)
  useEffect(() => {
    setQuickSwitcherOpen(false)
    setStagePicker(null)
    setSubtitleBrowserOpen(false)
    setSubtitlePluginPicker(null)
  }, [params.episodeUri, params.sourceUri, docked])
  const currentWatchKey = `${params.episodeUri ?? ''}\0${params.sourceUri ?? ''}`
  const latestWatchKey = useRef(currentWatchKey)
  latestWatchKey.current = currentWatchKey
  const toggleQuickSwitcher = () => {
    if (!canSwitchSource) return
    if (!quickSwitcherOpen && document.fullscreenElement && document.fullscreenElement !== stage.current) {
      void document.exitFullscreen().catch(() => {})
    }
    setSubtitleBrowserOpen(false)
    setQuickSwitcherOpen(open => !open)
  }
  const latestToggleQuickSwitcher = useRef(toggleQuickSwitcher)
  latestToggleQuickSwitcher.current = toggleQuickSwitcher
  const toggleSubtitleBrowser = () => {
    if (docked) return
    if (!subtitleBrowserOpen && document.fullscreenElement && document.fullscreenElement !== stage.current) {
      void document.exitFullscreen().catch(() => {})
    }
    setQuickSwitcherOpen(false)
    setSubtitleBrowserOpen(open => !open)
  }
  const latestToggleSubtitleBrowser = useRef(toggleSubtitleBrowser)
  latestToggleSubtitleBrowser.current = toggleSubtitleBrowser
  const openStagePicker = (source: WatchSource) => {
    setQuickSwitcherOpen(false)
    setSubtitleBrowserOpen(false)
    if (!source.picker) return
    const expectedKey = latestWatchKey.current
    const leaving = document.fullscreenElement
      ? document.exitFullscreen().catch(() => {})
      : undefined
    if (leaving) void leaving.then(() => { if (latestWatchKey.current === expectedKey) setStagePicker(source) })
    else setStagePicker(source)
  }
  const openSubtitlePluginPicker = (picker: SubtitleBrowserPluginPicker) => {
    setSubtitleBrowserOpen(false)
    const target = subtitlePickers.find(entry => entry.origin === picker.origin)
    if (!target) return
    const expectedKey = latestWatchKey.current
    const leaving = document.fullscreenElement
      ? document.exitFullscreen().catch(() => {})
      : undefined
    if (leaving) void leaving.then(() => { if (latestWatchKey.current === expectedKey) setSubtitlePluginPicker(target) })
    else setSubtitlePluginPicker(target)
  }
  const pluginSourceSwitch = useMemo(
    () => canSwitchSource ? { onRequest: () => latestToggleQuickSwitcher.current() } : undefined,
    [canSwitchSource],
  )
  useEffect(() => {
    const iframe = embedFrame.current
    if (viaPlugin || !readyEmbedUrl || !iframe) return
    return serveEmbedSourceSwitch(
      iframe,
      canSwitchSource,
      () => latestToggleQuickSwitcher.current(),
    )
  }, [viaPlugin, readyEmbedUrl, canSwitchSource])
  // Manual controls always reach the adjacent episode. Only the countdown can step past filler.
  const upNext = !guest && playableHandlesOf(next?.episode.handles).length ? nextLink : undefined
  const target = omitFiller ? afterFiller : next
  const targetHandles = playableHandlesOf(target?.episode.handles)
  const automatic = target === next ? upNext : targetHandles.length ? linkTo(target) : undefined
  const nextUri = automatic && viaPlugin ? sourceOf(targetHandles) : undefined
  const nextHandle = nextUri ? targetHandles.find(handle => handle.uri === nextUri) : undefined
  const nextRelease = nextHandle ? { uri: nextHandle.uri, url: nextHandle.url ?? undefined } : undefined
  const malId = playing?.uri ? extractAggregatedUriOrigin(playing.uri, 'mal')?.id : undefined
  const markedEnding = !viaPlugin && hasEnding(chapters, playbackLink?.duration?.())
  const needsFallback = autoSkip || ((upNext || automatic) && (viaPlugin || (selected?.origin !== 'cr' && !markedEnding)))
  const ownChapters = useMemo(() => viaPlugin ? undefined : autoSkip
    ? skipEventsToChapters(skipEvents, undefined, 'automatic') : chapters, [viaPlugin, autoSkip, skipEvents, chapters])
  const fallback = useFallbackEnding(needsFallback ? playbackLink : undefined, {
    crunchyroll: selected?.origin === 'cr' ? undefined : episodeHandles.find(handle => handle.origin === 'cr' && handle.url)?.url ?? undefined,
    mal: malId && Number.isInteger(episodeNumber) ? { id: malId, episode: episodeNumber! } : undefined,
    episode: params.episodeUri, autoSkip, chapters: ownChapters,
  })
  useAutoSkip({
    link: playbackLink, enabled: autoSkip, episode: params.episodeUri, number: playingEpisode?.episodeNumber,
    mediaUri: disabledSources.includes('animethemes') ? undefined : playing?.uri, chapters: ownChapters, fallback, resuming,
  })
  const externalSubtitles = useExternalSubtitles({
    enabled: Boolean(viaPlugin || readyEmbedUrl),
    mediaUri: params.mediaUri,
    episodeUri: params.episodeUri,
    media,
    episode,
    selected,
    film,
    locale: intl.locale,
  })
  const canBrowse = !docked && externalSubtitles.canBrowse
  const pluginBrowseSubtitles = useMemo(
    () => viaPlugin && canBrowse ? { onRequest: () => latestToggleSubtitleBrowser.current() } : undefined,
    [viaPlugin, canBrowse],
  )
  useEffect(() => {
    const iframe = embedFrame.current
    if (viaPlugin || !readyEmbedUrl || !iframe) return
    return serveEmbedExternalSubtitles(iframe, externalSubtitles.bundle, {
      browse: canBrowse,
      onBrowse: () => latestToggleSubtitleBrowser.current(),
      select: externalSubtitles.selectRequest,
    })
  }, [viaPlugin, readyEmbedUrl, canBrowse, externalSubtitles.bundle, externalSubtitles.selectRequest])

  // A different season may be listed while the original episode keeps playing. Its discussion always follows playback.
  const comments = useWatchComments({ uri: playing?.uri ?? '', film, episode: playingEpisode?.episodeNumber }, disabledSources)

  // an episode no source names ends there too, once every source has answered, unless the address names a source that
  // plays without it
  const missing = !redirect && (notKept(watchMedia, params.mediaUri) || (playing?.settled && !pending && !episode && !selected))
  const soloNavigation = !guest && (party.status !== 'active' || party.automatic)
  const playable = Boolean(playbackLink && (viaPlugin || readyEmbedUrl) && !noSource && !missing)
  const wasDocked = useRef(false)
  useLayoutEffect(() => {
    if (docked && (!playable || !soloNavigation)) viewport?.close()
    if (!docked && wasDocked.current && playable) {
      if (pluginLink?.focus) pluginLink.focus()
      else stage.current?.querySelector('iframe')?.focus({ preventScroll: true })
    }
    wasDocked.current = !!docked
  }, [docked, playable, soloNavigation])
  if (missing) return docked ? null : <NotFound/>

  return (
    <div css={[style, miniplayerStyle]} data-miniplayer={docked ? '' : undefined}
      role={docked ? 'region' : undefined} aria-label={docked ? miniLabel : undefined}>
      <div className="watch-container">
        <div className="stage" ref={stage}>
          <div className="episode-card">
            {thumbnail ? <img src={thumbnail} alt=""/> : undefined}
            {episodeName}
          </div>
          {/*
            Keyed, so another source or episode gets a fresh frame: a frame that loads another address in
            place adds a step to the tab's history, and Back then moves the player rather than the page. A
            source package keeps its frame for its next releases instead, and plays each in it.
          */}
          {noSource
            ? <NoSource signIns={ways.order.filter(origin => open.some(handle => handle.origin === origin && owes(handle)))} accounts={{ backend, crunchyroll, prime, sites, status }}/>
            : (viaPlugin && pluginPlayer) || readyEmbedUrl
            ? (
              <div className="player-container">
                {viaPlugin && pluginPlayer
                  ? (
                    <PluginPlayer
                      key={pluginPlayer.pluginUri}
                      pluginUri={pluginPlayer.pluginUri}
                      release={pluginPlayer.release}
                      categories={playing?.categories}
                      onUnplayable={() => setDeclined(selectedSourceUri)}
                      onPlayback={link => setPlayback(link && { link, sourceUri: pluginPlayer.release.uri })}
                      stage={stage}
                      episodeNavigation={pluginEpisodeNav}
                      sourceSwitch={pluginSourceSwitch}
                      browseSubtitles={pluginBrowseSubtitles}
                      externalSubtitles={externalSubtitles.bundle}
                      externalSubtitleSelection={externalSubtitles.selectRequest}
                    />
                  )
                  : (
                    <iframe
                      key={readyEmbedUrl}
                      ref={embedFrame.ref}
                      src={readyEmbedUrl}
                      referrerPolicy="no-referrer"
                      allow="encrypted-media; autoplay; fullscreen;"
                      css={css`
                        width: 100%;
                        border: none;
                        background: #000;
                        flex: 1;
                        min-height: 0;
                      `}
                    />
                  )}
                {!docked && !quickSwitcherOpen && !subtitleBrowserOpen && !stagePicker && (
                  <>
                    {playbackLink && <PartyPositions link={playbackLink} embed={viaPlugin ? undefined : embedFrame.current ?? undefined}/>}
                    <MusicControl key={JSON.stringify([params.episodeUri, selectedSourceUri, viaPlugin])} embed={viaPlugin ? undefined : embedFrame.current}/>
                  </>
                )}
                {party.status === 'active' && party.role === 'host' && <PartyArrival id={party.arrival}/>}
                {!docked && <UpNext link={playbackLink} next={upNext} automatic={automatic}
                  number={target !== next ? target?.episode.episodeNumber : undefined}
                  chapters={!viaPlugin && (markedEnding || !fallback.chapters.length) ? chapters : fallback.chapters}
                  stage={stage} episode={params.episodeUri} release={nextRelease}
                  onAdvance={href => {
                    autoAdvanced.current = true
                    autoplayTarget.current = href === automatic?.href ? target?.episode.uri : next?.episode.uri
                  }}/>}
                {quickSwitcherOpen && canSwitchSource
                  ? (
                    <QuickSourceSwitcher
                      sources={sources}
                      catalogItems={catalogItems}
                      onSelectHref={href => { setQuickSwitcherOpen(false); navigate(href) }}
                      onOpenPicker={openStagePicker}
                      onRunAction={runCatalogActionHandler}
                      onRefreshCatalog={() => setCatalogRefresh(count => count + 1)}
                      onClose={() => setQuickSwitcherOpen(false)}
                    />
                  )
                  : undefined}
                {subtitleBrowserOpen
                  ? (
                    <SubtitleBrowser
                      locale={intl.locale}
                      activeId={externalSubtitles.selectRequest?.id}
                      pluginPickers={subtitlePickers}
                      search={externalSubtitles.search}
                      onPick={candidate => {
                        setSubtitleBrowserOpen(false)
                        externalSubtitles.pickSubtitle(candidate)
                      }}
                      onOpenPluginPicker={openSubtitlePluginPicker}
                      onClose={() => setSubtitleBrowserOpen(false)}
                    />
                  )
                  : undefined}
              </div>
            )
            : needsExtension
            ? (
              <div className="player-container fix">
                <button type="button" onClick={() => { void addExtension().then(installed => { if (installed) setBackend('extension') }) }}>
                  {intl.formatMessage({ id: 'Install the FKN extension to play {name}', defaultMessage: 'Install the FKN extension to play {name}' }, { name: needsExtension })}
                </button>
              </div>
            )
            : deferred && backend && selectedOrigin && embedUrl
            ? (
              <div className="player-container fix">
                <button type="button" disabled={permission === 'asking'} onClick={() => {
                  const attempt = { url: embedUrl, state: 'asking' } as const
                  setAccess(attempt)
                  void firstPermissions.retry(selectedOrigin, backend).then(granted => {
                    setAccess(current => current === attempt ? { url: embedUrl, state: granted ? 'ready' : 'paused' } : current)
                  })
                }}>
                  {intl.formatMessage({ id: 'Play', defaultMessage: 'Play' })}
                </button>
              </div>
            )
            : undefined}
        </div>
        {/*
          Beside the stage, which takes no box of its own, so that a fullscreen stage still draws only the episode. The
          kept box is keyed: unkeyed, Preact 11 takes the row's own div below for it in place of the loading one, and
          Chrome counts the row's node moving up to the box's place as a shift.
        */}
        {holding ? <Placeholder className="player-container holding"/>
          : empty ? <div key="still" className="player-container still">{thumbnail ? <img src={thumbnail} alt=""/> : undefined}</div>
          : undefined}
        <PartyPlayback link={playbackLink} tracks={tracksLink} dockedPath={docked ? viewport.path : undefined}/>

        <div className="watch-info">
          <div className="episode-row">
            {previousLink ? <EpisodeStep link={previousLink} previous/> : undefined}
            <div className="episode-main">
              <div className="episode-info">
                <div className="episode-title">{singleFilm && titlePath ? <Link href={titlePath}>{episodeName}</Link> : episodeName ?? (episode || media?.settled ? params.episodeUri : <Placeholder className="pending"/>)}</div>
                {singleFilm ? undefined : titlePath ? <Link className="media-title" href={titlePath}>{mediaTitle}</Link> : media?.settled ? undefined : <Placeholder className="media-title pending"/>}
                {viewport && soloNavigation && <Minimize label={miniLabel} onClick={viewport.minimize} disabled={!playable}/>}
                <ShareButton className="share" path={getRoutePath(Route.WATCH, params)} title={mediaTitle}/>
              </div>
              <div className="tracking">
                <MediaTracking
                  work={params.mediaUri}
                  address={params.mediaUri}
                  uri={currentMedia(watchMedia, params.mediaUri)?.uri}
                  categories={currentMedia(watchMedia, params.mediaUri)?.categories}
                  labels={labelsOf(currentMedia(watchMedia, params.mediaUri))}
                  held
                  title={mediaTitle}
                  cover={media?.covers?.at(0)?.url}
                  episodeCount={media?.episodeCount}
                  type={currentMedia(watchMedia, params.mediaUri)?.type}
                  movie={film}
                  notice={false}
                  link={playbackLink}
                  episode={episodeNumber}
                />
              </div>
            </div>
            {nextLink ? <EpisodeStep link={nextLink}/> : undefined}
          </div>
        </div>
      </div>

      <div className={media && (!film || comments.state.available) ? 'watch-body with-episodes' : 'watch-body'}>
        <div className="watch-info sources">
          <SourceChecks
            key={`${params.mediaUri}\0${params.episodeUri}`}
            sources={addedSources.filter(({ origin }) => !disabledSources.includes(origin))}
            settled={ways.settled}
          />
          <SourceBrowser
            sources={sources}
            catalogItems={catalogItems}
            variant="inline"
            view={sourceView}
            onViewChange={setWatchSourceView}
            onOpenPicker={setStagePicker}
            onRunAction={runCatalogActionHandler}
            onRefreshCatalog={() => setCatalogRefresh(count => count + 1)}
          />
        </div>
        {
          media && !film
            ? (
              <div className="watch-info episodes">
                <MediaSeasons
                  seasons={playing?.seasons}
                  currentUris={picked ? [picked.uri] : playingUris}
                  onPick={uri => {
                    comments.show(false)
                    setSeason({ uri, on: params.episodeUri })
                  }}
                />
                <EpisodeTabs comments={comments}>
                  {
                    listed
                      ? (
                        <Episodes
                          key={pickedUri ?? params.mediaUri}
                          media={listed}
                          tracked={tracked}
                          current={picked || index < 0 ? undefined : index}
                          mediaUri={pickedUri ?? params.mediaUri}
                          sourceOf={row => row === episode ? selectedSourceUri : sourceOf(playableHandlesOf(row.handles))}
                        />
                      )
                      : <EpisodesPlaceholder/>
                  }
                </EpisodeTabs>
              </div>
            )
            : film && comments.state.available
              ? <div className="watch-info episodes"><FilmComments comments={comments}/></div>
              : undefined
        }
      </div>
      {docked && <MiniplayerBar viewport={viewport} title={episodeName ?? mediaTitle ?? miniLabel}/>}
      {stagePicker?.picker
        ? (
          <SourcePopup
            pluginUri={stagePicker.picker.pluginUri}
            origin={stagePicker.id}
            name={stagePicker.name}
            uris={(stagePicker.releases ?? []).map(release => release.uri)}
            playing={stagePicker.releases?.find(release => release.active)?.uri}
            onPick={uri => {
              setStagePicker(null)
              navigate(getRoutePath(Route.WATCH, {
                mediaUri: params.mediaUri,
                episodeUri: params.episodeUri,
                sourceUri: uri,
              }))
            }}
            onClose={() => setStagePicker(null)}
          />
        )
        : undefined}
      {subtitlePluginPicker
        ? (
          <SubtitlePluginPopup
            pluginUri={subtitlePluginPicker.pluginUri}
            origin={subtitlePluginPicker.origin}
            name={subtitlePluginPicker.name}
            context={externalSubtitles.context}
            onPick={tracks => {
              setSubtitlePluginPicker(null)
              externalSubtitles.pickSubtitles(tracks)
            }}
            onClose={() => setSubtitlePluginPicker(null)}
          />
        )
        : undefined}
    </div>
  )
}

export default Watch
