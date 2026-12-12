// A chapter read on the viewer's own session in the worker (src/worker/reading-sessions.ts): through the page the main
// thread holds on the platform's site, faked here as the worker's way to it (src/worker/site-sessions.ts), answering
// with what the page script hands back of a page made logged in (../sources/tapas/made-pages.ts).
import { expect, test, vi } from 'vite-plus/test'

import type { SiteSessionResult } from '../../../src/tracking/site-session'
import type { EpisodeAnswer, EpisodeRequest } from '../../../src/sources/tapas/session-page'

import { readEpisode } from '../../../src/sources/tapas/session-page'
import { EPISODE_4_PAGE, loggedIn } from '../sources/tapas/made-pages'

const { calls } = vi.hoisted(() => ({ calls: [] as { site: string, method: string, arg: unknown }[] }))
const answers = vi.hoisted(() => ({ next: { kind: 'not-connected' } as SiteSessionResult<unknown> }))
vi.mock('../../../src/worker/site-sessions', () => ({
  siteSession: (site: string) => ({
    call: async (method: string, arg: unknown) => {
      calls.push({ site, method, arg })
      return answers.next
    },
  }),
}))

const { READING_SESSIONS } = await import('../../../src/worker/reading-sessions')

const handed = async (page: string, episode = '2099909'): Promise<EpisodeAnswer> =>
  readEpisode({ episode } satisfies EpisodeRequest, async () => ({ type: 'basic', status: 200, text: async () => page }))

test('a Tapas episode is asked of tapas.io\'s page by its episode alone, and read as the signed out read is, saying the session is logged in', async () => {
  answers.next = { kind: 'response', response: await handed(loggedIn(EPISODE_4_PAGE)) }
  expect(await READING_SESSIONS.tapas!('en.solo_leveling_comic-2099909')).toEqual({
    kind: 'not-opened', previous: 'tapas:en.solo_leveling_comic-2099907', next: 'tapas:en.solo_leveling_comic-2099910', signedIn: true,
  })
  expect(calls.splice(0)).toEqual([{ site: 'tapas', method: 'episode', arg: { episode: '2099909' } }])
})

test('Tapas not connected on this device answers nothing, and a page that failed throws', async () => {
  answers.next = { kind: 'not-connected' }
  expect(await READING_SESSIONS.tapas!('en.solo_leveling_comic-2099909')).toBeUndefined()
  answers.next = { kind: 'response', response: { kind: 'answered', status: 503, page: '' } }
  await expect(READING_SESSIONS.tapas!('en.solo_leveling_comic-2099909')).rejects.toThrow('HTTP 503')
  expect(calls.splice(0)).toHaveLength(2)
})
