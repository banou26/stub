import { mount, unmount, withIntl } from '../components/dom'

import type { ComponentChildren } from 'preact'
import { render } from 'preact'
import { act } from 'preact/test-utils'
import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'

import { forgetOfflineBrowse } from '../../../src/router/offline/store'
import TrendingListAction from '../../../src/router/home/trending-list-action'

const fake = vi.hoisted(() => ({
  listed: [] as string[],
  books: [] as string[],
  lists: new Set<string>(),
  tracking: vi.fn(),
  asked: [] as string[],
  answer: new Map<string, object>(),
  retry: vi.fn(),
}))
vi.mock('urql', () => ({
  useSubscription: ({ variables, pause }: { variables?: { input?: { uri: string }, medium?: string }, pause?: boolean }) => {
    if (pause) return [{}]
    if (!variables?.input) {
      fake.lists.add(variables?.medium ?? 'default')
      const listed = variables?.medium === 'BOOK' ? fake.books : fake.listed
      return [{ data: { viewerLists: { rows: listed.map(uri => ({ uri })) } } }]
    }
    const uri = variables.input.uri
    fake.asked.push(uri)
    return [fake.answer.get(uri) ?? {}, fake.retry]
  },
}))
vi.mock('lucide-react', () => ({ Check: () => <i>check</i>, Plus: () => <i>plus</i>, X: () => null }))
vi.mock('../../../src/components/modal-backdrop', () => ({
  default: ({ children }: { children: ComponentChildren }) => <div role="dialog">{children}</div>,
}))
vi.mock('../../../src/components/media-tracking', () => ({
  default: (props: { uri: string, title: string, movie: boolean }) => {
    fake.tracking(props)
    return <div data-track={props.uri} data-movie={String(props.movie)}>{props.title}</div>
  },
}))

const film = 'ag:(jw:21,omdb:tt0000021)'
const show = 'ag:(jw:7)'
const first = 'ag:(jw:7-11)'
const second = 'ag:(jw:7-12)'
const item = (uri: string, title = 'The film') => ({
  uri, titles: [{ title, language: 'en' }], categories: [uri === film ? 'MOVIE' : 'SERIES'],
  handles: [], covers: [], settled: true,
})
const response = (uri: string, media: object | null) => ({ operation: { variables: { input: { uri } } }, data: { media } })
let host: HTMLElement
const draw = (uri: string, fields: object = {}) => act(() => {
  render(withIntl(<TrendingListAction media={{ ...item(uri), ...fields } as never}/>), host)
})
const button = () => host.querySelector<HTMLButtonElement>('.trending-list')!
const click = () => act(() => { button().click() })
const target = () => host.querySelector('[data-track]')?.getAttribute('data-track')
beforeEach(() => {
  host = mount(null)
  fake.listed = []
  fake.books = []
  fake.lists.clear()
  fake.tracking.mockClear()
  fake.asked = []
  fake.retry.mockClear()
  fake.answer.clear()
})
afterEach(() => {
  unmount(host)
  window.dispatchEvent(new Event('online'))
})

test('the button follows the loaded list without fetching a title until a press', () => {
  draw(film)
  expect(button().getAttribute('aria-label')).toBe('Add to list · The film')
  expect(button().textContent).toBe('plus')
  fake.listed = ['omdb:tt0000021']
  draw(film)
  expect(button().textContent).toBe('check')
  expect(fake.asked).toEqual([])
  expect([...fake.lists]).toEqual(['default'])
  fake.answer.set(film, response(film, item(film)))
  click()
  expect(target()).toBe(film)
  expect(host.querySelector('[data-movie=true]')).toBeTruthy()
  act(() => { host.querySelector<HTMLButtonElement>('.close')!.click() })
  expect(host.querySelector('[role=dialog]')).toBeNull()
})

const shared = 'ag:(anilist:8)'
const manga = { ...item(shared, 'A book'), type: 'MANGA', categories: ['MANGA'] }

test.each(['JP', 'KR'])('reading shelves use only the book list and edit chapters and volumes for %s', countryOfOrigin => {
  const book = {
    ...manga, chapterCount: 50, volumeCount: 4, countryOfOrigin,
    genres: ['Fantasy'], tags: ['Travel'], spoilerTags: ['Memory'], isAdult: false,
    covers: [{ url: 'cover.png' }], seasons: [{ number: 1, uri: 'jw:7-11' }],
  }
  fake.listed = [shared]
  draw(shared, book)
  expect([...fake.lists]).toEqual(['BOOK'])
  expect(button().textContent).toBe('plus')
  fake.books = [shared]
  draw(shared, book)
  expect(button().textContent).toBe('check')
  expect(fake.asked).toEqual([])
  fake.answer.set(shared, response(shared, book))
  click()
  expect(new Set(fake.asked)).toEqual(new Set([shared]))
  expect(fake.tracking).toHaveBeenCalledWith(expect.objectContaining({
    uri: shared, categories: ['MANGA'], type: 'MANGA', chapterCount: 50, volumeCount: 4,
    title: 'A book', cover: 'cover.png', countryOfOrigin, movie: false,
    labels: { genres: ['Fantasy'], tags: ['Travel', 'Memory'], adult: false },
  }))
})

test('the same catalogue address in another medium starts fresh and rejects old details in both directions', () => {
  fake.books = [shared]
  fake.answer.set(shared, response(shared, item(shared)))
  draw(shared)
  expect(button().textContent).toBe('plus')
  click()
  expect(target()).toBe(shared)
  draw(shared, manga)
  expect(host.querySelector('[role=dialog]')).toBeNull()
  expect(button().textContent).toBe('check')
  click()
  expect(target()).toBeUndefined()
  fake.answer.set(shared, response(shared, manga))
  draw(shared, manga)
  expect(target()).toBe(shared)
  draw(shared)
  expect(host.querySelector('[role=dialog]')).toBeNull()
  expect(button().textContent).toBe('plus')
  click()
  expect(target()).toBeUndefined()
})

test('a partial show cannot be edited while its seasons are still loading', () => {
  fake.answer.set(show, response(show, { ...item(show), settled: false, seasons: [] }))
  draw(show)
  click()
  expect(target()).toBeUndefined()
  expect(host.querySelector('[role=status]')?.textContent).toBe('Loading')
  fake.answer.set(show, response(show, { ...item(show), seasons: [{ number: 1, uri: 'jw:7-11' }] }))
  draw(show)
  expect(target()).toBeUndefined()
  fake.answer.set(first, response(first, { ...item(first), settled: false, seasons: [] }))
  draw(show)
  expect(target()).toBe(first)
})

test('the wait ends if the catalogue settles without season links', () => {
  fake.answer.set(show, response(show, { ...item(show), settled: false, seasons: null }))
  draw(show)
  click()
  expect(target()).toBeUndefined()
  fake.answer.set(show, response(show, { ...item(show), settled: true, seasons: [] }))
  draw(show)
  expect(target()).toBe(show)
})

test.each([film, first, 'ag:(anilist:8)'])('a specific title %s can open before other sources finish', uri => {
  fake.answer.set(uri, response(uri, { ...item(uri), settled: false, seasons: [] }))
  draw(uri)
  click()
  expect(target()).toBe(uri)
})

test('a show tracks its first season only once that season answers, ignoring stale results', () => {
  const seasons = [{ number: 1, uri: 'jw:7-11' }, { number: 2, uri: 'jw:7-12' }]
  fake.listed = [second]
  fake.answer.set(show, response(show, { ...item(show), seasons }))
  fake.answer.set(first, response(second, item(second)))
  draw(show)
  click()
  expect(fake.asked).toEqual([show, first])
  expect(target()).toBeUndefined()
  fake.answer.set(first, response(first, { ...item(first, 'Season 1'), seasons, handles: [{ node: { uri: 'jw:7-11' } }] }))
  draw(show)
  expect(target()).toBe(first)
  expect(host.querySelector('[data-track]')?.textContent).toBe('Season 1')
  draw(first)
  expect(button().textContent).toBe('plus')
  expect(target()).toBeUndefined()
  draw(show)
  expect(host.querySelector('[role=dialog]')).toBeNull()
})

test('a show reflects the season added from the dialog even if the shelf still names the parent', () => {
  fake.answer.set(show, response(show, { ...item(show), seasons: [{ number: 1, uri: 'jw:7-11' }] }))
  fake.answer.set(first, response(first, item(first)))
  draw(show)
  click()
  act(() => { host.querySelector<HTMLButtonElement>('.close')!.click() })
  fake.listed = [second]
  draw(show)
  expect(button().textContent).toBe('plus')
  fake.listed = [first]
  draw(show)
  expect(button().textContent).toBe('check')
  draw(film)
  expect(button().textContent).toBe('plus')
})

test('an unavailable answer offers retry and a hidden title cannot be tracked', () => {
  fake.answer.set(film, response(film, null))
  draw(film)
  click()
  expect(target()).toBeUndefined()
  act(() => { host.querySelector<HTMLButtonElement>('.retry')!.click() })
  expect(fake.retry).toHaveBeenCalledWith({ requestPolicy: 'network-only' })
  fake.answer.set(film, response(film, { ...item(film), isAdult: true }))
  draw(film)
  expect(target()).toBeUndefined()
})

test('account changes and loss of connection close the editor without reopening it', () => {
  fake.answer.set(film, response(film, item(film)))
  draw(film)
  click()
  expect(target()).toBe(film)
  act(() => { forgetOfflineBrowse() })
  expect(target()).toBeUndefined()
  click()
  expect(target()).toBe(film)
  act(() => { window.dispatchEvent(new Event('offline')) })
  expect(target()).toBeUndefined()
  expect(button().disabled).toBe(true)
  act(() => { window.dispatchEvent(new Event('online')) })
  expect(button().disabled).toBe(false)
  expect(target()).toBeUndefined()
})
