import { expect, test, vi } from 'vite-plus/test'
import { readFriendLists, trackerProfile, type FriendLists } from '../../../src/social/friend-lists'

const friend = (links: string[]): FriendLists => ({ name: 'mika', displayName: 'Mika', links })
const answer = (value: unknown, status = 200) => Response.json(value, { status })
const list = (entries: unknown[], hasNextChunk = false) => ({
  data: { MediaListCollection: { hasNextChunk, lists: [{ entries }] } },
})
const anime = { mediaId: 1, media: { idMal: 10 }, status: 'CURRENT' }
const profile = 'https://anilist.co/user/Mika/'
const mal = 'https://myanimelist.net/profile/mika'
const trakt = 'https://trakt.tv/users/test-person'

test('only public profiles and list links on the intended hosts can start requests', () => {
  expect(trackerProfile(profile)).toEqual({ service: 'anilist', user: 'Mika', sections: ['anime', 'manga'] })
  expect(trackerProfile(profile + 'mangalist/?status=COMPLETED')?.sections).toEqual(['manga'])
  expect(trackerProfile('https://www.myanimelist.net/animelist/lex_1?status=2')).toBeUndefined()
  expect(trackerProfile(mal)).toBeUndefined()
  expect(trackerProfile('https://app.trakt.tv/users/test-person')?.sections).toEqual(['movies', 'shows'])
  for (const link of [
    'https://anilist.co.attacker.test/user/Mika', 'http://anilist.co/user/Mika', 'https://x@anilist.co/user/Mika',
    'https://anilist.co:444/user/Mika', 'https://anilist.co/user/name%2Fnotes', 'https://anilist.co/anime/42',
    'https://myanimelist.net/profile/user/settings', 'https://example.org/profile/user',
    'https://trakt.tv/users/me', 'https://trakt.tv/users/nobody/ratings', 'javascript:alert(1)', '',
  ]) expect(trackerProfile(link), link).toBeUndefined()
})

test('40 cards and a title page reuse one request per distinct list, matching both catalogue ids once per friend', async () => {
  const direct = vi.fn(async (_url: string, _init: RequestInit) => answer(list([anime, anime])))
  const scope = new AbortController()
  const who = friend([profile, profile + 'animelist', mal, 'https://myanimelist.net/animelist/mika'])
  const other = { name: 'jo', displayName: 'Mika', links: [profile] }
  const activity = await readFriendLists([who, other], ['anime'], { direct, signal: scope.signal })
  const uri = 'ag:(anilist:1,mal:10)'
  const hits = activity(uri, 'VIDEO')
  expect(hits).toHaveLength(2)
  expect(hits.find(p => p.name === 'mika')?.sources.sort()).toEqual(['anilist'])
  expect(hits.every(p => p.status === 'current')).toBe(true)
  expect(activity('mal:11', 'VIDEO')).toEqual([])
  for (let i = 1; i <= 40; i++) activity('anilist:' + i, 'VIDEO')
  expect(direct).toHaveBeenCalledOnce()
  expect(activity('mal:10', 'VIDEO')).toHaveLength(2)
  expect(direct).toHaveBeenCalledWith('https://graphql.anilist.co', expect.objectContaining({ method: 'POST' }))
  const body = JSON.parse(direct.mock.calls[0]![1].body as string)
  expect(body.variables).toEqual({ name: 'Mika', type: 'ANIME', chunk: 1 })
  expect(body.query).not.toMatch(/score|userId|notes|updatedAt|progress|activity|mediaId_in/)
  for (const [, init] of direct.mock.calls) {
    expect(init).toMatchObject({ credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error', cache: 'no-store' })
    expect(new Headers(init.headers).has('authorization')).toBe(false)
  }
  scope.abort()
  expect(activity(uri, 'VIDEO')).toEqual([])
})

test('AniList aliases distinguish books from video and skip ambiguous matches', async () => {
  const person = friend([profile])
  const direct = vi.fn(async (_url: string, init: RequestInit) => {
    const { type } = JSON.parse(init.body as string).variables
    return answer(list([type === 'ANIME' ? anime : { ...anime, status: 'REPEATING' }]))
  })
  const activity = await readFriendLists([person], ['anime', 'manga'], { direct, signal: new AbortController().signal })
  expect(activity('ag:(anilist:1,mal:10)', 'VIDEO')).toMatchObject([{ status: 'current', sources: ['anilist'] }])
  const match = activity('ag:(anilist:1,malmanga:10)', 'BOOK')
  expect(match).toMatchObject([{ status: 'finished' }])
  expect(match[0]!.sources.sort()).toEqual(['anilist'])
  expect(activity('ag:(anilist:1,anilist:2)', 'BOOK')).toEqual([])
  expect(activity('mal:10', 'BOOK')).toEqual([])
  expect(activity('malmanga:10', 'VIDEO')).toEqual([])
})

test('a linked Trakt show never marks a particular season or the film with the same number as finished', async () => {
  const direct = vi.fn(async (url: string) => answer(url.includes('/movies?')
    ? [{ plays: 1, movie: { ids: { tmdb: 12, imdb: 'tt1234567' } } }]
    : [{ plays: 3, show: { ids: { tmdb: 12, slug: 'show-name' } } }]))
  const activity = await readFriendLists([friend([trakt])], ['movies', 'shows'], { signal: new AbortController().signal, direct })
  expect(direct).toHaveBeenCalledTimes(2)
  expect(activity('tmdb:12-s1', 'VIDEO')).toMatchObject([{ status: 'series' }])
  expect(activity('ag:(tmdb:12-s2,trakt:show-name)', 'VIDEO')).toMatchObject([{ status: 'series' }])
  expect(activity('omdb:tt1234567', 'VIDEO')).toMatchObject([{ status: 'finished' }])
  expect(activity('tmdb:movie-12', 'VIDEO')).toMatchObject([{ status: 'finished' }])
  expect(activity('tmdb:12', 'VIDEO')).toEqual([])
  expect(activity('tmdb:12-s1', 'BOOK')).toEqual([])
})

test('missing, private, refused and unreadable lists add no matches, including a refusal after a partial result', async () => {
  for (const last of [answer(null, 403), answer(null, 404), answer(null, 429), new Response('<html>'), answer({ errors: [{}], ...list([anime]) })]) {
    const direct = vi.fn().mockResolvedValueOnce(answer(list([anime], true))).mockResolvedValueOnce(last)
    const activity = await readFriendLists([friend([profile, mal])], ['anime'], { signal: new AbortController().signal, direct })
    expect(activity('anilist:1', 'VIDEO')).toEqual([])
    expect(direct).toHaveBeenCalledTimes(2)
  }
})

test('an unavailable tracker cannot hide a different public source, and repeated pages stop', async () => {
  const direct = vi.fn(async (url: string) => {
    if (url.startsWith('https://graphql.anilist.co')) throw Error('offline')
    return Response.json([{ plays: 1, movie: { ids: { tmdb: 12 } } }], { headers: { 'X-Pagination-Page-Count': '4' } })
  })
  const activity = await readFriendLists([friend([profile, trakt])], ['anime', 'movies'], { signal: new AbortController().signal, direct })
  expect(activity('tmdb:movie-12', 'VIDEO')).toMatchObject([{ status: 'finished', sources: ['trakt'] }])
  expect(direct).toHaveBeenCalledTimes(3)
})

test('no link grant means no public request, and a late reply cannot outlive the viewer', async () => {
  const scope = new AbortController()
  const reply = Promise.withResolvers<Response>()
  const direct = vi.fn(() => reply.promise)
  const options = { direct, signal: scope.signal }
  const none = await readFriendLists([], ['anime'], options)
  expect(none('mal:10', 'VIDEO')).toEqual([])
  expect(direct).not.toHaveBeenCalled()
  const reading = readFriendLists([friend([profile])], ['anime'], options)
  scope.abort()
  reply.resolve(answer(list([anime])))
  expect((await reading)('anilist:1', 'VIDEO')).toEqual([])
  expect(direct).toHaveBeenCalledOnce()
})

test('an unsupported profile makes no request even if the viewer previously granted it', async () => {
  const direct = vi.fn()
  const activity = await readFriendLists([friend([mal])], ['anime', 'manga'], { direct, signal: new AbortController().signal })
  expect(direct).not.toHaveBeenCalled()
  expect(activity('mal:10', 'VIDEO')).toEqual([])
})

test.each([202, 429])('stand down on a tracker interstitial or rate limit (%i) without losing other matches', async status => {
  const direct = vi.fn(async (url: string) => url.startsWith('https://graphql.anilist.co')
    ? answer(list([anime])) : new Response('<html>', { status, headers: { 'Retry-After': '60' } }))
  const people = Array.from({ length: 40 }, (_, i) => ({ name: String(i), displayName: 'Friend', links: [trakt + i, profile] }))
  const activity = await readFriendLists(people, ['anime', 'shows'], { signal: new AbortController().signal, direct })
  const refused = direct.mock.calls.filter(([url]) => !url.startsWith('https://graphql.anilist.co'))
  expect(refused.length).toBeGreaterThan(0)
  expect(refused.length).toBeLessThanOrEqual(2)
  expect(direct.mock.calls.length - refused.length).toBe(1)
  expect(activity('mal:10', 'VIDEO')).toHaveLength(40)
})
