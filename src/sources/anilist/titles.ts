import type { Media } from './types'

/** Keep each spelling on both catalogue and recommendation cards. */
export const anilistTitles = (names: Media['title'], score?: number) => [
  ...names?.english ? [{ language: 'en', title: names.english, score }] : [],
  ...names?.romaji ? [{ language: 'jp-en', title: names.romaji, score }] : [],
  ...names?.native ? [{ language: 'jp', title: names.native, score }] : [],
]
