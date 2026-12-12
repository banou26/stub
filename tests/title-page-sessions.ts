// Refusing network traffic alone can give a tracker a load error instead of a signed-out
// answer. Let the expired-login test see the loading row before all three sites answer.
import type { SessionResponse } from '../src/sources/anilist/session-page'
import type { MalWhoAmI } from '../src/sources/mal/session-page'
import type { TraktPageAnswer } from '../src/sources/trakt/session-page'
import type { SessionFrames, SessionFramesOptions, SessionSite } from '../src/tracking/session-frames'

import { createSessionFrames as ordinaryFrames } from '../src/tracking/session-frames'

export type ExpiredTrackers = {
  expiredTrackers: { asked: Set<string>, answer: PromiseWithResolvers<void> }
}

const signedOut = {
  anilist: {
    graphql: async (): Promise<SessionResponse> => ({
      status: 401, body: null, rateLimit: { limit: null, remaining: null, reset: null, retryAfter: null },
    }),
  },
  mal: {
    whoami: async (): Promise<MalWhoAmI> => ({
      kind: 'whoami', status: 200, url: 'https://myanimelist.net/about.php', page: true, user: null, token: false, blocked: false, retryAfter: null,
    }),
  },
  trakt: { whoami: async (): Promise<TraktPageAnswer> => ({ kind: 'signed-out' }) },
}

export const createSessionFrames = <Api>(sites: readonly SessionSite[], options: SessionFramesOptions<Api>): SessionFrames<Api> => {
  const spec = (window as Window & Partial<ExpiredTrackers>).expiredTrackers
  const frames = ordinaryFrames(sites, options)
  if (!spec) return frames
  return {
    ...frames,
    use: async (site, call) => {
      if (site !== 'anilist' && site !== 'mal' && site !== 'trakt') throw new TypeError(`unexpected tracker: ${site}`)
      spec.asked.add(site)
      await spec.answer.promise
      return await call(signedOut[site] as Api)
    },
  }
}
