import type { Medium, TrackerList } from '../generated/schema/types.generated'
import type { FanoutEntry } from '../worker/fanout'

import { LISTS_DOCUMENT } from '../worker/tracking-document'

export type ListProvider = Pick<FanoutEntry, 'client'> & { extractor: { origin: string, media?: readonly Medium[] } }

// Use the provider's full list before display grouping. The first settled reply
// may be synchronous if another view already has this subscription open.
export const readTrackerList = async (provider: ListProvider, medium: Medium, signal: AbortSignal) => {
  signal.throwIfAborted()
  const answer = Promise.withResolvers<TrackerList | undefined>()
  const stop = () => answer.resolve(undefined)
  signal.addEventListener('abort', stop, { once: true })
  let subscription: { unsubscribe(): void } | undefined
  try {
    subscription = provider.client.subscription(LISTS_DOCUMENT, { medium }).subscribe(result => {
      const list: TrackerList | undefined = result?.data?.viewerLists?.lists?.[0]
      if (result?.error || !list) return stop()
      if (list.state === 'LOADING') return
      answer.resolve(list)
    })
    return await answer.promise
  } finally {
    subscription?.unsubscribe()
    signal.removeEventListener('abort', stop)
  }
}
