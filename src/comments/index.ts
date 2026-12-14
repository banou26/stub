import type { FetchLike } from '../worker/backoff'
import type { CommentSource, CommentSnapshot, ReaderComment } from './model'

import { chapterOf as naverChapter, originUrl as naver } from '../sources/naver/address'
import { chapterOf as tapasChapter, originUrl as tapas } from '../sources/tapas/address'
import { chapterOf as webtoonChapter, originUrl as webtoon } from '../sources/webtoon/address'
import { communityPage } from './community'
import { malformed } from './model'
import { tapasPage } from './tapas'

export type { CommentSource, CommentSnapshot, ReaderComment } from './model'

type Page = { comments: ReaderComment[], next?: string }
type Edition = { source: CommentSource, read: (cursor: string | undefined, signal: AbortSignal) => Promise<Page> }

const request = async (fetch: FetchLike, url: string, headers: Record<string, string>, signal: AbortSignal): Promise<unknown> => {
  const response = await fetch(url, { headers, signal, credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store' })
  if (!response.ok) {
    void response.body?.cancel().catch(() => {})
    return malformed()
  }
  return response.json()
}

const editionOf = (uri: string, fetch: FetchLike): Edition | undefined => {
  const [origin, id, extra] = uri.split(':')
  if (!id || extra !== undefined) return
  const language = id.split('.')[0]!
  if (origin === 'tapas') {
    const chapter = tapasChapter(id)
    if (!chapter || language !== 'en') return
    const source: CommentSource = { origin, uri, language }
    return { source, read: async (cursor, signal) => {
      const [page, since = '0'] = cursor?.split(':') ?? ['1']
      const url = `${tapas}/comment/${chapter.episode}?page=${page}&sort=NEWEST&since=${since}&init_load=0`
      const response = await request(fetch, url, { Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' }, signal)
      return tapasPage(source, response, Number(page), since)
    } }
  }
  if (origin !== 'webtoon' && origin !== 'naver') return
  const source: CommentSource = { origin, uri, language }
  const headers: Record<string, string> = {}
  let url: string
  if (origin === 'webtoon') {
    const chapter = webtoonChapter(id)
    if (!chapter) return
    url = `${webtoon}/p/api/community/v2/posts?pageId=w_${chapter.title}_${chapter.episode}`
    headers['Service-Ticket-Id'] = 'epicom'
    headers.Language = language
    headers.Platform = 'WEB_PC'
  } else {
    const chapter = naverChapter(id)
    if (!chapter || language !== 'ko') return
    url = `${naver}/comment/api/community/v2/posts?pageId=webtoon_${chapter.title}_${chapter.no}`
    headers['Service-Ticket-Id'] = 'comic_webtoon'
  }
  url += '&pinRepresentation=none&prevSize=0&nextSize=20'
  if (origin === 'webtoon') url += '&withCursor=false'
  url += '&displayBlindCommentAsService=false'
  return { source, read: async (cursor, signal) => {
    const next = cursor ? '&cursor=' + encodeURIComponent(cursor) : ''
    return communityPage(source, await request(fetch, url + next, headers, signal))
  } }
}

type State = {
  edition: Edition
  failed: boolean
  done: boolean
  oldest?: number
  cursor?: string
  visited: Set<string>
}

// A relay may finish after its caller goes away. Settle even when the transport ignores the signal.
const readPage = async (state: State, signal: AbortSignal) => {
  const stop = AbortSignal.any([signal, AbortSignal.timeout(20_000)])
  const abort = Promise.withResolvers<never>()
  const cancel = () => abort.reject(stop.reason)
  stop.addEventListener('abort', cancel)
  try {
    return await Promise.race([state.edition.read(state.cursor, stop), abort.promise])
  } catch {
    return undefined
  } finally {
    stop.removeEventListener('abort', cancel)
  }
}

/**
 * A chapter's in-memory discussion. Pass the enabled platforms' chapter URIs and the relay fetch. Creating
 * the feed asks nothing. Read the first page with more(), retry only failed editions with retry(), and abort
 * the signal and drop the feed on a chapter change. Each answer replaces the previous snapshot.
 */
export const readerComments = (uris: readonly string[], fetch: FetchLike) => {
  const states: State[] = [...new Set(uris)].flatMap(uri => {
    const edition = editionOf(uri, fetch)
    return edition ? [{ edition, failed: false, done: false, visited: new Set<string>() }] : []
  })
  const rows = new Map<string, ReaderComment>()
  const visible = new Set<string>()
  const active = () => states.filter(state => !state.failed && !state.done)

  // The next page of a busy edition can predate its own last row and still be newer than other editions'
  // rows. Hold those older rows back until we know what precedes them. A failed edition never blocks the rest.
  const cutoff = () => Math.max(0, ...active().map(state => state.oldest ?? 0))

  const load = async (retry: boolean, signal: AbortSignal): Promise<CommentSnapshot> => {
    signal.throwIfAborted()
    const before = cutoff()
    const asked = retry ? states.filter(state => state.failed) : active().filter(state => state.oldest === undefined || state.oldest === before)
    const pages = await Promise.all(asked.map(state => readPage(state, signal)))
    signal.throwIfAborted()
    asked.forEach((state, index) => {
      const page = pages[index]
      state.failed = !page
      if (!page) return
      const { comments, next } = page
      for (const comment of comments) rows.set(comment.key, comment)
      state.done = !next || state.visited.has(next)
      if (next) state.visited.add(next)
      state.cursor = next
      const times = comments.flatMap(comment => comment.at ?? [])
      state.oldest = times.length ? Math.min(...times) : undefined
    })
    const threshold = cutoff()
    // A successful retry can raise the cutoff. Leave the comments already shown in place.
    const comments = [...rows.values()].filter(row => {
      if (row.at === undefined || row.at >= threshold) visible.add(row.key)
      return visible.has(row.key)
    })
    comments.sort((a, b) => (b.at ?? 0) - (a.at ?? 0))
    return {
      comments,
      failed: states.filter(state => state.failed).map(state => state.edition.source),
      more: active().length > 0,
    }
  }

  let pending: { promise: Promise<CommentSnapshot>, signal: AbortSignal } | undefined
  const read = (retry: boolean, signal: AbortSignal) => {
    if (pending && !pending.signal.aborted) return pending.promise
    const promise = load(retry, signal).finally(() => {
      if (pending?.promise === promise) pending = undefined
    })
    pending = { promise, signal }
    return promise
  }

  return {
    sources: states.map(state => state.edition.source),
    more: (signal: AbortSignal) => read(false, signal),
    retry: (signal: AbortSignal) => read(true, signal),
  }
}
