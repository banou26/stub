// What the media modal and the title page both draw: one query, the episode rows, where an episode
// plays, and the links to each source. One copy, so the two views cannot drift.

import type { VNode } from 'preact'
import type { GetMediaDetailsSubscription, GetMediaOriginsSubscription } from '../../generated/graphql'
import type { WatchSource } from '../../components/source-selector'
import type { SourceAccess } from '../../plugin-api'

import { css } from '@emotion/react'
import { Eye, EyeOff, LucidePlay } from 'lucide-react'
import { useEffect, useRef, useState } from 'preact/hooks'
import { defineMessages, useIntl } from 'react-intl'
import { useSubscription } from 'urql'
import { Link } from 'wouter'

import { Medium, OriginFilter } from '../../generated/graphql'
import { gql } from '../../generated'
import { NAME_LIST } from '../../i18n'
import { friendName, useMediaFriends } from '../../social/use-media-friends'
import Paged from '../../components/paged'
import Loading, { LOADING_ROOM } from '../../components/loading'
import Placeholder from '../../components/placeholder'
import TextEllipsis from '../../components/text-ellipsis'
import { StarScore, starScoreStyle } from '../../components/media-score'
import OriginIcon from '../../components/origin-icon'
import SourceSelector, { RouteLink } from '../../components/source-selector'
import { FilmProgress, WatchProgress } from '../../components/watch-progress'
import { isMovieMedia } from './movie'
import { MEDIA_TRACKING } from '../../components/media-tracking-query'
import { trackingId } from '../../tracking/aggregate'
import { WATCHED_AT } from '../../tracking/watched'
import { AggregatedUri, fromAggregatedUri, matchAggregatedUris } from '../../utils/uri'
import { releasedAtOf, scheduledAt, timedAt, unreleasedEpisodes, unreleasedOf } from './episodes'
import { nextThumbnail } from '../../utils/thumbnails'
import { getRoutePath, Route } from '../path'
import { releaseDateAttribute, releaseDateDisplay } from '../../utils/release-date'
import { formatCountdown } from '../../utils/countdown'
import { readBlurEpisodeScores, watchBlurEpisodeScores } from '../../utils/blur-episode-scores'
import { hideEpisodeSpoilers } from '../../utils/episode-spoilers'
import { readOpenInNewTab, watchOpenInNewTab } from '../../utils/open-in-new-tab'
import { safeHttpUrl, sourceWebsite } from '../../utils/url'
import { useNow } from '../../utils/use-now'
import { declaredAccess, usePluginStatuses } from '../../utils/use-plugin-statuses'
import { useSetting } from '../../utils/use-setting'
import { siteStatuses } from '../../tracking/site-status'
import { canPlay, playbackRequirement, sourceAccess } from '../../sources/playable'
import { readDisabledSources, watchDisabledSources } from '../../sources/disabled-sources'
import { useHiddenIcons } from '../../sources/hidden-icons'
import { viewerCountry } from '../../sources/country'
import { STREAMING_ORIGINS } from '../../sources/justwatch/id'
import { BOOK_CATALOGUES, READING_ORIGINS } from '../../worker/graph/plugins/origins'
import { NON_WATCH_ORIGINS } from '../../sources/built-in'
import { episodeOriginIds } from './episode-origins'
import { namesSameWork, pageMedium } from './modal-media'
import { currentEpisode, playTarget, watchedEpisode, type Tracked } from '../title/facts'
import { newestKept, playedShare, usePositions, type KeptPosition } from '../../utils/watch-positions'

export const GET_MEDIA_DETAILS = gql(`
  subscription GetMediaDetails($input: MediaInput!, $descriptionInput: MediaDescriptionInput!, $details: Boolean! = false) {
    media(input: $input) {
      ...MediaFragment
      titles {
        language
        title
        score
      }
      descriptions(input: $descriptionInput) {
        language
        description
      }
      covers {
        language
        url
      }
      banners {
        language
        url
      }
      trailers {
        uri
        origin
        id
        url
        thumbnail
      }
      popularity
      categories
      type
      startDate
      endDate
      season
      seasonYear
      averageScore
      genres
      tags
      spoilerTags
      isAdult
      franchise {
        nodes {
          uri
          format
          status
          episodeCount
          startDate
          titles {
            language
            title
          }
        }
        edges {
          from
          to
          relation
        }
      }
      relations {
        relation
        format
        node {
          _id
          uri
          origin
          id
          url
          status
          episodeCount
          startDate
          titles {
            language
            title
          }
          covers {
            url
            color
          }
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
            ...EpisodeFragment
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
          }
        }
      }
      episodeCount
      chapterCount
      volumeCount
      countryOfOrigin
      status
      settled
      seasons {
        number
        uri
      }
      nextAiringEpisode {
        episodeNumber
        airingAt
      }
      airingSchedule {
        episodeNumber
        airingAt
      }
      duration
      sourceMaterial @include(if: $details)
      studios @include(if: $details)
      characters @include(if: $details) {
        name
        image
        url
        role
        age
        gender
        voiceActors {
          uri
          name
          image
          url
          language
        }
      }
      staff @include(if: $details) {
        uri
        name
        image
        url
        roles
      }
      themes @include(if: $details) {
        kind
        sequence
        group
        title
        artists
        versions { version episodes spoiler youtubeId }
      }
      ratings {
        source
        value
        scale
      }
      recommendations @include(if: $details) {
        rating
        node {
          ...MediaFragment
          type
          status
          startDate
          titles {
            language
            title
          }
          covers {
            url
            color
          }
        }
      }
      streamingLinks {
        site
        url
        icon
        country
        language
        reads
      }
    }
  }
`)

const GET_MEDIA_ORIGINS = gql(`
  subscription GetMediaOrigins($input: OriginPageInput!) {
    originPage(input: $input) {
      nodes {
        ...OriginFragment
      }
    }
  }
`)

export type DetailsMedia = NonNullable<GetMediaDetailsSubscription['media']>
export type DetailsEpisode = DetailsMedia['episodes'][number]
type DetailsHandle = DetailsEpisode['handles'][number]
/** What an episode row reads, which the watch page's query asks for too. */
type ListEpisode = Pick<DetailsEpisode, 'uri' | 'episodeNumber' | 'filler' | 'recap' | 'releaseDate' | 'runtime' | 'averageScore' | 'titles' | 'shortDescriptions' | 'thumbnails'>
  & { handles: { relation: string, node: Pick<DetailsHandle['node'], 'uri' | 'origin' | 'url' | 'releaseDate' | 'titles'> }[] }
type ListMedia = Pick<DetailsMedia, 'uri' | 'status' | 'settled' | 'episodeCount' | 'nextAiringEpisode' | 'airingSchedule'>
  & { episodes: readonly ListEpisode[] }

/**
 * The viewer's tracking of a media, its status and progress, once the worker has answered for that
 * work: urql keeps the last result while a new subscription starts, which after a navigation is the
 * previous work's. Asked as its tracking row asks (`pageMedium` of its categories and address): a book as a book, a
 * video naming no medium, and nothing of a title nothing has filed yet.
 */
export const useTrackingSummary = (uri: string | undefined, categories: readonly string[] | null | undefined): Tracked =>
  useTracking(uri, categories)?.summary

/** `useTrackingSummary`'s answer whole, each tracker's own beside the summary, or undefined until it answered for that work. */
export const useTracking = (uri: string | undefined, categories: readonly string[] | null | undefined) => {
  const medium = uri ? pageMedium(categories, uri) : undefined
  const named = medium === 'BOOK' ? Medium.Book : undefined
  const [{ data }] = useSubscription({
    query: MEDIA_TRACKING,
    variables: { input: { uri: uri ?? '', ...named && { medium: named } } },
    pause: !medium
  })
  const tracking = data?.tracking
  return tracking && namesSameWork(tracking._id.slice(trackingId('', named).length), uri) ? tracking : undefined
}

const PLAY_LABELS = defineMessages({
  Play: { id: 'Play', defaultMessage: 'Play' },
  Continue: { id: 'Continue#resume watching', defaultMessage: 'Continue', description: 'resume watching' },
  Rewatch: { id: 'Rewatch', defaultMessage: 'Rewatch' },
})

/** Play, Continue or Rewatch from the viewer's tracking. The banner supplies a fallback when that episode is missing or not yet out. */
export const MediaPlay = ({ media, fallback = null }: { media: DetailsMedia | null | undefined, fallback?: VNode | null }) => {
  const intl = useIntl()
  const tracked = useTrackingSummary(media?.uri, media?.categories)
  const now = useNow()
  if (!media) return null
  const unreleased = unreleasedOf(media, new Date(now))
  const target = playTarget(media.episodes.map((episode, index) => ({ ...episode, unreleased: unreleased[index]! })), tracked)
  const film = target && isMovieMedia(media) ? media.episodes.find(episode => episode.uri === target.episodeUri) : undefined
  return target
    ? (
      <Link className="play" style={film ? { position: 'relative', overflow: 'hidden' } : undefined} href={getRoutePath(Route.WATCH, { mediaUri: media.uri, episodeUri: target.episodeUri })}>
        <LucidePlay size={20} fill="currentColor" aria-hidden="true"/>{intl.formatMessage(PLAY_LABELS[target.label])}
        {film && <FilmProgress episode={film}/>}
      </Link>
    )
    : fallback
}

type Origin = GetMediaOriginsSubscription['originPage']['nodes'][number] & { pluginPlayer: boolean, trackingOnly: boolean }
type Offer = { relation: string, node: { origin: string, url?: string | null } }

/** The added sources as they stand, and the origins among them that play their own releases here: connected, with a player, not turned off. */
const useAdded = () => {
  const plugins = usePluginStatuses()
  const disabled = useSetting(readDisabledSources, watchDisabledSources)
  const players: ReadonlySet<string> = new Set(plugins.flatMap(plugin => plugin.state === 'connected'
    ? plugin.sources?.filter(source => source.hasPlayer && !disabled.includes(source.origin)).map(source => source.origin) ?? []
    : []))
  return { plugins, players, disabled }
}

const useOrigins = (ids: string[] | undefined, { plugins, players }: ReturnType<typeof useAdded>) => {
  const [{ data, operation }] = useSubscription({
    query: GET_MEDIA_ORIGINS,
    variables: { input: { ids: ids ?? [], filters: [OriginFilter.IsNotApiOnly] } },
    pause: !ids
  })
  const asked = operation?.variables.input.ids
  const noPlan = useSetting(() => siteStatuses.read('crunchyroll')?.noPlan, changed => siteStatuses.watch('crunchyroll', changed))
  const origins = (data?.originPage?.nodes ?? []).map(origin => ({
    ...origin, pluginPlayer: players.has(origin.id), trackingOnly: origin.id === 'cr' && !!noPlan,
  }))
  return { origins, plugins, answered: !ids || ids.every(id => asked?.includes(id)) }
}

const watchLinks = (offers: readonly Offer[]) =>
  offers.filter(handle => handle.relation === 'SAME_AS' && handle.node.url && STREAMING_ORIGINS.has(handle.node.origin))

/**
 * The origins `useWatchSources` draws its sources from, known in the same render as the media, while the sources
 * themselves wait on their own query. An origin counts with a handle that names a page, or with several handles, as a
 * catalogue's lone row with no address plays nowhere. An added source that plays its own releases (`players`) counts
 * with one row and no address too: a file on the viewer's own server is one row, and its address stays in the source.
 */
export const watchOriginIds = (
  episode: DetailsEpisode | undefined,
  offers: readonly Offer[] = [],
  players: ReadonlySet<string> = new Set()
): string[] => {
  if (!episode) return []
  const byOrigin = new Map<string, number>()
  const withUrl = new Set<string>()
  for (const handle of episode.handles ?? []) {
    if (handle.relation !== 'SAME_AS' || NON_WATCH_ORIGINS.has(handle.node.origin)) continue
    byOrigin.set(handle.node.origin, (byOrigin.get(handle.node.origin) ?? 0) + 1)
    if (handle.node.url) withUrl.add(handle.node.origin)
  }
  const episodeSources = [...byOrigin.entries()]
    .filter(([origin, count]) => count > 1 || withUrl.has(origin) || players.has(origin))
    .map(([origin]) => origin)
  return [...new Set([...episodeSources, ...watchLinks(offers).map(handle => handle.node.origin)])]
}

/**
 * Sites that can play an episode here, followed by availability information.
 * `offers` are media-level handles for a streaming site the episode itself does not name,
 * which is where a film's offers live. Until `answered`, a source just named waits on its origin's own
 * answer, a worker round trip after the media's, and is missing from `sources`. `serviceIds` keeps the link
 * row from repeating streaming services. An added player opens a file in Stub, so its catalogue link stays separate.
 */
export const useWatchSources = (
  episode: DetailsEpisode | undefined,
  mediaUri: string,
  offers: readonly Offer[] = []
): { sources: WatchSource[], answered: boolean, serviceIds: string[] } => {
  const added = useAdded()
  const ids = watchOriginIds(episode, offers, added.players)
  const { origins, plugins, answered } = useOrigins(episode ? ids : undefined, added)
  // as the watch page's cards read it: what stub knows of the site, else what its added source declared
  const accessOf = (origin: string) => sourceAccess(origin, declaredAccess(plugins, origin))
  return {
    sources: episode ? watchSources(episode, mediaUri, origins, watchLinks(offers), accessOf) : [],
    answered,
    serviceIds: ids.filter(id => !added.players.has(id)),
  }
}

/**
 * What a page asks `media` about: the route's uri and the name its address spells, held while the address names the
 * same work, so the address growing to the cluster's uri, or taking the work's name, does not restart the subscription.
 */
export const useAskedAddress = (uri: string | undefined, slug: string | undefined) => {
  const [asked, setAsked] = useState({ uri, slug })
  useEffect(() => {
    setAsked(prev => prev.uri && matchAggregatedUris(prev.uri as AggregatedUri, (uri ?? '') as AggregatedUri) ? prev : { uri, slug })
  }, [uri])
  return asked
}

/**
 * Whether the media asked for at `uri` has settled since the page asked: a source joining later turns `settled` false
 * again, and a place held until the media settles is not held a second time.
 */
export const useSettledOnce = (uri: string | undefined, settled: boolean | null | undefined) => {
  const once = useRef<string | undefined>(undefined)
  if (settled) once.current = uri
  return once.current !== undefined && once.current === uri
}

const watchSources = (
  episode: ListEpisode, mediaUri: string, origins: readonly Origin[], links: readonly Offer[] = [],
  accessOf?: (origin: string) => SourceAccess
): WatchSource[] =>
  origins
    .filter(origin => !NON_WATCH_ORIGINS.has(origin.id))
    .map(origin => {
      // SAME_AS only. Everything below routes into PLAYBACK: `sourceUri` is handed to the watch route
      // and resolved back to a handle to play, so a node that is merely PART_OF this episode would be
      // asked to play a different episode. No source emits a PART_OF episode handle today; the filter
      // is here so that the day one does, it shows up as a missing row rather than a wrong stream.
      const handles =
        (episode.handles ?? [])
          .filter(handle => handle.relation === 'SAME_AS' && handle.node.origin === origin.id)
          .map(handle => handle.node)
      const handle = handles.at(0)
      const sourceUri = handle?.uri
      // The watch page offers the extension for a service that needs it.
      const playable = canPlay(origin.id, handle?.url, 'extension')
      // named even for several releases: a watch address with no source opens the page's own pick
      const watchPath = episode.uri && sourceUri
        ? getRoutePath(Route.WATCH, { mediaUri, episodeUri: episode.uri, sourceUri })
        : undefined
      // A catalogue URL alone says nothing about the plugin's ability to play it.
      const inApp = !origin.trackingOnly && (playable || origin.pluginPlayer)
      return {
        id: origin.id,
        name: origin.name ?? origin.id,
        icon: origin.icon,
        color: origin.color,
        href: inApp
          ? watchPath
          : safeHttpUrl(handle?.url ?? links.find(link => link.node.origin === origin.id)?.node.url),
        external: !inApp,
        active: false,
        releases: !origin.trackingOnly && handles.length > 1
          ? handles.map(node => ({ uri: node.uri, label: node.titles?.at(0)?.title ?? node.uri, external: false, active: false }))
          : undefined,
        access: accessOf?.(origin.id),
        requirement: playbackRequirement(origin.id, handle?.url),
      } satisfies WatchSource
    })
    .filter(source => source.href)
    .sort((a, b) => Number(a.external) - Number(b.external))

type StreamingLink = NonNullable<DetailsMedia['streamingLinks']>[number]

const hostOf = (url: string | null | undefined) => {
  try {
    return url ? new URL(url).hostname.replace(/^www\./, '') : undefined
  } catch {
    return undefined
  }
}

// a site's other hosts are parents or parts of it: AniList links Prime Video on www.amazon.com, and its icon a handle on
// watch.amazon.com (2026-10-30)
const sameSite = (host: string, other: string) => host === other || host.endsWith(`.${other}`) || other.endsWith(`.${host}`)

/** Only usable listings for the viewer's country can supply a destination or reserve a site. */
const listingsForViewer = (links: readonly StreamingLink[]) => {
  const country = viewerCountry()
  return links.flatMap(link => {
    if (link.country && link.country !== country) return []
    const url = sourceWebsite(link.url)
    const host = hostOf(url)
    return url && host ? [{ ...link, url, host }] : []
  })
}

/** Source icons except those in `except` and sites already drawn in `taken`. */
export const SourceLinks = (
  { uri, handles: named, links, except = [], taken = [] }:
  {
    uri: string | undefined
    handles: readonly { relation: string, node: { origin: string, url?: string | null } }[] | undefined
    links?: readonly StreamingLink[] | null
    except?: readonly string[]
    taken?: readonly string[]
  }
) => {
  const origins = uri ? fromAggregatedUri(uri as AggregatedUri)?.handleUrisValues : undefined
  const handles = named?.filter(handle => !READING_ORIGINS.has(handle.node.origin))
  // The aggregated uri names the SAME_AS cluster and nothing else, by construction: `aggregateMedia`
  // builds it from the cluster members. So an origin that reaches this media only as PART_OF, which is
  // every origin that cannot name a run, was never in this list and its row was never rendered. Its
  // url was carried all the way to the client and dropped one line short of the screen.
  //
  // Unioned rather than replaced: the uri can name an origin whose handle row is not in this
  // selection, so deriving from `handles` alone would silently remove rows that render today.
  const originIds = [
    ...new Set([
      ...origins?.flatMap(origin => READING_ORIGINS.has(origin.origin) ? [] : [origin.origin]) ?? [],
      ...handles?.map(handle => handle.node.origin) ?? [],
    ])
  ]
  const hidden = useHiddenIcons()
  // the hidden ones too, so a link to a site whose icon the viewer hid stays hidden with it, and unfiltered, so the
  // answer names every source here
  const ids = [...new Set([...originIds, ...hidden])]
  const [{ data: originData, operation }] = useSubscription({
    query: GET_MEDIA_ORIGINS,
    variables: { input: { ids } },
  })
  const answered = originData?.originPage?.nodes
  // The links wait for the answer naming every source here, as until then the sites they must not stand on are not all
  // known. The answer shown is the last one's until the worker answers for a source just named (the modal's links drew
  // beside no icon, 2026-10-29), and a cold worker's first comes before its sources have said who they are (2026-10-30).
  const asked = operation?.variables.input.ids
  // a book catalogue's id (a MyAnimeList manga's) is no source's, so no answer ever names it
  const ready = answered && ids.every(id => asked?.includes(id))
    && originIds.every(id => BOOK_CATALOGUES.has(id) || answered.some(origin => origin.id === id))
  // Once drawn, the links stay while the address only grows, so none is drawn, removed and drawn again as each source
  // joins it; one on the site of a new source's handle still goes at once, as it is left out by its url
  const drawnFor = useRef<readonly string[]>([])
  if (ready) drawnFor.current = originIds
  const drawn = answered && (ready || (drawnFor.current.length > 0 && drawnFor.current.every(id => originIds.includes(id))))
  const listings = listingsForViewer(links ?? [])
  // Hidden sources still reserve their sites so a separate listing cannot bring the icon back.
  const seen = [...answered?.map(origin => origin.url) ?? [], ...handles?.map(handle => handle.node.url) ?? [], ...taken]
    .flatMap(url => hostOf(sourceWebsite(url)) ?? [])
  return (
    <span className="origins">
      {answered?.map(origin => {
        if (origin.isApiOnly || hidden.has(origin.id) || except.includes(origin.id)) return
        // A season's own page beats the whole series, regardless of the scores ordering the handles.
        const pages = handles?.filter(handle => handle.node.origin === origin.id)
          .flatMap(handle => {
            const url = sourceWebsite(handle.node.url)
            return url ? [{ url, relation: handle.relation }] : []
          })
        const site = sourceWebsite(origin.url)
        const host = hostOf(site)
        const href = pages?.find(page => page.relation === 'SAME_AS')?.url ?? pages?.[0]?.url
          ?? (host && listings.find(link => sameSite(link.host, host))?.url) ?? site
        if (!href) return
        const name = origin.name ?? origin.id
        return (
          <a className="origin" href={href} target="_blank" rel="noopener noreferrer" title={name} aria-label={name} key={origin.id}>
            <OriginIcon icon={origin.icon} name={name}/>
          </a>
        )
      })}
      {drawn && listings.map(link => {
        if (seen.some(site => sameSite(site, link.host))) return
        seen.push(link.host)
        return (
          <a className="origin" href={link.url} target="_blank" rel="noopener noreferrer" title={link.site} aria-label={link.site} key={link.host}>
            <OriginIcon icon={link.icon} name={link.site}/>
          </a>
        )
      })}
    </span>
  )
}

const episodesStyle = css`
  border-top: 0.1rem solid var(--stub-line, rgba(255, 255, 255, 0.1));

  /* the room a row's loading mark hangs into, or a wrapped title's mark reaches the date; held after the marks go, so
     nothing moves */
  &.marks .origins {
    padding-inline-end: ${LOADING_ROOM};
  }

  .episode {
    position: relative;
    display: flex;
    border-bottom: 0.1rem solid var(--stub-line, rgba(255, 255, 255, 0.1));
    color: var(--stub-text, rgb(255, 255, 255));
    text-decoration: none;
    overflow: hidden;
    height: 10rem;

    & > .episode-link {
      position: absolute;
      inset: 0;
      z-index: 0;
      color: inherit;
      text-decoration: none;
    }

    /* inside the row, which clips what is drawn past it */
    & > .episode-link:focus-visible {
      outline: 2px solid var(--stub-text, rgba(255, 255, 255, 0.8));
      outline-offset: -2px;
    }

    &:hover {
      background-color: var(--stub-control, rgba(255, 255, 255, 0.05));
    }

    /* the episode playing */
    &:has(> .episode-link[aria-current]) {
      background-color: var(--stub-hover, rgba(255, 255, 255, 0.08));
      box-shadow: inset calc(0.3rem * var(--inline-sign, 1)) 0 0 #fff;
    }

    /* Keep the reveal button at full contrast even before the episode airs. */
    &.unreleased > :not(.thumbnail), &.unreleased .thumbnail > img {
      opacity: 0.45;
    }

    .number {
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 2rem;
      font-weight: bold;
      min-width: 7.5rem;
    }

    .thumbnail {
      position: relative;
      overflow: hidden;
      flex-shrink: 0;
      margin: auto 0;
      height: 7.5rem;
      aspect-ratio: 16 / 9;
      background-color: var(--stub-control, rgb(35, 35, 35));
      border-radius: .5rem;
      margin-inline-end: 2.5rem;
      /* decorative only, let the row link under it take hovers and clicks */
      pointer-events: none;

      & > img {
        display: block;
        width: 100%;
        height: 100%;
        object-fit: cover;
      }

      &[data-hidden] > img {
        filter: blur(1.2rem) brightness(.6);
        transform: scale(1.3);
      }

      [data-friends] {
        position: absolute;
        inset-inline-start: .4rem;
        bottom: .7rem;
        display: flex;
        font-size: 1.1rem;
        font-weight: 600;
        bdi {
          display: grid;
          place-items: center;
          height: 2.2rem;
          min-width: 2.2rem;
          padding-inline: .25rem;
          border: 1px solid #fff9;
          border-radius: 2rem;
          background: #252525;
        }
        bdi + bdi { margin-inline-start: -.4rem; }
      }

      .episode-details {
        position: absolute;
        inset: 0;
        display: grid;
        place-items: center;
        padding: .4rem;
        border: none;
        border-radius: inherit;
        background: transparent;
        color: white;
        cursor: pointer;
        pointer-events: auto;

        &[aria-expanded=true] { place-items: start end; }
        &:focus-visible { outline: 2px solid white; outline-offset: -2px; }
        svg {
          box-sizing: content-box;
          padding: .6rem;
          background: rgba(0, 0, 0, .65);
          border-radius: 50%;
        }
        &:hover svg { background: #000; }
      }
    }

    .content {
      min-width: 0;
      flex: 1;
      display: flex;
      flex-direction: column;
      justify-content: center;
      min-height: 0;

      & > .header {
        display: flex;
        flex-shrink: 0;

        & > .title {
          min-width: 0;
          font-size: 2rem;
          font-weight: bold;
        }
        .episode-kind {
          display: inline-block;
          margin-inline-end: 0.65rem;
          padding: 0.15em 0.45em;
          border: 1px solid currentColor;
          border-radius: 0.4rem;
          color: var(--stub-text, rgba(255, 255, 255, 0.8));
          font-size: 1.2rem;
          font-weight: 600;
          vertical-align: 0.12em;
        }
        & > .origins {
          position: relative;
          z-index: 1;
          display: flex;
          align-items: center;
          margin-inline-start: 1rem;
          flex: none;
          max-width: calc(100% - 1rem);
        }

        &:has([data-many]) > .title {
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }

        &:has(.more-sources) > .origins {
          max-width: calc(100% - min(9rem, 30%));
        }
      }

      & > .description {
        flex: 0 1 auto;
        min-height: 0;
        margin-top: 0.5rem;
        max-height: 6rem;
        overflow: hidden;

        & > .ellipsis {
          white-space: pre-wrap;
          overflow: hidden;
        }
      }
    }

    .side {
      display: flex;
      flex-direction: column;
      align-items: flex-end;
      justify-content: center;
      gap: 0.4rem;
      flex-shrink: 0;
      padding-block: 0;
      padding-inline: 2rem 2.5rem;
      /* decorative, like the thumbnail above it: the whole row is one link; controls opt back in */
      pointer-events: none;

      & > .date {
        font-size: 1.5rem;
        font-weight: 600;
        color: var(--stub-text, rgba(255, 255, 255, 0.8));
        white-space: nowrap;
        text-align: end;
      }

      & > .episode-rating {
        position: relative;
        z-index: 1;
        display: inline-flex;
        align-items: center;
        padding: 0.2rem 0.6rem;
        border-radius: 0.4rem;
        border: 0.1rem solid var(--stub-line, rgba(255, 255, 255, 0.14));
        background: var(--stub-control, rgba(255, 255, 255, 0.06));
        color: inherit;
        font: inherit;
        font-size: 1.3rem;

        &:is(button) {
          pointer-events: auto;
          cursor: pointer;

          &:hover {
            background: var(--stub-hover, rgba(255, 255, 255, 0.12));
            border-color: var(--stub-edge, rgba(255, 255, 255, 0.28));
          }

          &:focus-visible {
            outline: 2px solid var(--stub-text, rgba(255, 255, 255, 0.8));
            outline-offset: 2px;
          }
        }

        & > .value {
          display: inline-flex;
          filter: blur(0.45rem);
          user-select: none;
          transition: filter 0.15s ease;
        }

        &.revealed > .value {
          filter: none;
          user-select: auto;
        }

        .score {
          ${starScoreStyle}
        }
      }
    }
  }

  /* Keep the normal row height until extra lines of sources need more room. */
  .episode:has(.more-sources) {
    height: auto;
    min-height: 10rem;
    padding-block: 0.8rem;
  }

  & > .empty {
    padding: 3rem 0;
    color: var(--stub-muted, rgba(255, 255, 255, 0.6));
    font-size: 1.6rem;
    text-align: center;
  }

  .episode.placeholder .title-pending {
    width: 20rem;
    height: 2rem;
  }

  @media (max-width: 768px) {
    .episode {
      display: grid;
      grid-template-columns: auto auto minmax(0, 1fr);
      align-content: center;
      /* one height whatever has arrived, since a row's icons and description land after its title */
      height: 12.5rem;
      padding: 0.8rem 0;

      &:has(.src:nth-child(5)), &:has(.side > .date) { height: auto; min-height: 12.5rem; }

      .number {
        grid-row: span 2;
        min-width: 3.5rem;
        font-size: 1.6rem;
      }

      .thumbnail {
        grid-row: span 2;
        height: 5rem;
        margin-inline-end: 1rem;

        [data-friends] {
          bottom: .5rem;
          bdi { height: 1.8rem; min-width: 1.8rem; }
        }
        .episode-details[aria-expanded=true]:has(+ [data-friends]) svg { padding: .3rem; }
      }

      .content {
        & > .header {
          flex-wrap: wrap;
          gap: 0.4rem 1rem;

          & > .title {
            flex-basis: 100%;
            font-size: 1.5rem;
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
          }
          & > .origins, &:has(.more-sources) > .origins {
            max-width: 100%;
            min-height: 2.8rem;
            margin-inline-start: 0;
          }
        }
        & > .description {
          font-size: 1.3rem;
          max-height: 3.2rem;
        }
      }

      .side {
        flex-direction: row;
        align-items: center;
        flex-wrap: wrap;
        gap: 0.8rem;
        padding-block: 0.4rem 0;
        padding-inline: 0 1rem;
        min-width: 0;
        & > .date { white-space: normal; overflow-wrap: anywhere; text-align: start; }
      }
    }
  }
`

const Episode = (
  { episode, index, mediaUri, sourceUri, current, origins, loading, unreleased, airingAt, scheduled, now, watched, progress, openInNewTab, blurRatings, protect, showGuide, friends }:
  {
    episode: ListEpisode, index: number, mediaUri: string, sourceUri?: string, current: boolean, origins: readonly Origin[], loading: boolean
    unreleased: boolean, airingAt?: string, scheduled?: string, now: number, watched: boolean, progress?: number, openInNewTab: boolean, blurRatings: boolean, protect: boolean, showGuide: boolean
    friends: string[]
  }
) => {
  const intl = useIntl()
  // one thumbnail per source, score first; a host that refuses this viewer must not blank the row
  const [failedThumbnails, setFailedThumbnails] = useState<ReadonlySet<string>>(() => new Set())
  // A row can be reused for another season's episode before an effect could hide its details.
  const [shown, setShown] = useState<{ media: string, episode: string }>()
  const revealed = !!shown && namesSameWork(shown.media, mediaUri) && namesSameWork(shown.episode, episode.uri)
  const toggle = () => setShown(revealed ? undefined : { media: mediaUri, episode: episode.uri })
  const thumbnail = nextThumbnail(episode.thumbnails, failedThumbnails)
  const releasedAt = airingAt ?? scheduled ?? releasedAtOf(episode)
  const airsIn = unreleased && airingAt ? formatCountdown(Date.parse(airingAt) - now) : undefined
  const released = airsIn ? intl.formatMessage({ id: 'in {countdown}', defaultMessage: 'in {countdown}' }, { countdown: airsIn }) : releaseDateDisplay(releasedAt, { upcoming: unreleased, locale: intl.locale })
  const sources = unreleased ? [] : watchSources(episode, mediaUri, origins)
  const bar = unreleased ? undefined : progress ?? (watched ? 1 : undefined)
  const hidden = protect && !revealed
  const watchedBy = !hidden && !unreleased && friends.length
    ? intl.formatMessage({ id: 'Watched by {names}', defaultMessage: 'Watched by {names}' }, { names: intl.formatList(friends, NAME_LIST) })
    : undefined
  const number = episode.episodeNumber ?? index + 1
  const detailsAction = protect && (thumbnail || episode.titles?.[0]?.title || episode.shortDescriptions?.[0]?.shortDescription || (!unreleased && episode.averageScore != null))
    ? hidden
      ? intl.formatMessage({ id: 'Show episode {number} details', defaultMessage: 'Show episode {number} details' }, { number })
      : intl.formatMessage({ id: 'Hide episode {number} details', defaultMessage: 'Hide episode {number} details' }, { number })
    : undefined
  const kind = !showGuide ? undefined : episode.filler && !episode.recap
    ? intl.formatMessage({ id: 'Filler', defaultMessage: 'Filler' })
    : episode.recap && !episode.filler ? intl.formatMessage({ id: 'Recap', defaultMessage: 'Recap' }) : undefined
  const namedTitle = hidden ? undefined : episode.titles?.at(0)?.title
  const episodeTitle = namedTitle ?? (unreleased ? intl.formatMessage({ id: 'Unreleased episode', defaultMessage: 'Unreleased episode' }) : intl.formatMessage({ id: 'Episode {number}', defaultMessage: 'Episode {number}' }, { number }))
  const episodeLabel = namedTitle
    ? (episode.episodeNumber != null ? `${episode.episodeNumber} ${namedTitle}` : namedTitle)
    : episodeTitle

  return (
    <div className={unreleased ? 'episode unreleased' : 'episode'}>
      {
        episode.uri && !unreleased
          ? (
            <RouteLink
              className="episode-link"
              title={watchedBy}
              href={getRoutePath(Route.WATCH, { mediaUri, episodeUri: episode.uri, sourceUri })}
              newTab={openInNewTab}
              aria-current={current ? 'page' : undefined}
              aria-label={kind ? intl.formatList([episodeLabel, kind], { type: 'unit' }) : episodeLabel}
            />
          )
          : undefined
      }
      <div className="number">{episode.episodeNumber}</div>
      <div className="thumbnail" data-hidden={hidden || undefined}>
        {thumbnail ? <img src={thumbnail} alt="" onError={() => setFailedThumbnails(prev => new Set(prev).add(thumbnail))}/> : undefined}
        {detailsAction && (
          <button type="button" className="episode-details" aria-expanded={revealed}
            aria-label={detailsAction} title={detailsAction} onClick={toggle}>
            {hidden ? <Eye size={19} aria-hidden="true"/> : <EyeOff size={16} aria-hidden="true"/>}
          </button>
        )}
        {watchedBy && (
          <span data-friends="episode" role="img" aria-label={watchedBy} title={watchedBy}>
            {friends.slice(0, 3).map(name => <bdi>{Array.from(name)[0]}</bdi>)}
            {friends.length > 3 && <bdi>{intl.formatNumber(friends.length - 3, { signDisplay: 'always', useGrouping: false })}</bdi>}
          </span>
        )}
        <WatchProgress share={bar}/>
      </div>
      <div className="content">
        <div className="header">
          <div className="title" title={episodeTitle}>
            {kind && <span className="episode-kind">{kind}</span>}
            {episodeTitle}
          </div>
          <span className="origins">
            <SourceSelector compact openInNewTab={openInNewTab} sources={sources} />
            {loading ? <Loading/> : undefined}
          </span>
        </div>
        {
          !hidden && episode.shortDescriptions?.at(0)
            ? (
              <div className="description" dir="auto">
                <TextEllipsis className="ellipsis">
                  {episode.shortDescriptions?.at(0)?.shortDescription}
                </TextEllipsis>
              </div>
            )
            : undefined
        }
      </div>
      <div className="side">
        {
          released
            ? <time className="date" dateTime={releaseDateAttribute(releasedAt)}>{released}</time>
            : undefined
        }
        {
          !hidden && !unreleased && episode.averageScore != null
            ? blurRatings
              ? (
                <button
                  type="button"
                  className={revealed ? 'episode-rating revealed' : 'episode-rating'}
                  data-episode-rating
                  data-revealed={String(revealed)}
                  aria-pressed={revealed}
                  aria-label={revealed
                    ? undefined
                    : intl.formatMessage({ id: 'Show episode rating', defaultMessage: 'Show episode rating' })}
                  title={revealed
                    ? intl.formatMessage({ id: 'Hide episode rating', defaultMessage: 'Hide episode rating' })
                    : intl.formatMessage({ id: 'Show episode rating', defaultMessage: 'Show episode rating' })}
                  onClick={event => {
                    event.preventDefault()
                    event.stopPropagation()
                    toggle()
                  }}
                >
                  <span className="value" aria-hidden={!revealed}>
                    <StarScore percent={episode.averageScore}/>
                  </span>
                </button>
              )
              : (
                <span
                  className="episode-rating revealed"
                  data-episode-rating
                  data-revealed="true"
                >
                  <span className="value">
                    <StarScore percent={episode.averageScore}/>
                  </span>
                </span>
              )
            : undefined
        }
      </div>
    </div>
  )
}

// a cour
const EPISODES_PAGE = 12

/** The episode list and player navigation must agree on which episode titles can be shown. */
export const episodeProgress = (episode: ListEpisode, tracked: Tracked, count?: number | null, positions?: KeptPosition[]) => {
  const uris = (episode.handles ?? []).filter(handle => handle.relation === 'SAME_AS').map(handle => handle.node.uri)
  const progress = playedShare(newestKept(uris, positions), episode.runtime)
  return { progress, watched: watchedEpisode(episode.episodeNumber, tracked, count) || (progress ?? 0) >= WATCHED_AT }
}

/** `count` rows' placeholders, for a list whose rows have not arrived. */
export const EpisodesPlaceholder = ({ count = 3 }: { count?: number }) => (
  <div className="episodes" css={episodesStyle}>
    {Array.from({ length: count }, (_, index) => (
      <div className="episode placeholder" key={index} aria-hidden="true">
        <div className="number"/>
        <Placeholder className="thumbnail"/>
        <div className="content">
          <div className="header"><Placeholder className="title-pending"/></div>
        </div>
      </div>
    ))}
  </div>
)

/** Past this many pages, a list draws the box to type a number in. */
export const JUMP_PAGES = 7

/** The look of the box past a long list's seventh page that takes a number and shows its page. */
export const jumpStyle = css`
  display: flex;
  justify-content: flex-end;
  margin-bottom: 1.2rem;

  & > label {
    display: flex;
    align-items: center;
    gap: 0.8rem;
    font-size: 1.4rem;
    color: var(--stub-text, rgba(255, 255, 255, 0.8));
  }

  & input {
    width: 9rem;
    height: 3.2rem;
    padding: 0 0.8rem;
    border-radius: 0.6rem;
    border: 0.1rem solid var(--stub-line, rgba(255, 255, 255, 0.18));
    background: var(--stub-surface, rgb(30, 30, 30));
    color: var(--stub-text, #fff);
    font: inherit;
    font-variant-numeric: tabular-nums;
  }
`

/**
 * A series' episode rows a page at a time, opening on the page holding `current`, else the viewer's next episode by
 * `tracked`; an unreleased one dimmed, not linked and dated by AniList's schedule while that time is ahead, before any
 * source, the first of them counting down to its time when AniList or its best-ranked source names one. Each thumbnail
 * carries a bar for how far the viewer got: the share where they last stopped in any of the episode's sources, else
 * full once `tracked` says it is watched. With no rows, rows' placeholders until every source has answered, then "No
 * episodes found". Past seven pages a box takes an episode's number and shows its page. Given `settled`, each released
 * row is marked loading until it is true and the origins of the rows' sources have answered, and not again while the
 * list is drawn, so a caller keys it by the uri it asks.
 *
 * `current` is the index of the episode playing, its row marked, and the list goes back to it whenever it changes.
 * Each row opens its episode under `mediaUri`, by default `media.uri`, on the source `sourceOf` names for it, or
 * where the Play pick decides when it names none.
 */
export const Episodes = ({ media, tracked, current, mediaUri = media.uri, sourceOf, settled }: {
  media: ListMedia
  tracked?: Tracked
  current?: number
  mediaUri?: string
  sourceOf?: (episode: ListEpisode) => string | undefined
  settled?: boolean
}) => {
  const intl = useIntl()
  const now = useNow()
  // the row the box last showed while the same episode played, and how often, so the same number typed again shows it again
  const [jump, setJump] = useState<{ index: number, current?: number, times: number }>()
  const box = useRef<HTMLInputElement>(null)
  const rows = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (jump) rows.current?.children[jump.index % EPISODES_PAGE]?.querySelector<HTMLElement>('.episode-link')?.focus()
  }, [jump])
  const unreleased = unreleasedEpisodes(media, new Date(now))
  const next = unreleased.indexOf(true)
  const schedule = new Map<number | null | undefined, string>(
    media.airingSchedule?.filter(({ airingAt }) => Date.parse(airingAt) > now).map(({ episodeNumber, airingAt }) => [episodeNumber, airingAt])
  )
  // one query for every page's rows, so a page drawn later starts with its sources' icons too
  const added = useAdded()
  const { origins, answered } = useOrigins([...new Set(media.episodes.flatMap(episodeOriginIds))], added)
  // held like `settled` itself: a source joining later names an origin that waits on its own answer, a round trip
  const clear = useRef(false)
  if (settled && answered) clear.current = true
  const loading = settled !== undefined && !clear.current
  const positions = usePositions()
  const openInNewTab = useSetting(readOpenInNewTab, watchOpenInNewTab)
  const blurEpisodeScores = useSetting(readBlurEpisodeScores, watchBlurEpisodeScores)
  const hideSpoilers = useSetting(hideEpisodeSpoilers.read, hideEpisodeSpoilers.watch)
  const friends = useMediaFriends(media.episodeCount && media.episodes.length ? media.uri : undefined, 'VIDEO')
  if (!media.episodes.length) {
    return media.settled
      ? <div className="episodes" css={episodesStyle}><div className="empty">{intl.formatMessage({ id: 'No episodes found', defaultMessage: 'No episodes found' })}</div></div>
      : <EpisodesPlaceholder count={Math.min(media.episodeCount || 3, EPISODES_PAGE)}/>
  }
  const jumped = jump?.current === current ? jump : undefined
  const show = (event: Event) => {
    event.preventDefault()
    const number = Number.parseInt(box.current!.value, 10)
    if (Number.isNaN(number)) return
    const at = media.episodes.findIndex(({ episodeNumber }) => episodeNumber != null && episodeNumber >= number)
    setJump({ index: at < 0 ? media.episodes.length - 1 : at, current, times: (jumped?.times ?? 0) + 1 })
  }
  return (
    <>
      {
        media.episodes.length > JUMP_PAGES * EPISODES_PAGE
          ? (
            <form css={jumpStyle} onSubmit={show}>
              <label>
                {intl.formatMessage({ id: 'Episode', defaultMessage: 'Episode' })}
                <input ref={box} type="number" inputMode="numeric"/>
              </label>
            </form>
          )
          : undefined
      }
      <Paged
        key={`${current} ${jumped?.times}`}
        items={media.episodes}
        size={EPISODES_PAGE}
        label={intl.formatMessage({ id: 'Episodes', defaultMessage: 'Episodes' })}
        start={jumped?.index ?? current ?? currentEpisode(media.episodes, tracked)}
      >
        {(page, offset) => (
          <div className={settled === undefined ? 'episodes' : 'episodes marks'} css={episodesStyle} ref={rows}>
            {page.map((episode, at) => {
              const index = offset + at
              const { watched, progress } = episodeProgress(episode, tracked, media.episodeCount, positions)
              const protect = hideSpoilers && (unreleased[index] || !watched)
              const scheduled = unreleased[index] ? schedule.get(episode.episodeNumber) : undefined
              const reached = friends.filter(({ episode: at }) => at && at.count === media.episodeCount && at.number === episode.episodeNumber)
              const duplicate = reached.length && media.episodes.some((row, i) => i !== index && row.episodeNumber === episode.episodeNumber)
              return (
                <Episode
                  key={`${protect ? 'hidden' : 'normal'}:${episode.episodeNumber ?? episode.uri ?? index}`}
                  episode={episode}
                  friends={duplicate ? [] : reached.map(friendName)}
                  index={index}
                  mediaUri={mediaUri}
                  sourceUri={sourceOf?.(episode)}
                  current={index === current}
                  origins={origins}
                  loading={loading && !unreleased[index]}
                  unreleased={unreleased[index]!}
                  airingAt={scheduledAt(episode, media.nextAiringEpisode) ?? (index === next ? scheduled ?? timedAt(episode) : undefined)}
                  scheduled={scheduled}
                  now={now}
                  watched={watched}
                  progress={progress}
                  protect={protect}
                  showGuide={!added.disabled.includes('mal')}
                  openInNewTab={openInNewTab}
                  blurRatings={!hideSpoilers && blurEpisodeScores}
                />
              )
            })}
          </div>
        )}
      </Paged>
    </>
  )
}
