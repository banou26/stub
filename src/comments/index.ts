import type { FetchLike } from '../worker/backoff'
import type { CommentSource } from './model'

import { chapterOf as naverChapter, originUrl as naver } from '../sources/naver/address'
import { chapterOf as tapasChapter, originUrl as tapas } from '../sources/tapas/address'
import { chapterOf as webtoonChapter, originUrl as webtoon } from '../sources/webtoon/address'
import { communityPage } from './community'
import { commentFeed, type Edition } from './feed'
import { malformed } from './model'
import { tapasPage } from './tapas'

export type { CommentSource, CommentSnapshot, ReaderComment } from './model'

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

/**
 * A chapter's in-memory discussion. Pass the enabled platforms' chapter URIs and the relay fetch. Creating
 * the feed asks nothing. Read the first page with more(), retry only failed editions with retry(), and abort
 * the signal and drop the feed on a chapter change. Each answer replaces the previous snapshot.
 */
export const readerComments = (uris: readonly string[], fetch: FetchLike) =>
  commentFeed([...new Set(uris)].flatMap(uri => editionOf(uri, fetch) ?? []))
