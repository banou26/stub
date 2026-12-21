import { mount, unmount } from './dom'

import { afterEach, expect, test, vi } from 'vite-plus/test'
import { act } from 'preact/test-utils'
import { render } from 'preact'

const harness = vi.hoisted(() => ({
  on: false,
  targets: {} as Record<string, boolean>,
  change: (() => {}) as () => void,
  path: '/',
  now: 0,
  videos: [] as unknown[],
  books: [] as unknown[],
  queried: [] as string[],
  media: {} as Record<string, unknown>,
  save: vi.fn(async (_variables: unknown) => ({})),
}))
vi.mock('../../../src/tracking/compact-prefs', () => ({ viewerPrefs: { read: () => ({ targets: harness.targets }) } }))
vi.mock('wouter', () => ({ useLocation: () => [harness.path] }))
vi.mock('../../../src/tracking/auto-pause-setting', () => ({
  readAutoPause: () => harness.on,
  watchAutoPause: (change: () => void) => { harness.change = change; return () => {} },
}))
vi.mock('../../../src/utils/use-now', () => ({ useNow: () => harness.now }))
vi.mock('urql', () => ({
  useMutation: () => [null, harness.save],
  useSubscription: ({ query, pause, variables }: { query: { definitions: { name: { value: string } }[] }, pause?: boolean, variables?: { medium?: string, input?: { uri: string, units?: boolean } } }) => {
    if (pause) return [{}]
    const name = query.definitions[0]!.name.value
    harness.queried.push(name)
    if (name === 'ViewerLists') return [{ data: { viewerLists: { rows: variables?.medium === 'BOOK' ? harness.books : harness.videos, lists: [] } } }]
    const input = variables!.input!
    harness.queried.push(JSON.stringify(input))
    return [{ data: { media: harness.media[input.uri] } }]
  },
}))

const { default: AutoPause } = await import('../../../src/components/auto-pause')

const row = (uri: string, trackers = ['stub']) => ({
  uri, type: 'TV', mediaStatus: null,
  answers: trackers.map(id => ({
    tracker: { id, canWrite: true }, state: 'LISTED',
    entry: { _id: id + '-entry', updatedAt: '2020-01-31T00:00:00.000Z', status: 'WATCHING', progress: 2 },
  })),
})
const video = { uri: 'anilist:1', type: 'TV', categories: ['ANIME', 'SERIES'], status: 'FINISHED', settled: true, episodes: [] }
const book = { uri: 'anilist:2', type: 'MANGA', categories: ['MANGA'], status: 'FINISHED', settled: true, episodes: [] }
const hosts: HTMLElement[] = []
const draw = () => {
  const host = mount(<AutoPause/>)
  hosts.push(host)
  return host
}
const enable = async (on: boolean) => act(async () => { harness.on = on; harness.change() })
const tick = async (host: HTMLElement) => act(async () => { harness.now += 30_000; render(<AutoPause/>, host) })

afterEach(() => {
  while (hosts.length) unmount(hosts.pop()!)
  harness.on = false
  harness.targets = {}
  harness.path = '/'
  harness.now = 0
  harness.queried.length = 0
  harness.videos = []
  harness.books = []
  harness.media = {}
  harness.save.mockReset()
  vi.unstubAllGlobals()
})

test('off by default, then checks one inactive work at a time on both media and never repeats a stale edit', async () => {
  harness.videos = [row(video.uri, ['stub', 'trakt', 'simkl'])]
  harness.books = [row(book.uri, ['anilist', 'mal'])]
  harness.media = { [video.uri]: video, [book.uri]: book }
  const host = draw()
  expect(harness.queried).toEqual([])
  await enable(true)
  await vi.waitFor(() => expect(harness.save).toHaveBeenCalledTimes(1))
  expect(harness.save).toHaveBeenCalledWith({ input: {
    uri: video.uri, medium: 'VIDEO', trackers: ['stub'], entry: { status: 'PAUSED' },
    autoPause: { id: 'stub-entry', updatedAt: '2020-01-31T00:00:00.000Z', progress: 2, progressVolumes: null },
  } })
  await tick(host)
  await vi.waitFor(() => expect(harness.save).toHaveBeenCalledTimes(3))
  expect(harness.queried).toContain(JSON.stringify({ uri: book.uri, units: true }))
  expect(harness.save.mock.calls.slice(1)).toMatchObject([
    [{ input: { medium: 'BOOK', trackers: ['anilist'] } }], [{ input: { medium: 'BOOK', trackers: ['mal'] } }],
  ])
  await tick(host)
  expect(harness.save).toHaveBeenCalledTimes(3)
})

test('leaving the opt-in profile while an edit is pending prevents the next tracker from being changed', async () => {
  harness.videos = [row(video.uri, ['stub', 'anilist'])]
  harness.media = { [video.uri]: video }
  const pending = Promise.withResolvers<object>()
  harness.save.mockImplementationOnce(() => pending.promise)
  draw()
  await enable(true)
  await vi.waitFor(() => expect(harness.save).toHaveBeenCalledTimes(1))
  await enable(false)
  await act(async () => { pending.resolve({}) })
  expect(harness.save).toHaveBeenCalledTimes(1)
})

test('the current player, an offline tab and a disabled setting do no background work', async () => {
  harness.on = true
  harness.videos = [row(video.uri)]
  harness.media = { [video.uri]: video }
  harness.path = '/watch/anilist:1/nf:1'
  const host = draw()
  expect(harness.queried).toEqual([])
  harness.path = '/read/anilist:2/ch:1'
  await tick(host)
  expect(harness.queried).toEqual([])
  harness.path = '/rewind'
  await tick(host)
  expect(harness.queried).toEqual([])
  harness.path = '/settings'
  await tick(host)
  expect(harness.queried).toEqual([])
  harness.path = '/'
  vi.stubGlobal('navigator', { onLine: false })
  act(() => { window.dispatchEvent(new Event('offline')) })
  await tick(host)
  expect(harness.queried).toEqual([])
  await enable(false)
  expect(harness.save).not.toHaveBeenCalled()
})


test('a synced target opt-out prevents a check and blocks a queued second tracker', async () => {
  harness.targets = { stub: false }
  harness.videos = [row(video.uri)]
  harness.books = [row(book.uri, ['anilist', 'mal'])]
  harness.media = { [video.uri]: video, [book.uri]: book }
  const pending = Promise.withResolvers<object>()
  harness.save.mockImplementationOnce(() => pending.promise)
  draw()
  await enable(true)
  await vi.waitFor(() => expect(harness.save).toHaveBeenCalledTimes(1))
  expect(harness.queried).not.toContain(JSON.stringify({ uri: video.uri }))
  expect(harness.save.mock.calls[0]).toMatchObject([{ input: { trackers: ['anilist'] } }])
  harness.targets.mal = false
  await act(async () => { pending.resolve({}) })
  expect(harness.save).toHaveBeenCalledTimes(1)
})
