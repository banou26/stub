import type { MediaType } from './types'

/** A pair of normalized titles must score at least this much to match. */
export const SIMILARITY_THRESHOLD = 0.9

// Pairwise comparison costs up to 36 alignments per pair of clusters.
const MAX_TITLES_PER_CLUSTER = 6

/** A premiere may be rounded to the first day of a month, but adjacent cours are about 91 days apart. */
export const START_DATE_WINDOW_DAYS = 45

/** Only a work's format can disagree. ANIME and LIVE_ACTION describe the medium. */
export const WORK_KINDS = new Set<MediaType>(['TV', 'MOVIE', 'SPECIAL', 'OVA', 'ONA'])

/** A TV short is still television when comparing two sources' descriptions of a work. */
export const mergeType = (type: MediaType | null): MediaType | null => type === 'TV_SHORT' ? 'TV' : type

/** Suffixes observed to distinguish companion releases from the work itself. */
export const COMPANION_MARKERS = [
  'specials', 'special', 'picture drama', 'recap', 'ova', 'ona', 'bonus', 'mini anime',
  'episode 0', 'trailer',
]

/** Check both directions for a title equal to a companion title without its suffix. */
export const namesCompanionContent = (a: string[], b: string[]) => {
  for (const [marked, plain] of [[a, b], [b, a]] as [string[], string[]][]) {
    for (const title of marked) {
      for (const marker of COMPANION_MARKERS) {
        if (title.length <= marker.length + 1 || !title.endsWith(` ${marker}`)) continue
        if (plain.includes(title.slice(0, -(marker.length + 1)).trim())) return true
      }
    }
  }
  return false
}

/** Take the six highest scoring titles, breaking ties by code unit order for reproducible comparisons. */
export const selectByScore = (bestScore: Map<string, number>): string[] => {
  const byScore = new Map<number, string[]>()
  for (const [title, score] of bestScore) {
    const tier = byScore.get(score)
    if (tier) tier.push(title)
    else byScore.set(score, [title])
  }

  return [...byScore]
    .sort(([a], [b]) => b - a)
    .flatMap(([, titles]) => titles.sort())
    .slice(0, MAX_TITLES_PER_CLUSTER)
}

/** Character overlap prefilter for the costly alignment. Scorer bonuses can exceed this estimate. */
export const maxPossibleSimilarity = (a: string, b: string) => {
  const counts = new Map<string, number>()
  for (const char of a) counts.set(char, (counts.get(char) ?? 0) + 1)
  let common = 0
  for (const char of b) {
    const count = counts.get(char) ?? 0
    if (count > 0) {
      counts.set(char, count - 1)
      common++
    }
  }
  return common / Math.max(a.length, b.length)
}

const trailingNumber = (title: string) => {
  const match = /^(.*?)\s*(\d+)$/.exec(title)
  return match ? { stem: match[1]!, value: Number(match[2]) } : { stem: title, value: null }
}

/** Small edit distances can hide a change of season number, as in "yami shibai 16" and "yami shibai 17". */
export const differOnlyByTrailingNumber = (a: string, b: string) => {
  const left = trailingNumber(a)
  const right = trailingNumber(b)
  return left.value !== right.value && left.stem === right.stem
}
