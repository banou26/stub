// FIRST: ../../components/dom installs the document @emotion/react reads at module scope.
import { mount, unmount, withIntl } from '../../components/dom'

import { afterEach, beforeEach, describe, expect, test, vi } from 'vite-plus/test'
import { render } from 'preact'
import { act } from 'preact/test-utils'
import { print } from 'graphql'
import { memoryLocation } from 'wouter/memory-location'

const cloudPermissions = vi.hoisted(() => vi.fn())
vi.mock('@fkn/lib', async importOriginal => ({
  ...await importOriginal<typeof import('@fkn/lib')>(),
  cloud: { permissions: { request: cloudPermissions } },
}))

const navigate = vi.fn()
const stored = new Map<string, string>()
let params: { mediaUri: string, episodeUri: string, sourceUri?: string } = {
  mediaUri: 'ag:(anilist:182255)',
  episodeUri: 'ag:(anizip:18886-10,amazon:amzn1.dv.gti.98c,extsrc:9090638)',
}
let media: object | undefined
let backend: 'cloud' | 'extension' = 'cloud'
let detectGate: Promise<unknown> = Promise.resolve()

vi.mock('urql', async () => {
  const { useRef } = await import('preact/hooks')
  return {
    useSubscription: ({ query, variables, pause }: { query: Parameters<typeof print>[0], variables?: { input: { uri?: string, ids?: string[] } }, pause?: boolean }) => {
      const last = useRef<object>({})
      const printed = print(query)
      if (printed.includes('subscription MediaTracking')) return [{}]
      if (printed.includes('subscription StubTrackerStorage')) return [{}]
      const { uri, ids } = variables!.input
      if (uri === undefined) return [{ data: { originPage: { nodes: (ids ?? []).map(id => ({ id, name: id })) } } }]
      if (media !== undefined && !pause) last.current = { data: { media }, operation: { variables } }
      return [last.current]
    },
    useMutation: () => [{}, async () => ({})],
  }
})
vi.mock('wouter', async importOriginal => ({
  ...await importOriginal(),
  useParams: () => params,
  useLocation: () => ['', navigate],
  useSearch: () => '',
}))
vi.mock('../../../../src/worker', () => ({
  remotePicker: async () => null,
  remotePlayer: async (id: string) => id === 'extsrc' ? { pluginUri: 'https:stub.plugins.banou.dev' } : null,
  remoteAccount: async () => undefined,
  remoteCheck: async () => undefined,
  finishSourceCheck: async () => {},
  fetchRemoteCatalogItems: async () => [],
  runRemoteCatalogAction: async () => null,
  findRemoteSubtitles: async () => [],
  loadRemoteSubtitle: async () => '',
  selectRemoteSubtitle: async () => [],
}))
vi.mock('../../../../src/plugins', () => ({
  addPlugins: async () => {},
  pluginStatuses: () => [{ uri: 'https:stub.plugins.banou.dev', state: 'connected', sources: [{ origin: 'extsrc', name: 'ExtSource' }] }],
  onPluginsChange: () => () => {},
}))
vi.mock('../../../../src/party/use-party', () => ({ useParty: () => ({ status: 'idle' }), usePartyMessages: () => {} }))
vi.mock('../../../../src/utils/fkn-backend', () => ({
  detectBackend: async () => { await detectGate; return backend },
  addExtension: async () => true,
  canAddExtension: () => true,
}))
vi.mock('../../../../src/tracking/site-status', () => ({
  siteStatuses: { read: () => ({ state: 'signed-in' }), watch: () => () => {}, record: () => {}, recordSignOut: () => {} },
  recordTrackerAnswers: () => {},
}))
vi.mock('../../../../src/tracking/site-sessions', () => ({ trackerSignInChoices: { read: () => undefined, watch: () => () => {} }, isSiteConnected: () => false }))
vi.mock('../../../../src/router/settings/wiring', () => ({
  crunchyroll: { signIn: async () => 'closed', signOut: async () => {} },
  prime: { signIn: async () => 'closed', signOut: async () => {} },
  sites: { isConnected: () => false, watch: () => () => {}, signIn: async () => 'closed', signOut: async () => {} },
  status: { read: () => ({ state: 'signed-in' }), watch: () => () => {}, refresh: () => {} },
}))
vi.mock('../../../../src/tracking/fkn-cloud-live', () => ({ unlockTracker: async () => false }))
vi.mock('../../../../src/party/bridge', () => ({
  attachPlaybackBridge: () => ({ apply: () => {}, dispose: () => {}, onReport: () => () => {} }),
}))
vi.mock('../../../../src/components/plugin-player', () => ({
  default: ({ release }: { release: { uri: string } }) => <div className="plugin-player" data-uri={release.uri}/>,
}))
vi.mock('../../../../src/components/party-playback', () => ({ default: () => null }))
vi.mock('../../../../src/components/media-tracking', () => ({ default: () => null }))
vi.mock('../../../../src/router/watch/up-next', () => ({ default: () => null }))
vi.mock('../../../../src/sources/crunchyroll/skip-events', () => ({
  crunchyrollEpisodeId: () => undefined,
  skipEventsToChapters: () => [],
  useSkipEvents: () => undefined,
}))
vi.mock('../../../../src/sources/aniskip', () => ({ aniskipUrl: () => undefined }))
vi.mock('../../../../src/embed-tracks', () => ({ embedTracks: () => ({ dispose: () => {} }) }))
vi.mock('../../../../src/embed-relays', () => ({ triedRelaysParams: () => ({}), hearTriedRelays: () => () => {} }))
vi.mock('../../../../src/embed-languages', async importOriginal => ({
  ...await importOriginal<typeof import('../../../../src/embed-languages')>(),
  hearTrackLanguages: () => () => {},
}))
vi.mock('../../../../src/embed-unplayable', () => ({ hearUnplayable: () => () => {} }))
vi.mock('../../../../src/embed-fullscreen', () => ({ serveEmbedFullscreen: () => () => {} }))
vi.mock('../../../../src/embed-episode', () => ({ serveEmbedEpisodeNavigation: () => () => {} }))
vi.mock('../../../../src/embed-subtitles', () => ({ serveEmbedExternalSubtitles: () => () => {} }))
vi.mock('lucide-react', () => Object.fromEntries(
  ['ArrowLeft', 'Captions', 'Check', 'ChevronDown', 'ChevronLeft', 'ChevronRight', 'ChevronsLeft', 'ChevronsRight', 'ChevronsLeftRight', 'ChevronsRightLeft', 'Copy', 'Download', 'ExternalLink', 'Frown', 'Info', 'LayoutGrid', 'List', 'LoaderCircle', 'Meh', 'Minus', 'Music', 'Play', 'Plus', 'Search', 'Share2', 'SlidersHorizontal', 'Smile', 'Sparkles', 'Star', 'X'].map(name => [name, () => null]),
))

vi.stubGlobal('__STUB_EMBED_PAGE__', '/embed.html')
vi.stubGlobal('localStorage', {
  getItem: (key: string) => stored.get(key) ?? null,
  setItem: (key: string, value: string) => { stored.set(key, value) },
  removeItem: (key: string) => { stored.delete(key) },
})

const { default: Watch } = await import('../../../../src/router/watch/index')
const { CRUNCHYROLL_DOMAINS } = await import('../../../../src/sources/crunchyroll/session')
const { firstPermissions } = await import('../../../../src/tracking/permission-batch')
const { CONNECTED_KEY } = await import('../../../../src/tracking/connections')
const { Router } = await import('wouter')

let locationHook = memoryLocation().hook
const watchTree = () => withIntl(<Router hook={locationHook}><Watch/></Router>)
const mountWatch = () => mount(watchTree())
const rerenderWatch = (host: HTMLElement) => render(watchTree(), host)
const primeUrl = 'https://www.amazon.co.jp/gp/video/detail/amzn1.dv.gti.98c'
const primeMedia = {
  uri: 'ag:(anilist:182255)',
  handles: [],
  settled: true,
  episodes: [{
    uri: 'ag:(anizip:18886-10,amazon:amzn1.dv.gti.98c,extsrc:9090638)',
    episodeNumber: 1,
    handles: [
      { relation: 'SAME_AS', node: { uri: 'amazon:amzn1.dv.gti.98c', origin: 'amazon', url: primeUrl } },
      { relation: 'SAME_AS', node: { uri: 'extsrc:9090638', origin: 'extsrc', url: 'plugin-stream://abc' } },
    ],
  }],
}

const hosts: HTMLElement[] = []

beforeEach(() => {
  vi.stubEnv('TZ', 'Asia/Tokyo')
  locationHook = memoryLocation().hook
  params = {
    mediaUri: 'ag:(anilist:182255)',
    episodeUri: 'ag:(anizip:18886-10,amazon:amzn1.dv.gti.98c,extsrc:9090638)',
  }
  media = undefined
  backend = 'cloud'
  detectGate = Promise.resolve()
  stored.clear()
  cloudPermissions.mockReset()
  navigate.mockClear()
})

afterEach(() => {
  while (hosts.length) unmount(hosts.pop()!)
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe('watch permission batching', () => {
  test('a deep link waits for the one startup card and a refused player only asks on Play', async () => {
    media = primeMedia
    params = { ...params, sourceUri: 'amazon:amzn1.dv.gti.98c' }
    stored.set(CONNECTED_KEY, JSON.stringify(['anilist']))
    const decision = Promise.withResolvers<boolean>()
    vi.spyOn(firstPermissions, 'active').mockReturnValue(true)
    const before = vi.spyOn(firstPermissions, 'before').mockReturnValue(decision.promise)
    const retry = vi.spyOn(firstPermissions, 'retry').mockResolvedValueOnce(false).mockResolvedValueOnce(true)
    const host = mountWatch()
    hosts.push(host)
    await act(async () => {})
    const player = () => host.querySelector('iframe[src*="/embed.html"]')
    await vi.waitFor(() => expect(before).toHaveBeenCalledWith('amazon'))
    expect(player()).toBeNull()
    await act(async () => { decision.resolve(false) })
    expect(player()).toBeNull()
    expect(retry).not.toHaveBeenCalled()
    const play = () => host.querySelector<HTMLButtonElement>('.player-container.fix button')!
    await vi.waitFor(() => expect(play()?.textContent).toBe('Play'))
    await act(async () => { play().click() })
    expect(retry).toHaveBeenCalledExactlyOnceWith('amazon', 'cloud')
    expect(player()).toBeNull()
    await act(async () => { play().click() })
    await vi.waitFor(() => expect(player()).not.toBeNull())
    expect(cloudPermissions).not.toHaveBeenCalled()
  })

  test('a player picked after startup and the first tracker read share the pending answer', async () => {
    const decision = Promise.withResolvers<{ allow: boolean }[]>()
    cloudPermissions.mockReturnValueOnce(decision.promise)
    const { firstSites, createFirstPermissions } = await import('../../../../src/tracking/permission-batch')
    const gate = createFirstPermissions(cloudPermissionsForSites, () => localStorage)
    function cloudPermissionsForSites(_backend: unknown, requests: unknown) { return cloudPermissions(requests) }
    gate.start('app', async () => ({ backend: 'cloud', sites: firstSites('stub', 'JP', []) }))
    vi.spyOn(firstPermissions, 'active').mockReturnValue(true)
    vi.spyOn(firstPermissions, 'before').mockImplementation(gate.before)
    const tracker = gate.before('mal')
    const host = mountWatch()
    hosts.push(host)
    await act(async () => {})
    media = primeMedia
    params = { ...params, sourceUri: 'amazon:amzn1.dv.gti.98c' }
    await act(async () => { rerenderWatch(host) })
    await vi.waitFor(() => expect(firstPermissions.before).toHaveBeenCalledWith('amazon'))
    expect(host.querySelector('iframe[src*="/embed.html"]')).toBeNull()
    expect(cloudPermissions).toHaveBeenCalledOnce()
    expect(cloudPermissions.mock.calls[0]![0][1].hosts).toEqual([...CRUNCHYROLL_DOMAINS, 'www.amazon.co.jp'])
    decision.resolve([{ allow: false }, { allow: true }, { allow: false }, { allow: false }])
    expect(await tracker).toBe(false)
    await vi.waitFor(() => expect(host.querySelector('iframe[src*="/embed.html"]')).not.toBeNull())
    expect(cloudPermissions).toHaveBeenCalledOnce()
  })

  test('does not wait for website access when playing through a plugin player', async () => {
    vi.spyOn(firstPermissions, 'active').mockReturnValue(true)
    stored.set(CONNECTED_KEY, JSON.stringify(['mal', 'cr']))
    const askSpy = vi.spyOn(firstPermissions, 'before')
    media = primeMedia
    params = { ...params, sourceUri: 'extsrc:9090638' }

    const host = mountWatch()
    hosts.push(host)
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })

    expect(askSpy).not.toHaveBeenCalled()
    expect(host.querySelector('.plugin-player')).not.toBeNull()
  })

  test('a player with no startup card mounts immediately', async () => {
    const askSpy = vi.spyOn(firstPermissions, 'before')
    media = primeMedia
    params = { ...params, sourceUri: 'amazon:amzn1.dv.gti.98c' }

    const host = mountWatch()
    hosts.push(host)
    await act(async () => {})

    expect(askSpy).not.toHaveBeenCalled()
    expect(host.querySelector('iframe[src*="/embed.html"]')).not.toBeNull()
  })
})
