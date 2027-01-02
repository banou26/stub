// FIRST: ./dom installs the document @emotion/react reads at module scope.
import { mount, unmount, withIntl } from '../components/dom'

import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'
import { render } from 'preact'
import { act } from 'preact/test-utils'
import { Router } from 'wouter'
import { memoryLocation } from 'wouter/memory-location'

import { MediaCategory } from '../../../src/generated/graphql'
import { memoryStorage } from '../party/fake-room'
import { TitlePreferenceProvider } from '../../../src/utils/use-title-preference'
import { showAdultTitles } from '../../../src/utils/adult-titles'
import { setTitlePreference } from '../../../src/utils/title-preference'

vi.mock('lucide-react', () => Object.fromEntries(
  ['BookOpen', 'Info', 'LayoutList', 'List', 'LucidePause', 'LucidePlay', 'Volume', 'Volume1', 'Volume2', 'VolumeX'].map(name => [name, () => null])))

const player = vi.hoisted(() => ({ fail: () => {} }))
vi.mock('../../../src/components/yt-minimal-player', async () => {
  const { h } = await import('preact')
  return {
    default: ({ url, onError }: { url: string, onError: () => void }) => {
      player.fail = onError
      return h('i', { 'data-trailer': url })
    },
  }
})

// The details of a show by its uri, and the viewer's tracking. Like urql 4.2.2's `computeNextState`, a
// subscription keeps its last answer when its variables change.
const answer = vi.hoisted(() => ({ details: {} as Record<string, unknown>, tracking: undefined as unknown, asked: [] as { name?: string, variables: unknown }[] }))
vi.mock('urql', async () => {
  const { useRef } = await import('preact/hooks')
  return {
    useSubscription: (
      { query, variables, pause }:
      { query: { definitions: { name?: { value: string } }[] }, variables: { input: { uri: string } }, pause?: boolean }
    ) => {
      const last = useRef<{ data?: unknown, operation: { variables: { input: { uri: string } } } } | undefined>(undefined)
      const name = query.definitions[0]?.name?.value
      if (!pause) answer.asked.push({ name, variables })
      const data = pause ? undefined
        : name === 'GetMediaDetails' ? answer.details[variables.input.uri] && { media: answer.details[variables.input.uri] }
        : name === 'MediaTracking' ? answer.tracking && { tracking: answer.tracking }
        : undefined
      if (data) last.current = { data, operation: { variables } }
      return [last.current ?? { data: undefined, operation: { variables } }]
    },
  }
})
vi.mock('../../../src/worker', () => ({}))

// a source's state, or `retry` for a source connecting again after it connected or failed
type SourceState = 'connecting' | 'connected' | 'error' | 'retry'
const sources = vi.hoisted(() => ({ states: [] as string[], listeners: new Set<() => void>() }))
vi.mock('../../../src/plugins', () => ({
  pluginStatuses: () => sources.states.map((state, index) => ({
    uri: `https:source-${index}`,
    ...state === 'retry' ? { state: 'connecting', retry: true } : { state },
  })),
  onPluginsChange: (listener: () => void) => {
    sources.listeners.add(listener)
    return () => { sources.listeners.delete(listener) }
  },
}))
const setSources = (...states: SourceState[]) => act(() => {
  sources.states = states
  sources.listeners.forEach(listener => listener())
})

/** What the hero reads of `navigator.connection`, with its `change` event. */
const connection = (reading: { effectiveType?: string, saveData?: boolean }) => {
  const listeners = new Set<() => void>()
  const link = {
    ...reading,
    addEventListener: (_: string, listener: () => void) => { listeners.add(listener) },
    removeEventListener: (_: string, listener: () => void) => { listeners.delete(listener) },
  }
  vi.stubGlobal('navigator', { connection: link })
  return {
    change: (next: { effectiveType?: string, saveData?: boolean }) => act(() => {
      Object.assign(link, next)
      listeners.forEach(listener => listener())
    }),
  }
}

const { default: HomeHeader } = await import('../../../src/router/home/theater')
const { SOURCES_WAIT_MS, THEATER_WAIT_MS } = await import('../../../src/utils/theater')
const { startLanguage } = await import('../../../src/i18n')
const { setSite } = await import('../../../src/site')

type Listings = Parameters<typeof HomeHeader>[0]['listings']
type HomeTab = Parameters<typeof HomeHeader>[0]['tab']

const show = (id: string, { title = `${id} title`, description = `${id} description`, trailers = [id], score = 0.8, banners = [`https://img.test/${id}-banner.jpg`] } = {}) => ({
  _id: `cl:${id}`,
  uri: `ag:(anilist:${id},kitsu:${id})`,
  titles: [{ language: 'en', title, score }],
  shortDescriptions: [{ language: 'en', shortDescription: description, score }],
  trailers: trailers.map(trailer => ({ uri: `yt:${trailer}`, origin: 'yt', id: trailer, url: `https://www.youtube.com/watch?v=${trailer}` })),
  banners: banners.map(url => ({ language: 'en', url })),
  covers: [{ language: 'en', url: `https://img.test/${id}-cover.jpg` }],
  handles: [`anilist:${id}`, `kitsu:${id}`].map(uri => ({ relation: 'SAME_AS', node: { uri } })),
})

const hosts: HTMLElement[] = []
// linkedom has no Image, which the cover probe (utils/use-cover-url.ts) loads each banner with
beforeEach(() => { vi.stubGlobal('Image', class { onload?: () => void; set src (_: string) { setTimeout(() => this.onload?.()) } }) })
// the banner anime.fkn.app, movies.fkn.app and series.fkn.app draw from their one row; stub.fkn.app's mix is below
beforeEach(() => { setSite('anime') })
afterEach(() => {
  while (hosts.length) unmount(hosts.pop()!)
  answer.details = {}
  answer.tracking = undefined
  answer.asked = []
  sources.states = []
  setSite('stub')
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

/** A home's row as the banner is given it, its nodes alone or with `final`. */
type Row = object[] | { nodes: object[], final: boolean }

/** The banner over `listings`, a home's rows, under the All tab, which `tab` moves to another tab with its rows. */
const hero = (...listings: Row[]) => {
  const { hook } = memoryLocation({ path: '/' })
  const tree = (next: Row[], tab: HomeTab = null) => withIntl(
    <Router hook={hook}><TitlePreferenceProvider>
      <HomeHeader listings={next.map(row => Array.isArray(row) ? { nodes: row } : row) as Listings} tab={tab}/>
    </TitlePreferenceProvider></Router>
  )
  const host = mount(tree(listings))
  hosts.push(host)
  return {
    host,
    update: (...next: Row[]) => act(() => { render(tree(next), host) }),
    tab: (tab: HomeTab, ...next: Row[]) => act(() => { render(tree(next, tab), host) }),
    shown: () => ({
      title: host.querySelector('.title')?.textContent,
      description: host.querySelector('.short-description')?.textContent,
      trailer: host.querySelector('[data-trailer]')?.getAttribute('data-trailer'),
    }),
    backdrop: () => (host.querySelector('.player-wrapper') as HTMLElement | null)?.getAttribute('style') ?? '',
    dimmed: () => host.querySelector('.player-wrapper')?.classList.contains('still'),
    controls: () => host.querySelector('.player-controls') !== null,
    play: () => {
      const link = host.querySelector('.actions > .play')
      return link && { label: link.textContent, href: link.getAttribute('href') }
    },
    tooltip: () => host.querySelector('.actions > .play')?.getAttribute('title'),
    actions: () => host.querySelector('.information > .actions') !== null,
  }
}

// What the hero's show answers to its own details query, with `episodes` aired and the rest ahead.
const details = (id: string, { title = `${id} details title`, episodes = 2, aired = episodes } = {}) => ({
  ...show(id, { title, description: `${id} details description` }),
  descriptions: [],
  status: aired < episodes ? 'RELEASING' : 'FINISHED',
  nextAiringEpisode: aired < episodes ? { episodeNumber: aired + 1, airingAt: '2999-01-01T00:00:00Z' } : null,
  episodes: Array.from({ length: episodes }, (_, index) => ({
    uri: `ag:(anilist:${id}-${index + 1})`,
    episodeNumber: index + 1,
    releaseDate: index < aired ? '2020-01-01' : undefined,
    handles: [],
  })),
})
const uriOf = (id: string) => show(id).uri

test('the theater drops its held trailer when a source marks the last candidate or the viewer changes the setting', () => {
  vi.stubGlobal('localStorage', memoryStorage())
  const item = show('example')
  const { shown, update } = hero([item])
  expect(shown().title).toBe('example title')
  update([{ ...item, isAdult: true }])
  expect(shown()).toEqual({ title: '', description: '', trailer: undefined })
  act(() => showAdultTitles.set(true))
  expect(shown().title).toBe('example title')
  act(() => showAdultTitles.set(false))
  expect(shown()).toEqual({ title: '', description: '', trailer: undefined })
})

test('a held theater pick can gain a preferred title without changing the trailer or synopsis', () => {
  vi.stubGlobal('localStorage', memoryStorage())
  const item = show('1')
  const { shown, update } = hero([item])
  const initial = shown()
  expect(initial.title).toBe('1 title')
  act(() => setTitlePreference('jp-en'))
  expect(shown()).toEqual(initial)
  update([{ ...item, titles: [...item.titles, { title: 'Ichi', language: 'jp-en', score: .8 }] }])
  expect(shown()).toEqual({ ...initial, title: 'Ichi' })
  act(() => setTitlePreference(''))
  expect(shown()).toEqual(initial)
})

test('the hero holds its title and lines while it has no show, and draws the show in their place', () => {
  vi.spyOn(Math, 'random').mockReturnValue(0)
  const { shown, update, host } = hero([])
  const held = () => [...host.querySelectorAll('.information > .title > [aria-hidden], .information > .short-description[aria-hidden]')].length
  expect(held()).toBe(2)

  update([show('frieren', { title: 'Frieren' })])
  expect(held()).toBe(0)
  expect(shown()).toEqual({ title: 'Frieren', description: 'frieren description', trailer: 'https://www.youtube.com/watch?v=frieren' })
})

test('with no show, the hero holds its place only as long as it waits for one', () => {
  vi.useFakeTimers()
  const { host } = hero([])
  const held = () => host.querySelectorAll('.information > .title > [aria-hidden], .information > .short-description[aria-hidden]').length
  act(() => { vi.advanceTimersByTime(THEATER_WAIT_MS - 1) })
  expect(held(), 'the control: held while it waits').toBe(2)

  act(() => { vi.advanceTimersByTime(1) })
  expect(held()).toBe(0)
})

// Measured 2026-10-10: anizip's title, a longer description and another trailer merged into the
// pick after it was shown.
test('what the hero shows first stays when sources merge into the listing', () => {
  vi.spyOn(Math, 'random').mockReturnValue(0)
  const { shown, update } = hero([show('blue-box', { title: 'Blue Box Season 2', trailers: ['hJ6Y8PAOUk8'] }), show('other')])
  const first = shown()
  expect(first).toEqual({ title: 'Blue Box Season 2', description: 'blue-box description', trailer: 'https://www.youtube.com/watch?v=hJ6Y8PAOUk8' })

  update([show('blue-box', { title: 'Blue Box (2026)', description: 'longer', trailers: ['ZtFrSp4pMJ4'], score: 0.9 }), show('other')])
  expect(shown()).toEqual(first)
})

// Measured 2026-10-10 on cold loads: Kitsu alone filled the listing first in 12 of 26, AniList's
// fields followed 1.3 to 2.6 s later, and the hero showed Kitsu's placeholder synopsis and
// announcement trailer meanwhile, or kept them for good.
test('while only Kitsu has answered, the hero waits for a better source and shows its fields', () => {
  vi.spyOn(Math, 'random').mockReturnValue(0)
  const kitsu = show('returner', { title: 'Returner Season 2', description: 'The second season of Returner.', trailers: ['TlEAAp9EWio'], score: 0.3 })
  const { shown, update } = hero([kitsu])
  expect(shown()).toEqual({ title: '', description: '', trailer: undefined })

  update([show('returner', { title: 'Returner Season 2', description: 'In a land dominated by the Shadow Worlds', trailers: ['YBWOrQCB9r0'] })])
  expect(shown()).toEqual({ title: 'Returner Season 2', description: 'In a land dominated by the Shadow Worlds', trailer: 'https://www.youtube.com/watch?v=YBWOrQCB9r0' })
})

// When AniList and Jikan were both down on 2026-08-16, every record was Kitsu's and a score gate left
// the hero empty over a full listing.
test('with no better source answering, the hero fills from Kitsu once the wait is over', () => {
  vi.useFakeTimers()
  vi.spyOn(Math, 'random').mockReturnValue(0)
  const { shown } = hero([show('kitsu-only', { score: 0.3 })])
  expect(shown().title).toBe('')

  act(() => { vi.advanceTimersByTime(THEATER_WAIT_MS) })
  expect(shown()).toEqual({ title: 'kitsu-only title', description: 'kitsu-only description', trailer: 'https://www.youtube.com/watch?v=kitsu-only' })
})

// Measured 2026-10-10 in 7 of 12 loads where Kitsu answered first: shows listed ahead of the pick
// gained a trailer from AniList and pushed it to index 11 to 14 of the candidates.
test('the show stays when shows gaining a trailer push it out of the pool', () => {
  vi.spyOn(Math, 'random').mockReturnValue(0.99)
  const ahead = (trailer: boolean) => Array.from({ length: 5 }, (_, index) => show(`ahead-${index}`, trailer ? {} : { trailers: [] }))
  const pool = Array.from({ length: 10 }, (_, index) => show(`pool-${index}`))
  const { shown, update } = hero([...ahead(false), ...pool])
  expect(shown().title).toBe('pool-9 title')

  update([...ahead(true), ...pool])
  expect(shown().title).toBe('pool-9 title')
})

test('a details answer with other titles leaves the hero\'s title and description as shown', () => {
  vi.spyOn(Math, 'random').mockReturnValue(0)
  answer.details[uriOf('blue-box')] = details('blue-box', { title: 'Blue Box (2026)' })
  const { shown, play } = hero([show('blue-box', { title: 'Blue Box Season 2' })])

  expect(play()?.label, 'the answer reached the hero').toBe('Play')
  expect(shown().title).toBe('Blue Box Season 2')
  expect(shown().description).toBe('blue-box description')
})

test('Play opens the first episode once the show\'s details answer', () => {
  vi.spyOn(Math, 'random').mockReturnValue(0)
  const { play, update } = hero([show('a')])
  expect(play()).toBeNull()

  answer.details[uriOf('a')] = details('a')
  update([show('a')])
  expect(play()).toEqual({ label: 'Play', href: `/watch/${uriOf('a')}/ag:(anilist:a-1)` })
})

test('with three episodes watched, it reads Continue and opens the fourth', () => {
  vi.spyOn(Math, 'random').mockReturnValue(0)
  answer.details[uriOf('a')] = details('a', { episodes: 6 })
  answer.tracking = { _id: `tracking:${uriOf('a')}`, summary: { status: 'CURRENT', progress: 3 } }
  const { play } = hero([show('a')])
  expect(play()).toEqual({ label: 'Continue', href: `/watch/${uriOf('a')}/ag:(anilist:a-4)` })
})

test('with the show completed, it reads Rewatch and opens the first', () => {
  vi.spyOn(Math, 'random').mockReturnValue(0)
  answer.details[uriOf('a')] = details('a', { episodes: 6 })
  answer.tracking = { _id: `tracking:${uriOf('a')}`, summary: { status: 'COMPLETED', progress: 6 } }
  const { play } = hero([show('a')])
  expect(play()).toEqual({ label: 'Rewatch', href: `/watch/${uriOf('a')}/ag:(anilist:a-1)` })
})

test('in German, Play, Continue and Rewatch read German', async () => {
  vi.spyOn(Math, 'random').mockReturnValue(0)
  try {
    await startLanguage({ language: 'de', languages: ['de-DE'] })
    answer.details[uriOf('a')] = details('a', { episodes: 6 })
    const labels: (string | null | undefined)[] = []
    for (const summary of [undefined, { status: 'CURRENT', progress: 3 }, { status: 'COMPLETED', progress: 6 }]) {
      answer.tracking = summary && { _id: `tracking:${uriOf('a')}`, summary }
      labels.push(hero([show('a')]).play()?.label)
    }
    expect(labels).toEqual(['Abspielen', 'Weiterschauen', 'Erneut ansehen'])
  } finally {
    await startLanguage({ language: 'en', languages: ['en-US'] })
  }
})

// only the clock is faked, so the hero's own waits draw nothing over the tick
test('Continue appears on the clock\'s next tick once the next episode has aired', () => {
  vi.useFakeTimers({ now: Date.parse('2026-10-16T13:59:50Z'), toFake: ['Date', 'setInterval', 'clearInterval'] })
  vi.spyOn(Math, 'random').mockReturnValue(0)
  answer.details[uriOf('a')] = { ...details('a', { episodes: 4, aired: 2 }), nextAiringEpisode: { episodeNumber: 3, airingAt: '2026-10-16T14:00:00Z' } }
  answer.tracking = { _id: `tracking:${uriOf('a')}`, summary: { status: 'CURRENT', progress: 2 } }
  const { play } = hero([show('a')])
  expect(play(), 'the control: the third is not out yet').toBeNull()

  act(() => { vi.advanceTimersByTime(30_000) })
  expect(play()).toEqual({ label: 'Continue', href: `/watch/${uriOf('a')}/ag:(anilist:a-3)` })
})

test('with nothing aired there is no Play, and its row is there from the first render', () => {
  vi.spyOn(Math, 'random').mockReturnValue(0)
  const { actions, play, update } = hero([show('a', { score: 0.3 })])
  expect(actions()).toBe(true)

  answer.details[uriOf('a')] = details('a', { aired: 0 })
  update([show('a')])
  expect(play()).toBeNull()
  expect(actions()).toBe(true)
})

test('a mixed banner with no episodes offers the settled series page, and keeps it while another source joins', () => {
  setSite('stub')
  vi.spyOn(Math, 'random').mockReturnValue(0)
  const series = { ...show('from', { title: 'FROM' }), categories: ['SERIES'] }
  const empty = { ...details('from', { title: 'FROM', episodes: 0 }), categories: series.categories }
  const { play, update } = hero([series])
  expect(play()).toBeNull()
  answer.details[series.uri] = { ...empty, settled: false }
  update([series])
  expect(play()).toBeNull()
  answer.details[series.uri] = { ...empty, settled: true }
  update([series])
  const fallback = { label: 'More details', href: `/title/${series.uri}/from` }
  expect(play()).toEqual(fallback)
  answer.details[series.uri] = { ...empty, settled: false }
  update([series])
  expect(play()).toEqual(fallback)
  answer.details[series.uri] = { ...details('from'), categories: series.categories, settled: true }
  update([series])
  expect(play()).toEqual({ label: 'Play', href: `/watch/${series.uri}/ag:(anilist:from-1)` })
})

test('an upcoming film offers its details in the viewer’s language only once settled', async () => {
  setSite('stub')
  vi.spyOn(Math, 'random').mockReturnValue(0)
  const film = { ...show('film'), categories: ['MOVIE'] }
  const media = { ...details('film', { title: 'Future Film', episodes: 1, aired: 0 }), type: 'MOVIE', startDate: '2999-01-01' }
  try {
    await startLanguage({ language: 'de', languages: ['de-DE'] })
    answer.details[film.uri] = { ...media, settled: false }
    const { play, update } = hero([film])
    expect(play()).toBeNull()
    answer.details[film.uri] = { ...media, settled: true }
    update([film])
    expect(play()).toEqual({ label: 'Mehr Details', href: `/title/${film.uri}/future-film` })
  } finally {
    await startLanguage({ language: 'en', languages: ['en-US'] })
  }
})

test('a settled series with a first season waits for that season before offering its details', () => {
  setSite('stub')
  vi.spyOn(Math, 'random').mockReturnValue(0)
  const series = { ...show('blade'), categories: ['SERIES'] }
  const uri = 'ag:(jw:42-1)'
  const season = { ...details('blade', { title: 'Blade Runner 2099', episodes: 0 }), uri, categories: series.categories }
  answer.details[series.uri] = { ...series, episodes: [], seasons: [{ number: 1, uri: 'jw:42-1' }], settled: true }
  const { play, update } = hero([series])
  expect(play()).toBeNull()
  answer.details[uri] = { ...season, settled: false }
  update([series])
  expect(play()).toBeNull()
  answer.details[uri] = { ...season, settled: true }
  update([series])
  expect(play()).toEqual({ label: 'More details', href: `/title/${uri}/blade-runner-2099` })
})

test('a category change that moves the pick shows no Play until the new show\'s details answer', () => {
  vi.spyOn(Math, 'random').mockReturnValue(0)
  answer.details[uriOf('a')] = details('a')
  const { play, shown, update } = hero([show('a')])
  expect(play()?.href).toBe(`/watch/${uriOf('a')}/ag:(anilist:a-1)`)

  update([show('b')])
  expect(shown().title).toBe('b title')
  expect(play()).toBeNull()

  answer.details[uriOf('b')] = details('b')
  update([show('b')])
  expect(play()?.href).toBe(`/watch/${uriOf('b')}/ag:(anilist:b-1)`)
})

test('trailer playback and mute buttons expose accessible names and toggle state on click', () => {
  vi.spyOn(Math, 'random').mockReturnValue(0)
  hero([show('a')])

  const playback = document.body.querySelector('.player-controls button.playback')!
  const mute = document.body.querySelector('.player-controls button.volume-icon')!
  expect(document.body.querySelector('h1.title')?.textContent).toBe('a title')
  expect(playback).not.toBeNull()
  expect(playback.getAttribute('type')).toBe('button')
  expect(playback.getAttribute('aria-label')).toBe('Pause trailer')

  act(() => { playback.dispatchEvent(new Event('click', { bubbles: true })) })
  expect(playback.getAttribute('aria-label')).toBe('Play trailer')

  expect(mute.getAttribute('type')).toBe('button')
  expect(mute.getAttribute('aria-label')).toBe('Unmute')
  act(() => { mute.dispatchEvent(new Event('click', { bubbles: true })) })
  expect(mute.getAttribute('aria-label')).toBe('Mute')
})

test.each(['anime', 'stub', 'movie', 'series'] as const)('%s waits for Play trailer under reduced motion and does not start a different trailer', site => {
  setSite(site)
  const media = { matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }
  vi.stubGlobal('matchMedia', () => media)
  const { host, shown, backdrop, update } = hero([show('first')])
  const toggle = () => host.querySelector<HTMLButtonElement>('button.playback')!
  expect(shown().trailer).toBeUndefined()
  expect(backdrop()).toContain('first-banner.jpg')
  expect(toggle().textContent).toBe('Play trailer')
  expect(host.querySelector('.volume-icon')).toBeNull()
  const first = toggle()
  act(() => first.click())
  expect(shown().trailer).toContain('first')
  expect(toggle()).toBe(first)
  expect(toggle().getAttribute('aria-label')).toBe('Pause trailer')
  update([show('second')])
  expect(shown().trailer).toBeUndefined()
  expect(toggle().textContent).toBe('Play trailer')
})

test('changing the system motion setting while a trailer plays returns to a still image', () => {
  const listeners = new Set<() => void>()
  const media = { matches: false,
    addEventListener: (_: string, fn: () => void) => listeners.add(fn),
    removeEventListener: (_: string, fn: () => void) => listeners.delete(fn),
  }
  vi.stubGlobal('matchMedia', () => media)
  const { shown, backdrop } = hero([show('first')])
  expect(shown().trailer).toContain('first')
  act(() => {
    media.matches = true
    listeners.forEach(fn => fn())
  })
  expect(shown().trailer).toBeUndefined()
  expect(backdrop()).toContain('first-banner.jpg')
})

// The cluster's id the hero held was retired by the merge, and it picked another show.
test('the hero keeps its show when its cluster merges with another of the same show', () => {
  vi.spyOn(Math, 'random').mockReturnValue(0)
  const { shown, update } = hero([show('a'), show('b')])
  const first = shown()
  expect(first.title).toBe('a title')

  const merged = {
    ...show('a', { title: 'a merged title', description: 'merged description' }),
    _id: 'cl:tmdb:a',
    uri: 'ag:(anilist:a,kitsu:a,tmdb:a)',
    handles: ['anilist:a', 'kitsu:a', 'tmdb:a'].map(uri => ({ relation: 'SAME_AS', node: { uri } })),
  }
  update([show('b'), merged])
  expect(shown()).toEqual(first)
})

// Measured 2026-10-13 on series.fkn.app: reading the hero's show asked Apple TV, whose season 1 then took
// the show's card, and the hero re-picked, up to three times in one load. JustWatch's titles score 0.2.
test('the hero keeps its show when the listing draws it as its season', () => {
  vi.useFakeTimers()
  vi.spyOn(Math, 'random').mockReturnValue(0)
  answer.details[uriOf('widows-bay')] = details('widows-bay')
  const { shown, play, update } = hero([show('widows-bay', { score: 0.2 }), show('slow-horses', { score: 0.2 })])
  act(() => { vi.advanceTimersByTime(THEATER_WAIT_MS) })
  const first = shown()
  expect(first.title).toBe('widows-bay title')
  expect(play()?.href).toBe(`/watch/${uriOf('widows-bay')}/ag:(anilist:widows-bay-1)`)

  const season = {
    ...show('widows-bay-s1', { title: 'Widow\u2019s Bay', description: 'season one', score: 0.2 }),
    handles: [{ relation: 'SAME_AS', node: { uri: 'appletv:widows-bay-s1' } }, { relation: 'PART_OF', node: { uri: 'anilist:widows-bay' } }],
  }
  update([season, show('slow-horses', { score: 0.2 })])
  expect(shown()).toEqual(first)
  expect(play()?.href).toBe(`/watch/${uriOf('widows-bay')}/ag:(anilist:widows-bay-1)`)
})

test('a show that leaves the listing is replaced, even with seasons of other shows listed', () => {
  vi.spyOn(Math, 'random').mockReturnValue(0)
  const { shown, update } = hero([show('a'), show('b')])
  expect(shown().title).toBe('a title')

  const seasonOfB = { ...show('b-s1'), handles: [{ relation: 'SAME_AS', node: { uri: 'appletv:b-s1' } }, { relation: 'PART_OF', node: { uri: 'anilist:b' } }] }
  update([seasonOfB])
  expect(shown().title).toBe('b-s1 title')
})

// Measured 2026-10-10: YouTube refuses to embed some trailers (error 150, Kitsu's 9QyiEgv33z4 for
// Black Clover), and the hero then switched to another show about 0.3 s after showing this one.
test('a trailer that fails gives way to the show\'s next trailer, and the show stays', () => {
  vi.spyOn(Math, 'random').mockReturnValue(0)
  const { shown } = hero([show('black-clover', { trailers: ['9QyiEgv33z4', '4MYo8FfiXMA'] }), show('next')])
  expect(shown().trailer).toBe('https://www.youtube.com/watch?v=9QyiEgv33z4')

  act(() => { player.fail() })
  expect(shown()).toEqual({ title: 'black-clover title', description: 'black-clover description', trailer: 'https://www.youtube.com/watch?v=4MYo8FfiXMA' })
})

// Measured 2026-10-25 on anime.fkn.app: the hero held Black Clover Season 2 with only Kitsu's trailer,
// which YouTube refuses to embed (error 150), and showed its banner, while AniList's trailer for the
// show had merged into the listing since and plays.
test('a held show whose trailers all fail plays a trailer its listing gained since', () => {
  vi.spyOn(Math, 'random').mockReturnValue(0)
  const { shown, update } = hero([show('black-clover', { trailers: ['9QyiEgv33z4'] })])
  update([show('black-clover', { title: 'Black Clover Season 2', trailers: ['4MYo8FfiXMA', '9QyiEgv33z4'] })])
  expect(shown().trailer, 'the control: the pick\'s own plays first').toBe('https://www.youtube.com/watch?v=9QyiEgv33z4')

  act(() => { player.fail() })
  expect(shown()).toEqual({ title: 'black-clover title', description: 'black-clover description', trailer: 'https://www.youtube.com/watch?v=4MYo8FfiXMA' })

  act(() => { player.fail() })
  expect(shown().trailer, 'and with the listing\'s failed too, none').toBeUndefined()
})

// Trailers merge in member score order, MyAnimeList's (0.9) ahead of AniList's (0.8), so one answering
// after the listing's trailer started would put its own first.
test('the listing\'s trailer that plays stays when a merge puts another first', () => {
  vi.spyOn(Math, 'random').mockReturnValue(0)
  const { shown, update } = hero([show('black-clover', { trailers: ['9QyiEgv33z4'] })])
  update([show('black-clover', { trailers: ['4MYo8FfiXMA', '9QyiEgv33z4'] })])
  act(() => { player.fail() })
  expect(shown().trailer).toBe('https://www.youtube.com/watch?v=4MYo8FfiXMA')

  update([show('black-clover', { trailers: ['mal-trailer', '4MYo8FfiXMA', '9QyiEgv33z4'] })])
  expect(shown().trailer).toBe('https://www.youtube.com/watch?v=4MYo8FfiXMA')

  act(() => { player.fail() })
  expect(shown().trailer, 'the control: once it fails, the listing\'s first left plays').toBe('https://www.youtube.com/watch?v=mal-trailer')
})

// With YouTube unreachable every embed is reported silent about 10 s after its frame loads, and the
// hero re-picked on each one: six shows in 70 s, measured 2026-10-10.
test('when every trailer of the show fails, the show stays without one', () => {
  vi.spyOn(Math, 'random').mockReturnValue(0)
  const { shown } = hero([show('a'), show('b'), show('c')])

  act(() => { player.fail() })
  act(() => { player.fail() })
  expect(shown()).toEqual({ title: 'a title', description: 'a description', trailer: undefined })
})

// Measured 2026-10-10: TOUGEN ANKI's only trailer (upBWYExYoYc) gets YouTube's error 150 in about 1 load
// in 6, and the hero then kept an empty dark band with pause and mute buttons for a video that was not
// there. The media modal shows the cover in that case.
test('a show with no trailer left shows its banner, or its cover, and no playback controls', () => {
  vi.spyOn(Math, 'random').mockReturnValue(0)
  const { shown, backdrop, controls } = hero([show('tougen', { trailers: ['upBWYExYoYc'] })])
  expect(controls()).toBe(true)
  expect(backdrop()).not.toContain('url(')

  act(() => { player.fail() })
  expect(shown()).toEqual({ title: 'tougen title', description: 'tougen description', trailer: undefined })
  expect(backdrop()).toContain('https://img.test/tougen-banner.jpg')
  expect(controls()).toBe(false)
})

test('with no banner, the cover stands in', () => {
  vi.spyOn(Math, 'random').mockReturnValue(0)
  const { backdrop } = hero([show('tougen', { trailers: [], banners: [] })])
  expect(backdrop()).toContain('https://img.test/tougen-cover.jpg')
})

// Measured 2026-10-25 on anime.fkn.app with the trailer held: the banners merged into the listing after
// the hero picked its show, and the hero kept what it had at the pick, a 425x600 poster for 3 of 10 shows.
test('a banner the listing gains after the pick is drawn once it loads', async () => {
  vi.spyOn(Math, 'random').mockReturnValue(0)
  sources.states = ['connecting']
  const settle = () => act(() => new Promise(resolve => setTimeout(resolve, 10)))
  const { backdrop, shown, update } = hero([show('late-banner', { banners: [] })])
  await settle()
  expect(backdrop(), 'the control: the cover stands in').toContain('https://img.test/late-banner-cover.jpg')

  update([show('late-banner', { title: 'late-banner kitsu title', banners: ['https://img.test/late-banner-kitsu.jpg'] })])
  await settle()
  expect(backdrop()).toContain('https://img.test/late-banner-kitsu.jpg')
  expect(shown().title).toBe('late-banner title')
})

/** Loads every image at its size in `sizes`, as a browser would report its natural size. */
const sizedImages = (sizes: Record<string, [number, number]>) => vi.stubGlobal('Image', class {
  onload?: () => void
  naturalWidth = 0
  naturalHeight = 0
  set src (url: string) {
    ;[this.naturalWidth, this.naturalHeight] = sizes[url] ?? [0, 0]
    setTimeout(() => this.onload?.())
  }
})

// Natural sizes measured 2026-10-25 on anime.fkn.app at 1920x1080: Cyberpunk: Edgerunners 2's poster
// from MyAnimeList, its banner from Kitsu and its fanart from AniZip, which ranks above Kitsu's
test('the backdrop keeps a banner sharp enough for the hero over a higher ranked one that merges in', async () => {
  vi.spyOn(Math, 'random').mockReturnValue(0)
  vi.stubGlobal('innerWidth', 1920)
  vi.stubGlobal('innerHeight', 1080)
  const kitsu = 'https://img.test/edgerunners-kitsu.jpg'
  const fanart = 'https://img.test/edgerunners-fanart.jpg'
  sizedImages({ 'https://img.test/edgerunners-cover.jpg': [480, 600], [kitsu]: [4096, 1049], [fanart]: [1920, 1080] })
  const settle = () => act(() => new Promise(resolve => setTimeout(resolve, 10)))
  const { backdrop, update } = hero([show('edgerunners', { trailers: [], banners: [] })])
  await settle()
  update([show('edgerunners', { trailers: [], banners: [kitsu] })])
  await settle()
  expect(backdrop(), 'the control: the poster gives way to the banner').toContain(kitsu)

  update([show('edgerunners', { trailers: [], banners: [fanart, kitsu] })])
  await settle()
  expect(backdrop()).toContain(kitsu)
})

test('the control: a banner too soft for the hero gives way to a markedly sharper one that merges in', async () => {
  vi.spyOn(Math, 'random').mockReturnValue(0)
  vi.stubGlobal('innerWidth', 1920)
  vi.stubGlobal('innerHeight', 1080)
  const wide = 'https://img.test/soft-wide.jpg'
  const fanart = 'https://img.test/soft-fanart.jpg'
  sizedImages({ [wide]: [1920, 640], [fanart]: [1920, 1080] })
  const settle = () => act(() => new Promise(resolve => setTimeout(resolve, 10)))
  const { backdrop, update } = hero([show('soft', { trailers: [], banners: [wide] })])
  await settle()
  expect(backdrop()).toContain(wide)

  update([show('soft', { trailers: [], banners: [fanart, wide] })])
  await settle()
  expect(backdrop()).toContain(fanart)
})

test('while a source connects, the hero holds its trailer, shows its banner, and plays it once connected', () => {
  vi.spyOn(Math, 'random').mockReturnValue(0)
  sources.states = ['connected', 'connecting']
  const { shown, backdrop, controls } = hero([show('a')])
  expect(shown()).toEqual({ title: 'a title', description: 'a description', trailer: undefined })
  expect(backdrop()).toContain('https://img.test/a-banner.jpg')
  expect(controls()).toBe(false)

  setSources('connected', 'connected')
  expect(shown().trailer).toBe('https://www.youtube.com/watch?v=a')
  expect(controls()).toBe(true)
})

test('a source added while the trailer plays holds it until the source connects', () => {
  vi.spyOn(Math, 'random').mockReturnValue(0)
  const { shown } = hero([show('a')])
  expect(shown().trailer).toBe('https://www.youtube.com/watch?v=a')

  setSources('connecting')
  expect(shown().trailer).toBeUndefined()

  setSources('connected')
  expect(shown().trailer).toBe('https://www.youtube.com/watch?v=a')
})

// Measured 2026-10-25 on anime.fkn.app with one source FKN refuses (not installed by this app): it
// failed 1.6 s after the load and every 6 to 30 s after, and the hero stayed on its banner for 120 s.
test('a source that failed holds no trailer, and neither do its retries', () => {
  vi.spyOn(Math, 'random').mockReturnValue(0)
  sources.states = ['connected', 'connecting']
  const { shown } = hero([show('a')])
  expect(shown().trailer, 'the control: held while it connects').toBeUndefined()

  setSources('connected', 'error')
  expect(shown().trailer).toBe('https://www.youtube.com/watch?v=a')

  setSources('connected', 'retry')
  expect(shown().trailer).toBe('https://www.youtube.com/watch?v=a')
  setSources('connected', 'error')
  expect(shown().trailer).toBe('https://www.youtube.com/watch?v=a')
})

// A source that has not connected in 10 s is stuck, or slow enough that a trailer can wait no longer:
// on a normal network one connected in 0.7 to 2.1 s, measured 2026-10-15.
test('a source still connecting holds the trailer for 10 s at most', () => {
  vi.useFakeTimers()
  vi.spyOn(Math, 'random').mockReturnValue(0)
  sources.states = ['connecting']
  const { shown } = hero([show('a')])
  expect(SOURCES_WAIT_MS).toBe(10_000)
  act(() => { vi.advanceTimersByTime(9_999) })
  expect(shown().trailer).toBeUndefined()

  act(() => { vi.advanceTimersByTime(1) })
  expect(shown().trailer).toBe('https://www.youtube.com/watch?v=a')

  setSources('error')
  setSources('retry')
  expect(shown().trailer).toBe('https://www.youtube.com/watch?v=a')
})

test('the wait counts from when a source starts connecting, and starts again for the next one', () => {
  vi.useFakeTimers()
  vi.spyOn(Math, 'random').mockReturnValue(0)
  const { shown } = hero([show('a')])
  act(() => { vi.advanceTimersByTime(SOURCES_WAIT_MS) })

  setSources('connecting')
  expect(shown().trailer).toBeUndefined()
  act(() => { vi.advanceTimersByTime(SOURCES_WAIT_MS) })
  expect(shown().trailer).toBe('https://www.youtube.com/watch?v=a')

  setSources('connected')
  setSources('connected', 'connecting')
  expect(shown().trailer).toBeUndefined()
})

test('on a connection read as 2G, or with data saving on, the hero holds its trailer until that changes', () => {
  vi.spyOn(Math, 'random').mockReturnValue(0)
  const link = connection({ effectiveType: '2g', saveData: false })
  const { shown, backdrop } = hero([show('a')])
  expect(shown().trailer).toBeUndefined()
  expect(backdrop()).toContain('https://img.test/a-banner.jpg')

  link.change({ effectiveType: '4g', saveData: true })
  expect(shown().trailer).toBeUndefined()

  link.change({ saveData: false })
  expect(shown().trailer).toBe('https://www.youtube.com/watch?v=a')
})

test('when the home hero is a bare show container, Play follows its first season', () => {
  vi.spyOn(Math, 'random').mockReturnValue(0)
  const showUri = 'ag:(jw:369881)'
  const seasonUri = 'jw:369881-101'
  const bareShow = {
    ...show('jw-show', { title: 'Crystal Lake' }),
    _id: 'cl:jw:369881',
    uri: showUri,
    handles: [{ relation: 'SAME_AS', node: { uri: 'jw:369881' } }],
  }
  answer.details[showUri] = {
    ...bareShow,
    seasons: [{ number: 1, uri: seasonUri }],
    episodes: [{ uri: 'ag:(jw:6980914)', episodeNumber: 1, releaseDate: '2026-10-01', handles: [] }],
  }
  answer.details[`ag:(${seasonUri})`] = {
    ...bareShow,
    uri: `ag:(${seasonUri})`,
    handles: [{ relation: 'SAME_AS', node: { uri: seasonUri } }],
    seasons: [{ number: 1, uri: seasonUri }],
    episodes: [{ uri: 'ag:(amazon:gti1,jw:6980914)', episodeNumber: 1, releaseDate: '2026-10-01', handles: [] }],
  }
  const { play } = hero([bareShow])
  expect(play()).toEqual({ label: 'Play', href: `/watch/ag:(${seasonUri})/ag:(amazon:gti1,jw:6980914)` })
})

test('keeps playing the active trailer on a low-score series when later sources prepend another trailer', () => {
  vi.useFakeTimers()
  const random = vi.spyOn(Math, 'random').mockReturnValue(0)
  try {
    const first = show('series-a', { title: 'Series A', trailers: ['t1'], score: 0.3 })
    const other = show('series-b', { title: 'Series B', trailers: ['t3'], score: 0.3 })
    const { shown, update } = hero([first, other])
    act(() => { vi.advanceTimersByTime(THEATER_WAIT_MS) })
    expect(shown().trailer).toBe('https://www.youtube.com/watch?v=t1')

    const prepended = show('series-a', { title: 'Series A', trailers: ['t2', 't1'], score: 0.3 })
    update([prepended, other])
    expect(shown().trailer).toBe('https://www.youtube.com/watch?v=t1')
  } finally {
    random.mockRestore()
    vi.useRealTimers()
  }
})

test('holds the playing series and trailer when a trailerless season card replaces the container in mediaNodes', () => {
  vi.useFakeTimers()
  const random = vi.spyOn(Math, 'random').mockReturnValue(0)
  try {
    const initialShow = show('from', { title: 'FROM', trailers: ['t1'], score: 0.3 })
    const seasonCard = {
      ...show('from-season', { title: 'FROM', description: '', trailers: [], score: 0.2 }),
      handles: [
        { relation: 'SAME_AS', node: { uri: 'appletv:from-s1' } },
        { relation: 'PART_OF', node: { uri: initialShow.handles[0]!.node.uri } },
      ],
    }
    const other = show('mobland', { title: 'MobLand', trailers: ['t2'], score: 0.3 })

    const { shown, update } = hero([initialShow, other])
    act(() => { vi.advanceTimersByTime(THEATER_WAIT_MS) })
    expect(shown().title).toBe('FROM')
    expect(shown().trailer).toBe('https://www.youtube.com/watch?v=t1')

    update([seasonCard, other])
    expect(shown().title).toBe('FROM')
    expect(shown().trailer).toBe('https://www.youtube.com/watch?v=t1')
  } finally {
    random.mockRestore()
    vi.useRealTimers()
  }
})

// stub.fkn.app's banner draws on every row its tab shows, as src/router/home/index.tsx passes them
const book = (id: string, { banners = [`https://img.test/${id}-banner.jpg`] } = {}) => ({ ...show(id, { trailers: [], banners }), categories: ['MANGA'] })
// what a book's page asks of it: no episode, and its readers and publisher's pages as AniList names them, `settled` once
// every source has answered
const bookDetails = (id: string, streamingLinks: object[], settled = true) =>
  ({ ...book(id), descriptions: [], episodes: [], seasons: [], streamingLinks, settled })
const MANGA_PLUS = { site: 'MANGA Plus', url: 'https://mangaplus.shueisha.co.jp/titles/100191', language: 'en', reads: true }
const JUMP_PLUS = { site: 'Shonen Jump Plus', url: 'https://shonenjumpplus.com/episode/10834108156650024834', language: 'ja', reads: true }
const SEVEN_SEAS = { site: 'Seven Seas Entertainment', url: 'https://sevenseasentertainment.com/series/mushoku-tensei', language: 'en' }

test('a book in the banner draws a still with no pause or mute, reads Read as its page does, its reader in the tooltip, and asks no tracking', () => {
  setSite('stub')
  answer.details[uriOf('chainsaw')] = bookDetails('chainsaw', [JUMP_PLUS, MANGA_PLUS])
  vi.spyOn(Math, 'random').mockReturnValue(0.99)
  const { shown, backdrop, controls, play, tooltip } = hero([show('frieren')], [book('chainsaw')])
  expect(shown()).toEqual({ title: 'chainsaw title', description: 'chainsaw description', trailer: undefined })
  expect(backdrop()).toContain('https://img.test/chainsaw-banner.jpg')
  expect(controls()).toBe(false)
  expect(play()).toEqual({ label: 'Read', href: `/read/${uriOf('chainsaw')}` })
  expect(tooltip()).toBe('Read on MANGA Plus')
  expect(answer.asked.map(({ name }) => name), 'the control: the book\'s details are asked').toContain('GetMediaDetails')
  expect(answer.asked.map(({ name }) => name), 'no tracking is asked of a book').not.toContain('MediaTracking')
})

// Mutation: draw the banner's Read without the book, or hand it a novel's.
test('a book whose reader stub\'s reader shows opens there, in this tab, still reading Read, and a light novel its reader\'s page', () => {
  setSite('stub')
  const webtoon = { site: 'WEBTOON', url: 'https://www.webtoons.com/en/action/omniscient-reader/list?title_no=2154', language: 'en', reads: true }
  answer.details[uriOf('omniscient')] = { ...bookDetails('omniscient', [webtoon]), type: 'MANGA' }
  vi.spyOn(Math, 'random').mockReturnValue(0)
  const { host, play, update } = hero([book('omniscient')])
  expect(play()).toEqual({ label: 'Read', href: `/read/${uriOf('omniscient')}` })
  expect(host.querySelector('.actions > .play')?.getAttribute('target'), 'in this tab').toBeNull()
  answer.details[uriOf('novel')] = { ...bookDetails('novel', [webtoon]), categories: ['NOVEL'], type: 'NOVEL' }
  update([{ ...book('novel'), categories: ['NOVEL'] }])
  expect(play(), 'a deferred novel has no external playback').toEqual({ label: 'More details', href: `/title/${uriOf('novel')}/novel-title` })
})

test('a book with no reader in the viewer\'s language opens its page, More details', () => {
  setSite('stub')
  answer.details[uriOf('mushoku')] = bookDetails('mushoku', [JUMP_PLUS, SEVEN_SEAS])
  vi.spyOn(Math, 'random').mockReturnValue(0)
  const { play } = hero([book('mushoku')])
  expect(play()).toEqual({ label: 'More details', href: `/title/${uriOf('mushoku')}/mushoku-title` })
})

// the banner read More details from a book's first answer, which named no reader yet, and Read once AniList's came
test('a book draws no button before a reader is known, then Read, never More details first', () => {
  setSite('stub')
  vi.spyOn(Math, 'random').mockReturnValue(0)
  answer.details[uriOf('chainsaw')] = bookDetails('chainsaw', [], false)
  const { play, update, actions } = hero([book('chainsaw')])
  const labels = [play()?.label]
  answer.details[uriOf('chainsaw')] = bookDetails('chainsaw', [JUMP_PLUS, MANGA_PLUS])
  update([book('chainsaw')])
  labels.push(play()?.label)
  expect(labels).toEqual([undefined, 'Read'])
  expect(actions(), 'its place held all along').toBe(true)
})

// where a source never ends, as a refused one does not for some seconds, a reader already known is not kept waiting
test('a book whose reader is known draws Read before its details settle', () => {
  setSite('stub')
  vi.spyOn(Math, 'random').mockReturnValue(0)
  answer.details[uriOf('chainsaw')] = bookDetails('chainsaw', [JUMP_PLUS, MANGA_PLUS], false)
  const { play } = hero([book('chainsaw')])
  expect(play()?.label).toBe('Read')
})

test('a book with no reader draws More details once its details settle, and nothing before', () => {
  setSite('stub')
  vi.spyOn(Math, 'random').mockReturnValue(0)
  answer.details[uriOf('mushoku')] = bookDetails('mushoku', [JUMP_PLUS], false)
  const { play, update } = hero([book('mushoku')])
  expect(play()).toBeNull()

  answer.details[uriOf('mushoku')] = bookDetails('mushoku', [JUMP_PLUS, SEVEN_SEAS])
  update([book('mushoku')])
  expect(play()).toEqual({ label: 'More details', href: `/title/${uriOf('mushoku')}/mushoku-title` })
})

// white text over a bright picture read at about 1 to 1; tests/sites.spec.ts measures it over a white one
test('on stub.fkn.app the banner dims a picture drawn in a trailer\'s place, and neither a trailer nor another site\'s picture', () => {
  setSite('stub')
  vi.spyOn(Math, 'random').mockReturnValue(0)
  const stub = hero([show('tougen', { trailers: ['upBWYExYoYc'] })])
  expect(stub.dimmed(), 'a trailer').toBe(false)
  act(() => { player.fail() })
  expect(stub.backdrop()).toContain('https://img.test/tougen-banner.jpg')
  expect(stub.dimmed()).toBe(true)

  setSite('anime')
  const anime = hero([show('kaiju', { trailers: [] })])
  expect(anime.backdrop()).toContain('https://img.test/kaiju-banner.jpg')
  expect(anime.dimmed()).toBe(false)
})

// the banner's details query is the one every site's banner asks with, so a change made for stub.fkn.app's books is read
// here before it reaches the other three
test('on anime.fkn.app the banner asks its show\'s details with its uri and the description as HTML, nothing more', () => {
  vi.spyOn(Math, 'random').mockReturnValue(0)
  answer.details[uriOf('frieren')] = details('frieren')
  const { play } = hero([show('frieren')])
  expect(play()?.label, 'the control: the answer reached the banner').toBe('Play')
  const asked = answer.asked.filter(({ name }) => name === 'GetMediaDetails').map(({ variables }) => JSON.stringify(variables))
  expect([...new Set(asked)].map(variables => JSON.parse(variables))).toEqual([{ input: { uri: uriOf('frieren') }, descriptionInput: { type: 'HTML' } }])
})

// JustWatch alone fills Popular movies and Popular shows, so on about half of stub.fkn.app's loads the banner drew nothing
// for the full wait over a row that had answered
test('on stub.fkn.app a final row draws at once, where a row a better source can still fill waits for it', () => {
  vi.useFakeTimers()
  setSite('stub')
  vi.spyOn(Math, 'random').mockReturnValue(0)
  const film = show('film', { score: 0.2 })
  expect(hero({ nodes: [film], final: true }).shown().title).toBe('film title')
  const waits = hero({ nodes: [show('kitsu', { score: 0.3 })], final: false })
  expect(waits.shown().title, 'the control').toBe('')

  act(() => { vi.advanceTimersByTime(THEATER_WAIT_MS) })
  expect(waits.shown().title).toBe('kitsu title')
})

test('on movies.fkn.app the banner waits as it always has, its one row final or not', () => {
  vi.useFakeTimers()
  setSite('movie')
  vi.spyOn(Math, 'random').mockReturnValue(0)
  const { shown } = hero({ nodes: [show('film', { score: 0.2 })], final: true })
  expect(shown().title).toBe('')

  act(() => { vi.advanceTimersByTime(THEATER_WAIT_MS) })
  expect(shown().title).toBe('film title')
})

test('on stub.fkn.app a load lands on one row or another: the anime, its trailer playing with Play, or the books', () => {
  setSite('stub')
  answer.details[uriOf('frieren')] = details('frieren')
  const random = vi.spyOn(Math, 'random').mockReturnValue(0)
  const anime = hero([show('frieren')], [book('chainsaw')])
  expect(anime.shown().trailer).toBe('https://www.youtube.com/watch?v=frieren')
  expect(anime.controls()).toBe(true)
  expect(anime.play()).toEqual({ label: 'Play', href: `/watch/${uriOf('frieren')}/ag:(anilist:frieren-1)` })

  random.mockReturnValue(0.99)
  expect(hero([show('frieren')], [book('chainsaw')]).shown().title).toBe('chainsaw title')
})

test('on stub.fkn.app a title with neither trailer nor banner is skipped, where the other sites draw its cover', () => {
  setSite('stub')
  vi.spyOn(Math, 'random').mockReturnValue(0)
  expect(hero([show('bare', { trailers: [], banners: [] }), show('art', { trailers: [], banners: ['https://img.test/art.jpg'] })]).shown().title).toBe('art title')
  expect(hero([book('bare', { banners: [] })]).shown().title, 'a book with no banner').toBe('')

  setSite('anime')
  const other = hero([show('bare', { trailers: [], banners: [] })])
  expect(other.shown().title).toBe('bare title')
  expect(other.backdrop()).toContain('https://img.test/bare-cover.jpg')
})

// the home's Reads tab drew the anime the All tab had picked, its trailer and Play, over an empty row
test('a tab keeps the title it is filling over only where it lists its kind, so an empty Reads tab draws none', () => {
  setSite('stub')
  vi.spyOn(Math, 'random').mockReturnValue(0)
  const anime = { ...show('frieren'), categories: ['ANIME', 'SERIES'] }
  const { shown, tab } = hero([anime], [], [], [])
  expect(shown().title).toBe('frieren title')

  tab(MediaCategory.Anime, [])
  expect(shown().title, 'the control: the Anime tab keeps it while its row fills').toBe('frieren title')

  tab('BOOKS', [])
  expect(shown()).toEqual({ title: '', description: '', trailer: undefined })

  tab('BOOKS', [book('chainsaw')])
  expect(shown().title).toBe('chainsaw title')
})
