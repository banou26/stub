import type { Media } from '../generated/graphql'

import { intl } from '../i18n'
import { isMovieMedia } from '../router/home/movie'
import { formatLabel, workStatusLabel } from '../router/search/params'
import { bookFormatLabel } from '../router/title/facts'
import { bookCategoryOf } from '../worker/graph/plugins/origins'

/**
 * A media as the search page's card and list modes read it.
 *
 * One type for both, so the page's query only has to satisfy a single shape and a field added for one
 * mode cannot go missing in the other.
 */
export type ListedMedia = Pick<Media,
  '_id' | 'uri' | 'titles' | 'covers' | 'genres' | 'shortDescriptions'
  | 'averageScore' | 'popularity' | 'followers' | 'episodeCount' | 'type' | 'categories' | 'status' | 'season' | 'seasonYear' | 'startDate'
  | 'nextAiringEpisode' | 'countryOfOrigin'
>

/** The countdown a media's schedule still has ahead of `now`, in milliseconds, or nothing. */
export const airsIn = (media: Pick<ListedMedia, 'nextAiringEpisode'>, now: number): number | undefined => {
  const airingAt = media.nextAiringEpisode?.airingAt
  if (!airingAt) return undefined
  const at = new Date(airingAt).getTime()
  return Number.isFinite(at) ? at - now : undefined
}

/** A media's episode count as words, or nothing for none and for a film, which is one work and not one episode. */
export const episodesLabel = (media: Partial<Pick<ListedMedia, 'episodeCount' | 'type' | 'categories'>>): string | undefined =>
  media.episodeCount == null || isMovieMedia(media) ? undefined
  : intl.formatMessage({ id: '{count, plural, one {{count} episode} other {{count} episodes}}', defaultMessage: '{count, plural, one {{count} episode} other {{count} episodes}}' }, { count: media.episodeCount })

/** A media's format as a listing names it: a book's as its page does (Webtoon for a Korean or Chinese manga). */
export const listedFormat = (media: Partial<Pick<ListedMedia, 'type' | 'countryOfOrigin'>>): string | undefined =>
  bookCategoryOf(media.type) ? bookFormatLabel(media) : formatLabel(media.type)

/** A media's release status as a listing names it, a book's in publishing words. */
export const listedStatus = (media: Partial<Pick<ListedMedia, 'type' | 'status'>>): string | undefined => workStatusLabel(media.status, media.type)
