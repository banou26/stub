// FIRST: ./dom installs the document @emotion/react reads at module scope.
import { button, mount, unmount, withIntl } from '../components/dom'

import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'
import { DEFAULT_PLAY_ORDER } from '../../../src/sources/play-order'
import { act } from 'preact/test-utils'

import type { PluginStatus } from '../../../src/plugins'
import type { AccountsProps } from '../../../src/router/settings/accounts'

// The Sources category of the settings page: a card for every source stub ships with or an added
// package registered, each with its switches and its sign-in. Added package rows live in Plugins.
// FKN is faked: the plugin runtime is replaced by a list in memory, and this browser's storage by a
// map. tests/unit/router/settings-accounts.test.tsx covers the sign-ins themselves.

const fake = vi.hoisted(() => ({
  statuses: [] as PluginStatus[],
  listeners: new Set<() => void>(),
}))
const calls = vi.hoisted(() => ({
  disablePlugin: vi.fn(async (_uri: string) => {}),
}))
// lucide-react is CommonJS and requires react under node; no behaviour here
vi.mock('lucide-react', () => Object.fromEntries(
  ['ChevronDown', 'ChevronUp', 'Eye', 'EyeOff', 'GripVertical', 'Search', 'X']
    .map(name => [name, () => null]),
))
vi.mock('../../../src/plugins', () => ({
  pluginStatuses: () => fake.statuses,
  onPluginsChange: (listener: () => void) => {
    fake.listeners.add(listener)
    return () => { fake.listeners.delete(listener) }
  },
  ...calls,
}))

const { SourcesSection } = await import('../../../src/router/settings/sources')
const { builtInSources } = await import('../../../src/sources/built-in')
const { DISABLED_SOURCES_KEY } = await import('../../../src/sources/disabled-sources')
const { HIDDEN_ICONS_KEY } = await import('../../../src/sources/hidden-icons')
const { DEFAULT_MERGE_ORDER } = await import('../../../src/sources/merge-order')

const ACCOUNTS: AccountsProps = {
  backend: 'cloud',
  crunchyroll: { signIn: async () => 'authed', signOut: async () => {} },
  prime: { signIn: async () => 'authed', signOut: async () => {} },
  sites: { isConnected: () => false, watch: () => () => {}, signIn: async () => 'authed', signOut: async () => {} },
  status: { read: () => undefined, watch: () => () => {}, refresh: () => {} },
}

const stored = new Map<string, string>()
const hosts: HTMLElement[] = []
beforeEach(() => {
  for (const call of Object.values(calls)) call.mockClear()
  stored.clear()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => { stored.set(key, value) },
    removeItem: (key: string) => { stored.delete(key) },
  })
})
afterEach(() => {
  while (hosts.length) unmount(hosts.pop()!)
  fake.statuses = []
  vi.unstubAllGlobals()
})

const render = (statuses: PluginStatus[] = []) => {
  fake.statuses = statuses
  const host = mount(withIntl(<SourcesSection {...ACCOUNTS}/>))
  hosts.push(host)
  return { host }
}

const CONNECTED: PluginStatus = { uri: 'npm:@spec/one', state: 'connected', sources: [{ origin: 'one', name: 'One', icon: 'https://one.spec.test/icon.png', isApiOnly: false }] }
const FAMILY: PluginStatus = {
  uri: 'npm:@spec/family',
  state: 'connected',
  sources: [{ origin: 'a', name: 'Alpha' }, { origin: 'b', name: 'Beta' }, { origin: 'c', name: 'Gamma' }],
  rejected: [{ origin: 'd', reason: 'no catalogue' }],
}
const CONNECTING: PluginStatus = { uri: 'npm:@spec/slow', state: 'connecting' }
const FAILED: PluginStatus = { uri: 'npm:@spec/broken', state: 'error' }

const card = (host: HTMLElement, origin: string) => host.querySelector<HTMLElement>(`[data-source="${origin}"]`)!
const switchOf = (host: HTMLElement, origin: string) => card(host, origin).querySelector<HTMLInputElement>('input[aria-label$=" source"]')!
const iconSwitchOf = (host: HTMLElement, origin: string) => card(host, origin).querySelector<HTMLInputElement>('input[aria-label$=" icon"]')!
// linkedom implements no `checked` property, so Preact renders the attribute; once a flip has set the
// property, as a click would, Preact keeps the property in step instead
const isOn = (input: HTMLInputElement) => (input.checked as boolean | undefined) ?? input.hasAttribute('checked')
const flip = (input: HTMLInputElement, on: boolean) => act(() => {
  Object.assign(input, { checked: on })
  input.dispatchEvent(new Event('change', { bubbles: true }))
})

// the owner, 2026-10-25 (HOR-1019): "for every source, we have a card, with its icon/logo, the name, the
// source enable/disable, the show icon enable/disable, and a 'log into account' within the card"
test('a card for every source stub ships with or an added package registered, those Play tries first, each on by default', () => {
  const { host } = render([CONNECTED, FAMILY, FAILED])
  const cards = [...host.querySelectorAll<HTMLElement>('[data-source]:not(.brief)')]
  const players = [...DEFAULT_PLAY_ORDER, 'one', 'a', 'b', 'c']
  const merged = DEFAULT_MERGE_ORDER.filter(origin => !players.includes(origin))
  expect(cards.map(item => item.getAttribute('data-source'))).toEqual([...players, ...merged, ...builtInSources.map(source => source.origin).filter(origin => !players.includes(origin) && !merged.includes(origin))])
  expect([...host.querySelectorAll('.brief')].map(item => item.getAttribute('data-source')), 'a player the merge weighs is ranked there again').toEqual(['cr', 'nf'])
  expect(cards.map(item => isOn(item.querySelector<HTMLInputElement>('input[aria-label$=" source"]')!))).toEqual(cards.map(() => true))
  expect(card(host, 'imdb'), 'the placeholder origin answers nothing, so it has no card').toBeNull()
  expect(host.querySelector('.count')!.textContent).toBe(`All ${builtInSources.length + 4} on`)
  expect(button(host, 'Turn all on')!.getAttribute('aria-disabled'), 'mounted, and inert while all are on').toBe('true')
})

test('a card shows the source\'s icon, or its initial without one, its name, and the site it reads or the package that added it', () => {
  const { host } = render([CONNECTED, FAMILY])
  const icon = (origin: string) => card(host, origin).querySelector('.icon')!
  expect(icon('cr').querySelector('img')!.getAttribute('src')).toBe(builtInSources.find(source => source.origin === 'cr')!.icon)
  expect(icon('anizip').querySelector('img')).toBeNull()
  expect(icon('anizip').textContent).toBe('A')
  expect(icon('one').querySelector('img')!.getAttribute('src')).toBe('https://one.spec.test/icon.png')
  expect(icon('a').textContent, 'a package\'s source with no icon').toBe('A')
  expect([card(host, 'cr'), card(host, 'one')].map(item => [item.querySelector('h4')!.textContent, item.querySelector('.from')!.textContent]))
    .toEqual([['Crunchyroll', 'crunchyroll.com'], ['One', 'npm:@spec/one']])
})

test('a card has a Source and an Icon switch side by side, named for its source, and no Icon switch where stub draws no icon', () => {
  const { host } = render([CONNECTED, { ...FAMILY, sources: [{ origin: 'a', name: 'Alpha', isApiOnly: true }] }])
  const labels = (origin: string) => [...card(host, origin).querySelectorAll('.switches label')].map(label => [label.textContent, label.querySelector('input')!.getAttribute('aria-label')])
  expect(labels('tvdb')).toEqual([['Source', 'TheTVDB source'], ['Icon', 'TheTVDB icon']])
  expect(labels('kitsu'), 'stub never draws an api only source').toEqual([['Source', 'Kitsu source']])
  expect(labels('one')).toEqual([['Source', 'One source'], ['Icon', 'One icon']])
  expect(labels('a'), 'nor an api only source a package registered').toEqual([['Source', 'Alpha source']])
})

test('search finds a source by name or host, keeps switches usable and never renumbers the ranked list', async () => {
  const { host } = render([CONNECTED])
  const search = host.querySelector<HTMLInputElement>('input[type="search"]')!
  expect(search).toBeTruthy()
  const find = (value: string) => act(() => {
    search.value = value
    search.dispatchEvent(new Event('input', { bubbles: true }))
  })
  const shown = () => [...host.querySelectorAll('[data-source]:not([hidden])')].map(item => item.getAttribute('data-source'))
  const before = shown()
  find('  CRUNCHYROLL.COM ')
  expect(shown()).toEqual(['cr'])
  expect(card(host, 'cr').querySelector('.grip, .order')).toBeNull()
  await flip(switchOf(host, 'cr'), false)
  find('TrAkt')
  expect(shown()).toEqual(['trakt'])
  find('@spec/one')
  expect(shown()).toEqual(['one'])
  find('not-a-source-here')
  expect(shown()).toEqual([])
  expect(host.textContent).toContain('No results found.')
  find('')
  expect(shown()).toEqual(before)
  expect(isOn(switchOf(host, 'cr'))).toBe(false)
  expect(card(host, 'cr').querySelector('.place')!.textContent).toBe('1')
})

test('a source turned off stays off in this browser, its card says so, the count follows, and Turn all on brings them back', async () => {
  const { host } = render()
  await flip(switchOf(host, 'simkl'), false)
  await flip(switchOf(host, 'tvdb'), false)

  expect(JSON.parse(stored.get(DISABLED_SOURCES_KEY)!)).toEqual(['simkl', 'tvdb'])
  expect(isOn(switchOf(host, 'simkl'))).toBe(false)
  expect(card(host, 'simkl').classList.contains('off')).toBe(true)
  expect(button(card(host, 'simkl'), 'Sign in')!.disabled).toBe(true)
  expect(card(host, 'anilist').classList.contains('off')).toBe(false)
  expect(host.querySelector('.count')!.textContent).toBe(`${builtInSources.length - 2} of ${builtInSources.length} on`)
  expect(button(host, 'Turn all on')!.hasAttribute('aria-disabled')).toBe(false)
  expect(isOn(switchOf(render().host, 'tvdb')), 'a page opened later reads it back').toBe(false)

  await flip(switchOf(host, 'tvdb'), true)
  expect(JSON.parse(stored.get(DISABLED_SOURCES_KEY)!)).toEqual(['simkl'])
  await act(() => { button(host, 'Turn all on')!.click() })
  expect(button(card(host, 'simkl'), 'Sign in')!.disabled).toBe(false)
  expect(stored.has(DISABLED_SOURCES_KEY)).toBe(false)
  expect([...host.querySelectorAll<HTMLInputElement>('[data-source] input[aria-label$=" source"]')].every(isOn)).toBe(true)
  expect(button(host, 'Turn all on')!.getAttribute('aria-disabled'), 'with all on there is nothing to turn on').toBe('true')
})

// the owner, 2026-10-25 (HOR-1019): "right now custom sources can't be disabled besides just removing the plugin"
test('a source an added package registered turns off without removing its package, and Turn all on brings it back', async () => {
  const { host } = render([CONNECTED])
  await flip(switchOf(host, 'one'), false)
  expect(JSON.parse(stored.get(DISABLED_SOURCES_KEY)!)).toEqual(['one'])
  expect(card(host, 'one').classList.contains('off')).toBe(true)
  expect(host.querySelector('.count')!.textContent).toBe(`${builtInSources.length} of ${builtInSources.length + 1} on`)
  expect(host.querySelectorAll('[data-plugin]'), 'added packages live in Plugins').toHaveLength(0)
  expect(calls.disablePlugin).not.toHaveBeenCalled()

  await act(() => { button(host, 'Turn all on')!.click() })
  expect(stored.has(DISABLED_SOURCES_KEY)).toBe(false)
})

test('a package still connecting or that failed has no card and no row in Sources', () => {
  const { host } = render([CONNECTING, FAILED])
  expect(host.querySelectorAll('[data-source]:not(.brief)')).toHaveLength(builtInSources.length)
  expect(host.querySelectorAll('[data-plugin]')).toHaveLength(0)
})

test('hiding a source\'s icon keeps the source on, and IMDb\'s icon is hidden as imdb', async () => {
  const { host } = render()
  expect(isOn(iconSwitchOf(host, 'tvdb')!)).toBe(true)
  await flip(iconSwitchOf(host, 'tvdb')!, false)
  expect(JSON.parse(stored.get(HIDDEN_ICONS_KEY)!)).toEqual(['tvdb'])
  expect(isOn(iconSwitchOf(host, 'tvdb')!)).toBe(false)
  expect(isOn(switchOf(host, 'tvdb')), 'the source itself stays on').toBe(true)
  expect(card(host, 'tvdb').classList.contains('off')).toBe(false)
  expect(stored.has(DISABLED_SOURCES_KEY)).toBe(false)

  await flip(iconSwitchOf(host, 'omdb')!, false)
  expect(JSON.parse(stored.get(HIDDEN_ICONS_KEY)!)).toEqual(['tvdb', 'imdb'])
})

// the owner, 2026-10-25 (HOR-1019): "I think we can completely remove that Accounts category and also merge it with the Sources category"
// Tapas's card holds a sign-in since stub's reader logs in to it (APP-1407)
test('the country comes first, and the sources stub signs in to hold their sign-in in their card, and no other card does', () => {
  const { host } = render()
  expect(host.querySelector('.rows > .row')?.getAttribute('data-setting')).toBe('country')
  const accounts = [...host.querySelectorAll('[data-account]')].map(account => [account.closest('[data-source]')!.getAttribute('data-source'), account.getAttribute('data-account')])
  expect(accounts).toEqual([['cr', 'crunchyroll'], ['amazon', 'prime'], ['nf', 'netflix'], ['mal', 'mal'], ['anilist', 'anilist'], ['simkl', 'simkl'], ['trakt', 'trakt'], ['tapas', 'tapas']])
})

test('a connected Simkl account can still disconnect after its source is switched off', async () => {
  const signOut = vi.fn(async () => {})
  const sites = { ...ACCOUNTS.sites, isConnected: (site: string) => site === 'simkl', signOut }
  const host = mount(withIntl(<SourcesSection {...ACCOUNTS} sites={sites} backend="extension"/>))
  hosts.push(host)
  await flip(switchOf(host, 'simkl'), false)
  await act(() => { button(card(host, 'simkl'), 'Disconnect')!.click() })
  expect(signOut).not.toHaveBeenCalled()
  await act(async () => { button(card(host, 'simkl'), 'Yes, disconnect')!.click() })
  expect(signOut.mock.calls).toEqual([['simkl', 'extension']])
})

test('renders subtitlesOnly plugins under a dedicated Subtitles section with Source switch only, out of Play order', () => {
  const SUB_ONLY: PluginStatus = {
    uri: 'npm:@spec/subtitles',
    state: 'connected',
    sources: [{ origin: 'subspec', name: 'SubSpec', isApiOnly: true, subtitlesOnly: true, hasSubtitlePicker: true }],
  }

  const baseRender = render([CONNECTED])
  expect(baseRender.host.querySelector('.subtitle-sources')).toBeNull()
  const baseCount = baseRender.host.querySelector('.count')!.textContent!

  const subRender = render([CONNECTED, SUB_ONLY])
  const subSection = subRender.host.querySelector('.subtitle-sources')!
  expect(subSection).toBeTruthy()
  expect(subSection.querySelector('[data-source="subspec"]')).toBeTruthy()
  expect(subRender.host.querySelector('.play-order [data-source="subspec"]')).toBeNull()
  expect(subRender.host.querySelector('.merge-order [data-source="subspec"]')).toBeNull()

  expect(switchOf(subRender.host, 'subspec')).toBeTruthy()
  expect(iconSwitchOf(subRender.host, 'subspec')).toBeNull()

  const baseTotal = Number(/(\d+)/.exec(baseCount)![1])
  expect(subRender.host.querySelector('.count')!.textContent).toBe(`All ${baseTotal + 1} on`)

  flip(switchOf(subRender.host, 'subspec'), false)
  expect(subRender.host.querySelector('.count')!.textContent).toBe(`${baseTotal} of ${baseTotal + 1} on`)

  const turnAllOn = [...subRender.host.querySelectorAll('button.link-button')].find(el => el.textContent === 'Turn all on') as HTMLButtonElement
  act(() => { turnAllOn.click() })
  expect(subRender.host.querySelector('.count')!.textContent).toBe(`All ${baseTotal + 1} on`)
})
