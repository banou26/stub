import { button, mount, unmount, withIntl } from '../../components/dom'

import { render } from 'preact'
import { act } from 'preact/test-utils'
import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'

import { memoryStorage } from '../../party/fake-room'
import { setSite } from '../../../../src/site'
import { setSourceEnabled } from '../../../../src/sources/disabled-sources'
import { loadCatalog } from '../../../../src/sources/offline/catalog'
import { readIndex } from '../../../../src/sources/offline/index-lookup'

const requests = vi.hoisted(() => ({ direct: vi.fn<typeof fetch>(), relay: vi.fn<typeof fetch>() }))
vi.mock('../../../../src/sources/offline/catalog', () => ({ loadCatalog: vi.fn() }))
vi.mock('../../../../src/worker/browser-fetch', () => ({ browserFetch: requests.direct }))
vi.mock('../../../../src/utils/fetch', () => ({ fetch: requests.relay }))
vi.mock('lucide-react', () => ({
  ChevronDown: () => null, ExternalLink: () => null, EyeOff: () => null, MessageCircle: () => null,
  RotateCw: () => null, ThumbsDown: () => null, ThumbsUp: () => null,
}))

const { default: Discussions } = await import('../../../../src/router/title/discussions')
const heading = 'AniList discussions'
const catalogue = readIndex({ mal: [11, 1], anilist: [42, 43], kitsu: [], anidb: [] })
const topic = (id: number, title = 'Thread ' + id) => ({
  id, title, replyCount: 2, mediaCategories: [{ id: 42 }], siteUrl: 'https://example.test/' + id,
})
const threads = (rows: unknown[], hasNextPage = false) =>
  Response.json({ data: { Page: { threads: rows, pageInfo: { hasNextPage } } } })
const reply = (id: number, comment = 'Reply ' + id) => ({
  id, threadId: 7, comment, user: { name: 'Test reader' }, likeCount: 4, createdAt: 1_700_000_000 + id,
})
const comments = (rows: unknown[], hasNextPage = false, body = 'Opening post') =>
  Response.json({ data: { Thread: { ...topic(7), body }, Page: { threadComments: rows, pageInfo: { hasNextPage } } } })
const calls = () => requests.direct.mock.calls.map(([, init]) => JSON.parse(init!.body as string))
let host: HTMLElement
const show = (uri = 'ag:(anilist:42)', medium: 'BOOK' | 'VIDEO' = 'VIDEO') => {
  const node = withIntl(<Discussions uri={uri} medium={medium}/>)
  if (host?.isConnected) act(() => render(node, host))
  else host = mount(node)
}
const click = (text: string) => act(() => button(host, text)!.click())
const flush = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })

beforeEach(() => {
  vi.stubGlobal('localStorage', memoryStorage())
  vi.mocked(loadCatalog).mockReset().mockResolvedValue(catalogue)
})
afterEach(() => {
  if (host?.isConnected) unmount(host)
  setSite('stub')
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  requests.direct.mockReset()
  expect(requests.relay).not.toHaveBeenCalled()
})

test('only offers discussions on eligible sites for one valid AniList title', () => {
  for (const uri of ['mal:42', 'ag:(anilist:42,anilist:43)', 'anilist:0', 'anilist:2e4', 'anilist:2147483648', 'anilist:1-2']) {
    show(uri)
    expect(host.textContent, uri).toBe('')
  }
  for (const site of ['movie', 'series'] as const) {
    setSite(site)
    show()
    expect(host.textContent).toBe('')
  }
  setSite('anime')
  show('anilist:42', 'BOOK')
  expect(button(host, heading)?.getAttribute('aria-expanded')).toBe('false')
  act(() => setSourceEnabled('anilist', false))
  expect(host.textContent).toBe('')
  expect(requests.direct).not.toHaveBeenCalled()
})

test('on demand, only this title and the selected thread, plain text and hidden spoilers, no session or third-party embeds', async () => {
  requests.direct
    .mockResolvedValueOnce(threads([
      { ...topic(1), mediaCategories: [{ id: 43 }] },
      { ...topic(7), mediaCategories: [{ id: 91 }, { id: 42 }] },
      topic(8, '<img src=x>'),
    ]))
    .mockResolvedValueOnce(comments([reply(2, '~!The ending!~'), reply(1, '<iframe src=x>')], false, '~!Opening spoiler!~'))
  show()
  expect(requests.direct).not.toHaveBeenCalled()
  click(heading)
  await flush()
  expect(button(host, heading)?.getAttribute('aria-expanded')).toBe('true')
  expect(host.textContent).not.toContain('Thread 1')
  expect(host.textContent).toContain('<img src=x>')
  expect(requests.direct).toHaveBeenCalledTimes(1)
  click('Thread 7')
  await flush()
  const link = host.querySelector('a[href="https://anilist.co/forum/thread/7"]')
  expect(link?.getAttribute('rel')).toContain('noreferrer')
  expect(link?.getAttribute('target')).toBe('_blank')
  expect(host.textContent).not.toContain('The ending')
  expect(host.textContent).not.toContain('Opening spoiler')
  expect(host.textContent).toContain('<iframe src=x>')
  expect(host.querySelector('iframe, img, a[href^="https://example.test"]')).toBeNull()
  click('Spoiler')
  expect(host.textContent).toContain('Opening spoiler')
  expect(host.textContent).not.toContain('The ending')
  click('Spoiler')
  expect(host.textContent).toContain('The ending')
  show('ag:(anilist:42,tvmaze:99)')
  expect(host.textContent).toContain('The ending')
  expect(calls().map(call => call.variables)).toEqual([{ media: 42, page: 1 }, { thread: 7, page: 1 }])
  expect(calls()[0].query).toContain('threads(mediaCategoryId: $media')
  expect(calls()[1].query).toContain('threadComments(threadId: $thread')
  for (const [url, init] of requests.direct.mock.calls) {
    expect(url).toBe('https://graphql.anilist.co/')
    expect(init).toMatchObject({ method: 'POST', credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store' })
    expect(init?.headers).toEqual({ 'content-type': 'application/json', accept: 'application/json' })
  }
})

test('retry a failed page in place, deduplicate moving threads and keep comment pagination separate', async () => {
  requests.direct
    .mockResolvedValueOnce(threads([topic(7)], true))
    .mockResolvedValueOnce(new Response(null, { status: 503 }))
    .mockResolvedValueOnce(threads([topic(7), topic(8)]))
    .mockResolvedValueOnce(comments([reply(3)], true))
    .mockResolvedValueOnce(comments([reply(2)]))
  show()
  click(heading)
  await flush()
  click('Load more')
  await flush()
  expect(host.textContent).toContain('Thread 7')
  expect(host.textContent).not.toContain('No discussions yet')
  click('Retry')
  await flush()
  expect(host.textContent?.match(/Thread 7/g)).toHaveLength(1)
  expect(host.textContent).toContain('Thread 8')
  click('Thread 7')
  await flush()
  expect(host.textContent).toContain('Opening post')
  click('Load more')
  await flush()
  expect(host.textContent).toContain('Reply 3')
  expect(host.textContent).toContain('Reply 2')
  expect(button(host, 'Load more')).toBeUndefined()
  expect(calls().map(call => call.variables.page)).toEqual([1, 2, 2, 1, 2])
})

test('a malformed or partial answer is retryable and cannot show another discussion', async () => {
  requests.direct
    .mockResolvedValueOnce(Response.json({ data: { Page: { threads: [topic(7)], pageInfo: { hasNextPage: false } } }, errors: [{}] }))
    .mockResolvedValueOnce(Response.json({ data: { Page: {} } }))
    .mockResolvedValueOnce(threads([topic(7)]))
    .mockResolvedValueOnce(comments([{ ...reply(1), threadId: 99 }]))
    .mockResolvedValueOnce(Response.json({ data: {
      Thread: { ...topic(7), mediaCategories: [{ id: 99 }], body: 'Other post' },
      Page: { threadComments: [reply(1)], pageInfo: { hasNextPage: false } },
    } }))
    .mockResolvedValueOnce(Response.json({ data: {
      Thread: { ...topic(7), body: { invalid: true } },
      Page: { threadComments: [reply(1)], pageInfo: { hasNextPage: false } },
    } }))
    .mockResolvedValueOnce(comments([reply(2)]))
  show()
  click(heading)
  await flush()
  expect(host.textContent).not.toContain('Thread 7')
  click('Retry')
  await flush()
  click('Retry')
  await flush()
  click('Thread 7')
  await flush()
  expect(host.textContent).not.toContain('Reply 1')
  click('Retry')
  await flush()
  expect(host.textContent).not.toContain('Other post')
  expect(host.textContent).not.toContain('Reply 1')
  click('Retry')
  await flush()
  expect(host.textContent).not.toContain('Reply 1')
  click('Retry')
  await flush()
  expect(host.textContent).toContain('Reply 2')
})

test('new title and source changes abort pending requests and never display stale responses', async () => {
  const held = Promise.withResolvers<Response>()
  const late = Promise.withResolvers<Response>()
  requests.direct.mockReturnValueOnce(held.promise).mockResolvedValueOnce(threads([]))
    .mockResolvedValueOnce(threads([topic(7)])).mockReturnValueOnce(late.promise)
  show()
  click(heading)
  await flush()
  const signal = requests.direct.mock.calls[0]![1]!.signal!
  show('anilist:99')
  expect(signal.aborted).toBe(true)
  expect(button(host, heading)?.getAttribute('aria-expanded')).toBe('false')
  click(heading)
  held.resolve(threads([topic(5)]))
  await flush()
  expect(host.textContent).toContain('No discussions yet')
  expect(host.textContent).not.toContain('Thread 5')
  show()
  click(heading)
  await flush()
  click('Thread 7')
  await flush()
  const stop = requests.direct.mock.lastCall![1]!.signal!
  act(() => setSourceEnabled('anilist', false))
  expect(stop.aborted).toBe(true)
  late.resolve(comments([reply(1)]))
  await flush()
  expect(host.textContent).toBe('')
})

test('does not retry during AniList’s requested pause, including after reopening the disclosure', async () => {
  const now = Date.now() - 7_000
  const clock = vi.spyOn(Date, 'now').mockReturnValue(now)
  try {
    requests.direct.mockResolvedValueOnce(new Response(null, { status: 429, headers: { 'Retry-After': '7' } }))
      .mockResolvedValueOnce(threads([topic(7)]))
    show()
    click(heading)
    await flush()
    click(heading)
    click(heading)
    await flush()
    expect(requests.direct).toHaveBeenCalledTimes(1)
    clock.mockReturnValue(now + 7_000)
    click('Retry')
    await flush()
    expect(host.textContent).toContain('Thread 7')
  } finally {
    clock.mockRestore()
  }
})

test('a conflicting catalogue pair never opens the other season’s forum', async () => {
  requests.direct.mockResolvedValueOnce(threads([topic(7)]))
  show('ag:(anilist:42,mal:12)')
  expect(loadCatalog).not.toHaveBeenCalled()
  click(heading)
  await flush()
  expect(requests.direct).not.toHaveBeenCalled()
  show('ag:(anilist:42,mal:11)')
  click(heading)
  await flush()
  expect(host.textContent).toContain('Thread 7')
  expect(calls().map(call => call.variables)).toEqual([{ media: 42, page: 1 }])
})

test('a matching catalogue ID keeps the same thread, focus and spoiler reveal while checked and after', async () => {
  const lookup = Promise.withResolvers<typeof catalogue>()
  vi.mocked(loadCatalog).mockReturnValue(lookup.promise)
  requests.direct.mockResolvedValueOnce(threads([topic(7), topic(8)])).mockResolvedValueOnce(comments([reply(1, '~!Revealed!~')]))
  show('anilist:42')
  click(heading)
  await flush()
  click('Thread 7')
  await flush()
  click('Spoiler')
  const focused = button(host, 'Thread 7')!
  focused.focus()
  const move = vi.spyOn(HTMLElement.prototype, 'focus')
  const content = host.querySelector('.content')
  expect(content?.textContent).toContain('Revealed')
  show('ag:(anilist:42,mal:11)')
  expect(focused.isConnected).toBe(true)
  expect(button(host, 'Thread 7')).toBe(focused)
  expect(host.querySelector('.content')).toBe(content)
  expect(loadCatalog).toHaveBeenCalled()
  lookup.resolve(catalogue)
  await flush()
  expect(button(host, 'Thread 7')).toBe(focused)
  expect(focused.getAttribute('aria-expanded')).toBe('true')
  expect(host.querySelector('.content')).toBe(content)
  expect(move).not.toHaveBeenCalled()
  expect(requests.direct).toHaveBeenCalledTimes(2)
})

test('a catalogue lookup holds an arriving page and uses the latest IDs without refetching', async () => {
  const lookup = Promise.withResolvers<typeof catalogue>()
  const listing = Promise.withResolvers<Response>()
  vi.mocked(loadCatalog).mockReturnValue(lookup.promise)
  requests.direct.mockReturnValueOnce(listing.promise)
  show()
  click(heading)
  await flush()
  show('ag:(anilist:42,mal:12)')
  listing.resolve(threads([topic(7)]))
  await flush()
  expect(button(host, 'Thread 7')).toBeUndefined()
  show('ag:(anilist:42,mal:11)')
  lookup.resolve(catalogue)
  await flush()
  expect(button(host, 'Thread 7')).toBeDefined()
  expect(requests.direct).toHaveBeenCalledTimes(1)
})

test('a confirmed conflict clears the open discussion and cancels further reads, even after a valid match', async () => {
  const held = Promise.withResolvers<Response>()
  requests.direct.mockResolvedValueOnce(threads([topic(7)])).mockResolvedValueOnce(comments([reply(2)], true))
    .mockReturnValueOnce(held.promise)
  show()
  click(heading)
  await flush()
  click('Thread 7')
  await flush()
  show('ag:(anilist:42,mal:11)')
  await flush()
  expect(host.textContent).toContain('Reply 2')
  click('Load more')
  await flush()
  const signal = requests.direct.mock.lastCall![1]!.signal!
  show('ag:(anilist:42,mal:12)')
  await flush()
  expect(signal.aborted).toBe(true)
  expect(host.textContent).not.toContain('Thread 7')
  expect(host.textContent).not.toContain('Reply 2')
  held.resolve(comments([reply(1)]))
  await flush()
  expect(host.textContent).not.toContain('Reply 1')
  expect(requests.direct).toHaveBeenCalledTimes(3)
})

test('opening a marked title reveals only that thread, even if an earlier request finishes later', async () => {
  const late = Promise.withResolvers<Response>()
  requests.direct.mockResolvedValueOnce(threads([topic(7), topic(8, '~!Marked title!~')]))
    .mockReturnValueOnce(late.promise)
    .mockResolvedValueOnce(Response.json({ data: {
      Thread: { ...topic(8), body: 'Second opening' },
      Page: { threadComments: [], pageInfo: { hasNextPage: false } },
    } }))
  show()
  click(heading)
  await flush()
  expect(host.textContent).not.toContain('Marked title')
  click('Thread 7')
  await flush()
  const signal = requests.direct.mock.lastCall![1]!.signal!
  click('Spoiler')
  expect(signal.aborted).toBe(true)
  late.resolve(comments([reply(1)]))
  await flush()
  expect(host.textContent).toContain('Marked title')
  expect(host.textContent).toContain('Second opening')
  expect(host.textContent).not.toContain('Reply 1')
  click('Marked title')
  expect(host.textContent).not.toContain('Marked title')
})

test('focus follows the first additional thread and a revealed opening post', async () => {
  requests.direct.mockResolvedValueOnce(threads([topic(6)], true)).mockResolvedValueOnce(threads([topic(7)]))
    .mockResolvedValueOnce(comments([], false, '~!The opening!~'))
  const focus = vi.spyOn(HTMLElement.prototype, 'focus')
  show()
  click(heading)
  await flush()
  const more = button(host, 'Load more')!
  Object.defineProperty(document, 'activeElement', { configurable: true, get: () => more.isConnected ? more : document.body })
  try {
    click('Load more')
    await flush()
    expect(focus.mock.instances.at(-1)).toBe(button(host, 'Thread 7'))
    click('Thread 7')
    await flush()
    click('Spoiler')
    expect(focus.mock.instances.at(-1)).toBe(host.querySelector('.opening'))
  } finally {
    Reflect.deleteProperty(document, 'activeElement')
  }
})
