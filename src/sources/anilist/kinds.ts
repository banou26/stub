// What AniList's own `type` decides about a media, for every module that reads AniList: the list tracker and the
// metadata extractor. Import free, so each of them, and vitest, loads it as it is.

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
