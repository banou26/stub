import type { Media, MediaCategory, MediaPageInput } from '../generated/schema/types.generated'

import { site } from '../site'
import { JUSTWATCH_GENRES, genreKey } from './justwatch/genres'

export const POPULAR_FIRST = 40

/** Keep the ranking of the readable entries even if another hit throws or rejects while being normalized. */
export const catalogueCards = async <T>(entries: readonly T[], read: (entry: T) => Media | null | undefined | Promise<Media | null | undefined>): Promise<Media[]> => {
  const cards = await Promise.allSettled(entries.map(async entry => read(entry)))
  return cards.flatMap(card => card.status === 'fulfilled' && card.value ? [card.value] : [])
}

export type PopularFilter = { objectTypes: ('MOVIE' | 'SHOW')[], genres?: string[], releaseYear?: { min: number, max: number } }

const KINDS: Partial<Record<MediaCategory, PopularFilter['objectTypes']>> = { MOVIE: ['MOVIE'], SERIES: ['SHOW'] }

// the kinds a site lists a genre or a year by: its own, or on stub.fkn.app the category named, none meaning every kind;
// anime.fkn.app lists by AniList's genres and seasons
const browseKinds = (named: PopularFilter['objectTypes'] | undefined) =>
  site === 'movie' ? KINDS.MOVIE : site === 'series' ? KINDS.SERIES : site === 'stub' ? named ?? [] : undefined

const genreCode = (label: string) =>
  Object.entries(JUSTWATCH_GENRES).find(([name]) => genreKey(name) === genreKey(label))?.[1]

// Ask for the first genre and apply all selected genres to the returned cards in the page reader.
export const popularFilter = ({ search, bookShelf, categories, formats, season, seasonYear, status, tags, genres }: MediaPageInput): PopularFilter | undefined => {
  if (search || bookShelf || season || status || tags?.length || (formats?.length && !formats.includes('MOVIE'))) return undefined
  const named = categories?.length === 1 ? KINDS[categories[0]!] : undefined
  if (!genres?.length && !seasonYear) return named && { objectTypes: named }
  const objectTypes = browseKinds(named)
  const codes = (genres ?? []).map(genreCode)
  return objectTypes && codes.every(Boolean)
    ? { objectTypes, ...codes.length ? { genres: [codes[0]!] } : {}, ...seasonYear ? { releaseYear: { min: seasonYear, max: seasonYear } } : {} }
    : undefined
}
