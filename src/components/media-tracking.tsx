import type { MediaTrackingSubscription } from '../generated/graphql'
import type { ProgressLink } from '../party/bridge'
import type { Labels } from '../social/choices'
import type { Activity, TrackerOutcome } from '../tracking/compact'

import { useSyncExternalStore } from 'preact/compat'
import { useEffect, useMemo, useRef, useState } from 'preact/hooks'
import { useIntl } from 'react-intl'
import { useMutation, useSubscription } from 'urql'

import { gql } from '../generated'
import { forPage } from '../i18n/said'
import { MediaType, Medium, TrackerState } from '../generated/graphql'
import { namesSameWork, pageMedium } from '../router/home/modal-media'
import { postActivity } from '../social'
import { seasonOf } from '../sources/crunchyroll/identity'
import { CRUNCHYROLL_TRACKER_ID } from '../sources/crunchyroll/session'
import { readDisabledSources } from '../sources/disabled-sources'
import { simklKeys } from '../sources/simkl/identity'
import { traktKeyOf } from '../sources/trakt/identity'
import { catalogueTargetOf, identify } from '../tracking/identity'
import { MEDIA_TRACKING, useMediaKey, useSaveEntry } from './media-tracking-query'
import { viewerPrefs, watchCompactPrefs, type CompactPrefs, type CompactPrefsStore } from '../tracking/compact-prefs'
import { trackingId } from '../tracking/aggregate'
import { unlockTracker } from '../tracking/fkn-cloud-live'
import { isSiteConnected, trackerSignInChoices } from '../tracking/site-sessions'
import { recordTrackerAnswers, siteStatuses } from '../tracking/site-status'
import { automaticCompletion } from '../utils/automatic-completion'
import { RESUME_FROM } from '../utils/watch-positions'
import { hideOnRemoval } from '../utils/watch-cards'
import { trackerCheck } from '../worker'
import StubListNotice from './stub-list-notice'
import TrackingCompact from './tracking-compact'
import EntryEditor from './entry-editor'

const DELETE_LIST_ENTRY = gql(`
  mutation DeleteListEntry($input: DeleteListEntryInput!) {
    deleteListEntry(input: $input) {
      tracker
      outcome
      error
    }
  }
`)

const STUB_TRACKER_STORAGE = gql(`
  subscription StubTrackerStorage {
    stubTrackerStorage {
      location
      signedIn
      locked
      waiting
      held
      error
    }
  }
`)

const ADD_HELD_STUB_ENTRIES = gql(`
  mutation AddHeldStubEntries {
    addHeldStubEntries {
      location
      signedIn
      locked
      waiting
      held
      error
    }
  }
`)

const failed = (message?: string): TrackerOutcome[] =>
  [{ tracker: '', outcome: 'FAILED', error: message ?? forPage.formatMessage({ id: 'The write did not reach the trackers', defaultMessage: 'The write did not reach the trackers' }) }]

type Tracking = NonNullable<MediaTrackingSubscription['tracking']>

const loading = (answer: { state: string }) => answer.state === 'LOADING'
// what draws a chip: a tracker with no id for the media draws none (tracking-compact.tsx)
const drawn = (answer: { state: string }) => !loading(answer) && answer.state !== 'NO_ID'

/**
 * What the row shows of the subscription's latest result: the one shown before while the latest still
 * waits on a tracker that one drew, so no chip drops out while the media gains ids.
 */
const heldOf = (shown: Tracking | null | undefined, latest: Tracking | null | undefined) =>
  shown && latest?.answers.some(answer =>
    loading(answer) && shown.answers.some(before => before.tracker.id === answer.tracker.id && drawn(before)))
    ? shown
    : latest ?? undefined

const ambiguous = (answer: { state: string }) => answer.state === TrackerState.Ambiguous

/**
 * A result as the row may show it while asking on `uri`. An answer that cannot tell which media its uri
 * names is about that uri alone, so in a result for another (the page's address before the media's own
 * uri is known, as an old link naming two shows) it is still loading. Any other result comes back as the
 * same object, and the subscription's is converted once per result: the row lets go of the viewer's own
 * values on a new object (tracking-compact.tsx).
 */
const askedOn = (tracking: Tracking | null | undefined, uri: string, medium: Medium | undefined) =>
  tracking && tracking._id !== trackingId(uri, medium) && tracking.answers.some(ambiguous)
    ? { ...tracking, answers: tracking.answers.map(answer => ambiguous(answer) ? { ...answer, state: TrackerState.Loading } : answer) }
    : tracking

/** Every tracker that will draw a chip as still loading, and none of the values: the row at its size, and nothing to act on. */
const loadingOf = (tracking: Tracking | undefined): Tracking | undefined =>
  tracking && {
    ...tracking,
    summary: null,
    disagreements: [],
    answers: tracking.answers.map(answer => answer.state === TrackerState.NoId ? answer : { ...answer, state: TrackerState.Loading, entry: null }),
  }

type Props = {
  work: string | undefined
  address: string | undefined
  uri: string | undefined
  title?: string | null
  cover?: string | null
  episodeCount?: number | null
  movie?: boolean
  /** A book's counts, and its type, its format, which tells what its row counts. */
  chapterCount?: number | null
  volumeCount?: number | null
  type?: MediaType | null
  /** A book's country of origin, kept with its entry so a list reads a Korean or Chinese comic as a webtoon. */
  countryOfOrigin?: string | null
  /** The categories of the media `uri` names, which tell a video from a book, and the category a post is filed under. */
  categories?: readonly string[] | null
  /** The media's genres, tags and adult mark once its details have answered (`labelsOf`), which a post waits on while the viewer keeps any out. */
  labels?: Labels
  /**
   * On a page only a video has, the watch page: the row keeps its place while nothing tells the medium yet, loading,
   * with no tracker asked and nothing to act on, so the player's box above it never moves when the row comes.
   */
  held?: boolean
  prefsStore?: CompactPrefsStore
  /** Whether the lines about stub's own list (StubListNotice) show under the row. */
  notice?: boolean
  /** The watch page's player or the reader's chapter, and the episode's or chapter's number: playing it raises the trackers. */
  link?: ProgressLink
  episode?: number | null
}

/**
 * How much of `episode` the player has played, from 0 to 1. It counts only while playing, so a seek
 * past the mark while paused is not watching it; a player that does not say its length counts at its
 * end, if it played. `started` turns true at the first playing report RESUME_FROM in (seconds, or thousandths
 * of a chapter in the reader), where the episode's point starts being kept, length or not.
 */
const usePlayed = (link: ProgressLink | undefined, episode: number | null | undefined, book: boolean) => {
  const [played, setPlayed] = useState({ episode, played: 0, started: false })
  useEffect(() => {
    let count = book || automaticCompletion.read()
    let playing = false
    const unwatch = book ? undefined : automaticCompletion.watch(() => {
      count = automaticCompletion.read()
      if (!count) {
        // A late tracker answer must not count a past report, even after the viewer turns the setting back on.
        playing = false
        setPlayed(previous => previous.played ? { ...previous, played: 0 } : previous)
      }
    })
    const stop = link?.onReport(({ paused, time }) => {
      playing ||= count && !paused
      const length = link.duration?.() ?? 0
      const share = !count ? 0 : length > 0 ? (paused ? 0 : time / length) : link.ended?.() ? Number(playing) : 0
      const started = !paused && time >= RESUME_FROM
      setPlayed(previous =>
        previous.episode !== episode ? { episode, played: share, started }
        : share > previous.played || (started && !previous.started) ? { episode, played: Math.max(share, previous.played), started: previous.started || started }
        : previous)
    })
    return () => {
      unwatch?.()
      stop?.()
    }
  }, [link, episode, book])
  return played
}

/**
 * Space for the chips before the worker names them. AniList details include the MyAnimeList
 * handle whenever idMal is set. A bare link, MyAnimeList or another catalogue alone says
 * nothing about a pairing, so keep room for both lists until the worker checks its table.
 * Only the worker's answer ever creates controls.
 */
const placesFor = (uri: string, medium: Medium | undefined, details: boolean) => {
  const places: string[] = []
  if (medium === Medium.Book) {
    if (catalogueTargetOf(uri, 'anilist', undefined, medium).kind !== 'none') places.push('anilist')
    if (catalogueTargetOf(uri, 'malmanga', undefined, medium).kind !== 'none') places.push('mal')
  } else {
    const identity = identify(uri)
    if (identity.kind === 'catalogue' || identity.kind === 'ambiguous') {
      places.push('anilist')
      const aniListOnly = details && identity.kind === 'catalogue' && identity.ids.length === 1 && identity.ids[0]!.startsWith('anilist:')
      if (!aniListOnly) places.push('mal')
    }
    if (seasonOf(uri)) places.push(CRUNCHYROLL_TRACKER_ID)
    if (!readDisabledSources().includes('simkl')) {
      const keys = simklKeys(uri)
      if (keys.kind === 'ambiguous' || (keys.kind === 'keys' && (keys.run || keys.direct || keys.show || keys.movie || keys.imdb))) places.push('simkl')
    }
    if (traktKeyOf(uri).kind !== 'none') places.push('trakt')
  }
  // The worker takes the exports in name order (sources/trackers.ts).
  return [...places, 'stub'].sort()
}

const WorkTracking = (
  { work, address, uri, title, cover, episodeCount, movie, chapterCount, volumeCount, type, countryOfOrigin, categories, labels, prefsStore = viewerPrefs, notice = true, link, episode, sameWork, counted }:
  Props & { sameWork: boolean, counted: Map<string, number | null | undefined> }
) => {
  const intl = useIntl()
  const asked = uri ?? work
  const medium = pageMedium(categories, asked)
  // a video is asked as it always was, with no medium named, so the summary's subscription on the same page is this one
  const book = medium === 'BOOK' ? { medium: Medium.Book } : undefined
  const [{ data }] = useSubscription({ query: MEDIA_TRACKING, variables: { input: { uri: asked!, ...book } }, pause: !asked || !medium })
  const latest = useMemo(() => askedOn(data?.tracking, asked!, book?.medium), [data?.tracking, asked, book?.medium])
  const shown = useRef<Tracking>(undefined)
  shown.current = heldOf(askedOn(shown.current, asked!, book?.medium), latest)
  const ready = Boolean(medium && uri && namesSameWork(work, address))
  const count = book ? chapterCount : episodeCount
  const onSaveFields = useSaveEntry({ uri: uri!, title, cover, episodeCount: count, type: movie ? MediaType.Movie : type, ...book && { ...book, countryOfOrigin, volumeCount } })
  const [, remove] = useMutation(DELETE_LIST_ENTRY)
  const [{ data: storage }] = useSubscription({ query: STUB_TRACKER_STORAGE, pause: !notice })
  const [, addHeld] = useMutation(ADD_HELD_STUB_ENTRIES)
  const [prefs, setPrefs] = useState(prefsStore.read)
  const [begun] = useState(sameWork ? undefined : link)
  const watched = usePlayed(link !== begun ? link : undefined, episode, medium === 'BOOK')

  const signIns = useSyncExternalStore(trackerSignInChoices.watch, trackerSignInChoices.read)
  const answers = data?.tracking?.answers
  useEffect(() => { if (answers) recordTrackerAnswers(answers, siteStatuses, isSiteConnected) }, [answers])

  useEffect(() => watchCompactPrefs(() => setPrefs(prefsStore.read())), [prefsStore])

  const onPrefs = (next: CompactPrefs) => {
    prefsStore.write(next)
    setPrefs(next)
  }

  const onRemove = async (targets: string[]): Promise<TrackerOutcome[]> => {
    const hide = !book && uri ? hideOnRemoval(uri) : undefined
    const result = await remove({ input: { uri: uri!, trackers: targets, ...book } })
    if (result.data?.deleteListEntry?.some(entry => entry.outcome === 'SAVED' || entry.outcome === 'QUEUED')) hide?.()
    return result.data?.deleteListEntry ?? failed(result.error?.message)
  }

  const onActivity = ({ kind, episode, chapter, volume }: Activity) => {
    if (!uri) return
    const detail = episode !== undefined ? intl.formatMessage({ id: 'Episode {number}', defaultMessage: 'Episode {number}' }, { number: episode })
      : chapter !== undefined ? intl.formatMessage({ id: 'Chapter {number}', defaultMessage: 'Chapter {number}' }, { number: chapter })
      : volume !== undefined ? intl.formatMessage({ id: 'Volume {number}', defaultMessage: 'Volume {number}' }, { number: volume })
      : undefined
    void postActivity({ kind, detail, title, uri, cover, categories, type, countryOfOrigin, labels })
  }

  // the key card opens from this click, and only from it; the worker then checks the account again
  const onUnlock = async () => { if (await unlockTracker()) await trackerCheck() }

  return (
    <>
      <TrackingCompact
        tracking={ready ? shown.current : loadingOf(shown.current)}
        entryEditor={ready && uri ? (tracker, id) =>
          <EntryEditor key={id} tracker={tracker} id={id} uri={uri} medium={book?.medium} type={type}/> : undefined}
        places={!shown.current && asked && prefs.expanded !== false ? placesFor(asked, book?.medium, ready) : undefined}
        episodeCount={ready ? count : undefined}
        movie={movie}
        book={book && { type, volumeCount: ready ? volumeCount : undefined }}
        watched={watched}
        counted={counted}
        onSaveFields={onSaveFields}
        onRemove={onRemove}
        onActivity={onActivity}
        signIns={signIns}
        prefs={prefs}
        onPrefs={onPrefs}
      />
      <StubListNotice storage={storage?.stubTrackerStorage} onUnlock={onUnlock} onAdd={() => addHeld({})}/>
    </>
  )
}

/**
 * The tracking of the page's work. `work` is the uri the page asks its details on, which a growth of
 * the address keeps and a navigation to another work replaces; `uri` is the media's own once the
 * details have answered for `work`. The trackers are asked on `work` until then, so they have answered
 * by the time the row draws, and on `uri` from then on, so they are asked again as the media gains
 * ids. A row starts afresh on a new `work`, where `uri` is unknown again, on a move to a media
 * that is not a growth of the one asked before (`useMediaKey`), and on a change of medium, as an address
 * naming a book's id and a show's that the details file as the show, so a change made on one media is saved
 * to it and urql's last result, kept while a new subscription starts, is never drawn under another.
 * Until the details have answered, and while `address`, the page's own, names another work than `work`
 * (the render after a navigation, before the page has moved `work` to it), the row is drawn with every
 * tracker loading and none of its values. On the watch page, an episode `link` plays raises the
 * trackers once watched (TrackingCompact's `watched`). Within one `work`, an episode counts once, for
 * the media the row is on as that episode passes 85% played: a row started over on a move under the
 * same `work` (a show's details that turn out to be its first season), or on a `work` naming a source
 * of the one before or of the media the row was on (a party guest taking the host's address), hears the
 * player already up, and shares what was counted with the row before it. A row on another `work` counts
 * afresh, and hears only a player that comes up after it. The trackers are asked, and written, about the
 * medium `pageMedium` reads off `categories` and the address: a book as a BOOK, so only the lists that keep books
 * answer and none is asked or written about the anime AniList numbers the same, and a video as before. A page whose
 * medium nothing tells yet, as an address of AniList ids alone before a source files it, draws no row and asks no
 * tracker. A `held` row, on the watch page that only a video has, is drawn through that wait, loading and asking
 * nothing, and goes if the title proves a book.
 */
const MediaTracking = (props: Props) => {
  const media = useMediaKey(props.uri ?? props.work)
  const marks = useRef({ work: props.work, uri: props.uri, counted: new Map<string, number | null | undefined>() })
  const { work, uri, counted } = marks.current
  const sameWork = work === props.work || namesSameWork(work, props.work) || namesSameWork(uri, props.work)
  marks.current = { work: props.work, uri: props.uri, counted: sameWork ? counted : new Map() }
  const medium = pageMedium(props.categories, props.uri ?? props.work)
  if (props.held ? medium === 'BOOK' : !medium) return null
  return <WorkTracking key={`${props.work} ${media} ${medium}`} {...props} sameWork={sameWork} counted={marks.current.counted}/>
}

export default MediaTracking
