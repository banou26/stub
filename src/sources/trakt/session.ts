// Where stub keeps the viewer's app.trakt.tv session open, and how it tells that someone signed in
// there.

import type { AuthAdapter } from '@banou/fkn-3p-auth'
import type { AttachCookies, Frame, WindowFrame } from '@fkn/lib'

import { createGoogleAuthAdapter, GOOGLE_REJECTED_BROWSER_SELECTORS } from '@banou/fkn-3p-auth/google'
import { isPermissionDenied } from '@fkn/lib'

export const TRAKT_ORIGIN = 'https://app.trakt.tv'

/**
 * LocalStorage key in stub holding the current Trakt session generation token. Rotated on Trakt
 * sign-out and sign-in so any fallback token left in app.trakt.tv storage when no frame was attached
 * (or signed out from another tab) is invalidated immediately and pruned on the next Trakt connect.
 */
export const TRAKT_SESSION_GEN_KEY = 'stub.trakt.session-gen'

/**
 * `attachFrame`'s domains for the background session frame, which evaluates stub's page script only on
 * `app.trakt.tv`. Never include `accounts.google.com` here.
 */
export const TRAKT_DOMAINS = ['app.trakt.tv']

/**
 * `attachFrame`'s domains for the interactive sign-in window, adding `accounts.google.com` for
 * `@banou/fkn-3p-auth/google`'s severity-0 rejected-browser assist (`interaction` only).
 */
export const TRAKT_LOGIN_DOMAINS = ['app.trakt.tv', 'accounts.google.com']

/** What a sign out clears: the app's session and Trakt's own sign-in on auth.trakt.tv. */
export const TRAKT_SIGN_OUT_DOMAINS = ['app.trakt.tv', 'auth.trakt.tv']

/**
 * The app's home, where its header offers Login (`GUEST_MARKER`). trakt.tv redirects here (302, measured
 * 2026-10-11), and sign-in has to start from the app, which keeps the PKCE verifier its callback needs.
 */
export const TRAKT_LOGIN_URL = 'https://app.trakt.tv/'

/** Trakt's homepage header Login control clicked by `createTraktAuthAdapter` to start OIDC sign-in. */
export const TRAKT_LOGIN_BUTTON = '.trakt-login-button button, .trakt-login-button a'

/** Concise `'interaction'` permission reason for Trakt login navigation and Google sign-in assists. */
export const TRAKT_LOGIN_INTERACTION_REASON = 'Open Trakt sign-in and help navigate Google sign-in steps'

/**
 * The page the hidden session frame holds: `/robots.txt` (`200 text/plain`, no script, checked live
 * after `/cdn-cgi/rum` stopped returning 404 HTML). Every HTML route boots Trakt's SvelteKit app,
 * which clears the cookie token via `/api/store-token` when its storage is absent; `/robots.txt` stays
 * lightweight while sharing the `app.trakt.tv` origin for same-origin `/__data.json` reads.
 */
export const TRAKT_SESSION_URL = 'https://app.trakt.tv/robots.txt'

/** The header's Sign in button, drawn for a guest (server rendered on app.trakt.tv signed out). */
export const GUEST_MARKER = '.trakt-login-button'
/** The header's profile trigger, drawn once signed in on app.trakt.tv. */
export const SIGNED_IN_MARKER = 'trakt-profile-button, .trakt-profile-link-username'

const cspBlockedFrames = new WeakSet<Frame>()

const isCspError = (error: unknown): boolean =>
  error instanceof Error
  && error.name === 'LocatorDeniedError'
  && /content security policy/i.test(error.message)

/**
 * Whether the page in the sign-in window is signed in.
 *
 * The guest marker is a free read, so the poll costs nothing while the header offers Sign in. Once it
 * is gone, the page script asks Trakt who the session's token belongs to, which is also false on a
 * page that is not app.trakt.tv's and on a token Trakt no longer takes. If the window's CSP blocks
 * evaluating on app.trakt.tv itself, fall back to the header's signed-in marker and skip retrying
 * evaluation on subsequent polls of that frame.
 */
export const traktSignedIn = async (login: Frame, pageScript: string): Promise<boolean> => {
  if (await login.locator(GUEST_MARKER).exists()) return false
  if (cspBlockedFrames.has(login)) return await login.locator(SIGNED_IN_MARKER).exists()
  try {
    return await login.evaluate(pageScript, { kind: 'viewer' }) === true
  } catch (error) {
    if (isCspError(error)) {
      cspBlockedFrames.add(login)
      return await login.locator(SIGNED_IN_MARKER).exists()
    }
    throw error
  }
}

/**
 * Severity-0 sign-in check for the Trakt login window so no `'evaluation'` permission is requested in a
 * window whose `domains` includes `accounts.google.com`.
 */
export const traktWindowSignedIn = async (login: Frame): Promise<boolean> => {
  if (await login.locator(GUEST_MARKER).exists()) return false
  return await login.locator(SIGNED_IN_MARKER).exists()
}

const MAX_LOGIN_CLICKS = 6
const LOGIN_CLICK_COOLDOWN_MS = 1_500
const IS_VISIBLE_TIMEOUT_MS = 250

const isVisibleNow = async (frame: WindowFrame, selector: string): Promise<boolean> => {
  const target = frame.locator(selector)
  if (await target.count() === 0) return false
  try {
    return await target.first().isVisible({ timeout: IS_VISIBLE_TIMEOUT_MS })
  } catch (error) {
    if ((error as { name?: unknown } | null)?.name === 'TimeoutError') return false
    throw error
  }
}

/**
 * Builds the `AuthAdapter` for Trakt sign-in: opens `https://app.trakt.tv/` with `'interaction'`
 * permission only, clicks `.trakt-login-button` with cooldown retries until navigation leaves `app.trakt.tv`,
 * applies `@banou/fkn-3p-auth/google` rejected-browser assists on `accounts.google.com`, and resolves
 * signed-in state via severity-0 `traktWindowSignedIn`.
 */
export const createTraktAuthAdapter = (
  options: { cookies?: AttachCookies, pollMs?: number, readTimeoutMs?: number } = {},
): AuthAdapter => {
  // Strip createGoogleAuthAdapter's default 'persistent' jar unless overridden so login-window picks 'native' under the extension.
  const { cookies: _defaultCookies, ...baseAdapter } = createGoogleAuthAdapter({
    id: 'trakt',
    entryUrl: TRAKT_LOGIN_URL,
    domains: [...TRAKT_LOGIN_DOMAINS],
    loginLinkSelector: '',
    interactionReason: TRAKT_LOGIN_INTERACTION_REASON,
    assistRejectedBrowser: 'cloud-only',
    // above the extension's 5 s bridge timeout for consistency across sign-in adapters
    readTimeoutMs: options.readTimeoutMs ?? 8_000,
    ...(options.cookies === undefined ? {} : { cookies: options.cookies }),
    ...(options.pollMs === undefined ? {} : { pollMs: options.pollMs }),
    isSignedIn: (frame, ctx) => (
      ctx.origin !== '' && ctx.origin !== TRAKT_ORIGIN ? Promise.resolve(false) : traktWindowSignedIn(frame)
    ),
  })
  const leftEntry = new WeakSet<WindowFrame>()
  const loginClicks = new WeakMap<WindowFrame, number>()
  const interactionDenied = new WeakSet<WindowFrame>()
  return {
    ...baseAdapter,
    ...(options.cookies === undefined ? {} : { cookies: options.cookies }),
    onDocument: async (ctx, origin) => {
      if (origin !== '' && origin !== TRAKT_ORIGIN) leftEntry.add(ctx.frame)
      if (interactionDenied.has(ctx.frame)) return
      await baseAdapter.onDocument?.(ctx, origin)
    },
    onTick: async ctx => {
      if (interactionDenied.has(ctx.frame)) return
      try {
        await baseAdapter.onTick?.(ctx)
      } catch (error) {
        if (isPermissionDenied(error)) {
          interactionDenied.add(ctx.frame)
          // Reveal Google's screen in case onDocument/onTick hid it before the denied retry click.
          await ctx.frame.addStyleTag({ content: GOOGLE_REJECTED_BROWSER_SELECTORS.revealCss }).catch(() => {})
          return
        }
        throw error
      }
      if (leftEntry.has(ctx.frame)) return
      if (ctx.origin !== '' && ctx.origin !== TRAKT_ORIGIN) return
      if ((loginClicks.get(ctx.frame) ?? 0) >= MAX_LOGIN_CLICKS) return
      if (!(await isVisibleNow(ctx.frame, TRAKT_LOGIN_BUTTON))) return
      try {
        await ctx.cooldown('trakt-open-login', LOGIN_CLICK_COOLDOWN_MS, async () => {
          const clicks = loginClicks.get(ctx.frame) ?? 0
          if (clicks >= MAX_LOGIN_CLICKS) return
          loginClicks.set(ctx.frame, clicks + 1)
          await ctx.frame.locator(TRAKT_LOGIN_BUTTON).first().click({ reason: TRAKT_LOGIN_INTERACTION_REASON })
        })
      } catch (error) {
        if (isPermissionDenied(error)) {
          interactionDenied.add(ctx.frame)
          return
        }
        throw error
      }
    },
  }
}
