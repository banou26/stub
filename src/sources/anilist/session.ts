// Where stub keeps the viewer's anilist.co session open, and how it tells that someone signed in there.
// Import free apart from types, so tracking/site-sessions.ts wires these and a test pins them.

import type { Frame } from '@fkn/lib'
import type { AnilistBody } from './frontend'

export const ANILIST_ORIGIN = 'https://anilist.co'
export const ANILIST_DOMAINS = ['anilist.co']
export const ANILIST_LOGIN_URL = 'https://anilist.co/login'

/**
 * The page the hidden session frame holds. The site renders it server side, 1.8 KB with no app of its
 * own, where every other anilist.co page is the same 4.5 KB shell that boots the whole Vue app and its
 * own Viewer query (measured with curl, 2026-09-27). Its requests carry the session cookie as any
 * page's do, and the CSRF token it does not carry is read from the home page by the page script.
 */
export const ANILIST_SESSION_URL = 'https://anilist.co/terms'

/**
 * What anilist.co's nav draws for a signed-in viewer. On desktop widths `#nav` holds `.wrap` with
 * the avatar's `.user-wrap` when `auth` answers and `.wrap.guest` otherwise; on narrower widths
 * AniList swaps `#nav` out for `.mobile-nav`, which carries `.guest` only when `auth` is absent
 * (measured in main.c8cbb5a5.js and live 500x700 window, 2026-11-23).
 */
export const SIGNED_IN_MARKER = '#nav .user-wrap, .mobile-nav:not(.guest)'

/**
 * A failed title lookup can null every field, including Viewer. Only a clean
 * answer to Viewer alone or an explicit authentication refusal confirms sign-out.
 */
export const viewerStateOf = (response: unknown): 'signed-in' | 'signed-out' | undefined => {
  const reply = response as { status?: number, body?: AnilistBody<{ Viewer?: { id?: number } | null }> | null } | undefined
  const errors = reply?.body?.errors
  if (reply?.status === 401 || (Array.isArray(errors) && errors.some(error => error?.status === 401))) return 'signed-out'
  if (reply?.status !== 200 || (errors != null && (!Array.isArray(errors) || errors.length))) return
  const data = reply.body?.data
  if (data?.Viewer === null && Object.keys(data).length === 1) return 'signed-out'
  const id = data?.Viewer?.id
  if (id && Number.isSafeInteger(id) && id > 0) return 'signed-in'
}

/**
 * Whether the page in the sign-in window is signed in.
 *
 * The nav marker is a free read, so the poll costs nothing until it shows. It is not enough alone: the
 * nav draws from a copy of the viewer the site keeps in localStorage, which can outlive the session
 * until the site's own Viewer query fails. So once it shows, the site is asked for its Viewer through
 * the page script, the same code the session frame runs.
 */
export const anilistSignedIn = async (login: Frame, pageScript: string): Promise<boolean> =>
  await login.locator(SIGNED_IN_MARKER).exists()
  && await login.evaluate(pageScript, { kind: 'viewer' }) === true
