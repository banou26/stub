import type { GetReleasingMediaPageSubscription } from '../../generated/graphql'
import type { HomeTab } from '../../components/category-tabs'

import { css } from '@emotion/react'
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'preact/compat'
import { Info, LucidePause, LucidePlay } from 'lucide-react'
import { useIntl } from 'react-intl'
import { useSubscription } from 'urql'
import { Link, useRoute } from 'wouter'

import { MediaDescriptionContentType } from '../../generated/graphql'
import YoutubeMinimalPlayer from '../../components/yt-minimal-player'
import VolumeControl from '../../components/volume-control'
import TextEllipsis from '../../components/text-ellipsis'
import Placeholder, { PlaceholderLines } from '../../components/placeholder'
import { SOURCES_WAIT_MS, THEATER_WAIT_MS, fromGoodSource, holdTheaterPick, isSameShow, mixedCandidates, slowConnection, theaterCandidates, theaterKey, type ConnectionReading, type TheaterListing } from '../../utils/theater'
import { useCatalogueFilter } from '../../utils/adult-titles'
import { headerImages, useCoverUrl } from '../../utils/use-cover-url'
import { useMediaQuery } from '../../utils/use-media-query'
import { useDisplayTitle } from '../../utils/use-title-preference'
import { asAggregatedUri } from '../../utils/uri'
import { bookCategoryOf } from '../../worker/graph/plugins/origins'
import { onPluginsChange, pluginStatuses } from '../../plugins'
import { firstSeasonRedirect } from '../../components/media-seasons'
import { mediumOfCategories, site, UNLISTED_CATEGORY } from '../../site'
import { getRoutePath, getRouterRoutePath, Route } from '../path'
import { readOn } from '../title/facts'
import { ReadOn } from './chapters'
import { GET_MEDIA_DETAILS, MediaPlay, useSettledOnce } from './media-details'
import { currentMedia, pageMedium } from './modal-media'

const style = css`
position: relative;
overflow-x: clip;
overflow-y: var(--stub-hero-clip, visible);
height: 70vh;
min-height: var(--stub-hero-min, 0);
color: #fff;
.player-wrapper {
  position: absolute;
  width: 100%;
  height: var(--stub-theater-height, calc(100vh - 5rem));
  user-select: none;
  background-size: cover;
  background-position: center 20%;

  .shadow {
    position: absolute;
    bottom: 0;
    inset-inline: 0;
    width: 100%;
    height: 30vh;

    background:
      linear-gradient(
        0deg,
        var(--stub-background, rgba(15, 15, 15, 1)) 0%,
        var(--stub-fade, rgba(15, 15, 15, 0.5)) calc(100% - 10rem),
        rgba(15, 15, 15, 0) 100%
      );
  }

  /* a picture at a quarter of its brightness: over a white one the tabs' 60% white reads at 4.9 to 1 where nothing
     else darkens it, as at 390 px, and at a dim of 0.55 at 2.8 to 1 */
  &.still::before {
    content: '';
    position: absolute;
    inset: 0;
    background: rgba(0, 0, 0, 0.75);
  }
}

.information {
  position: absolute;
  inset-block: var(--stub-hero-top, 0px) 0;
  inset-inline: 10rem 1.5rem;
  margin-block: auto;
  height: max-content;
  max-height: calc(100% - var(--stub-hero-top, 0px));
  max-width: 75rem;
  display: flex;
  flex-direction: column;
  align-items: start;
  justify-content: center;
  text-shadow: rgb(0 0 0 / 80%) -1px -1px 0, rgb(0 0 0 / 80%) -1px 1px 0, rgb(0 0 0 / 80%) 1px -1px 0, rgb(0 0 0 / 80%) 1px 1px 0;

  .player-controls {
    padding: 2.5rem 0;
    display: flex;
    align-items: center;
    gap: 1rem;

    & > .playback {
      position: relative;
      width: 3rem;
      height: 3rem;
      padding: 0;
      border: none;
      background: transparent;
      color: inherit;
      border-radius: 0.4rem;
      cursor: pointer;

      &:focus-visible {
        outline: 2px solid #fff;
        outline-offset: 2px;
      }

      &.start-trailer {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 0.7rem;
        padding-inline: 1.4rem;
        width: auto;
        height: 4.4rem;
        border-radius: 2.2rem;
        border: 1px solid rgba(255, 255, 255, 0.65);
        background: rgba(0, 0, 0, 0.4);
        font: inherit;
        font-size: 1.5rem;
        font-weight: 600;
        &:hover { background: rgba(0, 0, 0, 0.65); }
      }

      .icon-body {
        position: absolute;
        top: 50%;
        left: 50%;
        transform: translate(-50%, -50%);
      }
      .icon-outline {
        position: absolute;
        top: 50%;
        left: 50%;
        transform: translate(-50%, -50%);
      }
    }
  }

  .title {
    margin: 0;
    font-size: 4rem;
    font-weight: bold;
    margin-bottom: 1rem;
    cursor: default;
    overflow-wrap: anywhere;
  }

  .short-description {
    font-size: 2rem;
    margin-bottom: 1rem;
    cursor: default;
    overflow: hidden;
    max-height: 10rem;
    white-space: pre-wrap;
  }

  /* the block shrinks to its content, so a width in % would size against itself */
  .title > .pending {
    width: min(40rem, 60vw);
    height: 1.2em;
  }

  .short-description.pending {
    width: min(60rem, 80vw);
  }

  /* reserved before the button arrives, since the block is centred and would otherwise move up */
  .actions {
    flex: none;
    height: 4.4rem;
    max-width: 100%;
  }

  .play {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 0.8rem;
    height: 4.4rem;
    padding-block: 0;
    padding-inline: 2rem 2.4rem;
    border-radius: 0.6rem;
    background: #fff;
    box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.1);
    color: #000;
    font-size: 1.7rem;
    font-weight: 700;
    text-decoration: none;
    text-shadow: none;
  }

  .play:hover { background: rgba(255, 255, 255, 0.85); }
  .play:focus-visible { outline: 2px solid rgba(255, 255, 255, 0.8); outline-offset: 2px; }
}

/* The mask follows the text block as the title wraps. It fades outside the words
   while leaving the far side of the picture at full brightness. */
.player-wrapper:not(.still) + .information {
  isolation: isolate;
  &::before {
    content: '';
    position: absolute;
    z-index: -1;
    inset: -8rem -18rem;
    pointer-events: none;
    background: rgba(0, 0, 0, 0.61);
    mask-image:
      linear-gradient(to right, transparent, #000 18rem, #000 calc(100% - 18rem), transparent),
      linear-gradient(to bottom, transparent, #000 8rem, #000 calc(100% - 8rem), transparent);
    mask-composite: intersect;
  }
}

@media (max-width: 768px) {
  height: 56vh;

  .information {
    inset-inline: 1.5rem;
    max-width: none;

    .player-controls {
      padding: 1.5rem 0;
    }

    .title {
      display: -webkit-box;
      -webkit-line-clamp: var(--stub-hero-lines, none);
      -webkit-box-orient: vertical;
      overflow: hidden;
      font-size: 2.6rem;
    }

    .short-description {
      font-size: 1.5rem;
      max-height: 8rem;
    }
  }
}
`

type Connection = ConnectionReading & Pick<EventTarget, 'addEventListener' | 'removeEventListener'>

const connection = () => (globalThis.navigator as { connection?: Connection } | undefined)?.connection

const onConnectionChange = (listener: () => void) => {
  const link = connection()
  link?.addEventListener('change', listener)
  return () => link?.removeEventListener('change', listener)
}

/**
 * The show's Play, Continue or Rewatch, or a book's Read as its page draws it, else More details to that page, once
 * its details have settled. A bare show follows its first season once, waiting for that season's own answer.
 */
const TheaterPlay = ({ uri, season = false }: { uri: string, season?: boolean }) => {
  const intl = useIntl()
  const [result] = useSubscription({
    query: GET_MEDIA_DETAILS,
    variables: { input: { uri }, descriptionInput: { type: MediaDescriptionContentType.Html } },
  })
  const media = currentMedia(result, uri)
  const settled = useSettledOnce(uri, media?.settled)
  if (!media) return null
  // An early answer can still gain a reader or episodes. Only the fallback waits for all sources.
  const details = settled ? (
    <Link className="play" href={getRoutePath(Route.TITLE, { uri: media.uri, name: media.titles.at(0)?.title })}>
      <Info size={20} aria-hidden="true"/>{intl.formatMessage({ id: 'More details', defaultMessage: 'More details' })}
    </Link>
  ) : null
  if (pageMedium(media.categories, uri) === 'BOOK') {
    const { reader } = readOn(media.streamingLinks ?? [], intl.locale)
    if (reader && bookCategoryOf(media.type) !== UNLISTED_CATEGORY) return <ReadOn link={reader} book={media.uri}/>
    return details
  }
  if (!season) {
    const currentUris = [media.uri, ...(media.handles ?? []).map(handle => handle.node.uri)]
    const firstSeason = firstSeasonRedirect(media.seasons, currentUris)
    if (firstSeason) return <TheaterPlay key={firstSeason} uri={asAggregatedUri(firstSeason)} season/>
  }
  return <MediaPlay media={media} fallback={details}/>
}

/** Whether a home tab lists a title of these categories: All every title, Reads every book, another tab its category's. */
const tabLists = (tab: HomeTab, categories: readonly string[]) =>
  !tab || (tab === 'BOOKS' ? mediumOfCategories(categories) === 'BOOK' : categories.includes(tab))

/**
 * The home's banner, drawn from `listings`, the rows `tab` shows: on stub.fkn.app mixed by `mixedCandidates`, and on
 * the other sites from their one row as `theaterCandidates` selects, where `final` changes nothing.
 */
const HomeHeader = ({ listings: incoming, tab = null, readingHome = false }: {
  listings: readonly TheaterListing<GetReleasingMediaPageSubscription['mediaPage']['nodes'][number]>[]
  tab?: HomeTab
  readingHome?: boolean
}) => {
  const intl = useIntl()
  const [matchMediaRoute] = useRoute(getRouterRoutePath(Route.MEDIA))
  const [waiting, setWaiting] = useState(true)
  useEffect(() => {
    const timer = setTimeout(() => setWaiting(false), THEATER_WAIT_MS)
    return () => clearTimeout(timer)
  }, [])
  const [start] = useState(Math.random)
  const visible = useCatalogueFilter()
  const listings = incoming.map(row => ({ ...row, nodes: row.nodes.filter(visible) }))
  const listing = listings.flatMap(({ nodes }) => nodes)
  // selected on the fields the hero renders, and for `THEATER_WAIT_MS` on a good source having filled them
  const candidates = site === 'stub'
    ? mixedCandidates(listings, start, waiting)
    : theaterCandidates(listing).filter(media => !waiting || fromGoodSource(media))
  // held as shown once a good source has filled it, so later merges change nothing on screen, see `holdTheaterPick`
  const held = useRef<typeof candidates[number] | undefined>(undefined)
  // A new rating can arrive after the trailer has started, including for the only candidate.
  const last = held.current
  if (last && (!visible(last) || incoming.some(row => row.nodes.some(item => !visible(item) && isSameShow(item, last))))) held.current = undefined
  held.current = holdTheaterPick(candidates, held.current, undefined, listing)
  // a pick held while a tab's listings fill is shown only where the tab lists its kind, so an empty Reads tab shows none
  const media = held.current && tabLists(tab, held.current.categories) ? held.current : undefined

  const shortDescription = media?.shortDescriptions?.at(0)?.shortDescription
  const slowLink = useSyncExternalStore(onConnectionChange, () => slowConnection(connection()))
  // a trailer playing while a source connects shares the link with the source's files: at 6 KB/s and
  // 300 ms, holding it let the source connect 8 to 12 s sooner (measured 2026-10-16)
  const starting = useSyncExternalStore(onPluginsChange, () => pluginStatuses().some(source => source.state === 'connecting' && !source.retry))
  const [waitedForSources, setWaitedForSources] = useState(false)
  useEffect(() => {
    if (!starting) return
    const timer = setTimeout(() => setWaitedForSources(true), SOURCES_WAIT_MS)
    return () => {
      clearTimeout(timer)
      setWaitedForSources(false)
    }
  }, [starting])
  // the show as listed now, since banners and trailers merge in after the pick
  const listed = media && listing.find(node => isSameShow(node, media))
  const title = useDisplayTitle(media?.titles, listed?.titles)?.title
  // a failed trailer gives way to the show's next one, or to none, never to another show: with YouTube
  // unreachable every embed fails, and re-picking on each one cycled the hero every 10 s (measured 2026-10-10).
  // The pick's own come first, then the listing's: in 2 of 8 loads the pick held only Kitsu's trailer,
  // which YouTube refuses to embed (error 150), while AniList's for the show had merged in and plays
  // (Black Clover Season 2 and Firefly Wedding, measured 2026-10-25)
  const [deadTrailers, setDeadTrailers] = useState<string[]>([])
  const spares = listed?.trailers?.filter(trailer => !deadTrailers.includes(trailer.uri)) ?? []
  // the trailer on screen stays until it fails or its show is replaced, since later merges can prepend another
  const shownTrailer = useRef<string | undefined>(undefined)
  const trailers = [...media?.trailers?.filter(trailer => !deadTrailers.includes(trailer.uri)) ?? [], ...spares]
  const trailer = slowLink || (starting && !waitedForSources)
    ? undefined
    : trailers.find(trailer => trailer.uri === shownTrailer.current) ?? trailers.at(0)
  shownTrailer.current = trailer?.uri
  // FTube autoplays on mount, including in the package. A paused player would
  // already have requested the video before the viewer pressed Play trailer.
  const reduced = useMediaQuery('(prefers-reduced-motion: reduce)')
  const [requested, setRequested] = useState<string>()
  const manual = reduced && trailer?.uri !== requested
  useEffect(() => {
    if (!reduced || requested !== trailer?.uri) setRequested(undefined)
  }, [reduced, requested, trailer?.uri])
  // with no trailer left to play, the show's banner (or cover) stands in, as in the media modal. Read off
  // the listing rather than the pick as held: over the ten picks with the trailer held, the pick as held
  // ended on a 425x600 poster in 3 and never on AniZip's 1920x1080 fanart, which the listing's node drew
  // in 8 (measured 2026-10-25)
  // the viewport stands in for the hero's own box, 5rem shorter, since each merge would otherwise swap
  // the backdrop for any higher ranked banner, also one no sharper (Kitsu's 4096x1049 to AniZip's
  // 1920x1080, measured 2026-10-25)
  const backdrop = useCoverUrl(
    trailer?.url && !manual && !readingHome ? undefined : headerImages(listed ?? media),
    media,
    { box: { width: globalThis.innerWidth, height: globalThis.innerHeight } }
  )

  const [playerPaused, setPlayerPaused] = useState(false)
  const PlaybackIcon = playerPaused ? LucidePlay : LucidePause
  const [playerMuted, setPlayerMuted] = useState(true)
  const [playerVolume, setPlayerVolume] = useState(0.25)

  const onTrailerError = useCallback(() => {
    if (trailer) setDeadTrailers(dead => [...dead, trailer.uri])
  }, [trailer])

  // Leave the first row and its retry action just below the header if the catalogue is unavailable.
  if (!media && !waiting && (readingHome || site === 'movie' || site === 'series')) {
    return <div style={{ height: 'calc(var(--stub-header-height) + 2rem)' }}/>
  }
  const still = (!trailer?.url || manual || readingHome) && backdrop
  return (
    <div css={style} className='theater'>
      {/* dimmed on stub.fkn.app alone, whose mix draws a book's or a film's picture under the text by design */}
      <div className={still && site === 'stub' ? 'player-wrapper still' : 'player-wrapper'} style={still ? { backgroundImage: `url(${backdrop})` } : undefined}>
        {
          trailer?.url && !manual && (
            <YoutubeMinimalPlayer
              url={trailer.url}
              waitForPlayback={readingHome}
              paused={playerPaused || matchMediaRoute}
              onError={onTrailerError}
              volume={playerMuted ? 0 : playerVolume}
              className="player"
            />
          )
        }
        <div className="shadow"/>
      </div>
      <div className="information">
        {trailer?.url && (
          <div className="player-controls">
            <button
              type="button"
              className={manual ? 'playback start-trailer' : 'playback'}
              aria-label={manual || playerPaused
                ? intl.formatMessage({ id: 'Play trailer', defaultMessage: 'Play trailer' })
                : intl.formatMessage({ id: 'Pause trailer', defaultMessage: 'Pause trailer' })}
              onClick={() => {
                if (!manual) return setPlayerPaused(paused => !paused)
                setPlayerPaused(false)
                setRequested(trailer.uri)
              }}
            >
              {manual ? (
                <>
                  <LucidePlay size={16} fill="currentColor" aria-hidden="true"/>
                  {intl.formatMessage({ id: 'Play trailer', defaultMessage: 'Play trailer' })}
                </>
              ) : (
                <>
                  <PlaybackIcon className="icon-outline" size={30} strokeWidth={3} stroke="black" aria-hidden="true"/>
                  <PlaybackIcon className="icon-body" size={30} aria-hidden="true"/>
                </>
              )}
            </button>
            {!manual && <VolumeControl
              defaultMuted={playerMuted}
              onMutedUpdate={setPlayerMuted}
              defaultVolume={playerVolume}
              onVolumeUpdate={volume => setPlayerVolume(volume)}
            />}
          </div>
        )}
        {/* held while the hero waits for a show, and no longer, so a row that never fills does not keep it loading */}
        <h1 className="title">{title ?? (media || !waiting ? undefined : <Placeholder className="pending"/>)}</h1>
        {
          media || !waiting
            ? (
              <TextEllipsis className="short-description">
                {shortDescription}
              </TextEllipsis>
            )
            : <PlaceholderLines count={3} className="short-description pending"/>
        }
        <div className="actions">
          {media?.uri ? <TheaterPlay key={theaterKey(media)} uri={media.uri}/> : undefined}
        </div>
      </div>
    </div>
  )
}

export default HomeHeader
