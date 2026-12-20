import { mount, unmount } from '../components/dom'
import type { GetMediaUnitsSubscription } from '../../../src/generated/graphql'

import { render } from 'preact'
import { act } from 'preact/test-utils'
import { afterEach, expect, test, vi } from 'vite-plus/test'

const state = vi.hoisted(() => ({
  disabled: [] as string[],
  fetch: vi.fn<(url: string, init: RequestInit) => Promise<Response>>(),
}))
vi.mock('../../../src/utils/fetch', () => ({ fetch: state.fetch }))
vi.mock('../../../src/utils/use-setting', () => ({ useSetting: () => state.disabled }))
const { usePublisherChapters } = await import('../../../src/router/home/publisher-chapters')

type Book = NonNullable<GetMediaUnitsSubscription['media']>
const book = (id: string, titles: string[]) => ({
  handles: [{ relation: 'SAME_AS', node: {
    origin: 'anilist', id, type: 'MANGA',
    streamingLinks: titles.map(title => ({ reads: true, url: 'https://www.omoi.com/series/' + title })),
  } }],
} as Book)
const page = (title: string) => new Response(`<div class="m-chapter-row">
  <a class="a-card-link" data-ga-item-id="chapter-id" href="/series/${title}/read/ffc78700-79ec-45d8-834f-82a3d8cc1384"><span class="m-chapter-row__title-cluster">Chapter 1</span></a>
</div>`)
let result: ReturnType<typeof usePublisherChapters>
let host: HTMLElement | undefined
const Read = ({ media }: { media?: Book }) => {
  result = usePublisherChapters(media)
  return null
}
const show = (media?: Book) => {
  if (!host) host = mount(<Read media={media}/>)
  else act(() => render(<Read media={media}/>, host!))
}
afterEach(() => {
  if (host) unmount(host)
  host = undefined
  state.disabled = []
  state.fetch.mockReset()
  vi.useRealTimers()
})

test('repeat subscription results do not fetch again, and a late publisher cannot answer for a different book', async () => {
  const first = Promise.withResolvers<Response>()
  state.fetch.mockReturnValueOnce(first.promise).mockResolvedValueOnce(page('next'))
  show()
  expect(state.fetch).not.toHaveBeenCalled()
  show(book('1', ['bird']))
  show(book('1', ['bird']))
  expect(state.fetch).toHaveBeenCalledOnce()
  expect(result.loading).toBe(true)
  const signal = state.fetch.mock.calls[0]![1].signal!
  show(book('2', ['next']))
  expect(signal.aborted).toBe(true)
  expect(result.lists).toEqual([])
  await act(async () => first.resolve(page('bird')))
  await vi.waitFor(() => expect(result.loading).toBe(false))
  expect(result.lists[0]!.chapters[0]!.url).toContain('/series/next/')
  state.disabled = ['omoi']
  show(book('2', ['next']))
  expect(result.lists).toEqual([])
  expect(result.loading).toBe(false)
  expect(state.fetch).toHaveBeenCalledTimes(2)
})

test('a silent permission prompt expires without blocking the book or accepting a late arrival', async () => {
  vi.useFakeTimers()
  const first = Promise.withResolvers<Response>()
  state.fetch.mockReturnValueOnce(first.promise)
  show(book('1', ['bird']))
  expect(result.loading).toBe(true)
  await act(async () => { await vi.advanceTimersByTimeAsync(10_001) })
  expect(result.loading).toBe(false)
  expect(state.fetch.mock.calls[0]![1].signal!.aborted).toBe(true)
  await act(async () => first.resolve(page('bird')))
  expect(result.lists.flatMap(list => list.chapters)).toEqual([])
})

test('the same publisher URL on another book requires a new catalogue check', async () => {
  state.fetch.mockResolvedValueOnce(page('bird')).mockResolvedValueOnce(new Response(''))
  show(book('1', ['bird']))
  await vi.waitFor(() => expect(result.lists[0]?.chapters.length).toBe(1))
  show(book('2', ['bird']))
  expect(result.lists).toEqual([])
  await vi.waitFor(() => expect(result.loading).toBe(false))
  expect(result.lists.flatMap(list => list.chapters)).toEqual([])
  expect(state.fetch).toHaveBeenCalledTimes(2)
})
