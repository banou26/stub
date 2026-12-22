// Whether the viewer is signed in to Crunchyroll, asked of crunchyroll.com without loading any of its
// pages. Free of runtime @fkn/lib imports (only types, @banou/fkn-3p-auth, ./session.ts and
// i18n/said.ts), so a test drives it over a fake frame.

import type { FknClient } from '@banou/fkn-3p-auth'
import type { AttachFrameOptions, Frame } from '@fkn/lib'
import type { SiteState } from '../../tracking/site-status'
import type { FknBackend } from '../../utils/fkn-backend'

import { verifyHiddenSession } from '@banou/fkn-3p-auth'

import { forPage, saidError } from '../../i18n/said'
import { CRUNCHYROLL_BASE_URL, CRUNCHYROLL_SESSION_URL, CRUNCHYROLL_SSO_CLIENT_ID } from './session'

/**
 * The first call crunchyroll.com's own app makes for a signed-in session: the `etp_rt_cookie` grant,
 * which carries the HttpOnly `etp_rt` cookie the sign-in set. Signed out it answers 400 naming that
 * cookie as missing (measured 2026-10-07). The signed-in answer, a 200 with a token, is unmeasured.
 */
export const TOKEN_URL = `${CRUNCHYROLL_BASE_URL}/auth/v1/token`

export type TokenRequest = { url: string, authorization: string, deviceType: string }

/** What the token call answered, with any token taken out: it never leaves the page that asked. */
export type TokenAnswer = { status: number, body: unknown, hasPlan?: boolean }

/** What a granted token call answers, for code that runs in the page that asked. */
export type TokenGrant = { access_token: string, account_id: string }

export const TOKEN_REQUEST: TokenRequest = {
  url: TOKEN_URL,
  authorization: `Basic ${btoa(`${CRUNCHYROLL_SSO_CLIENT_ID}:`)}`,
  deviceType: 'stub on FKN',
}

export type PageFetch = (input: string, init: RequestInit) => Promise<Pick<Response, 'status' | 'ok' | 'json'>>

/**
 * Self-contained, since `evaluate` runs it in a page at www.crunchyroll.com on that page's `fetch`. It
 * reuses the device id the site keeps in a cookie when the page can read one, so a check is no new device.
 * The cookie is read only in a page at the site's origin: with the extension this runs in stub's page,
 * whose cookies are stub's. The url ends in `_=<nonce>`, so no cache keyed on the request (the FKN
 * relay's is) answers a check with an earlier one; the site ignores it (measured signed out 2026-10-07).
 *
 * `withToken` runs in the same page once a token is granted, and its answer comes back as `read`: the
 * token never does.
 */
export const askForToken = async <Read = never>(
  { url, authorization, deviceType }: TokenRequest,
  send: PageFetch = fetch,
  withToken?: (grant: TokenGrant) => Promise<Read>,
): Promise<TokenAnswer & { read?: Read }> => {
  const siteCookie = globalThis.location?.origin === new URL(url).origin ? globalThis.document?.cookie ?? '' : ''
  const deviceId = /(?:^|;\s*)device_id=([^;]+)/.exec(siteCookie)?.[1] ?? crypto.randomUUID()
  const response = await send(`${url}?_=${crypto.randomUUID()}`, {
    method: 'POST',
    credentials: 'include',
    headers: { authorization, 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'etp_rt_cookie', device_id: deviceId, device_type: deviceType }).toString(),
  })
  const body: unknown = await response.json().catch(() => null)
  if (!response.ok) return { status: response.status, body }
  const grant = body as TokenGrant
  const answer: TokenAnswer = { status: response.status, body: null }
  // Advisory only. The service still decides playback. Read the account's details here so
  // neither the grant nor the list of benefits has to cross the frame boundary.
  if (typeof grant?.account_id === 'string' && grant.account_id && typeof grant.access_token === 'string') {
    try {
      const parts = grant.access_token.split('.')
      if (parts.length === 3 && parts.every(Boolean)) {
        const payload = parts[1]!.replaceAll('-', '+').replaceAll('_', '/')
        const claims = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(payload), c => c.charCodeAt(0))))
        const benefits: unknown = claims?.benefits
        const sameAccount = claims?.account_id === grant.account_id
        if ((sameAccount || claims?.account_id === undefined) && Array.isArray(benefits) && benefits.every(item => typeof item === 'string')) {
          answer.hasPlan = benefits.includes('cr_premium')
        } else if (benefits === undefined && sameAccount) {
          answer.hasPlan = false
        }
      }
    } catch { /* Unrecognized replies leave the source order unchanged. */ }
  }
  return withToken ? { ...answer, read: await withToken(grant) } : answer
}

/** Crunchyroll answering `status` where stub expected another, in the viewer's words. */
export const answeredError = (status: number) =>
  saidError(forPage.formatMessage({ id: 'Crunchyroll answered {status}', defaultMessage: 'Crunchyroll answered {status}' }, { status }), `Crunchyroll answered ${status}`)

const missesRefreshCookie = (body: unknown) =>
  ((body as { context?: { code?: unknown, field?: unknown }[] } | null)?.context ?? [])
    .some(entry => entry.field === 'etp_rt' && entry.code === 'auth.obtain_access_token.missing_required_field')

/** A 200 is a session, the measured 400 is none, and anything else is no answer. */
export const crunchyrollSignInState = ({ status, body }: TokenAnswer): SiteState => {
  if (status === 200) return 'signed-in'
  if (status === 400 && missesRefreshCookie(body)) return 'signed-out'
  throw answeredError(status)
}

/** A logged-in account without a subscription still works for tracking. */
const playbackState = (answer: TokenAnswer) =>
  answer.status === 200 && answer.hasPlan === false ? 'no-plan' : crunchyrollSignInState(answer)

type Attach = (options: Pick<AttachFrameOptions, 'iframe' | 'blank' | 'cookies' | 'permissions'>) => Promise<Pick<Frame, 'evaluate'>>

export type CheckDeps = {
  attach: Attach
  mount: () => { iframe: HTMLIFrameElement, remove: () => void }
  /** @fkn/lib's `fetch`, which with `credentials: 'include'` rides the browser's own session on the extension. */
  fetch: PageFetch
  /** Held after a granted token, which may set a new `etp_rt`, so the jar commits it before the frame goes. */
  settle?: () => Promise<void>
}

export const EVALUATION_REASON = 'Check whether you are signed in to crunchyroll.com'

/**
 * Asks Crunchyroll whether the backend's session for it is signed in. On the cloud the call runs in an
 * empty page FKN presents at www.crunchyroll.com, on the cloud jar, bounded by a 30 s overall deadline
 * covering attach, evaluate and settle; with the extension it goes out on the browser's own session.
 * Rejects when the answer says neither.
 */
export const checkCrunchyroll = async (
  backend: FknBackend,
  { attach, mount, fetch, settle }: CheckDeps,
): Promise<SiteState | 'no-plan'> => {
  if (backend === 'extension') return playbackState(await askForToken(TOKEN_REQUEST, fetch))
  const answer = await verifyHiddenSession({
    client: {
      attachFrame: attach as FknClient['attachFrame'],
      isLocatorInvalid: () => false,
      isLocatorUnsupported: () => false,
      isPermissionDenied: () => false,
    },
    url: CRUNCHYROLL_SESSION_URL,
    cookies: 'persistent',
    permissions: [{ category: 'evaluation', reason: EVALUATION_REASON }],
    probe: frame => frame.evaluate(askForToken, TOKEN_REQUEST),
    shouldSettle: result => result.status === 200,
    ...(settle ? { settle: () => settle() } : { postProbeSettleMs: 2_000 }),
    mountHiddenFrame: () => mount(),
  })
  return playbackState(answer)
}
