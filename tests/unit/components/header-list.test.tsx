// FIRST: ./dom installs the document @emotion/react reads at module scope.
import { mount, unmount, withIntl } from './dom'

import { afterEach, expect, test, vi } from 'vite-plus/test'
import { act } from 'preact/test-utils'
import { Router } from 'wouter'
import { memoryLocation } from 'wouter/memory-location'

// HOR-1064 (a My list page): its link sits beside Settings on the sites that keep anime, the only thing the trackers list.
// APP-1444 (a release calendar page): the calendar's link sits beside it on the same sites, the only ones whose page
// answers.

vi.mock('lucide-react', () => ({ CalendarDays: () => null, ChevronDown: () => null, ListVideo: () => null, Menu: () => null, ScanSearch: () => null, Search: () => null, Settings: () => null, X: () => null }))
vi.mock('../../../src/components/account-widget', () => ({ default: () => null, menuStyle: [] }))
vi.mock('../../../src/components/party-widget', () => ({ default: () => null }))
const where = vi.hoisted(() => ({ site: 'anime' }))
vi.mock('../../../src/site', async importOriginal => {
  const real = await importOriginal<typeof import('../../../src/site')>()
  return { ...real, get site () { return where.site }, siteLinks: [], offersCalendar: () => real.offersCalendar(where.site as typeof real.site) }
})

const { Header } = await import('../../../src/components/header')

const hosts: HTMLElement[] = []
afterEach(() => {
  while (hosts.length) unmount(hosts.pop()!)
  vi.unstubAllGlobals()
})

const links = (site: string) => {
  where.site = site
  const location = memoryLocation({ path: '/' })
  const host = mount(withIntl(<Router hook={location.hook} searchHook={location.searchHook}><Header/></Router>))
  hosts.push(host)
  return [...host.querySelectorAll('.actions a')].map(link => link.getAttribute('href'))
}

test('the anime site and the all-in-one site link to My list and the calendar beside Settings, and the film and series sites do not', () => {
  expect(links('anime')).toEqual(['/list', '/calendar', '/settings'])
  expect(links('stub')).toEqual(['/list', '/calendar', '/settings'])
  expect(links('movie')).toEqual(['/settings'])
  expect(links('series')).toEqual(['/settings'])
})

test('My list and Settings carry their names and the calendar keeps its icon alone', () => {
  links('stub')
  const items = hosts.at(-1)!.querySelectorAll('.actions a')
  expect([...items].map(link => [link.getAttribute('title'), link.textContent])).toEqual([
    ['My list', 'My list'], ['Calendar', ''], ['Settings', 'Settings'],
  ])
})

test('a narrow embedded header opens both destinations and dismisses the menu when the icons return', () => {
  const listeners = new Set<() => void>()
  const query = { matches: true,
    addEventListener: (_: string, fn: () => void) => listeners.add(fn),
    removeEventListener: (_: string, fn: () => void) => listeners.delete(fn),
  }
  vi.stubGlobal('matchMedia', () => query)
  links('stub')
  const host = hosts.at(-1)!
  const toggle = () => host.querySelector<HTMLButtonElement>('button[aria-label="Menu"]')
  expect(toggle()).not.toBeNull()
  expect(host.querySelector<HTMLInputElement>('form input')?.placeholder).toBe('Search')
  act(() => toggle()!.click())
  expect([...document.querySelectorAll('[role="menu"] a')].map(link => link.getAttribute('href'))).toEqual(['/list', '/calendar'])
  act(() => {
    query.matches = false
    listeners.forEach(fn => fn())
  })
  expect(document.querySelector('[role="menu"]')).toBeNull()
  expect(toggle()).toBeNull()
  expect(host.querySelector<HTMLInputElement>('form input')?.placeholder).toBe('Search anime, shows, movies…')
})
