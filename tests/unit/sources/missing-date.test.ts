import type { GraphQLResolveInfo } from 'graphql'
import { expect, test, vi } from 'vite-plus/test'

import * as apple from '../../../src/sources/appletv/extractor'
import * as crunchyroll from '../../../src/sources/crunchyroll/extractor'
import * as justwatch from '../../../src/sources/justwatch/extractor'

// These sources need both a title and a date to choose the right edition.
// Exercise their actual subscriptions without making layout tests wait 30 seconds.
for (const source of [apple, crunchyroll, justwatch]) {
  test(`${source.name} waits for a missing premiere date and then declines without searching`, async () => {
    vi.useFakeTimers()
    try {
      const uri = 'ag:(anilist:900002)'
      const fetch = vi.fn()
      const ctx = {
        fetch,
        request: new Request('https://example.test/'),
        findAggregatedMedia: async () => ({ uri, titles: [{ title: 'Spec Third' }] }),
        async *listenForMediaChanges(_: unknown, { abortSignal }: { abortSignal: AbortSignal }) {
          yield undefined
          await new Promise(resolve => abortSignal.addEventListener('abort', resolve, { once: true }))
        },
      }
      const media = source.resolvers.Subscription?.media
      if (!media || typeof media === 'function') throw Error('Missing media subscription')
      const stream = await media.subscribe({}, { input: { uri } }, ctx, {} as GraphQLResolveInfo)
      const reader = stream[Symbol.asyncIterator]()
      const result = vi.fn()
      const response = reader.next().then(result)
      await vi.advanceTimersByTimeAsync(29_999)
      expect(result).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(1)
      expect(result).toHaveBeenCalledExactlyOnceWith({ done: false, value: { media: null } })
      await response
      await reader.return?.()
      expect(fetch).not.toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
    }
  })
}
