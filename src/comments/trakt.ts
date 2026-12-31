import type { FetchLike } from '../worker/backoff'
import type { Edition } from './feed'

import { fetchAnizipJsonMappings } from '../sources/anizip/extractor'
import { fetchTvmazeExternals, TRAKT_API, TRAKT_HEADERS, traktApi, type TraktSearchResult, type TraktSeason } from '../sources/trakt/api'
import { keyId, targetOfKey, type TraktKey } from '../sources/trakt/identity'
import { avatarOf, countOf, malformed, type CommentSource, type ReaderComment } from './model'

const LIMIT = 10
type Row = {
  id: number
  parent_id: number | null
  created_at: string
  comment: string
  spoiler: boolean
  likes: number
  replies: number
  user: { username: string, name?: string | null, deleted?: boolean, images?: { avatar?: { full?: string } } } | null
}

// A tracker's range suffices for progress, but a gap inside the range cannot identify a discussion.
// Keep the actual episode ids from the same public reads, so a missing row never shifts another episode.
const pathOf = async (key: TraktKey, episode: number | undefined, fetch: FetchLike, signal: AbortSignal) => {
  const publicRead: FetchLike = (url, init) => fetch(url, { ...init, signal })
  let seasons: TraktSeason[] = []
  let tvdb: number | undefined
  const result = await targetOfKey(key, {
    anizip: async (by, id) => {
      const run = await fetchAnizipJsonMappings(by, id, { fetch: publicRead })
      if (run?.mappings && String(run.mappings[`${by}_id`]) !== id) return malformed()
      if (episode) tvdb = run?.episodes?.[String(episode)]?.tvdbId
      return run
    },
    tvmaze: id => fetchTvmazeExternals(id, {
      fetch: async (url, init) => {
        const response = await publicRead(url, init)
        if (!response.ok) return response
        const data = await response.clone().json() as { id?: unknown } | null
        if (!data || typeof data !== 'object' || data.id !== Number(id)) return malformed()
        return response
      },
    }),
    trakt: async <T>(path: string) => {
      const answer = await traktApi<T>(path, { fetch: publicRead })
      const lookup = /^\/search\/(imdb|tmdb|tvdb)\/([^?]+)\?/.exec(path)
      if (lookup && Array.isArray(answer)) {
        if (answer.length > 1) return [] as T
        const hit = answer[0] as TraktSearchResult | undefined
        const id = (hit?.movie ?? hit?.show)?.ids?.[lookup[1] as 'imdb' | 'tmdb' | 'tvdb']
        if (id != null && String(id) !== lookup[2]) return [] as T
      }
      if (path.endsWith('/seasons?extended=episodes') && Array.isArray(answer)) seasons = answer
      return answer
    },
  })
  if (result.kind === 'none') return
  const { target } = result
  if (target.kind === 'movie') {
    if (episode !== undefined || !Number.isSafeInteger(target.movie.trakt) || target.movie.trakt < 1) return
    return `/movies/${target.movie.trakt}`
  }
  if (!episode) return
  const { show, season, from, to } = target.range
  if (!Number.isSafeInteger(show.trakt) || show.trakt < 1 || !Number.isSafeInteger(season) || season < 1) return
  if (key.kind === 'run' && (!tvdb || !Number.isSafeInteger(tvdb) || tvdb < 1)) return
  const matches = seasons.flatMap(row => (key.kind === 'run' ? (row.number ?? 0) > 0 : row.number === season) ? row.episodes ?? [] : [])
    .filter(item => key.kind === 'run' ? item.ids?.tvdb === tvdb : item.number === episode)
  const number = matches[0]?.number
  if (matches.length !== 1 || !number || !Number.isSafeInteger(number) || number < from || number > to) return
  if (matches[0]!.season != null && matches[0]!.season !== season) return
  return `/shows/${show.trakt}/seasons/${season}/episodes/${number}`
}

const commentOf = (source: CommentSource, row: Row): ReaderComment[] => {
  if (row.parent_id || row.user === null || row.user?.deleted) return []
  if (typeof row.comment !== 'string') return malformed()
  if (!row.comment.trim()) return []
  const name = row.user.name?.trim() || row.user.username?.trim()
  const at = Date.parse(row.created_at)
  if (!name || !Number.isSafeInteger(row.id) || !Number.isFinite(at) || typeof row.spoiler !== 'boolean') return malformed()
  return [{
    key: source.uri + ':' + row.id, source, name, at,
    avatar: avatarOf(source, row.user.images?.avatar?.full), text: row.comment.trim(), spoiler: row.spoiler,
    replies: countOf(row.replies), likes: countOf(row.likes), dislikes: 0,
  }]
}

/** Trakt's signed-out discussion for one movie or a verified episode. Reuse its address while paging. */
export const traktDiscussion = (key: TraktKey, episode: number | undefined, fetch: FetchLike): Edition => {
  const source: CommentSource = { origin: 'trakt', uri: `trakt:${keyId(key)}-${episode ?? 'movie'}`, language: '' }
  let path: string | undefined
  return { source, read: async (cursor, signal) => {
    path ??= await pathOf(key, episode, fetch, signal)
    if (!path) return { comments: [] }
    const page = Number(cursor ?? 1)
    const response = await fetch(`${TRAKT_API}${path}/comments/newest?page=${page}&limit=${LIMIT}`, { headers: TRAKT_HEADERS, signal })
    const rows = await response.json() as Row[]
    if (!Array.isArray(rows)) return malformed()
    // A filtered page can be short even with a next page. The header may not be exposed across origins.
    const last = Number(response.headers.get('x-pagination-page-count'))
    const more = last > 0 ? page < last : rows.length === LIMIT
    return { comments: rows.flatMap(row => commentOf(source, row)), next: more ? String(page + 1) : undefined }
  } }
}
