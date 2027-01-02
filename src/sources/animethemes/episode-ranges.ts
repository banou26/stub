import type { ChapterKind } from '@banou/media-player/chapters'

import { browserFetch } from '../../worker/browser-fetch'

const QUERY = `
  query ($site: ResourceSite!, $id: Int!) {
    filterAnimeByExternalSite(site: $site, id: [$id]) {
      themes { type entries { episodes } }
    }
  }
`

type Theme = { type: string, entries: { episodes: string | null }[] }

export const fetchThemeRanges = async (site: string, id: string, signal: AbortSignal): Promise<Theme[]> => {
  const response = await browserFetch('https://graphql.animethemes.moe/', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    credentials: 'omit',
    body: JSON.stringify({ query: QUERY, variables: { site: site.toUpperCase(), id: Number(id) } }),
    signal,
  })
  if (!response.ok) return []
  const answer = await response.json() as { data?: { filterAnimeByExternalSite?: { themes: Theme[] }[] }, errors?: unknown[] }
  const shows = answer?.data?.filterAnimeByExternalSite
  if (answer?.errors?.length || shows?.length !== 1 || !Array.isArray(shows[0]?.themes)) return []
  return shows[0]!.themes
}

// "1-14, 16" is one version, so its return on episode 16 is not a debut.
const appearance = (episodes: string | null, number: number) => {
  if (typeof episodes !== 'string') return 'unknown'
  let first = Infinity
  let included = false
  for (const value of episodes.split(',')) {
    const match = /^(\d+)(?:\s*-\s*(\d+))?$/.exec(value.trim())
    if (!match) return 'unknown'
    const from = Number(match[1])
    const to = Number(match[2] ?? from)
    if (!Number.isSafeInteger(to) || from < 1 || from > to) return 'unknown'
    first = Math.min(from, first)
    included ||= from <= number && number <= to
  }
  if (included) return first === number ? 'debut' : 'repeat'
}

/** Leave a theme intact unless an earlier appearance of this version is known and no version debuts here. */
export const repeatedThemes = (themes: Theme[], number: number) => {
  const repeats = new Set<ChapterKind>()
  const protectedKinds = new Set<ChapterKind>()
  for (const theme of themes) {
    if (theme?.type !== 'OP' && theme?.type !== 'ED') continue
    const kind = theme.type === 'OP' ? 'opening' : 'ending'
    if (!Array.isArray(theme.entries) || !theme.entries.length) {
      protectedKinds.add(kind)
      continue
    }
    for (const entry of theme.entries) {
      const shown = appearance(entry?.episodes, number)
      if (shown === 'debut' || shown === 'unknown') protectedKinds.add(kind)
      if (shown === 'repeat') repeats.add(kind)
    }
  }
  for (const kind of protectedKinds) repeats.delete(kind)
  return repeats
}
