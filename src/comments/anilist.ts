import type { FetchLike } from '../worker/backoff'
import type { Edition } from './feed'

import { avatarOf, countOf, malformed, type CommentSource, type ReaderComment } from './model'

// Release Discussion is category 5. Searching AniList for "Episode 10" returned nothing even for
// a work whose list included it. Bound the walk so a long-running show cannot use the whole rate limit.
const MAX_THREAD_PAGES = 8
const THREADS = `query WatchCommentThreads($media: Int!, $page: Int!) {
  Page(page: $page, perPage: 25) {
    pageInfo { hasNextPage }
    threads(mediaCategoryId: $media, categoryId: 5, sort: [CREATED_AT]) {
      id title categories { id } mediaCategories { id }
    }
  }
}`
const COMMENTS = `query WatchThreadComments($thread: Int!, $page: Int!) {
  Page(page: $page, perPage: 25) {
    pageInfo { hasNextPage }
    threadComments(threadId: $thread, sort: [ID_DESC]) {
      id threadId comment(asHtml: false) likeCount createdAt user { name avatar { medium } } childComments
    }
  }
}`

type Thread = { id: number, title: string, categories: { id: number }[], mediaCategories: { id: number }[] }
type Row = {
  id: number
  threadId: number
  comment: string
  likeCount: number
  createdAt: number
  user: { name: string, avatar?: { medium?: string } } | null
  childComments?: unknown[]
}
type Page = { pageInfo: { hasNextPage: boolean }, threads?: Thread[], threadComments?: Row[] }

const queryPage = async (fetch: FetchLike, query: string, variables: Record<string, number>, signal: AbortSignal) => {
  const response = await fetch('https://graphql.anilist.co/', {
    method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ query, variables }), signal,
  })
  const answer = await response.json() as { data?: { Page?: Page }, errors?: unknown[] }
  const page = answer.data?.Page
  if (!page || answer.errors?.length || typeof page.pageInfo?.hasNextPage !== 'boolean') return malformed()
  return page
}

const threadOf = async (media: number, episode: number, fetch: FetchLike, signal: AbortSignal) => {
  for (let page = 1; page <= MAX_THREAD_PAGES; page++) {
    const { pageInfo, threads } = await queryPage(fetch, THREADS, { media, page }, signal)
    if (!Array.isArray(threads)) return malformed()
    const found = threads.filter(row =>
      row.mediaCategories?.length === 1 && row.mediaCategories[0]?.id === media &&
      row.categories?.some(category => category.id === 5) &&
      Number(/\bEpisode\s+([1-9]\d*)\s+Discussion$/i.exec(row.title.trim())?.[1]) === episode)
    if (found.length > 1) return
    if (found.length) {
      const id = found[0]!.id
      if (!Number.isSafeInteger(id) || id < 1) return malformed()
      return id
    }
    if (!threads.length || !pageInfo.hasNextPage) break
  }
}

const commentOf = (source: CommentSource, thread: number, row: Row): ReaderComment[] => {
  if (row.threadId !== thread || !Number.isSafeInteger(row.id) || !Number.isSafeInteger(row.createdAt) || row.createdAt <= 0) return malformed()
  if (row.user === null || !row.comment?.trim()) return []
  if (typeof row.user.name !== 'string') return malformed()
  return [{
    key: source.uri + ':' + row.id, source, at: row.createdAt * 1_000,
    name: row.user.name.trim(), avatar: avatarOf(source, row.user.avatar?.medium),
    text: row.comment.replace(/~!|!~/g, '').trim(), spoiler: row.comment.includes('~!'),
    replies: Array.isArray(row.childComments) ? row.childComments.length : 0,
    likes: countOf(row.likeCount), dislikes: 0,
  }]
}

/** Only a numbered Release Discussion for this single AniList media. Replies stay out of the root list. */
export const aniListDiscussion = (media: number, episode: number, fetch: FetchLike): Edition => {
  const source: CommentSource = { origin: 'anilist', uri: `anilist:${media}-${episode}`, language: '' }
  let thread: number | undefined
  return { source, read: async (cursor, signal) => {
    thread ??= await threadOf(media, episode, fetch, signal)
    if (!thread) return { comments: [] }
    const page = Number(cursor ?? 1)
    const { pageInfo, threadComments } = await queryPage(fetch, COMMENTS, { thread, page }, signal)
    if (!Array.isArray(threadComments)) return malformed()
    return {
      comments: threadComments.flatMap(row => commentOf(source, thread!, row)),
      next: pageInfo.hasNextPage && threadComments.length ? String(page + 1) : undefined,
    }
  } }
}
