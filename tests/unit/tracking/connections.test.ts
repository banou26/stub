// A site is reached with the viewer's session only once they connected it on this device, and a sign in
// is what connects it.
import { describe, expect, test, vi } from 'vite-plus/test'

import type { SessionFrames } from '../../../src/tracking/session-frames'
import type { PageApi } from '../../../src/tracking/site-session'

import { CONNECTED_KEY, createConnections, disconnectAndReload, signInAndConnect, siteSessionResolvers } from '../../../src/tracking/connections'

const memoryStorage = (initial: Record<string, string> = {}) => {
  const values = new Map(Object.entries(initial))
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value) },
    values,
  }
}

// the other documents of this browser, which no test here has
const channel = { postMessage: () => {} }

/** Connections over a storage of their own, which keeps what it is given as a page's localStorage does. */
const pageConnections = () => {
  const storage = memoryStorage()
  return createConnections(() => storage, channel)
}

const RESPONSE = { status: 200, body: { data: { Viewer: { id: 7 } } }, rateLimit: { limit: null, remaining: null, reset: null, retryAfter: null } }

/** Frames holding one page per site, each serving the api `pages` gives it. */
const fakeFrames = (pages: Record<string, PageApi> = { anilist: { graphql: async () => RESPONSE } }) => {
  const use = vi.fn(async <T>(site: string, call: (api: PageApi) => Promise<T>, _options?: unknown) => call(pages[site]!))
  const reload = vi.fn()
  const reattach = vi.fn()
  const watch = vi.fn(() => () => {})
  return { frames: { use, reload, reattach, watch } as unknown as SessionFrames<PageApi>, use, reload, reattach }
}

/**
 * What @fkn/lib rejects with when the viewer did not let FKN run stub's page on a site: Not now on the cloud's
 * card (0.9.68), a denied or dismissed Evaluation sheet on the extension.
 */
const REFUSALS = ['LocatorDeniedError', 'PermissionDeniedError']

describe('the sessions the worker reaches', () => {
  test('a pending call cannot reach the replacement session while its frame is attaching', async () => {
    const { frames, use } = fakeFrames()
    const connections = pageConnections()
    connections.connect('anilist')
    const stop = vi.fn()
    let switched!: () => void
    vi.mocked(frames.watch).mockImplementation((_site, change) => { switched = change; return stop })
    const graphql = vi.fn(async () => RESPONSE)
    const attaching = Promise.withResolvers<void>()
    use.mockImplementationOnce(async (_site, call) => {
      await attaching.promise
      return call({ graphql })
    })
    const call = siteSessionResolvers(frames, connections).call('anilist', 'graphql', {}, { once: true })
    await vi.waitFor(() => expect(use).toHaveBeenCalledOnce())
    switched?.()
    attaching.resolve()
    expect(await call).toEqual({ kind: 'not-connected' })
    expect(graphql).not.toHaveBeenCalled()
    expect(stop).toHaveBeenCalledOnce()
  })

  test('an account-only tracker can be read without copying its name into this browser', async () => {
    const { frames, use } = fakeFrames()
    const device = pageConnections()
    const session = new AbortController()
    const resolver = siteSessionResolvers(frames, device, {
      account: site => site === 'anilist' ? session.signal : undefined,
    })
    expect(await resolver.call('anilist', 'graphql', {})).toEqual({ kind: 'response', response: RESPONSE })
    expect(device.isConnected('anilist')).toBe(false)
    expect(await resolver.call('mal', 'whoami', {})).toEqual({ kind: 'not-connected' })
    session.abort()
    expect(await resolver.call('anilist', 'graphql', {})).toEqual({ kind: 'not-connected' })
    expect(use).toHaveBeenCalledOnce()
  })

  test('a tracker answer arriving after an account switch is discarded', async () => {
    const reply = Promise.withResolvers<unknown>()
    const graphql = vi.fn(() => reply.promise)
    const { frames } = fakeFrames({ anilist: { graphql } })
    const session = new AbortController()
    const device = pageConnections()
    device.connect('anilist')
    const resolver = siteSessionResolvers(frames, device, { account: () => session.signal })
    const result = resolver.call('anilist', 'graphql', {})
    await vi.waitFor(() => expect(graphql).toHaveBeenCalledOnce())
    session.abort()
    reply.resolve(RESPONSE)
    expect(await result).toEqual({ kind: 'not-connected' })
  })

  test('a pending write cannot start on a new account after the old frame was dropped', async () => {
    const write = vi.fn(async () => 'done')
    const { frames } = fakeFrames({ anilist: { write } })
    const session = new AbortController()
    const device = pageConnections()
    device.connect('anilist')
    const resolver = siteSessionResolvers(frames, device, {
      account: () => session.signal,
      inPage: async () => { session.abort(); return undefined },
    })
    expect(await resolver.call('anilist', 'write', {}, { once: true })).toEqual({ kind: 'not-connected' })
    expect(write).not.toHaveBeenCalled()
  })

  test('answer not-connected, and attach nothing, until the viewer connected the site here', async () => {
    const { frames, use } = fakeFrames()
    const connections = pageConnections()
    const resolvers = siteSessionResolvers(frames, connections)

    expect(await resolvers.call('anilist', 'graphql', { query: 'query { Viewer { id } }' })).toEqual({ kind: 'not-connected' })
    expect(use).not.toHaveBeenCalled()

    connections.connect('anilist')
    expect(await resolvers.call('anilist', 'graphql', { query: 'query { Viewer { id } }' })).toEqual({ kind: 'response', response: RESPONSE })
    expect(use).toHaveBeenCalledTimes(1)
  })

  test("a call runs the named method on the named site's page, and on no other site's", async () => {
    const whoami = vi.fn(async (arg: object) => ({ answered: 'mal', arg }))
    const graphql = vi.fn(async () => RESPONSE)
    const { frames, use } = fakeFrames({ anilist: { graphql }, mal: { whoami } })
    const connections = pageConnections()
    connections.connect('mal')
    connections.connect('anilist')
    const resolvers = siteSessionResolvers(frames, connections)

    expect(await resolvers.call('mal', 'whoami', { a: 1 }, { once: true })).toEqual({ kind: 'response', response: { answered: 'mal', arg: { a: 1 } } })
    expect(use).toHaveBeenCalledWith('mal', expect.any(Function), { once: true, method: 'whoami' })
    expect(graphql).not.toHaveBeenCalled()

    await expect(resolvers.call('anilist', 'whoami', {}), "a method the site's page does not serve").rejects.toThrow('The anilist page serves no whoami')
    expect(whoami).toHaveBeenCalledTimes(1)
  })

  test.each(REFUSALS)("answer not-connected for a site FKN was not let run stub's page on (%s), as for one never connected", async name => {
    const { frames, use } = fakeFrames()
    use.mockRejectedValueOnce(Object.assign(new Error('the user did not grant evaluation here'), { name }))
    const connections = pageConnections()
    connections.connect('anilist')

    expect(await siteSessionResolvers(frames, connections).call('anilist', 'graphql', { query: 'query { Viewer { id } }' })).toEqual({ kind: 'not-connected' })
  })

  test('answer not-connected, and attach nothing, for a site the viewer turned off, connected or not', async () => {
    const episode = vi.fn(async () => ({ kind: 'redirect' }))
    const { frames, use } = fakeFrames({ tapas: { episode }, anilist: { graphql: async () => RESPONSE } })
    const connections = pageConnections()
    connections.connect('tapas')
    connections.connect('anilist')
    const off = new Set(['tapas'])
    const resolvers = siteSessionResolvers(frames, connections, { off: site => off.has(site) })

    expect(await resolvers.call('tapas', 'episode', { episode: '2099909' })).toEqual({ kind: 'not-connected' })
    expect(use).not.toHaveBeenCalled()
    expect(await resolvers.call('anilist', 'graphql', {}), 'another site').toEqual({ kind: 'response', response: RESPONSE })
    off.clear()
    expect(await resolvers.call('tapas', 'episode', { episode: '2099909' }), 'the control: back on').toEqual({ kind: 'response', response: { kind: 'redirect' } })
    expect(episode).toHaveBeenCalledTimes(1)
  })

  test("a site whose page script runs in stub's own page on this backend is called there, never on a frame, and only once connected", async () => {
    const framed = vi.fn(async () => ({ kind: 'redirect' }))
    const own = vi.fn(async (arg: unknown) => ({ kind: 'answered', status: 200, page: '', arg }))
    const { frames, use } = fakeFrames({ tapas: { episode: framed } })
    const connections = pageConnections()
    const inPage = vi.fn(async (site: string) => site === 'tapas' ? { episode: own } : undefined)
    const resolvers = siteSessionResolvers(frames, connections, { inPage })

    expect(await resolvers.call('tapas', 'episode', { episode: '2099909' })).toEqual({ kind: 'not-connected' })
    expect(own, 'nothing sent before it is connected').not.toHaveBeenCalled()
    connections.connect('tapas')
    expect(await resolvers.call('tapas', 'episode', { episode: '2099909' })).toEqual({ kind: 'response', response: { kind: 'answered', status: 200, page: '', arg: { episode: '2099909' } } })
    expect([use, framed].map(call => call.mock.calls.length), 'no frame').toEqual([0, 0])
    own.mockRejectedValueOnce(Object.assign(new Error('Permission denied: network on tapas.io'), { name: 'PermissionDeniedError' }))
    expect(await resolvers.call('tapas', 'episode', { episode: '2099909' }), 'the viewer refused FKN\'s ask: as not connected').toEqual({ kind: 'not-connected' })
    inPage.mockResolvedValue(undefined)
    expect(await resolvers.call('tapas', 'episode', { episode: '2099909' }), 'the control: on the other backend, its frame').toEqual({ kind: 'response', response: { kind: 'redirect' } })
    expect(use).toHaveBeenCalledTimes(1)
  })

  // Mutation: reload instead, and every reattach tells the watchers, so every tracker forgets and reads again.
  test("a reattach drops that site's frame and tells no watcher", async () => {
    const { frames, reload, reattach } = fakeFrames()
    await siteSessionResolvers(frames, pageConnections()).reattach('anilist')

    expect(reattach).toHaveBeenCalledWith('anilist')
    expect(reload).not.toHaveBeenCalled()
  })

  test('reject on any other failure of the page, so the tracker says it failed', async () => {
    const { frames, use } = fakeFrames()
    const connections = pageConnections()
    connections.connect('anilist')
    const resolvers = siteSessionResolvers(frames, connections)

    use.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    await expect(resolvers.call('anilist', 'graphql', { query: 'query { Viewer { id } }' })).rejects.toThrow('Failed to fetch')
    use.mockRejectedValueOnce(new Error('https://anilist.co did not answer within 30 s'))
    await expect(resolvers.call('anilist', 'graphql', { query: 'query { Viewer { id } }' })).rejects.toThrow('did not answer')
  })

  test('a connection is kept for the next page, and a site stays apart from another', () => {
    const storage = memoryStorage()
    createConnections(() => storage, channel).connect('anilist')
    expect(JSON.parse(storage.values.get(CONNECTED_KEY)!)).toEqual(['anilist'])

    const nextPage = createConnections(() => storage, channel)
    expect(nextPage.isConnected('anilist')).toBe(true)
    expect(nextPage.isConnected('mal')).toBe(false)
  })

  test('a connect of a site already connected is told on the channel, and one that changes the list is not', () => {
    const storage = memoryStorage({ [CONNECTED_KEY]: JSON.stringify(['anilist']) })
    const told = { postMessage: vi.fn() }
    const connections = createConnections(() => storage, told)

    connections.connect('mal')
    connections.disconnect('mal')
    expect(told.postMessage, 'the storage event tells the other documents').not.toHaveBeenCalled()

    connections.connect('anilist')
    expect(told.postMessage.mock.calls).toEqual([['anilist']])
    expect(JSON.parse(storage.values.get(CONNECTED_KEY)!)).toEqual(['anilist'])
  })

  test('a storage that refuses still connects for this page', () => {
    const connections = createConnections(() => { throw new Error('SecurityError: storage is blocked') }, channel)
    connections.connect('anilist')
    expect(connections.isConnected('anilist')).toBe(true)
  })
})

describe('a sign in', () => {
  test('connects the site and loads its page afresh once the window says signed in', async () => {
    const { frames, reload } = fakeFrames()
    const connections = pageConnections()

    expect(await signInAndConnect('anilist', async () => 'authed', { frames, connections })).toBe('authed')
    expect(connections.isConnected('anilist')).toBe(true)
    expect(reload).toHaveBeenCalledWith('anilist')
  })

  test.each(['closed', 'unsupported'] as const)('only an explicit browser connection can use an existing session on %s', async outcome => {
    const { frames, reload } = fakeFrames()
    const connections = pageConnections()

    await signInAndConnect('anilist', async () => outcome, { frames, connections })
    expect(connections.isConnected('anilist')).toBe(false)
    expect(reload).not.toHaveBeenCalled()
    await signInAndConnect('anilist', async () => outcome, { frames, connections, useExisting: true })
    expect(connections.isConnected('anilist')).toBe(true)
    expect(reload).toHaveBeenCalledTimes(1)
  })

  test('a window the browser refused connects nothing', async () => {
    const { frames, reload } = fakeFrames()
    const connections = pageConnections()

    expect(await signInAndConnect('anilist', async () => 'blocked', { frames, connections })).toBe('blocked')
    expect(connections.isConnected('anilist')).toBe(false)
    expect(reload).not.toHaveBeenCalled()
  })

  test('opens the window before anything is awaited, inside the click', () => {
    const { frames } = fakeFrames()
    const signIn = vi.fn(() => new Promise<'authed'>(() => {}))
    void signInAndConnect('anilist', signIn, { frames, connections: pageConnections() })
    expect(signIn).toHaveBeenCalledTimes(1)
  })
})

// The way back from a sign in (HOR-225): stub stops reaching the site with the viewer's session on this
// device, and every tracker answer is read again.
describe('a disconnect', () => {
  test('forgets the site on this device and keeps every other one', () => {
    const storage = memoryStorage({ [CONNECTED_KEY]: JSON.stringify(['anilist', 'mal']) })
    const connections = createConnections(() => storage, channel)
    connections.disconnect('anilist')

    expect(connections.isConnected('anilist')).toBe(false)
    expect(connections.isConnected('mal')).toBe(true)
    expect(JSON.parse(storage.values.get(CONNECTED_KEY)!)).toEqual(['mal'])
    expect(createConnections(() => storage, channel).isConnected('anilist'), 'the next page reads it gone too').toBe(false)
  })

  test('undoes a connection made on this page, and a sign in after it connects again', () => {
    const storage = memoryStorage()
    const connections = createConnections(() => storage, channel)
    connections.connect('anilist')
    connections.disconnect('anilist')
    expect(connections.isConnected('anilist')).toBe(false)

    connections.connect('anilist')
    expect(connections.isConnected('anilist')).toBe(true)
    expect(JSON.parse(storage.values.get(CONNECTED_KEY)!)).toEqual(['anilist'])
  })

  test('a storage that refuses the write still disconnects for this page', () => {
    const values = new Map([[CONNECTED_KEY, JSON.stringify(['anilist'])]])
    const connections = createConnections(() => ({
      getItem: (key: string) => values.get(key) ?? null,
      setItem: () => { throw new Error('QuotaExceededError') },
    }), channel)
    connections.disconnect('anilist')
    expect(connections.isConnected('anilist')).toBe(false)
  })

  test('drops the frame, so the worker hears it and asks again, and attaches nothing after', async () => {
    const { frames, use, reload } = fakeFrames()
    const storage = memoryStorage({ [CONNECTED_KEY]: JSON.stringify(['anilist']) })
    const connections = createConnections(() => storage, channel)
    const resolvers = siteSessionResolvers(frames, connections)

    disconnectAndReload('anilist', { frames, connections })
    expect(reload).toHaveBeenCalledWith('anilist')
    expect(await resolvers.call('anilist', 'graphql', { query: 'query { Viewer { id } }' })).toEqual({ kind: 'not-connected' })
    expect(use).not.toHaveBeenCalled()
  })
})
