import type { WindowFrame } from '@fkn/lib'

import { afterEach, beforeEach, describe, expect, test, vi } from 'vite-plus/test'

// the real lib, with only the window opener and the extension's exposure replaced: the error classes and
// isTerminalError below are the lib's own, so a renamed error or a changed terminal name fails here rather
// than in a browser
const attach = vi.hoisted(() => vi.fn())
const extension = vi.hoisted(() => ({ exposed: false }))
vi.mock('@fkn/lib', async importOriginal => ({
  ...await importOriginal<typeof import('@fkn/lib')>(),
  attachFrame: attach,
  isExtensionExposed: () => extension.exposed,
}))

const {
  ExtensionOperationUnsupportedError,
  FrameWindowBlockedError,
  FrameWindowRefusedError,
  LOCATOR_DENIED,
  LOCATOR_INVALID,
  LOCATOR_UNSUPPORTED,
  PERMISSION_DENIED,
  isTerminalError,
} = await import('@fkn/lib')
const { signInThroughWindow, signInWithAdapter } = await import('../../../src/sources/login-window')

const LOGIN_URL = 'https://sso.crunchyroll.com/authorize?state=%2F'
const DOMAINS = ['www.crunchyroll.com', 'sso.crunchyroll.com']

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

// what a WindowFrame promises about ending: `closed` resolves once, whoever ends it, and `close()`
// resolves only after the cookie commit it waits on, which is what `commitMs` stands in for
const fakeWindow = ({ commitMs = 0 } = {}) => {
  const events: string[] = []
  let end!: () => void
  const closed = new Promise<void>(resolve => { end = resolve })
  const close = vi.fn(async () => {
    await sleep(commitMs)
    events.push('committed and closed')
    end()
  })
  const goto = vi.fn(async (_url: string, _options?: unknown) => {})
  return { login: { backend: () => 'cloud' as const, closed, close, goto, on: vi.fn() } as unknown as WindowFrame, close, end, events, goto }
}

const signIn = (isSignedIn: () => Promise<boolean>) =>
  signInThroughWindow({ url: LOGIN_URL, domains: DOMAINS, isSignedIn, pollMs: 1 })

let warn: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  attach.mockReset()
  extension.exposed = false
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('opening the window', () => {
  // the browser only opens a window while the click's activation is current, so the lib call has to
  // happen inside the caller's own stack: a single await in front of it loses the window
  test('calls attachFrame before anything is awaited', () => {
    attach.mockReturnValue(new Promise(() => {}))
    void signIn(async () => false)
    expect(attach).toHaveBeenCalledTimes(1)
    expect(attach).toHaveBeenCalledWith({ window: {}, domains: DOMAINS, cookies: 'persistent' })
  })

  // a sign-in check that runs code in the page asks for it as the window connects, not mid poll
  test('asks for the categories it is given on the window, and for none otherwise', () => {
    attach.mockReturnValue(new Promise(() => {}))
    const permissions = [{ category: 'evaluation' as const, reason: 'Read your list' }]
    void signInThroughWindow({ url: LOGIN_URL, domains: DOMAINS, isSignedIn: async () => false, permissions })
    expect(attach).toHaveBeenCalledWith({ window: {}, domains: DOMAINS, cookies: 'persistent', permissions })
  })

  // an added source's check: its plugin's frames read stub's cloud jar, which a window on the browser's own cookies never reaches
  test("asks for stub's cloud jar when told to, the FKN extension installed or not", () => {
    attach.mockReturnValue(new Promise(() => {}))
    extension.exposed = true
    void signInThroughWindow({ url: LOGIN_URL, domains: DOMAINS, isSignedIn: async () => false, cookies: 'persistent' })
    expect(attach).toHaveBeenCalledWith({ window: {}, domains: DOMAINS, cookies: 'persistent' })
  })

  // a site laid out wider than FKN's default window names its own size, and one that does not keeps FKN's
  test('opens the window at the size it is given, and at FKN\'s default otherwise', () => {
    attach.mockReturnValue(new Promise(() => {}))
    void signInThroughWindow({ url: LOGIN_URL, domains: DOMAINS, isSignedIn: async () => false, width: 1080, height: 800 })
    expect(attach).toHaveBeenLastCalledWith({ window: { width: 1080, height: 800 }, domains: DOMAINS, cookies: 'persistent' })
    void signInThroughWindow({ url: LOGIN_URL, domains: DOMAINS, isSignedIn: async () => false, width: 1080 })
    expect(attach).toHaveBeenLastCalledWith({ window: { width: 1080 }, domains: DOMAINS, cookies: 'persistent' })
    void signInThroughWindow({ url: LOGIN_URL, domains: DOMAINS, isSignedIn: async () => false })
    expect(attach).toHaveBeenLastCalledWith({ window: {}, domains: DOMAINS, cookies: 'persistent' })
  })

  // a live sign-in session sends the window straight on to www's home page, whose load a consent script
  // holds past the attach's 30 s deadline, so the window opens blank and is sent without waiting on load
  test('sends the blank window to the sign-in page at commit', async () => {
    const { login, goto, end } = fakeWindow()
    attach.mockResolvedValue(login)
    const outcome = signIn(async () => false)
    await vi.waitFor(() => expect(goto).toHaveBeenCalledWith(LOGIN_URL, expect.objectContaining({ waitUntil: 'commit' })))
    end()
    expect(await outcome).toBe('closed')
  })

  test('a failed first navigation closes the window and rejects', async () => {
    const { login, goto, close } = fakeWindow()
    goto.mockRejectedValue(new Error('frame load timed out after 30000ms'))
    attach.mockResolvedValue(login)
    await expect(signIn(async () => false)).rejects.toThrow('frame load timed out')
    expect(close).toHaveBeenCalledTimes(1)
  })

  test('a blocked window resolves blocked', async () => {
    attach.mockRejectedValue(new FrameWindowBlockedError())
    expect(await signIn(async () => false)).toBe('blocked')
  })

  test('closing the window while the first navigation is waiting ends the sign-in cleanly', async () => {
    const { login, goto } = fakeWindow()
    goto.mockRejectedValue(new Error('osra: connection closed'))
    attach.mockResolvedValue(login)
    expect(await signIn(async () => false)).toBe('closed')
  })

  test.each([
    ['the extension backend', () => new ExtensionOperationUnsupportedError('attachWindow', 3, 'window mode is served by the cloud backend')],
    ['the window itself', () => new FrameWindowRefusedError('jar-unreachable')],
  ])('a window mode refusal by %s resolves unsupported and opens nothing else', async (_, refusal) => {
    const open = vi.fn()
    vi.stubGlobal('open', open)
    const isSignedIn = vi.fn(async () => false)
    attach.mockRejectedValue(refusal())

    expect(await signIn(isSignedIn)).toBe('unsupported')
    expect(attach).toHaveBeenCalledTimes(1)
    expect(open).not.toHaveBeenCalled()
    expect(isSignedIn).not.toHaveBeenCalled()
    expect(warn).toHaveBeenCalledTimes(1)
  })

  // since @fkn/lib 0.9.42 the jar picks the backend: the browser's own cookies are the extension's, and
  // the lib's own router refuses a window on them by name, which keeps the extension's outcome
  test("with the extension, the window asks for the browser's own cookies, and the lib's refusal resolves unsupported", async () => {
    extension.exposed = true
    const { attachFrame } = await vi.importActual<typeof import('@fkn/lib')>('@fkn/lib')
    attach.mockImplementation(attachFrame)
    const isSignedIn = vi.fn(async () => false)

    expect(await signIn(isSignedIn)).toBe('unsupported')
    expect(attach).toHaveBeenCalledWith({ window: {}, domains: DOMAINS, cookies: 'native' })
    expect(isSignedIn).not.toHaveBeenCalled()
  })

  test('falls back to persistent cloud cookies in the same click when fallbackCookies is set and attachWindow is unsupported', async () => {
    extension.exposed = true
    const { login, close } = fakeWindow()
    attach
      .mockRejectedValueOnce(new ExtensionOperationUnsupportedError('attachWindow', 4))
      .mockResolvedValueOnce(login)
    const isSignedIn = vi.fn(async () => true)

    expect(await signInThroughWindow({
      url: LOGIN_URL,
      domains: DOMAINS,
      isSignedIn,
      fallbackCookies: 'persistent',
      pollMs: 1,
    })).toBe('authed')
    expect(attach.mock.calls.map(([options]) => (options as { cookies?: string }).cookies)).toEqual(['native', 'persistent'])
    expect(close).toHaveBeenCalledTimes(1)
  })

  test('a window that closes before it connects resolves closed', async () => {
    // the lib's own shape for it: a plain Error carrying the terminal locator name
    const gone = Object.assign(new Error('cloud.attachFrame: the window closed before it connected'), { name: LOCATOR_UNSUPPORTED })
    expect(isTerminalError(gone), 'control: the lib reads this as its terminal detach error').toBe(true)
    attach.mockRejectedValue(gone)
    expect(await signIn(async () => false)).toBe('closed')
  })

  test('any other failure to open rejects, rather than passing for a closed window', async () => {
    attach.mockRejectedValue(new Error('cloud.attachFrame: timed out connecting to the window'))
    await expect(signIn(async () => false)).rejects.toThrow('timed out connecting')
  })
})

describe('waiting for the sign-in', () => {
  test('the signed-in marker resolves authed, after the window is closed and its cookies committed', async () => {
    const { login, close, events } = fakeWindow({ commitMs: 20 })
    attach.mockResolvedValue(login)
    const isSignedIn = vi.fn<() => Promise<boolean>>()
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(false)
      .mockResolvedValue(true)

    const outcome = await signIn(isSignedIn).then(result => {
      events.push(`resolved ${result}`)
      return result
    })

    expect(outcome).toBe('authed')
    expect(isSignedIn).toHaveBeenCalledTimes(3)
    expect(isSignedIn).toHaveBeenCalledWith(login)
    expect(close).toHaveBeenCalledTimes(1)
    expect(events).toEqual(['committed and closed', 'resolved authed'])
  })

  // the SSO page and the site's callback replace the document, and reads across that reject
  test('a read that rejects mid redirect keeps the poll going', async () => {
    const { login } = fakeWindow()
    attach.mockResolvedValue(login)
    const isSignedIn = vi.fn<() => Promise<boolean>>()
      .mockRejectedValueOnce(new Error('the document went away'))
      .mockRejectedValueOnce(new Error('the document went away'))
      .mockResolvedValue(true)

    expect(await signIn(isSignedIn)).toBe('authed')
    expect(isSignedIn).toHaveBeenCalledTimes(3)
  })

  test('the viewer closing the window first resolves closed, and closes nothing', async () => {
    const { login, close, end } = fakeWindow()
    attach.mockResolvedValue(login)
    const isSignedIn = vi.fn(async () => false)

    const pending = signIn(isSignedIn)
    await vi.waitFor(() => expect(isSignedIn).toHaveBeenCalled())
    end()

    expect(await Promise.race([pending, sleep(500).then(() => 'still waiting')])).toBe('closed')
    expect(close).not.toHaveBeenCalled()
  })

  // a read can sit on the lib's own retry for tens of seconds, which must not hold the outcome
  test('a close still ends it while a read is hanging', async () => {
    const { login, end } = fakeWindow()
    attach.mockResolvedValue(login)
    const isSignedIn = vi.fn(() => new Promise<boolean>(() => {}))

    const pending = signIn(isSignedIn)
    await vi.waitFor(() => expect(isSignedIn).toHaveBeenCalled())
    end()

    expect(await Promise.race([pending, sleep(500).then(() => 'still waiting')])).toBe('closed')
  })
})

describe('only the signed-in marker closes the window', () => {
  const watch = (isSignedIn: () => Promise<boolean>, readTimeoutMs?: number) =>
    signInThroughWindow({ url: LOGIN_URL, domains: DOMAINS, isSignedIn, pollMs: 1, readTimeoutMs })

  const hang = () => new Promise<boolean>(() => {})

  const settled = <T,>(pending: Promise<T>, ms = 500) => Promise.race([pending, sleep(ms).then(() => 'still waiting' as const)])

  // 'still open' once `read` has run `times` times, unless the sign-in resolved first
  const openAfter = <T,>(pending: Promise<T>, read: { mock: { calls: unknown[] } }, times: number) => Promise.race([
    pending,
    vi.waitFor(() => expect(read.mock.calls.length).toBeGreaterThanOrEqual(times)).then(() => 'still open' as const),
  ])

  // what fkn.app answers since 2026-09-27 for a page that moved itself to a host outside the domains
  const denied = () => Object.assign(
    new Error('frame: this frame no longer holds the document the app attached it to'),
    { name: LOCATOR_DENIED },
  )
  // what it answered on 2026-09-26 for any page that had moved itself to another host
  const unreachable = () => Object.assign(
    new Error('Locator operation not supported on the render proxy backend: the proxied document is not available yet'),
    { name: LOCATOR_UNSUPPORTED },
  )

  test.each([
    ['outside the domains', denied],
    ['on a host the frame did not follow', unreachable],
  ])('a page that can no longer be read never closes the window: refused %s', async (_, refusal) => {
    const { login, close, end } = fakeWindow()
    attach.mockResolvedValue(login)
    const isSignedIn = vi.fn(() => Promise.reject(refusal()))

    const pending = watch(isSignedIn)
    expect(await openAfter(pending, isSignedIn, 20)).toBe('still open')
    expect(close).not.toHaveBeenCalled()

    end()
    expect(await settled(pending)).toBe('closed')
  })

  test('fails fast on fatal PermissionDeniedError or LocatorInvalidError while open, and resolves closed if closed concurrently', async () => {
    for (const [name, message] of [
      [PERMISSION_DENIED, 'Permission denied: evaluation on example.test'],
      [LOCATOR_INVALID, 'exists: selector must be a string'],
    ] as const) {
      const open = fakeWindow()
      attach.mockResolvedValueOnce(open.login)
      const fatal = Object.assign(new Error(message), { name })
      await expect(watch(() => Promise.reject(fatal))).rejects.toBe(fatal)
      expect(open.close).toHaveBeenCalledTimes(1)

      const closing = fakeWindow()
      attach.mockResolvedValueOnce(closing.login)
      const pending = watch(async () => {
        closing.end()
        throw fatal
      })
      expect(await settled(pending)).toBe('closed')
      expect(closing.close).not.toHaveBeenCalled()
    }
  })

  test('the window closes once the signed-in marker reads true after reads were rejected', async () => {
    const { login, close, events } = fakeWindow({ commitMs: 20 })
    attach.mockResolvedValue(login)
    const isSignedIn = vi.fn<() => Promise<boolean>>()
    for (let read = 0; read < 5; read++) isSignedIn.mockRejectedValueOnce(read % 2 ? unreachable() : denied())
    isSignedIn.mockResolvedValue(true)

    const outcome = await settled(watch(isSignedIn).then(result => {
      events.push(`resolved ${result}`)
      return result
    }))

    expect(outcome).toBe('authed')
    expect(isSignedIn).toHaveBeenCalledTimes(6)
    expect(close).toHaveBeenCalledTimes(1)
    expect(events).toEqual(['committed and closed', 'resolved authed'])
  })

  test('a stalled read does not hold the poll', async () => {
    const { login, close } = fakeWindow()
    attach.mockResolvedValue(login)
    const isSignedIn = vi.fn<() => Promise<boolean>>()
      .mockImplementationOnce(hang)
      .mockImplementationOnce(hang)
      .mockResolvedValue(true)

    expect(await settled(watch(isSignedIn, 10))).toBe('authed')
    expect(isSignedIn).toHaveBeenCalledTimes(3)
    expect(close).toHaveBeenCalledTimes(1)
  })
})

describe('signInWithAdapter', () => {
  test('a slow permission answer holds the window open without queuing repeated sign-in checks', async () => {
    vi.useFakeTimers()
    try {
      const { login, close } = fakeWindow()
      attach.mockResolvedValueOnce(login)
      const answer = Promise.withResolvers<void>()
      const isSignedIn = vi.fn(async () => true)
      const result = signInWithAdapter({
        id: 'sample', entryUrl: LOGIN_URL, domains: DOMAINS, pollMs: 10, readTimeoutMs: 30, isSignedIn,
      }, () => answer.promise)
      await vi.advanceTimersByTimeAsync(150)
      expect(close).not.toHaveBeenCalled()
      expect(isSignedIn).not.toHaveBeenCalled()
      answer.resolve()
      await vi.advanceTimersByTimeAsync(50)
      expect(await result).toBe('authed')
      expect(isSignedIn).toHaveBeenCalledOnce()
    } finally { vi.useRealTimers() }
  })

  test('opens attachFrame synchronously, preserves permissions/onDocument/onTick, and ignores transient LocatorUnsupportedError', async () => {
    const { login, close, goto } = fakeWindow()
    const unsupported = Object.assign(new Error('the proxied document is not available yet'), { name: LOCATOR_UNSUPPORTED })
    const docCalls: string[] = []
    let docListener: ((event: { origin: string }) => void) | undefined
    login.on = vi.fn((event: string, listener: (payload: { origin: string }) => void) => {
      if (event === 'document') docListener = listener
    }) as unknown as WindowFrame['on']
    attach.mockResolvedValueOnce(login)

    let ticks = 0
    const pending = signInWithAdapter({
      id: 'trakt',
      entryUrl: LOGIN_URL,
      domains: DOMAINS,
      permissions: [{ category: 'interaction', reason: 'Help with sign-in' }],
      pollMs: 1,
      onDocument: async (_ctx, origin) => {
        docCalls.push(origin)
        throw unsupported
      },
      onTick: async () => {
        ticks += 1
        throw unsupported
      },
      isSignedIn: async () => {
        if (ticks === 0) throw unsupported
        return ticks >= 2 && docCalls.length > 0
      },
    })

    expect(attach).toHaveBeenCalledTimes(1)
    expect(attach).toHaveBeenCalledWith({
      window: {},
      domains: DOMAINS,
      cookies: 'persistent',
      permissions: [{ category: 'interaction', reason: 'Help with sign-in' }],
    })
    await vi.waitFor(() => expect(docListener).toBeDefined())
    docListener!({ origin: 'https://accounts.google.com' })

    expect(await pending).toBe('authed')
    expect(goto).toHaveBeenCalledWith(LOGIN_URL, expect.objectContaining({ waitUntil: 'commit' }))
    expect(docCalls).toEqual(['https://accounts.google.com'])
    expect(ticks).toBeGreaterThanOrEqual(2)
    expect(close).toHaveBeenCalledTimes(1)
  })

  test('fails fast when onTick or isSignedIn throws PermissionDeniedError or LocatorInvalidError', async () => {
    const { login, close } = fakeWindow()
    const denied = Object.assign(new Error('Permission denied: evaluation on example.test'), { name: PERMISSION_DENIED })
    attach.mockResolvedValueOnce(login)

    await expect(signInWithAdapter({
      id: 'trakt',
      entryUrl: LOGIN_URL,
      domains: DOMAINS,
      pollMs: 1,
      isSignedIn: async () => false,
      onTick: async () => { throw denied },
    })).rejects.toBe(denied)
    expect(close).toHaveBeenCalledTimes(1)
  })
})
