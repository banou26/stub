// The reads of a chapter on the viewer's own session, by platform, for src/sources/reading/pages.ts's `readChapter`:
// through the page the main thread holds on the platform's site (src/tracking/site-sessions.ts), which sends nothing
// while the viewer has not connected the site on this device.

import type { SessionReads } from '../sources/reading/pages'
import type { TapasPageApi } from '../sources/tapas/session-page'

import { sessionPages } from '../sources/tapas/pages'
import { siteSession } from './site-sessions'

const tapas = siteSession<TapasPageApi>('tapas')

const NOT_CONNECTED = Symbol('not connected')

/** Each platform's read on the viewer's own session, which answers nothing for a platform not connected here. */
export const READING_SESSIONS: SessionReads = {
  tapas: id => sessionPages(id, async request => {
    const answer = await tapas.call('episode', request)
    if (answer.kind === 'not-connected') throw NOT_CONNECTED
    return answer.response
  }).catch((error: unknown) => {
    if (error === NOT_CONNECTED) return undefined
    throw error
  }),
}
