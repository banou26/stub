import type { CommentSnapshot } from '../../comments'
import type { commentFeed } from '../../comments/feed'

import { useLayoutEffect, useMemo, useState } from 'preact/hooks'

import { readerComments } from '../../comments'
import { readDisabledSources, watchDisabledSources } from '../../sources/disabled-sources'
import { fetch } from '../../utils/fetch'
import { useSetting } from '../../utils/use-setting'

type Action = 'more' | 'retry'

/**
 * Keep one feed for the chapter, including the rows the reader has opened. Moving between the page and the
 * panel does not ask again. Replacing the chapter or turning off a source drops its rows and stops its requests.
 * Looking up which editions support comments is local. Only an active reader asks for a page.
 */
export function useReaderComments(uris: readonly string[], active: boolean) {
  const disabled = useSetting(readDisabledSources, watchDisabledSources)
  // The reader receives fresh arrays as tracking and chapter details settle, sometimes in a different order.
  const key = JSON.stringify([...new Set(uris.filter(uri => !disabled.includes(uri.split(':')[0]!)))].sort())
  // A reopened reader always starts on the first page, never with a cursor held by an earlier visit.
  const feed = useMemo(() => readerComments(JSON.parse(key) as string[], fetch), [active, key])
  return useCommentFeed(feed, active)
}

/** Own the pending request and visible rows for one discussion. Each feed owns its own paging cursors. */
export function useCommentFeed(feed: ReturnType<typeof commentFeed>, active: boolean) {
  const [answer, setAnswer] = useState<{ signal: AbortSignal, page?: CommentSnapshot, loading: boolean }>()
  const session = useMemo(() => {
    const available = feed.sources.length > 0
    const controller = new AbortController()
    const { signal } = controller
    let running = false
    const request = async (action: Action) => {
      if (!active || !available || running || signal.aborted) return
      running = true
      setAnswer(previous => ({ signal, page: previous?.signal === signal ? previous.page : undefined, loading: true }))
      try {
        const page = await feed[action](signal)
        if (!signal.aborted) setAnswer({ signal, page, loading: false })
      } catch {
        // Normally the adapter reports per-site failures. Even a rejected call leaves earlier comments readable.
        if (!signal.aborted) setAnswer(previous => ({
          signal, loading: false,
          page: { comments: previous?.page?.comments ?? [], failed: feed.sources, more: previous?.page?.more ?? false },
        }))
      } finally {
        running = false
      }
    }
    return { available, controller, request, revealed: new Map<string, string>(), expanded: new Set<string>() }
  }, [active, feed])

  useLayoutEffect(() => {
    if (active && session.available) void session.request('more')
    else setAnswer(undefined)
    return () => session.controller.abort()
  }, [active, session])

  // Navigation must not flash a previous row or load its picture before the effect above runs.
  const current = answer?.signal === session.controller.signal ? answer : undefined
  return useMemo(() => ({
    available: session.available, active, loading: current?.loading ?? false, page: current?.page, session,
  }), [active, current, session])
}
