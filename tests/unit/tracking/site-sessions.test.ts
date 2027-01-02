// The main thread's wiring of each site's session: which page its hidden frame holds, which page script
// runs there, where its sign-in window opens, and which jar both run on. Over the real session frames and
// sign-in window, with only FKN's attachFrame and exposure, the built page scripts and the page's globals
// replaced.
import { afterEach, describe, expect, test, vi } from 'vite-plus/test'

import { expose } from 'osra'

import { CRUNCHYROLL_DOMAINS, CRUNCHYROLL_LOGIN_URL } from '../../../src/sources/crunchyroll/session'
import { MAL_DOMAINS, MAL_SESSION_URL } from '../../../src/sources/mal/session'
import { SIMKL_DOMAINS, SIMKL_SESSION_URL, SIMKL_SIGN_OUT_DOMAINS } from '../../../src/sources/simkl/session'
import { TAPAS_REASON } from '../../../src/sources/tapas/session'
import { SIGNED_IN_MARKER, TRAKT_DOMAINS, TRAKT_LOGIN_BUTTON, TRAKT_LOGIN_DOMAINS, TRAKT_LOGIN_INTERACTION_REASON, TRAKT_SESSION_URL, TRAKT_SIGN_OUT_DOMAINS } from '../../../src/sources/trakt/session'
import { CONNECTED_CHANNEL } from '../../../src/tracking/connections'
import { SESSION_PORT_MESSAGE } from '../../../src/tracking/session-frames'
import { fakeBroadcastChannel } from './broadcast-channel'

const CRUNCHYROLL_REASON = 'Read and update your Crunchyroll history, ratings and Watchlist with your crunchyroll.com session'
const SEASON = { seriesId: 'GT00399001', seasonId: 'GS00399002' }

// A test decides when the account responds. Focus and reconnect scheduling have their own tests.
type Check = () => Promise<boolean>
const watchAccount = vi.hoisted(() => vi.fn((_options: { check: Check, focused: Check, periodic: Check }) => {}))
vi.mock('../../../src/tracking/account-watch', () => ({ REFRESH_MS: 180_000, watchTrackerAccount: watchAccount }))
const attach = vi.hoisted(() => vi.fn())
const extension = vi.hoisted(() => ({ exposed: false, operations: null as string[] | null }))
const cloudPermissions = vi.hoisted(() => vi.fn())
const extensionPermissions = vi.hoisted(() => vi.fn())
const libFetch = vi.hoisted(() => vi.fn())
const importTrackerList = vi.hoisted(() => vi.fn())
vi.mock('../../../src/worker', () => ({ importTrackerList }))
vi.mock('@fkn/lib', async importOriginal => ({
  ...await importOriginal<typeof import('@fkn/lib')>(),
  attachFrame: attach,
  fetch: libFetch,
  isExtensionExposed: () => extension.exposed,
  readExtensionHandshake: () => extension.exposed
    ? { status: 'ok', abi: 10, operations: extension.operations }
    : { status: 'absent' },
  cloud: { permissions: { request: cloudPermissions } },
  permissions: { request: extensionPermissions },
}))
vi.mock('../../../src/sources/anilist/session-page.ts?page-script', () => ({ default: 'function () { return "the AniList page script" }' }))
vi.mock('../../../src/sources/mal/session-page.ts?page-script', () => ({ default: 'function () { return "the MyAnimeList page script" }' }))
vi.mock('../../../src/sources/simkl/session-page.ts?page-script', () => ({ default: 'function () { return "the Simkl page script" }' }))
vi.mock('../../../src/sources/trakt/session-page.ts?page-script', () => ({ default: 'function () { return "the Trakt page script" }' }))
vi.mock('../../../src/sources/crunchyroll/session-page.ts?page-script', () => ({ default: 'function () { return "the Crunchyroll page script" }' }))
vi.mock('../../../src/sources/tapas/session-page.ts?page-script', () => ({ default: 'function () { return "the Tapas page script" }' }))

const stored = new Map<string, string>()
vi.stubGlobal('localStorage', { getItem: (key: string) => stored.get(key) ?? null, setItem: (key: string, value: string) => { stored.set(key, value) } })
vi.stubGlobal('location', new URL('https://anime.fkn.app'))
vi.stubGlobal('BroadcastChannel', fakeBroadcastChannel())

// imported afresh for each test, since a sign in connects its site for the rest of the module's life
const load = async () => {
  // A second tab must not start the SDK's real broker on the first tab's fake document.
  vi.stubGlobal('document', undefined)
  vi.resetModules()
  const module = await import('../../../src/tracking/site-sessions')
  // after the import: FKN's lib reads the real global as it loads, and only the hidden iframe's mount needs this one
  vi.stubGlobal('document', {
    createElement: () => ({ style: {}, setAttribute: () => {}, remove: () => {} }),
    body: { appendChild: () => {} },
    readyState: 'complete',
  })
  return module
}

const ports: MessagePort[] = []
afterEach(() => {
  while (ports.length) ports.pop()!.close()
  attach.mockReset()
  libFetch.mockReset()
  importTrackerList.mockReset()
  cloudPermissions.mockReset()
  extensionPermissions.mockReset()
  extension.exposed = false
  extension.operations = null
  stored.clear()
  vi.unstubAllGlobals()
  vi.stubGlobal('localStorage', { getItem: (key: string) => stored.get(key) ?? null, setItem: (key: string, value: string) => { stored.set(key, value) } })
  vi.stubGlobal('location', new URL('https://anime.fkn.app'))
  vi.stubGlobal('BroadcastChannel', fakeBroadcastChannel())
})

/**
 * A hidden frame whose page serves `api` on the port it is sent, and records what it was asked. Its
 * `url()` answers the blank page's url it was attached on, as FKN's does, and nothing otherwise.
 */
const hiddenFrame = (api: Record<string, (arg: never) => Promise<unknown>> = { whoami: async () => 'the page answered' }) => {
  const evaluate = vi.fn(async (_source: string, _arg?: unknown): Promise<string | null> => 'installed')
  const goto = vi.fn(async (_url: string, _options?: unknown) => {})
  const postMessage = vi.fn(async (message: { type: string }, _origin: string, transfer: MessagePort[]) => {
    ports.push(transfer[0]!)
    if (message.type === SESSION_PORT_MESSAGE) void expose(api, { transport: transfer[0]! })
  })
  const url = () => (attach.mock.lastCall?.[0] as { blank?: { url: string } } | undefined)?.blank?.url ?? ''
  const docListeners: (() => void)[] = []
  return { frame: { evaluate, goto, postMessage, on: (_ev: string, cb: () => void) => { docListeners.push(cb) }, url }, evaluate, goto, postMessage, docListeners }
}

/** A sign-in window the viewer closes at once. */
const closedWindow = () => {
  const goto = vi.fn(async (_url: string, _options?: unknown) => {})
  return { login: { backend: () => 'cloud' as const, goto, closed: Promise.resolve(), close: async () => {}, on: vi.fn() }, goto }
}

const confirmedAniListWindow = () => ({
  ...closedWindow().login,
  closed: new Promise<void>(() => {}),
  locator: () => ({ exists: async () => true }),
  evaluate: async () => true,
})

describe('FKN-managed tracker sign-ins', () => {
  const trial = async (names: string[] = []) => {
    let changed!: (event: { switched: boolean }) => void
    let refresh!: Check
    let returnToPage!: Check
    let tick!: Check
    const storage = {
      onChange: async (listener: typeof changed) => { changed = listener; return () => {} },
      availability: async () => 'connected',
      encryption: async () => ({ unlocked: true }),
      readFileSealed: vi.fn(async () => ({
        data: new TextEncoder().encode(JSON.stringify(names.filter(name => name !== 'cr'))), updatedAt: '1', sealedAt: 'now',
      })),
      readPlayers: vi.fn(async () => ({
        data: new TextEncoder().encode(JSON.stringify(names.filter(name => name === 'cr'))), updatedAt: '7', sealedAt: 'now',
      })),
      write: vi.fn(async () => '2'),
      remove: vi.fn(async () => {}),
      signedIn: vi.fn(async (_frame: unknown) => {}),
    }
    vi.doMock('../../../src/tracking/account-trackers-live', () => ({ trackerLinkStorage: {
      ...storage, cookies: 'synced',
      readFileSealed: (path: string) => path === 'tracking/linked-players-v1.json' ? storage.readPlayers() : storage.readFileSealed(),
    } }))
    watchAccount.mockImplementationOnce(({ check, focused, periodic }) => { refresh = check; returnToPage = focused; tick = periodic })
    const app = await load()
    await refresh()
    return { ...app, storage, returnToPage, tick, switchAccount: (next: string[] = []) => { names = next; changed({ switched: true }) } }
  }
  afterEach(() => {
    vi.doUnmock('../../../src/tracking/account-trackers-live')
  })

  test('a scheduled frame reads a previously allowed synced list without asking to save, and leaves deferred or native sites alone', async () => {
    stored.set('stub.website-prompts', JSON.stringify({ started: true, deferred: ['mal'] }))
    stored.set('stub.sessions', JSON.stringify(['trakt']))
    const { sessionResolvers, prepareEpisodeCheck, storage } = await trial(['anilist', 'mal'])
    vi.stubGlobal('window', { parent: {} })
    await prepareEpisodeCheck()
    expect(await sessionResolvers.call('mal', 'whoami', {})).toEqual({ kind: 'not-connected' })
    expect(await sessionResolvers.call('trakt', 'whoami', {})).toEqual({ kind: 'not-connected' })
    expect(attach).not.toHaveBeenCalled()
    const response = { status: 200, body: { data: { Viewer: { id: 7 } } } }
    attach.mockResolvedValueOnce(hiddenFrame({ graphql: async () => response }).frame)
    expect(await sessionResolvers.call('anilist', 'graphql', {})).toEqual({ kind: 'response', response })
    expect(attach).toHaveBeenCalledWith(expect.objectContaining({ cookies: 'synced', domains: ['anilist.co'] }))
    expect(storage.signedIn).not.toHaveBeenCalled()
    expect(cloudPermissions).not.toHaveBeenCalled()
    expect(extensionPermissions).not.toHaveBeenCalled()
  })

  test('Home and Settings leave a restored connection alone until its list is needed', async () => {
    const { sessionResolvers, setTrackerView, checkAccountSession, isSiteConnected } = await trial(['anilist'])
    const { prepareSitePermissions } = await import('../../../src/tracking/permission-batch')
    prepareSitePermissions()
    setTrackerView(false)
    const seen = vi.fn()
    sessionResolvers.watch('anilist', seen)
    expect(await sessionResolvers.call('anilist', 'graphql', {})).toEqual({ kind: 'not-connected' })
    expect(isSiteConnected('anilist')).toBe(true)
    setTrackerView(false)
    expect(seen).not.toHaveBeenCalled()
    await checkAccountSession('anilist')
    expect(cloudPermissions).not.toHaveBeenCalled()
    expect(attach).not.toHaveBeenCalled()
    expect(stored.has('stub.website-prompts')).toBe(false)

    cloudPermissions.mockImplementationOnce(async rows => rows.map(() => ({ allow: true })))
    attach.mockResolvedValueOnce(hiddenFrame().frame)
    setTrackerView(true)
    expect(seen).toHaveBeenCalledOnce()
    expect(await sessionResolvers.call('anilist', 'whoami', {})).toEqual({ kind: 'response', response: 'the page answered' })
    expect(cloudPermissions).toHaveBeenCalledOnce()
    expect(attach).toHaveBeenCalledOnce()
  })

  test('an export wakes a skipped list only when selected, without reporting an account change', async () => {
    const { sessionResolvers, setTrackerView, requestTrackerLists, watchSite } = await trial(['mal'])
    const { prepareSitePermissions } = await import('../../../src/tracking/permission-batch')
    prepareSitePermissions()
    setTrackerView(false)
    const reload = vi.fn()
    const switched = vi.fn()
    sessionResolvers.watch('mal', reload)
    watchSite('mal', switched)
    expect(await sessionResolvers.call('mal', 'whoami', {})).toEqual({ kind: 'not-connected' })
    requestTrackerLists(['stub'])
    expect(reload).not.toHaveBeenCalled()
    expect(cloudPermissions).not.toHaveBeenCalled()
    cloudPermissions.mockImplementationOnce(async rows => rows.map(() => ({ allow: true })))
    attach.mockResolvedValueOnce(hiddenFrame().frame)
    requestTrackerLists(['stub', 'mal'])
    expect(reload).toHaveBeenCalledOnce()
    expect(switched).not.toHaveBeenCalled()
    expect(await sessionResolvers.call('mal', 'whoami', {})).toEqual({ kind: 'response', response: 'the page answered' })
    expect(cloudPermissions).toHaveBeenCalledOnce()
  })

  test('Home can still read a connected list after the first card has been answered', async () => {
    stored.set('stub.website-prompts', JSON.stringify({ started: true, deferred: ['mal'] }))
    const { sessionResolvers, setTrackerView } = await trial(['anilist', 'mal'])
    const { prepareSitePermissions } = await import('../../../src/tracking/permission-batch')
    prepareSitePermissions()
    setTrackerView(false)
    attach.mockResolvedValueOnce(hiddenFrame().frame)
    expect(await sessionResolvers.call('anilist', 'whoami', {})).toEqual({ kind: 'response', response: 'the page answered' })
    expect(await sessionResolvers.call('mal', 'whoami', {})).toEqual({ kind: 'not-connected' })
    expect(attach).toHaveBeenCalledOnce()
    expect(cloudPermissions).not.toHaveBeenCalled()
  })

  test('the first protected reads share a card and a refusal never starts a frame on refresh', async () => {
    const { sessionResolvers, returnToPage } = await trial(['anilist', 'simkl'])
    const { firstPermissions, firstSites } = await import('../../../src/tracking/permission-batch')
    const answer = Promise.withResolvers<{ allow: boolean }[]>()
    cloudPermissions.mockReturnValueOnce(answer.promise)
    const sites = firstSites('stub', 'JP', [])
    firstPermissions.start('app', async () => ({ backend: 'cloud', sites }))
    const first = sessionResolvers.call('anilist', 'graphql', {})
    const second = sessionResolvers.call('simkl', 'whoami', null)
    try {
      await vi.waitFor(() => expect(cloudPermissions).toHaveBeenCalledOnce())
      expect(cloudPermissions.mock.calls[0]![0]).toHaveLength(sites.length)
      expect(attach).not.toHaveBeenCalled()
    } finally {
      answer.resolve(sites.map(() => ({ allow: false })))
    }
    expect(await first).toEqual({ kind: 'not-connected' })
    expect(await second).toEqual({ kind: 'not-connected' })
    await returnToPage()
    await sessionResolvers.call('simkl', 'whoami', null)
    expect(cloudPermissions).toHaveBeenCalledOnce()
    expect(attach).not.toHaveBeenCalled()
  })

  test('Calendar asks for linked trackers alone and a retry requests only the chosen one', async () => {
    extension.exposed = true
    const { sessionResolvers, startCalendarPermissions, retryTrackerPermission } = await trial(['anilist', 'mal', 'cr'])
    cloudPermissions.mockResolvedValueOnce([{ allow: false }]).mockResolvedValueOnce([{ allow: false }]).mockResolvedValueOnce([{ allow: true }])
    startCalendarPermissions()
    expect(await sessionResolvers.call('mal', 'whoami', {})).toEqual({ kind: 'not-connected' })
    expect(attach).not.toHaveBeenCalled()
    expect(cloudPermissions.mock.calls).toEqual(['anilist.co', 'myanimelist.net'].map(host => [[{
      category: 'evaluation', hosts: [host], reason: 'Read and update your lists',
    }]]))
    await retryTrackerPermission('mal')
    expect(cloudPermissions).toHaveBeenLastCalledWith([{
      category: 'evaluation', hosts: ['myanimelist.net'], reason: 'Read and update your lists',
    }])
    attach.mockResolvedValueOnce(hiddenFrame().frame)
    expect(await sessionResolvers.call('mal', 'whoami', {})).toEqual({ kind: 'response', response: 'the page answered' })
    expect(await sessionResolvers.call('anilist', 'graphql', {})).toEqual({ kind: 'not-connected' })
    expect(attach).toHaveBeenCalledOnce()
    expect(cloudPermissions).toHaveBeenCalledTimes(3)
    expect(extensionPermissions).not.toHaveBeenCalled()
  })

  test('Home Allow reopens a synced list without signing in or changing the full app pause', async () => {
    const key = 'stub.website-prompts'
    const appPause = JSON.stringify({ started: true, deferred: ['anilist'] })
    stored.set(key, appPause)
    for (const allow of [false, false, true]) {
      const { sessionResolvers, startCalendarPermissions } = await trial(['anilist'])
      cloudPermissions.mockResolvedValueOnce([{ allow }])
      if (allow) attach.mockResolvedValueOnce(hiddenFrame().frame)
      startCalendarPermissions()
      const result = await sessionResolvers.call('anilist', 'whoami', {})
      expect(result.kind).toBe(allow ? 'response' : 'not-connected')
      expect(stored.get(key)).toBe(appPause)
      if (!allow) expect(attach).not.toHaveBeenCalled()
    }
    expect(cloudPermissions).toHaveBeenCalledTimes(3)
    expect(attach).toHaveBeenCalledOnce()
    expect(attach).toHaveBeenCalledWith(expect.objectContaining({ cookies: 'synced', domains: ['anilist.co'], iframe: expect.anything() }))
  })

  test('a device connection on the extension does not send the account tracker to the extension', async () => {
    extension.exposed = true
    stored.set('stub.sessions', '["mal"]')
    const { sessionResolvers, startCalendarPermissions } = await trial(['anilist'])
    extensionPermissions.mockResolvedValueOnce([{ allow: false }])
    cloudPermissions.mockResolvedValueOnce([{ allow: true }])
    attach.mockResolvedValueOnce(hiddenFrame().frame)
    startCalendarPermissions()
    expect(await sessionResolvers.call('anilist', 'whoami', {})).toEqual({ kind: 'response', response: 'the page answered' })
    expect(await sessionResolvers.call('mal', 'whoami', {})).toEqual({ kind: 'not-connected' })
    expect(attach).toHaveBeenCalledOnce()
    expect(attach).toHaveBeenCalledWith(expect.objectContaining({ cookies: 'synced', domains: ['anilist.co'] }))
    expect(cloudPermissions).toHaveBeenCalledExactlyOnceWith([expect.objectContaining({ hosts: ['anilist.co'] })])
    expect(extensionPermissions).toHaveBeenCalledExactlyOnceWith([expect.objectContaining({ hosts: ['myanimelist.net'] })])
  })

  test('a fresh widget reads AniList through the account frame even with the extension available', async () => {
    extension.exposed = true
    const { sessionResolvers, isSiteConnected, watchSite, switchAccount } = await trial(['anilist'])
    const watch = vi.fn()
    watchSite('anilist', watch)
    expect(isSiteConnected('anilist')).toBe(true)
    expect(isSiteConnected('mal')).toBe(false)
    expect(stored.has('stub.sessions')).toBe(false)
    attach.mockResolvedValueOnce(hiddenFrame().frame)
    expect(await sessionResolvers.call('anilist', 'whoami', {})).toEqual({ kind: 'response', response: 'the page answered' })
    expect(attach).toHaveBeenCalledWith(expect.objectContaining({
      cookies: 'synced', domains: ['anilist.co'], blank: { url: 'https://anilist.co/terms' },
    }))
    switchAccount()
    expect(watch).toHaveBeenCalledOnce()
    expect(isSiteConnected('anilist')).toBe(false)
    expect(await sessionResolvers.call('anilist', 'whoami', {})).toEqual({ kind: 'not-connected' })
    expect(attach).toHaveBeenCalledOnce()
  })

  test('list access follows the linked viewer and never adopts a connection stored only in this browser', async () => {
    stored.set('stub.sessions', JSON.stringify(['mal']))
    const { sessionResolvers, switchAccount } = await trial(['anilist', 'mal'])
    const signals: (AbortSignal | undefined)[] = []
    sessionResolvers.watch('anilist', () => {}, scope => signals.push(scope?.signal))
    sessionResolvers.watch('mal', () => {}, scope => signals.push(scope?.signal))
    expect(signals[0]?.aborted).toBe(false)
    expect(signals[1]).toBeUndefined()
    switchAccount()
    expect(signals[0]?.aborted).toBe(true)
    expect(signals.at(-1)).toBeUndefined()
    expect(importTrackerList).not.toHaveBeenCalled()
  })

  test('disabling Save to Stub cancels copies without disconnecting the tracker or blocking the sign-in', async () => {
    const { sessionResolvers, signInToAniList, isSiteConnected } = await trial(['anilist'])
    const { viewerPrefs } = await import('../../../src/tracking/compact-prefs')
    const signals: (AbortSignal | undefined)[] = []
    sessionResolvers.watch('anilist', () => {}, scope => signals.push(scope?.signal))
    expect(signals[0]?.aborted).toBe(false)
    viewerPrefs.write({ targets: { stub: false } })
    expect(signals[0]?.aborted).toBe(true)
    expect(signals.at(-1)).toBeUndefined()
    attach.mockResolvedValueOnce(confirmedAniListWindow()).mockResolvedValueOnce(hiddenFrame().frame)
    expect(await signInToAniList()).toBe('authed')
    expect(isSiteConnected('anilist')).toBe(true)
    expect(importTrackerList).not.toHaveBeenCalled()
    viewerPrefs.write({ targets: { stub: true } })
    expect(signals.at(-1)?.aborted).toBe(false)
  })

  test('a successful login records only the tracker name and sign-out clears the same jar', async () => {
    const { signInToAniList, storage, isSiteConnected, signOutOfSite, watchSite, checkAccountSession, readSiteStatus } = await trial()
    const { prepareSitePermissions } = await import('../../../src/tracking/permission-batch')
    prepareSitePermissions()
    // Settings starts its viewer check synchronously when it hears about the new link.
    let checking: Promise<void> | undefined
    const stop = watchSite('anilist', () => { checking = checkAccountSession('anilist') })
    const done = Promise.withResolvers<void>()
    const login = {
      ...closedWindow().login, closed: done.promise, close: async () => done.resolve(),
      locator: () => ({ exists: async () => true }), evaluate: async () => true,
    }
    const verify = vi.fn(async () => ({ status: 200, body: { data: { Viewer: { id: 7 } } } }))
    const confirmation = hiddenFrame({ graphql: verify })
    attach.mockResolvedValueOnce(login).mockResolvedValueOnce(confirmation.frame)
    const connecting = signInToAniList()
    expect(attach).toHaveBeenCalledWith(expect.objectContaining({ cookies: 'synced', domains: ['anilist.co'] }))
    expect(await connecting).toBe('authed')
    await vi.waitFor(() => expect(importTrackerList).toHaveBeenCalledExactlyOnceWith('anilist', expect.objectContaining({ signal: expect.any(AbortSignal), ownsDevice: expect.any(Function) })))
    const pendingCopy = importTrackerList.mock.calls[0]![1].signal as AbortSignal
    expect(pendingCopy.aborted).toBe(false)
    expect(checking).toBeDefined()
    await checking
    stop()
    expect(readSiteStatus('anilist')?.state).toBe('signed-in')
    // Settings may be the only page open. FKN can ask about saving only from an inline frame.
    await vi.waitFor(() => expect(storage.signedIn).toHaveBeenCalledExactlyOnceWith(confirmation.frame), { timeout: 500 })
    expect(verify).toHaveBeenCalledExactlyOnceWith({ query: 'query { Viewer { id } }' })
    expect(cloudPermissions).not.toHaveBeenCalled()
    expect(storage.write).toHaveBeenCalledWith('tracking/linked-sites-v1.json', '["anilist"]', '1')
    expect(stored.has('stub.sessions')).toBe(false)
    expect(isSiteConnected('anilist')).toBe(true)

    storage.readFileSealed.mockResolvedValueOnce({ data: new TextEncoder().encode('["anilist"]'), updatedAt: '2', sealedAt: 'now' })
    const clearCookies = vi.fn(async () => {})
    attach.mockResolvedValueOnce({ clearCookies })
    await signOutOfSite('anilist', 'extension')
    expect(pendingCopy.aborted).toBe(true)
    expect(attach).toHaveBeenLastCalledWith(expect.objectContaining({
      cookies: 'synced', domains: ['anilist.co'], blank: { url: 'https://anilist.co/terms' },
    }))
    expect(clearCookies).toHaveBeenCalledOnce()
    expect(storage.remove).not.toHaveBeenCalled()
    expect(storage.write).toHaveBeenCalledOnce()
    expect(isSiteConnected('anilist')).toBe(false)
  })

  test('an expired account sign-in opens the same jar on Desktop, including after signing out here', async () => {
    extension.exposed = true
    const { signInToAniList, signOutOfSite } = await trial(['anilist'])
    attach.mockResolvedValueOnce(closedWindow().login)
    expect(await signInToAniList()).toBe('closed')
    expect(attach).toHaveBeenLastCalledWith(expect.objectContaining({ cookies: 'synced' }))
    attach.mockResolvedValueOnce({ clearCookies: async () => {} })
    await signOutOfSite('anilist', 'extension')
    attach.mockResolvedValueOnce(closedWindow().login)
    expect(await signInToAniList()).toBe('closed')
    expect(attach).toHaveBeenLastCalledWith(expect.objectContaining({ cookies: 'synced' }))
  })

  test('an existing extension connection stays native when the same tracker is in the account', async () => {
    extension.exposed = true
    stored.set('stub.sessions', '["anilist"]')
    const { sessionResolvers, storage } = await trial(['anilist'])
    attach.mockResolvedValueOnce(hiddenFrame().frame)
    await sessionResolvers.call('anilist', 'whoami', {})
    expect(attach).toHaveBeenCalledWith(expect.objectContaining({ cookies: 'native' }))
    expect(storage.write).not.toHaveBeenCalled()
    expect(storage.signedIn).not.toHaveBeenCalled()
  })

  test('choosing sync in the extension opens an FKN window and keeps the browser connection on cancel', async () => {
    extension.exposed = true
    stored.set('stub.sessions', '["anilist","mal"]')
    const { trackerSignInChoices, isSiteConnected, usesAccountSession, storage } = await trial()
    expect(trackerSignInChoices.sync('mal')).toBeTypeOf('function')
    expect(trackerSignInChoices.sync('tapas')).toBeUndefined()
    expect(attach).not.toHaveBeenCalled()
    attach.mockResolvedValueOnce(closedWindow().login)
    const attempt = trackerSignInChoices.sync('anilist')!()
    expect(attach).toHaveBeenCalledWith(expect.objectContaining({ cookies: 'synced', domains: ['anilist.co'] }))
    expect(await attempt).toBe('closed')
    expect(stored.get('stub.sessions')).toBe('["anilist","mal"]')
    expect(usesAccountSession('anilist')).toBe(false)
    expect(isSiteConnected('anilist')).toBe(true)
    expect(storage.write).not.toHaveBeenCalled()
    expect(storage.signedIn).not.toHaveBeenCalled()
  })

  test('an explicit sync login switches only AniList and asks to save from its confirmed frame', async () => {
    extension.exposed = true
    stored.set('stub.sessions', '["anilist","mal"]')
    const { trackerSignInChoices, usesAccountSession, storage } = await trial()
    const inline = hiddenFrame({ graphql: async () => ({ status: 200, body: { data: { Viewer: { id: 7 } } } }) })
    attach.mockResolvedValueOnce(confirmedAniListWindow()).mockResolvedValueOnce(inline.frame)
    const signIn = trackerSignInChoices.sync('anilist')!
    expect(await signIn()).toBe('authed')
    expect(usesAccountSession('anilist')).toBe(true)
    expect(trackerSignInChoices.sync('anilist')).toBeUndefined()
    expect(stored.get('stub.sessions')).toBe('["mal"]')
    await vi.waitFor(() => expect(storage.signedIn).toHaveBeenCalledExactlyOnceWith(inline.frame))
    expect(storage.write).toHaveBeenCalledWith('tracking/linked-sites-v1.json', '["anilist"]', '1')
    expect(attach).toHaveBeenCalledTimes(2)
    expect(attach.mock.calls.every(([options]) => options.cookies === 'synced')).toBe(true)
  })

  test('the offer to sync expires on an account change before or during the click', async () => {
    extension.exposed = true
    const { trackerSignInChoices, switchAccount, storage } = await trial()
    const signIn = trackerSignInChoices.sync('anilist')!
    attach.mockResolvedValueOnce(confirmedAniListWindow())
    const attempt = signIn()
    switchAccount()
    expect(await attempt).toBe('closed')
    expect(await signIn()).toBe('closed')
    expect(attach).toHaveBeenCalledOnce()
    expect(storage.write).not.toHaveBeenCalled()
    expect(storage.signedIn).not.toHaveBeenCalled()
  })

  test('only a confirmed sign-out on this device lets a linked account replace its stale connection', async () => {
    extension.exposed = true
    stored.set('stub.sessions', '["anilist"]')
    const { sessionResolvers, storage, usesAccountSession, watchSite, switchAccount } = await trial(['anilist'])
    const signedIn = { status: 200, body: { data: { Viewer: { id: 7 } } } }
    const answers = [signedIn, { status: 404 }, { status: 503 }, { status: 401 }]
    const local = hiddenFrame({ graphql: async () => answers.shift() })
    const restored = hiddenFrame({ graphql: async () => signedIn })
    attach.mockResolvedValueOnce(local.frame).mockResolvedValueOnce(restored.frame)
    const changed = vi.fn()
    watchSite('anilist', changed)
    const read = () => sessionResolvers.call('anilist', 'graphql', { query: 'query { Viewer { id } }' })
    for (let i = 0; i < 3; i++) await read()
    expect(attach).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ cookies: 'native' }))
    expect(usesAccountSession('anilist')).toBe(false)
    expect(storage.signedIn).not.toHaveBeenCalled()
    await read()
    expect(changed).toHaveBeenCalledOnce()
    expect(usesAccountSession('anilist')).toBe(true)
    expect((await read()).kind).toBe('response')
    expect(attach).toHaveBeenLastCalledWith(expect.objectContaining({ cookies: 'synced' }))
    expect(storage.signedIn).toHaveBeenCalledExactlyOnceWith(restored.frame)
    expect(stored.get('stub.sessions')).toBe('["anilist"]')
    switchAccount()
    expect(usesAccountSession('anilist')).toBe(false)
    expect(storage.write).not.toHaveBeenCalled()
  })

  test('only an authenticated AniList reply confirms the sign-in to FKN, including renewals', async () => {
    const { sessionResolvers, storage } = await trial(['anilist'])
    const replies = [
      { status: 401, body: { data: { Viewer: { id: 7 } } } },
      { status: 200, body: { data: { Viewer: null } } },
      { status: 200, body: { data: { Viewer: { id: 0 } } } },
      { status: 200, body: { data: { Media: { id: 7 } } } },
      { status: 200, body: { data: { Viewer: { id: 7 } } } },
      { status: 200, body: { data: { Viewer: { id: 7 } } } },
    ]
    const page = hiddenFrame({ graphql: async () => replies.shift() })
    attach.mockResolvedValueOnce(page.frame)
    const check = () => sessionResolvers.call('anilist', 'graphql', {})
    for (let i = 0; i < 4; i++) await check()
    expect(storage.signedIn).not.toHaveBeenCalled()
    storage.signedIn.mockRejectedValueOnce(new Error('Storage temporarily unavailable'))
    expect((await check()).kind).toBe('response')
    expect(storage.signedIn).toHaveBeenCalledExactlyOnceWith(page.frame)
    await check()
    expect(storage.signedIn).toHaveBeenCalledTimes(2)
    expect(storage.write).not.toHaveBeenCalled()
  })

  test('signing out of a restored session leaves other apps alone after the shared login expired', async () => {
    stored.set('stub.sessions', '["anilist"]')
    const { sessionResolvers, usesAccountSession, isSiteConnected, signOutOfSite } = await trial(['anilist'])
    const expired = hiddenFrame({ graphql: async () => ({ status: 401 }) })
    const restored = hiddenFrame({ graphql: async () => ({ status: 200, body: { data: { Viewer: { id: 7 } } } }) })
    attach.mockResolvedValueOnce(expired.frame).mockResolvedValueOnce(restored.frame)
    const read = () => sessionResolvers.call('anilist', 'graphql', { query: 'query { Viewer { id } }' })
    await read()
    expect(usesAccountSession('anilist')).toBe(true)
    expect((await read()).kind).toBe('response')
    expect(attach.mock.calls.map(([options]) => options.cookies)).toEqual(['persistent', 'synced'])

    const clear = vi.fn(async () => {})
    attach.mockClear().mockResolvedValue({ clearCookies: clear })
    await signOutOfSite('anilist', 'cloud')
    expect(attach.mock.calls.map(([options]) => options.cookies)).toEqual(['synced'])
    expect(clear).toHaveBeenCalledOnce()
    expect(isSiteConnected('anilist')).toBe(false)
    expect(JSON.parse(stored.get('stub.sessions')!)).not.toContain('anilist')
    expect(await read()).toEqual({ kind: 'not-connected' })
  })

  test('an expired session seen by Calendar offers a new sign-in in Settings, then follows recovery', async () => {
    const { sessionResolvers, storage } = await trial(['anilist'])
    const replies = [
      { status: 401 },
      { status: 200, body: { errors: [{ status: 401 }], data: { Viewer: { id: 7 } } } },
      { status: 200, body: { data: { Viewer: { id: 7 } } } },
      { status: 404, body: { data: { Media: null, Viewer: null } } },
    ]
    const page = hiddenFrame({ graphql: async () => replies.shift() })
    attach.mockResolvedValueOnce(page.frame)
    const check = () => sessionResolvers.call('anilist', 'graphql', {})
    const status = () => JSON.parse(stored.get('stub.site-status') ?? '{}').anilist?.state
    await check()
    expect(status()).toBe('signed-out')
    await check()
    expect(storage.signedIn).not.toHaveBeenCalled()
    await check()
    expect(status()).toBe('signed-in')
    await check()
    expect(status()).toBe('signed-in')
    expect(storage.signedIn).toHaveBeenCalledExactlyOnceWith(page.frame)
  })

  test('returning to an open Calendar picks up a sign-in saved later on another device, with the same tracker name', async () => {
    const { sessionResolvers, watchSite, returnToPage, readSiteStatus, storage } = await trial(['anilist'])
    const answered = { status: 200, body: { data: { Viewer: { id: 7 } } } }
    const first = hiddenFrame({ graphql: async () => ({ status: 401 }) })
    const next = hiddenFrame({ graphql: async () => answered })
    attach.mockResolvedValueOnce(first.frame).mockResolvedValueOnce(next.frame)
    const read = () => sessionResolvers.call('anilist', 'graphql', { query: 'query { Viewer { id } }' })
    await read()
    expect(readSiteStatus('anilist')?.state).toBe('signed-out')
    const changed = vi.fn(read)
    const stop = watchSite('anilist', changed)
    const clock = vi.spyOn(Date, 'now')
    try {
      await returnToPage()
      expect(changed).not.toHaveBeenCalled()
      clock.mockReturnValue(Date.now() + 61_000)
      storage.readFileSealed.mockRejectedValueOnce(new Error('offline'))
      expect(await returnToPage()).toBe(false)
      expect(changed).not.toHaveBeenCalled()
      await Promise.all([returnToPage(), returnToPage()])
      expect(changed).toHaveBeenCalledOnce()
      expect(await changed.mock.results[0]!.value).toEqual({ kind: 'response', response: answered })
      expect(readSiteStatus('anilist')?.state).toBe('signed-in')
      clock.mockReturnValue(Date.now() + 61_000)
      await returnToPage()
      expect(changed).toHaveBeenCalledOnce()
      expect(attach).toHaveBeenCalledTimes(2)
      expect(storage.write).not.toHaveBeenCalled()
      expect(storage.signedIn).toHaveBeenCalledExactlyOnceWith(next.frame)
    } finally {
      stop()
      clock.mockRestore()
    }
  })

  test.each(['visible', 'return'] as const)('an open Calendar refreshes a confirmed list without changing the session (%s)', async when => {
    const { sessionResolvers, watchSite, returnToPage, tick, storage } = await trial(['anilist'])
    const refresh = when === 'visible' ? tick : returnToPage
    const changed = vi.fn()
    const worker = vi.fn()
    watchSite('anilist', changed)
    sessionResolvers.watch('anilist', worker)
    await refresh()
    expect(worker).not.toHaveBeenCalled()
    attach.mockResolvedValueOnce(hiddenFrame({ graphql: async () => ({ status: 200, body: { data: { Viewer: { id: 7 } } } }) }).frame)
    await sessionResolvers.call('anilist', 'graphql', {})
    storage.readFileSealed.mockRejectedValueOnce(new Error('offline'))
    await refresh()
    expect(worker).not.toHaveBeenCalled()
    storage.readPlayers.mockRejectedValueOnce(new Error('unavailable'))
    await refresh()
    expect(worker).toHaveBeenCalledExactlyOnceWith('refresh')
    expect(changed).not.toHaveBeenCalled()
    expect(attach).toHaveBeenCalledOnce()
  })

  test('the visible Calendar timer leaves an expired sign-in alone and never reopens a sign-in prompt', async () => {
    const { sessionResolvers, tick, storage } = await trial(['anilist'])
    attach.mockResolvedValueOnce(hiddenFrame({ graphql: async () => ({ status: 401 }) }).frame)
    await sessionResolvers.call('anilist', 'graphql', {})
    const worker = vi.fn()
    sessionResolvers.watch('anilist', worker)
    const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 180_000)
    try {
      await tick()
      expect(storage.readFileSealed).toHaveBeenCalledTimes(2)
      expect(worker).not.toHaveBeenCalled()
      expect(attach).toHaveBeenCalledOnce()
      expect(storage.signedIn).not.toHaveBeenCalled()
    } finally {
      clock.mockRestore()
    }
  })

  test('a quick return to Calendar still picks up another device’s sign-in after the minute ends', async () => {
    const { sessionResolvers, watchSite, returnToPage, readSiteStatus, storage } = await trial(['anilist'])
    const viewer = { status: 200, body: { data: { Viewer: { id: 7 } } } }
    const first = hiddenFrame({ graphql: async () => ({ status: 401 }) })
    const next = hiddenFrame({ graphql: async () => viewer })
    attach.mockResolvedValueOnce(first.frame).mockResolvedValueOnce(next.frame)
    const read = () => sessionResolvers.call('anilist', 'graphql', { query: 'query { Viewer { id } }' })
    await read()
    const changed = vi.fn(read)
    const stop = watchSite('anilist', changed)
    vi.useFakeTimers({ now: readSiteStatus('anilist')!.checkedAt })
    try {
      await vi.advanceTimersByTimeAsync(10_000)
      await Promise.all([returnToPage(), returnToPage()])
      await vi.advanceTimersByTimeAsync(49_999)
      expect(changed).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(1)
      expect(changed).toHaveBeenCalledOnce()
      expect(await changed.mock.results[0]!.value).toEqual({ kind: 'response', response: viewer })
      expect(readSiteStatus('anilist')?.state).toBe('signed-in')
      await vi.advanceTimersByTimeAsync(180_000)
      expect(changed).toHaveBeenCalledOnce()
      expect(attach).toHaveBeenCalledTimes(2)
      expect(storage.write).not.toHaveBeenCalled()
    } finally {
      stop()
      vi.useRealTimers()
    }
  })

  test.each(['hidden', 'switched', 'signed out', 'offline', 'renewed'])(
    'a deferred Calendar check leaves the current session alone when %s', async reason => {
      const { sessionResolvers, watchSite, returnToPage, readSiteStatus, storage, switchAccount, signOutOfSite } = await trial(['anilist'])
      const replies = [{ status: 401 }, { status: 200, body: { data: { Viewer: { id: 7 } } } }]
      attach.mockResolvedValueOnce(hiddenFrame({ graphql: async () => replies.shift() }).frame)
      const read = () => sessionResolvers.call('anilist', 'graphql', { query: 'query { Viewer { id } }' })
      await read()
      vi.useFakeTimers({ now: readSiteStatus('anilist')!.checkedAt })
      const changed = vi.fn()
      const stop = watchSite('anilist', changed)
      try {
        await returnToPage()
        if (reason === 'hidden') Object.defineProperty(document, 'visibilityState', { value: 'hidden' })
        if (reason === 'switched') {
          switchAccount(['anilist'])
          await returnToPage()
        }
        if (reason === 'signed out') {
          attach.mockResolvedValueOnce({ clearCookies: async () => {} })
          await signOutOfSite('anilist', 'cloud')
        }
        if (reason === 'offline') storage.readFileSealed.mockRejectedValueOnce(new Error('offline'))
        if (reason === 'renewed') await read()
        changed.mockClear()
        storage.readFileSealed.mockClear()
        await vi.advanceTimersByTimeAsync(180_000)
        expect(changed).not.toHaveBeenCalled()
        expect(storage.readFileSealed).toHaveBeenCalledTimes(reason === 'offline' ? 1 : 0)
      } finally {
        stop()
        vi.useRealTimers()
      }
    })

  test('a return to Calendar cannot reopen a site signed out while account storage was answering', async () => {
    const { sessionResolvers, returnToPage, isSiteConnected, storage, signOutOfSite } = await trial(['anilist'])
    const clearCookies = vi.fn(async () => {})
    attach.mockResolvedValueOnce(hiddenFrame({ graphql: async () => ({ status: 401 }) }).frame)
      .mockResolvedValueOnce({ clearCookies })
    await sessionResolvers.call('anilist', 'graphql', {})
    const late = Promise.withResolvers<Awaited<ReturnType<typeof storage.readFileSealed>>>()
    storage.readFileSealed.mockReturnValueOnce(late.promise)
    const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 61_000)
    try {
      const returning = returnToPage()
      await vi.waitFor(() => expect(storage.readFileSealed).toHaveBeenCalledTimes(2))
      await signOutOfSite('anilist', 'cloud')
      late.resolve({ data: new TextEncoder().encode('["anilist"]'), updatedAt: '1', sealedAt: 'now' })
      await returning
      await returnToPage()
      expect(isSiteConnected('anilist')).toBe(false)
      expect(await sessionResolvers.call('anilist', 'graphql', {})).toEqual({ kind: 'not-connected' })
      expect(clearCookies).toHaveBeenCalledOnce()
      expect(attach).toHaveBeenCalledTimes(2)
    } finally {
      clock.mockRestore()
    }
  })

  test('a partial answer never renews a session, and only a clear missing viewer signs it out', async () => {
    const { sessionResolvers, readSiteStatus, storage } = await trial(['anilist'])
    const viewer = { Viewer: { id: 7 } }
    const replies = [
      { status: 200, body: { data: viewer } },
      { status: 200, body: { data: viewer, errors: [{ status: 429 }] } },
      { status: 200, body: { data: { Viewer: null, Media: null }, errors: [{ status: 404 }] } },
      { status: 503, body: { data: { Viewer: null } } },
      { status: 200, body: { data: { Viewer: null } } },
    ]
    const page = hiddenFrame({ graphql: async () => replies.shift() })
    attach.mockResolvedValueOnce(page.frame)
    const states: (string | undefined)[] = []
    for (let i = 0; i < 5; i++) {
      await sessionResolvers.call('anilist', 'graphql', {})
      states.push(readSiteStatus('anilist')?.state)
    }
    expect(states).toEqual(['signed-in', 'signed-in', 'signed-in', 'signed-in', 'signed-out'])
    expect(storage.signedIn).toHaveBeenCalledExactlyOnceWith(page.frame)
  })

  test('Settings checks the current account once without carrying over a different viewer’s sign-in state', async () => {
    stored.set('stub.site-status', JSON.stringify({ anilist: { state: 'signed-in', checkedAt: Date.now() } }))
    const { readSiteStatus, checkAccountSession, switchAccount, isSiteConnected, storage } = await trial(['anilist'])
    expect(readSiteStatus('anilist')).toBeUndefined()
    const first = vi.fn(async () => ({ status: 401 }))
    attach.mockResolvedValueOnce(hiddenFrame({ graphql: first }).frame)
    await Promise.all([checkAccountSession('anilist'), checkAccountSession('anilist'), checkAccountSession('mal')])
    expect(first).toHaveBeenCalledOnce()
    expect(readSiteStatus('anilist')?.state).toBe('signed-out')
    expect(storage.signedIn).not.toHaveBeenCalled()
    switchAccount(['anilist'])
    await vi.waitFor(() => expect(isSiteConnected('anilist')).toBe(true))
    expect(readSiteStatus('anilist')).toBeUndefined()
    const second = vi.fn(async () => ({ status: 200, body: { data: { Viewer: { id: 5 } } } }))
    const fresh = hiddenFrame({ graphql: second })
    attach.mockResolvedValueOnce(fresh.frame)
    await checkAccountSession('anilist')
    await checkAccountSession('anilist')
    expect(readSiteStatus('anilist')?.state).toBe('signed-in')
    expect(second).toHaveBeenCalledOnce()
    expect(storage.signedIn).toHaveBeenCalledExactlyOnceWith(fresh.frame)
    expect(attach).toHaveBeenCalledTimes(2)
  })

  test.each([false, true])('sign-in waits for a pending account check even with a previous local connection (%s)', async local => {
    if (local) stored.set('stub.sessions', '["anilist"]')
    const { checkAccountSession, switchAccount, usesAccountSession, storage } = await trial()
    const opening = Promise.withResolvers<Awaited<ReturnType<typeof storage.readFileSealed>>>()
    storage.readFileSealed.mockReturnValueOnce(opening.promise)
    switchAccount(['anilist'])
    let answered = false
    const ready = Promise.resolve(checkAccountSession('anilist')).then(() => { answered = true })
    await vi.waitFor(() => expect(storage.readFileSealed).toHaveBeenCalledTimes(2))
    const early = answered
    opening.resolve({ data: new TextEncoder().encode('["anilist"]'), updatedAt: '1', sealedAt: 'now' })
    await ready
    expect(early).toBe(false)
    expect(usesAccountSession('anilist')).toBe(!local)
    expect(attach).not.toHaveBeenCalled()
    expect(storage.readFileSealed).toHaveBeenCalledTimes(2)
  })

  test('a title cannot start a device-only login while the next account is being checked', async () => {
    const { trackerSignInChoices, trackerSignIns, switchAccount, storage, checkAccountSession } = await trial()
    await checkAccountSession('anilist')
    const first = Promise.withResolvers<Awaited<ReturnType<typeof storage.readFileSealed>>>()
    const second = Promise.withResolvers<Awaited<ReturnType<typeof storage.readFileSealed>>>()
    storage.readFileSealed.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
    const offered: boolean[] = []
    const stop = trackerSignInChoices.watch(() => offered.push(!!trackerSignInChoices.read().anilist))
    switchAccount()
    await vi.waitFor(() => expect(storage.readFileSealed).toHaveBeenCalledTimes(2))
    expect(trackerSignInChoices.read()).toHaveProperty('anilist', undefined)
    for (const site of ['mal', 'simkl', 'trakt', 'cr']) expect(trackerSignInChoices.read()[site]).toBeUndefined()
    switchAccount(['anilist'])
    await vi.waitFor(() => expect(storage.readFileSealed).toHaveBeenCalledTimes(3))
    first.resolve({ data: new TextEncoder().encode('[]'), updatedAt: '2', sealedAt: 'now' })
    expect(offered).toEqual([false])
    second.resolve({ data: new TextEncoder().encode('["anilist"]'), updatedAt: '3', sealedAt: 'now' })
    await vi.waitFor(() => expect(trackerSignInChoices.read().anilist).toBe(trackerSignIns.anilist))
    expect(offered).toEqual([false, true])
    stop()
    switchAccount()
    await checkAccountSession('anilist')
    expect(offered).toEqual([false, true])
    expect(attach).not.toHaveBeenCalled()
  })

  test.each(['extension', 'cloud'] as const)('disconnecting a local %s session while the account loads also signs out the saved session here', async backend => {
    extension.exposed = backend === 'extension'
    stored.set('stub.sessions', '["anilist"]')
    const { storage, switchAccount, signOutOfSite, isSiteConnected, sessionResolvers } = await trial()
    const opening = Promise.withResolvers<Awaited<ReturnType<typeof storage.readFileSealed>>>()
    storage.readFileSealed.mockReturnValueOnce(opening.promise)
    switchAccount(['anilist'])
    await vi.waitFor(() => expect(storage.readFileSealed).toHaveBeenCalledTimes(2))
    const clear = vi.fn(async () => {})
    attach.mockResolvedValue({ clearCookies: clear })
    const leaving = signOutOfSite('anilist', backend)
    expect(isSiteConnected('anilist'), 'the local connection closes before the account answers').toBe(false)
    opening.resolve({ data: new TextEncoder().encode('["anilist"]'), updatedAt: '2', sealedAt: 'now' })
    await leaving
    expect(attach).toHaveBeenCalledWith(expect.objectContaining({ cookies: 'synced' }))
    if (backend === 'cloud') expect(attach).toHaveBeenCalledWith(expect.objectContaining({ cookies: 'persistent' }))
    expect(clear).toHaveBeenCalledTimes(backend === 'extension' ? 1 : 2)
    expect(isSiteConnected('anilist')).toBe(false)
    expect(await sessionResolvers.call('anilist', 'graphql', {})).toEqual({ kind: 'not-connected' })
    expect(storage.write).not.toHaveBeenCalled()
    expect(storage.remove).not.toHaveBeenCalled()
  })

  test('a disconnect during startup cannot clear the next account’s sign-in', async () => {
    extension.exposed = true
    stored.set('stub.sessions', '["anilist"]')
    const { storage, switchAccount, signOutOfSite, usesAccountSession } = await trial()
    const opening = Promise.withResolvers<Awaited<ReturnType<typeof storage.readFileSealed>>>()
    storage.readFileSealed.mockReturnValueOnce(opening.promise)
    switchAccount(['anilist'])
    await vi.waitFor(() => expect(storage.readFileSealed).toHaveBeenCalledTimes(2))
    const leaving = signOutOfSite('anilist', 'extension')
    switchAccount(['anilist'])
    opening.resolve({ data: new TextEncoder().encode('["anilist"]'), updatedAt: '1', sealedAt: 'now' })
    await leaving
    await vi.waitFor(() => expect(usesAccountSession('anilist')).toBe(true))
    expect(attach).not.toHaveBeenCalled()
  })

  test('a reply arriving after an account switch cannot confirm a sign-in on the new account', async () => {
    const { sessionResolvers, storage, switchAccount } = await trial(['anilist'])
    const late = Promise.withResolvers<unknown>()
    const started = Promise.withResolvers<void>()
    attach.mockResolvedValueOnce(hiddenFrame({ graphql: async () => { started.resolve(); return late.promise } }).frame)
    const checking = sessionResolvers.call('anilist', 'graphql', {})
    await started.promise
    switchAccount()
    late.resolve({ status: 200, body: { data: { Viewer: { id: 7 } } } })
    expect(await checking).toEqual({ kind: 'not-connected' })
    expect(storage.signedIn).not.toHaveBeenCalled()
  })

  test('a different AniList viewer in another tab cuts off the old list before the account check finishes', async () => {
    const { sessionResolvers, storage } = await trial(['anilist'])
    const old = Promise.withResolvers<unknown>()
    const started = Promise.withResolvers<void>()
    const oldFrame = hiddenFrame({ graphql: async () => { started.resolve(); return old.promise } })
    const answer = { status: 200, body: { data: { Viewer: { id: 2 } } } }
    const nextFrame = hiddenFrame({ graphql: async () => answer })
    attach.mockResolvedValueOnce(oldFrame.frame).mockResolvedValueOnce(nextFrame.frame)
    const read = () => sessionResolvers.call('anilist', 'graphql', { query: 'query { Viewer { id } }' })
    const earlier = read()
    await started.promise
    const slow = Promise.withResolvers<Awaited<ReturnType<typeof storage.readFileSealed>>>()
    storage.readFileSealed.mockReturnValueOnce(slow.promise)
    const other = new BroadcastChannel(CONNECTED_CHANNEL)
    other.postMessage('anilist')
    other.close()
    await vi.waitFor(() => expect(storage.readFileSealed).toHaveBeenCalledTimes(2))
    old.resolve({ status: 200, body: { data: { Viewer: { id: 1 } } } })
    try {
      expect(await earlier).toEqual({ kind: 'not-connected' })
      expect(storage.signedIn).not.toHaveBeenCalled()
      expect(await read()).toEqual({ kind: 'response', response: answer })
      expect(storage.signedIn).toHaveBeenCalledExactlyOnceWith(nextFrame.frame)
    } finally {
      slow.resolve({ data: new TextEncoder().encode('["anilist"]'), updatedAt: '2', sealedAt: 'now' })
    }
  })

  test('signing back in retires an open Calendar before waiting for the tracker file', async () => {
    const { signInToAniList, watchSite, storage } = await trial(['anilist'])
    const changed = vi.fn()
    watchSite('anilist', changed)
    const done = Promise.withResolvers<void>()
    const login = {
      ...closedWindow().login, closed: done.promise, close: async () => done.resolve(),
      locator: () => ({ exists: async () => true }), evaluate: async () => true,
    }
    const confirm = hiddenFrame({ graphql: async () => ({ status: 200, body: { data: { Viewer: { id: 2 } } } }) })
    attach.mockResolvedValueOnce(login).mockResolvedValueOnce(confirm.frame)
    const slow = Promise.withResolvers<Awaited<ReturnType<typeof storage.readFileSealed>>>()
    const reading = Promise.withResolvers<void>()
    storage.readFileSealed.mockImplementationOnce(() => { reading.resolve(); return slow.promise })
    const signingIn = signInToAniList()
    await reading.promise
    const whilePending = changed.mock.calls.length
    slow.resolve({ data: new TextEncoder().encode('["anilist"]'), updatedAt: '2', sealedAt: 'now' })
    expect(await signingIn).toBe('authed')
    await vi.waitFor(() => expect(storage.signedIn).toHaveBeenCalledExactlyOnceWith(confirm.frame))
    expect(whilePending).toBe(1)
    expect(changed).toHaveBeenCalledOnce()
    expect(storage.write).not.toHaveBeenCalled()
  })

  const calendars = [
    {
      site: 'mal', url: MAL_SESSION_URL, domains: MAL_DOMAINS, clear: MAL_DOMAINS, input: {},
      viewer: { kind: 'whoami', page: true, status: 200, blocked: false, user: 'Sample' },
      guest: { kind: 'whoami', page: true, status: 200, blocked: false, user: null },
      uncertain: { kind: 'whoami', page: false, status: 403, blocked: true, user: 'Sample' },
    },
    {
      site: 'simkl', url: SIMKL_SESSION_URL, domains: SIMKL_DOMAINS, clear: SIMKL_SIGN_OUT_DOMAINS, input: null,
      viewer: { kind: 'data', data: '25' }, guest: { kind: 'signed-out' }, uncertain: { kind: 'data', data: 'unknown' },
    },
    {
      site: 'trakt', url: TRAKT_SESSION_URL, domains: TRAKT_DOMAINS, clear: TRAKT_SIGN_OUT_DOMAINS, input: {},
      viewer: { kind: 'answer', status: 200, body: 'Sample' }, guest: { kind: 'signed-out' },
      uncertain: { kind: 'answer', status: 429, body: 'later' },
    },
  ] as const

  test('one signed-out tracker retries on return without reopening its signed-in neighbors', async () => {
    const { sessionResolvers, readSiteStatus, returnToPage, storage } = await trial(['anilist', 'mal', 'simkl', 'trakt'])
    const readers = new Map(calendars.map(({ site }) => [site, vi.fn()]))
    for (const { site, input, viewer, guest } of calendars) {
      sessionResolvers.watch(site, readers.get(site)!)
      attach.mockResolvedValueOnce(hiddenFrame({ whoami: async () => site === 'mal' ? guest : viewer }).frame)
      await sessionResolvers.call(site, 'whoami', input)
    }
    expect(storage.signedIn).toHaveBeenCalledTimes(2)
    vi.useFakeTimers({ now: readSiteStatus('mal')!.checkedAt + 60_000 })
    try {
      await returnToPage()
      expect(readers.get('mal')).toHaveBeenCalledExactlyOnceWith()
      expect(readers.get('trakt')).toHaveBeenCalledExactlyOnceWith('refresh')
      expect(readers.get('simkl')).toHaveBeenCalledExactlyOnceWith('refresh')
      expect(readSiteStatus('mal')).toBeUndefined()
      expect(readSiteStatus('trakt')?.state).toBe('signed-in')
      expect(readSiteStatus('simkl')?.state).toBe('signed-in')
      expect(attach).toHaveBeenCalledTimes(3)
    } finally { vi.useRealTimers() }
  })

  test.each([
    ['mal', 'list', { kind: 'answer', url: 'https://myanimelist.net/login.php?from=%2Fanimelist', status: 200 }],
    ['simkl', 'list', { kind: 'signed-out' }],
    ['trakt', 'get', { kind: 'answer', status: 401, body: null }],
  ] as const)('%s can expire between identifying the viewer and reading the list', async (site, method, expired) => {
    const { sessionResolvers, storage, readSiteStatus, returnToPage, watchSite } = await trial([site])
    const { input, viewer } = calendars.find(value => value.site === site)!
    const changed = vi.fn()
    watchSite(site, changed)
    const replies = [viewer, expired]
    const frame = hiddenFrame({ whoami: async () => viewer, [method]: async () => replies.shift() })
    attach.mockResolvedValueOnce(frame.frame)
    await sessionResolvers.call(site, 'whoami', input)
    await sessionResolvers.call(site, method, {})
    expect(readSiteStatus(site)?.state).toBe('signed-in')
    await sessionResolvers.call(site, method, {})
    expect(storage.signedIn).toHaveBeenCalledExactlyOnceWith(frame.frame)
    expect(readSiteStatus(site)?.state).toBe('signed-out')
    vi.useFakeTimers({ now: readSiteStatus(site)!.checkedAt + 60_000 })
    try {
      await returnToPage()
      expect(changed).toHaveBeenCalledOnce()
    } finally { vi.useRealTimers() }
  })

  for (const { site, url, domains, clear, viewer, guest, input, uncertain } of calendars) {
    test(`${site} signs in on the same FKN session it confirms, saving only the tracker name`, async () => {
      const { storage, trackerSignIns, checkAccountSession, readSiteStatus, isSiteConnected } = await trial(['anilist'])
      const login = {
        ...confirmedAniListWindow(),
        url: () => site === 'simkl' ? 'https://simkl.com/my/' : site === 'trakt' ? 'https://app.trakt.tv/' : 'https://myanimelist.net/about.php',
        currentUrl: async () => 'https://simkl.com/25/',
        locator: (selector: string) => ({
          exists: async () => site === 'simkl' || selector === SIGNED_IN_MARKER, count: async () => 0,
        }),
      }
      const whoami = vi.fn(async () => viewer)
      const page = hiddenFrame({ whoami })
      attach.mockResolvedValueOnce(login).mockResolvedValueOnce(page.frame)
      const signing = trackerSignIns[site]!()
      expect(attach).toHaveBeenCalledWith(expect.objectContaining({
        cookies: 'synced', window: expect.any(Object), domains: site === 'trakt' ? TRAKT_LOGIN_DOMAINS : domains,
      }))
      expect(await signing).toBe('authed')
      await checkAccountSession(site)
      expect(isSiteConnected(site)).toBe(true)
      expect(attach).toHaveBeenLastCalledWith(expect.objectContaining({ cookies: 'synced', domains, blank: { url } }))
      expect(whoami).toHaveBeenCalledExactlyOnceWith(input)
      expect(storage.signedIn).toHaveBeenCalledExactlyOnceWith(page.frame)
      expect(readSiteStatus(site)?.state).toBe('signed-in')
      expect(storage.write).toHaveBeenCalledExactlyOnceWith('tracking/linked-sites-v1.json', JSON.stringify(['anilist', site]), '1')
      expect(stored.has('stub.sessions')).toBe(false)
      if (site === 'trakt') expect(page.evaluate).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ sessionGen: null }))
    })

    test(`a fresh ${site} widget uses the saved connection before Stub has opened, including on the extension`, async () => {
      extension.exposed = true
      const { storage, sessionResolvers, isSiteConnected, usesAccountSession, readSiteStatus, tick } = await trial([site])
      expect(isSiteConnected(site)).toBe(true)
      expect(usesAccountSession(site)).toBe(true)
      expect(readSiteStatus(site)).toBeUndefined()
      const refresh = vi.fn()
      sessionResolvers.watch(site, refresh)
      const page = hiddenFrame({ whoami: async () => viewer })
      attach.mockResolvedValueOnce(page.frame)
      expect(await sessionResolvers.call(site, 'whoami', input)).toEqual({ kind: 'response', response: viewer })
      expect(attach).toHaveBeenCalledWith(expect.objectContaining({ cookies: 'synced', domains, blank: { url } }))
      expect(storage.signedIn).toHaveBeenCalledExactlyOnceWith(page.frame)
      await tick()
      expect(refresh).toHaveBeenCalledExactlyOnceWith('refresh')
      expect(storage.write).not.toHaveBeenCalled()
      expect(stored.has('stub.sessions')).toBe(false)
    })

    test(`${site} needs a real viewer answer, and a response from an earlier account cannot confirm it`, async () => {
      const { storage, sessionResolvers, checkAccountSession, readSiteStatus, switchAccount } = await trial([site])
      const late = Promise.withResolvers<unknown>()
      const whoami = vi.fn().mockResolvedValueOnce(uncertain).mockReturnValueOnce(late.promise)
      attach.mockResolvedValueOnce(hiddenFrame({ whoami, list: async () => viewer }).frame)
      await sessionResolvers.call(site, 'list', {})
      await checkAccountSession(site)
      expect(whoami).toHaveBeenCalledOnce()
      expect(readSiteStatus(site)).toBeUndefined()
      expect(storage.signedIn).not.toHaveBeenCalled()
      const checking = checkAccountSession(site)
      await vi.waitFor(() => expect(whoami).toHaveBeenCalledTimes(2))
      switchAccount()
      late.resolve(viewer)
      await checking
      expect(storage.signedIn).not.toHaveBeenCalled()
      expect(readSiteStatus(site)).toBeUndefined()
      expect(await sessionResolvers.call(site, 'whoami', input)).toEqual({ kind: 'not-connected' })
    })

    test(`${site} keeps the browser login on cancel and falls back only when the local viewer signs out`, async () => {
      extension.exposed = true
      stored.set('stub.sessions', JSON.stringify([site, 'anilist']))
      const { trackerSignInChoices, storage, usesAccountSession, sessionResolvers } = await trial([site])
      const sync = trackerSignInChoices.sync(site)
      expect(sync).toBeTypeOf('function')
      attach.mockResolvedValueOnce(closedWindow().login)
      expect(await sync!()).toBe('closed')
      expect(attach).toHaveBeenCalledWith(expect.objectContaining({ cookies: 'synced' }))
      expect(usesAccountSession(site)).toBe(false)
      expect(stored.get('stub.sessions')).toBe(JSON.stringify([site, 'anilist']))
      const local = hiddenFrame({ whoami: async () => guest })
      const saved = hiddenFrame({ whoami: async () => viewer })
      attach.mockResolvedValueOnce(local.frame).mockResolvedValueOnce(saved.frame)
      await sessionResolvers.call(site, 'whoami', input)
      expect(attach).toHaveBeenLastCalledWith(expect.objectContaining({ cookies: 'native' }))
      expect(storage.signedIn).not.toHaveBeenCalled()
      expect(usesAccountSession(site)).toBe(true)
      await sessionResolvers.call(site, 'whoami', input)
      expect(storage.signedIn).toHaveBeenCalledExactlyOnceWith(saved.frame)
    })

    test(`signing out of ${site} clears only its device session and keeps the other names`, async () => {
      const { storage, signOutOfSite, isSiteConnected, sessionResolvers, returnToPage, trackerSignIns } = await trial([site, 'anilist'])
      const clearCookies = vi.fn(async () => {})
      attach.mockResolvedValueOnce({ clearCookies })
      await signOutOfSite(site, 'extension')
      expect(attach).toHaveBeenCalledWith(expect.objectContaining({ cookies: 'synced', domains: clear, blank: { url } }))
      expect(clearCookies).toHaveBeenCalledOnce()
      expect(await sessionResolvers.call(site, 'whoami', input)).toEqual({ kind: 'not-connected' })
      await returnToPage()
      expect(isSiteConnected(site)).toBe(false)
      expect(isSiteConnected('anilist')).toBe(true)
      expect(storage.write).not.toHaveBeenCalled()
      expect(storage.remove).not.toHaveBeenCalled()
      extension.exposed = true
      attach.mockResolvedValueOnce(closedWindow().login)
      expect(await trackerSignIns[site]!()).toBe('closed')
      expect(attach).toHaveBeenLastCalledWith(expect.objectContaining({ cookies: 'synced' }))
    })
  }

  test('a synced Trakt window retries the cloud grant even with the extension installed', async () => {
    extension.exposed = true
    stored.set('stub.website-prompts', JSON.stringify({ started: true, deferred: ['trakt'] }))
    const { signInToTrakt, checkAccountSession } = await trial()
    const { firstPermissions, prepareSitePermissions } = await import('../../../src/tracking/permission-batch')
    prepareSitePermissions()
    const requestPermissions = vi.fn(async () => { throw new Error('unavailable') })
    attach.mockResolvedValueOnce({
      ...confirmedAniListWindow(), requestPermissions,
      locator: (selector: string) => ({ exists: async () => selector === SIGNED_IN_MARKER, count: async () => 0 }),
    })
    expect(await signInToTrakt()).toBe('authed')
    await checkAccountSession('trakt')
    expect(attach).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ cookies: 'synced' }))
    expect(requestPermissions).toHaveBeenCalledExactlyOnceWith(
      [{ category: 'evaluation', reason: 'Read and update your lists' }], { hosts: ['app.trakt.tv'] },
    )
    expect(firstPermissions.deferred('trakt')).toBe(true)
    expect(extensionPermissions).not.toHaveBeenCalled()
  })

  test.each([false, true])('a title opens a synced window for each tracker when FKN is ready, including with the extension (%s)', async exposed => {
    extension.exposed = exposed
    const { trackerSignInChoices, storage } = await trial()
    for (const site of ['anilist', 'mal', 'simkl', 'trakt', 'cr']) {
      attach.mockResolvedValueOnce(closedWindow().login)
      const attempt = trackerSignInChoices.read()[site]!()
      expect(attach).toHaveBeenLastCalledWith(expect.objectContaining({ cookies: 'synced', window: expect.any(Object) }))
      expect(await attempt).toBe('closed')
    }
    expect(attach).toHaveBeenCalledTimes(5)
    expect(stored.has('stub.sessions')).toBe(false)
    expect(storage.write).not.toHaveBeenCalled()
  })

  test('a Crunchyroll tracker login on Anime can be confirmed on All without a local sign-in', async () => {
    const first = await trial(['mal'])
    const login = { ...confirmedAniListWindow(), locator: () => ({ exists: async () => true }) }
    const confirmation = hiddenFrame({ whoami: async () => 'signed-in' })
    attach.mockResolvedValueOnce(login).mockResolvedValueOnce(confirmation.frame)
    expect(await first.signInToCrunchyroll()).toBe('authed')
    await first.checkAccountSession('cr')
    expect(attach.mock.calls.map(([options]) => options.cookies)).toEqual(['synced', 'synced'])
    // Installed Calendar widgets reject their entire list if it includes an unfamiliar tracker.
    expect(first.storage.write).toHaveBeenCalledExactlyOnceWith('tracking/linked-players-v1.json', '["cr"]', '7')
    expect(first.storage.signedIn).toHaveBeenCalledExactlyOnceWith(confirmation.frame)
    expect(stored.has('stub.sessions')).toBe(false)

    attach.mockClear()
    stored.clear()
    vi.stubGlobal('location', new URL('https://stub.fkn.app'))
    extension.exposed = true
    const other = await trial(['mal', 'cr'])
    expect(other.isSiteConnected('cr')).toBe(true)
    expect(other.readSiteStatus('crunchyroll')).toBeUndefined()
    expect(attach).not.toHaveBeenCalled()
    const restored = hiddenFrame({ watched: async () => ({ status: 200, body: null, hasPlan: false }) })
    attach.mockResolvedValueOnce(restored.frame)
    expect(await other.sessionResolvers.call('cr', 'watched', SEASON)).toEqual({ kind: 'response', response: { status: 200, body: null } })
    expect(attach).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ cookies: 'synced', domains: CRUNCHYROLL_DOMAINS }))
    expect(other.readSiteStatus('crunchyroll')).toMatchObject({ state: 'signed-in', noPlan: true })
    expect(other.storage.signedIn).toHaveBeenCalledExactlyOnceWith(restored.frame)
    const clearCookies = vi.fn(async () => {})
    attach.mockResolvedValueOnce({ clearCookies })
    await other.signOutOfCrunchyroll()
    expect(attach).toHaveBeenLastCalledWith(expect.objectContaining({ cookies: 'synced', domains: CRUNCHYROLL_DOMAINS }))
    expect(clearCookies).toHaveBeenCalledOnce()
    expect(other.isSiteConnected('cr')).toBe(false)
    expect(other.isSiteConnected('mal')).toBe(true)
    expect(other.storage.write).not.toHaveBeenCalled()
  })

  test('a saved tracker name never proves a Crunchyroll viewer or asks for access on arrival', async () => {
    const other = await trial(['cr'])
    expect(other.isSiteConnected('cr')).toBe(true)
    const batch = await import('../../../src/tracking/permission-batch')
    batch.prepareSitePermissions()
    other.setTrackerView(false)
    await other.checkAccountSession('cr')
    expect(await other.sessionResolvers.call('cr', 'watched', SEASON)).toEqual({ kind: 'not-connected' })
    expect(attach).not.toHaveBeenCalled()
    expect(cloudPermissions).not.toHaveBeenCalled()
    expect(other.storage.signedIn).not.toHaveBeenCalled()
    expect(other.readSiteStatus('crunchyroll')).toBeUndefined()
  })

  test('an unreadable player file cannot hide the Calendar trackers or be overwritten by them', async () => {
    const app = await trial()
    app.storage.readPlayers.mockRejectedValue(new Error('unavailable'))
    app.switchAccount(['mal', 'cr'])
    await app.checkAccountSession('mal')
    expect(app.isSiteConnected('mal')).toBe(true)
    expect(app.isSiteConnected('cr')).toBe(false)
    expect(app.storage.write).not.toHaveBeenCalled()
    expect(attach).not.toHaveBeenCalled()
  })

  test.each(['series', 'movies'])('%s restores its two trackers without looking up playback on Crunchyroll', async site => {
    vi.stubGlobal('location', new URL(`https://${site}.fkn.app`))
    const app = await trial(['simkl', 'trakt', 'cr'])
    expect(app.isSiteConnected('simkl')).toBe(true)
    expect(app.isSiteConnected('trakt')).toBe(true)
    expect(app.isSiteConnected('cr')).toBe(false)
    expect(app.storage.readPlayers).not.toHaveBeenCalled()
    expect(attach).not.toHaveBeenCalled()
  })

  test('a Crunchyroll notification alone does not establish a linked viewer', async () => {
    const { isSiteConnected, storage, sessionResolvers } = await trial()
    const channel = new BroadcastChannel(CONNECTED_CHANNEL)
    channel.postMessage('cr')
    await vi.waitFor(() => expect(storage.readFileSealed).toHaveBeenCalledTimes(2))
    expect(isSiteConnected('cr')).toBe(false)
    expect(await sessionResolvers.call('cr', 'watched', SEASON)).toEqual({ kind: 'not-connected' })
    expect(attach).not.toHaveBeenCalled()
    channel.close()
  })

  test('an open widget rechecks the account on a sign-in or sign-out in another tab', async () => {
    const { isSiteConnected, watchSite, storage } = await trial()
    const listener = vi.fn()
    watchSite('anilist', listener)
    const other = new BroadcastChannel(CONNECTED_CHANNEL)
    storage.readFileSealed.mockResolvedValue({ data: new TextEncoder().encode('["anilist"]'), updatedAt: '2', sealedAt: 'now' })
    other.postMessage('anilist')
    await vi.waitFor(() => expect(isSiteConnected('anilist')).toBe(true), { timeout: 500 })
    other.postMessage({ signedOut: 'anilist' })
    await vi.waitFor(() => expect(isSiteConnected('anilist')).toBe(false), { timeout: 500 })
    expect(listener).toHaveBeenCalledTimes(2)
    other.postMessage('anilist')
    await vi.waitFor(() => expect(isSiteConnected('anilist')).toBe(true), { timeout: 500 })
    expect(storage.write).not.toHaveBeenCalled()
    expect(stored.has('stub.sessions')).toBe(false)
    other.close()
  })

  test('a failed sign-out closes the active frame and leaves no path to the account list', async () => {
    const { signOutOfSite, isSiteConnected, sessionResolvers, storage } = await trial(['anilist'])
    const clearing = Promise.withResolvers<void>()
    attach.mockResolvedValueOnce({ clearCookies: () => clearing.promise })
    const leaving = signOutOfSite('anilist', 'cloud')
    const failure = expect(leaving).rejects.toThrow('unavailable')
    await vi.waitFor(() => expect(attach).toHaveBeenCalledOnce())
    const connected = isSiteConnected('anilist')
    clearing.reject(new Error('unavailable'))
    await failure
    expect(connected).toBe(false)
    expect(await sessionResolvers.call('anilist', 'graphql', {})).toEqual({ kind: 'not-connected' })
    expect(storage.remove).not.toHaveBeenCalled()
  })
})

describe("MyAnimeList's session on this device", () => {
  test('its sign in opens myanimelist.net\'s own sign-in form in an FKN window, asking for evaluation up front', async () => {
    const { trackerSignIns } = await load()
    const window = closedWindow()
    attach.mockResolvedValueOnce(window.login)

    expect(await trackerSignIns.mal!()).toBe('closed')

    // 1080 wide: myanimelist.net's desktop pages are laid out fixed at about 1060 pixels
    expect(attach).toHaveBeenCalledWith({
      window: { width: 1080 },
      domains: ['myanimelist.net'],
      cookies: 'persistent',
      permissions: [{ category: 'evaluation', reason: 'Read and update your MyAnimeList list with your own myanimelist.net session' }],
    })
    expect(window.goto).toHaveBeenCalledWith('https://myanimelist.net/login.php?from=%2Fabout.php', expect.objectContaining({ waitUntil: 'commit' }))
    expect(stored.has('stub.sessions')).toBe(false)
  })

  test('on the cloud its hidden frame is an empty page at the hover fragment, running the MyAnimeList page script, addressed to myanimelist.net', async () => {
    const { sessionResolvers } = await load()
    expect(await sessionResolvers.call('mal', 'whoami', {}), 'nothing attached before a sign in').toEqual({ kind: 'not-connected' })
    expect(attach).not.toHaveBeenCalled()

    stored.set('stub.sessions', JSON.stringify(['mal']))
    const page = hiddenFrame()
    attach.mockResolvedValueOnce(page.frame)

    expect(await sessionResolvers.call('mal', 'whoami', {})).toEqual({ kind: 'response', response: 'the page answered' })
    expect(attach).toHaveBeenCalledWith(expect.objectContaining({
      domains: ['myanimelist.net'],
      cookies: 'persistent',
      blank: { url: 'https://myanimelist.net/includes/ajax.inc.php?t=64&id=1' },
      permissions: [{ category: 'evaluation', reason: 'Read and update your MyAnimeList list with your own myanimelist.net session' }],
    }))
    // a goto would add a history entry the browser's Back then spends on the hidden frame
    expect(page.goto).not.toHaveBeenCalled()
    expect(page.evaluate).toHaveBeenCalledWith('function () { return "the MyAnimeList page script" }', expect.objectContaining({ kind: 'serve', appOrigin: 'https://anime.fkn.app' }))
    expect(page.postMessage).toHaveBeenCalledWith(expect.objectContaining({ type: SESSION_PORT_MESSAGE }), 'https://myanimelist.net', expect.any(Array))
  })

  test('its hidden frame lets FKN replace its own frame, and is attached again on the next read', async () => {
    const { sessionResolvers } = await load()
    stored.set('stub.sessions', JSON.stringify(['mal']))
    attach.mockResolvedValueOnce(hiddenFrame().frame)
    await sessionResolvers.call('mal', 'whoami', {})
    const { onClose } = attach.mock.lastCall![0] as { onClose?: () => void }

    onClose?.()
    attach.mockResolvedValueOnce(hiddenFrame({ whoami: async () => 'the new page answered' }).frame)
    expect(await sessionResolvers.call('mal', 'whoami', {})).toEqual({ kind: 'response', response: 'the new page answered' })
    expect(attach).toHaveBeenCalledTimes(2)
  })

  test("the control: AniList's frame is its own, on anilist.co", async () => {
    const { sessionResolvers, trackerSignIns } = await load()
    stored.set('stub.sessions', JSON.stringify(['anilist']))
    const page = hiddenFrame()
    attach.mockResolvedValueOnce(page.frame)

    await sessionResolvers.call('anilist', 'whoami', {})
    expect(attach).toHaveBeenCalledWith(expect.objectContaining({ domains: ['anilist.co'], blank: { url: 'https://anilist.co/terms' } }))
    expect(page.goto).not.toHaveBeenCalled()
    expect(page.evaluate).toHaveBeenCalledWith('function () { return "the AniList page script" }', expect.anything())
    expect(Object.keys(trackerSignIns).sort()).toEqual(['anilist', 'cr', 'mal', 'simkl', 'trakt'])
  })
})

describe("Simkl's session on this device", () => {
  test('asks for access to Simkl alone and waits for confirmation before connecting', async () => {
    const { trackerSignIns, sessionResolvers } = await load()
    expect(await sessionResolvers.call('simkl', 'whoami', null)).toEqual({ kind: 'not-connected' })
    expect(attach).not.toHaveBeenCalled()
    const window = closedWindow()
    attach.mockResolvedValueOnce(window.login)
    expect(await trackerSignIns.simkl!()).toBe('closed')
    expect(attach).toHaveBeenCalledWith(expect.objectContaining({
      domains: ['simkl.com'], cookies: 'persistent', permissions: [expect.objectContaining({ category: 'evaluation' })],
    }))
    expect(window.goto).toHaveBeenCalledWith('https://simkl.com/my/', expect.objectContaining({ waitUntil: 'commit' }))
    expect(stored.has('stub.sessions')).toBe(false)
  })

  test('keeps the profile ID out of stored status and disconnects the account on sign-out', async () => {
    const { sessionResolvers, signOutOfSite } = await load()
    stored.set('stub.sessions', JSON.stringify(['simkl']))
    const page = hiddenFrame({ whoami: async () => ({ kind: 'data', data: '81234567' }) })
    attach.mockResolvedValueOnce(page.frame)
    expect(await sessionResolvers.call('simkl', 'whoami', null)).toEqual({ kind: 'response', response: { kind: 'data', data: '81234567' } })
    expect(page.postMessage).toHaveBeenCalledWith(expect.objectContaining({ type: SESSION_PORT_MESSAGE }), 'https://simkl.com', expect.any(Array))
    expect(JSON.parse(stored.get('stub.site-status')!).simkl.state).toBe('signed-in')
    expect([...stored.values()].join(' ')).not.toContain('81234567')
    const clearCookies = vi.fn(async () => {})
    attach.mockResolvedValueOnce({ clearCookies, close: vi.fn() })
    await signOutOfSite('simkl', 'cloud')
    expect(attach).toHaveBeenLastCalledWith(expect.objectContaining({ domains: ['simkl.com', 'passport.simkl.com'] }))
    expect(await sessionResolvers.call('simkl', 'whoami', null)).toEqual({ kind: 'not-connected' })
  })
})

describe("Trakt's session on this device", () => {
  test.each(['cloud', 'extension'] as const)('a %s sign-in without a separate request for the list', async backend => {
    extension.exposed = backend === 'extension'
    extension.operations = ['attachWindow']
    if (extension.exposed) stored.set('stub.website-prompts', JSON.stringify({ started: true, deferred: ['trakt'] }))
    const { signInToTrakt } = await load()
    const { prepareSitePermissions } = await import('../../../src/tracking/permission-batch')
    prepareSitePermissions()
    const requestPermissions = vi.fn()
    attach.mockResolvedValueOnce({ ...closedWindow().login, backend: () => backend, requestPermissions })
    expect(await signInToTrakt()).toBe('closed')
    expect(requestPermissions).not.toHaveBeenCalled()
    expect(cloudPermissions).not.toHaveBeenCalled()
    expect(extensionPermissions).not.toHaveBeenCalled()
  })

  test("its sign in opens Trakt in an FKN window with Google domains, asking for interaction only", async () => {
    const { trackerSignIns } = await load()
    const window = closedWindow()
    attach.mockResolvedValueOnce(window.login)

    expect(await trackerSignIns.trakt!()).toBe('closed')
    expect(attach).toHaveBeenCalledWith({
      window: {},
      domains: TRAKT_LOGIN_DOMAINS,
      cookies: 'persistent',
      permissions: [{ category: 'interaction', reason: TRAKT_LOGIN_INTERACTION_REASON }],
    })
    expect(window.goto).toHaveBeenCalledWith('https://app.trakt.tv/', expect.objectContaining({ waitUntil: 'commit' }))
    expect(stored.has('stub.sessions')).toBe(false)
  })

  test.each([true, false])('after Not now the window asks only for Trakt and keeps the list answer (%s)', async allow => {
    stored.set('stub.website-prompts', JSON.stringify({ started: true, deferred: ['trakt', 'mal'] }))
    const { signInToTrakt, sessionResolvers } = await load()
    const { firstPermissions, prepareSitePermissions } = await import('../../../src/tracking/permission-batch')
    prepareSitePermissions()
    const decision = Promise.withResolvers<{ allow: boolean }[]>()
    const requestPermissions = vi.fn(() => decision.promise)
    const close = vi.fn(async () => {})
    attach.mockResolvedValueOnce({
      ...confirmedAniListWindow(), close, requestPermissions,
      locator: (selector: string) => ({ exists: async () => selector === SIGNED_IN_MARKER, count: async () => 0 }),
    })
    const signing = signInToTrakt()
    expect(attach, 'the original press opens the window').toHaveBeenCalledOnce()
    try {
      await vi.waitFor(() => expect(requestPermissions).toHaveBeenCalledExactlyOnceWith(
        [{ category: 'evaluation', reason: 'Read and update your lists' }], { hosts: ['app.trakt.tv'] },
      ))
      expect(close).not.toHaveBeenCalled()
    } finally {
      decision.resolve([{ allow }])
    }
    expect(await signing).toBe('authed')
    expect(firstPermissions.deferred('trakt')).toBe(!allow)
    expect(firstPermissions.deferred('mal')).toBe(true)
    attach.mockResolvedValueOnce(hiddenFrame().frame)
    expect((await sessionResolvers.call('trakt', 'whoami', {})).kind).toBe(allow ? 'response' : 'not-connected')
    expect(attach).toHaveBeenCalledTimes(allow ? 2 : 1)
    expect(cloudPermissions).not.toHaveBeenCalled()
  })

  test('its sign in clicks the homepage Login button and resolves authed via severity-0 signed-in markers', async () => {
    const { trackerSignIns } = await load()
    let endWindow!: () => void
    const closed = new Promise<void>(resolve => { endWindow = resolve })
    const close = vi.fn(async () => { endWindow() })
    let authed = false
    const click = vi.fn(async () => { authed = true })
    const evaluate = vi.fn(async () => true)
    const login = {
      backend: () => 'cloud' as const,
      goto: vi.fn(async () => {}),
      closed,
      close,
      on: vi.fn(),
      locator: vi.fn((selector: string) => ({
        exists: vi.fn(async () => selector === SIGNED_IN_MARKER ? authed : false),
        count: vi.fn(async () => selector === TRAKT_LOGIN_BUTTON && !authed ? 1 : 0),
        first: () => ({ isVisible: vi.fn(async () => selector === TRAKT_LOGIN_BUTTON && !authed), click }),
      })),
      evaluate,
    }
    attach.mockResolvedValueOnce(login)

    expect(await trackerSignIns.trakt!()).toBe('authed')
    expect(click).toHaveBeenCalledWith({ reason: TRAKT_LOGIN_INTERACTION_REASON })
    expect(evaluate).not.toHaveBeenCalled()
    expect(close).toHaveBeenCalledTimes(1)
  })

  test('its hidden frame holds /robots.txt on app.trakt.tv and runs the Trakt page script there', async () => {
    const { sessionResolvers, signOutOfSite } = await load()
    stored.set('stub.sessions', JSON.stringify(['trakt']))
    const page = hiddenFrame()
    attach.mockResolvedValueOnce(page.frame)

    expect(await sessionResolvers.call('trakt', 'whoami', {})).toEqual({ kind: 'response', response: 'the page answered' })
    expect(attach).toHaveBeenCalledWith(expect.objectContaining({ domains: ['app.trakt.tv'], blank: { url: 'https://app.trakt.tv/robots.txt' }, cookies: 'persistent' }))
    expect(page.goto).not.toHaveBeenCalled()
    expect(page.evaluate).toHaveBeenCalledWith('function () { return "the Trakt page script" }', expect.objectContaining({ kind: 'serve' }))
    expect(page.postMessage).toHaveBeenCalledWith(expect.objectContaining({ type: SESSION_PORT_MESSAGE }), 'https://app.trakt.tv', expect.any(Array))

    attach.mockResolvedValueOnce({ clearCookies: async () => {} })
    await signOutOfSite('trakt', 'cloud')
    expect(attach).toHaveBeenLastCalledWith({ iframe: expect.anything(), domains: ['app.trakt.tv', 'auth.trakt.tv'], cookies: 'persistent' })
  })

  test('signOutOfSite clears an attached Trakt frame session before reloading and never attaches an idle frame or passes freshOnly', async () => {
    const { sessionResolvers, signInToTrakt, signOutOfSite } = await load()
    stored.set('stub.sessions', JSON.stringify(['trakt']))

    // 1. With an already-attached frame, cloud sign-out invokes clearSession before clearing cookies.
    const clearSession = vi.fn(async () => {})
    const page1 = hiddenFrame({ whoami: async () => 'the page answered', clearSession })
    attach.mockResolvedValueOnce(page1.frame)
    await sessionResolvers.call('trakt', 'whoami', {})

    const clearCookies = vi.fn(async () => {})
    attach.mockResolvedValueOnce({ clearCookies })
    await signOutOfSite('trakt', 'cloud')
    expect(clearSession).toHaveBeenCalledTimes(1)
    expect(clearCookies).toHaveBeenCalledTimes(1)
    expect(attach).toHaveBeenLastCalledWith({ iframe: expect.anything(), domains: ['app.trakt.tv', 'auth.trakt.tv'], cookies: 'persistent' })

    // 2. When no frame is attached, signOutOfSite never attaches a hidden frame or opens an evaluation prompt.
    attach.mockClear()
    attach.mockResolvedValueOnce({ clearCookies })
    await signOutOfSite('trakt', 'cloud')
    expect(attach).toHaveBeenCalledTimes(1)
    expect(attach).toHaveBeenCalledWith({ iframe: expect.anything(), domains: ['app.trakt.tv', 'auth.trakt.tv'], cookies: 'persistent' })

    // 3. After re-signing in, installs send standard { kind: 'serve' } without freshOnly.
    attach.mockResolvedValueOnce({
      backend: () => 'cloud' as const,
      goto: async () => {},
      closed: new Promise(() => {}),
      close: async () => {},
      on: vi.fn(),
      locator: (selector: string) => ({ exists: async () => selector === SIGNED_IN_MARKER }),
      evaluate: async () => true,
    })
    expect(await signInToTrakt()).toBe('authed')

    const page2 = hiddenFrame()
    attach.mockResolvedValueOnce(page2.frame)
    await sessionResolvers.call('trakt', 'whoami', {})
    expect(page2.evaluate).toHaveBeenCalledWith('function () { return "the Trakt page script" }', expect.not.objectContaining({ freshOnly: true }))
  })

  test('signOutOfSite and signInToTrakt rotate stub.trakt.session-gen even without an attached frame and forward it to serve', async () => {
    const { sessionResolvers, signInToTrakt, signOutOfSite } = await load()
    stored.set('stub.sessions', JSON.stringify(['trakt']))
    expect(stored.get('stub.trakt.session-gen')).toBeUndefined()

    const clearCookies = vi.fn(async () => {})
    attach.mockResolvedValueOnce({ clearCookies })
    await signOutOfSite('trakt', 'cloud')
    const genAfterSignOut = stored.get('stub.trakt.session-gen')
    expect(typeof genAfterSignOut).toBe('string')
    expect(genAfterSignOut!.length).toBeGreaterThan(0)

    attach.mockResolvedValueOnce({
      backend: () => 'cloud' as const,
      goto: async () => {},
      closed: new Promise(() => {}),
      close: async () => {},
      on: vi.fn(),
      locator: (selector: string) => ({ exists: async () => selector === SIGNED_IN_MARKER }),
      evaluate: async () => true,
    })
    expect(await signInToTrakt()).toBe('authed')
    const genAfterSignIn = stored.get('stub.trakt.session-gen')
    expect(typeof genAfterSignIn).toBe('string')
    expect(genAfterSignIn).not.toBe(genAfterSignOut)

    const page = hiddenFrame()
    attach.mockResolvedValueOnce(page.frame)
    await sessionResolvers.call('trakt', 'whoami', {})
    expect(page.evaluate).toHaveBeenCalledWith(
      'function () { return "the Trakt page script" }',
      expect.objectContaining({ kind: 'serve', sessionGen: genAfterSignIn }),
    )
  })
})

describe("Crunchyroll's session on this device", () => {
  test("its Log in opens Crunchyroll's own sign in in an FKN window, asking for evaluation up front, connects it here and remembers a sign in", async () => {
    const { trackerSignIns } = await load()
    const goto = vi.fn(async (_url: string, _options?: unknown) => {})
    attach.mockResolvedValueOnce({ backend: () => 'cloud' as const, goto, closed: new Promise(() => {}), close: async () => {}, on: vi.fn(), locator: () => ({ exists: async () => true }) })

    expect(await trackerSignIns.cr!()).toBe('authed')
    expect(attach).toHaveBeenCalledWith({
      window: {},
      domains: CRUNCHYROLL_DOMAINS,
      cookies: 'persistent',
      permissions: [{ category: 'evaluation', reason: CRUNCHYROLL_REASON }],
    })
    expect(goto).toHaveBeenCalledWith(CRUNCHYROLL_LOGIN_URL, expect.objectContaining({ waitUntil: 'commit' }))
    expect(JSON.parse(stored.get('stub.sessions')!)).toEqual(['cr'])
    expect(JSON.parse(stored.get('stub.site-status')!).crunchyroll.state).toBe('signed-in')
  })

  test('an existing history read supplies the plan hint in memory without a second request', async () => {
    const { sessionResolvers } = await load()
    const { siteStatuses, SITE_STATUS_KEY } = await import('../../../src/tracking/site-status')
    stored.set('stub.sessions', JSON.stringify(['cr']))
    const watched = vi.fn(async () => ({ status: 200, body: null, hasPlan: false }))
    attach.mockResolvedValueOnce(hiddenFrame({ watched }).frame)
    expect(await sessionResolvers.call('cr', 'watched', SEASON)).toEqual({ kind: 'response', response: { status: 200, body: null } })
    expect(watched).toHaveBeenCalledOnce()
    expect(attach).toHaveBeenCalledOnce()
    expect(siteStatuses.read('crunchyroll')).toMatchObject({ state: 'signed-in', noPlan: true })
    expect(JSON.parse(stored.get(SITE_STATUS_KEY)!)).toEqual({ crunchyroll: { state: 'signed-in', checkedAt: expect.any(Number) } })
  })

  test('on the cloud its hidden frame is an empty page at www.crunchyroll.com, running the Crunchyroll page script, addressed to that origin', async () => {
    const { sessionResolvers } = await load()
    expect(await sessionResolvers.call('cr', 'watched', SEASON), 'nothing attached for a viewer stub never saw sign in').toEqual({ kind: 'not-connected' })
    expect(attach).not.toHaveBeenCalled()

    stored.set('stub.sessions', JSON.stringify(['cr']))
    const read = { status: 200, body: null, held: { progress: 1, stars: null, watchlisted: false } }
    const page = hiddenFrame({ watched: async () => read })
    attach.mockResolvedValueOnce(page.frame)

    expect(await sessionResolvers.call('cr', 'watched', SEASON)).toEqual({ kind: 'response', response: read })
    expect(attach).toHaveBeenCalledWith(expect.objectContaining({
      domains: CRUNCHYROLL_DOMAINS,
      cookies: 'persistent',
      blank: { url: 'https://www.crunchyroll.com/' },
      permissions: [{ category: 'evaluation', reason: CRUNCHYROLL_REASON }],
    }))
    expect(page.goto).not.toHaveBeenCalled()
    expect(page.evaluate).toHaveBeenCalledWith('function () { return "the Crunchyroll page script" }', expect.objectContaining({ kind: 'serve' }))
    expect(page.postMessage).toHaveBeenCalledWith(expect.objectContaining({ type: SESSION_PORT_MESSAGE }), 'https://www.crunchyroll.com', expect.any(Array))
  })

  test('a sign in stub only remembers connects nothing: one made before signing in to watch turned tracking on still asks for Log in', async () => {
    const { sessionResolvers } = await load()
    stored.set('stub.site-status', JSON.stringify({ crunchyroll: { state: 'signed-in', checkedAt: 1 } }))

    expect(await sessionResolvers.call('cr', 'watched', SEASON)).toEqual({ kind: 'not-connected' })
    expect(attach).not.toHaveBeenCalled()
  })

  test("its sign out from its card in Settings stops the tracker reaching it at once, then removes its cookies from FKN's jar and remembers it, as never signed in to", async () => {
    const { sessionResolvers, signOutOfCrunchyroll } = await load()
    stored.set('stub.sessions', JSON.stringify(['cr', 'anilist']))
    stored.set('stub.site-status', JSON.stringify({ crunchyroll: { state: 'signed-in', checkedAt: 1 } }))
    attach.mockResolvedValueOnce(hiddenFrame({ watched: async () => 'read' }).frame)
    expect(await sessionResolvers.call('cr', 'watched', SEASON)).toEqual({ kind: 'response', response: 'read' })

    const clearCookies = vi.fn(async () => {})
    attach.mockResolvedValueOnce({ clearCookies })
    await signOutOfCrunchyroll()

    expect(await sessionResolvers.call('cr', 'watched', SEASON)).toEqual({ kind: 'not-connected' })
    expect(JSON.parse(stored.get('stub.sessions')!), 'the other site stays connected').toEqual(['anilist'])
    expect(attach).toHaveBeenLastCalledWith({ iframe: expect.anything(), domains: CRUNCHYROLL_DOMAINS, cookies: 'persistent' })
    expect(clearCookies).toHaveBeenCalledTimes(1)
    expect(JSON.parse(stored.get('stub.site-status')!).crunchyroll).toEqual({ state: 'signed-out', checkedAt: expect.any(Number) })
  })

  test('its sign out disconnects even when FKN cannot remove the cookies, and then remembers nothing', async () => {
    const { sessionResolvers, signOutOfCrunchyroll } = await load()
    stored.set('stub.sessions', JSON.stringify(['cr']))
    attach.mockRejectedValueOnce(new Error('FKN is not reachable'))

    await expect(signOutOfCrunchyroll()).rejects.toThrow('FKN is not reachable')
    expect(await sessionResolvers.call('cr', 'watched', SEASON)).toEqual({ kind: 'not-connected' })
    expect(stored.has('stub.site-status')).toBe(false)
  })
})

test("a site connected or disconnected in another document of this browser, as by a sign in in the player's own, is read again here, and no other site is", async () => {
  const page = new EventTarget()
  vi.stubGlobal('addEventListener', page.addEventListener.bind(page))
  const { sessionResolvers } = await load()
  const heard = { anilist: vi.fn(), mal: vi.fn(), cr: vi.fn() }
  for (const [site, listener] of Object.entries(heard)) sessionResolvers.watch(site, listener)
  const written = (key: string, oldValue: string | null, newValue: string) => {
    stored.set(key, newValue)
    page.dispatchEvent(Object.assign(new Event('storage'), { key, oldValue, newValue }))
  }

  written('stub.sessions', JSON.stringify(['anilist']), JSON.stringify(['anilist', 'cr']))
  expect(heard.cr).toHaveBeenCalledTimes(1)
  expect(heard.anilist).not.toHaveBeenCalled()

  written('stub.sessions', JSON.stringify(['anilist', 'cr']), JSON.stringify(['cr']))
  expect(heard.anilist).toHaveBeenCalledTimes(1)
  expect(heard.cr).toHaveBeenCalledTimes(1)

  // turning off AniList's media source, in another tab
  written('stub.sources.disabled', JSON.stringify([]), JSON.stringify(['anilist']))
  expect(heard.anilist).toHaveBeenCalledTimes(1)
  expect(heard.mal).not.toHaveBeenCalled()
})

test('a cross-tab localStorage.clear() reloads all connected sites through createSessionSync', async () => {
  const page = new EventTarget()
  vi.stubGlobal('addEventListener', page.addEventListener.bind(page))
  const { sessionResolvers } = await load()
  const heard = { anilist: vi.fn(), mal: vi.fn(), trakt: vi.fn(), cr: vi.fn() }
  for (const [site, listener] of Object.entries(heard)) sessionResolvers.watch(site, listener)

  stored.clear()
  page.dispatchEvent(Object.assign(new Event('storage'), { key: null, oldValue: null, newValue: null }))

  expect(heard.anilist).toHaveBeenCalledTimes(1)
  expect(heard.mal).toHaveBeenCalledTimes(1)
  expect(heard.trakt).toHaveBeenCalledTimes(1)
  expect(heard.cr).toHaveBeenCalledTimes(1)
})

test('a sign in in another document to a site already connected arrives on the channel, and reads that site again here, and no other', async () => {
  const { sessionResolvers } = await load()
  stored.set('stub.sessions', '["cr"]')
  const heard = { anilist: vi.fn(), mal: vi.fn(), cr: vi.fn() }
  for (const [site, listener] of Object.entries(heard)) sessionResolvers.watch(site, listener)

  new BroadcastChannel(CONNECTED_CHANNEL).postMessage('cr')
  expect(heard.cr).toHaveBeenCalledTimes(1)
  expect(heard.anilist).not.toHaveBeenCalled()
  expect(heard.mal).not.toHaveBeenCalled()
})

// Each tab its own module over the one localStorage and BroadcastChannel. A browser tells every other
// document of a write that changed a value, never the writer and never of a write that changed nothing,
// so a tab writes through a view of its own (`act`), and `hears` hands it what reached it.
describe("Tapas's session on this device", () => {
  const EPISODE_4 = 'en.solo_leveling_comic-2099909'
  const LOGGED_OUT = { kind: 'answered', status: 200, page: '', signedIn: false }

  /** A window on Tapas whose page answers each mark `marks` names, and none other, until the viewer closes it. */
  const tapasWindow = (marks: Record<string, boolean> = {}) => {
    const goto = vi.fn(async (_url: string, _options?: unknown) => {})
    const locator = vi.fn((selector: string) => ({ exists: async () => marks[selector] ?? false }))
    return { login: { backend: () => 'cloud' as const, goto, closed: new Promise(() => {}), close: async () => {}, on: vi.fn(), locator, evaluate: vi.fn() }, goto, locator }
  }

  test.each([true, false])('the reader retries a paused Tapas chapter only on tapas.io and respects the choice (%s)', async allow => {
    vi.stubGlobal('location', new URL('https://stub.fkn.app'))
    stored.set('stub.website-prompts', JSON.stringify({ started: true, deferred: ['tapas', 'trakt'] }))
    const { logInToTapas } = await load()
    const { firstPermissions, prepareSitePermissions } = await import('../../../src/tracking/permission-batch')
    prepareSitePermissions()
    const window = tapasWindow({ '[data-ep-id="2099909"]': true })
    const requestPermissions = vi.fn(async () => [{ allow }])
    attach.mockResolvedValueOnce({ ...window.login, requestPermissions })
    const signing = logInToTapas(EPISODE_4)
    expect(attach).toHaveBeenCalledOnce()
    expect(await signing).toBe('authed')
    expect(requestPermissions).toHaveBeenCalledExactlyOnceWith(
      [{ category: 'evaluation', reason: 'Open chapters' }], { hosts: ['tapas.io'] },
    )
    expect(window.login.evaluate).not.toHaveBeenCalled()
    expect(firstPermissions.deferred('tapas')).toBe(!allow)
    expect(firstPermissions.deferred('trakt')).toBe(true)
  })

  test('on the cloud its hidden frame is an empty page at tapas.io, running the Tapas page script with stub\'s reason, and what a read says of the log in is remembered', async () => {
    const { sessionResolvers } = await load()
    expect(await sessionResolvers.call('tapas', 'episode', { episode: '2099909' }), 'nothing attached before a log in').toEqual({ kind: 'not-connected' })
    expect(attach).not.toHaveBeenCalled()

    stored.set('stub.sessions', JSON.stringify(['tapas']))
    const page = hiddenFrame({ episode: async () => LOGGED_OUT })
    attach.mockResolvedValueOnce(page.frame)

    expect(await sessionResolvers.call('tapas', 'episode', { episode: '2099909' })).toEqual({ kind: 'response', response: LOGGED_OUT })
    expect(attach).toHaveBeenCalledWith(expect.objectContaining({
      domains: ['tapas.io'],
      cookies: 'persistent',
      blank: { url: 'https://tapas.io/' },
      permissions: [{ category: 'evaluation', reason: TAPAS_REASON }],
    }))
    expect(page.goto).not.toHaveBeenCalled()
    expect(page.evaluate).toHaveBeenCalledWith('function () { return "the Tapas page script" }', expect.objectContaining({ kind: 'serve' }))
    expect(page.postMessage).toHaveBeenCalledWith(expect.objectContaining({ type: SESSION_PORT_MESSAGE }), 'https://tapas.io', expect.any(Array))
    expect(JSON.parse(stored.get('stub.site-status')!), 'its state and when, nothing else').toEqual({ tapas: { state: 'signed-out', checkedAt: expect.any(Number) } })
  })

  test('turned off in Settings, its frame goes at once and none is attached until it is back on', async () => {
    const { sessionResolvers } = await load()
    const { setSourceEnabled } = await import('../../../src/sources/disabled-sources')
    stored.set('stub.sessions', JSON.stringify(['tapas']))
    const first = hiddenFrame({ episode: async () => LOGGED_OUT })
    attach.mockResolvedValueOnce(first.frame)
    await sessionResolvers.call('tapas', 'episode', { episode: '2099909' })
    expect(attach).toHaveBeenCalledTimes(1)

    setSourceEnabled('tapas', false)
    expect(await sessionResolvers.call('tapas', 'episode', { episode: '2099909' })).toEqual({ kind: 'not-connected' })
    expect(attach, 'nothing attached while off').toHaveBeenCalledTimes(1)

    // this page's storage here has no removeItem, which turning the last source back on calls
    stored.delete('stub.sources.disabled')
    attach.mockResolvedValueOnce(hiddenFrame({ episode: async () => LOGGED_OUT }).frame)
    expect(await sessionResolvers.call('tapas', 'episode', { episode: '2099909' })).toEqual({ kind: 'response', response: LOGGED_OUT })
    expect(attach, 'its frame was dropped, so it is attached again').toHaveBeenCalledTimes(2)
  })

  test('another platform turned off leaves its frame as it is', async () => {
    const { sessionResolvers } = await load()
    const { setSourceEnabled } = await import('../../../src/sources/disabled-sources')
    stored.set('stub.sessions', JSON.stringify(['tapas']))
    attach.mockResolvedValueOnce(hiddenFrame({ episode: async () => LOGGED_OUT }).frame)
    await sessionResolvers.call('tapas', 'episode', { episode: '2099909' })
    setSourceEnabled('webtoon', false)
    await sessionResolvers.call('tapas', 'episode', { episode: '2099909' })
    expect(attach).toHaveBeenCalledTimes(1)
  })

  test('its log in opens Tapas\'s own log in page for the episode in an FKN window, first thing, asking no card, then connects it and loads its frame afresh', async () => {
    const { logInToTapas, readingLogIns, sessionResolvers } = await load()
    expect(readingLogIns.tapas?.logIn).toBe(logInToTapas)
    stored.set('stub.sessions', JSON.stringify(['tapas']))
    attach.mockResolvedValueOnce(hiddenFrame({ episode: async () => LOGGED_OUT }).frame)
    await sessionResolvers.call('tapas', 'episode', { episode: '2099909' })
    stored.delete('stub.sessions')

    const window = tapasWindow()
    window.login.closed = Promise.resolve()
    attach.mockResolvedValueOnce(window.login)
    const ending = logInToTapas(EPISODE_4)
    expect(attach, 'opened in the click, before anything is awaited').toHaveBeenCalledTimes(2)
    expect(await ending).toBe('closed')
    expect(attach).toHaveBeenLastCalledWith({ window: {}, domains: ['tapas.io', 'www.facebook.com', 'accounts.google.com'], cookies: 'persistent' })
    expect(window.goto).toHaveBeenCalledWith('https://tapas.io/account/signin?from=https://tapas.io/episode/2099909', expect.objectContaining({ waitUntil: 'commit' }))
    expect(JSON.parse(stored.get('stub.sessions')!), 'connected here, so the chapter is read on it').toEqual(['tapas'])
    expect(JSON.parse(stored.get('stub.site-status')!).tapas.state, 'a closed window remembers nothing of a log in').toBe('signed-out')

    attach.mockResolvedValueOnce(hiddenFrame({ episode: async () => LOGGED_OUT }).frame)
    await sessionResolvers.call('tapas', 'episode', { episode: '2099909' })
    expect(attach, 'its frame loaded afresh').toHaveBeenCalledTimes(3)
  })

  test('a log in whose window ends on the episode with no header Log in is remembered as one', async () => {
    const { logInToTapas } = await load()
    const window = tapasWindow({ '[data-ep-id="2099909"]': true })
    attach.mockResolvedValueOnce(window.login)

    expect(await logInToTapas(EPISODE_4)).toBe('authed')
    expect(window.login.evaluate, 'no code of stub\'s in the window').not.toHaveBeenCalled()
    expect(JSON.parse(stored.get('stub.site-status')!).tapas.state).toBe('signed-in')
  })

  test('its unlock opens the episode\'s own Tapas page in the same window, first thing, asking no card, ending once the page lists a picture', async () => {
    const { readingLogIns, unlockOnTapas } = await load()
    expect(readingLogIns.tapas?.unlock).toBe(unlockOnTapas)
    const window = tapasWindow({ '[data-ep-id="2099909"]': true, 'img.content__img': true })
    attach.mockResolvedValueOnce(window.login)

    const ending = unlockOnTapas(EPISODE_4)
    expect(attach, 'opened in the click').toHaveBeenCalledTimes(1)
    expect(await ending).toBe('authed')
    expect(attach).toHaveBeenCalledWith({ window: {}, domains: ['tapas.io', 'www.facebook.com', 'accounts.google.com'], cookies: 'persistent' })
    expect(window.goto).toHaveBeenCalledWith('https://tapas.io/episode/2099909', expect.objectContaining({ waitUntil: 'commit' }))
    expect(window.login.evaluate, 'nothing pressed or run in it').not.toHaveBeenCalled()
    // it connected Tapas as a log in does until the reader offered it only while Tapas is connected (APP-1407): a button
    // kept from before a sign out connected Tapas again with no log in
    expect(stored.get('stub.sessions'), 'nothing connected').toBeUndefined()
  })

  test('its unlock connects nothing; once it ended, but blocked, Tapas\'s frame loads afresh and its watchers hear it', async () => {
    const { readingLogIns, sessionResolvers, unlockOnTapas } = await load()
    stored.set('stub.sessions', JSON.stringify(['tapas']))
    attach.mockResolvedValueOnce(hiddenFrame({ episode: async () => LOGGED_OUT }).frame)
    await sessionResolvers.call('tapas', 'episode', { episode: '2099909' })
    const heard = vi.fn()
    readingLogIns.tapas!.watch(heard)
    expect(readingLogIns.tapas!.isConnected()).toBe(true)

    const { FrameWindowBlockedError } = await import('@fkn/lib')
    attach.mockRejectedValueOnce(new FrameWindowBlockedError())
    expect(await unlockOnTapas(EPISODE_4)).toBe('blocked')
    expect(heard, 'a blocked window changed nothing').not.toHaveBeenCalled()

    const window = tapasWindow()
    window.login.closed = Promise.resolve()
    attach.mockResolvedValueOnce(window.login)
    expect(await unlockOnTapas(EPISODE_4)).toBe('closed')
    expect(heard).toHaveBeenCalledTimes(1)
    expect(JSON.parse(stored.get('stub.sessions')!), 'as it was').toEqual(['tapas'])
    attach.mockResolvedValueOnce(hiddenFrame({ episode: async () => LOGGED_OUT }).frame)
    await sessionResolvers.call('tapas', 'episode', { episode: '2099909' })
    expect(attach, 'its frame loaded afresh').toHaveBeenCalledTimes(4)

    stored.delete('stub.sessions')
    expect(readingLogIns.tapas!.isConnected()).toBe(false)
  })

  test('with the extension, its log in and its unlock are plain popups on the same pages, opened in the click, which connect Tapas once closed', async () => {
    const { logInToTapas, unlockOnTapas } = await load()
    extension.exposed = true
    const popups: { closed: boolean }[] = []
    const open = vi.fn((_url: string, _target: string, _features: string) => popups[popups.push({ closed: false }) - 1])
    vi.stubGlobal('open', open)

    const ending = logInToTapas(EPISODE_4)
    expect(open, 'opened in the click').toHaveBeenCalledWith('https://tapas.io/account/signin?from=https://tapas.io/episode/2099909', '_blank', 'width=500,height=700')
    expect(attach, 'no FKN window').not.toHaveBeenCalled()
    await new Promise(resolve => setTimeout(resolve, 600))
    expect(stored.get('stub.sessions'), 'nothing connected while it is open').toBeUndefined()
    popups[0]!.closed = true
    expect(await ending).toBe('closed')
    expect(JSON.parse(stored.get('stub.sessions')!)).toEqual(['tapas'])

    const unlocking = unlockOnTapas(EPISODE_4)
    expect(open).toHaveBeenLastCalledWith('https://tapas.io/episode/2099909', '_blank', 'width=500,height=700')
    popups[1]!.closed = true
    expect(await unlocking).toBe('closed')
    expect(attach).not.toHaveBeenCalled()
  })

  test('with the extension, a popup the browser blocked is blocked, and connects nothing', async () => {
    const { logInToTapas } = await load()
    extension.exposed = true
    vi.stubGlobal('open', vi.fn(() => null))
    expect(await logInToTapas(EPISODE_4)).toBe('blocked')
    expect(stored.get('stub.sessions')).toBeUndefined()
  })

  test("with the extension, an episode is read in stub's page through @fkn/lib's fetch, on the browser's cookies with stub's reason, and no frame", async () => {
    const { sessionResolvers } = await load()
    extension.exposed = true
    expect(await sessionResolvers.call('tapas', 'episode', { episode: '2099909' }), 'nothing sent before it is connected').toEqual({ kind: 'not-connected' })
    expect(libFetch).not.toHaveBeenCalled()
    stored.set('stub.sessions', JSON.stringify(['tapas']))
    libFetch.mockResolvedValueOnce(new Response('  var pandaConfig = {\n    isSignedIn: true,\n  };\n<div id="episode-2099909" data-ep-id="2099909" data-ep-title="Episode 4">\n<div class="viewer viewer--filtered">'))

    expect(await sessionResolvers.call('tapas', 'episode', { episode: '2099909' })).toEqual({
      kind: 'response',
      response: { kind: 'answered', status: 200, page: '<div data-ep-id="2099909" data-ep-title="Episode 4">\n<div class="viewer--filtered">', signedIn: true },
    })
    expect(libFetch).toHaveBeenCalledWith(expect.stringMatching(/^https:\/\/tapas\.io\/episode\/2099909\?_=[\w-]+$/), { credentials: 'include', redirect: 'manual', reason: TAPAS_REASON })
    expect(attach, 'no frame of tapas.io').not.toHaveBeenCalled()
    expect(JSON.parse(stored.get('stub.site-status')!).tapas.state).toBe('signed-in')

    libFetch.mockRejectedValueOnce(Object.assign(new Error('Permission denied: network on tapas.io (network.fetchCredentialed https://tapas.io)'), { name: 'PermissionDeniedError' }))
    expect(await sessionResolvers.call('tapas', 'episode', { episode: '2099909' }), 'FKN\'s ask refused: as not connected').toEqual({ kind: 'not-connected' })
  })

  test('a window the browser blocked connects nothing', async () => {
    const { logInToTapas } = await load()
    const { FrameWindowBlockedError } = await import('@fkn/lib')
    attach.mockRejectedValueOnce(new FrameWindowBlockedError())
    expect(await logInToTapas(EPISODE_4)).toBe('blocked')
    expect(stored.get('stub.sessions')).toBeUndefined()
  })
})

describe('two tabs', () => {
  const twoTabs = async () => {
    const inboxes: { key: string, oldValue: string | null, newValue: string }[][] = []
    const open = async () => {
      const page = new EventTarget()
      vi.stubGlobal('addEventListener', page.addEventListener.bind(page))
      const tab = await load()
      const inbox: (typeof inboxes)[number] = []
      inboxes.push(inbox)
      const view = {
        getItem: (key: string) => stored.get(key) ?? null,
        setItem: (key: string, newValue: string) => {
          const oldValue = stored.get(key) ?? null
          stored.set(key, newValue)
          if (newValue !== oldValue) for (const other of inboxes) if (other !== inbox) other.push({ key, oldValue, newValue })
        },
      }
      return {
        ...tab,
        act: <T>(run: () => T): T => { vi.stubGlobal('localStorage', view); return run() },
        hears: () => { for (const write of inbox.splice(0)) page.dispatchEvent(Object.assign(new Event('storage'), write)) },
      }
    }
    return [await open(), await open()] as const
  }

  test.each([[['anilist']], [['anilist', 'cr']]])('a Crunchyroll sign in in one, with %j connected, reads Crunchyroll again in the other and leaves an AniList save there untouched', async connected => {
    stored.set('stub.sessions', JSON.stringify(connected))
    const [one, other] = await twoTabs()
    let saved!: (value: string) => void
    const save = vi.fn(() => new Promise<string>(resolve => { saved = resolve }))
    attach.mockResolvedValueOnce(hiddenFrame({ save }).frame)
    const reread = { anilist: vi.fn(), cr: vi.fn() }
    for (const [site, listener] of Object.entries(reread)) other.sessionResolvers.watch(site, listener)
    const saving = other.sessionResolvers.call('anilist', 'save', {}, { once: true })
    await vi.waitFor(() => expect(save).toHaveBeenCalled())

    attach.mockResolvedValueOnce({ backend: () => 'cloud' as const, goto: async () => {}, closed: new Promise(() => {}), close: async () => {}, on: vi.fn(), locator: () => ({ exists: async () => true }) })
    expect(await one.act(() => one.trackerSignIns.cr!())).toBe('authed')
    other.hears()

    saved('saved')
    expect(await saving).toEqual({ kind: 'response', response: 'saved' })
    expect(reread.anilist).not.toHaveBeenCalled()
    expect(reread.cr, 'the other tab heard the sign in').toHaveBeenCalledTimes(1)
  })

  test('an AniList sign out in one reads AniList again in the other, which stops reaching it even after its own sign in', async () => {
    const [one, other] = await twoTabs()
    attach.mockResolvedValueOnce(confirmedAniListWindow())
    expect(await other.act(() => other.trackerSignIns.anilist!())).toBe('authed')
    one.hears()
    const reread = vi.fn()
    other.sessionResolvers.watch('anilist', reread)

    attach.mockResolvedValueOnce({ clearCookies: async () => {} })
    await one.act(() => one.signOutOfSite('anilist', 'cloud'))
    other.hears()

    expect(reread).toHaveBeenCalledTimes(1)
    expect(other.isSiteConnected('anilist')).toBe(false)
    expect(await other.sessionResolvers.call('anilist', 'whoami', {})).toEqual({ kind: 'not-connected' })
  })
})

// @fkn/lib refuses a permission reason over MAX_REASON_LENGTH with a TypeError, and that refusal fails
// the attach itself: the sign in, and every read and save through the frame
test("every site's sign in and hidden frame give FKN a reason it takes", async () => {
  const { MAX_REASON_LENGTH } = await vi.importActual<typeof import('@fkn/lib')>('@fkn/lib')
  const { sessionResolvers, trackerSignIns } = await load()
  const sites = ['anilist', 'mal', 'trakt', 'cr'] as const
  for (const site of sites) {
    attach.mockResolvedValueOnce(closedWindow().login)
    await trackerSignIns[site]!()
  }
  stored.set('stub.sessions', JSON.stringify(sites))
  for (const site of sites) {
    attach.mockResolvedValueOnce(hiddenFrame().frame)
    await sessionResolvers.call(site, 'whoami', {})
  }

  const reasons = attach.mock.calls.flatMap(([options]) => (options as { permissions?: { reason: string }[] }).permissions ?? []).map(({ reason }) => reason)
  expect(reasons).toHaveLength(sites.length * 2)
  // counted as FKN counts it, in code points of the trimmed reason
  for (const reason of reasons) expect(Array.from(reason.trim()).length, reason).toBeLessThanOrEqual(MAX_REASON_LENGTH)
})

// Since @fkn/lib 0.9.42 the jar picks the backend, so the sign-in and the frame that reads its session
// each name it: the app's kept cloud jar on the cloud, the browser's own cookies on the extension.
describe('which jar a session runs on', () => {
  test("with the extension, the sign-in window and the hidden frame both ask for the browser's own cookies", async () => {
    extension.exposed = true
    const { sessionResolvers, trackerSignIns } = await load()
    const window = closedWindow()
    attach.mockResolvedValueOnce(window.login)
    await trackerSignIns.anilist!()
    expect(attach).toHaveBeenLastCalledWith(expect.objectContaining({ window: {}, cookies: 'native' }))

    const page = hiddenFrame()
    attach.mockResolvedValueOnce(page.frame)
    await sessionResolvers.call('anilist', 'whoami', {})
    expect(attach).toHaveBeenLastCalledWith(expect.objectContaining({ domains: ['anilist.co'], cookies: 'native' }))
    // only the render proxy presents a page without loading it, so the extension's frame is sent there
    expect(attach.mock.lastCall?.[0]).not.toHaveProperty('blank')
    expect(page.goto).toHaveBeenCalledWith('https://anilist.co/terms', { waitUntil: 'commit' })

    const traktWindow = closedWindow()
    attach.mockResolvedValueOnce(traktWindow.login)
    await trackerSignIns.trakt!()
    expect(attach).toHaveBeenLastCalledWith(expect.objectContaining({ window: {}, domains: TRAKT_LOGIN_DOMAINS, cookies: 'native' }))

    const traktPage = hiddenFrame()
    attach.mockResolvedValueOnce(traktPage.frame)
    await sessionResolvers.call('trakt', 'whoami', {})
    expect(attach).toHaveBeenLastCalledWith(expect.objectContaining({ domains: ['app.trakt.tv'], cookies: 'native' }))
    expect(attach.mock.lastCall?.[0]).not.toHaveProperty('blank')
    expect(traktPage.goto).toHaveBeenCalledWith('https://app.trakt.tv/robots.txt', { waitUntil: 'commit' })
  })

  test('the control: with no extension, both run on the cloud jar', async () => {
    const { sessionResolvers, trackerSignIns } = await load()
    attach.mockResolvedValueOnce(confirmedAniListWindow())
    expect(await trackerSignIns.anilist!()).toBe('authed')
    expect(attach).toHaveBeenLastCalledWith(expect.objectContaining({ window: {}, cookies: 'persistent' }))

    const page = hiddenFrame()
    attach.mockResolvedValueOnce(page.frame)
    await sessionResolvers.call('anilist', 'whoami', {})
    expect(attach).toHaveBeenLastCalledWith(expect.objectContaining({ domains: ['anilist.co'], cookies: 'persistent', blank: { url: 'https://anilist.co/terms' } }))
    expect(page.goto).not.toHaveBeenCalled()

    const traktWindow = closedWindow()
    attach.mockResolvedValueOnce(traktWindow.login)
    await trackerSignIns.trakt!()
    expect(attach).toHaveBeenLastCalledWith(expect.objectContaining({ window: {}, domains: TRAKT_LOGIN_DOMAINS, cookies: 'persistent' }))
  })
})

// The way out of a site sign in, from the settings page (HOR-225).
describe('signing out of a site', () => {
  const recordFrames = () => {
    const iframes: { removed: boolean }[] = []
    vi.stubGlobal('document', {
      createElement: () => {
        const iframe = { style: {}, removed: false, setAttribute: () => {}, remove: () => { iframe.removed = true } }
        iframes.push(iframe)
        return iframe
      },
      body: { appendChild: () => {} },
      readyState: 'complete',
    })
    return iframes
  }

  test("on the cloud, disconnects the site here, drops its frame, and removes the site's cookies from FKN's jar", async () => {
    const { sessionResolvers, signOutOfSite, isSiteConnected } = await load()
    const iframes = recordFrames()
    stored.set('stub.sessions', JSON.stringify(['anilist', 'mal']))
    const page = hiddenFrame()
    attach.mockResolvedValueOnce(page.frame)
    await sessionResolvers.call('anilist', 'whoami', {})
    expect(isSiteConnected('anilist')).toBe(true)

    const clearCookies = vi.fn(async () => {})
    attach.mockResolvedValueOnce({ clearCookies })
    await signOutOfSite('anilist', 'cloud')

    expect(isSiteConnected('anilist')).toBe(false)
    expect(isSiteConnected('mal'), 'the other site stays connected').toBe(true)
    expect(JSON.parse(stored.get('stub.sessions')!)).toEqual(['mal'])
    expect(attach).toHaveBeenLastCalledWith({ iframe: expect.anything(), domains: ['anilist.co'], cookies: 'persistent' })
    expect(clearCookies).toHaveBeenCalledTimes(1)
    expect(iframes.every(iframe => iframe.removed), "the session frame and the sign out's own frame are both gone").toBe(true)
    expect(await sessionResolvers.call('anilist', 'whoami', {})).toEqual({ kind: 'not-connected' })
  })

  test("Tapas's card: on the cloud its sign out removes tapas.io's cookies alone from FKN's jar and remembers it, with the extension it only disconnects", async () => {
    const { signOutOfSite, isSiteConnected } = await load()
    recordFrames()
    stored.set('stub.sessions', JSON.stringify(['tapas', 'mal']))
    const clearCookies = vi.fn(async () => {})
    attach.mockResolvedValueOnce({ clearCookies })
    await signOutOfSite('tapas', 'cloud')
    expect(isSiteConnected('tapas')).toBe(false)
    expect(isSiteConnected('mal'), 'the other site stays connected').toBe(true)
    expect(attach).toHaveBeenCalledWith({ iframe: expect.anything(), domains: ['tapas.io'], cookies: 'persistent' })
    expect(clearCookies).toHaveBeenCalledTimes(1)
    expect(JSON.parse(stored.get('stub.site-status')!).tapas.state).toBe('signed-out')

    attach.mockClear()
    stored.set('stub.sessions', JSON.stringify(['tapas']))
    stored.delete('stub.site-status')
    await signOutOfSite('tapas', 'extension')
    expect(isSiteConnected('tapas')).toBe(false)
    expect(attach, 'nothing cleared: the browser\'s own session').not.toHaveBeenCalled()
    expect(stored.get('stub.site-status'), 'nothing remembered').toBeUndefined()
  })

  test("Tapas's Sign in in Settings is its log in window, returning to a free episode, leaving a canceled sign-in disconnected; with the extension it only connects", async () => {
    const { signInToTapas } = await load()
    const goto = vi.fn(async (_url: string, _options?: unknown) => {})
    attach.mockResolvedValueOnce({ backend: () => 'cloud' as const, goto, closed: Promise.resolve(), close: async () => {}, on: vi.fn(), locator: () => ({ exists: async () => false }) })
    const ending = signInToTapas()
    expect(attach, 'opened in the click').toHaveBeenCalledWith({ window: {}, domains: ['tapas.io', 'www.facebook.com', 'accounts.google.com'], cookies: 'persistent' })
    expect(await ending).toBe('closed')
    expect(goto).toHaveBeenCalledWith('https://tapas.io/account/signin?from=https://tapas.io/episode/2095753', expect.objectContaining({ waitUntil: 'commit' }))
    expect(stored.has('stub.sessions')).toBe(false)

    stored.delete('stub.sessions')
    extension.exposed = true
    const { ExtensionOperationUnsupportedError } = await import('@fkn/lib')
    attach.mockRejectedValueOnce(new ExtensionOperationUnsupportedError('attachWindow', 3, 'window mode is served by the cloud backend'))
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(await signInToTapas(), 'the extension: Connect').toBe('unsupported')
    expect(JSON.parse(stored.get('stub.sessions')!)).toEqual(['tapas'])
  })

  test("with the extension, only disconnects: the session is the browser's own and FKN clears none of it", async () => {
    extension.exposed = true
    const { signOutOfSite, isSiteConnected } = await load()
    recordFrames()
    stored.set('stub.sessions', JSON.stringify(['mal']))

    await signOutOfSite('mal', 'extension')
    expect(isSiteConnected('mal')).toBe(false)
    expect(attach).not.toHaveBeenCalled()
  })

  test('tells whoever watches the site, so a page showing it reads it again', async () => {
    const { signOutOfSite, watchSite } = await load()
    recordFrames()
    stored.set('stub.sessions', JSON.stringify(['anilist']))
    const heard = vi.fn()
    watchSite('anilist', heard)
    attach.mockResolvedValueOnce({ clearCookies: async () => {} })

    await signOutOfSite('anilist', 'cloud')
    expect(heard).toHaveBeenCalledTimes(1)
  })

  test('disconnects even when FKN cannot remove the cookies, and says the removal failed', async () => {
    const { signOutOfSite, isSiteConnected } = await load()
    recordFrames()
    stored.set('stub.sessions', JSON.stringify(['anilist']))
    attach.mockRejectedValueOnce(new Error('FKN is not reachable'))

    await expect(signOutOfSite('anilist', 'cloud')).rejects.toThrow('FKN is not reachable')
    expect(isSiteConnected('anilist')).toBe(false)
    expect(stored.has('stub.site-status'), 'the session may still be there, so nothing is remembered').toBe(false)
  })

  test('on the cloud, a sign out is remembered as signed out once the cookies are gone, as never signed in to', async () => {
    const { signOutOfSite } = await load()
    recordFrames()
    stored.set('stub.sessions', JSON.stringify(['anilist']))
    stored.set('stub.site-status', JSON.stringify({ anilist: { state: 'signed-in', checkedAt: 1 } }))
    attach.mockResolvedValueOnce({ clearCookies: async () => {} })

    await signOutOfSite('anilist', 'cloud')
    expect(JSON.parse(stored.get('stub.site-status')!).anilist).toEqual({ state: 'signed-out', checkedAt: expect.any(Number) })
  })

  test("with the extension, a disconnect remembers nothing: the browser's session is still there", async () => {
    extension.exposed = true
    const { signOutOfSite } = await load()
    recordFrames()
    stored.set('stub.sessions', JSON.stringify(['mal']))

    await signOutOfSite('mal', 'extension')
    expect(stored.has('stub.site-status')).toBe(false)
  })
})

describe('signing in to a site', () => {
  test.each(['attachWindow', 'openWindow'])('closing AniList on %s leaves the next title disconnected, including after reload', async operation => {
    extension.exposed = true
    extension.operations = ['attachFrame', operation]
    const { signInToAniList, isSiteConnected, sessionResolvers, watchSite } = await load()
    const changed = vi.fn()
    watchSite('anilist', changed)
    attach.mockResolvedValueOnce({ ...closedWindow().login, backend: () => 'extension' })
    const pending = signInToAniList()
    expect(attach).toHaveBeenCalledWith(expect.objectContaining({ window: {}, cookies: 'native' }))
    expect(await pending).toBe('closed')
    expect(isSiteConnected('anilist')).toBe(false)
    expect(changed).not.toHaveBeenCalled()
    expect(stored.has('stub.sessions')).toBe(false)
    expect(await sessionResolvers.call('anilist', 'whoami', {})).toEqual({ kind: 'not-connected' })
    expect(attach).toHaveBeenCalledOnce()
    expect((await load()).isSiteConnected('anilist')).toBe(false)
  })

  test('a refused native window does not grant a connection or start a new read', async () => {
    extension.exposed = true
    extension.operations = ['attachWindow']
    const { trackerSignIns, isSiteConnected } = await load()
    const { ExtensionOperationUnsupportedError } = await import('@fkn/lib')
    attach.mockRejectedValueOnce(new ExtensionOperationUnsupportedError('attachWindow', 10))
    expect(await trackerSignIns.mal!()).toBe('unsupported')
    expect(isSiteConnected('mal')).toBe(false)
    expect(stored.has('stub.sessions')).toBe(false)
  })

  test('a confirmed native AniList login connects, then a canceled retry leaves that session alone', async () => {
    extension.exposed = true
    extension.operations = ['openWindow']
    const { signInToAniList, isSiteConnected, watchSite } = await load()
    attach.mockResolvedValueOnce({ ...confirmedAniListWindow(), backend: () => 'extension' })
    expect(await signInToAniList()).toBe('authed')
    expect(isSiteConnected('anilist')).toBe(true)
    const changed = vi.fn()
    watchSite('anilist', changed)
    attach.mockResolvedValueOnce({ ...closedWindow().login, backend: () => 'extension' })
    expect(await signInToAniList()).toBe('closed')
    expect(isSiteConnected('anilist')).toBe(true)
    expect(changed).not.toHaveBeenCalled()
  })

  test.each([{ operations: null }, { operations: ['attachFrame'] }])('an older extension keeps Connect for an existing session with operations $operations', async ({ operations }) => {
    extension.exposed = true
    extension.operations = operations
    const { signInToAniList, isSiteConnected } = await load()
    const { firstPermissions, prepareSitePermissions } = await import('../../../src/tracking/permission-batch')
    extensionPermissions.mockImplementationOnce(async rows => rows.map(() => ({ allow: false })))
    prepareSitePermissions()
    expect(await firstPermissions.before('anilist')).toBe(false)
    const { ExtensionOperationUnsupportedError } = await import('@fkn/lib')
    attach.mockRejectedValueOnce(new ExtensionOperationUnsupportedError('attachWindow', 3))
    expect(await signInToAniList()).toBe('unsupported')
    expect(isSiteConnected('anilist')).toBe(true)
    expect(await firstPermissions.before('anilist')).toBe(true)
    expect(await firstPermissions.before('mal')).toBe(false)
  })

  test.each(['anilist', 'mal', 'simkl', 'trakt'] as const)('a closed %s login must not connect a new cloud tracker', async site => {
    const { trackerSignIns, sessionResolvers, isSiteConnected } = await load()
    attach.mockResolvedValueOnce(closedWindow().login)
    expect(await trackerSignIns[site]!()).toBe('closed')
    expect(isSiteConnected(site)).toBe(false)
    expect(stored.has('stub.sessions')).toBe(false)
    expect(await sessionResolvers.call(site, 'whoami', {})).toEqual({ kind: 'not-connected' })
    expect(attach).toHaveBeenCalledOnce()
  })

  test('a refused AniList cloud window does not connect a tracker on reload', async () => {
    const { trackerSignIns } = await load()
    const { FrameWindowRefusedError } = await import('@fkn/lib')
    attach.mockRejectedValueOnce(new FrameWindowRefusedError('jar-unreachable'))
    expect(await trackerSignIns.anilist!()).toBe('unsupported')
    expect((await load()).isSiteConnected('anilist')).toBe(false)
  })

  test('canceling a new login leaves an existing AniList viewer alone', async () => {
    const { trackerSignIns, isSiteConnected, watchSite } = await load()
    stored.set('stub.sessions', '["anilist"]')
    const changed = vi.fn()
    watchSite('anilist', changed)
    attach.mockResolvedValueOnce(closedWindow().login)
    expect(await trackerSignIns.anilist!()).toBe('closed')
    expect(isSiteConnected('anilist')).toBe(true)
    expect(changed).not.toHaveBeenCalled()
  })

  test('a sign-in that ends signed in is remembered as signed in', async () => {
    const { trackerSignIns } = await load()
    const close = vi.fn(async () => {})
    attach.mockResolvedValueOnce({
      backend: () => 'cloud' as const,
      goto: async () => {},
      closed: new Promise(() => {}),
      close,
      on: vi.fn(),
      locator: () => ({ exists: async () => false }),
      evaluate: async () => true,
    })

    expect(await trackerSignIns.mal!()).toBe('authed')
    expect(close).toHaveBeenCalledTimes(1)
    expect(JSON.parse(stored.get('stub.site-status')!).mal.state).toBe('signed-in')
  })

  test('a sign-in window the viewer closed remembers nothing', async () => {
    const { trackerSignIns } = await load()
    attach.mockResolvedValueOnce(closedWindow().login)

    expect(await trackerSignIns.anilist!()).toBe('closed')
    expect(stored.has('stub.site-status')).toBe(false)
  })
})

describe('batching permissions across concurrent connected sites', () => {
  test('asks once on the cloud across concurrent connected sites and refuses denied frames cleanly', async () => {
    const { sessionResolvers } = await load()
    const { prepareSitePermissions } = await import('../../../src/tracking/permission-batch')
    stored.set('stub.sessions', JSON.stringify(['mal', 'cr']))
    cloudPermissions.mockImplementationOnce(async rows => rows.map((row: { hosts: string[] }) => ({ allow: row.hosts.includes('myanimelist.net') })))
    prepareSitePermissions()
    const mal = hiddenFrame({ whoami: async () => 'mal-user' })
    attach.mockResolvedValueOnce(mal.frame)

    const [malAnswer, crAnswer] = await Promise.all([
      sessionResolvers.call('mal', 'whoami', undefined),
      sessionResolvers.call('cr', 'whoami', undefined),
    ])

    expect(cloudPermissions).toHaveBeenCalledTimes(1)
    expect(cloudPermissions.mock.calls[0]![0]).toEqual(expect.arrayContaining([
      { category: 'evaluation', hosts: ['myanimelist.net'], reason: 'Read and update your lists' },
      { category: 'evaluation', hosts: CRUNCHYROLL_DOMAINS, reason: 'Play episodes and films' },
    ]))
    expect(attach).toHaveBeenCalledTimes(1)
    expect(malAnswer).toEqual({ kind: 'response', response: 'mal-user' })
    expect(crAnswer).toEqual({ kind: 'not-connected' })
  })

  test('asks once through permissions.request when the extension backend is active', async () => {
    extension.exposed = true
    const { sessionResolvers } = await load()
    const { prepareSitePermissions } = await import('../../../src/tracking/permission-batch')
    stored.set('stub.sessions', JSON.stringify(['mal', 'cr']))
    extensionPermissions.mockImplementationOnce(async rows => rows.map(() => ({ allow: true })))
    prepareSitePermissions()
    const mal = hiddenFrame({ whoami: async () => 'mal-user' })
    const cr = hiddenFrame({ whoami: async () => 'cr-user' })
    attach.mockResolvedValueOnce(mal.frame).mockResolvedValueOnce(cr.frame)

    const [malAnswer, crAnswer] = await Promise.all([
      sessionResolvers.call('mal', 'whoami', undefined),
      sessionResolvers.call('cr', 'whoami', undefined),
    ])

    expect(extensionPermissions).toHaveBeenCalledTimes(1)
    expect(extensionPermissions.mock.calls[0]![0]).toEqual(expect.arrayContaining([
      { category: 'evaluation', hosts: ['myanimelist.net'], reason: 'Read and update your lists' },
      { category: 'evaluation', hosts: CRUNCHYROLL_DOMAINS, reason: 'Play episodes and films' },
    ]))
    expect(cloudPermissions).not.toHaveBeenCalled()
    expect(attach).toHaveBeenCalledTimes(2)
    expect(malAnswer).toEqual({ kind: 'response', response: 'mal-user' })
    expect(crAnswer).toEqual({ kind: 'response', response: 'cr-user' })
  })
})
