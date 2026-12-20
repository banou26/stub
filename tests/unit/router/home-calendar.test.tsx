import { mount, unmount, withIntl } from '../components/dom'
import { act } from 'preact/test-utils'
import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'
import { Router } from 'wouter'
import { memoryLocation } from 'wouter/memory-location'

import { DiscoveryRow } from '../../../src/router/home/discovery-row'
import { HOME_DISCOVERY_KEY, setHomeDiscovery, readHomeDiscovery, watchHomeDiscovery } from '../../../src/router/home/discovery-setting'
import { setCalendarFilter } from '../../../src/router/calendar/filter'
import { SETTINGS_KEYS } from '../../../src/settings-sync'
import { memoryStorage } from '../party/fake-room'

vi.mock('lucide-react', () => ({ ChevronRight: () => null }))
vi.mock('../../../src/router/home/discovery-posters', () => ({
  DiscoveryPosters: ({ posters }: { posters: { media: { uri: string }, detail: JSX.Element }[] }) =>
    <div>{posters.map(item => <article data-uri={item.media.uri}>{item.detail}</article>)}</div>,
}))
vi.mock('../../../src/router/home/recommended-row', () => ({ default: () => <div id="picks"/> }))

const work = (uri: string, day: number, hour: number) => ({
  uri, titles: [{ title: uri }], covers: [],
  nextAiringEpisode: { episodeNumber: 3, airingAt: new Date(2026, 11, day, hour).toISOString() },
})
type Props = Parameters<typeof DiscoveryRow>[0]
const hosts: HTMLElement[] = []
const draw = (props: Partial<Props> = {}) => {
  const location = memoryLocation({ path: '/' })
  const host = mount(withIntl(<Router hook={location.hook}>
    <DiscoveryRow now={new Date(2026, 11, 16, 9).getTime()} rows={[]} stored={{}} season={[]} reading={false} {...props}/>
  </Router>))
  hosts.push(host)
  return host
}
const titles = (host: HTMLElement) => [...host.querySelectorAll('article')].map(e => e.getAttribute('data-uri'))
beforeEach(() => { vi.stubGlobal('localStorage', memoryStorage()) })
afterEach(() => {
  while (hosts.length) unmount(hosts.pop()!)
  vi.unstubAllGlobals()
})

test('Home is off unless chosen, and follows the account and other tabs as calendar filters do', () => {
  expect(readHomeDiscovery()).toBe(false)
  const changed = vi.fn()
  const stop = watchHomeDiscovery(changed)
  setHomeDiscovery(true)
  expect(readHomeDiscovery()).toBe(true)
  setHomeDiscovery(false)
  expect(localStorage.getItem(HOME_DISCOVERY_KEY)).toBeNull()
  expect(changed).toHaveBeenCalledTimes(2)
  stop()
  expect(SETTINGS_KEYS).toContain(HOME_DISCOVERY_KEY)
})

test('Coming up keeps one future airing per show in seven local days, in time order', () => {
  const shared = work('anilist:1', 16, 10)
  const host = draw({
    season: [shared, work('anilist:2', 16, 19), work('tvmaze:8', 16, 12), shared, work('tvmaze:9', 17, 11),
      work('anilist:old', 16, 8), work('anilist:late', 23, 0)],
  })
  expect(titles(host)).toEqual(['anilist:1', 'tvmaze:8', 'anilist:2', 'tvmaze:9'])
  expect(host.querySelector('time')?.textContent).toMatch(/Today.+10:00/)
  expect(host.querySelector('a')?.getAttribute('href')).toBe('/calendar')
  expect(host.querySelector('#picks')).toBeNull()
  act(() => host.querySelectorAll('button')[1]!.click())
  expect(host.querySelector('a')?.getAttribute('href')).toBe('/search?view=for-you')
  expect(host.querySelector('#picks')).not.toBeNull()
  expect(titles(host)).toEqual([])
})

test('Coming up follows Calendar across list aliases and includes releases outside the season', () => {
  setCalendarFilter('WATCHING')
  const host = draw({
    season: [work('ag:(anilist:1,mal:2)', 16, 10), work('anilist:3', 16, 19)],
    rows: [
      { uri: 'mal:2', summary: { status: 'REWATCHING' } },
      { uri: 'anilist:4', summary: { status: 'PLANNING' }, nextAiringEpisode: work('anilist:4', 17, 10).nextAiringEpisode },
    ],
  })
  expect(titles(host)).toEqual(['ag:(anilist:1,mal:2)'])
  act(() => setCalendarFilter('PLANNING'))
  expect(titles(host)).toEqual(['anilist:4'])
})

test('without an airing, For you and the full Calendar are still reachable', () => {
  const host = draw()
  expect(host.querySelector('.status')?.textContent).toBe('No releases')
  expect(host.querySelectorAll('button')).toHaveLength(2)
  expect(host.querySelector('a')?.getAttribute('href')).toBe('/calendar')
})
