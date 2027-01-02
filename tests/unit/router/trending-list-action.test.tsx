import { mount, unmount, withIntl } from '../components/dom'

import type { ComponentChildren } from 'preact'
import { render } from 'preact'
import { act } from 'preact/test-utils'
import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'

import { forgetOfflineBrowse } from '../../../src/router/offline/store'
import TrendingListAction from '../../../src/router/home/trending-list-action'

const fake = vi.hoisted(() => ({
  listed: [] as string[],
  asked: [] as string[],
  answer: new Map<string, object>(),
  retry: vi.fn(),
}))
vi.mock('urql', () => ({
  useSubscription: ({ variables, pause }: { variables?: { input: { uri: string } }, pause?: boolean }) => {
    if (pause) return [{}]
    if (!variables) return [{ data: { viewerLists: { rows: fake.listed.map(uri => ({ uri })) } } }]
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
  default: ({ uri, title, movie }: { uri: string, title: string, movie: boolean }) =>
    <div data-track={uri} data-movie={String(movie)}>{title}</div>,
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
const draw = (uri: string) => act(() => {
  render(withIntl(<TrendingListAction media={item(uri) as never}/>), host)
})
const button = () => host.querySelector<HTMLButtonElement>('.trending-list')!
const click = () => act(() => { button().click() })
const target = () => host.querySelector('[data-track]')?.getAttribute('data-track')
beforeEach(() => {
  host = mount(null)
  fake.listed = []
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
  fake.answer.set(film, response(film, item(film)))
  click()
  expect(target()).toBe(film)
  expect(host.querySelector('[data-movie=true]')).toBeTruthy()
  act(() => { host.querySelector<HTMLButtonElement>('.close')!.click() })
  expect(host.querySelector('[role=dialog]')).toBeNull()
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
