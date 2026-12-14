import type { Medium } from '../../generated/schema/types.generated'
import type { CatalogLookup } from '../../tracking/identity'
import type { SimklIds, SimklType } from './extractor'

import { identify } from '../../tracking/identity'
import { handleUrisOf } from '../../utils/uri'

export type SimklTitle = { type: SimklType, id: string }
type Detail = { type: SimklType, ids?: SimklIds }
type Target = { kind: 'title', title: SimklTitle } | { kind: 'ambiguous', candidates: string[] } | { kind: 'none' }

/**
 * Match public detail records before asking for a list entry. Anime sequels can share every
 * show ID. A Simkl TV record spans every season, so a season's address cannot use its count.
 */
export const simklTarget = (
  uri: string,
  details: readonly Detail[],
  catalog?: CatalogLookup,
  medium?: Medium | null,
): Target => {
  if (medium === 'BOOK') return { kind: 'none' }
  const identity = identify(uri, catalog)
  if (identity.kind === 'ambiguous' || identity.kind === 'none') return identity

  // identify can discard conflicting secondary keys when a catalogue ID exists.
  const direct = [...new Set(handleUrisOf(uri).filter(id => id.startsWith('simkl:')))]
  if (direct.length > 1) return { kind: 'ambiguous', candidates: direct.sort() }
  const keys = identity.keys
  const run = identity.kind === 'catalogue'
    ? new Map(identity.ids.map(id => [id.slice(0, id.indexOf(':')), id.slice(id.indexOf(':') + 1)]))
    : undefined
  const movie = keys.find(key => key.startsWith('tmdb:movie-'))
  const season = keys.some(key => /^tmdb:\d+-s\d+$/.test(key))
  const matches = new Map<string, SimklTitle>()
  const imdb = new Set(keys.flatMap(key => /^(imdb|omdb):tt[0-9]+$/.test(key) ? [key.slice(5)] : []))
  if (imdb.size > 1 && !run) return { kind: 'ambiguous', candidates: [...imdb].map(id => 'imdb:' + id).sort() }
  const show = keys.find(key => /^tmdb:\d+$/.test(key))
  let conflict = false
  for (const { type, ids } of details) {
    if (!ids?.simkl || !Number.isSafeInteger(ids.simkl) || ids.simkl < 1) continue
    const key = `simkl:${ids.simkl}`
    const explicit = direct.includes(key)
    // A bare Simkl address can reopen its own entry. A named run also needs a matching run ID.
    let matched = explicit && !run
    let disagrees = false
    if (run) {
      if (type !== 'anime') continue
      for (const origin of ['anilist', 'mal', 'kitsu', 'anidb'] as const) {
        const value = ids[origin]
        if (!value || !run.has(origin)) continue
        if (run.get(origin) === value) matched = true
        else disagrees = true
      }
    } else if (movie) {
      const id = type === 'movies' ? ids.tmdbm ?? ids.tmdb : type === 'anime' ? ids.tmdbm : undefined
      if (id == null || movie !== `tmdb:movie-${id}`) continue
      matched = true
    } else if (season) {
      if (type !== 'anime') continue
    } else if (show) {
      if (type !== 'tv' || show !== `tmdb:${ids.tmdb}`) continue
      matched = true
    } else if (type !== 'anime' && ids.imdb && imdb.has(ids.imdb)) {
      matched = true
    }
    if (!matched && !(explicit && disagrees)) continue
    if (type !== 'anime' && ids.imdb && imdb.size && !imdb.has(ids.imdb)) disagrees = true
    if (disagrees || (direct.length && !explicit) || (matches.has(key) && matches.get(key)?.type !== type)) conflict = true
    matches.set(key, { type, id: String(ids.simkl) })
  }
  if (conflict || matches.size > 1) return { kind: 'ambiguous', candidates: [...new Set([...direct, ...matches.keys()])].sort() }
  const [title] = matches.values()
  return title ? { kind: 'title', title } : { kind: 'none' }
}
