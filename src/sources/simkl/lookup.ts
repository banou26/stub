import type { Medium } from '../../generated/schema/types.generated'
import type { CatalogLookup } from '../../tracking/identity'
import type { ExtractorServerContext } from '../../worker/extractor'
import type { SimklIds } from './extractor'
import type { SimklTarget, SimklTitle } from './identity'

import { catalogFor } from '../../tracking/identity'
import { simklKeys, simklTarget } from './identity'

export type SimklLookupContext = {
  fetch: ExtractorServerContext['fetch']
  catalog: () => Promise<CatalogLookup>
  request: { signal: AbortSignal }
}

const API = 'https://api.simkl.com'
const read = (ctx: SimklLookupContext, path: string) => {
  ctx.request.signal.throwIfAborted()
  return ctx.fetch(API + path, { signal: ctx.request.signal, credentials: 'omit', redirect: 'manual' })
}

// The worker's public fetch returns the original 301 and Location. A missing mapping goes to
// the site root. Never follow a returned link or send it to the viewer's list connection.
const redirect = async (ctx: SimklLookupContext, query: string): Promise<SimklTitle | undefined> => {
  const response = await read(ctx, '/redirect?to=simkl&' + query)
  const location = response.headers.get('location')
  void response.body?.cancel().catch(() => {})
  ctx.request.signal.throwIfAborted()
  if (response.status === 404) return undefined
  if (response.status !== 301 || !location) throw new Error(`Simkl title lookup returned HTTP ${response.status}`)
  const match = /^https:\/\/simkl\.com\/(anime|tv|movies)\/([1-9]\d*)(?:\/[^/?#]*)?$/.exec(location)
  if (!match || !Number.isSafeInteger(Number(match[2]))) return undefined
  return { type: match[1] as SimklTitle['type'], id: match[2]! }
}

type Detail = { ids?: SimklIds, anime_type?: string }

/** A series ID alone can point to the first anime season. Only ask by run when one is known. */
export const lookupSimklTitle = async (
  uri: string,
  ctx: SimklLookupContext,
  medium?: Medium | null,
): Promise<SimklTarget> => {
  if (medium === 'BOOK') return { kind: 'none' }
  ctx.request.signal.throwIfAborted()
  const keys = simklKeys(uri, await catalogFor(uri, ctx.catalog))
  if (keys.kind !== 'keys') return keys
  const { direct, run, movie, show, imdb } = keys

  let title: SimklTitle | undefined
  if (run) {
    for (const origin of ['anilist', 'mal', 'kitsu', 'anidb']) {
      const id = run.get(origin)
      if (id && Number.isSafeInteger(Number(id))) title = await redirect(ctx, `${origin}=${id}`)
      if (title) break
    }
    if (title?.type !== 'anime') return { kind: 'none' }
  } else if (movie) title = await redirect(ctx, 'type=movie&tmdb=' + movie)
  else if (show) title = await redirect(ctx, 'type=tv&tmdb=' + show)
  else if (direct) title = await redirect(ctx, 'simkl=' + direct.slice('simkl:'.length))
  else if (imdb) title = await redirect(ctx, 'imdb=' + imdb)
  if (!title) return { kind: 'none' }
  const { type, id } = title
  if ((show && type !== 'tv') || (movie && type === 'tv')) return { kind: 'none' }
  if (type === 'anime' && !run && !movie && !direct) return { kind: 'none' }
  if (direct && direct !== 'simkl:' + id) return { kind: 'ambiguous', candidates: [direct, 'simkl:' + id].sort() }

  const response = await read(ctx, `/${type}/${id}?extended=full`)
  if (!response.ok) {
    void response.body?.cancel().catch(() => {})
    ctx.request.signal.throwIfAborted()
    // Public details can be absent from the cache (412). An exact film/show redirect can
    // stand on its own, but cannot verify a second ID or distinguish an anime film.
    const otherId = imdb && (movie || show || direct)
    if (response.status === 412 && type !== 'anime' && !otherId) return { kind: 'title', title }
    if (response.status === 404) return { kind: 'none' }
    throw new Error(`Simkl public detail returned HTTP ${response.status}`)
  }
  const detail = await response.json() as Detail
  ctx.request.signal.throwIfAborted()
  if (detail?.ids?.simkl !== Number(id)) return { kind: 'none' }
  return simklTarget(keys, [{ type, ids: detail.ids, anime_type: detail.anime_type }])
}
