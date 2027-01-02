import { afterEach, expect, test, vi } from 'vite-plus/test'
import { DOMParser } from 'linkedom'
import { readFriendLists, trackerProfile } from '../../../src/social/friend-lists'
import { setSourceEnabled } from '../../../src/sources/disabled-sources'
import { loadCatalog } from '../../../src/sources/offline/catalog'
import { memoryStorage } from '../party/fake-room'

vi.mock('../../../src/sources/offline/catalog', async () => {
  const { readIndex } = await import('../../../src/sources/offline/index-lookup')
  const index = readIndex({ mal: [10, 1, 1], anilist: [1, 42, 43], kitsu: [], anidb: [] })
  return { loadCatalog: vi.fn(async () => index) }
})

const profile = 'https://myanimelist.net/profile/mika'
const person = { name: 'mika', displayName: 'Mika', links: [profile] }
const feed = (items: string, account = 'profile/Mika') =>
  `<?xml version="1.0"?><rss version="2.0"><channel><link>https://myanimelist.net/${account}</link>${items}</channel></rss>`
const item = (path: string, description: string) =>
  `<item><title>Completed</title><link>https://myanimelist.net/${path}</link><description>${description}</description></item>`
const rss = (xml: string) => new Response(xml, { headers: { 'Content-Type': 'application/xml; charset=UTF-8' } })
afterEach(() => {
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

test('a profile can supply both media, but a list link grants only its own medium', () => {
  expect(trackerProfile(profile)).toEqual({ service: 'mal', user: 'mika', sections: ['anime', 'manga'] })
  expect(trackerProfile('https://www.myanimelist.net/animelist/lex_1?status=2')).toEqual({ service: 'mal', user: 'lex_1', sections: ['anime'] })
  expect(trackerProfile('https://myanimelist.net/mangalist/mika/')?.sections).toEqual(['manga'])
  for (const path of ['profile/user/animelist', 'profile/@me', 'animelist/user%2Ftitle', 'profile/user/settings', 'rss.php?u=mika']) {
    expect(trackerProfile('https://myanimelist.net/' + path)).toBeUndefined()
  }
})

test('read one anonymous feed per medium and combine the matches with another shared list', async () => {
  vi.stubGlobal('DOMParser', DOMParser)
  const direct = vi.fn(async () => Response.json({ data: { MediaListCollection: {
    lists: [{ entries: [{ mediaId: 1, media: { idMal: 10 }, status: 'CURRENT' }] }],
  } } }))
  const relay = vi.fn(async (url: string, _options: RequestInit) => rss(url.includes('type=rw')
    ? feed(item('anime/10/A', 'Completed - 12 of 12 episodes') + item('anime/13/B', 'Watching - 1 of ? episodes')
      + item('anime/12/C', 'Dropped - 1 of 5 episodes') + item('anime/15/D', 'Plan to Watch - 0 of ? episodes')
      + item('manga/18/E', 'Completed - 2 of 2 chapters') + item('anime/9/X', 'Not Completed - 2 of 2 episodes'))
    : feed(item('manga/10/Book', 'Reading - 3 of 9 chapters'), 'mangalist/mika')))
  const scope = new AbortController()
  const links = ['https://anilist.co/user/Mika/animelist', profile, 'https://www.myanimelist.net/animelist/MIKA?foo=private']
  const matches = await readFriendLists([{ ...person, links }], ['anime', 'manga'], { direct, relay, signal: scope.signal })
  expect(direct).toHaveBeenCalledOnce()
  expect(relay).toHaveBeenCalledTimes(2)
  for (const [address, options] of relay.mock.calls) {
    const url = new URL(address)
    expect(url.origin + url.pathname).toBe('https://myanimelist.net/rss.php')
    expect(url.searchParams.get('u')).toBe('mika')
    expect(url.searchParams.has('foo')).toBe(false)
    expect(options).toMatchObject({ credentials: 'omit', referrerPolicy: 'no-referrer', signal: expect.anything() })
    expect(options.headers).toBeUndefined()
  }
  const video = matches('mal:10', 'VIDEO')
  expect(video).toMatchObject([{ status: 'finished' }])
  expect(video[0]?.sources.sort()).toEqual(['anilist', 'mal'])
  expect(matches('mal:13', 'VIDEO')).toMatchObject([{ status: 'current', sources: ['mal'] }])
  expect(matches('malmanga:10', 'BOOK')).toMatchObject([{ status: 'current', sources: ['mal'] }])
  for (const id of [9, 12, 15, 18]) expect(matches('mal:' + id, 'VIDEO')).toEqual([])
  expect(matches('malmanga:18', 'BOOK')).toEqual([])
  for (let i = 0; i < 40; i++) matches('mal:10', 'VIDEO')
  expect(relay).toHaveBeenCalledTimes(2)
  scope.abort()
  expect(matches('mal:10', 'VIDEO')).toEqual([])
})

test('private, mismatched, malformed and non-feed responses never identify a friend', async () => {
  vi.stubGlobal('DOMParser', DOMParser)
  const valid = item('anime/1/Title', 'Watching - 1 of 2 episodes')
  for (const response of [
    new Response('', { status: 403 }), new Response(feed(valid), { status: 202 }), new Response(feed(valid)),
    rss(feed(valid, 'profile/other')), rss(feed(valid, 'profile/mika/other')), rss('<html>' + valid + '</html>'),
    rss(feed(valid.replace('myanimelist.net/', 'myanimelist.net.example.org/'))),
    rss(feed(item('anime/1/Title', 'Private'))), rss(feed('')), rss(feed(valid).replace('<rss ', '<!DOCTYPE rss><rss ')),
  ]) {
    const relay = vi.fn(async () => response)
    const matches = await readFriendLists([person], ['anime'], { direct: vi.fn(), relay, signal: new AbortController().signal })
    expect(relay).toHaveBeenCalledOnce()
    expect(matches('mal:1', 'VIDEO')).toEqual([])
  }
})

test('only a matching public episode count in a recent update can put a friend beside a row', async () => {
  vi.stubGlobal('DOMParser', DOMParser)
  const relay = vi.fn(async () => rss(feed(
    item('anime/1/A', 'Watching - 4 of 12 episodes') + item('anime/2/B', 'Completed - 8 of 8 episodes')
    + item('anime/3/C', 'Watching - 4 of ? episodes') + item('anime/4/D', 'Completed - 2 of 12 episodes')
    + item('anime/5/E', 'Watching - 4 of 12 episodes') + item('anime/5/E', 'Watching - 5 of 12 episodes'),
  )))
  const lookup = await readFriendLists([person], ['anime'], { direct: vi.fn(), relay, signal: new AbortController().signal })
  expect(lookup('mal:1', 'VIDEO')).toMatchObject([{ episode: { number: 4, count: 12 } }])
  expect(lookup('mal:2', 'VIDEO')).toMatchObject([{ episode: { number: 8, count: 8 } }])
  for (const id of ['mal:3', 'mal:4', 'mal:5']) {
    expect(lookup(id, 'VIDEO')).toHaveLength(1)
    expect(lookup(id, 'VIDEO')[0]?.episode).toBeUndefined()
  }
  expect(relay).toHaveBeenCalledOnce()
})

test('linked accounts must agree even if the page names only the AniList id', async () => {
  vi.stubGlobal('DOMParser', DOMParser)
  const direct = async () => Response.json({ data: { MediaListCollection: {
    lists: [{ entries: [{ mediaId: 1, media: { idMal: 10, episodes: 12 }, status: 'CURRENT', progress: 3 }] }],
  } } })
  const who = { ...person, links: [profile, 'https://anilist.co/user/Mika/'] }
  for (const progress of [3, 4]) {
    const relay = async () => rss(feed(item('anime/10/A', `Watching - ${progress} of 12 episodes`)))
    const lookup = await readFriendLists([who], ['anime'], { direct, relay, signal: new AbortController().signal })
    for (const id of ['ag:(anilist:1,mal:10)', 'mal:10', 'anilist:1']) {
      expect(lookup(id, 'VIDEO')).toHaveLength(1)
      expect(lookup(id, 'VIDEO')[0]?.episode?.number, id).toBe(progress === 3 ? 3 : undefined)
    }
  }
})

test('a merged season keeps its title count but needs a verified catalogue pair for an episode', async () => {
  vi.stubGlobal('DOMParser', DOMParser)
  const relay = vi.fn(async () => rss(feed(
    item('anime/12/A', 'Watching - 4 of 12 episodes') + item('anime/99/B', 'Watching - 1 of 12 episodes'),
  )))
  const lookup = await readFriendLists([person], ['anime'], { direct: vi.fn(), relay, signal: new AbortController().signal })
  const paired = 'ag:(anilist:43,mal:12)'
  expect(lookup(paired, 'VIDEO')).toMatchObject([{ episode: { number: 4, count: 12 } }])
  for (const uri of ['ag:(anilist:42,mal:12)', 'ag:(anilist:42,offline:mal-12)', 'ag:(anilist:98,mal:99)']) {
    const matches = lookup(uri, 'VIDEO')
    expect(matches).toMatchObject([{ name: 'mika', status: 'current' }])
    expect(matches[0]?.episode, uri).toBeUndefined()
  }
  expect(lookup(paired, 'VIDEO')[0]?.episode?.number).toBe(4)
  expect(lookup('anilist:43', 'VIDEO')).toEqual([])
  expect(loadCatalog).toHaveBeenCalledOnce()
  expect(relay).toHaveBeenCalledOnce()
})

test('no catalogue load without usable progress or with the offline source off', async () => {
  vi.stubGlobal('DOMParser', DOMParser)
  vi.stubGlobal('localStorage', memoryStorage())
  const relay = vi.fn()
    .mockResolvedValueOnce(rss(feed(item('anime/12/A', 'Watching - 4 of ? episodes'))))
    .mockResolvedValueOnce(rss(feed(item('anime/12/A', 'Watching - 4 of 12 episodes'))))
  const options = { direct: vi.fn(), relay, signal: new AbortController().signal }
  await readFriendLists([], ['anime'], options)
  await readFriendLists([person], ['anime'], options)
  setSourceEnabled('offline', false)
  const lookup = await readFriendLists([person], ['anime'], options)
  expect(lookup('mal:12', 'VIDEO')[0]?.episode?.number).toBe(4)
  expect(lookup('ag:(anilist:42,mal:12)', 'VIDEO')[0]?.episode).toBeUndefined()
  setSourceEnabled('mal', false)
  await readFriendLists([person], ['anime'], options)
  expect(relay).toHaveBeenCalledTimes(2)
  expect(loadCatalog).not.toHaveBeenCalled()
})

test.each([202, 429])('a refused MyAnimeList request stops the rest of the queue (%i)', async status => {
  const relay = vi.fn(async () => new Response('<html>', { status }))
  const people = Array.from({ length: 40 }, (_, i) => ({ ...person, name: 'person' + i, links: [profile + i] }))
  const matches = await readFriendLists(people, ['anime'], { direct: vi.fn(), relay, signal: new AbortController().signal })
  expect(relay.mock.calls.length).toBeGreaterThan(0)
  expect(relay.mock.calls.length).toBeLessThanOrEqual(2)
  expect(matches('mal:1', 'VIDEO')).toEqual([])
})
