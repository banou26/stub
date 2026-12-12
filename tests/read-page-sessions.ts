// Stands in for src/tracking/session-frames.ts in tests/read-page.spec.ts's build: tapas.io's page, where stub's reader
// reads a Tapas episode on the viewer's own session, runs stub's own page function (src/sources/tapas/session-page.ts)
// over the spec's answers (./read-page-tapas.ts). Each time the page loads, on its first use after a reload, is counted
// in the page's `specTapasFrames`. No other site's page is reached.
import type { SessionFrames, SessionSite } from '../src/tracking/session-frames'

import { readEpisode } from '../src/sources/tapas/session-page'
import { sessionFetch } from './read-page-tapas'

const api = { episode: (request: { episode: string }) => readEpisode(request, sessionFetch) }

export const createSessionFrames = <Api>(_sites: readonly SessionSite[]): SessionFrames<Api> => {
  const watchers = new Map<string, Set<() => void>>()
  let loaded = false
  return {
    use: async (site, call) => {
      if (site !== 'tapas') throw new TypeError(`no page of ${site} in this spec`)
      if (!loaded) {
        loaded = true
        const spec = globalThis as { specTapasFrames?: number }
        spec.specTapasFrames = (spec.specTapasFrames ?? 0) + 1
      }
      return await call(api as Api)
    },
    ifAttached: async () => undefined,
    reload: site => {
      if (site === 'tapas') loaded = false
      for (const listener of watchers.get(site) ?? []) listener()
    },
    reattach: site => { if (site === 'tapas') loaded = false },
    watch: (site, listener) => {
      const listeners = watchers.get(site) ?? new Set()
      watchers.set(site, listeners.add(listener))
      return () => { listeners.delete(listener) }
    },
  }
}
