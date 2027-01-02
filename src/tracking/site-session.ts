// What a tracker in the worker reaches a site's session through: the main thread's session frame
// (./session-frames.ts), over the `sessions` osra channel. Types only, so both threads share them
// without either bundling the other, and no site's own types.

import type { Medium, TrackerList } from '../generated/schema/types.generated'

export type ListSession = {
  signal: AbortSignal
  /** Check the journal's device marker in the account that supplied this tracker session. */
  ownsDevice: (device: string) => Promise<boolean>
}

export type CopyList = (list: TrackerList) => Promise<void>

/**
 * What a site's page script serves over its port: named methods, each taking ONE argument (an object
 * when it needs several values) and answering with something structured clone carries.
 */
export type PageApi = { [method: string]: (arg: never) => Promise<unknown> }

/** How a call may be run. */
export type CallOptions = {
  /**
   * Never run the call a second time. Without it, a call the page's next document cut short runs
   * again on the page installed there, and a call whose fetch failed (a TypeError) runs again on the
   * next document or, a few seconds later, on the same page. That is right for a read and wrong for a
   * write: a write cut short may already have reached the site, so `once` rejects instead (with the
   * session frame's `CallInterrupted`, or the failure), and the caller finds out by reading what the
   * site now holds. What the page script throws itself, an HTTP refusal say, is never sent again.
   */
  once?: boolean
}

/**
 * One call's result. `not-connected`: the viewer has not signed in to the site through stub on this
 * device, or did not let FKN run stub's page on it, so nothing was sent.
 */
export type SiteSessionResult<T> =
  | { kind: 'response', response: T }
  | { kind: 'not-connected' }

/** A site's session as a tracker sees it, typed by the page script's api. */
export type SiteSession<Api extends PageApi> = {
  call: <M extends keyof Api & string>(
    method: M,
    arg: Parameters<Api[M]>[0],
    options?: CallOptions,
  ) => Promise<SiteSessionResult<Awaited<ReturnType<Api[M]>>>>
  /** Capture the destination before reading. Only a settled, still-current list can be copied. */
  beginListCopy?: (medium: Medium) => CopyList | undefined
  /** A session change invalidates all reads. A visible list can refresh when stale without interrupting the session. */
  onChange: (listener: () => void, refresh?: () => void) => () => void
  /**
   * Loads the site's page again on the next call, telling no `onChange` listener. On the extension the
   * page holds a copy of the viewer's cookies for the site, made when it is attached, and keeps none the
   * site sets from inside stub, so a session that lapsed there comes back only with a new copy.
   */
  reattach: () => Promise<void>
}

/** The main thread's half, exposed to the worker on the `sessions` osra key. */
export type SiteSessionResolvers = {
  call: (site: string, method: string, arg: unknown, options?: CallOptions) => Promise<SiteSessionResult<unknown>>
  watch: (site: string, listener: (event?: 'refresh') => void, linked?: (scope?: ListSession) => void) => void
  reattach: (site: string) => Promise<void>
}
