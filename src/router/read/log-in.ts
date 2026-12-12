// What the reading page offers for a chapter its platform did not open, as a rule of its inputs alone, so a test reads
// each state from them.

import type { ChapterAnswer } from '../../sources/reading/pages'

/**
 * What a chapter's line offers:
 *
 * - `log-in`: Log in to {name}, the platform's own log in in a window, where stub logs in to the platform and no read on
 *   the viewer's own session found them logged in there;
 * - `unlock`: Read on {name}, the chapter's own page in that window, once a read on the session found them logged in
 *   and the platform still did not open it, while the platform is connected here (`connected`): an answer from before a
 *   sign out offers the log in;
 * - `link`: Read on {name}, a link to the chapter's page in a new tab: on a platform stub logs in to none, for a chapter
 *   the platform answered is not there, and, for the rest of the visit, after a log in whose window ended logged in
 *   while the read right after it still did not find the viewer logged in (`unheld`), so the page never loops through
 *   log ins.
 */
export type Offer = 'log-in' | 'unlock' | 'link'

/** A read's answer, or the page's own word for one it has none of (`refused`, `failed`). */
type Answered = ChapterAnswer | { kind: 'refused' | 'failed' }

export const offerOf = (answer: Answered, { logsIn, connected, unheld }: { logsIn: boolean, connected: boolean, unheld: boolean }): Offer =>
  !logsIn || answer.kind !== 'not-opened' ? 'link'
    : answer.signedIn && connected ? 'unlock'
    : unheld ? 'link'
    : 'log-in'

/**
 * Whether a log in whose window ended logged in did not hold, by the chapter's read on the session right after it: still
 * not opened, and the page did not say the viewer is logged in.
 */
export const didNotHold = (answer: Answered): boolean => answer.kind === 'not-opened' && answer.signedIn !== true
