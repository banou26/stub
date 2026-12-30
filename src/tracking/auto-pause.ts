import type { AutoPauseMediaSubscription, ViewerListsSubscription } from '../generated/graphql'
import type { KeptPosition } from '../utils/watch-positions'
import type { WatchCard } from '../utils/watch-card-data'

import { ListStatus, Medium as MediaKind } from '../generated/graphql'
import { releasedAtOf } from '../router/home/episodes'
import { namesSameWork } from '../router/home/modal-media'
import { releasedByTrackers } from '../router/home/new-episodes'
import { mediumOfCategories, siteLists } from '../site'
import { ANILIST_KINDS } from '../sources/anilist/kinds'
import { issueKey, mangaPlusTitle } from '../sources/reading/manga-plus'
import { readDisabledSources } from '../sources/disabled-sources'
import { viewerPrefs } from './compact-prefs'
import { monthAfter } from '../utils/month-after'
import { isPartialDate, parseReleaseDate } from '../utils/release-date'
import { handleUrisOf } from '../utils/uri'
import { videoKeys } from '../utils/watch-card-data'
import { lastPlayedAt, readWatchCards } from '../utils/watch-cards'
import { playedTitle, readPositions, READER_POSITIONS_KEY, WATCH_POSITIONS_KEY } from '../utils/watch-positions'

type Row = NonNullable<ViewerListsSubscription['viewerLists']>['rows'][number]
type Media = NonNullable<AutoPauseMediaSubscription['media']>
type Medium = 'VIDEO' | 'BOOK'
type Snapshot = {
  now: number
  disabled: readonly string[]
  cards: readonly WatchCard[]
  points: readonly KeptPosition[]
}
export const PAUSE_LOCK = 'stub:auto-pause'
export const PAUSE_TIMEOUT = 45_000
export const pauseTrackers: ReadonlySet<string> = new Set(['stub', 'anilist', 'mal'])

/** Manual checks and the background queue use the same preferences, positions and write guards. */
export const pauseSnapshot = () => ({
  now: Date.now(), cards: readWatchCards(), disabled: [
    ...readDisabledSources(),
    ...Object.entries(viewerPrefs.read().targets).flatMap(([id, enabled]) => enabled ? [] : [id]),
  ],
})

export const pauseMediaInput = (uri: string, medium: MediaKind) =>
  ({ uri, ...medium === MediaKind.Book ? { units: true } : {} })

export const currentPauses = (row: Row, medium: MediaKind, media: Media, aliases?: ReadonlySet<string>) => {
  const state = pauseSnapshot()
  if (medium === MediaKind.Video && aliases && state.cards.length) {
    for (const uri of aliases) if (recentlyPlayed(uri, state)) return []
  }
  return pausesFor(row, medium, media, {
    ...state, points: readPositions(medium === MediaKind.Book ? READER_POSITIONS_KEY : WATCH_POSITIONS_KEY),
  })
}

export const pauseVariables = (uri: string, medium: MediaKind, { tracker, guard }: ReturnType<typeof pausesFor>[number]) =>
  ({ input: { uri, medium, trackers: [tracker], entry: { status: ListStatus.Paused }, autoPause: guard } })

const finished = (status?: string | null) => status === 'FINISHED' || status === 'CANCELLED'
const inactive = (at: number, now: number) => at > 0 && monthAfter(at) <= now
const recentlyPlayed = (uri: string, { cards, now }: Pick<Snapshot, 'cards' | 'now'>) => {
  const played = lastPlayedAt(uri, cards)
  return played !== undefined && !inactive(played, now)
}

/** Possible targets before asking a title for its current release information. Each tracker owns its own date. */
export const pauseCandidates = (row: Row, medium: Medium, state: Omit<Snapshot, 'points'>) => {
  if (row.type === 'MOVIE' || row.type === 'NOVEL' || row.mediaStatus === 'NOT_YET_RELEASED') return []
  const candidates = row.answers.flatMap(({ tracker, state: status, entry, episodeCount }) => {
    if (!pauseTrackers.has(tracker.id) || state.disabled.includes(tracker.id) || status !== 'LISTED' || !tracker.canWrite
      || (tracker.statuses && !tracker.statuses.some(value => value === 'PAUSED'))
      || entry?.status !== 'WATCHING' || !entry.updatedAt || !inactive(Date.parse(entry.activityAt ?? entry.updatedAt), state.now)) return []
    return [{ tracker: tracker.id, count: entry.episodeCount ?? episodeCount, guard: {
      id: entry._id, updatedAt: entry.updatedAt, progress: entry.progress ?? null, progressVolumes: entry.progressVolumes ?? null,
    } }]
  })
  if (candidates.length && medium === 'VIDEO' && state.cards.length) {
    if (recentlyPlayed(row.uri, state) || row.answers.some(({ entry }) =>
      entry?.mediaUri && entry.mediaUri !== row.uri && recentlyPlayed(entry.mediaUri, state))) return []
  }
  return candidates
}

const animeCatalogue = (uri: string) => /^(anilist|mal):[1-9]\d*$/.exec(uri)?.[1]

/** A watch card checked by pauseCandidates covers a recent position only when
 * it names the episode and the title in the same catalogue as the list row. */
export const coveredCatalogues = ({ cards, now }: Pick<Snapshot, 'cards' | 'now'>) => {
  const recent = readPositions().filter(point => !inactive(point.length === 2 ? point[1] : point[3], now))
  return ['anilist', 'mal'].filter(origin => {
    if (!recent.length) return true
    const titles = new Set<string>()
    const episodes = new Set<string>()
    for (const { uri, at, video } of cards) {
      if (inactive(at, now)) continue
      const keys = videoKeys(uri)
      if (!keys.some(key => animeCatalogue(key) === origin)) continue
      for (const key of keys) titles.add(key)
      if (!video) continue
      episodes.add(video.source)
      for (const key of handleUrisOf(video.episodeUri)) episodes.add(key)
    }
    return recent.every(point => {
      if (episodes.has(point[0])) return true
      const played = playedTitle(point)
      if (played) return videoKeys(played).some(key => animeCatalogue(key) === origin && titles.has(key))
      // AniList and AniZip include the run ID in their numbered episode IDs.
      const title = /^((?:anilist|anizip):\d+)-\d+$/.exec(point[0])?.[1]
      return !!title && titles.has(title)
    })
  })
}

/** Preview only. An unresolved episode or conflicting count needs the full catalogue.
 * Confirmation always fetches fresh details, even for a match from the list. */
export const listedPauses = (row: Row, candidates: ReturnType<typeof pauseCandidates>, now: number, covered: readonly string[]) => {
  const origin = animeCatalogue(row.uri)
  if (!origin || !row.summary.title || !siteLists(['ANIME', 'SERIES'])
    || !row.type || !(ANILIST_KINDS.ANIME.formats as readonly string[]).includes(row.type)) return
  let catalogueCount = false
  for (const { tracker, entry, episodeCount } of row.answers) {
    const total = entry?.episodeCount ?? episodeCount
    if (!pauseTrackers.has(tracker.id) || (total != null && total !== row.episodeCount)) return
    if ((tracker.id === 'anilist' || tracker.id === 'mal') && total != null) catalogueCount = true
  }
  const next = row.nextAiringEpisode
  if (!next && !catalogueCount) return
  if (next && (row.mediaStatus !== 'RELEASING' || !Number.isSafeInteger(next.episodeNumber) || next.episodeNumber < 1
    || !Number.isFinite(Date.parse(next.airingAt)) || (row.episodeCount != null && next.episodeNumber > row.episodeCount))) return
  const released = releasedByTrackers(row, new Date(now))
  if (!released || (!next && released.count <= 0)) return
  const targets = candidates.filter(({ guard }) =>
    (guard.progress != null || finished(row.mediaStatus)) && (guard.progress ?? 0) < released.count)
  if (!targets.length || covered.includes(origin)) return targets
}

const latestPoint = (media: Media, points: readonly KeptPosition[]) => {
  if (!points.length) return
  const ids = new Set<string>()
  for (const episode of media.episodes) {
    for (const handle of episode.handles) if (handle.relation === 'SAME_AS') ids.add(handle.node.uri)
  }
  // MANGA Plus keeps its own viewer position by edition and issue, including issues that rotated off the list.
  const editions = media.streamingLinks?.flatMap(({ url }) => {
    const title = mangaPlusTitle(url ?? undefined)
    return title ? [issueKey(title, '')] : []
  })
  const newest = points.findLast(([uri]) => ids.has(uri) || editions?.some(prefix => uri.startsWith(prefix)))
  return newest?.length === 2 ? newest[1] : newest?.[3]
}

// A catalogue's planned episode count does not establish that an episode is available.
// On an airing break the next scheduled number wins over another provider's numbering.
const behind = (media: Media, medium: Medium, progress: number, now: number): boolean => {
  if (medium === 'VIDEO' && media.nextAiringEpisode) {
    const { episodeNumber, airingAt } = media.nextAiringEpisode
    const scheduled = Date.parse(airingAt)
    return Number.isFinite(scheduled) && progress < episodeNumber - (scheduled > now ? 1 : 0)
  }
  if (finished(media.status)) return true
  return media.episodes.some(episode => {
    const book = medium === 'BOOK'
    if (book && (episode.unit !== 'CHAPTER' || episode.unitSequence)) return false
    const number = book ? episode.unitNumber : episode.episodeNumber
    if (number == null || number <= progress) return false
    const date = releasedAtOf(episode)
    const instant = date && !isPartialDate(date) && parseReleaseDate(date)
    return !!instant && instant.getTime() <= now
  })
}

/** The only edits an opted-in pass may make. A missing, mismatched or still-loading title produces no writes. */
export const pausesFor = (row: Row, medium: Medium, media: Media, state: Snapshot) => {
  if (!media.settled || !namesSameWork(row.uri, media.uri) || media.status === 'NOT_YET_RELEASED'
    || media.type === 'MOVIE' || media.type === 'NOVEL' || mediumOfCategories(media.categories) !== medium || !siteLists(media.categories)
    || (medium === 'VIDEO' && media.categories.some(category => category === 'MOVIE'))) return []
  // A list can prefer the AniList ID while playback was saved under the MyAnimeList ID.
  if (medium === 'VIDEO' && row.uri !== media.uri && recentlyPlayed(media.uri, state)) return []
  const last = latestPoint(media, state.points)
  if (last !== undefined && !inactive(last, state.now)) return []
  const total = medium === 'VIDEO' ? media.episodeCount : media.chapterCount
  return pauseCandidates(row, medium, state).filter(({ guard, count }) => {
    if (count != null && total != null && count !== total) return false
    if (guard.progress == null && !finished(media.status)) return false
    const progress = guard.progress ?? 0
    if (total != null && total > 0 && progress >= total) return false
    return behind(media, medium, progress, state.now)
  })
}
