// FIRST: ./dom installs the document @emotion/react reads at module scope.
import { button, mount, unmount, withIntl } from './dom'

import type { FetchLike } from '../../../src/worker/backoff'

import { render } from 'preact'
import { act } from 'preact/test-utils'
import { afterEach, expect, test, vi } from 'vite-plus/test'

const fake = vi.hoisted(() => ({
  fetch: vi.fn<FetchLike>(),
  disabled: [] as string[],
  changed: () => {},
}))
vi.mock('lucide-react', () => ({
  EyeOff: () => null, MessageCircle: () => null, RotateCw: () => null, ThumbsDown: () => null, ThumbsUp: () => null,
}))
vi.mock('../../../src/utils/fetch', () => ({ fetch: fake.fetch }))
vi.mock('../../../src/sources/disabled-sources', () => ({
  readDisabledSources: () => fake.disabled,
  watchDisabledSources: (changed: () => void) => {
    fake.changed = changed
    return () => { fake.changed = () => {} }
  },
}))

const { CommentList, useReaderComments } = await import('../../../src/components/comments')
const en = 'webtoon:en.10-14'
const ko = 'naver:ko.20-16'
const post = (id: number) => ({
  id, body: 'Made text ' + id, createdBy: { name: 'Made name ' + id }, createdAt: Date.UTC(2026, 0, id),
})
const page = (posts: unknown[], next?: string) => Response.json({ result: { posts, pagination: { next } } })
const spoiler = (id: number) => ({
  ...post(id), settings: { spoilerFilter: 'ON' }, activeChildPostCount: 7, sectionGroup: { sections: [{ type: 'GIPHY' }] },
})
const failed = () => new Response(null, { status: 503 })

let host: HTMLElement
let state: ReturnType<typeof useReaderComments>
const Reader = ({ uris, active, panel }: { uris: string[], active: boolean, panel: boolean }) => {
  state = useReaderComments(uris, active)
  return <CommentList key={panel ? 'panel' : 'end'} state={state}/>
}
const show = (uris = [en], active = true, panel = false) => {
  const node = withIntl(<Reader uris={uris} active={active} panel={panel}/>)
  if (host?.isConnected) act(() => render(node, host))
  else host = mount(node)
}
const flush = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })
const click = (text: string) => act(() => button(host, text)!.click())
const rows = () => [...host.querySelectorAll('.comment')]
const words = () => [...host.querySelectorAll('.words')].map(node => node.textContent)

afterEach(() => {
  if (host?.isConnected) unmount(host)
  fake.fetch.mockReset()
  fake.disabled = []
  vi.restoreAllMocks()
})

test('no read until opened, no read on a move into the panel, disabled editions leave the list', async () => {
  fake.fetch.mockImplementation(async url => page([post(typeof url === 'string' && url.includes('naver.com') ? 1 : 2)]))
  show([en, ko, en], false)
  expect(state.available).toBe(true)
  expect(host.textContent).toBe('')
  expect(fake.fetch).not.toHaveBeenCalled()
  show([en, ko])
  expect(host.textContent).toBe('Loading...')
  await flush()
  expect(words()).toEqual(['Made text 2', 'Made text 1'])
  expect(rows().map(row => row.querySelector('.edition')?.textContent)).toEqual(['WEBTOON EN', 'Naver Webtoon KO'])
  show([ko, en, en], true, true)
  expect(words()).toEqual(['Made text 2', 'Made text 1'])
  expect(fake.fetch).toHaveBeenCalledTimes(2)
  fake.disabled = ['naver']
  act(fake.changed)
  expect(host.textContent).not.toContain('Made text 1')
  await flush()
  expect(words()).toEqual(['Made text 2'])
  expect(fake.fetch).toHaveBeenCalledTimes(3)
  expect(fake.fetch.mock.lastCall![0]).toContain('webtoons.com')
  fake.disabled = ['webtoon', 'naver']
  act(fake.changed)
  expect(state.available).toBe(false)
  expect(host.textContent).toBe('')
  show(['jumpplus:ja.e123'])
  expect(state.available).toBe(false)
  expect(fake.fetch).toHaveBeenCalledTimes(3)
})

test('a new chapter and unmount abandon a read even when the previous reply arrives late', async () => {
  const old = Promise.withResolvers<Response>()
  const current = Promise.withResolvers<Response>()
  fake.fetch.mockReturnValueOnce(old.promise).mockReturnValueOnce(current.promise)
  show()
  const oldSignal = fake.fetch.mock.calls[0]![1]!.signal!
  show(['webtoon:en.10-15'])
  expect(oldSignal.aborted).toBe(true)
  old.resolve(page([post(1)]))
  await flush()
  expect(host.textContent).toBe('Loading...')
  const signal = fake.fetch.mock.calls[1]![1]!.signal!
  unmount(host)
  expect(signal.aborted).toBe(true)
  current.resolve(page([post(2)]))
  await flush()
  expect(host.textContent).toBe('')
})

test('a spoiler reveals only that row and moves focus there, including after moving to a different display', async () => {
  fake.fetch.mockImplementation(async () => page([spoiler(1), spoiler(2)]))
  const focus = vi.spyOn(HTMLElement.prototype, 'focus')
  show()
  await flush()
  expect(host.querySelectorAll('.spoiler')).toHaveLength(2)
  expect(host.textContent).not.toContain('Made text')
  expect(host.textContent).not.toContain('GIF')
  expect(host.textContent).not.toContain('Replies')
  click('Spoiler')
  expect(words()).toEqual(['Made text 2'])
  expect(focus.mock.instances.at(-1)).toBe(rows()[0]!.querySelector('.content'))
  expect(host.textContent).toContain('GIF')
  expect(host.textContent).toContain('7Replies')
  show([en], true, true)
  expect(words()).toEqual(['Made text 2'])
  expect(fake.fetch).toHaveBeenCalledTimes(1)
  show(['webtoon:en.10-15'])
  expect(words()).toEqual([])
  await flush()
  expect(host.querySelectorAll('.spoiler')).toHaveLength(2)
})

test('text and names stay plain, the face is optional and a failed picture gives its space to an initial', async () => {
  const picture = 'https://kw-wcommunity-phinf.pstatic.net/synthetic'
  fake.fetch.mockResolvedValueOnce(page([
    { ...post(1), createdBy: { name: '🌻 test', profileImageUrl: picture }, body: '<b>plain</b>\nsecond line' },
    { ...post(2), createdBy: { name: '<em>Test</em>', profileImageUrl: 'https://other.invalid/not-allowed' } },
  ]))
  show([ko])
  await flush()
  expect(words()).toEqual(['Made text 2', '<b>plain</b>\nsecond line'])
  expect(host.querySelector('em,b')).toBeNull()
  expect(host.querySelectorAll('img')).toHaveLength(1)
  const image = host.querySelector('img')!
  expect(image.getAttribute('src')).toBe(picture)
  expect(image.getAttribute('referrerpolicy') ?? image.getAttribute('referrerPolicy')).toBe('no-referrer')
  expect(image.getAttribute('loading')).toBe('lazy')
  act(() => { image.dispatchEvent(new Event('error')) })
  expect(host.querySelector('img')).toBeNull()
  expect(rows()[1]!.querySelector('.face')?.textContent).toBe('🌻')
})

test('an empty answer differs from an unavailable source, and Retry can recover', async () => {
  fake.fetch.mockResolvedValueOnce(failed()).mockResolvedValueOnce(page([]))
  show()
  await flush()
  expect(host.textContent).toContain('Could not load comments')
  expect(host.textContent).not.toContain('No comments yet')
  click('Retry')
  await flush()
  expect(host.textContent).toBe('No comments yet')
  expect(button(host, 'Retry')).toBeUndefined()
})

test('a partial list keeps earlier rows while retrying only the failed edition, and More cannot run twice', async () => {
  const pending = Promise.withResolvers<Response>()
  fake.fetch.mockImplementationOnce(async () => failed())
    .mockResolvedValueOnce(page([post(3)], 'older'))
    .mockResolvedValueOnce(page([post(4)]))
    .mockReturnValueOnce(pending.promise)
  show([en, ko])
  await flush()
  expect(words()).toEqual(['Made text 3'])
  expect(host.textContent).toContain('Naver Webtoon KO did not answer.')
  click('Retry')
  await flush()
  expect(words()).toEqual(['Made text 4', 'Made text 3'])
  expect(fake.fetch.mock.lastCall![0]).toContain('naver.com')
  click('Load more')
  expect(button(host, 'Load more')?.getAttribute('aria-disabled')).toBe('true')
  click('Load more')
  expect(fake.fetch).toHaveBeenCalledTimes(4)
  expect(words()).toEqual(['Made text 4', 'Made text 3'])
  pending.resolve(page([post(2)]))
  await flush()
  expect(words()).toEqual(['Made text 4', 'Made text 3', 'Made text 2'])
  expect(button(host, 'Load more')).toBeUndefined()
})

test('leaving the chapter before a page arrives cannot overwrite a newer result', async () => {
  const old = Promise.withResolvers<Response>()
  fake.fetch.mockReturnValueOnce(old.promise).mockResolvedValueOnce(page([post(2)]))
  show()
  show(['webtoon:en.10-15'])
  await flush()
  expect(words()).toEqual(['Made text 2'])
  old.resolve(page([post(1)]))
  await flush()
  expect(words()).toEqual(['Made text 2'])
})

test('closing and reopening starts on the first page without carrying spoilers or cursors', async () => {
  fake.fetch.mockImplementation(async () => page([spoiler(1)], 'second'))
  show()
  await flush()
  click('Spoiler')
  expect(words()).toEqual(['Made text 1'])
  show([en], false)
  expect(host.textContent).toBe('')
  show([en])
  await flush()
  expect(words()).toEqual([])
  expect(button(host, 'Spoiler')).toBeDefined()
  expect(fake.fetch).toHaveBeenCalledTimes(2)
  expect(fake.fetch.mock.lastCall![0]).not.toContain('&cursor=')
})

test('when More disappears, focus passes to the first newly loaded comment', async () => {
  fake.fetch.mockResolvedValueOnce(page([post(3)], 'earlier')).mockResolvedValueOnce(page([post(2), post(1)]))
  const focus = vi.spyOn(HTMLElement.prototype, 'focus')
  show()
  await flush()
  const more = button(host, 'Load more')!
  // linkedom has no activeElement. A browser returns the body after the focused control is removed.
  Object.defineProperty(document, 'activeElement', { configurable: true, get: () => more.isConnected ? more : document.body })
  try {
    click('Load more')
    await flush()
    expect(button(host, 'Load more')).toBeUndefined()
    expect(focus.mock.instances.at(-1)).toBe(rows()[1])
    expect(words()).toEqual(['Made text 3', 'Made text 2', 'Made text 1'])
  } finally {
    Reflect.deleteProperty(document, 'activeElement')
  }
})

test('a reader who moved away from More keeps focus when the next page arrives', async () => {
  const next = Promise.withResolvers<Response>()
  fake.fetch.mockResolvedValueOnce(page([spoiler(2)], 'earlier')).mockReturnValueOnce(next.promise)
  const focus = vi.spyOn(HTMLElement.prototype, 'focus')
  show()
  await flush()
  click('Load more')
  Object.defineProperty(document, 'activeElement', { configurable: true, get: () => button(host, 'Spoiler') })
  try {
    next.resolve(page([post(1)]))
    await flush()
    expect(words()).toEqual(['Made text 1'])
    expect(focus).not.toHaveBeenCalled()
  } finally {
    Reflect.deleteProperty(document, 'activeElement')
  }
})

test('an edited comment marked as a spoiler on an overlapping page hides its replacement text', async () => {
  fake.fetch.mockResolvedValueOnce(page([post(2)], 'next'))
    .mockResolvedValueOnce(page([{ ...spoiler(2), body: 'New ending' }, post(1)]))
  show()
  await flush()
  expect(words()).toEqual(['Made text 2'])
  click('Load more')
  await flush()
  expect(host.textContent).not.toContain('New ending')
  expect(words()).toEqual(['Made text 1'])
  click('Spoiler')
  expect(words()).toEqual(['New ending', 'Made text 1'])
})
