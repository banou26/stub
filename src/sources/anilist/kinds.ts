import type { Media } from './types'

// What AniList's own `type` decides about a media, for every module that reads AniList: the list tracker and the
// metadata extractor. No runtime imports.

/**
 * AniList's two media types. Each names stub's medium for it, the MyAnimeList origin its `idMal` lives in (MyAnimeList
 * numbers anime and manga apart) and the path both sites give it, the media field a list's progress counts in, and
 * the AniList formats stub's `MediaType` names alike. A MANGA media is a book whatever its format, a null one included.
 */
export const ANILIST_KINDS = {
  ANIME: { medium: 'VIDEO', malOrigin: 'mal', malPath: 'anime', count: 'episodes', formats: ['TV', 'TV_SHORT', 'MOVIE', 'SPECIAL', 'OVA', 'ONA'] },
  MANGA: { medium: 'BOOK', malOrigin: 'malmanga', malPath: 'manga', count: 'chapters', formats: ['MANGA', 'NOVEL', 'ONE_SHOT'] },
} as const

export type AnilistType = keyof typeof ANILIST_KINDS

/** The AniList type a question about `medium` asks for: MANGA for a book, ANIME for a video or no medium. */
export const anilistTypeOf = (medium?: 'VIDEO' | 'BOOK' | null): AnilistType => medium === 'BOOK' ? 'MANGA' : 'ANIME'

/** Numbered episodes with a real schedule row, the only ones Stub mints multi-episode AniList IDs for. */
export const scheduledEpisodes = (episodes: number, airingSchedule: Media['airingSchedule']) => {
  const byNumber = new Map<number, number>()
  for (const edge of airingSchedule?.edges ?? []) {
    const ep = edge?.node?.episode
    const at = edge?.node?.airingAt
    if (ep != null && Number.isInteger(ep) && ep >= 1 && ep <= episodes && typeof at === 'number' && !byNumber.has(ep)) {
      byNumber.set(ep, at)
    }
  }
  return [...byNumber.entries()]
    .sort((a, b) => a[0] - b[0])
}
