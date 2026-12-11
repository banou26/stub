// Stands in for src/tracking/session-frames.ts in tests/read-continue.spec.ts's build: anilist.co's page, which the AniList
// tracker reads the viewer's list through, answers here from the page's `specAniList`, a viewer reading the book to its
// `progress`, or listing nothing without one, each answer held while its `held` is true, so a spec says when the tracker
// settles. Every question is kept, in the order asked, in the page's `specAniListAsked`. No other site's page is reached.
import type { SessionFrames, SessionSite } from '../src/tracking/session-frames'

type Spec = { held?: boolean, progress?: number }

const spec = () => (globalThis as { specAniList?: Spec }).specAniList ?? {}

const VIEWER = { id: 1, name: 'Spec', mediaListOptions: { scoreFormat: 'POINT_10' } }

const graphql = async ({ query, variables }: { query: string, variables?: Record<string, unknown> }) => {
  ((globalThis as { specAniListAsked?: string[] }).specAniListAsked ??= []).push(query)
  while (spec().held) await new Promise(resolve => setTimeout(resolve, 50))
  const { progress } = spec()
  const entry = progress === undefined ? null : { id: 1, status: 'CURRENT', progress, progressVolumes: 0, scoreRaw: 0 }
  const media = { id: variables?.mediaId, type: 'MANGA', chapters: null, volumes: null, mediaListEntry: entry }
  return {
    status: 200,
    body: { data: query.includes('StubTracking') ? { Viewer: VIEWER, Media: media } : { Viewer: VIEWER } },
    rateLimit: { limit: null, remaining: null, reset: null, retryAfter: null },
  }
}

export const createSessionFrames = <Api>(_sites: readonly SessionSite[]): SessionFrames<Api> => {
  const watchers = new Map<string, Set<() => void>>()
  return {
    use: async (site, call) => {
      if (site !== 'anilist') throw new TypeError(`no page of ${site} in this spec`)
      return await call({ graphql } as Api)
    },
    ifAttached: async () => undefined,
    reload: site => { for (const listener of watchers.get(site) ?? []) listener() },
    reattach: () => {},
    watch: (site, listener) => {
      const listeners = watchers.get(site) ?? new Set()
      watchers.set(site, listeners.add(listener))
      return () => { listeners.delete(listener) }
    },
  }
}
