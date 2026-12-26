import type { Access, Social } from '@banou/social'
import type { Medium } from '../generated/schema/types.generated'
import type { FriendLists, FriendMatch } from './friend-lists'

/** Public tracker hosts that can be selected on the Social permission card. */
export const FRIEND_TRACKER_HOSTS = ['anilist.co', 'myanimelist.net', 'trakt.tv', 'app.trakt.tv'] as const

type FriendAccess = Access & { friendLinks?: readonly string[] }
type Answer = { ok: false } | { ok: true, friends: FriendLists[] }
type Client = Pick<Social, 'access' | 'onAccess'> & {
  friendLinks: (query: { hosts: readonly string[] }) => Promise<Answer>
  ask: (want: { friendLinks: readonly string[] }) => Promise<Access>
  stop: (permission: 'friendLinks') => Promise<Access>
}

/** Older Social clients have no visible links API. Room access is an independent permission. */
export const friendClient = (client: Social): Client | undefined => {
  const candidate = client as Social & Partial<Client>
  return typeof candidate?.friendLinks === 'function' ? candidate as Client : undefined
}

/** Never expand a partial grant to the rest of the supported trackers. */
export const allowedHosts = (access?: FriendAccess) => FRIEND_TRACKER_HOSTS.filter(
  host => access?.ready && Array.isArray(access.friendLinks) && access.friendLinks.includes(host),
)

/** One in-memory title lookup shared across the current viewer's cards, previews and detail pages. */
export type FriendLookup = (uri: string, medium: Medium) => FriendMatch[]
type Read = (people: FriendLists[], signal: AbortSignal) => Promise<FriendLookup>
const empty: FriendLookup = () => []

/**
 * Clear the previous result before reading through a new grant. Invalidate it even when the
 * audience changes to another account that happens to have exactly the same permissions.
 */
export const friendFeed = (
  client: Client,
  read: Read,
  watch?: (refresh: () => void) => () => void,
  visible = () => true,
) => {
  const listeners = new Set<() => void>()
  let stop: (() => void) | undefined
  let scope: AbortController | undefined
  let current = empty
  let expiry: ReturnType<typeof setTimeout> | undefined
  const show = (next: FriendLookup) => {
    if (current === next) return
    current = next
    for (const listener of listeners) listener()
  }
  const clear = () => {
    clearTimeout(expiry)
    scope?.abort()
    scope = undefined
    show(empty)
  }
  const refresh = async (grant?: Access) => {
    clear()
    if (!listeners.size || !visible()) return
    scope = new AbortController()
    const { signal } = scope
    try {
      const hosts = allowedHosts(grant ?? await client.access())
      if (!hosts.length || signal.aborted) return
      const answer = await client.friendLinks({ hosts })
      if (signal.aborted || !answer.ok) return
      // A friend can remove a profile link without changing our app permission.
      expiry = setTimeout(() => { void refresh() }, 3 * 60_000)
      const allowed = (link: string) => {
        if (!URL.canParse(link)) return false
        const host = new URL(link).hostname.replace(/^www\./, '')
        return hosts.some(allowed => allowed === host)
      }
      const people = answer.friends.map(({ name, displayName, links }) => ({
        name, displayName, links: links.filter(allowed),
      }))
      if (!people.some(person => person.links.length)) return
      const next = await read(people, signal)
      if (!signal.aborted) show(next)
    } catch {
      if (!signal.aborted) clear()
    }
  }
  return {
    /** A hidden or disconnected view must drop its previous audience immediately. */
    clear,
    refresh,
    matches: (uri: string, medium: Medium) => current(uri, medium),
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      if (listeners.size === 1) {
        const unwatch = watch?.(() => { void refresh() })
        const disconnect = client.onAccess(access => { void refresh(access) })
        stop = () => { unwatch?.(); disconnect() }
      }
      return () => {
        listeners.delete(listener)
        if (!listeners.size) {
          stop?.()
          stop = undefined
          clear()
        }
      }
    },
  }
}
