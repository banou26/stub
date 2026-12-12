// Tapas's episode pages on the viewer's own session in tests/read-page.spec.ts's build, by episode, through the page's
// `specTapasSession`: a page the spec made (logged in, from tests/unit/sources/tapas/made-pages.ts), `redirect` for a
// redirect, else the page recorded signed out (./fake-fetch.ts), as Tapas answers a session that is not logged in.
// Every read is kept in the page's `specTapasSessionAsked`, its address and what it was asked with. No site is reached.
import { answer } from './fake-fetch'

type SessionAnswer = { status: number, body: string } | 'redirect'

type Spec = {
  specTapasSession?: Record<string, SessionAnswer>
  specTapasSessionAsked?: { url: string, credentials?: string, redirect?: string, reason?: string }[]
}

/** A fetch of an episode's page on the session, answered as the spec says; stands in for the session frame's and the lib's. */
export const sessionFetch = async (input: string, init: RequestInit & { reason?: string } = {}) => {
  const spec = globalThis as Spec
  ;(spec.specTapasSessionAsked ??= []).push({ url: input, credentials: init.credentials, redirect: init.redirect, reason: init.reason })
  const episode = /^https:\/\/tapas\.io\/episode\/(\d+)\?/.exec(input)?.[1]
  const made = episode === undefined ? undefined : spec.specTapasSession?.[episode]
  if (made === 'redirect') return new Response(null, { status: 302, headers: { location: 'https://tapas.io/' } })
  if (made) return new Response(made.body, { status: made.status })
  const recorded = await answer(input)
  if (!recorded) throw new TypeError(`no answer for ${input} in this spec`)
  return recorded
}
