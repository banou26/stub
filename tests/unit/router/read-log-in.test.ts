// What the reading page offers for a chapter its platform did not open (src/router/read/log-in.ts), each state from its
// inputs alone: the read's answer, whether stub logs in to the platform, whether it is connected here, and whether a log
// in this visit did not hold.
import { expect, test } from 'vite-plus/test'

import type { ChapterAnswer } from '../../../src/sources/reading/pages'

import { didNotHold, offerOf } from '../../../src/router/read/log-in'

const NOT_OPENED = { kind: 'not-opened' } as const
const PICTURES: ChapterAnswer = { kind: 'pictures', pictures: [{ url: 'https://us-a.tapas.io/pc/a.jpg', width: 940, height: 1881 }] }
const TAPAS = { logsIn: true, connected: true, unheld: false }

test('not opened, with no read on the session that found the viewer logged in, offers Log in', () => {
  expect(offerOf(NOT_OPENED, TAPAS), 'not connected: no read on the session').toBe('log-in')
  expect(offerOf({ ...NOT_OPENED, signedIn: false }, TAPAS), 'the session read logged out, or logged out since').toBe('log-in')
  expect(offerOf({ ...NOT_OPENED, previous: 'tapas:en.x-1', next: 'tapas:en.x-3' }, TAPAS), 'its neighbours named').toBe('log-in')
})

test('not opened on a session that is logged in offers the chapter\'s own page in the window, a log in that did not hold or not', () => {
  expect(offerOf({ ...NOT_OPENED, signedIn: true }, TAPAS)).toBe('unlock')
  expect(offerOf({ ...NOT_OPENED, signedIn: true }, { ...TAPAS, unheld: true })).toBe('unlock')
})

test('a logged in answer while the platform is not connected here, one kept from before a sign out, offers Log in, never the window on the chapter\'s page', () => {
  expect(offerOf({ ...NOT_OPENED, signedIn: true }, { ...TAPAS, connected: false })).toBe('log-in')
  expect(offerOf({ ...NOT_OPENED, signedIn: true }, { ...TAPAS, connected: false, unheld: true }), 'after a log in that did not hold').toBe('link')
})

test('after a log in that did not hold, the link alone, for the rest of the visit, so no log in loops', () => {
  expect(offerOf(NOT_OPENED, { ...TAPAS, unheld: true })).toBe('link')
  expect(offerOf({ ...NOT_OPENED, signedIn: false }, { ...TAPAS, unheld: true })).toBe('link')
})

test('a platform stub logs in to none, and a chapter that is not there or not read at all, keep the link', () => {
  expect(offerOf(NOT_OPENED, { logsIn: false, connected: false, unheld: false }), 'WEBTOON').toBe('link')
  expect(offerOf({ ...NOT_OPENED, signedIn: true }, { logsIn: false, connected: false, unheld: false })).toBe('link')
  expect(offerOf({ kind: 'gone' }, TAPAS), 'gone: a log in would not bring it').toBe('link')
  expect(offerOf({ kind: 'refused' }, TAPAS)).toBe('link')
})

test('a log in ended logged in did not hold when the read after it is still not opened and did not find the viewer logged in', () => {
  expect(didNotHold({ ...NOT_OPENED, signedIn: false })).toBe(true)
  expect(didNotHold(NOT_OPENED), 'said nothing, as a redirect').toBe(true)
  expect(didNotHold({ ...NOT_OPENED, signedIn: true }), 'logged in, the episode still locked').toBe(false)
  expect(didNotHold(PICTURES), 'opened').toBe(false)
  expect(didNotHold({ kind: 'gone' })).toBe(false)
  expect(didNotHold({ kind: 'failed' }), 'no answer yet: the next read decides').toBe(false)
})
