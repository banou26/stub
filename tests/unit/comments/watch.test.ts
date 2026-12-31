import type { FetchLike } from '../../../src/worker/backoff'

import { readFileSync } from 'node:fs'
import { expect, test, vi } from 'vite-plus/test'

import { watchComments, type WatchTarget } from '../../../src/comments/watch'
import { TRAKT_API, TRAKT_HEADERS } from '../../../src/sources/trakt/api'

// Only catalogue ids and season placements are recorded. All discussion and profile fields are made here.
const saved = (name: string) => JSON.parse(readFileSync(`${__dirname}/../sources/trakt/__fixtures__/tracker/${name}.json`, 'utf8'))
const signal = () => new AbortController().signal
const run = { uri: 'ag:(anilist:182255)', episode: 2, film: false }
const at = (day: number) => Date.UTC(2026, 11, day)
const thread = (title: string, id = 23) => ({ title, id, categories: [{ id: 5 }], mediaCategories: [{ id: 182255 }] })
const threads = (items: unknown[], more = false) => Response.json({ data: { Page: { pageInfo: { hasNextPage: more }, threads: items } } })
const comments = (items: unknown[], more = false) => Response.json({ data: { Page: { pageInfo: { hasNextPage: more }, threadComments: items } } })
const ani = (id: number) => ({
  id, threadId: 23, user: { name: 'Reader ' + id, avatar: { medium: 'https://s4.anilist.co/example.jpg' } },
  comment: 'Message ' + id, createdAt: at(id) / 1000, likeCount: 4, childComments: [],
})
const trakt = (id: number) => ({
  id, parent_id: 0, user: { username: 'Viewer ' + id, images: { avatar: { full: 'https://media.trakt.tv/example.jpg' } } },
  comment: 'Post ' + id, created_at: new Date(at(id)).toISOString(), likes: 9, replies: 3, spoiler: false,
})
const page = (items: unknown[], count = 1) => Response.json(items, { headers: { 'x-pagination-page-count': String(count) } })

const requestData = (fetch: ReturnType<typeof vi.fn<FetchLike>>) => fetch.mock.calls.map(([,init]) =>
  init?.body ? JSON.parse(init.body as string) : undefined)

const base = '/shows/198225/seasons?extended=episodes'
const byId = '/search/tvdb/424536?type=show'
const route = '/shows/198225/seasons/1/episodes/30/comments/newest?page=1&limit=10'
const mapping = 'https://api.ani.zip/mappings?anilist_id=182255&specials=1'
const fake = (overrides: Record<string, unknown> = {}) => {
  const routes: Record<string, unknown> = {
    [mapping]: saved('anizip-182255'),
    [byId]: saved('search-tvdb-424536'),
    [base]: saved('seasons-198225'),
    [route]: [trakt(10)],
    ...overrides,
  }
  return vi.fn<FetchLike>(async input => {
    const key = (input as string).replace(TRAKT_API, '')
    const answer = routes[key]
    if (answer === undefined) throw new Error('Unexpected request')
    return answer instanceof Response ? answer : Response.json(answer)
  })
}

test('invalid, disabled and ambiguous targets ask nothing, including a film or season presented as the other kind', async () => {
  const fetch = vi.fn<FetchLike>()
  for (const [target, off] of [
    [{ uri: '', film: true }, []], [{ uri: 'ag:(anilist:1,anilist:2)', film: false, episode: 1 }, []],
    [{ ...run, episode: 0 }, []], [{ ...run, episode: 2.5 }, []], [{ ...run, episode: undefined }, []],
    [{ ...run, uri: 'tmdb:movie-438631' }, []], [{ uri: 'tmdb:120089-s2', film: true }, []],
    [{ ...run, uri: 'ag:(tmdb:120089-s1,tmdb:120089-s2)' }, []],
    [run, ['anilist', 'anizip']], [run, ['anilist', 'trakt']], [{ ...run, uri: 'tmdb:120089' }, []],
  ] as [WatchTarget, string[]][]) {
    const feed = watchComments(target, fetch, off)
    expect(feed.sources).toEqual([])
    expect(await feed.more(signal())).toEqual({ comments: [], more: false, failed: [] })
  }
  expect(fetch).not.toHaveBeenCalled()
})

test('AniList requires the exact number, work and category, follows older-first topic pages and reads newest comments', async () => {
  const fetch = vi.fn<FetchLike>()
    .mockResolvedValueOnce(threads([
      thread('Show Episode 12 Discussion'),
      thread('Show Chapter 2 Discussion'),
      { ...thread('Show Episode 2 Discussion'), categories: [{ id: 123 }] },
      { ...thread('Show Episode 2 Discussion'), mediaCategories: [{ id: 111 }] },
      { ...thread('Show Episode 2 Discussion'), mediaCategories: [{ id: 182255 }, { id: 222 }] },
    ], true))
    .mockResolvedValueOnce(threads([thread('Show Episode 2 Discussion')]))
    .mockResolvedValueOnce(comments([
      { ...ani(10), comment: 'A ~!hidden line!~', childComments: [{ name: 'not displayed' }] },
      { ...ani(9), user: { name: 'Made reader', avatar: { medium: 'https://s4.anilist.co.example.test/other.jpg' } } },
    ], true))
    .mockResolvedValueOnce(comments([ani(8)]))
  const feed = watchComments(run, fetch, ['trakt'])
  expect(fetch).not.toHaveBeenCalled()
  expect(feed.sources.map(s => s.origin)).toEqual(['anilist'])
  const first = await feed.more(signal())
  expect(first.comments[0]).toMatchObject({
    name: 'Reader 10', at: at(10), likes: 4, dislikes: 0, text: 'A hidden line', spoiler: true, replies: 1,
    avatar: 'https://s4.anilist.co/example.jpg', source: { origin: 'anilist' },
  })
  expect(first.comments[1]?.avatar).toBeUndefined()
  expect(JSON.stringify(first)).not.toContain('not displayed')
  expect(first.more).toBe(true)
  const last = await feed.more(signal())
  expect(last.comments.map(c => c.at)).toEqual([10, 9, 8].map(at))
  expect(last.more).toBe(false)
  const requests = requestData(fetch)
  expect(requests.map(body => body.variables)).toEqual([
    { media: 182255, page: 1 }, { media: 182255, page: 2 }, { thread: 23, page: 1 }, { thread: 23, page: 2 },
  ])
  expect(requests[0].query).toContain('categoryId: 5, sort: [CREATED_AT]')
  expect(requests[2].query).toContain('threadComments(threadId: $thread, sort: [ID_DESC])')
  for (const [input, init] of fetch.mock.calls) {
    expect(input).toBe('https://graphql.anilist.co/')
    expect(init).toMatchObject({ credentials: 'omit', method: 'POST', referrerPolicy: 'no-referrer', cache: 'no-store' })
    expect(init?.headers).toEqual({ 'content-type': 'application/json', accept: 'application/json' })
  }
})

test('a missing or ambiguous episode thread never loads comments and an endless list stays bounded', async () => {
  const key = 'Show Episode 2 Discussion'
  for (const topics of [[], [thread(key), thread(key, 99)]]) {
    const fetch = vi.fn<FetchLike>(async () => threads(topics))
    expect(await watchComments(run, fetch, ['trakt']).more(signal())).toEqual({ comments: [], more: false, failed: [] })
    expect(fetch).toHaveBeenCalledTimes(1)
  }
  let calls = 0
  const fetch = vi.fn<FetchLike>(async () => threads([thread('Show Episode 1 Discussion')], ++calls < 20))
  await watchComments(run, fetch, ['trakt']).more(signal())
  expect(calls).toBe(8)
})

test('Trakt follows TVDB episode ids into the second run of one season, never the run-relative number or ani.zip season', async () => {
  const fetch = fake()
  const feed = watchComments(run, fetch, ['anilist'])
  expect(fetch).not.toHaveBeenCalled()
  const first = await feed.more(signal())
  expect(first.comments[0]).toMatchObject({ source: { origin: 'trakt' }, at: at(10), name: 'Viewer 10', likes: 9, replies: 3 })
  expect(fetch.mock.calls.map(([url]) => url)).toEqual([mapping, TRAKT_API + byId, TRAKT_API + base, TRAKT_API + route])
  for (const [url, init] of fetch.mock.calls) {
    expect(init).toMatchObject({ credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store' })
    expect(init?.headers).toEqual(url === mapping ? undefined : TRAKT_HEADERS)
  }
})

test('missing or split TVDB mappings, conflicting searches and duplicate episodes never request a discussion', async () => {
  const runWithGap = saved('anizip-182255')
  delete runWithGap.episodes['2']
  const split = saved('seasons-198225')
  split.push({ number: 2, episodes: [split[1].episodes.pop()] })
  const duplicated = saved('seasons-198225')
  duplicated[1].episodes.push(duplicated[1].episodes[29])
  const found = saved('search-tvdb-424536')
  for (const change of [{ [mapping]: runWithGap }, { [mapping]: 'Not Found' }, { [base]: split }, { [base]: duplicated }, { [byId]: [...found, ...found] }]) {
    const fetch = fake(change)
    const result = await watchComments(run, fetch, ['anilist']).more(signal())
    expect(result).toEqual({ comments: [], failed: [], more: false })
    expect(fetch.mock.calls.some(([url]) => (url as string).includes('/comments/'))).toBe(false)
  }
})

test('a named TMDB season uses only an episode that Trakt actually lists and an unscoped multi-season show gets none', async () => {
  const show = '/shows/190742/seasons?extended=episodes'
  const commentsPath = '/shows/190742/seasons/2/episodes/2/comments/newest?page=1&limit=10'
  const fetch = fake({
    '/search/tmdb/120089?type=show': saved('search-tmdb-120089'),
    '/search/imdb/tt13706018?type=movie,show': saved('search-imdb-tt13706018'),
    [show]: saved('seasons-190742'), [commentsPath]: [trakt(5)],
  })
  const open = (uri: string, episode = 2) => watchComments({ uri, episode, film: false }, fetch).more(signal())
  expect((await open('tmdb:120089-s2')).comments[0]?.text).toBe('Post 5')
  expect(await open('imdb:tt13706018')).toEqual({ comments: [], failed: [], more: false })
  expect(await open('tmdb:120089-s2', 99)).toEqual({ comments: [], failed: [], more: false })
  expect(fetch.mock.calls.filter(([url]) => (url as string).includes('/comments/'))).toHaveLength(1)
})

test('a film opens only its movie discussion, follows the page count on a short page and keeps no profile data', async () => {
  const search = '/search/tmdb/438631?type=movie'
  const first = '/movies/486228/comments/newest?page=1&limit=10'
  const second = '/movies/486228/comments/newest?page=2&limit=10'
  const fetch = fake({
    [search]: [{ type: 'movie', movie: { ids: { trakt: 486228, tmdb: 438631 } } }],
    [first]: page([
      { ...trakt(9), spoiler: true, user: { name: 'Profile', username: 'unused', location: 'omitted', ids: { slug: 'unused' }, images: { avatar: { full: 'https://secure.gravatar.com/avatar/example' } } } },
      { ...trakt(8), parent_id: 9 }, { ...trakt(7), user: { deleted: true, username: 'unused' } },
    ], 2),
    [second]: page([{ ...trakt(6), user: { username: 'Fallback', images: { avatar: { full: 'https://other.test/x.jpg' } } } }], 2),
  })
  const feed = watchComments({ uri: 'tmdb:movie-438631', film: true }, fetch)
  const initial = await feed.more(signal())
  expect(initial.more).toBe(true)
  expect(initial.comments).toHaveLength(1)
  expect(initial.comments[0]).toMatchObject({ name: 'Profile', spoiler: true, avatar: 'https://secure.gravatar.com/avatar/example' })
  expect(JSON.stringify(initial)).not.toMatch(/unused|omitted/)
  const last = await feed.more(signal())
  expect(last.more).toBe(false)
  expect(last.comments[1]?.avatar).toBeUndefined()
  expect(fetch.mock.calls.map(([url]) => url)).toEqual([search, first, second].map(path => TRAKT_API + path))
})

test('a failed thread leaves Trakt visible and retries only the failed discussion, ordered together when recovered', async () => {
  const tr = fake()
  const al = vi.fn<FetchLike>()
    .mockResolvedValueOnce(threads([thread('Show Episode 2 Discussion')]))
    .mockResolvedValueOnce(Response.json({ errors: [{ status: 429 }] }))
    .mockResolvedValueOnce(comments([ani(11), ani(8)]))
  const feed = watchComments(run, (url, init) => url === 'https://graphql.anilist.co/' ? al(url, init) : tr(url, init))
  const partial = await feed.more(signal())
  expect(partial.comments.map(c => c.at)).toEqual([at(10)])
  expect(partial.failed.map(s => s.origin)).toEqual(['anilist'])
  const retried = await feed.retry(signal())
  expect(retried.comments.map(c => c.at)).toEqual([11, 10, 8].map(at))
  expect(retried.failed).toEqual([])
  expect(al).toHaveBeenCalledTimes(3)
  expect(tr).toHaveBeenCalledTimes(4)
})

test('an aborted thread lookup cannot issue a comment request, even after a late answer', async () => {
  const stop = new AbortController()
  const fetch = vi.fn<FetchLike>(async () => {
    stop.abort()
    return threads([thread('Show Episode 2 Discussion')])
  })
  const feed = watchComments(run, fetch, ['trakt'])
  await expect(feed.more(stop.signal)).rejects.toMatchObject({ name: 'AbortError' })
  expect(fetch).toHaveBeenCalledTimes(1)
})

test('AniList ids can disagree with time on one page or across pages. The merged snapshot uses time and deduplicates overlaps', async () => {
  const al = vi.fn<FetchLike>()
    .mockResolvedValueOnce(threads([thread('Show Episode 2 Discussion')]))
    .mockResolvedValueOnce(comments([{ ...ani(4), id: 15 }, { ...ani(9), id: 14 }], true))
    .mockResolvedValueOnce(comments([{ ...ani(9), id: 14 }, { ...ani(11), id: 13 }, { ...ani(1), id: 12 }]))
  const tr = fake()
  const feed = watchComments(run, (url, init) => url === 'https://graphql.anilist.co/' ? al(url, init) : tr(url, init))
  expect((await feed.more(signal())).comments.map(c => c.at)).toEqual([10, 9, 4].map(at))
  expect((await feed.more(signal())).comments.map(c => c.at)).toEqual([11, 10, 9, 4, 1].map(at))
})

test('a search result that contradicts its requested provider id cannot supply the movie discussion', async () => {
  const fetch = fake({
    '/search/tmdb/438631?type=movie': [{ type: 'movie', movie: { ids: { trakt: 486228, tmdb: 1 } } }],
    '/movies/486228/comments/newest?page=1&limit=10': [trakt(6)],
  })
  const result = await watchComments({ uri: 'tmdb:movie-438631', film: true }, fetch).more(signal())
  expect(result).toEqual({ comments: [], failed: [], more: false })
  expect(fetch).toHaveBeenCalledTimes(1)
})

test('a TVmaze season fetches Trakt episode comments directly, honours disabled TVmaze, rejects mismatched IDs, and never fetches JustWatch', async () => {
  const brSearch = '/search/imdb/tt18224594?type=show'
  const brSeasons = '/shows/193839/seasons?extended=episodes'
  const brComments = '/shows/193839/seasons/1/episodes/1/comments/newest?page=1&limit=10'
  const tvmazeUrl = 'https://api.tvmaze.com/shows/60458'
  const brTarget: WatchTarget = { uri: 'ag:(jw:330947-376680,tvmaze:60458-s1)', episode: 1, film: false }

  const fetch = fake({
    [tvmazeUrl]: { id: 60458, externals: { imdb: 'tt18224594', thetvdb: 424855 } },
    [brSearch]: [{ type: 'show', show: { ids: { trakt: 193839, imdb: 'tt18224594' } } }],
    [brSeasons]: [{ number: 1, episodes: [{ number: 1, season: 1 }] }],
    [brComments]: [trakt(12)],
  })
  const ok = await watchComments(brTarget, fetch).more(signal())
  expect(ok.comments[0]?.text).toBe('Post 12')
  expect(ok.failed).toEqual([])
  expect(fetch.mock.calls.map(([url]) => url)).toEqual([tvmazeUrl, TRAKT_API + brSearch, TRAKT_API + brSeasons, TRAKT_API + brComments])

  const disabled = vi.fn<FetchLike>()
  expect(await watchComments(brTarget, disabled, ['tvmaze']).more(signal())).toEqual({ comments: [], failed: [], more: false })
  expect(await watchComments({ uri: 'ag:(jw:287292-297253)', episode: 1, film: false }, disabled).more(signal())).toEqual({ comments: [], failed: [], more: false })
  expect(disabled).not.toHaveBeenCalled()

  const mismatched = fake({
    [tvmazeUrl]: { id: 99999, externals: { imdb: 'tt18224594', thetvdb: 424855 } },
  })
  const bad = await watchComments(brTarget, mismatched).more(signal())
  expect(bad.comments).toEqual([])
  expect(bad.failed.map(s => s.origin)).toEqual(['trakt'])
  expect(mismatched).toHaveBeenCalledTimes(1)
})
