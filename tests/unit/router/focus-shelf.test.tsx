import { mount, unmount, withIntl } from '../components/dom'

import { afterEach, expect, test, vi } from 'vite-plus/test'
import { render } from 'preact'
import { act } from 'preact/test-utils'
import { Router } from 'wouter'
import { memoryLocation } from 'wouter/memory-location'

import { MediaCategory, MediaHandleRelation } from '../../../src/generated/graphql'
import { startLanguage } from '../../../src/i18n'

vi.mock('lucide-react', () => ({ ChevronLeft: () => null, ChevronRight: () => null }))
vi.mock('react-window', () => ({ Grid: vi.fn(), useGridCallbackRef: vi.fn() }))
vi.mock('../../../src/components/draggable', () => ({ default: ({ children }: { children: unknown }) => children }))
vi.mock('../../../src/components/media-friends', () => ({ MediaFriends: () => null }))

const { default: FocusShelf } = await import('../../../src/router/home/focus-shelf')
type Shows = Parameters<typeof FocusShelf>[0]['mediaNodes']
const show = (id: string, title: string): Shows[number] => {
  const node = { id, uri: `jw:${id}`, _id: `jw:${id}`, origin: 'jw' }
  return {
    ...node, titles: [{ language: 'en', title }], categories: [MediaCategory.Series],
    shortDescriptions: [{ language: 'en', shortDescription: `Synopsis ${id}` }],
    handles: [{ relation: MediaHandleRelation.SameAs, node }],
    trailers: [], covers: [], banners: [], genres: [], episodeCount: 10,
  }
}

const first = show('1', 'Lanterns')
const second = show('2', 'Ted Lasso')
const third = show('3', 'Slow Horses')

let host: HTMLElement
afterEach(() => {
  if (host) unmount(host)
  vi.useRealTimers()
})

const shelf = (shows: Shows) => {
  const { hook } = memoryLocation()
  const tree = (nodes: Shows) => withIntl(<Router hook={hook}><FocusShelf name="shows" mediaNodes={nodes}/></Router>)
  host = mount(tree(shows))
  return {
    update: (nodes: Shows) => act(() => { render(tree(nodes), host) }),
    active: () => host.querySelector('[data-featured] a[aria-current]')?.textContent,
    key: (key: string) => act(() => {
      host.querySelector('[data-featured] a')!.dispatchEvent(Object.assign(new Event('keydown', { bubbles: true }), { key }))
    }),
    click: (label: string) => act(() => { host.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!.click() }),
  }
}

test('every show has one title link in source order and only the featured show has a synopsis', () => {
  const { active, click, key } = shelf([first, second, third])
  const links = () => [...host.querySelectorAll('a.card')].map(link => [link.textContent, link.getAttribute('href')])
  const original = [['Lanterns', '/media/jw:1/lanterns'], ['Ted Lasso', '/media/jw:2/ted-lasso'], ['Slow Horses', '/media/jw:3/slow-horses']]
  expect(links()).toEqual(original)
  expect(active()).toBe('Lanterns')
  click('Next')
  expect(active()).toBe('Ted Lasso')
  expect(host.querySelector('.short-description')?.textContent).toBe('Synopsis 2')
  expect(host.querySelectorAll('.short-description')).toHaveLength(1)
  expect(host.querySelector('.count')?.textContent).toBe('10 Episodes')
  key('Home')
  click('Previous')
  expect(active()).toBe('Slow Horses')
  key('ArrowRight')
  expect(active()).toBe('Lanterns')
  key('End')
  expect(active()).toBe('Slow Horses')
  expect(links()).toEqual(original)
})

test('the pick follows a merged id and a replacement season while its links use the latest listing', () => {
  const { active, click, update } = shelf([first, second, third])
  click('Next')
  const merged = { ...second, _id: 'combined' }
  update([first, third, merged])
  expect(active()).toBe('Ted Lasso')
  const season = show('4', 'Season 1')
  season.handles.push({ relation: MediaHandleRelation.PartOf, node: second })
  update([first, third, season])
  expect(active()).toBe('Season 1')
  expect(host.querySelector('[data-featured] a')?.getAttribute('href')).toBe('/media/jw:4/season-1')
  const sibling = show('5', 'Season 2')
  sibling.handles.push({ relation: MediaHandleRelation.PartOf, node: second })
  update([first, sibling, season])
  expect(active()).toBe('Season 1')
  update([first])
  expect(active()).toBe('Lanterns')
  expect(host.querySelector('button')).toBeNull()
})

test('a single show can open before art, a title or a synopsis arrives', () => {
  const { active, update } = shelf([])
  expect(host.querySelector('a')).toBeNull()
  update([{ ...first, shortDescriptions: [], titles: [] }])
  expect(active()).toBe('Unknown title')
  expect(host.querySelector('a')?.getAttribute('href')).toBe('/media/jw:1')
  expect(host.querySelector('button, .backdrop, .short-description')).toBeNull()
})

test('resting on a poster widens it, but pressing to drag cancels the pending change', () => {
  vi.useFakeTimers()
  const { active } = shelf([first, second, third])
  const link = host.querySelectorAll('a')[1]!
  const point = (type: string) => act(() => {
    link.dispatchEvent(Object.assign(new Event(type, { bubbles: true }), { pointerType: 'mouse', buttons: 0 }))
  })
  point('pointermove')
  point('pointerdown')
  act(() => { vi.advanceTimersByTime(200) })
  expect(active()).toBe('Lanterns')
  point('pointermove')
  act(() => { vi.advanceTimersByTime(200) })
  expect(active()).toBe('Ted Lasso')
  act(() => { host.querySelector('a')!.dispatchEvent(new Event('focusin', { bubbles: true })) })
  expect(active()).toBe('Lanterns')
})

test('Arabic reverses the arrow keys', async () => {
  await startLanguage({ language: 'ar', languages: ['ar'] })
  try {
    const { active, key } = shelf([first, second, third])
    key('ArrowLeft')
    expect(active()).toBe('Ted Lasso')
    key('ArrowRight')
    expect(active()).toBe('Lanterns')
  } finally {
    await startLanguage({ language: 'en', languages: ['en-US'] })
  }
})
