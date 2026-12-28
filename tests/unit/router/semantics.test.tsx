// FIRST: ../components/dom installs the document @emotion/react reads at module scope.
import { mount, unmount, withIntl } from '../components/dom'

import { afterEach, expect, test, vi } from 'vite-plus/test'
import { Router } from 'wouter'
import { memoryLocation } from 'wouter/memory-location'

vi.mock('lucide-react', () => ({ ChevronRight: (props: Record<string, unknown>) => <svg {...props}/> }))
const page = vi.hoisted(() => ({ path: '/', setTrackerView: vi.fn() }))
vi.mock('../../../src/tracking/site-sessions', () => ({ setTrackerView: page.setTrackerView }))
vi.mock('../../../src/router/page-under', () => ({
  useAppLocation: () => [page.path, () => {}],
  usePageLocation: () => [page.path, () => {}],
  usePageSearch: () => '',
  usePageUnder: () => undefined,
}))
vi.mock('../../../src/plugin-url', () => ({ pluginHref: (href: string) => href }))
vi.mock('../../../src/components/header', () => ({ default: () => <header/> }))
vi.mock('../../../src/components/footer', () => ({ default: () => <footer/> }))
vi.mock('../../../src/components/plugin-notice', () => ({ default: () => null }))
vi.mock('../../../src/router/home', () => ({
  default: () => <div>Home page</div>,
  ReadingHome: ({ section }: { section: { value: string } }) => <div>{section.value}</div>,
}))
vi.mock('../../../src/router/home/media-modal', () => ({ default: () => null }))
vi.mock('../../../src/router/title', () => ({ default: () => null }))
vi.mock('../../../src/router/person', () => ({ default: () => null }))
vi.mock('../../../src/router/search', () => ({ default: () => null }))
vi.mock('../../../src/router/legal', () => ({ default: () => null }))
vi.mock('../../../src/router/privacy', () => ({ default: () => null }))
vi.mock('../../../src/router/settings', () => ({ default: () => null }))
vi.mock('../../../src/router/rewind', () => ({ default: () => <div>Rewind</div> }))
vi.mock('../../../src/router/list', () => ({ default: () => null }))
vi.mock('../../../src/router/continue', () => ({ default: () => null }))
vi.mock('../../../src/router/calendar', () => ({ default: () => null }))
vi.mock('../../../src/router/watch', () => ({ default: () => null }))
vi.mock('../../../src/router/read', () => ({ default: () => null }))
vi.mock('../../../src/router/read/book', () => ({ default: () => null }))
vi.mock('../../../src/router/party', () => ({ default: () => null }))
vi.mock('../../../src/router/debug', () => ({ default: () => null }))
vi.mock('../../../src/router/not-found', () => ({ default: () => null }))
vi.mock('../../../src/components/party-sync', () => ({ default: () => <div data-party-page/> }))
vi.mock('../../../src/components/party-cursor', () => ({ default: () => <div data-party-pointer/> }))
vi.mock('../../../src/components/party-chat', () => ({ default: () => null }))
vi.mock('../../../src/components/scroll-reset', () => ({ default: () => null }))

const { default: RowTitle } = await import('../../../src/router/home/row-title')
const { default: RouterRoot } = await import('../../../src/router')

const hosts: HTMLElement[] = []
afterEach(() => {
  while (hosts.length) unmount(hosts.pop()!)
  vi.unstubAllGlobals()
})

test('RowTitle renders an h2 heading whether linked or plain', () => {
  const { hook } = memoryLocation({ path: '/' })
  const linked = mount(withIntl(<Router hook={hook}><RowTitle title="Current season" to="/search?season=FALL"/></Router>))
  hosts.push(linked)
  const h2Linked = linked.querySelector('h2.title')!
  expect(h2Linked).not.toBeNull()
  expect(h2Linked.querySelector('a')?.getAttribute('href')).toBe('/search?season=FALL')
  const affordance = h2Linked.querySelector('a > .more')
  expect(affordance?.getAttribute('aria-hidden')).toBe('true')
  expect(affordance?.querySelector('svg')).not.toBeNull()
  expect(h2Linked.textContent).toBe('Current season')

  const plain = mount(withIntl(<Router hook={hook}><RowTitle title="Popular"/></Router>))
  hosts.push(plain)
  const h2Plain = plain.querySelector('h2.title')!
  expect(h2Plain).not.toBeNull()
  expect(h2Plain.querySelector('a')).toBeNull()
  expect(h2Plain.querySelector('.more')).toBeNull()
  expect(h2Plain.textContent).toBe('Popular')
})

const openPage = (path: string) => {
  const url = new URL(path, 'https://stub.fkn.app')
  page.path = url.pathname
  page.setTrackerView.mockClear()
  // Interface previews use browser history alongside the mocked page route.
  vi.stubGlobal('location', url)
  vi.stubGlobal('history', { state: null })
  vi.stubGlobal('addEventListener', window.addEventListener.bind(window))
  vi.stubGlobal('removeEventListener', window.removeEventListener.bind(window))
  const host = mount(withIntl(<RouterRoot/>))
  hosts.push(host)
  return host
}

test.each([['/', 'Home page'], ['/rewind', 'Rewind'], ['/manga', 'MANGA'], ['/webtoons', 'WEBTOONS']] as const)('RouterRoot wraps %s in a main landmark', (path, content) => {
  const host = openPage(path)
  const main = host.querySelector('main.content')!
  expect(main).not.toBeNull()
  expect(main.textContent).toBe(content)
  expect(host.querySelectorAll('[data-party-page], [data-party-pointer]')).toHaveLength(path === '/rewind' ? 0 : 2)
})

test.each([
  ['/', false], ['/privacy', false], ['/settings#sources', false], ['/search?q=film', false],
  ['/list', true], ['/calendar', true], ['/continue', true], ['/search?view=for-you', true],
  ['/settings#tracking', false], ['/title/anilist:1', true], ['/media/anilist:1', true],
  ['/watch/anilist:1/ep:1', true], ['/read/tapas:1', true],
] as const)('a connected tracker may start its first request on %s only if the view needs it (%s)', (path, visible) => {
  openPage(path)
  expect(page.setTrackerView).toHaveBeenCalledExactlyOnceWith(visible)
})
