// Refusing network traffic alone can give a tracker a load error instead of a signed-out
// answer. Let the expired-login test see the loading row before all four sites answer.
import type { SessionResponse } from '../src/sources/anilist/session-page'
import type { MalWhoAmI } from '../src/sources/mal/session-page'
import type { TraktPageAnswer } from '../src/sources/trakt/session-page'
import type { SessionFrames, SessionFramesOptions, SessionSite } from '../src/tracking/session-frames'

import { createSessionFrames as ordinaryFrames } from '../src/tracking/session-frames'
import { createSimklPage } from '../src/sources/simkl/session-page'

export type ExpiredTrackers = {
  expiredTrackers: { asked: Set<string>, answer: PromiseWithResolvers<void> }
}

export type SimklFixture = { simklFixture: { progress: number, edits: string[], reads: number } }

// The page API, parser, worker and tracking controls are real. Only the responses are made here.
const simulatedSimkl = (fixture: SimklFixture['simklFixture']) => createSimklPage({
  document,
  nonce: () => crypto.randomUUID(),
  fetch: async (path, init) => {
    const reply = (body: string, url = path) => {
      const response = new Response(body)
      Object.defineProperty(response, 'url', { value: 'https://simkl.com' + url })
      return response
    }
    if (path.startsWith('/my/') && init.method === 'HEAD') return reply('', '/456/')
    const form = new URLSearchParams(init.body as string)
    if (form.get('action') === 'discover' && JSON.parse(form.get('state')!).section === 'list') {
      fixture.reads++
      if (!path.startsWith('/ajax/full/anime.php?')) return reply(`<main style="--count-after-filter-results:'0'"></main>`)
      return reply(`<main style="--count-after-filter-results:'1'">
        <a class="SimklItem rating-empty list-watching" href="/anime/40002/spec-rated" data-id="40002"
          style="--title:'Simkl Example';--episodes-total-count:'26';--episodes-watched-count:'${fixture.progress}';--last-episode-watched:'${fixture.progress}'"></a>
      </main>`)
    }
    if (path.startsWith('/ajax/full/anime.php?') && form.get('action') === 'discover') {
      fixture.reads++
      return reply(`<a class="SimklItem rating-empty list-watching" href="/anime/40002/spec-rated" data-id="40002"
        style="--episodes-total-count:'26';--episodes-watched-count:'${fixture.progress}';--last-episode-watched:'${fixture.progress}'"></a>`)
    }
    if (path.startsWith('/ajax/full/my_list.php?') && form.get('action') === 'lastSeenSave') {
      fixture.edits.push(form.toString())
      fixture.progress = Number(form.get('format')?.slice(3))
      return reply(JSON.stringify({ ans: '', lastSeen: fixture.progress + '/26' }))
    }
    throw new Error('unexpected list request')
  },
})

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
  simkl: { whoami: async () => ({ kind: 'signed-out' }) },
  trakt: { whoami: async (): Promise<TraktPageAnswer> => ({ kind: 'signed-out' }) },
}

export const createSessionFrames = <Api>(sites: readonly SessionSite[], options: SessionFramesOptions<Api>): SessionFrames<Api> => {
  const spec = (window as Window & Partial<ExpiredTrackers>).expiredTrackers
  const frames = ordinaryFrames(sites, options)
  const fixture = (window as Window & Partial<SimklFixture>).simklFixture
  if (fixture) {
    const simkl = simulatedSimkl(fixture)
    return { ...frames, use: async (site, call, options) =>
      site === 'simkl' ? await call(simkl as Api) : await frames.use(site, call, options) }
  }
  if (!spec) return frames
  return {
    ...frames,
    use: async (site, call) => {
      if (site !== 'anilist' && site !== 'mal' && site !== 'simkl' && site !== 'trakt') throw new TypeError(`unexpected tracker: ${site}`)
      spec.asked.add(site)
      await spec.answer.promise
      return await call(signedOut[site] as Api)
    },
  }
}
