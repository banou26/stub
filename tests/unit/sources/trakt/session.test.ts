// How the sign-in window tells that someone signed in to app.trakt.tv and navigates past the homepage.
import { describe, expect, test, vi } from 'vite-plus/test'

import type { AuthStepContext } from '@banou/fkn-3p-auth'
import type { Frame, WindowFrame } from '@fkn/lib'

import { GOOGLE_REJECTED_BROWSER_SELECTORS } from '@banou/fkn-3p-auth/google'

import {
  GUEST_MARKER,
  SIGNED_IN_MARKER,
  TRAKT_DOMAINS,
  TRAKT_LOGIN_BUTTON,
  TRAKT_LOGIN_DOMAINS,
  TRAKT_LOGIN_INTERACTION_REASON,
  TRAKT_LOGIN_URL,
  TRAKT_ORIGIN,
  TRAKT_SESSION_URL,
  createTraktAuthAdapter,
  traktSignedIn,
  traktWindowSignedIn,
} from '../../../../src/sources/trakt/session'

const PAGE_SCRIPT = 'function (arg) { return arg }'

const loginWindow = ({ guest, viewer, signedInMarker = false }: { guest: boolean, viewer: boolean, signedInMarker?: boolean }) => {
  const exists = vi.fn(async (selector?: string) => selector === SIGNED_IN_MARKER ? signedInMarker : selector === GUEST_MARKER ? guest : false)
  const locator = vi.fn((selector: string) => ({ exists: () => exists(selector) }))
  const evaluate = vi.fn(async (_source: string, _arg: unknown) => viewer)
  return { login: { locator, evaluate } as unknown as Frame, locator, evaluate }
}

const makeCtx = ({
  origin = TRAKT_ORIGIN,
  backend = 'cloud' as const,
  frame: frameOverride,
}: {
  origin?: string
  backend?: 'cloud' | 'extension'
  frame?: Partial<WindowFrame>
} = {}) => {
  const click = vi.fn(async () => {})
  const addStyleTag = vi.fn(async () => {})
  const frame = {
    backend: () => backend,
    addStyleTag,
    locator: vi.fn((_selector: string) => ({
      count: vi.fn(async () => 0),
      first: () => ({ isVisible: vi.fn(async () => false), click }),
    })),
    ...frameOverride,
  } as unknown as WindowFrame
  const ctx: AuthStepContext = {
    frame,
    backend,
    cookies: 'persistent',
    origin,
    signal: new AbortController().signal,
    once: async (_key, action) => { await action(); return true },
    cooldown: async (_key, _ms, action) => { await action(); return true },
  }
  return { ctx, frame, click, addStyleTag }
}

test('hidden session frame uses lightweight robots.txt on app.trakt.tv', () => {
  expect(TRAKT_SESSION_URL).toBe('https://app.trakt.tv/robots.txt')
})

describe('whether the sign-in window is signed in', () => {
  test('costs one free read, and runs nothing in the page, while the header offers Sign in', async () => {
    const { login, locator, evaluate } = loginWindow({ guest: true, viewer: true })

    expect(await traktSignedIn(login, PAGE_SCRIPT)).toBe(false)
    expect(locator).toHaveBeenCalledWith('.trakt-login-button')
    expect(GUEST_MARKER).toBe('.trakt-login-button')
    expect(evaluate).not.toHaveBeenCalled()
  })

  test('asks the page whether Trakt knows the session once Sign in is gone', async () => {
    const signedIn = loginWindow({ guest: false, viewer: true })
    expect(await traktSignedIn(signedIn.login, PAGE_SCRIPT)).toBe(true)
    expect(signedIn.evaluate).toHaveBeenCalledWith(PAGE_SCRIPT, { kind: 'viewer' })

    const nobody = loginWindow({ guest: false, viewer: false })
    expect(await traktSignedIn(nobody.login, PAGE_SCRIPT)).toBe(false)
  })

  test('falls back to the signed-in header marker and caches the CSP refusal per frame, while rethrowing non-CSP errors', async () => {
    const cspError = Object.assign(
      new Error('frame.evaluate: could not run code on this page. Its content security policy blocked the FKN bridge'),
      { name: 'LocatorDeniedError' },
    )
    const withProfile = {
      locator: vi.fn((selector: string) => ({ exists: vi.fn(async () => selector === SIGNED_IN_MARKER) })),
      evaluate: vi.fn(async () => { throw cspError }),
    } as unknown as Frame
    expect(await traktSignedIn(withProfile, PAGE_SCRIPT)).toBe(true)
    expect(await traktSignedIn(withProfile, PAGE_SCRIPT)).toBe(true)
    expect(withProfile.evaluate).toHaveBeenCalledTimes(1)

    const freshFrame = {
      locator: vi.fn(() => ({ exists: vi.fn(async () => false) })),
      evaluate: vi.fn(async () => true),
    } as unknown as Frame
    expect(await traktSignedIn(freshFrame, PAGE_SCRIPT)).toBe(true)
    expect(freshFrame.evaluate).toHaveBeenCalledTimes(1)

    const withoutProfile = {
      locator: vi.fn(() => ({ exists: vi.fn(async () => false) })),
      evaluate: vi.fn(async () => { throw cspError }),
    } as unknown as Frame
    expect(await traktSignedIn(withoutProfile, PAGE_SCRIPT)).toBe(false)

    const denied = Object.assign(
      new Error('frame.evaluate: the user did not grant evaluation here'),
      { name: 'LocatorDeniedError' },
    )
    const ungranted = {
      locator: vi.fn(() => ({ exists: vi.fn(async () => false) })),
      evaluate: vi.fn(async () => { throw denied }),
    } as unknown as Frame
    await expect(traktSignedIn(ungranted, PAGE_SCRIPT)).rejects.toThrow('did not grant evaluation')
  })
})

describe('traktWindowSignedIn', () => {
  test('uses only severity-0 guest and signed-in locators without calling evaluate', async () => {
    const signedOut = loginWindow({ guest: true, viewer: false, signedInMarker: false })
    expect(await traktWindowSignedIn(signedOut.login)).toBe(false)
    expect(signedOut.evaluate).not.toHaveBeenCalled()

    const noProfile = loginWindow({ guest: false, viewer: false, signedInMarker: false })
    expect(await traktWindowSignedIn(noProfile.login)).toBe(false)
    expect(noProfile.evaluate).not.toHaveBeenCalled()

    const authed = loginWindow({ guest: false, viewer: false, signedInMarker: true })
    expect(await traktWindowSignedIn(authed.login)).toBe(true)
    expect(authed.evaluate).not.toHaveBeenCalled()
  })
})

describe('createTraktAuthAdapter', () => {
  test('separates sign-in domains from TRAKT_DOMAINS and requests interaction only (never evaluation on Google)', () => {
    const adapter = createTraktAuthAdapter()
    expect(TRAKT_DOMAINS).toEqual(['app.trakt.tv'])
    expect(TRAKT_LOGIN_DOMAINS).toEqual(['app.trakt.tv', 'accounts.google.com'])
    expect(adapter.entryUrl).toBe(TRAKT_LOGIN_URL)
    expect(adapter.domains).toEqual(TRAKT_LOGIN_DOMAINS)
    expect(adapter.permissions).toEqual([{ category: 'interaction', reason: TRAKT_LOGIN_INTERACTION_REASON }])
    expect(adapter.readTimeoutMs).toBe(8_000)
    expect(adapter.cookies).toBeUndefined()
    expect('cookies' in adapter).toBe(false)
    expect(createTraktAuthAdapter({ cookies: 'persistent' }).cookies).toBe('persistent')
  })

  test('clicks TRAKT_LOGIN_BUTTON on app.trakt.tv with cooldown cap and stops after leaving app.trakt.tv', async () => {
    const adapter = createTraktAuthAdapter()
    const click = vi.fn(async () => {})
    const { ctx, frame } = makeCtx({
      origin: TRAKT_ORIGIN,
      frame: {
        locator: vi.fn((selector: string) => ({
          count: vi.fn(async () => selector === TRAKT_LOGIN_BUTTON ? 1 : 0),
          first: () => ({ isVisible: vi.fn(async () => selector === TRAKT_LOGIN_BUTTON), click }),
        })) as unknown as WindowFrame['locator'],
      },
    })

    await adapter.onTick!(ctx)
    expect(click).toHaveBeenCalledTimes(1)
    expect(click).toHaveBeenCalledWith({ reason: TRAKT_LOGIN_INTERACTION_REASON })

    // Re-trying while still on app.trakt.tv (for example pre-hydration SSR) up to cap
    for (let i = 0; i < 6; i += 1) await adapter.onTick!(ctx)
    expect(click).toHaveBeenCalledTimes(6)

    // Once navigation leaves app.trakt.tv (auth.trakt.tv), returning to app.trakt.tv does not auto-click again
    const adapter2 = createTraktAuthAdapter()
    const click2 = vi.fn(async () => {})
    const left = makeCtx({
      origin: 'https://auth.trakt.tv',
      frame: {
        locator: vi.fn(() => ({
          count: vi.fn(async () => 1),
          first: () => ({ isVisible: vi.fn(async () => true), click: click2 }),
        })) as unknown as WindowFrame['locator'],
      },
    })
    await adapter2.onDocument!(left.ctx, 'https://auth.trakt.tv')
    await adapter2.onTick!({ ...left.ctx, origin: TRAKT_ORIGIN })
    expect(click2).not.toHaveBeenCalled()

    // Same frame is already signed out elsewhere on off-origin check
    expect(await adapter2.isSignedIn(frame, { ...left.ctx, origin: 'https://accounts.google.com' })).toBe(false)
  })

  test('keeps window alive if interaction permission is denied on auto-click', async () => {
    const adapter = createTraktAuthAdapter()
    const click = vi.fn(async () => {
      throw Object.assign(new Error('Permission denied: interaction'), { name: 'PermissionDeniedError' })
    })
    const addStyleTag = vi.fn(async () => {})
    const { ctx } = makeCtx({
      origin: TRAKT_ORIGIN,
      frame: {
        addStyleTag,
        locator: vi.fn(() => ({
          count: vi.fn(async () => 1),
          first: () => ({ isVisible: vi.fn(async () => true), click }),
        })) as unknown as WindowFrame['locator'],
      },
    })

    await expect(adapter.onTick!(ctx)).resolves.toBeUndefined()
    await adapter.onTick!(ctx)
    expect(click).toHaveBeenCalledTimes(1)

    const googleCtx = { ...ctx, origin: 'https://accounts.google.com' }
    await expect(adapter.onDocument!(googleCtx, 'https://accounts.google.com')).resolves.toBeUndefined()
    await expect(adapter.onTick!(googleCtx)).resolves.toBeUndefined()
    expect(addStyleTag).not.toHaveBeenCalled()
    expect(click).toHaveBeenCalledTimes(1)
  })

  test('keeps window alive and reveals Google rejected screen if interaction permission is denied during Google retry', async () => {
    const adapter = createTraktAuthAdapter()
    const click = vi.fn(async () => {
      throw Object.assign(new Error('Permission denied: interaction'), { name: 'PermissionDeniedError' })
    })
    const addStyleTag = vi.fn(async () => {})
    const { ctx } = makeCtx({
      origin: 'https://accounts.google.com',
      frame: {
        addStyleTag,
        locator: vi.fn(() => ({
          count: vi.fn(async () => 1),
          first: () => ({ isVisible: vi.fn(async () => true), click }),
        })) as unknown as WindowFrame['locator'],
      },
    })

    await adapter.onDocument!(ctx, 'https://accounts.google.com')
    expect(addStyleTag).toHaveBeenCalledWith({
      content: expect.stringContaining(GOOGLE_REJECTED_BROWSER_SELECTORS.hideCss),
    })

    await expect(adapter.onTick!(ctx)).resolves.toBeUndefined()
    expect(click).toHaveBeenCalledTimes(1)
    expect(addStyleTag).toHaveBeenLastCalledWith({
      content: GOOGLE_REJECTED_BROWSER_SELECTORS.revealCss,
    })

    const callsAfterDenial = addStyleTag.mock.calls.length
    await adapter.onDocument!(ctx, 'https://accounts.google.com')
    await expect(adapter.onTick!(ctx)).resolves.toBeUndefined()
    expect(addStyleTag).toHaveBeenCalledTimes(callsAfterDenial)
    expect(click).toHaveBeenCalledTimes(1)
  })

  test('delegates to fkn-3p-auth Google assist to hide /v3/signin/rejected and auto-retry on accounts.google.com', async () => {
    const adapter = createTraktAuthAdapter()
    const { marker, retry, hideCss } = GOOGLE_REJECTED_BROWSER_SELECTORS
    const click = vi.fn(async () => {})
    const addStyleTag = vi.fn(async () => {})
    const { ctx } = makeCtx({
      origin: 'https://accounts.google.com',
      frame: {
        addStyleTag,
        locator: vi.fn((selector: string) => ({
          count: async () => selector === marker || selector === retry ? 1 : 0,
          first: () => selector === retry ? { click } : {},
        })) as unknown as WindowFrame['locator'],
      },
    })

    await adapter.onDocument!(ctx, 'https://accounts.google.com')
    expect(addStyleTag).toHaveBeenCalledWith({
      content: expect.stringContaining(hideCss),
    })

    await adapter.onTick!(ctx)
    expect(click).toHaveBeenCalledWith({ reason: TRAKT_LOGIN_INTERACTION_REASON })
  })
})
