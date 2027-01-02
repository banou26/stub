// Stub's code inside anilist.co's own page, where the viewer's session cookie rides along with every
// request the page makes. It is built into one self-contained function (scripts/page-script.ts) and
// installed with `frame.evaluate`, once per document, by the session frame (tracking/session-frames.ts).
// It imports nothing that needs the app: the shared install of tracking/page-install.ts (osra and the
// port protocol), the token reader of ./frontend.ts, which imports nothing at runtime, and i18n/said.ts.
//
// It asks the way the site's own client does, measured in anilist.co's bundle (main.1dc97617.js,
// 2026-09-27): `new GraphQLClient("/graphql", { credentials: "include" })` with the headers
// `{ schema: "default", "x-csrf-token": window.al_token }`, and on a lost token the site fetches "/"
// and reads `window.al_token = "..."` out of it again.

import type { ServeArg } from '../../tracking/session-frames'

import { forPage, saidError } from '../../i18n/said'
import { installSessionServer, randomNonce } from '../../tracking/page-install'
import { extractAlToken, isGateRejection, type AnilistBody } from './frontend'
import { viewerStateOf } from './session'

/**
 * AniList's rate headers, each null when the response did not carry it. `reset` is a unix time in
 * seconds and `retryAfter` a count of seconds, as AniList sends them.
 */
export type SessionRateLimit = { limit: number | null, remaining: number | null, reset: number | null, retryAfter: number | null }

export type SessionRequest = {
  query: string
  variables?: Record<string, unknown>
  /** Guarded writes belong only to the session that answered the preceding check. */
  noRetry?: boolean
}

/** A GraphQL answer as the page received it: AniList reports errors in the body, often beside a 200. */
export type SessionResponse = { status: number, body: AnilistBody | null, rateLimit: SessionRateLimit }

/** What the page serves over its port. */
export type SessionPageApi = { graphql: (request: SessionRequest) => Promise<SessionResponse> }

/** What `run` takes: serve the session over the port the app posts next, or answer whether anyone is signed in. */
export type SessionPageArg = ServeArg | { kind: 'viewer' }

type PageFetch = (input: string, init?: RequestInit) => Promise<Response>

const headerNumber = (headers: Headers, name: string) => {
  const value = headers.get(name)
  const number = value == null || value === '' ? NaN : Number(value)
  return Number.isFinite(number) ? number : null
}

const rateLimitOf = (headers: Headers): SessionRateLimit => ({
  limit: headerNumber(headers, 'x-ratelimit-limit'),
  remaining: headerNumber(headers, 'x-ratelimit-remaining'),
  reset: headerNumber(headers, 'x-ratelimit-reset'),
  retryAfter: headerNumber(headers, 'retry-after'),
})

const parse = (text: string): AnilistBody | null => {
  try { return JSON.parse(text) as AnilistBody } catch { return null }
}

/**
 * The page's GraphQL over the site's own endpoint.
 *
 * Every request opens with a GraphQL comment carrying a fresh nonce, so no cache keyed on the body
 * (the FKN relay's is) can answer a read with an earlier one. A 403 from the CSRF gate is answered
 * once with a token read afresh from the site's home page, which is what the site does itself.
 */
export const createPageApi = (
  { fetch, pageToken, nonce }: { fetch: PageFetch, pageToken: () => string | undefined, nonce: () => string }
): SessionPageApi => {
  let token: Promise<string | undefined> | undefined

  // the home page renders the token for the session the cookie names; the nonce keeps a cache from
  // handing back one rendered for somebody else's
  const tokenFromHome = async () => {
    const response = await fetch(`/?_=${nonce()}`, { credentials: 'include', headers: { accept: 'text/html' } })
    return extractAlToken(await response.text())
  }

  const csrf = (fresh: boolean) => {
    if (fresh || !token) {
      const inPage = fresh ? undefined : pageToken()
      const asked = inPage ? Promise.resolve(inPage) : tokenFromHome()
      token = asked
      // a lookup that failed or found no token is not kept, or the page would never ask again
      const forget = () => { if (token === asked) token = undefined }
      asked.then(found => { if (!found) forget() }, forget)
    }
    return token
  }

  const graphql = async ({ query, variables, noRetry }: SessionRequest): Promise<SessionResponse> => {
    for (let attempt = 0; ; attempt++) {
      const current = await csrf(attempt > 0)
      if (!current) throw saidError(forPage.formatMessage({ id: 'anilist.co served no CSRF token to this page', defaultMessage: 'anilist.co served no CSRF token to this page' }))
      const response = await fetch('/graphql', {
        method: 'POST',
        credentials: 'include',
        headers: {
          accept: 'application/json',
          'content-type': 'application/json',
          schema: 'default',
          'x-csrf-token': current,
        },
        body: JSON.stringify({ query: `# stub ${nonce()}\n${query}`, variables: variables ?? {} }),
      })
      const body = parse(await response.text())
      if (!noRetry && attempt === 0 && isGateRejection(response.status, body ?? undefined)) continue
      return { status: response.status, body, rateLimit: rateLimitOf(response.headers) }
    }
  }

  return { graphql }
}

/** Whether the page's session has a viewer, asked of the site itself. */
export const hasViewer = async (api: SessionPageApi): Promise<boolean> =>
  viewerStateOf(await api.graphql({ query: 'query { Viewer { id } }' })) === 'signed-in'

const plausibleToken = (value: unknown) =>
  typeof value === 'string' && /^[A-Za-z0-9]{20,}$/.test(value) ? value : undefined

/**
 * The page script's entry: what `frame.evaluate` calls, in the site's own realm, with its arg.
 */
export const run = (arg: SessionPageArg): Promise<boolean> | 'installed' | 'reinstalled' => {
  const page = globalThis as typeof globalThis & { al_token?: unknown } & Record<symbol, unknown>
  const api = createPageApi({
    fetch: (input, init) => page.fetch(input, init),
    pageToken: () => plausibleToken(page.al_token),
    nonce: randomNonce,
  })
  return arg.kind === 'viewer' ? hasViewer(api) : installSessionServer(arg, page, api)
}
