// FIRST: ./dom installs the document @emotion/react reads at module scope.
import { mount, unmount, withIntl } from '../components/dom'

import { STREAMING_ORIGINS } from '../../../src/sources/streaming/services'
import { builtInSources } from '../../../src/sources/built-in'
import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'
import { act } from 'preact/test-utils'

// The settings page: a list of categories, and only the selected one's panel below it. FKN, the sites
// and the plugin runtime are faked; the URL's fragment is a stub `location`, and the events a
// navigation sends (`hashchange`, wouter's `pushState`) are sent by hand, as linkedom has neither.

vi.mock('../../../src/utils/fkn-backend', () => ({ detectBackend: async () => 'cloud' }))
vi.mock('../../../src/router/settings/wiring', () => ({
  crunchyroll: { signIn: async () => 'authed', signOut: async () => {} },
  prime: { signIn: async () => 'authed', signOut: async () => {} },
  sites: { isConnected: () => false, watch: () => () => {}, signIn: async () => 'authed', signOut: async () => {} },
  status: { read: () => undefined, watch: () => () => {}, check: async () => 'signed-in' },
  settingsSaved: async () => {},
}))
const plugins = vi.hoisted(() => ({ statuses: [] as object[] }))
vi.mock('../../../src/plugins', () => ({
  pluginStatuses: () => plugins.statuses,
  onPluginsChange: () => () => {},
  addPlugins: async () => {},
  installPlugin: async () => null,
  disablePlugin: async () => {},
}))
// Social's package, which stub never installed here
vi.mock('@fkn/lib/packages', () => ({
  connect: async () => { throw Object.assign(new Error('not installed'), { code: 'not-installed' }) },
  install: async () => null,
}))

// lucide-react is CommonJS and requires react under node; no behaviour here
vi.mock('lucide-react', () => Object.fromEntries(
  ['Check', 'ChevronDown', 'ChevronUp', 'CirclePlay', 'Download', 'Eye', 'EyeOff', 'GripVertical', 'Languages', 'Layers', 'ListChecks', 'LoaderCircle', 'Package', 'Palette', 'PanelsTopLeft', 'Plug', 'Search', 'Trash2', 'Upload', 'X']
    .map(name => [name, () => null]),
))
const { default: Settings } = await import('../../../src/router/settings')

const at = { hash: '' }
const listeners = new Map<string, Set<(event?: object) => void>>()
const stored = new Map<string, string>()
beforeEach(() => {
  at.hash = ''
  listeners.clear()
  stored.clear()
  vi.stubGlobal('location', at)
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => { stored.set(key, value) },
    removeItem: (key: string) => { stored.delete(key) },
  })
  plugins.statuses = []
  vi.stubGlobal('addEventListener', (type: string, listener: () => void) => {
    listeners.set(type, (listeners.get(type) ?? new Set()).add(listener))
  })
  vi.stubGlobal('removeEventListener', (type: string, listener: () => void) => { listeners.get(type)?.delete(listener) })
})

/** Moves to `hash` and sends the one event that navigation sends. */
const go = (hash: string, event = 'hashchange') => act(async () => {
  at.hash = hash
  for (const listener of listeners.get(event) ?? []) listener()
})

const hosts: HTMLElement[] = []
afterEach(() => {
  while (hosts.length) unmount(hosts.pop()!)
  vi.unstubAllGlobals()
})

const open = async (hash = '') => {
  at.hash = hash
  const host = mount(withIntl(<Settings/>))
  hosts.push(host)
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })
  return host
}

// linkedom implements no `checked` property, so Preact renders the attribute until a flip sets one
const isOn = (input: HTMLInputElement) => (input.checked as boolean | undefined) ?? input.hasAttribute('checked')

// The sign-in cards cover Crunchyroll, Prime Video, Netflix, AniList, MyAnimeList, Simkl, Trakt and Tapas.
const SIGN_INS = 8

const shown = (host: HTMLElement) => ({
  panels: [...host.querySelectorAll('[data-section]')].map(panel => panel.getAttribute('data-section')),
  heading: host.querySelector('h2')?.textContent,
  current: [...host.querySelectorAll('nav a[aria-current="true"]')].map(link => link.textContent),
  accountRows: host.querySelectorAll('[data-account]').length,
})

test('lists every category as a link whose fragment picks it', async () => {
  const host = await open()
  expect([...host.querySelectorAll('nav a')].map(link => [link.textContent, link.getAttribute('href')])).toEqual([
    ['Sources', '#sources'], ['Plugins', '#plugins'], ['Tracking', '#tracking'], ['Playback', '#playback'], ['Appearance', '#appearance'], ['Language', '#language'],
  ])
})

test('names the page and its list of categories', async () => {
  const host = await open()
  expect(host.querySelector('h1')!.textContent).toBe('Settings')
  expect(host.querySelector('nav')!.getAttribute('aria-label')).toBe('Settings categories')
})

test('with no fragment, shows Sources and only Sources, its cards holding the sign-ins', async () => {
  expect(shown(await open())).toEqual({ panels: ['sources'], heading: 'Sources', current: ['Sources'], accountRows: SIGN_INS })
})

test('#sources shows Sources and only Sources', async () => {
  expect(shown(await open('#sources'))).toEqual({ panels: ['sources'], heading: 'Sources', current: ['Sources'], accountRows: SIGN_INS })
})

test('#plugins shows Plugins and only Plugins', async () => {
  const empty = await open('#plugins')
  expect(shown(empty)).toEqual({ panels: ['plugins'], heading: 'Plugins', current: ['Plugins'], accountRows: 0 })
  expect(empty.querySelector('.empty')?.textContent).toBe('No sources added yet.')
  expect(empty.textContent).toContain('Browse sources')
  expect(empty.querySelector('.by-address')).not.toBeNull()
  expect(empty.querySelector('[data-source]')).toBeNull()

  unmount(hosts.pop()!)
  plugins.statuses = [{ uri: 'https:source.test', state: 'connected', sources: [{ origin: 'extsrc', name: 'ExtSource' }] }]
  const populated = await open('#plugins')
  expect(populated.querySelectorAll('[data-plugin="https:source.test"]')).toHaveLength(1)
  expect(populated.querySelector('.empty')).toBeNull()
})

test('#playback shows Playback, autoplay on until turned off, and the audio and subtitles a player starts in', async () => {
  const host = await open('#playback')
  expect(shown(host)).toEqual({ panels: ['playback'], heading: 'Playback', current: ['Playback'], accountRows: 0 })
  const autoplay = () => host.querySelector<HTMLInputElement>('input[role="switch"]')!
  expect([...host.querySelectorAll('input[role="switch"]')].map(input => input.closest('label')?.textContent)).toEqual(['Autoplay next episode', 'Skip filler during autoplay', 'Skip repeated openings, endings and recaps', 'Mark as watched at 85%', 'Open episodes in a new tab', 'Blur episode ratings', 'Hide episode spoilers', 'Always show subtitles'])
  const selects = [...host.querySelectorAll('[data-section] select')]
  expect(selects.map(select => document.getElementById(select.getAttribute('aria-labelledby')!)?.textContent)).toEqual(['Watch sources view', 'Audio language', 'Subtitle language'])
  expect(host.querySelector('[data-section] p'), 'labels only').toBeNull()
  expect(host.querySelector('ol'), 'the play order is on the source cards').toBeNull()
  const [, filler, themes] = host.querySelectorAll<HTMLInputElement>('input[role="switch"]')
  expect([isOn(filler!), isOn(themes!)]).toEqual([false, false])
  expect(isOn(autoplay())).toBe(true)
  await act(() => {
    Object.assign(autoplay(), { checked: false })
    autoplay().dispatchEvent(new Event('change', { bubbles: true }))
  })
  expect(isOn(autoplay())).toBe(false)
  expect(filler!.disabled).toBe(true)
  expect(themes!.disabled).toBe(false)
  expect(stored.get('stub.player.autoplay')).toBe('off')
  unmount(hosts.pop()!)
  expect(isOn((await open('#playback')).querySelector<HTMLInputElement>('input[role="switch"]')!), 'kept').toBe(false)
})

test('#tracking keeps the Home row optional and Social switches off without Social', async () => {
  const host = await open('#tracking')
  expect(shown(host)).toEqual({ panels: ['tracking'], heading: 'Tracking', current: ['Tracking'], accountRows: 0 })
  const toggles = [...host.querySelectorAll<HTMLInputElement>('input[role="switch"]')]
  expect(toggles.map(input => [input.closest('label')?.textContent, isOn(input)])).toEqual([
    ['Show Coming up and For you on Home', false],
    ['Show Sequels You Missed on Home', false],
    ['Pause inactive titles after one monthStub · AniList · MyAnimeList', false],
    ['Post to FKN Social', false],
    ['Share live activity', false],
    ['Show friends’ activity on titles', false],
  ])
  expect(host.querySelector('[data-section] p, [data-section] .line'), 'labels only').toBeNull()
})

test('#language separates the interface from the title preference', async () => {
  const host = await open('#language')
  expect(shown(host)).toEqual({ panels: ['language'], heading: 'Language', current: ['Language'], accountRows: 0 })
  const selects = [...host.querySelectorAll('[data-section] select')]
  expect(selects).toHaveLength(2)
  expect(host.querySelector('[data-setting="title-language"] select')).toBe(selects[1])
  const labels = selects[0]!.getAttribute('aria-labelledby')!.split(' ')
  expect(labels.map(id => document.getElementById(id)?.textContent)).toEqual(['Interface', 'Language'])
  expect(host.querySelector('[data-section] p'), 'labels only').toBeNull()
})

test('an open Playback follows autoplay turned off in another tab or on the FKN account', async () => {
  const host = await open('#playback')
  const autoplay = () => host.querySelector<HTMLInputElement>('input[role="switch"]')!
  expect(isOn(autoplay())).toBe(true)
  stored.set('stub.settings.account', JSON.stringify({ 'stub.player.autoplay': 'off' }))
  await act(async () => {
    for (const listener of listeners.get('storage') ?? []) (listener as (event: { key: string }) => void)({ key: 'stub.settings.account' })
  })
  expect(isOn(autoplay())).toBe(false)
})

const editions = [...STREAMING_ORIGINS].map(origin => builtInSources.find(s => s.origin === origin)!.name)
const PLAY_ORDER_KEY = 'stub.sources.play-order'
const playOrder = (host: HTMLElement) => [...host.querySelectorAll('ol.play-order > li')].map(card => card.querySelector('h4')?.textContent)
const move = (host: HTMLElement, label: string) => host.querySelector<HTMLButtonElement>(`ol.play-order .order button[aria-label="${label}"]`)!

// the owner, 2026-10-25 (HOR-1019): "we should be able to order the cards [...] and also probably have a ranking
// for preferred playback (for sources that don't offer playback the element would be hidden of course)"
test('Sources ranks the cards of stub\'s players and every added source first, in the play order, numbered, the end buttons disabled', async () => {
  plugins.statuses = [
    { uri: 'https:source.test', state: 'connected', sources: [{ origin: 'extsrc', name: 'ExtSource' }] },
    { uri: 'npm:@spec/slow-source', state: 'connecting' },
  ]
  const host = await open('#sources')
  expect([...host.querySelectorAll('h3.part')].map(heading => heading.textContent)).toEqual(['Play order', 'Merge order', 'Other sources'])
  expect(host.querySelectorAll('[data-plugin]'), 'added packages live in Plugins').toHaveLength(0)
  const cardHeadings = [...host.querySelectorAll('[data-source] h2, [data-source] h3, [data-source] h4')]
  expect(new Set(cardHeadings.map(heading => heading.tagName)), 'a card\'s name is a level under its group\'s').toEqual(new Set(['H4']))
  expect(playOrder(host)).toEqual(['Crunchyroll', 'Prime Video', 'Netflix', ...editions, 'ExtSource'])
  expect([...host.querySelectorAll('ol.play-order > li .place')].map(place => place.textContent)).toEqual(Array.from({ length: 4 + editions.length }, (_, i) => String(i + 1)))
  expect(host.querySelectorAll('ul.cards [aria-label^="Move "], ul.cards .place'), 'a source Play never tries has no place').toHaveLength(0)
  expect([...host.querySelectorAll('ol.play-order .order button')].map(button => [button.getAttribute('aria-label'), button.getAttribute('aria-disabled')])).toEqual([
    ['Move Crunchyroll up', 'true'], ['Move Crunchyroll down', null],
    ['Move Prime Video up', null], ['Move Prime Video down', null],
    ['Move Netflix up', null], ['Move Netflix down', null],
    ...editions.flatMap(name => [['Move ' + name + ' up', null], ['Move ' + name + ' down', null]]),
    ['Move ExtSource up', null], ['Move ExtSource down', 'true'],
  ])
  await act(() => { move(host, 'Move Crunchyroll up').click() })
  await act(() => { move(host, 'Move ExtSource down').click() })
  expect(stored.has(PLAY_ORDER_KEY), 'an end button moves nothing').toBe(false)
})

test('a move swaps the row with the one beside it and is kept, and a reopened page reads it', async () => {
  plugins.statuses = [{ uri: 'https:source.test', state: 'connected', sources: [{ origin: 'extsrc', name: 'ExtSource' }] }]
  const host = await open('#sources')
  await act(() => { move(host, 'Move ExtSource up').click() })
  expect(playOrder(host)).toEqual(['Crunchyroll', 'Prime Video', 'Netflix', ...editions.slice(0, -1), 'ExtSource', editions.at(-1)])
  await act(() => { move(host, 'Move Crunchyroll down').click() })
  expect(playOrder(host)).toEqual(['Prime Video', 'Crunchyroll', 'Netflix', ...editions.slice(0, -1), 'ExtSource', editions.at(-1)])
  expect(JSON.parse(stored.get(PLAY_ORDER_KEY)!)).toEqual(['amazon', 'cr', 'nf', ...[...STREAMING_ORIGINS].slice(0, -1), 'extsrc', [...STREAMING_ORIGINS].at(-1)])
  expect(move(host, 'Move Prime Video up').getAttribute('aria-disabled')).toBe('true')
  expect(move(host, 'Move Crunchyroll up').getAttribute('aria-disabled')).toBeNull()
  unmount(hosts.pop()!)
  expect(playOrder(await open('#sources')), 'kept').toEqual(['Prime Video', 'Crunchyroll', 'Netflix', ...editions.slice(0, -1), 'ExtSource', editions.at(-1)])
})

test('a source turned off keeps its card and its place, and another tab\'s order is followed', async () => {
  stored.set('stub.sources.disabled', JSON.stringify(['amazon']))
  const host = await open('#sources')
  expect(playOrder(host)).toEqual(['Crunchyroll', 'Prime Video', 'Netflix', ...editions])
  expect(host.querySelector('[data-source="amazon"]')!.classList.contains('off')).toBe(true)
  await act(() => { move(host, 'Move Netflix up').click() })
  expect(playOrder(host)).toEqual(['Crunchyroll', 'Netflix', 'Prime Video', ...editions])
  expect(JSON.parse(stored.get(PLAY_ORDER_KEY)!)).toEqual(['cr', 'nf', 'amazon', ...STREAMING_ORIGINS])

  await act(() => {
    stored.set(PLAY_ORDER_KEY, JSON.stringify(['amazon']))
    for (const listener of listeners.get('storage') ?? []) listener({ key: PLAY_ORDER_KEY })
  })
  expect(playOrder(host)).toEqual(['Prime Video', 'Crunchyroll', 'Netflix', ...editions])
})

test('with the FKN account\'s settings in use, a move changes the account\'s order, and an open list follows the account', async () => {
  const account = (order: string[]) => stored.set('stub.settings.account', JSON.stringify({ [PLAY_ORDER_KEY]: JSON.stringify(order) }))
  account(['nf', 'cr', 'amazon'])
  const host = await open('#sources')
  expect(playOrder(host)).toEqual(['Netflix', 'Crunchyroll', 'Prime Video', ...editions])
  await act(() => { move(host, 'Move Prime Video up').click() })
  expect(JSON.parse(JSON.parse(stored.get('stub.settings.account')!)[PLAY_ORDER_KEY])).toEqual(['nf', 'amazon', 'cr', ...STREAMING_ORIGINS])
  expect(stored.has(PLAY_ORDER_KEY), 'not this browser\'s own').toBe(false)

  await act(() => {
    account(['amazon'])
    for (const listener of listeners.get('storage') ?? []) listener({ key: 'stub.settings.account' })
  })
  expect(playOrder(host)).toEqual(['Prime Video', 'Crunchyroll', 'Netflix', ...editions])
})

const MERGE_ORDER_KEY = 'stub.sources.merge-order'
const mergeOrder = (host: HTMLElement) => [...host.querySelectorAll('ol.merge-order > li')].map(card => card.querySelector('h4')?.textContent)
const mergeMove = (host: HTMLElement, label: string) => host.querySelector<HTMLButtonElement>(`ol.merge-order .order button[aria-label="${label}"]`)!
const MERGED = ['MyAnimeList', 'AniZip', 'AniList', 'LiveChart', 'Crunchyroll', 'Kitsu', 'IMDb', 'Simkl', 'TMDB', 'Trakt', 'TheTVDB', 'TVmaze', 'Watchmode', 'Anime News Network', 'Apple TV+', 'JustWatch', 'Netflix', 'Offline database', 'Paramount+']

// the owner, 2026-10-26 (HOR-1030): "I feel like the card order should decide merge priority, yes, but by default,
// their card order is the order we defined, and most people aren't going to change the order, so our tuning will still
// be useful."
test('Merge order ranks every built-in source the merge weighs in today\'s order, numbered, a player there again with no switches or sign-in', async () => {
  const host = await open('#sources')
  expect(mergeOrder(host)).toEqual(MERGED)
  expect([...host.querySelectorAll('ol.merge-order > li .place')].map(place => place.textContent)).toEqual(MERGED.map((_, at) => String(at + 1)))
  const brief = [...host.querySelectorAll('ol.merge-order > li.brief')]
  expect(brief.map(card => card.getAttribute('data-source'))).toEqual(['cr', 'nf'])
  expect(brief.flatMap(card => [...card.querySelectorAll('input, [data-account]')]), 'its switches and sign-in are on its Play order card').toEqual([])
  expect([mergeMove(host, 'Move MyAnimeList up in the merge order'), mergeMove(host, 'Move Paramount+ down in the merge order')].map(button => button.getAttribute('aria-disabled'))).toEqual(['true', 'true'])
  expect(mergeMove(host, 'Move AniList up in the merge order').getAttribute('aria-disabled')).toBeNull()
  expect(stored.has(MERGE_ORDER_KEY)).toBe(false)
})

test('a merge move is kept as the whole order, leaves the play order, and another tab\'s order is followed', async () => {
  const host = await open('#sources')
  await act(() => { mergeMove(host, 'Move AniList up in the merge order').click() })
  await act(() => { mergeMove(host, 'Move AniList up in the merge order').click() })
  expect(mergeOrder(host).slice(0, 3)).toEqual(['AniList', 'MyAnimeList', 'AniZip'])
  expect(JSON.parse(stored.get(MERGE_ORDER_KEY)!)).toEqual(['anilist', 'mal', 'anizip', 'livechart', 'cr', 'kitsu', 'omdb', 'simkl', 'tmdb', 'trakt', 'tvdb', 'tvmaze', 'watchmode', 'ann', 'appletv', 'jw', 'nf', 'offline', 'paramount'])
  expect(playOrder(host)).toEqual(['Crunchyroll', 'Prime Video', 'Netflix', ...editions])
  expect(stored.has(PLAY_ORDER_KEY)).toBe(false)
  unmount(hosts.pop()!)
  expect(mergeOrder(await open('#sources')).slice(0, 3), 'kept').toEqual(['AniList', 'MyAnimeList', 'AniZip'])

  const followed = hosts.at(-1)!
  await act(() => {
    stored.set(MERGE_ORDER_KEY, JSON.stringify(['kitsu']))
    for (const listener of listeners.get('storage') ?? []) listener({ key: MERGE_ORDER_KEY })
  })
  expect(mergeOrder(followed).slice(0, 2)).toEqual(['Kitsu', 'MyAnimeList'])
})

for (const removed of ['#accounts', '#data']) {
  test(`${removed}, a category that is gone, shows Sources`, async () => {
    expect(shown(await open(removed))).toEqual({ panels: ['sources'], heading: 'Sources', current: ['Sources'], accountRows: SIGN_INS })
  })
}

test('a change of fragment switches the panel, and back', async () => {
  const host = await open()
  await go('#playback')
  expect(shown(host).panels).toEqual(['playback'])
  await go('#data')
  expect(shown(host).panels).toEqual(['sources'])
})

test('a pushState that drops the fragment, as the header\'s Settings link sends, shows Sources', async () => {
  const host = await open('#playback')
  await go('', 'pushState')
  expect(shown(host)).toEqual({ panels: ['sources'], heading: 'Sources', current: ['Sources'], accountRows: SIGN_INS })
})

// a panel with that id would be a fragment target, which the browser scrolls to on a reload
test('no element carries an id a category link names, so following one scrolls nothing', async () => {
  for (const hash of ['', '#sources', '#plugins', '#playback']) {
    const host = await open(hash)
    expect(host.querySelector('#accounts, #sources, #plugins, #playback'), hash || 'no fragment').toBeNull()
  }
})
