import type { MalPageAnswer, MalWhoAmI } from '../sources/mal/session-page'
import type { SimklReply } from '../sources/simkl/session-page'
import type { TraktPageAnswer } from '../sources/trakt/session-page'
import type { AccountTracker } from './account-trackers'
import type { TokenAnswer } from '../sources/crunchyroll/sign-in-check'
import type { SiteState } from './site-status'

import { viewerStateOf } from '../sources/anilist/session'
import { playbackState } from '../sources/crunchyroll/sign-in-check'
import { endedSignedOut } from '../sources/mal/page-text'

/** Only a definite answer about the viewer can authorize saving or retire a local session. */
export const calendarViewer = (site: AccountTracker, method: string | undefined, response: unknown): SiteState | 'no-plan' | undefined => {
  if (site === 'cr') {
    if (method === 'whoami') return response === 'signed-in' || response === 'signed-out' || response === 'no-plan' ? response : undefined
    if (method !== 'watched' && method !== 'save') return
    try { return playbackState(response as TokenAnswer) } catch { return }
  }
  if (site === 'anilist') return method === 'graphql' ? viewerStateOf(response) : undefined
  if (!response || typeof response !== 'object') return
  if (site === 'mal') {
    const reply = response as MalWhoAmI | MalPageAnswer
    if (method === 'list' && reply.kind === 'answer' && typeof reply.url === 'string' && endedSignedOut(reply.url)) return 'signed-out'
    if (method !== 'whoami' || reply.kind !== 'whoami' || reply.status !== 200 || reply.blocked !== false || reply.page !== true) return
    if (reply.user === null) return 'signed-out'
    if (typeof reply.user === 'string' && reply.user.trim()) return 'signed-in'
    return
  }
  if (site === 'simkl') {
    const reply = response as SimklReply<string>
    if (reply.kind === 'signed-out') return 'signed-out'
    if (method === 'whoami' && reply.kind === 'data' && typeof reply.data === 'string' && /^[1-9]\d*$/.test(reply.data) && Number.isSafeInteger(Number(reply.data))) return 'signed-in'
    return
  }
  const reply = response as TraktPageAnswer<string>
  if (reply.kind === 'signed-out' || (reply.kind === 'answer' && reply.status === 401)) return 'signed-out'
  if (method === 'whoami' && reply.kind === 'answer' && reply.status === 200 && typeof reply.body === 'string' && reply.body.trim()) return 'signed-in'
}
