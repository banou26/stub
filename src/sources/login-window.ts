import type { AttachCookies, CategoryRequest, Frame, WindowFrame } from '@fkn/lib'
import type { AuthAdapter, AuthStepContext, CloudCookies } from '@banou/fkn-3p-auth'

import { openAuthWindow } from '@banou/fkn-3p-auth'
import { attachFrame, isExtensionExposed, isLocatorInvalid, isLocatorUnsupported, isPermissionDenied, isTerminalError } from '@fkn/lib'

import { attachCookies } from '../utils/fkn-backend'

/**
 * How a sign-in through an FKN window ended.
 *
 * - `'authed'`: `isSignedIn` answered `true`, and the window has been closed with `close()`, which
 *   commits its cookies to the app's cloud jar first. An inline cloud frame loaded after this loads
 *   signed in. Only `isSignedIn` settling `true`, a fatal step error (`PermissionDeniedError`,
 *   `LocatorInvalidError`), or a failed initial `goto` closes the window.
 * - `'closed'`: the window ended first, closed by the viewer or lost. The viewer may still have
 *   finished signing in, since a read can be pending when they close it.
 * - `'blocked'`: the browser opened no window (popup blocker, or no user activation).
 * - `'unsupported'`: the lib refused window mode, on an extension backend (a window on the
 *   browser's own cookies) or by the window's own refusal. Nothing else is opened, so the caller
 *   can fall back.
 */
export type WindowSignIn = 'authed' | 'closed' | 'blocked' | 'unsupported'

export type WindowSignInOptions = {
  /** Where the window opens, usually the site's sign-in page. */
  url: string
  /** The hosts the sign-in crosses, as `attachFrame`'s `domains`. */
  domains: string[]
  /**
   * Whether the window's page shows the signed-in state. Use a severity-0 read (`exists`, `count`,
   * `isVisible`) so the poll never prompts. Transient or recoverable rejections (a read past
   * `readTimeoutMs`, a mid-redirect rejection, off-domain `LocatorDeniedError`, or transient render
   * proxy `LocatorUnsupportedError`) count as not signed in yet; fatal step rejections
   * (`PermissionDeniedError`, `LocatorInvalidError`) close the window and reject while it is open.
   */
  isSignedIn: (login: Frame) => Promise<boolean>
  /**
   * Categories to ask for as soon as the window connects, on a card drawn in the window. For an
   * `isSignedIn` that has to run code in the page: asked for up front, the card never lands in the
   * middle of a read the poll then gives up on.
   */
  permissions?: CategoryRequest[]
  /**
   * The jar the window runs on. Left out: the browser's own cookies with the FKN extension, stub's cloud jar without it.
   * Use 'persistent' for the shared cloud session or 'synced' for the app's own saved sign-in.
   */
  cookies?: Exclude<AttachCookies, 'native' | 'ephemeral'>
  /** Cloud jar to fall back to in the same click if native window attach is unsupported by the extension. */
  fallbackCookies?: CloudCookies
  /** The window's inner width and height in CSS pixels, FKN's 500 by 700 when left out. The browser may clamp them. */
  width?: number
  height?: number
  /** Time between two reads, in milliseconds. 1000 by default. */
  pollMs?: number
  /** How long one read may take before it counts as unanswered, in milliseconds. 5000 by default. */
  readTimeoutMs?: number
}

const ignoreTransientUnsupported = <Args extends unknown[], Result>(
  step: ((...args: Args) => Promise<Result>) | undefined,
  fallback: Result,
): ((...args: Args) => Promise<Result>) | undefined =>
  step && ((...args: Args) => Promise.resolve().then(() => step(...args)).catch(error => {
    if (isLocatorUnsupported(error)) return fallback
    throw error
  }))

const defaultCookies = (cookies: AuthAdapter['cookies']): AttachCookies =>
  typeof cookies === 'function'
    ? cookies()
    : cookies ?? attachCookies(isExtensionExposed() ? 'extension' : 'cloud')

/**
 * Opens an `@banou/fkn-3p-auth` window adapter on FKN and resolves stub's `WindowSignIn` outcome.
 *
 * Call it directly in the click or key handler so `attachFrame` runs before anything is awaited.
 * An optional request on open settles before the window can close on a confirmed sign-in.
 * Transient cloud render-proxy `LocatorUnsupportedError` failures during document transitions are
 * ignored while fatal permission and invalid-locator errors continue to fail fast.
 */
export const signInWithAdapter = (adapter: AuthAdapter, onOpen?: (frame: WindowFrame) => Promise<void>): Promise<WindowSignIn> => {
  let opened = false
  let waiting = false
  const wrapped: AuthAdapter = {
    ...adapter,
    // Older extensions without a native window report `unsupported` below.
    cookies: () => defaultCookies(adapter.cookies),
    ...(adapter.onDocument ? { onDocument: ignoreTransientUnsupported(adapter.onDocument, undefined) } : {}),
    ...(adapter.onTick ? { onTick: ignoreTransientUnsupported(adapter.onTick, undefined) } : {}),
    // The cloud render proxy throws LocatorUnsupportedError while its frame or proxied document is still
    // mounting across redirects (`frame-host-locator.ts`), so treat that as not signed in yet.
    isSignedIn: (frame, ctx) => Promise.resolve().then(() => waiting ? false : adapter.isSignedIn(frame, ctx)).catch(error => {
      if (isLocatorUnsupported(error)) return false
      throw error
    }),
  }
  // first statement on purpose: an await above it would open the window without the click's activation
  return openAuthWindow(
    wrapped,
    {
      client: { attachFrame, isLocatorInvalid, isLocatorUnsupported, isPermissionDenied },
      onOpen: frame => {
        opened = true
        if (!onOpen) return
        // A slow answer can outlast several polls. Never let a timed-out poll close the window.
        waiting = true
        const done = () => { waiting = false }
        void onOpen(frame).then(done, done)
      },
    },
  ).then(outcome => {
    if (outcome.status === 'authed') return 'authed'
    if (outcome.status === 'closed') return 'closed'
    if (outcome.status === 'blocked') return 'blocked'
    if (outcome.status === 'unsupported') {
      console.warn('[login-window] window mode was refused', outcome.error)
      return 'unsupported'
    }
    if (outcome.status === 'not-ready') return 'unsupported'
    // The transport can report the window closing before its closed event reaches the caller.
    if (outcome.error instanceof Error && outcome.error.message === 'osra: connection closed') return 'closed'
    if (!opened && isTerminalError(outcome.error)) return 'closed'
    throw outcome.error
  })
}

/**
 * Opens `url` in an FKN window and waits for the viewer to sign in there.
 *
 * Call it directly in the click or key handler: the window opens with that event's activation, so it
 * must be opened before anything is awaited. Rejects only on a failure the outcomes do not name.
 */
export const signInThroughWindow = ({
  url,
  domains,
  isSignedIn,
  permissions,
  cookies,
  fallbackCookies,
  width,
  height,
  pollMs = 1000,
  readTimeoutMs = 5000,
}: WindowSignInOptions): Promise<WindowSignIn> =>
  signInWithAdapter({
    id: 'stub-login-window',
    entryUrl: url,
    domains,
    ...cookies ? { cookies } : {},
    ...fallbackCookies ? { fallbackCookies } : {},
    ...(width === undefined && height === undefined
      ? {}
      : { window: { ...width === undefined ? {} : { width }, ...height === undefined ? {} : { height } } }),
    ...permissions ? { permissions } : {},
    pollMs,
    readTimeoutMs,
    isSignedIn: (frame: Frame, _ctx: AuthStepContext) => isSignedIn(frame),
  })
