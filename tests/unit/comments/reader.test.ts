import type { FetchLike } from '../../../src/worker/backoff'

import { parseHTML } from 'linkedom'
import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'

import { readerComments } from '../../../src/comments'

const EN = 'webtoon:en.801-46'
const FR = 'webtoon:fr.903-12'
const KO = 'naver:ko.2345-50'
const TAPAS = 'tapas:en.made_up_series-8001'
const signal = () => new AbortController().signal
const at = (day: number) => Date.UTC(2026, 11, day)
const post = (day: number, id = 'post' + day) => ({
  id, createdAt: at(day), createdBy: { name: 'Reader ' + day }, body: 'Message ' + day, settings: { spoilerFilter: 'OFF' },
})
const page = (posts: unknown[], next?: string) => Response.json({ result: { posts, pagination: { next } } })
const episode = (html: string, page = 1, has_next = false, since = 0) => Response.json({ data: { pagination: { page, has_next, since }, html } })

beforeEach(() => { vi.stubGlobal('document', parseHTML('<!doctype html><html><body></body></html>').document) })
afterEach(() => { vi.unstubAllGlobals() })

test('an enabled edition costs no request until opened, repeated editions once and unsupported ids never', async () => {
  const fetch = vi.fn<FetchLike>(async () => page([]))
  const feed = readerComments([EN, 'webtoon:invalid', 'naver:ko.2', 'tapas:en.fake-1:foo', 'jumpplus:ja.e334', 'webtoon:en.801-46?next=1', EN], fetch)
  expect(feed.sources).toEqual([{ origin: 'webtoon', language: 'en', uri: EN }])
  expect(fetch).not.toHaveBeenCalled()
  expect(await feed.more(signal())).toEqual({ comments: [], failed: [], more: false })
  await feed.more(signal())
  await feed.retry(signal())
  expect(fetch).toHaveBeenCalledTimes(1)
})

test('the sites use their own episode ids and headers, every edition asked signed out with no browser cache', async () => {
  const fetch = vi.fn<FetchLike>(async url => typeof url === 'string' && url.includes('tapas.io') ? episode('') : page([]))
  const feed = readerComments([EN, FR, KO, TAPAS], fetch)
  const snapshot = await feed.more(signal())
  expect(snapshot).toEqual({ comments: [], failed: [], more: false })
  const requests = fetch.mock.calls.map(([path, init]) => [path, init?.headers])
  const newest = '&pinRepresentation=none&prevSize=0&nextSize=20'
  const w = (id: string) => 'https://www.webtoons.com/p/api/community/v2/posts?pageId=' + id + newest + '&withCursor=false&displayBlindCommentAsService=false'
  expect(requests).toEqual([
    [w('w_801_46'), { 'Service-Ticket-Id': 'epicom', Language: 'en', Platform: 'WEB_PC' }],
    [w('w_903_12'), { 'Service-Ticket-Id': 'epicom', Language: 'fr', Platform: 'WEB_PC' }],
    ['https://comic.naver.com/comment/api/community/v2/posts?pageId=webtoon_2345_50' + newest + '&displayBlindCommentAsService=false', { 'Service-Ticket-Id': 'comic_webtoon' }],
    ['https://tapas.io/comment/8001?page=1&sort=NEWEST&since=0&init_load=0', { Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' }],
  ])
  for (const [, init] of fetch.mock.calls) {
    expect(init).toMatchObject({ credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store' })
    expect(init?.body).toBeUndefined()
    expect(init?.signal).toBeInstanceOf(AbortSignal)
  }
})

test('the public row keeps only plain text and display fields, marks spoilers and drops blind posts and attachment URLs', async () => {
  const sample = {
    ...post(11), createdBy: { name: ' Test name ', id: 'private-account-id', profileUrl: 'https://profile.invalid/', maskedUserId: 'omitted' },
    body: '  A & B\nnext line  ', settings: { spoilerFilter: 'ON' }, activeChildPostCount: 2, childPostCount: 3,
    reactions: [{ emotions: [{ emotionId: 'dislike', count: 5 }, { emotionId: 'like', count: 9, reacted: true }] }],
    sectionGroup: { sections: [{ type: 'GIPHY', thumbnail: 'https://example.test/animation' }] },
  }
  const feed = readerComments([EN], async () => page([
    sample, { ...post(10), body: '', sectionGroup: { sections: [{ type: 'STICKER' }] } },
    { ...post(9), status: 'BLIND' }, { ...post(8), status: 'DELETED' },
  ]))
  const { comments } = await feed.more(signal())
  expect(comments).toHaveLength(2)
  expect(comments[0]).toEqual({
    source: { origin: 'webtoon', uri: EN, language: 'en' }, name: 'Test name', key: EN + ':post11',
    text: 'A & B\nnext line', at: at(11), spoiler: true, likes: 9, dislikes: 5, replies: 2, attachment: 'gif',
  })
  expect(comments[1]).toMatchObject({ attachment: 'sticker', text: '', spoiler: false, replies: 0, likes: 0 })
})

test('pictures stay on the measured HTTPS hosts of their own platform', async () => {
  const a = 'kw-wcommunity-phinf.pstatic.net'
  const b = 'kw-swcommunity-phinf.pstatic.net'
  const invalid = ['https://us-a.tapas.io/p.jpg', 'https://' + a + '.elsewhere.invalid/p', 'http://' + a + '/p',
    'https://someone@' + a + '/p', 'https://' + a + ':8443/p', 'data:image/png,0', 'https://missing.invalid/p']
  const fetch = async () => page([
    { ...post(13), createdBy: { name: 'A', profileImageUrl: 'https://' + a + '/one' } },
    { ...post(12), createdBy: { name: 'B', profileImage: { domain: 'https://' + b, path: '/two' } } },
    ...invalid.map((profileImageUrl, index) => ({ ...post(9 - index), createdBy: { name: 'C', profileImageUrl } })),
  ])
  const { comments } = await readerComments([KO], fetch).more(signal())
  expect(comments.map(c => c.avatar)).toEqual(['https://' + a + '/one', 'https://' + b + '/two', ...invalid.map(() => undefined)])
  const webtoon = await readerComments([EN], fetch).more(signal())
  expect(webtoon.comments.every(c => c.avatar === undefined)).toBe(true)
})

const row = (id: number, image = 'https://us-a.tapas.io/a.jpg') => `<li data-id="${id}" class="comment-row js-comment-row" data-reply-cnt="4">
  <img class="writer__thumb" src="${image}"><span class="writer__name"> A &amp; B </span>
  <time class="writer__date" datetime="2026-12-09T00:00:00Z">Dec 9, 2026</time>
  <div class="body__comment">hello <b>there</b><br><a href="https://unused.invalid">bye &lt;3</a><script>bad()</script></div>
  <span class="js-like-cnt" data-cnt="15">15</span><button class="info__button--reply"></button>
  <div class="js-reply-list"><li class="comment-row">not shown</li></div>
</li>`

test('Tapas keeps only text from each root row and follows the returned page offset', async () => {
  const fetch = vi.fn<FetchLike>()
    .mockResolvedValueOnce(episode(row(71), 1, true, 126))
    .mockResolvedValueOnce(episode(row(70, 'https://us-a.tapas.io.evil.invalid/p'), 2, false))
  const feed = readerComments([TAPAS], fetch)
  const first = await feed.more(signal())
  expect(first.more).toBe(true)
  expect(first.comments).toEqual([{
    key: TAPAS + ':71', source: { origin: 'tapas', uri: TAPAS, language: 'en' }, name: 'A & B', text: 'hello there\nbye <3',
    avatar: 'https://us-a.tapas.io/a.jpg', at: at(9), likes: 15, replies: 4, dislikes: 0, spoiler: false,
  }])
  const next = await feed.more(signal())
  expect(next.more).toBe(false)
  expect(next.comments).toHaveLength(2)
  expect(next.comments[1]!.avatar).toBeUndefined()
  expect(fetch.mock.calls[1]![0]).toBe('https://tapas.io/comment/8001?page=2&sort=NEWEST&since=126&init_load=0')
  expect(document.body.childElementCount).toBe(0)
})

test('newer pages on a busy edition precede older rows already held for another, including equal ids and cursor overlap', async () => {
  const next = 'cursor/+?=&'
  const fetch = vi.fn<FetchLike>()
    .mockResolvedValueOnce(page([post(9), post(11, 'same')], next))
    .mockResolvedValueOnce(page([post(10, 'same'), post(3)], 'two'))
    .mockResolvedValueOnce(page([post(9), post(8), post(5)], 'end'))
    .mockResolvedValueOnce(page([post(4)]))
    .mockResolvedValueOnce(page([post(2)]))
  const feed = readerComments([EN, FR], fetch)
  const first = await feed.more(signal())
  expect(first.comments.map(c => c.key)).toEqual([EN + ':same', FR + ':same', EN + ':post9'])
  expect(first.more).toBe(true)
  const second = await feed.more(signal())
  expect(fetch.mock.calls[2]![0]).toContain('&cursor=cursor%2F%2B%3F%3D%26')
  expect(second.comments.map(c => c.at)).toEqual([11, 10, 9, 8, 5].map(at))
  expect((await feed.more(signal())).comments.map(c => c.at)).toEqual([11, 10, 9, 8, 5, 4, 3].map(at))
  const last = await feed.more(signal())
  expect(last.comments.map(c => c.at)).toEqual([11, 10, 9, 8, 5, 4, 3, 2].map(at))
  expect(last.more).toBe(false)
  expect(fetch.mock.calls.map(([url]) => new URL(url as string).searchParams.get('pageId'))).toEqual(['w_801_46', 'w_903_12', 'w_801_46', 'w_801_46', 'w_903_12'])
})

test('a failure is isolated, More skips it and Retry continues the failed cursor alone', async () => {
  const fetch = vi.fn<FetchLike>()
    .mockResolvedValueOnce(page([post(11)], 'web'))
    .mockResolvedValueOnce(page([post(9)], 'naver'))
    .mockRejectedValueOnce(new Error('network'))
    .mockResolvedValueOnce(page([post(7)]))
    .mockResolvedValueOnce(page([post(10)]))
  const feed = readerComments([EN, KO], fetch)
  await feed.more(signal())
  const partial = await feed.more(signal())
  expect(partial.failed.map(s => s.uri)).toEqual([EN])
  expect(partial.comments.map(c => c.at)).toEqual([11, 9].map(at))
  expect((await feed.more(signal())).comments.map(c => c.at)).toEqual([11, 9, 7].map(at))
  const retried = await feed.retry(signal())
  expect(retried).toMatchObject({ failed: [], more: false })
  expect(retried.comments.map(c => c.at)).toEqual([11, 10, 9, 7].map(at))
  expect(fetch.mock.calls[4]![0]).toBe(fetch.mock.calls[2]![0])
})

test('broken pages fail as a unit, empty pages do not', async () => {
  for (const [uri, response] of [
    [EN, new Response(null, { status: 400 })], [EN, new Response('invalid')], [KO, Response.json(null)],
    [KO, Response.json({ result: { posts: [] } })], [EN, page([post(2), {}])], [EN, page([post(1), null])],
    [TAPAS, episode('<div>unrecognized shape</div>')], [TAPAS, episode(row(2) + '<div class="comment-row">bad</div>')],
    [TAPAS, episode('', 2)], [TAPAS, Response.json({ data: { html: '', pagination: {} } })],
  ] as const) {
    const feed = readerComments([uri], async () => response)
    expect(await feed.more(signal())).toEqual({ comments: [], failed: feed.sources, more: false })
  }
  expect(await readerComments([EN], async () => page([])).more(signal())).toEqual({ comments: [], failed: [], more: false })
})

test('a repeated cursor stops and a second call while loading cannot advance the page', async () => {
  const fetch = vi.fn<FetchLike>(async () => page([post(8)], 'same'))
  const feed = readerComments([KO], fetch)
  const [first, again] = await Promise.all([feed.more(signal()), feed.more(signal())])
  expect(first).toEqual(again)
  expect(fetch).toHaveBeenCalledTimes(1)
  expect((await feed.more(signal())).more).toBe(false)
  expect((await feed.more(signal())).comments).toHaveLength(1)
  expect(fetch).toHaveBeenCalledTimes(2)
})

test('aborting an unresponsive transport leaves all cursors untouched and ignores any later answer', async () => {
  const late = Promise.withResolvers<Response>()
  const fetch = vi.fn<FetchLike>().mockReturnValueOnce(late.promise).mockResolvedValueOnce(page([post(7)]))
  const feed = readerComments([EN], fetch)
  const stop = new AbortController()
  const old = feed.more(stop.signal)
  stop.abort()
  expect(fetch.mock.calls[0]![1]?.signal?.aborted).toBe(true)
  const current = feed.more(signal())
  await expect(old).rejects.toMatchObject({ name: 'AbortError' })
  expect((await current).comments.map(c => c.at)).toEqual([at(7)])
  late.resolve(page([post(9)], 'stale'))
  expect((await feed.more(signal())).comments.map(c => c.at)).toEqual([at(7)])
  expect(fetch.mock.calls[1]![0]).toBe(fetch.mock.calls[0]![0])
  await expect(feed.more(stop.signal)).rejects.toMatchObject({ name: 'AbortError' })
  expect(fetch).toHaveBeenCalledTimes(2)
})

test('retry can insert newer rows but must not take visible comments out of the page', async () => {
  const fetch = vi.fn<FetchLike>()
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce(page([post(3), post(2)]))
    .mockResolvedValueOnce(page([post(10)], 'busy'))
    .mockResolvedValueOnce(page([post(8)]))
  const feed = readerComments([EN, KO], fetch)
  expect((await feed.more(signal())).comments.map(c => c.at)).toEqual([3, 2].map(at))
  expect((await feed.retry(signal())).comments.map(c => c.at)).toEqual([10, 3, 2].map(at))
  expect((await feed.more(signal())).comments.map(c => c.at)).toEqual([10, 8, 3, 2].map(at))
})

test('ignore a malformed edition and an unexpected spoiler value without exposing its comment', async () => {
  const fetch = vi.fn<FetchLike>(async () => page([{ ...post(3), settings: { spoilerFilter: 'unknown' } }]))
  const feed = readerComments(['naver:fr.1-12', 'tapas:fr.made-52', KO], fetch)
  expect(feed.sources.map(s => s.uri)).toEqual([KO])
  expect(await feed.more(signal())).toEqual({ comments: [], failed: feed.sources, more: false })
})
