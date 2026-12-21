import { afterEach, expect, test, vi } from 'vite-plus/test'
import { ACCOUNT_PLUGINS_KEY, ACCOUNT_VALUES_KEY, ENABLED_PLUGINS_KEY, PLUGIN_VALUES_KEY } from '../../src/plugin-list'

const source = 'https:catalogue.example'
const other = 'npm:@example/library'
const fkn = vi.hoisted(() => ({
  list: vi.fn(), install: vi.fn(), connect: vi.fn(), uninstall: vi.fn(async () => {}),
  supportsTemporary: async () => true,
}))
const worker = vi.hoisted(() => ({
  registerRemoteSource: vi.fn(async () => ({ ok: { sources: [], settings: [], rejected: [] } })),
  unregisterRemoteSource: vi.fn(async () => {}),
  configureRemoteSource: vi.fn(async () => {}),
}))
const account = vi.hoisted(() => ({ change: () => {}, availability: 'unknown' }))
vi.mock('@fkn/lib', () => ({ packages: fkn, shell: { isAppTab: async () => false } }))
vi.mock('../../src/worker', () => worker)
vi.mock('../../src/tracking/fkn-cloud-live', () => ({
  trackerCloud: { availability: async () => account.availability }, unlockTracker: async () => false,
  onTrackerAccountChange: (fn: () => void) => { account.change = fn },
}))

const missing = () => Object.assign(new Error('missing package'), { code: 'not-installed' })
const running = () => ({ port: {}, closed: new Promise<void>(() => {}) })

async function open({ type = 'navigate', framed = false, signedOut = false, saved = [source, other], query = [source, other] } = {}) {
  vi.resetModules()
  // Each load stands for another document. Its install-once marker is non-configurable.
  const key = Symbol('test plugin URL')
  const original = Symbol.for
  vi.spyOn(Symbol, 'for').mockImplementation(name => name === 'stub_plugin_url' ? key : original(name))
  const values = new Map([
    [ENABLED_PLUGINS_KEY, JSON.stringify(saved)],
    [PLUGIN_VALUES_KEY, JSON.stringify({ [source]: { locale: 'fr' } })],
  ])
  if (signedOut) {
    values.clear()
    values.set(ACCOUNT_PLUGINS_KEY, JSON.stringify(saved))
    values.set(ACCOUNT_VALUES_KEY, JSON.stringify({ [source]: { locale: ['private value', 1] } }))
  }
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
  })
  const page = new URL('https://stub.fkn.app/watch/ag:(show:1)/ag:(show:1-1)?plugins=' + query.join(','))
  vi.stubGlobal('location', page)
  vi.stubGlobal('history', { state: null, pushState: vi.fn(), replaceState: (_: unknown, __: string, url: string) => { page.href = url } })
  vi.stubGlobal('window', globalThis)
  vi.stubGlobal('top', framed ? {} : globalThis)
  vi.stubGlobal('addEventListener', vi.fn())
  vi.spyOn(performance, 'getEntriesByType').mockReturnValue([{ type } as PerformanceNavigationTiming])
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  await import('../../src/plugin-url')
  return { ...await import('../../src/plugins'), page, values }
}

afterEach(() => {
  account.availability = 'unknown'
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

test('a pasted link repairs a saved source missing from FKN once, leaving its healthy sibling and saved settings alone', async () => {
  const held = new Set([other])
  fkn.connect.mockImplementation(async (uri: string) => { if (!held.has(uri)) throw missing(); return running() })
  const checking = Promise.withResolvers<void>()
  fkn.list.mockImplementation(async () => { await checking.promise; return [...held].map(uri => ({ uri })) })
  fkn.install.mockImplementation(async (uri: string) => { held.add(uri); return { uri } })
  const { pluginStatuses, page, values } = await open()
  checking.resolve()
  await vi.waitFor(() => expect(pluginStatuses().map(row => row.state)).toEqual(['connected', 'connected']))
  expect(fkn.install).toHaveBeenCalledExactlyOnceWith(source, { noConfirm: true })
  expect(fkn.connect).toHaveBeenCalledTimes(3)
  expect(fkn.uninstall).not.toHaveBeenCalled()
  expect(page.searchParams.get('plugins')?.split(',')).toContain(source)
  expect(values.get(PLUGIN_VALUES_KEY)).toContain('fr')
  expect(worker.registerRemoteSource).toHaveBeenCalledWith(expect.anything(), source, { locale: 'fr' })
})

test.each([{ type: 'back_forward' }, { type: 'reload' }, { framed: true }, { query: [other] }])('a saved source stays removed on %o', async options => {
  fkn.connect.mockImplementation(async (uri: string) => { if (uri === source) throw missing(); return running() })
  const checking = Promise.withResolvers<{ uri: string }[]>()
  fkn.list.mockReturnValue(checking.promise)
  const { enabledPluginUris } = await open(options)
  checking.resolve([{ uri: other }])
  await vi.waitFor(() => expect(enabledPluginUris()).toEqual([other]))
  expect(fkn.install).not.toHaveBeenCalled()
})

test('a deliberate removal while the missing install is checked wins over the link', async () => {
  const answer = Promise.withResolvers<[]>()
  fkn.connect.mockRejectedValue(missing())
  fkn.list.mockReturnValue(answer.promise)
  const { disablePlugin, enabledPluginUris } = await open({ saved: [source], query: [source] })
  await vi.waitFor(() => expect(fkn.list).toHaveBeenCalled())
  await disablePlugin(source)
  answer.resolve([])
  await new Promise(resolve => setTimeout(resolve))
  expect(enabledPluginUris()).toEqual([])
  expect(fkn.install).not.toHaveBeenCalled()
})

test('signed out with an old account list, keep only the explicitly linked identity for this tab and drop old settings', async () => {
  const checking = Promise.withResolvers<void>()
  fkn.list.mockImplementation(async () => { await checking.promise; return [] })
  fkn.connect.mockRejectedValue(missing())
  fkn.install.mockImplementation(async (uri: string) => {
    fkn.connect.mockResolvedValue(running())
    return { uri, temporary: true }
  })
  const { checkSources, pluginStatuses, values } = await open({ signedOut: true, query: [source] })
  account.availability = 'disconnected'
  await checkSources()
  checking.resolve()
  await vi.waitFor(() => expect(pluginStatuses()).toMatchObject([{ uri: source, temporary: true, state: 'connected' }]))
  expect(fkn.install).toHaveBeenCalledExactlyOnceWith(source, expect.objectContaining({ temporary: true }))
  expect(values.has(ACCOUNT_PLUGINS_KEY)).toBe(false)
  expect(values.has(ACCOUNT_VALUES_KEY)).toBe(false)
  expect(values.has(ENABLED_PLUGINS_KEY)).toBe(false)
  expect(worker.registerRemoteSource).toHaveBeenCalledExactlyOnceWith(expect.anything(), source, {})
})

test('switching accounts while FKN checks the installation cannot give the next account a missing source', async () => {
  const checking = Promise.withResolvers<[]>()
  fkn.list.mockReturnValue(checking.promise)
  fkn.connect.mockRejectedValue(missing())
  const { enabledPluginUris } = await open({ saved: [source], query: [source] })
  account.change()
  checking.resolve([])
  await vi.waitFor(() => expect(enabledPluginUris()).toEqual([]))
  expect(fkn.install).not.toHaveBeenCalled()
})

test('a failed repair keeps saved settings for a manual retry without looping', async () => {
  const answer = Promise.withResolvers<[]>()
  fkn.connect.mockRejectedValue(missing())
  fkn.list.mockReturnValue(answer.promise)
  fkn.install.mockRejectedValue(new Error('offline'))
  const { pluginStatuses, values } = await open({ saved: [source], query: [source] })
  answer.resolve([])
  await vi.waitFor(() => expect(pluginStatuses()).toEqual([{ uri: source, state: 'error' }]))
  expect(values.get(PLUGIN_VALUES_KEY)).toContain('fr')
  expect(fkn.install).toHaveBeenCalledOnce()
  expect(fkn.uninstall).not.toHaveBeenCalled()
})

test('a removal made during the repair also releases a late install, with no second connection', async () => {
  const checking = Promise.withResolvers<[]>()
  const installing = Promise.withResolvers<{ uri: string }>()
  fkn.connect.mockRejectedValue(missing())
  fkn.list.mockReturnValue(checking.promise)
  fkn.install.mockReturnValue(installing.promise)
  const { disablePlugin, enabledPluginUris } = await open({ saved: [source], query: [source] })
  checking.resolve([])
  await vi.waitFor(() => expect(fkn.install).toHaveBeenCalledOnce())
  await disablePlugin(source)
  installing.resolve({ uri: source })
  await vi.waitFor(() => expect(fkn.uninstall).toHaveBeenCalledTimes(2))
  expect(enabledPluginUris()).toEqual([])
  expect(fkn.connect).toHaveBeenCalledOnce()
})
