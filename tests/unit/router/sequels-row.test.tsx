// Install a document before Emotion loads.
import { mount, unmount, withIntl } from '../components/dom'

import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'
import { render } from 'preact'
import { act } from 'preact/test-utils'
import { Router } from 'wouter'
import { memoryLocation } from 'wouter/memory-location'

import { memoryStorage } from '../party/fake-room'
import { MediaCategory } from '../../../src/generated/graphql'
import { setSite } from '../../../src/site'
import { setSourceEnabled } from '../../../src/sources/disabled-sources'
import { setTitlePreference } from '../../../src/utils/title-preference'
import { TitlePreferenceProvider } from '../../../src/utils/use-title-preference'
import { missedSequels } from '../../../src/router/home/sequels-setting'

const fake = vi.hoisted(() => ({
  viewer: undefined as unknown,
  device: 'initial',
  connected: false,
  availability: vi.fn<() => Promise<string>>(),
  confirmed: 'initial',
  optedIn: true,
  locked: false,
  error: undefined as unknown,
  fetch: vi.fn<typeof fetch>(),
  change: (_: { switched: boolean }) => {},
  onListed: vi.fn<(uris: string[]) => void>(),
}))
vi.mock('urql', () => ({
  useSubscription: () => [{ data: { viewerLists: fake.viewer }, error: fake.error }],
}))
vi.mock('../../../src/worker/browser-fetch', () => ({ browserFetch: fake.fetch }))
vi.mock('lucide-react', () => ({ Bell: () => null, ChevronLeft: () => null, ChevronRight: () => null }))
vi.mock('../../../src/worker', () => ({
  trackingDevice: async ({ accountOnly, deviceOnly }: { accountOnly?: boolean, deviceOnly?: boolean }) => {
    if (fake.connected ? !accountOnly : !deviceOnly) throw new Error('Different scope')
    return fake.device
  },
}))
vi.mock('../../../src/tracking/fkn-cloud-live', () => ({
  trackerCloud: {
    availability: fake.availability,
    unlocked: async () => !fake.locked,
    list: async () => ({ ok: [{ path: (await import('../../../src/tracking/account-link')).joinedPath(fake.confirmed) }] }),
    read: async () => ({ ok: JSON.stringify({ 'stub.home.missed-sequels': fake.optedIn ? 'on' : null }) }),
  },
  onTrackerAccountChange: async (change: typeof fake.change) => { fake.change = change; return () => {} },
}))
vi.mock('../../../src/components/draggable', () => ({ default: ({ children }: { children: unknown }) => children }))
vi.mock('react-window', async () => {
  const { h } = await import('preact')
  return {
    useGridCallbackRef: () => [null, () => {}],
    Grid: ({ cellComponent, cellProps, columnCount }: { cellComponent: (props: object) => null, cellProps: object, columnCount: number }) =>
      h('div', null, Array.from({ length: columnCount }, (_, columnIndex) =>
        h(cellComponent, { ...cellProps, key: columnIndex, columnIndex, rowIndex: 0, style: {} }))),
  }
})

const { default: NewEpisodes } = await import('../../../src/router/home/new-episodes-row')
const watched = (uri: string, status = 'COMPLETED') => ({
  uri, _id: uri, type: 'TV', mediaStatus: 'FINISHED', episodeCount: 12, answers: [],
  summary: { status, progress: 12, updatedAt: '2026-10-10' },
})
const list = (id: string, state = 'SIGNED_OUT', account = '') =>
  ({ state, stubDevice: id === 'stub' ? 'initial' : undefined, tracker: { id, account, signedIn: state === 'LISTED' } })
const complete = [list('stub', 'LISTED'), list('mal'), list('anilist'), list('trakt'), list('simkl')]
const first = watched('anilist:12')
const answer = (id = 12, english = 'Second season') => Response.json({
  data: { Page: { media: [{ id, relations: { edges: [{ relationType: 'SEQUEL', node: {
    id: 25, idMal: 575, status: 'RELEASING', type: 'ANIME', isAdult: false, format: 'TV',
    title: { english, romaji: 'Dai ni', native: '第二' }, episodes: 12, studios: { nodes: [{ name: 'Studio' }] },
    coverImage: { extraLarge: 'https://s4.anilist.co/large.jpg', large: 'https://s4.anilist.co/small.jpg' },
  } }] } }] } },
})
const location = memoryLocation({ path: '/' })
let host: HTMLElement
beforeEach(() => {
  vi.stubGlobal('localStorage', memoryStorage())
  vi.stubGlobal('Image', class { set src (_: string) {} })
  fake.viewer = { lists: complete, rows: [first] }
  fake.error = undefined
  fake.onListed.mockClear()
  fake.device = fake.confirmed = 'initial'
  fake.connected = fake.locked = false
  fake.availability.mockReset().mockImplementation(async () => fake.connected ? 'connected' : 'disconnected')
  fake.optedIn = true
  fake.fetch.mockReset().mockImplementation(async () => answer())
  host = mount(null)
})
afterEach(() => {
  unmount(host)
  setSite('stub')
  vi.unstubAllGlobals()
})

const draw = (category?: MediaCategory) => act(() => {
  render(withIntl(<Router hook={location.hook} searchHook={location.searchHook}>
    <TitlePreferenceProvider><NewEpisodes category={category} onListed={fake.onListed}/></TitlePreferenceProvider>
  </Router>), host)
})
const settle = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })
const shelf = () => host.querySelector('[data-missed-sequels]')
const title = () => shelf()?.querySelector('.category-item .title')?.textContent

test('Home reuses My list, honors the title setting and removes a planned sequel without a second lookup', async () => {
  draw()
  await settle()
  expect(fake.fetch).not.toHaveBeenCalled()
  act(() => missedSequels.set(true))
  await settle()
  expect(shelf()?.querySelector('h2')?.textContent).toBe('Sequels You Missed')
  expect(title()).toBe('Second season')
  expect(shelf()?.querySelector('.link')?.getAttribute('href')).toBe('/media/ag:(anilist:25,mal:575)/second-season')
  expect(shelf()?.querySelector<HTMLElement>('.category-item')?.style.backgroundImage).toContain('/large.jpg')
  expect(shelf()?.querySelector('.studio')?.textContent).toContain('Studio')
  expect(shelf()?.querySelector('.count')?.textContent).toBe('12 EPS')
  act(() => setTitlePreference('jp-en'))
  expect(title()).toBe('Dai ni')
  act(() => setTitlePreference('jp'))
  expect(title()).toBe('第二')
  fake.viewer = { lists: complete, rows: [first, watched('mal:575', 'PLANNING')] }
  draw()
  expect(shelf()).toBeNull()
  expect(fake.fetch).toHaveBeenCalledOnce()
})

test('only complete lists on All and Anime can start the optional request', async () => {
  missedSequels.set(true)
  for (const category of [MediaCategory.Movie, MediaCategory.Series]) draw(category)
  setSite('series')
  draw()
  setSite('movie')
  draw()
  setSite('stub')
  for (const state of ['LOADING', 'ERROR', 'PAUSED', 'NO_ID']) {
    fake.viewer = { lists: [...complete.slice(0, -1), list('simkl', state)], rows: [first] }
    draw()
  }
  fake.viewer = { lists: complete, rows: [] }
  draw()
  fake.viewer = { lists: complete, rows: [watched('anilist:12', 'PLANNING')] }
  draw()
  fake.viewer = { lists: complete, rows: [first] }
  fake.error = new Error('subscription failed')
  draw()
  fake.error = undefined
  fake.viewer = { lists: complete.slice(0, -1), rows: [first] }
  draw()
  expect(fake.fetch).not.toHaveBeenCalled()
  expect(shelf()).toBeNull()

  act(() => setSourceEnabled('simkl', false))
  draw(MediaCategory.Anime)
  await settle()
  expect(title()).toBe('Second season')
  expect(fake.fetch).toHaveBeenCalledOnce()
  act(() => setSourceEnabled('simkl', true))
  expect(shelf()).toBeNull()
})

test('disabling AniList cancels a pending lookup, and disabling the shelf removes an existing result', async () => {
  missedSequels.set(true)
  setSourceEnabled('anilist', false)
  draw()
  expect(fake.fetch).not.toHaveBeenCalled()
  const late = Promise.withResolvers<Response>()
  fake.fetch.mockReturnValueOnce(late.promise)
  act(() => setSourceEnabled('anilist', true))
  await settle()
  const signal = fake.fetch.mock.calls[0]?.[1]?.signal
  expect(signal?.aborted).toBe(false)
  act(() => setSourceEnabled('anilist', false))
  expect(signal?.aborted).toBe(true)
  late.resolve(answer())
  await settle()
  expect(shelf()).toBeNull()
  act(() => setSourceEnabled('anilist', true))
  await settle()
  expect(title()).toBe('Second season')
  act(() => missedSequels.set(false))
  expect(shelf()).toBeNull()
})

test('an opted-in local list stays usable when no cloud transport is available', async () => {
  fake.availability.mockResolvedValue('unknown')
  missedSequels.set(true)
  draw()
  await settle()
  expect(title()).toBe('Second season')
  expect(fake.availability).not.toHaveBeenCalled()
})

test('the local opt-in does not authorize reading an account journal while sync catches up', async () => {
  fake.connected = true
  missedSequels.set(true)
  draw()
  await settle()
  expect(fake.fetch).not.toHaveBeenCalled()
})

test('changing viewers discards a pending response even when both viewers watched the same title', async () => {
  missedSequels.set(true)
  const late = Promise.withResolvers<Response>()
  fake.fetch.mockReturnValueOnce(late.promise)
  draw()
  await settle()
  const signal = fake.fetch.mock.calls[0]?.[1]?.signal
  act(() => fake.change({ switched: false }))
  expect(signal?.aborted).toBe(false)
  fake.device = fake.confirmed = 'second'
  act(() => fake.change({ switched: true }))
  expect(signal?.aborted).toBe(true)
  expect(fake.fetch).toHaveBeenCalledOnce()
  fake.viewer = { lists: complete, rows: [first] }
  draw()
  await settle()
  expect(fake.fetch).toHaveBeenCalledOnce()
  fake.viewer = { lists: [{ ...complete[0], stubDevice: 'second' }, ...complete.slice(1)], rows: [first] }
  draw()
  await settle()
  expect(title()).toBe('Second season')
  late.resolve(answer(12, 'Old viewer'))
  await settle()
  expect(title()).toBe('Second season')
  act(() => fake.change({ switched: true }))
  expect(shelf()).toBeNull()
  expect(fake.fetch).toHaveBeenCalledTimes(2)
})

test('enabling the shelf mid-switch never shares the old journal even after an unrelated tracker publishes', async () => {
  draw()
  fake.connected = true
  localStorage.setItem('stub.settings.account', '{}')
  fake.confirmed = 'new'
  act(() => missedSequels.set(true))
  await settle()
  expect(fake.fetch).not.toHaveBeenCalled()
  fake.device = 'new'
  fake.viewer = { lists: [...complete.slice(0, -1), list('simkl', 'LISTED', 'new')], rows: [first, watched('anilist:9')] }
  draw()
  await settle()
  expect(fake.fetch).not.toHaveBeenCalled()
  fake.viewer = { lists: [{ ...complete[0], stubDevice: 'new' }, ...complete.slice(1)], rows: [first] }
  draw()
  await settle()
  expect(title()).toBe('Second season')
  expect(fake.fetch).toHaveBeenCalledOnce()
  const body = fake.fetch.mock.calls[0]?.[1]?.body
  if (typeof body !== 'string') throw new Error('Expected an AniList request')
  expect(JSON.parse(body).variables.ids).toEqual([12])
})

test.each(['locked', 'opted out', 'unknown device'])('no lookup on a cached preference for an account that is %s', async state => {
  fake.connected = true
  localStorage.setItem('stub.settings.account', '{}')
  fake.optedIn = state !== 'opted out'
  fake.locked = state === 'locked'
  if (state === 'unknown device') fake.device = ''
  missedSequels.set(true)
  draw()
  await settle()
  expect(fake.fetch).not.toHaveBeenCalled()
})

test('a new tracker account or a failed list drops old suggestions, and a catalogue error leaves Continue watching alone', async () => {
  missedSequels.set(true)
  const continuing = { ...watched('anilist:12', 'WATCHING'), summary: {
    status: 'WATCHING', progress: 3, updatedAt: new Date().toISOString(), title: 'Continue me',
  } }
  const viewer = (account: string, state = 'LISTED') => ({
    lists: [...complete.slice(0, -1), list('simkl', state, account)], rows: [continuing],
  })
  fake.viewer = viewer('Ada')
  draw()
  await settle()
  expect(title()).toBe('Second season')
  fake.fetch.mockRejectedValueOnce(new TypeError('offline'))
  fake.viewer = viewer('Vic')
  draw()
  expect(shelf()).toBeNull()
  await settle()
  expect(fake.fetch).toHaveBeenCalledTimes(2)
  expect(host.querySelector('[data-continue-watching] .title-text')?.textContent).toBe('Continue me')
  expect(shelf()).toBeNull()
  fake.viewer = viewer('Vic', 'LOADING')
  draw()
  fake.viewer = viewer('Vic')
  draw()
  await settle()
  expect(title()).toBe('Second season')
  fake.viewer = viewer('Vic', 'ERROR')
  draw()
  expect(shelf()).toBeNull()
})

test('list edits that reorder watched titles reuse the answer, a different set cancels the pending work', async () => {
  missedSequels.set(true)
  fake.viewer = { lists: complete, rows: [first, watched('anilist:30')] }
  draw()
  await settle()
  expect(title()).toBe('Second season')
  const newer = { ...watched('anilist:30'), summary: { ...first.summary, updatedAt: '2026-11-01' } }
  fake.viewer = { lists: complete, rows: [newer, first] }
  draw()
  expect(fake.fetch).toHaveBeenCalledOnce()
  const late = Promise.withResolvers<Response>()
  fake.fetch.mockReturnValueOnce(late.promise)
  fake.viewer = { lists: complete, rows: [watched('anilist:30')] }
  draw()
  await settle()
  const signal = fake.fetch.mock.calls[1]?.[1]?.signal
  expect(shelf()).toBeNull()
  fake.viewer = { lists: complete, rows: [first] }
  draw()
  expect(signal?.aborted).toBe(true)
  await settle()
  expect(title()).toBe('Second season')
  late.resolve(answer(30, 'Retired result'))
  await settle()
  expect(title()).toBe('Second season')
})

test('rankings can exclude both displayed list rows and release their titles when they go away', async () => {
  const next = { ...first, summary: { ...first.summary, status: 'WATCHING', progress: 2, updatedAt: new Date().toISOString() } }
  fake.viewer = { lists: complete, rows: [next] }
  missedSequels.set(true)
  draw()
  await settle()
  expect(title()).toBe('Second season')
  expect(fake.onListed).toHaveBeenLastCalledWith(['anilist:12', 'ag:(anilist:25,mal:575)'])
  fake.viewer = { lists: complete, rows: [] }
  draw()
  await settle()
  expect(fake.onListed).toHaveBeenLastCalledWith([])
})
