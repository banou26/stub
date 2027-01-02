// Install the DOM before Emotion reads it.
import { mount, unmount, withIntl } from '../components/dom'

import type { DetailsMedia } from '../../../src/router/home/media-details'
import type { Tracked } from '../../../src/router/title/facts'

import { render } from 'preact'
import { act } from 'preact/test-utils'
import { Client, Provider, subscriptionExchange } from 'urql'
import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'
import { Router } from 'wouter'
import { memoryLocation } from 'wouter/memory-location'

import { settings } from '../../../src/settings-store'
import { setSourceEnabled } from '../../../src/sources/disabled-sources'
import { BLUR_EPISODE_SCORES_KEY } from '../../../src/utils/blur-episode-scores'
import { savePosition } from '../../../src/utils/watch-positions'

vi.mock('../../../src/worker', () => ({}))
vi.mock('lucide-react', () => ({ ChevronLeft: () => null, ChevronRight: () => null, Star: () => null, Eye: () => null, EyeOff: () => null }))

const { Episodes } = await import('../../../src/router/home/media-details')
const { PlaybackSection } = await import('../../../src/router/settings/playback')
const preference = 'stub.episodes.hide-spoilers'
const store = new Map<string, string>()
const client = new Client({
  url: 'http://test/graphql',
  exchanges: [subscriptionExchange({
    forwardSubscription: () => ({
      subscribe: sink => {
        sink.next({ data: { originPage: { nodes: [{ id: 'nf', name: 'Netflix' }] } }, hasNext: true })
        return { unsubscribe: () => {} }
      },
    }),
  })],
})
const series = {
  uri: 'ag:(anilist:1)', episodeCount: 8,
  episodes: [2, 3, 8].map(n => ({
    uri: `ag:(nf:${n})`, episodeNumber: n, averageScore: 90 + n, releaseDate: n === 8 ? '2099-01-01' : '2024-01-01',
    titles: [{ title: `Surprise ${n}` }], shortDescriptions: [{ shortDescription: `Twist ${n}` }],
    thumbnails: [{ url: `https://example.test/${n}.jpg` }],
    handles: [{ relation: 'SAME_AS', node: { uri: `nf:${n}`, origin: 'nf', url: `https://www.netflix.com/watch/${n}` } }],
  })),
} as unknown as DetailsMedia

let host: HTMLElement
beforeEach(() => {
  store.clear()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => { store.set(key, value) },
    removeItem: (key: string) => { store.delete(key) },
  })
  host = mount(null)
})
afterEach(() => {
  unmount(host)
  vi.unstubAllGlobals()
})

const open = (tracked?: Tracked) => {
  const { hook, history } = memoryLocation({ path: '/', record: true })
  const update = (summary: Tracked, media = series) => act(() => render(withIntl(
    <Provider value={client}><Router hook={hook}><Episodes media={media} tracked={summary}/></Router></Provider>,
  ), host))
  update(tracked)
  return { history, update }
}
const row = (index: number) => host.querySelectorAll<HTMLElement>('.episode')[index]!
const reveal = (index: number) => row(index).querySelector<HTMLButtonElement>('button.episode-details')!

test('the episode guide labels filler and recaps without revealing titles or guessing conflicting labels', () => {
  store.set(preference, 'on')
  const { update } = open()
  const flags = [{ filler: true }, { recap: true }, { filler: true, recap: true }]
  update(undefined, { ...series, episodes: series.episodes.map((episode, i) => ({ ...episode, ...flags[i] })) })
  expect(row(0).querySelector('.episode-kind')?.textContent).toBe('Filler')
  expect(row(1).querySelector('.episode-kind')?.textContent).toBe('Recap')
  expect(row(2).querySelector('.episode-kind')).toBeNull()
  expect(host.textContent).not.toContain('Surprise')
  expect(row(0).querySelector('.episode-link')?.getAttribute('aria-label')).toContain('Filler')
  act(() => setSourceEnabled('mal', false))
  expect(host.querySelector('.episode-kind')).toBeNull()
  act(() => setSourceEnabled('mal', true))
  expect(row(0).querySelector('.episode-kind')?.textContent).toBe('Filler')
  update(undefined)
  expect(host.querySelector('.episode-kind')).toBeNull()
})

test('only the selected row reveals its title, thumbnail, synopsis and rating, without starting playback', () => {
  store.set(preference, 'on')
  const { history, update } = open()
  expect(row(0).outerHTML).not.toMatch(/Surprise|Twist|92%/)
  expect(row(0).querySelector('.episode-link')?.getAttribute('aria-label')).toBe('Episode 2')
  expect(row(0).querySelector('.episode-link')?.getAttribute('href')).toBe('/watch/ag:(anilist:1)/ag:(nf:2)')
  expect(row(0).querySelector('.thumbnail[data-hidden] img')?.getAttribute('alt')).toBe('')
  expect(reveal(0).getAttribute('aria-label')).toBe('Show episode 2 details')
  expect(reveal(0).getAttribute('aria-expanded')).toBe('false')
  act(() => reveal(0).click())
  expect(reveal(0).getAttribute('aria-label')).toBe('Hide episode 2 details')
  expect(reveal(0).getAttribute('aria-expanded')).toBe('true')
  expect(row(0).querySelector('.thumbnail')?.hasAttribute('data-hidden')).toBe(false)
  expect(row(0).textContent).toContain('Surprise 2')
  expect(row(0).textContent).toContain('Twist 2')
  expect(row(0).querySelector('.episode-rating.revealed')?.textContent).toContain('92%')
  expect(row(1).outerHTML).not.toMatch(/Surprise|Twist|93%/)
  expect(history).toEqual(['/'])
  const first = series.episodes[0]!
  const change = (uri: string) => update(undefined, { ...series, episodes: [{ ...first, uri }] })
  change('ag:(nf:2,cr:2)')
  expect(reveal(0).getAttribute('aria-expanded')).toBe('true')
  act(() => reveal(0).click())
  expect(row(0).outerHTML).not.toMatch(/Surprise|Twist|92%/)
  act(() => reveal(0).click())
  change('ag:(nf:22)')
  expect(row(0).outerHTML).not.toMatch(/Surprise|Twist|92%/)
})

test('a compatible tracker reveals watched rows as it loads and never exposes an unaired episode', () => {
  store.set(preference, 'on')
  const { update } = open()
  expect(host.textContent).not.toContain('Surprise')
  update({ status: 'COMPLETED', episodeCount: 24 })
  expect(host.textContent).not.toContain('Surprise')
  update({ status: 'WATCHING', progress: 2, episodeCount: 8 })
  expect(row(0).textContent).toContain('Surprise 2')
  expect(row(0).querySelector('.episode-rating.revealed')).not.toBeNull()
  expect(reveal(0)).toBeNull()
  expect(row(1).textContent).not.toContain('Surprise')
  update({ status: 'COMPLETED', episodeCount: 8 })
  expect(row(1).textContent).toContain('Surprise 3')
  expect(row(2).textContent).not.toContain('Surprise')
  expect(row(2).querySelector('.episode-link')).toBeNull()
})

test('no empty reveal button while details load, and a previous rating click cannot show new details', () => {
  const { update } = open()
  act(() => row(0).querySelector<HTMLButtonElement>('button.episode-rating')!.click())
  expect(row(0).querySelector('.episode-rating.revealed')).not.toBeNull()
  act(() => settings.setItem(preference, 'on'))
  expect(row(0).outerHTML).not.toMatch(/Surprise|Twist|92%/)
  update(undefined, { ...series, episodes: [{
    ...series.episodes[0]!, titles: [], shortDescriptions: [], averageScore: null, thumbnails: [],
  }] })
  expect(reveal(0)).toBeNull()
  update(undefined)
  expect(reveal(0).getAttribute('aria-expanded')).toBe('false')
  expect(row(0).outerHTML).not.toMatch(/Surprise|Twist|92%/)
})

test('a partial local play stays protected with its progress bar and a finish reveals only that episode', () => {
  store.set(preference, 'on')
  store.set(BLUR_EPISODE_SCORES_KEY, 'off')
  open()
  act(() => savePosition('nf:2', { time: 84, duration: 100 }))
  expect(row(0).querySelector('.bar')?.getAttribute('aria-valuenow')).toBe('84')
  expect(row(0).outerHTML).not.toMatch(/Surprise|Twist|92%/)
  act(() => savePosition('nf:2', { time: 85, duration: 100 }))
  expect(row(0).textContent).toContain('Surprise 2')
  expect(row(1).textContent).not.toContain('Surprise')
  act(() => settings.removeItem(preference))
  expect(row(1).textContent).toContain('Surprise 3')
  expect(row(1).querySelector('.episode-rating.revealed')).not.toBeNull()
})

test('hiding spoilers is opt-in and preserves the independent rating preference', () => {
  act(() => render(withIntl(<PlaybackSection/>), host))
  const inputFor = (label: string) => [...host.querySelectorAll('label')].find(node => node.textContent === label)!.querySelector('input')!
  const hide = inputFor('Hide episode spoilers')
  const ratings = inputFor('Blur episode ratings')
  const toggle = (checked: boolean) => act(() => {
    hide.checked = checked
    hide.dispatchEvent(new Event('change', { bubbles: true }))
  })
  expect(hide.hasAttribute('checked')).toBe(false)
  expect(ratings.hasAttribute('checked')).toBe(true)
  toggle(true)
  expect(store.get(preference)).toBe('on')
  expect(ratings.disabled).toBe(true)
  toggle(false)
  expect(store.has(preference)).toBe(false)
  expect(ratings.disabled).toBe(false)
  expect(ratings.hasAttribute('checked')).toBe(true)
  expect(store.has(BLUR_EPISODE_SCORES_KEY)).toBe(false)
})
