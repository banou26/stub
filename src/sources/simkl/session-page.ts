import type { ListItem } from '../../generated/schema/types.generated'
import type { ServeArg } from '../../tracking/session-frames'
import type { SimklChange } from './changes'
import type { SimklTitle } from './identity'
import type { SimklRow } from './list-api'

import { installSessionServer, randomNonce } from '../../tracking/page-install'
import { readSimklList, readSimklRow } from './list-api'

export type SimklReply<T> =
  | { kind: 'data', data: T }
  | { kind: 'signed-out' }
  | { kind: 'disabled' }
  | { kind: 'changed' }
  | { kind: 'blocked', retryAfter: number | null }
  | { kind: 'error' }

type ItemRequest = { viewer: string, title: SimklTitle }
export type SimklPageApi = {
  whoami: (arg: null) => Promise<SimklReply<string>>
  item: (arg: ItemRequest) => Promise<SimklReply<SimklRow | null>>
  list: (arg: { viewer: string, type: SimklTitle['type'] }) => Promise<SimklReply<ListItem[]>>
  write: (arg: ItemRequest & { change: SimklChange }) => Promise<SimklReply<true>>
}

type Options = {
  document: Document
  fetch: (url: string, init: RequestInit) => Promise<Response>
  nonce: () => string
}

const validId = (id: string) => /^[1-9]\d*$/.test(id) && Number.isSafeInteger(Number(id))
const validType = (type: string) => type === 'tv' || type === 'anime' || type === 'movies'
const positions = { WATCHING: '1', PLANNING: '2', COMPLETED: '3', DROPPED: '4', PAUSED: '5' }

const fields = ({ id, type, film }: SimklTitle, change: SimklChange): Record<string, string> | undefined => {
  if (!validType(type) || !validId(id)) return
  switch (change.kind) {
    case 'status': {
      if (!Object.hasOwn(positions, change.status)) return
      if ((type === 'movies' || film) && (change.status === 'WATCHING' || change.status === 'PAUSED')) return
      return { action: 'moveTo', id, t: positions[change.status] }
    }
    case 'remove':
      return { action: 'moveTo', id, t: '6' }
    case 'rating':
      if (!Number.isInteger(change.stars) || change.stars < 0 || change.stars > 10) return
      return { action: 'setStars', id_common: id, stars: String(change.stars) }
    case 'progress':
      if (type !== 'anime' || film || !Number.isSafeInteger(change.progress) || change.progress < 1) return
      return { action: 'lastSeenSave', id, format: `s1e${change.progress}`, uncheck: 'false', tvType: type }
    case 'previous':
      if (type !== 'anime' || film) return
      return { action: 'checkPrev', id, idAsCommon: '1', pType: type }
  }
}

const failure = (response: Response): Exclude<SimklReply<never>, { kind: 'data' }> | undefined => {
  if (response.status === 401 || response.url.startsWith('https://passport.simkl.com/')) return { kind: 'signed-out' }
  if (response.status === 429 || response.status === 403) {
    const seconds = Number(response.headers.get('retry-after'))
    return { kind: 'blocked', retryAfter: Number.isFinite(seconds) && seconds > 0 ? seconds : null }
  }
  if (!response.ok || !response.url.startsWith('https://simkl.com/')) return { kind: 'error' }
}

/** Runs only in the Simkl page the viewer connected. Only parsed list data leaves the page. */
export const createSimklPage = ({ document, fetch, nonce }: Options): SimklPageApi => {
  const request = (path: string, body?: Record<string, string>) => fetch(`${path}?_=${encodeURIComponent(nonce())}`, {
    credentials: 'same-origin',
    ...body ? {
      method: 'POST',
      redirect: 'error' as const,
      headers: { 'content-type': 'application/x-www-form-urlencoded; charset=UTF-8' },
      body: new URLSearchParams(body).toString(),
    } : { method: 'HEAD' },
  })

  const whoami = async (): Promise<SimklReply<string>> => {
    const response = await request('/my/')
    const failed = failure(response)
    if (failed) return failed
    const id = /^\/([1-9]\d*)\/?$/.exec(new URL(response.url).pathname)?.[1]
    return id && validId(id) ? { kind: 'data', data: id } : { kind: 'error' }
  }

  const check = async (viewer: string) => {
    const current = await whoami()
    if (current.kind !== 'data') return current
    if (current.data !== viewer) return { kind: 'changed' } as const
    return undefined
  }

  const discover = (type: SimklTitle['type'], state: object) =>
    request(`/ajax/full/${type}.php`, {
      action: 'discover', state: JSON.stringify({ type, ...state, view: { active: 'table' } }),
    })

  return {
    whoami,
    item: async ({ viewer, title }) => {
      if (!validId(title.id) || !validType(title.type)) return { kind: 'error' }
      const response = await discover(title.type, { section: 'discover', items: [Number(title.id)], limit: 10, page: 1 })
      const failed = failure(response)
      if (failed) return failed
      const row = readSimklRow(document, await response.text(), title)
      const changed = await check(viewer)
      if (changed) return changed
      return row === undefined ? { kind: 'error' } : { kind: 'data', data: row }
    },
    list: async ({ viewer, type }) => {
      if (!validId(viewer) || !validType(type)) return { kind: 'error' }
      let failed: ReturnType<typeof failure>
      const items = await readSimklList(document, viewer, type, async page => {
        const reply = await discover(type, { user: viewer, user_list: 0, section: 'list', page, limit: 100 })
        failed = failure(reply)
        return failed ? '' : await reply.text()
      })
      if (failed) return failed
      const changed = await check(viewer)
      if (changed) return changed
      return items ? { kind: 'data', data: items } : { kind: 'error' }
    },
    write: async ({ viewer, title, change }) => {
      const body = fields(title, change)
      if (!body) return { kind: 'error' }
      const changed = await check(viewer)
      if (changed) return changed
      const response = await request('/ajax/full/my_list.php', body)
      const failed = failure(response)
      if (failed) return failed
      // A successful response only allows the next step. The worker always reads the result back.
      const result: unknown = await response.json().catch(() => undefined)
      if (!result || typeof result !== 'object' || 'err' in result || !('ans' in result)) return { kind: 'error' }
      const accepted = change.kind === 'progress' || change.kind === 'previous'
        ? 'lastSeen' in result || 'count' in result : result.ans === 'OK'
      return accepted ? { kind: 'data', data: true } : { kind: 'error' }
    },
  }
}

export const run = (arg: ServeArg) =>
  installSessionServer(arg, globalThis as typeof globalThis & Record<symbol, unknown>, createSimklPage({
    document, fetch: (url, init) => globalThis.fetch(url, init), nonce: randomNonce,
  }))
