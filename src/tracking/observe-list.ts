import type { Medium, Tracker, TrackerState } from '../generated/schema/types.generated'
import type { PageApi, SiteSession } from './site-session'

import { changes, rereads } from './collect'
import { ownList } from './lists'

export const LIST_FRESH_MS = 10 * 60_000

type List = ReturnType<typeof ownList>
type Options = {
  session: Pick<SiteSession<PageApi>, 'onChange' | 'beginListCopy'>
  signal: AbortSignal
  read: () => Promise<List>
  tracker: () => Tracker
  medium?: Medium
  now: () => number
  wait: (ms: number) => Promise<void>
  checkedAt?: () => number | undefined
  pausedUntil?: () => number | undefined
  onWrite: (wake: () => void, shown: { viewer?: string }) => () => void
}

/**
 * An account change clears the previous list even while a read or a rate limit
 * is pending. A return to Calendar only refreshes a stale, visible list.
 */
export async function* observeList({
  session, signal, read, tracker, medium, now, wait, checkedAt = now, pausedUntil, onWrite,
}: Options) {
  const shown: { viewer?: string } = {}
  let switched = false
  let retire: (() => void) | undefined
  let staleAt = Infinity
  let version = 0
  const wakes = changes(wake => {
    const stop = session.onChange(() => {
      switched = true
      retire?.()
      wake()
    }, () => {
      if (now() < staleAt) return
      staleAt = Infinity
      wake()
    })
    const unwatch = onWrite(() => { version++; wake() }, shown)
    return () => { stop(); unwatch() }
  }, { signal })
  const next = rereads(wakes, wait)
  let last: TrackerState | undefined
  try {
    while (!signal.aborted) {
      if (switched) {
        switched = false
        const visible = shown.viewer !== undefined
        shown.viewer = undefined
        last = undefined
        if (visible) yield ownList(tracker(), 'LOADING', [], medium)
      }
      if (pausedUntil?.() && last !== 'PAUSED') {
        last = 'PAUSED'
        yield ownList(tracker(), last, [], medium)
      }
      staleAt = Infinity
      const started = version
      const retired = new Promise<void>(resolve => { retire = resolve })
      const copy = session.beginListCopy?.(medium ?? 'VIDEO')
      const result = await Promise.race([read(), retired])
      retire = undefined
      if (signal.aborted) return
      if (!result || switched || started !== version) {
        if (!await next(false)) return
        continue
      }
      const list = result.viewerLists.lists[0]!
      void copy?.(list).catch(() => {})
      last = list.state
      shown.viewer = typeof list.tracker.account === 'string' ? list.tracker.account : undefined
      // Another reader can renew the shared index while this view still shows the old rows.
      if (last === 'LISTED') staleAt = (checkedAt() ?? now()) + LIST_FRESH_MS
      yield result
      if (last === 'PAUSED' && pausedUntil?.()) continue
      if (!await next(last === 'PAUSED' || last === 'ERROR')) return
    }
  } finally { await wakes.return?.() }
}
