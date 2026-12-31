import type { FetchLike } from '../worker/backoff'
import type { Edition } from './feed'

import { loadCatalog } from '../sources/offline/catalog'
import { traktKeysOf } from '../sources/trakt/identity'
import { catalogueTargetOf, identify } from '../tracking/identity'
import { aniListDiscussion } from './anilist'
import { commentFeed } from './feed'
import { malformed } from './model'
import { traktDiscussion } from './trakt'

/** The work actually playing and the episode's position in that run. A film needs no number. */
export type WatchTarget = { uri: string, film: boolean, episode?: number | null }

/**
 * Public reads only, from the browser. The picker for another season never supplies this target.
 * No lookup, including the cross-catalogue check, runs before the first call to more().
 */
export const watchComments = ({ uri, film, episode }: WatchTarget, fetch: FetchLike, disabled: readonly string[] = []) => {
  if (!uri || (!film && (!episode || !Number.isSafeInteger(episode) || episode < 1))) return commentFeed([])
  const identity = identify(uri)
  if (identity.kind === 'ambiguous' || identity.kind === 'none') return commentFeed([])

  // Several catalogue ids may turn out to belong to different runs. Check the same bundled table as the tracker.
  const matches = async () => identity.kind !== 'catalogue' || identity.ids.length === 1 || disabled.includes('offline')
    || identify(uri, await loadCatalog()).kind !== 'ambiguous'
  const direct: FetchLike = async (url, init) => {
    init?.signal?.throwIfAborted()
    const response = await fetch(url, { ...init, credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store' })
    if (!response.ok) {
      void response.body?.cancel().catch(() => {})
      return malformed()
    }
    return response
  }

  const editions: Edition[] = []
  const ani = catalogueTargetOf(uri, 'anilist')
  if (!film && episode && ani.kind === 'id' && !disabled.includes('anilist')) {
    editions.push(aniListDiscussion(ani.id, episode, direct))
  }
  const result = traktKeysOf(uri)
  if (!disabled.includes('trakt') && result.kind === 'keys') {
    const key = result.keys.find(candidate =>
      candidate.kind === 'run' ? !disabled.includes('anizip')
      : candidate.kind === 'season' ? !film && candidate.season > 0
      // api.tvmaze.com allows direct browser fetches; apis.justwatch.com blocks CORS and must never be fetched here.
      : candidate.kind === 'tvmaze-season' ? !film && candidate.season > 0 && !disabled.includes('tvmaze')
      : candidate.kind === 'jw-season' ? false
      : candidate.kind === 'movie' ? film
      : candidate.by === 'imdb' ? /^tt\d+$/.test(candidate.id)
      : !film && /^[a-z0-9][a-z0-9-]*$/i.test(candidate.id))
    if (key) editions.push(traktDiscussion(key, film ? undefined : episode!, direct))
  }
  return commentFeed(editions.map(({ source, read }) => ({
    source, read: async (cursor, signal) => await matches() ? read(cursor, signal) : { comments: [] },
  })))
}
