import type { Medium } from '../../generated/schema/types.generated'
import type { CatalogLookup } from '../../tracking/identity'
import type { SimklIds, SimklType } from './extractor'

import { identify } from '../../tracking/identity'
import { handleUrisOf } from '../../utils/uri'
import { splitJwId } from '../justwatch/id'
import { splitSeasonScopedId } from '../season'

export type SimklTitle = { type: SimklType, id: string, film?: boolean }
type Detail = { type: SimklType, ids?: SimklIds, anime_type?: string }
type Missing = { kind: 'ambiguous', candidates: string[] } | { kind: 'none' }
export type SimklTarget = { kind: 'title', title: SimklTitle } | Missing

type Keys = {
  kind: 'keys'
  direct?: string
  run?: Map<string, string>
  movie?: string
  show?: string
  imdb?: string
}

// An IMDb handle beside one of these keys usually names the parent series.
const namesSeason = (key: string) => {
  if (key.startsWith('jw:')) return splitJwId(key.slice(3)).seasonObjectId != null
  if (key.startsWith('cr:')) return key.includes('-')
  return /^(tmdb|appletv|tvmaze):/.test(key) && splitSeasonScopedId(key).seasonNumber != null
}

/** Resolve conflicts before contacting Simkl. The lookup and the final match use the same keys. */
export const simklKeys = (uri: string, catalog?: CatalogLookup, medium?: Medium | null): Keys | Missing => {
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
  const movie = keys.find(key => /^tmdb:movie-[1-9]\d*$/.test(key))?.slice('tmdb:movie-'.length)
  if (!run && keys.some(namesSeason)) return { kind: 'none' }
  const imdb = new Set(keys.flatMap(key => /^(imdb|omdb):tt[0-9]+$/.test(key) ? [key.slice(5)] : []))
  if (imdb.size > 1 && !run) return { kind: 'ambiguous', candidates: [...imdb].map(id => 'imdb:' + id).sort() }
  const show = keys.find(key => /^tmdb:[1-9]\d*$/.test(key))?.slice('tmdb:'.length)
  if (direct.length && !/^simkl:[1-9]\d*$/.test(direct[0]!)) return { kind: 'none' }
  return { kind: 'keys', direct: direct[0], run, movie, show, imdb: [...imdb][0] }
}

/**
 * Match public detail records before asking for a list entry. Anime sequels can share every
 * show ID. A Simkl TV record spans every season, so a season's address cannot use its count.
 */
export const simklTarget = (
  uri: string | Keys,
  details: readonly Detail[],
  catalog?: CatalogLookup,
  medium?: Medium | null,
): SimklTarget => {
  const keys = typeof uri === 'string' ? simklKeys(uri, catalog, medium) : uri
  if (keys.kind !== 'keys') return keys
  const { direct, run, movie, show, imdb } = keys
  const matches = new Map<string, SimklTitle>()
  let conflict = false
  for (const { type, ids, anime_type } of details) {
    if (!ids?.simkl || !Number.isSafeInteger(ids.simkl) || ids.simkl < 1) continue
    const key = `simkl:${ids.simkl}`
    const explicit = direct === key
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
      if (movie !== id) continue
      matched = true
    } else if (show) {
      if (type !== 'tv' || show !== ids.tmdb) continue
      matched = true
    } else if (type !== 'anime' && imdb && imdb === ids.imdb) {
      matched = true
    }
    if (!matched && !(explicit && disagrees)) continue
    if (type !== 'anime' && ids.imdb && imdb && imdb !== ids.imdb) disagrees = true
    if (disagrees || (direct && !explicit) || (matches.has(key) && matches.get(key)?.type !== type)) conflict = true
    const film = type === 'anime' && (anime_type === 'movie' || !!ids.tmdbm)
    matches.set(key, { type, id: String(ids.simkl), ...film && { film: true } })
  }
  if (conflict || matches.size > 1) {
    const candidates = new Set(matches.keys())
    if (direct) candidates.add(direct)
    return { kind: 'ambiguous', candidates: [...candidates].sort() }
  }
  const [title] = matches.values()
  return title ? { kind: 'title', title } : { kind: 'none' }
}
