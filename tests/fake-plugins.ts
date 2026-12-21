import type { PluginValues } from '../src/plugin-api'
import type { PluginStatus } from '../src/plugins'

import { loadDevice, loadEnabled, loadPluginValues, saveDevice, savePluginValues } from '../src/plugin-list'

// What tests/settings.spec.ts builds the app with in place of src/plugins.ts. FKN never answers there,
// so a real install or connection would wait forever: here each address in SPEC_PLUGINS is installed at
// once and stays in the state written beside it, any other added address reads as connecting, and an
// install of an address not in the table is refused the way FKN refuses one. FKN holds a temporary source
// for this tab in sessionStorage, as its own broker does, so a reload finds it there.

/** An added source that plays its own releases, with no sign in or extension. */
export const FREE_RELEASES = 'npm:@spec/free-releases'

/** An added source like FREE_RELEASES whose releases need an account, and whose `account` answers what SPEC_ACCOUNT_KEY holds. */
export const ACCOUNT_RELEASES = 'npm:@spec/account-releases'
export const SPEC_ACCOUNT_KEY = 'spec.account'

/** An added source that asks for an address and an API key, and writes each `configure` it gets to SPEC_CONFIGURED_KEY in this tab. */
export const CONFIGURED_SOURCE = 'npm:@spec/configured-source'
export const SPEC_CONFIGURED_KEY = 'spec.configured'
export const PANEL_SOURCE = 'npm:@spec/panel'

export const SPEC_PLUGINS: Record<string, Omit<PluginStatus, 'uri'>> = {
  'npm:@spec/anime-source': { state: 'connected', sources: [{ origin: 'spec-anime', name: 'Spec Anime', originUrl: 'https://anime.example' }] },
  'npm:@spec/source-family': {
    state: 'connected',
    sources: [{ origin: 'spec-a', name: 'Spec Releases', originUrl: 'https://releases.example/' }, { origin: 'spec-b', name: 'Spec Batches', originUrl: 'https://batches.example/archive/' }, { origin: 'spec-c', name: 'Spec Archive', originUrl: 'javascript:void(0)' }],
    rejected: [{ origin: 'spec-d', reason: 'declares no catalogue' }],
  },
  // the package tests/watch-stage.spec.ts mounts to play its staged releases
  'npm:@spec/stage-player': { state: 'connected', sources: [{ origin: 'spec-plugin', name: 'Spec Source' }] },
  'npm:@spec/slow-source': { state: 'connecting' },
  'https:still.connecting.spec.test': { state: 'connecting' },
  'npm:@spec/broken-source': { state: 'error' },
  'https:dead.spec.test': { state: 'error' },
  'https:asourcewhosehostnamehasnowheretobreak.spec.test': { state: 'error' },
  // connected once the worker has registered them, below
  [FREE_RELEASES]: { state: 'connecting' },
  [ACCOUNT_RELEASES]: { state: 'connecting' },
  [CONFIGURED_SOURCE]: { state: 'connecting' },
  [PANEL_SOURCE]: { state: 'connecting' },
  'npm:@spec/reader': { state: 'connecting' },
}

const row = (origin: string, id: string, fields: object = {}) => ({
  _id: `${origin}:${id}`, uri: `${origin}:${id}`, origin, id,
  handles: [], categories: [], titles: [], descriptions: [], shortDescriptions: [], covers: [], banners: [], trailers: [], episodes: [], thumbnails: [],
  ...fields,
})

const release = (origin: string, id: string, score: number, media = '900070', episodeNumber = 1) =>
  row(origin, id, { mediaUri: `${origin}:${media}`, episodeNumber, url: `plugin-stream://${id}`, score })

// Registered in the worker itself while added, as src/plugins.ts registers a package's connection, so it is
// asked like any source. It plays its own releases, as a catalog plugin does, and answers Spec Prime
// Film (anilist:900070, tests/fake-fetch.ts) with three releases of its one episode, each ranked in its score
// order, the first with the highest id, and Spec Rated (anilist:900040) with one release of each
// of its first three episodes.
const releasing = (origin: string, name: string, fields: object = {}) => ({
  origin,
  originUrl: `https://${origin}.test`,
  name,
  isApiOnly: false,
  metadataOnly: false,
  play: async () => true,
  ...fields,
  resolvers: {
    Query: {},
    Mutation: {},
    Subscription: {
      media: {
        subscribe: async function* (_: unknown, { input }: { input?: { uri?: string } }) {
          if (/\banilist:900040\b/.test(input?.uri ?? '')) {
            return yield {
              media: row(origin, '900040', {
                handles: [{ relation: 'SAME_AS', node: row('anilist', '900040') }],
                episodes: [1, 2, 3].map(number => release(origin, `900040-${number}`, 0.3, '900040', number)),
              }),
            }
          }
          if (!/\banilist:900070\b/.test(input?.uri ?? '')) return yield { media: null }
          yield {
            media: row(origin, '900070', {
              categories: ['MOVIE'],
              handles: [{ relation: 'SAME_AS', node: row('anilist', '900070') }],
              episodes: [release(origin, '900070-1', 0.3), release(origin, '900070-0b', 0.2999), release(origin, '900070-0a', 0.2998)],
            }),
          }
        },
      },
    },
  },
})

// FKN places a real package over the slot. The rig's package lives here, still reached through
// the worker's real port, and draws a Done button into the same space.
let slot: HTMLElement | undefined
let finishPanel: ((result: 'changed' | 'cancelled') => void) | undefined
let openings = 0
export const showPluginSettings = (uri: string, element: HTMLElement, finish: (failed: boolean) => void) => {
  slot = element
  const id = crypto.randomUUID()
  void import('../src/worker').then(async worker => {
    if (slot !== element) return
    const result = await worker.openRemoteSettings(uri, id)
    if (slot === element) finish(result === 'failed')
  })
  return () => {
    if (slot === element) slot = undefined
    void import('../src/worker').then(worker => worker.closeRemoteSettings(uri, id))
  }
}

const REGISTERED: Record<string, object> = {
  'npm:@spec/many-sources': {
    sources: Array.from({ length: 11 }, (_, i) => releasing('spec-row-' + i, 'Studio ' + (i + 1))),
  },
  'npm:@spec/reader': {
    sources: [{
      origin: 'specbooks', originUrl: 'https://specbooks.test', name: 'Spec Books', isApiOnly: false,
      chapters: async ({ uri, languages }: { uri: string, languages: { language: string } }) => {
        if (!uri.includes('anilist:900180') || !languages.language.startsWith('en')) return []
        return [
          { uri: 'specbooks:a', number: 1, title: 'Opening', language: 'en' },
          { uri: 'specbooks:b', number: 2, title: 'Finale', language: 'en', access: 'paid' },
          { uri: 'specbooks:c', title: 'Additional notes', language: 'en' },
          { uri: 'specbooks:../outside', title: 'Invalid path' },
          { uri: 'other:1', title: 'Unrelated' },
        ]
      },
      read: async () => { throw new Error('Reading belongs to the mounted package') },
    }],
  },
  [PANEL_SOURCE]: releasing('spec-panel', 'Spec Panel', {
    openSettings: () => new Promise<'changed' | 'cancelled'>(resolve => {
      if (!slot) return resolve('cancelled')
      const done = document.createElement('button')
      done.textContent = `Done ${++openings}`
      done.onclick = () => resolve('changed')
      slot.appendChild(done)
      finishPanel = resolve
    }),
    closeSettings: async () => { finishPanel?.('cancelled') },
  }),
  [FREE_RELEASES]: releasing('spec-free', 'Spec Free'),
  [ACCOUNT_RELEASES]: releasing('spec-paid', 'Spec Paid', { access: 'account', account: async () => localStorage.getItem(SPEC_ACCOUNT_KEY) }),
  [CONFIGURED_SOURCE]: releasing('spec-configured', 'Spec Configured', {
    settings: [
      { key: 'address', label: 'Address', kind: 'url', required: true },
      { key: 'apiKey', label: 'API key', kind: 'secret', required: true },
      { key: 'category', label: 'Category', kind: 'text' },
    ],
    configure: async (values: PluginValues) => {
      const before = JSON.parse(sessionStorage.getItem(SPEC_CONFIGURED_KEY) ?? '[]') as PluginValues[]
      sessionStorage.setItem(SPEC_CONFIGURED_KEY, JSON.stringify([...before, values]))
    },
  }),
}

const listeners = new Set<() => void>()
const notify = () => { for (const listener of listeners) listener() }

export const onPluginsChange = (listener: () => void): (() => void) => {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

const SPEC_TEMPORARY_KEY = 'spec.temporary'
const heldForTab = (): string[] => JSON.parse(sessionStorage.getItem(SPEC_TEMPORARY_KEY) ?? '[]')
const holdForTab = (uris: string[]) => sessionStorage.setItem(SPEC_TEMPORARY_KEY, JSON.stringify(uris))
// what this page shows of them, as src/plugins.ts keeps it
const temporary = new Set<string>()

// These fixtures already connect every saved source and have no separate FKN installation.
export const repairLinkedSource = (_uri: string) => {}

export const enabledPluginUris = (): string[] => [...new Set([...loadEnabled(), ...temporary])]

export const pluginStatuses = (): PluginStatus[] => enabledPluginUris().map(uri => ({
  uri,
  ...SPEC_PLUGINS[uri] ?? { state: 'connecting' as const },
  ...temporary.has(uri) ? { temporary: true as const } : {},
}))

/** The localStorage key a spec sets to the packages FKN holds for this app, whichever of its sites installed them. */
export const SPEC_HELD_KEY = 'spec.held'

export const installedPlugins = async (): Promise<{ uri: string, temporary?: true }[]> => [
  ...(JSON.parse(localStorage.getItem(SPEC_HELD_KEY) ?? '[]') as string[]).map(uri => ({ uri })),
  ...heldForTab().map(uri => ({ uri, temporary: true as const })),
]

/** The localStorage key a spec sets to have FKN answer that it cannot hold a source for one tab. */
export const SPEC_NO_TEMPORARY_KEY = 'spec.no-temporary'

export const supportsTemporary = async (): Promise<boolean> => localStorage.getItem(SPEC_NO_TEMPORARY_KEY) === null

export const makeTemporary = async (uri: string): Promise<void> => {
  temporary.add(uri)
  saveDevice(loadDevice().filter(enabled => enabled !== uri))
  holdForTab([...new Set([...heldForTab(), uri])])
  notify()
}

export const showTemporary = (uri: string): void => {
  temporary.add(uri)
  notify()
}

export const installPlugin = async (uri: string): Promise<string | null> => {
  await new Promise(resolve => setTimeout(resolve, 500))
  if (!SPEC_PLUGINS[uri]) throw Object.assign(new Error(`'${uri}' is not an npm package or a local address FKN can install`), { code: 'invalid' })
  saveDevice([...new Set([...loadDevice(), uri])])
  notify()
  return uri
}

// as src/plugins.ts does, `connected` settles once the source connects: a failed one rejects, one still connecting never settles
export const enablePlugin = async (uri: string): Promise<{ uri: string, connected: Promise<void> } | null> => {
  const installed = await installPlugin(uri)
  if (!installed) return null
  const { state } = SPEC_PLUGINS[uri]!
  const connected = state === 'error'
    // what FKN threw on 2026-10-16 for a source installed with its entry file blocked
    ? Promise.reject(new Error(`packages.connect: '${uri}' failed to boot: Failed to load /index.js`))
    : new Promise<void>(resolve => { if (state === 'connected') resolve() })
  connected.catch(() => {})
  return { uri: installed, connected }
}

export const addedByLink = (_uri: string): void => {}

export const disablePlugin = async (uri: string): Promise<void> => {
  temporary.delete(uri)
  holdForTab(heldForTab().filter(held => held !== uri))
  saveDevice(loadDevice().filter(enabled => enabled !== uri))
  savePluginValues(uri, {})
  notify()
}

export const configurePlugin = async (uri: string, values: PluginValues): Promise<void> => {
  savePluginValues(uri, values)
  const { configureRemoteSource } = await import('../src/worker')
  await configureRemoteSource(uri, values)
}

export const addPlugins = async (): Promise<void> => {}

for (const [uri, source] of Object.entries(REGISTERED)) {
  if (!loadEnabled().includes(uri)) continue
  void Promise.all([import('@fkn/lib/packages'), import('../src/worker')]).then(async ([{ attach }, { registerRemoteSource }]) => {
    const { port1, port2 } = new MessageChannel()
    void attach(port1, source)
    const result = await registerRemoteSource(port2, uri, loadPluginValues(uri))
    if ('ok' in result) SPEC_PLUGINS[uri] = { state: 'connected', ...result.ok }
    notify()
  })
}
