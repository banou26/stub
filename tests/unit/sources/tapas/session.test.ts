// Tapas's session hosts and its two windows (src/sources/tapas/session.ts), their checks read the way a window reads,
// over the pages recorded signed out and pages made logged in from them (./made-pages.ts): no test reaches the site.
import { parseHTML } from 'linkedom'
import { expect, test, vi } from 'vite-plus/test'

import type { AuthStepContext } from '@banou/fkn-3p-auth'
import type { Frame } from '@fkn/lib'

import {
  createTapasLoginAdapter,
  createTapasUnlockAdapter,
  GUEST_MARKER,
  TAPAS_DOMAINS,
  TAPAS_ORIGIN,
  TAPAS_REASON,
  TAPAS_SESSION_URL,
  TAPAS_SIGN_OUT_DOMAINS,
  TAPAS_WINDOW_DOMAINS,
  tapasLoggedIn,
  tapasUnlocked,
} from '../../../../src/sources/tapas/session'
import { EPISODE_0_PAGE, EPISODE_4_PAGE, loggedIn } from './made-pages'

const EPISODE_0 = 'en.solo_leveling_comic-2095753'
const EPISODE_4 = 'en.solo_leveling_comic-2099909'

/** A window showing `page`: each locator read answers from it, and every read made is recorded. */
const windowOn = (page: string) => {
  const { document } = parseHTML(page)
  const reads: string[] = []
  const evaluate = vi.fn(async () => true)
  const locator = (selector: string) => new Proxy({}, {
    get: (_, method) => {
      reads.push(String(method))
      if (method === 'exists') return async () => document.querySelector(selector) !== null
      if (method === 'count') return async () => document.querySelectorAll(selector).length
      return () => { throw new Error(`${String(method)} is no free read`) }
    },
  })
  return { frame: { locator, evaluate } as unknown as Frame, reads, evaluate }
}

const ctx = { origin: '' } as AuthStepContext

const LOGGED_IN_4 = loggedIn(EPISODE_4_PAGE)
const UNLOCKED_0 = loggedIn(EPISODE_0_PAGE, { rental: true })

test('the hosts: the session frame on tapas.io alone, both windows on tapas.io, Facebook and Google, a sign out on tapas.io', () => {
  expect([TAPAS_ORIGIN, TAPAS_SESSION_URL]).toEqual(['https://tapas.io', 'https://tapas.io/'])
  expect(TAPAS_DOMAINS).toEqual(['tapas.io'])
  expect(TAPAS_WINDOW_DOMAINS).toEqual(['tapas.io', 'www.facebook.com', 'accounts.google.com'])
  expect(TAPAS_SIGN_OUT_DOMAINS).toEqual(['tapas.io'])
})

// @fkn/lib refuses a reason over 100 characters, and that refusal fails the attach itself
test('the words on FKN\'s card fit in its 100 characters', () => {
  expect(TAPAS_REASON).toBe('Read the Tapas chapters your account can open, with your own tapas.io session')
  expect(TAPAS_REASON.length).toBeLessThanOrEqual(100)
})

test('the log in opens where the page\'s own Log in leads, and the unlock on the episode\'s page, for an id whose slug had dashes', () => {
  expect(createTapasLoginAdapter(EPISODE_4).entryUrl).toBe('https://tapas.io/account/signin?from=https://tapas.io/episode/2099909')
  expect(createTapasUnlockAdapter(EPISODE_4).entryUrl).toBe('https://tapas.io/episode/2099909')
  expect(createTapasLoginAdapter('en.villains_are_destined_to_die-1937606').entryUrl).toBe('https://tapas.io/account/signin?from=https://tapas.io/episode/1937606')
  expect(createTapasUnlockAdapter('en.villains_are_destined_to_die-1937606').entryUrl).toBe('https://tapas.io/episode/1937606')
  for (const id of ['', 'en.solo_leveling_comic', 'en.solo-leveling-comic-2099909', `${EPISODE_4}:extra`]) {
    expect(() => createTapasLoginAdapter(id), id).toThrow('Tapas has no episode')
    expect(() => createTapasUnlockAdapter(id), id).toThrow('Tapas has no episode')
  }
})

test('each window asks no permission, so no card, and runs no step of its own: only its check', () => {
  for (const adapter of [createTapasLoginAdapter(EPISODE_4), createTapasUnlockAdapter(EPISODE_4)]) {
    expect(Object.keys(adapter).sort(), adapter.id).toEqual(['domains', 'entryUrl', 'id', 'isSignedIn', 'readTimeoutMs'])
    expect(adapter.permissions, adapter.id).toBeUndefined()
    expect(adapter.domains, adapter.id).toEqual(TAPAS_WINDOW_DOMAINS)
    expect(adapter.domains, `${adapter.id}: its own copy`).not.toBe(TAPAS_WINDOW_DOMAINS)
    expect(adapter.readTimeoutMs, `${adapter.id}: above the extension's 5 s bridge timeout`).toBe(8_000)
  }
  expect([createTapasLoginAdapter(EPISODE_4).id, createTapasUnlockAdapter(EPISODE_4).id]).toEqual(['tapas-login', 'tapas-unlock'])
  const given = createTapasLoginAdapter(EPISODE_4, { cookies: 'persistent', pollMs: 500, readTimeoutMs: 3_000 })
  expect([given.cookies, given.pollMs, given.readTimeoutMs]).toEqual(['persistent', 500, 3_000])
  expect(createTapasUnlockAdapter(EPISODE_4, { cookies: 'persistent' }).cookies).toBe('persistent')
})

test('the log in window ends on a logged in page naming the episode, filtered or not, and on no page signed out', async () => {
  const logIns = (page: string) => windowOn(page).frame.locator(GUEST_MARKER).count()
  expect(await Promise.all([EPISODE_0_PAGE, EPISODE_4_PAGE].map(logIns)), 'recorded signed out: the header\'s two Log in').toEqual([2, 2])
  expect(await Promise.all([loggedIn(EPISODE_0_PAGE), LOGGED_IN_4].map(logIns)), 'made logged in: none').toEqual([0, 0])
  for (const [why, page, id, ended] of [
    ['Episode 0 as recorded, signed out', EPISODE_0_PAGE, EPISODE_0, false],
    ['Episode 4 as recorded, signed out and filtered', EPISODE_4_PAGE, EPISODE_4, false],
    ['Episode 4 logged in, still filtered', LOGGED_IN_4, EPISODE_4, true],
    ['Episode 0 logged in', loggedIn(EPISODE_0_PAGE), EPISODE_0, true],
    ['Episode 0 logged in, for Episode 4', loggedIn(EPISODE_0_PAGE), EPISODE_4, false],
    ['Episode 4 logged in, for Episode 0', LOGGED_IN_4, EPISODE_0, false],
  ] as const) {
    const { frame, reads, evaluate } = windowOn(page)
    expect(await createTapasLoginAdapter(id).isSignedIn(frame, ctx), why).toBe(ended)
    expect(await tapasLoggedIn(frame, id.split('-').at(-1)!), why).toBe(ended)
    expect(new Set(reads), `${why}: free reads only`).toEqual(new Set(['exists']))
    expect(evaluate, why).not.toHaveBeenCalled()
  }
})

test('the unlock window ends on the episode\'s page with its pictures, and on no page filtered or naming another', async () => {
  for (const [why, page, id, ended] of [
    ['Episode 4 logged in, filtered', LOGGED_IN_4, EPISODE_4, false],
    ['Episode 4 as recorded, filtered', EPISODE_4_PAGE, EPISODE_4, false],
    ['Episode 0 unlocked, its pictures', UNLOCKED_0, EPISODE_0, true],
    ['Episode 0 unlocked, for Episode 4', UNLOCKED_0, EPISODE_4, false],
    ['Episode 0 unlocked, its pictures gone', UNLOCKED_0.replaceAll('content__img', 'content__gone'), EPISODE_0, false],
  ] as const) {
    const { frame, reads, evaluate } = windowOn(page)
    expect(await createTapasUnlockAdapter(id).isSignedIn(frame, ctx), why).toBe(ended)
    expect(await tapasUnlocked(frame, id.split('-').at(-1)!), why).toBe(ended)
    expect(new Set(reads), `${why}: free reads only`).toEqual(new Set(['exists']))
    expect(evaluate, why).not.toHaveBeenCalled()
  }
})
