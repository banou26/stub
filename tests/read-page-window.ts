// Stands in for src/sources/login-window.ts in tests/read-page.spec.ts's build: FKN's window, answered through the page's
// `specWindow`: the outcome it ends on (`closed` unless it says), held while its `held` is true, and the answers the
// session gives once it ended (`session`, put into the page's `specTapasSession`, ./read-page-tapas.ts), as a log in or
// an unlock made in it would. Each window opened is kept in the page's `specWindows`: its id, address and domains.
import type { AuthAdapter } from '@banou/fkn-3p-auth'
import type { WindowSignIn, WindowSignInOptions } from '../src/sources/login-window'

type Spec = {
  specWindow?: { outcome?: WindowSignIn, held?: boolean, session?: Record<string, unknown> }
  specWindows?: { id: string, url: string, domains: string[], permissions?: unknown }[]
  specTapasSession?: Record<string, unknown>
}

export const signInWithAdapter = (adapter: AuthAdapter): Promise<WindowSignIn> => {
  const spec = globalThis as Spec
  ;(spec.specWindows ??= []).push({ id: adapter.id, url: adapter.entryUrl, domains: adapter.domains, permissions: adapter.permissions })
  return (async () => {
    while (spec.specWindow?.held) await new Promise(resolve => setTimeout(resolve, 50))
    const { outcome = 'closed', session } = spec.specWindow ?? {}
    if (session && outcome !== 'blocked') Object.assign(spec.specTapasSession ??= {}, session)
    return outcome
  })()
}

export const signInThroughWindow = ({ url, domains, isSignedIn }: WindowSignInOptions): Promise<WindowSignIn> =>
  signInWithAdapter({ id: 'stub-login-window', entryUrl: url, domains, isSignedIn })
