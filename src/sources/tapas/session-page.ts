// Stub's code reading a Tapas episode's page on the viewer's own tapas.io session: in the session frame, an empty page
// FKN presents at https://tapas.io/, where it is built into one self-contained function (scripts/page-script.ts) and
// installed with `frame.evaluate` by the session frame (tracking/session-frames.ts); or in stub's own page on
// @fkn/lib's `fetch`, which with the FKN extension rides the browser's own cookies. It imports nothing that needs the
// app: the shared install (tracking/page-install.ts), ./address.ts and ./page-parts.ts.
//
// A logged in page carries the account's own details beside `isSignedIn` in its settings block (`email`, `userId`), so
// what leaves this code is only the status, the page cut to what the reader reads, and that one yes or no.

import type { ServeArg } from '../../tracking/session-frames'

import { installSessionServer, randomNonce } from '../../tracking/page-install'
import { isRedirect } from '../reading/chapter-page'
import { originUrl } from './address'
import { cut } from './page-parts'

/** An episode to read, by Tapas's own id for it: `2099909`. */
export type EpisodeRequest = { episode: string }

/**
 * What a read of an episode's page on the session hands back, and all that leaves the page:
 *
 * - `redirect`: Tapas answered with a redirect, never followed;
 * - `answered`: the answer's status, the page cut to what ./pages.ts reads (./page-parts.ts's `cut`), and `signedIn`,
 *   whether the page's own settings say the session is logged in to Tapas, where they say it.
 */
export type EpisodeAnswer =
  | { kind: 'redirect' }
  | { kind: 'answered', status: number, page: string, signedIn?: boolean }

/** What the page serves over its port. */
export type TapasPageApi = { episode: (request: EpisodeRequest) => Promise<EpisodeAnswer> }

export type PageFetch = (input: string, init: RequestInit) => Promise<Pick<Response, 'type' | 'status' | 'text'>>

// every page's settings block, `var pandaConfig = {` to a line starting `};`, carries `isSignedIn: false` signed out and
// `true` logged in (2026-12-12), at the start of a line of its own. The block is read alone, and its end and the flag
// only where a line starts with them: beside the flag it carries the account's name and email, quoted strings that may
// hold `};` or `isSignedIn: false` but no line break, which a quoted string in a script cannot hold unescaped
const SETTINGS = /\bvar pandaConfig = \{([\s\S]*?)^[ \t]*\};/m
const SIGNED_IN = /^[ \t]*isSignedIn[ \t]*:[ \t]*(true|false)\b/m

/**
 * Reads the episode's page through `send` with the session's cookies. The address ends in one throwaway `_`, new at
 * every read, as the relay caches a request whole, cookies included; it carries no header of stub's own. A redirect,
 * which a browser's `fetch` answers under `redirect: 'manual'` as an `opaqueredirect` of status 0 and another fetch may
 * answer as a 3xx, is handed back as one and never thrown. Throws, asking nothing, for an episode that is not a number.
 */
export const readEpisode = async ({ episode }: EpisodeRequest, send: PageFetch): Promise<EpisodeAnswer> => {
  if (!/^\d+$/.test(episode)) throw new Error(`Tapas has no episode ${episode}`)
  const response = await send(`${originUrl}/episode/${episode}?_=${randomNonce()}`, { credentials: 'include', redirect: 'manual' })
  if (response.type === 'opaqueredirect' || response.status === 0 || isRedirect(response)) return { kind: 'redirect' }
  const page = await response.text()
  const said = SIGNED_IN.exec(SETTINGS.exec(page)?.[1] ?? '')?.[1]
  return { kind: 'answered', status: response.status, page: cut(page, episode), ...said ? { signedIn: said === 'true' } : {} }
}

/** The page script's entry: what `frame.evaluate` calls, in the site's own realm, with its arg. */
export const run = (arg: ServeArg) => {
  const page = globalThis as typeof globalThis & Record<symbol, unknown>
  const api: TapasPageApi = { episode: request => readEpisode(request, (input, init) => page.fetch(input, init)) }
  return installSessionServer(arg, page, api)
}
