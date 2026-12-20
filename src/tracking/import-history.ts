import type { ListStatus, Medium } from '../generated/schema/types.generated'
import type { AnilistBody } from '../sources/anilist/frontend'
import type { ListActivity, PageInfo } from '../sources/anilist/types'
import type { SessionRequest, SessionResponse } from '../sources/anilist/session-page'
import type { SiteSessionResolvers } from './site-session'

import { ANILIST_TRACKER_ID, readResponse } from '../sources/anilist/list-api'
import { createPacer } from '../sources/anilist/pacing'

/** A dated list change for a Stub entry. Its deduplication key contains neither an account ID nor an activity ID. */
export type ImportedActivity = {
  id: string
  uri: string
  medium: Medium
  at: number
  changes: { progress?: number, status?: ListStatus }
}

const VIEWER = 'query StubHistoryViewer { Viewer { id } }'
const PAGE = `
  query StubHistoryPage($viewer: Int!, $page: Int!) {
    Viewer { id }
    Page(page: $page, perPage: 50) {
      pageInfo { currentPage hasNextPage }
      activities(userId: $viewer, type: MEDIA_LIST, sort: [ID_DESC]) {
        ... on ListActivity { id userId createdAt type status progress media { id type } }
      }
    }
  }
`

type Row = Pick<ListActivity, 'id' | 'userId' | 'createdAt' | 'type' | 'status' | 'progress'> & {
  media?: { id: number, type: string } | null
}
type Answer = { Viewer?: { id: number } | null, Page?: { pageInfo?: PageInfo | null, activities?: (Row | null)[] | null } | null }

const statuses = new Map<string, ListStatus>([
  ['watched episode', 'WATCHING'], ['read chapter', 'WATCHING'],
  ['rewatched episode', 'REWATCHING'], ['reread chapter', 'REWATCHING'],
  ['completed', 'COMPLETED'], ['rewatched', 'COMPLETED'], ['reread', 'COMPLETED'],
  ['paused watching', 'PAUSED'], ['paused reading', 'PAUSED'], ['dropped', 'DROPPED'],
  ['plans to watch', 'PLANNING'], ['plans to read', 'PLANNING'],
])

const positive = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n > 0

// AniList can group several episodes or chapters into a single event. Only its endpoint has a timestamp.
const changeOf = (row: Row): ImportedActivity | undefined => {
  const medium = row.type === 'ANIME_LIST' && row.media?.type === 'ANIME' ? 'VIDEO'
    : row.type === 'MANGA_LIST' && row.media?.type === 'MANGA' ? 'BOOK' : undefined
  if (!medium || !positive(row.media?.id) || !positive(row.createdAt) || row.createdAt > 2_147_483_647) return
  const status = typeof row.status === 'string' && statuses.get(row.status.trim().toLowerCase())
  if (!status) return
  const range = typeof row.progress === 'string' ? /^(?:(\d+)\s*-\s*)?(\d+)$/.exec(row.progress.trim()) : null
  const progress = Number(range?.[2])
  const counted = positive(progress) && progress <= 2_147_483_647 && Number(range?.[1] ?? 0) <= progress
  if (!counted && (status === 'WATCHING' || status === 'REWATCHING')) return
  const uri = `anilist:${row.media.id}`
  return { id: `${uri}:${row.createdAt}`, uri, medium, at: row.createdAt * 1000, changes: counted ? { status, progress } : { status } }
}

const pacer = createPacer({ now: Date.now, wait: ms => new Promise(resolve => setTimeout(resolve, ms)) })

/**
 * Explicit import only. Read the connected viewer's own list activity, oldest first, through Stub's existing
 * AniList session. The caller cancels on account or connection change. A changed viewer, partial response,
 * interrupted session or more than 200 pages rejects the entire read. Never sends a tracker mutation.
 */
export const readAniListHistory = async (
  sessions: Pick<SiteSessionResolvers, 'call'>,
  signal?: AbortSignal,
): Promise<ImportedActivity[]> => {
  const read = async (request: SessionRequest) => {
    const result = await pacer.run(
      () => sessions.call(ANILIST_TRACKER_ID, 'graphql', request),
      result => result.kind === 'response' ? result.response as SessionResponse : undefined,
      signal,
    )
    signal?.throwIfAborted()
    if (result.kind !== 'response') throw new Error()
    const { status, body } = result.response as SessionResponse
    const response = readResponse(status, body as AnilistBody<Answer> | null)
    if (status !== 200 || response.kind !== 'data') throw new Error()
    return response.data
  }

  try {
    const viewer = (await read({ query: VIEWER })).Viewer?.id
    if (!positive(viewer)) throw new Error()
    const seen = new Set<number>()
    const events: ImportedActivity[] = []
    for (let page = 1; page <= 200; page++) {
      const { Viewer, Page } = await read({ query: PAGE, variables: { viewer, page } })
      const info = Page?.pageInfo
      const rows = Page?.activities
      if (Viewer?.id !== viewer || info?.currentPage !== page || typeof info.hasNextPage !== 'boolean'
        || !Array.isArray(rows) || rows.length > 50) throw new Error()
      const before = seen.size
      for (const item of rows) {
        if (!item) continue
        if (item.userId !== viewer || !positive(item.id)) throw new Error()
        if (seen.has(item.id)) continue
        seen.add(item.id)
        const change = changeOf(item)
        if (change) events.push(change)
      }
      if (!info.hasNextPage) return events.reverse()
      if (seen.size === before) throw new Error()
    }
  } catch {
    // Neither site error messages nor abort reasons may carry account details into logs or the UI.
  }
  throw new Error('AniList history unavailable')
}
