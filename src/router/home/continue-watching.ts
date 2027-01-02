import type { HomeTab } from '../../components/category-tabs'
import type { Kinded } from '../../components/kind-tag'
import type { NewEpisodesReleasesSubscription, ViewerListsSubscription } from '../../generated/graphql'
import type { WatchCard } from '../../utils/watch-card-data'
import type { KeptPosition } from '../../utils/watch-positions'

import { ANIME_CATALOGUES, siteLists } from '../../site'
import { WATCHED_AT } from '../../tracking/watched'
import { monthAfter } from '../../utils/month-after'
import { handleUrisOf, originsOfUri } from '../../utils/uri'
import { videoKeys } from '../../utils/watch-card-data'
import { newestPosition, playedShare } from '../../utils/watch-positions'
import { newEpisodes, releasedOf } from './new-episodes'

type ListRow = NonNullable<ViewerListsSubscription['viewerLists']>['rows'][number]
type Answer = NonNullable<NewEpisodesReleasesSubscription['media']>

type Work = Kinded & Pick<ListRow, '_id' | 'uri' | 'episodeCount' | 'covers' | 'studios'> & {
  summary: { title?: string | null, cover?: string | null, episodeCount?: number | null }
}
type Episode = { work: Work, at: number, next: number, count?: number, stored?: Answer, episodeUri?: string, share?: number }

const categoriesOf = (work: ListRow, media?: Answer): readonly string[] => media?.categories?.length ? media.categories : [
  ...originsOfUri(work.uri).some(origin => ANIME_CATALOGUES.includes(origin)) ? ['ANIME'] : [],
  ...work.type ? [work.type === 'MOVIE' ? 'MOVIE' : 'SERIES'] : [],
]

const fits = (categories: readonly string[], category: HomeTab) =>
  siteLists(categories) && (!category || categories.includes(category))

export const listedIn = (row: ListRow, media: Answer | undefined, category: HomeTab) =>
  fits(categoriesOf(row, media), category)

const partial = (share: number | undefined) => share !== undefined && share > 0 && share < WATCHED_AT ? share : undefined

// A listed show can already have a resume point from before the player kept cards.
const listedShare = (work: ListRow, next: number, media: Answer | undefined, points: KeptPosition[]) => {
  if (!media || (work.summary.episodeCount != null && media.episodeCount != null && work.summary.episodeCount !== media.episodeCount)) return
  const episode = media.episodes.find(item => item.episodeNumber === next)
  if (!episode) return
  const keys = episode.handles.filter(handle => handle.relation === 'SAME_AS').map(handle => handle.node.uri)
  return partial(playedShare(newestPosition(keys, points), episode.runtime))
}

/**
 * The Home row and full page use the same order. A tracker owns its work even if paused, dropped or completed.
 * Only a video without an entry gets a temporary card. It opens that episode directly, since Play in its
 * preview would otherwise start at episode one. Expiry hides the card and leaves the resume point untouched.
 */
export const continueWatching = (
  rows: readonly ListRow[], stored: Record<string, Answer>, cards: readonly WatchCard[], points: KeptPosition[],
  now: Date, category: HomeTab, listsReady: boolean, includeOlder = false,
): Episode[] => {
  const byId = new Map<string, ListRow>()
  for (const row of rows) for (const id of videoKeys(row.uri)) byId.set(id, row)
  const listed = new Map<string, Episode>()
  const unlisted: Episode[] = []
  for (const episode of newEpisodes(rows, row => releasedOf(row, stored[row.uri], now), now, includeOlder)) {
    const { work, next } = episode
    const media = stored[work.uri]
    if (listedIn(work, media, category)) {
      listed.set(work._id, { ...episode, stored: media, share: listedShare(work, next, media, points) })
    }
  }
  for (const { uri, video, at } of cards) {
    if (!video) continue
    const point = newestPosition([video.source, ...handleUrisOf(video.episodeUri)], points)
    if (!point || point[3] < at) continue
    const played = playedShare(point, video.runtime)
    if (played !== undefined && !partial(played)) continue
    const next = video.episode
    const row = videoKeys(uri).map(id => byId.get(id)).find(Boolean)
    if (row) {
      if (row.summary.status !== 'WATCHING' && row.summary.status !== 'REWATCHING') continue
      if ((row.summary.progress ?? 0) + 1 !== next) continue
      if (row.summary.episodeCount != null && video.episodeCount != null && row.summary.episodeCount !== video.episodeCount) continue
      const entry = listed.get(row._id)
      if (entry) {
        entry.share = played
        entry.at = Math.max(entry.at, point[3])
      } else if (fits(video.categories, category) && now.getTime() < monthAfter(point[3])) {
        listed.set(row._id, { work: row, at: point[3], next, share: played, stored: stored[row.uri] })
      }
      continue
    }
    if (!listsReady || now.getTime() >= monthAfter(point[3]) || !fits(video.categories, category)) continue
    unlisted.push({
      work: {
        _id: 'resume:' + uri, uri, categories: video.categories,
        type: video.categories.includes('MOVIE') ? 'MOVIE' : 'TV',
        summary: { title: video.title, cover: video.cover },
      },
      episodeUri: video.episodeUri, at: point[3], next, share: played,
    })
  }
  return [...listed.values(), ...unlisted].sort((a, b) => b.at - a.at)
}
