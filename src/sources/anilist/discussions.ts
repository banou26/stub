import type { CommentSource, ReaderComment } from '../../comments/model'

import { commentFeed } from '../../comments/feed'
import { countOf, malformed } from '../../comments/model'
import { siteAsks } from '../../site'
import { identify } from '../../tracking/identity'
import { handleUrisOf, isAggregatedUri } from '../../utils/uri'
import { browserFetch } from '../../worker/browser-fetch'
import { readDisabledSources } from '../disabled-sources'
import { loadCatalog } from '../offline/catalog'

// AniList caps page times perPage at 5,000, even if hasNextPage is still true.
const MAX_ENTRIES = 5_000
const TOPICS_PER_PAGE = 8
const REPLIES_PER_PAGE = 20
const THREADS = `query TitleDiscussions($media: Int!, $page: Int!) {
  Page(page: $page, perPage: ${TOPICS_PER_PAGE}) {
    pageInfo { hasNextPage }
    threads(mediaCategoryId: $media, sort: [REPLIED_AT_DESC]) {
      id title replyCount mediaCategories { id }
    }
  }
}`
const COMMENTS = `query TitleDiscussionComments($thread: Int!, $page: Int!) {
  Thread(id: $thread) { id mediaCategories { id } body(asHtml: false) }
  Page(page: $page, perPage: ${REPLIES_PER_PAGE}) {
    pageInfo { hasNextPage }
    threadComments(threadId: $thread, sort: [ID_DESC]) {
      id threadId comment(asHtml: false) likeCount createdAt user { name }
    }
  }
}`

export type DiscussionTarget = { media: number, check?: string }
export type Topic = { id: number, title: string, replies: number }
type Tagged = { id: number, mediaCategories: { id: number }[] }
type Reply = {
  id: number, threadId: number, comment: string | null, likeCount: number, createdAt: number, user: { name: string } | null,
}
type Answer = {
  Thread?: Tagged & { body: string | null }
  Page: {
    pageInfo: { hasNextPage: boolean }
    threads?: (Tagged & { title: string, replyCount: number | null })[]
    threadComments?: Reply[]
  }
}

const validId = (id: number) => Number.isInteger(id) && id > 0 && id <= 2_147_483_647
const relevant = (row: Tagged, media: number) =>
  Array.isArray(row.mediaCategories) && row.mediaCategories.some(item => item?.id === media)

export const discussionTarget = (uri: string, medium: 'BOOK' | 'VIDEO', disabled: readonly string[]): DiscussionTarget | undefined => {
  if (!siteAsks('anilist') || disabled.includes('anilist')) return
  const handles = isAggregatedUri(uri) ? handleUrisOf(uri) : [uri]
  const ids = new Set(handles.filter(handle => handle.startsWith('anilist:')))
  const [handle] = ids
  if (ids.size !== 1 || !handle || !/^anilist:[1-9]\d*$/.test(handle)) return
  const media = Number(handle.slice('anilist:'.length))
  const identity = identify(uri, undefined, medium)
  if (!validId(media) || identity.kind !== 'catalogue') return
  // A merged video can name two different seasons. Check the bundled pairs only when opened.
  const check = medium === 'VIDEO' && identity.ids.length > 1 && !disabled.includes('offline')
    ? `ag:(${identity.ids.join(',')})` : undefined
  return { media, check }
}

// A visit keeps its AniList ID. Recheck the latest aliases on both sides of a request without replacing the reader.
export const discussionReader = (media: number) => {
  let aliases: string | undefined
  let index: ReturnType<typeof loadCatalog> | undefined
  const matches = async () => {
    if (!aliases) return true
    const catalog = await (index ??= loadCatalog())
    return !aliases || identify(aliases, catalog).kind !== 'ambiguous'
  }
  return {
    media, matches,
    check: (next?: string) => {
      aliases = next
      return matches()
    },
  }
}

export type DiscussionReader = ReturnType<typeof discussionReader>

let retryAt = 0
const request = async (reader: DiscussionReader, query: string, variables: Record<string, number>, signal: AbortSignal) => {
  if (!await reader.matches()) return malformed()
  signal.throwIfAborted()
  if (Date.now() < retryAt || !siteAsks('anilist') || readDisabledSources().includes('anilist')) return malformed()
  const response = await browserFetch('https://graphql.anilist.co/', {
    method: 'POST', credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store', signal,
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ query, variables }),
  })
  const answer = response.ok ? await response.json() as { data?: Answer, errors?: { status?: number }[] } : undefined
  if (!response.ok) void response.body?.cancel().catch(() => {})
  if (response.status === 429 || answer?.errors?.some(error => error?.status === 429)) {
    const seconds = Number(response.headers.get('retry-after'))
    retryAt = Date.now() + (Number.isFinite(seconds) && seconds > 0 ? seconds : 60) * 1_000
  }
  if (!await reader.matches()) return malformed()
  signal.throwIfAborted()
  if (!answer?.data || answer.errors?.length || typeof answer.data.Page?.pageInfo?.hasNextPage !== 'boolean') return malformed()
  return answer.data
}

export const topics = async (reader: DiscussionReader, page: number, signal: AbortSignal) => {
  const { media } = reader
  const { Page: { threads, pageInfo } } = await request(reader, THREADS, { media, page }, signal)
  if (!Array.isArray(threads)) return malformed()
  const rows: Topic[] = []
  for (const row of threads) {
    if (!row || !validId(row.id) || !Array.isArray(row.mediaCategories)) return malformed()
    if (!relevant(row, media)) continue
    if (typeof row.title !== 'string' || !row.title.trim()) return malformed()
    rows.push({ id: row.id, title: row.title.trim(), replies: countOf(row.replyCount) })
  }
  return { rows, more: pageInfo.hasNextPage && threads.length > 0 && page * TOPICS_PER_PAGE < MAX_ENTRIES }
}

export const stripSpoilerMarkers = (text: string) => text.replace(/~!|!~/g, '').trim()

export const discussionFeed = (reader: DiscussionReader, thread: number, onOpening: (body: string) => void) => {
  const source: CommentSource = { origin: 'anilist', uri: `anilist:thread-${thread}`, language: '' }
  return commentFeed([{ source, read: async (cursor, signal) => {
    const page = Number(cursor ?? 1)
    const { Thread, Page: { threadComments, pageInfo } } = await request(reader, COMMENTS, { thread, page }, signal)
    if (Thread?.id !== thread || !relevant(Thread, reader.media) || !Array.isArray(threadComments)) return malformed()
    if (Thread.body !== null && typeof Thread.body !== 'string') return malformed()
    const comments = threadComments.flatMap((row): ReaderComment[] => {
      if (row?.threadId !== thread || !validId(row.id) || !validId(row.createdAt)) return malformed()
      if (row.user === null || row.comment === null) return []
      if (typeof row.user?.name !== 'string' || typeof row.comment !== 'string') return malformed()
      const text = stripSpoilerMarkers(row.comment)
      if (!text || !row.user.name.trim()) return []
      return [{
        key: source.uri + ':' + row.id, source, name: row.user.name.trim(), at: row.createdAt * 1_000,
        text, spoiler: row.comment.includes('~!'), likes: countOf(row.likeCount), dislikes: 0, replies: 0,
      }]
    })
    if (page === 1 && Thread.body && !signal.aborted) onOpening(Thread.body.trim())
    const more = pageInfo.hasNextPage && threadComments.length && page * REPLIES_PER_PAGE < MAX_ENTRIES
    return { comments, next: more ? String(page + 1) : undefined }
  } }])
}
