import { getEventListeners } from 'node:events'
import { readFileSync } from 'node:fs'
import { afterEach, expect, test, vi } from 'vite-plus/test'

import { readCatalogue } from '../../../src/interfaces/catalogue'
import type { TitleRecord } from '../../../src/interfaces/host'
import { setSite, site } from '../../../src/site'
import { readDisabledSources } from '../../../src/sources/disabled-sources'
import { fetch as relay } from '../../../src/utils/fetch'
import { browserFetch } from '../../../src/worker/browser-fetch'

vi.mock('../../../src/sources/disabled-sources', () => ({ readDisabledSources: vi.fn(() => []) }))
vi.mock('../../../src/utils/fetch', () => ({ fetch: vi.fn() }))
vi.mock('../../../src/worker/browser-fetch', () => ({ browserFetch: vi.fn() }))

const original = site
afterEach(() => {
  setSite(original)
  vi.resetAllMocks()
  vi.unstubAllGlobals()
})

const signal = new AbortController().signal
const list = (text?: string, page = 1) => readCatalogue(text ? { kind: 'search', text } : { kind: 'home' }, page, signal)
const details = (title: TitleRecord, page = 1) => readCatalogue({ kind: 'title', title }, page, signal)
const anime = { id: 154587, title: { english: 'Frieren' }, type: 'ANIME', format: 'TV', isAdult: false, status: 'FINISHED', episodes: 28 }
const series: TitleRecord = { source: 'anilist', id: anime.id, title: 'Frieren', format: 'series' }
const book: TitleRecord = { source: 'anilist', id: 119257, title: 'Omniscient Reader', format: 'book' }
const manga = { ...anime, id: book.id, title: { english: book.title }, type: 'MANGA', format: 'MANGA', chapters: 888 }
const bookWith = (...urls: string[]) => ({ ...manga, externalLinks: urls.map(url => ({ url, type: 'STREAMING' })) })
const show = {
  objectId: 4, objectType: 'SHOW',
  content: { title: 'Breaking Bad', isReleased: true, posterUrl: '/poster/314/s718/breaking-bad.jpg' },
  seasons: [26, 29].map((objectId, index) => ({
    objectId, content: { seasonNumber: index + 1, isReleased: true },
    episodes: [
      { objectId: index + 412, content: { seasonNumber: index + 1, episodeNumber: 1, isReleased: true } },
      { objectId: index + 500, content: { seasonNumber: index + 1, episodeNumber: 2, isReleased: false } },
    ],
  })),
}
const movie = { objectId: 5, objectType: 'MOVIE', content: { title: 'Arrival', isReleased: true } }
const json = (data: unknown) => Response.json({ data })
const jwList = (...rows: unknown[]) => json({ popularTitles: { edges: rows.map(node => ({ node })), pageInfo: { hasNextPage: true } } })
const mockMedia = (Media: unknown) => vi.mocked(browserFetch).mockResolvedValueOnce(json({ Media }))
const fixture = (file: string) => new Response(readFileSync(new URL(`../../fixtures/${file}`, import.meta.url), 'utf-8'))

test('the catalogue keeps cancellation attached while it reads a response after the headers', async () => {
  vi.stubGlobal('navigator', { vendor: 'Apple Computer, Inc.' })
  setSite('anime')
  const result = json({ anime: { media: [anime] } })
  let listeners = 0
  const body = result.json.bind(result)
  result.json = () => {
    const request = vi.mocked(browserFetch).mock.calls[0]![1]!.signal!
    listeners = getEventListeners(request, 'abort').length
    return body()
  }
  vi.mocked(browserFetch).mockResolvedValueOnce(result)
  await list()
  expect(listeners).toBeGreaterThan(0)
})

test('fixed public operations only, with search as a variable, no personal catalogue or session fallback', async () => {
  setSite('stub')
  vi.mocked(browserFetch).mockResolvedValueOnce(json({
    anime: { media: [anime, { ...anime, isAdult: true }] },
    books: { media: [manga, { ...manga, format: 'NOVEL' }] },
  }))
  vi.mocked(relay).mockResolvedValueOnce(jwList(movie, show))
  const text = 'Frieren") { private }'
  const answer = await list(text, 2)
  if (!('cards' in answer)) throw new Error()
  expect(answer.cards).toEqual(expect.arrayContaining([series, book, expect.objectContaining({ id: '4-26' }), expect.objectContaining({ id: '5' })]))
  expect(answer.cards).toHaveLength(4)
  expect(answer.more).toBe(true)
  expect(browserFetch).toHaveBeenCalledOnce()
  expect(relay).toHaveBeenCalledOnce()
  for (const [url, init] of [...vi.mocked(browserFetch).mock.calls, ...vi.mocked(relay).mock.calls]) {
    expect(['https://graphql.anilist.co/', 'https://apis.justwatch.com/graphql']).toContain(url)
    expect(init).toMatchObject({ credentials: 'omit', signal, headers: { 'content-type': 'application/json' } })
    if (typeof init?.body !== 'string') throw new Error('Expected a JSON body')
    const { query, variables } = JSON.parse(init.body)
    expect(query).not.toContain(text)
    expect(query).not.toMatch(/viewer|history|offers|mutation|accessToken/i)
    expect(JSON.stringify(variables)).toContain(JSON.stringify(text))
  }
  setSite('anime')
  vi.mocked(browserFetch).mockResolvedValueOnce(new Response(null, { status: 429 }))
  await expect(list()).rejects.toThrow()
  expect(relay).toHaveBeenCalledOnce()
})

test('site and disabled providers apply before asking, on replies, and on stale title requests', async () => {
  setSite('series')
  vi.mocked(relay).mockResolvedValueOnce(jwList(movie, show, {
    ...show, content: { ...show.content, genres: [{ shortName: 'ani' }], productionCountries: ['JP'] },
  }))
  expect(await list()).toEqual({ cards: [expect.objectContaining({ id: '4-26' })], more: true })
  await expect(details(book)).rejects.toThrow()
  expect(browserFetch).not.toHaveBeenCalled()
  setSite('anime')
  vi.mocked(browserFetch).mockImplementationOnce(async () => {
    vi.mocked(readDisabledSources).mockReturnValue(['anilist'])
    return json({ anime: { media: [anime] } })
  })
  await expect(list()).rejects.toThrow()
  await expect(details(series)).rejects.toThrow()
  expect(browserFetch).toHaveBeenCalledOnce()
  expect(relay).toHaveBeenCalledOnce()
})

test('never sends private or malformed handles to a provider, and honors cancellation before dispatch', async () => {
  for (const title of [{ ...series, source: 'private' }, { ...series, id: 'https://private.test' }, { ...series, source: 'jw', id: '4' }]) {
    await expect(details(title)).rejects.toThrow()
  }
  await expect(readCatalogue({ kind: 'home' }, 1, AbortSignal.abort())).rejects.toThrow()
  expect(browserFetch).not.toHaveBeenCalled()
  expect(relay).not.toHaveBeenCalled()
})

test('actual anime schedule rows and only matching, aired AniZip ids can reach the player', async () => {
  const media = { ...anime, idMal: 52991, airingSchedule: { edges: [
    { node: { episode: 1, airingAt: 123 } }, { node: { episode: 3, airingAt: 9e9 } },
  ] } }
  const mapped = { mappings: { mal_id: 52991, anilist_id: anime.id, anidb_id: 17617 }, titles: {},
    episodes: { 2: { episodeNumber: 9, title: { en: 'The Journey' }, airdate: '2023-10-01' } } }
  mockMedia(media)
  vi.mocked(browserFetch).mockResolvedValueOnce(Response.json(mapped))
  expect(await details(series)).toMatchObject({ parts: [
    { number: 1, mediaUri: 'ag:(anilist:154587)', uri: 'ag:(anilist:154587-1)' },
    { number: 2, uri: 'ag:(anizip:17617-2)', title: 'The Journey' },
  ] })
  mockMedia(media)
  vi.mocked(browserFetch).mockResolvedValueOnce(Response.json({ ...mapped, mappings: { ...mapped.mappings, anilist_id: 42 } }))
  expect(await details(series)).toMatchObject({ parts: [{ number: 1 }] })
  vi.mocked(readDisabledSources).mockReturnValue(['anizip'])
  mockMedia(media)
  expect(await details(series)).toMatchObject({ parts: [{ number: 1 }] })
  expect(browserFetch).toHaveBeenCalledTimes(5)
})

test('JustWatch handoffs use each season’s own id and films use the single canonical episode', async () => {
  vi.mocked(relay).mockResolvedValueOnce(json({ node: show })).mockResolvedValueOnce(json({ node: movie }))
  expect(await details({ source: 'jw', id: '4-26', title: 'Breaking Bad', format: 'series' })).toMatchObject({
    parts: [
      { number: 1, season: 1, mediaUri: 'ag:(jw:4-26)', uri: 'ag:(jw:412)' },
      { number: 1, season: 2, mediaUri: 'ag:(jw:4-29)', uri: 'ag:(jw:413)' },
    ],
  })
  setSite('movie')
  expect(await details({ source: 'jw', id: '5', title: 'Arrival', format: 'film' })).toMatchObject({
    parts: [{ number: 1, mediaUri: 'ag:(jw:5)', uri: 'ag:(jw:5-1)' }],
  })
})

test('book parts come from known readable editions, never an inferred chapter count or a supplied URL', async () => {
  const media = bookWith('https://untrusted.test/en/foo/x?title_no=4', 'https://www.webtoons.com/en/action/omniscient-reader/list?title_no=2154')
  mockMedia(media)
  vi.mocked(relay).mockResolvedValueOnce(fixture('webtoon/omniscient-reader-en.json'))
  const answer = await details(book)
  if (!('parts' in answer)) throw new Error()
  expect(answer.parts[0]).toMatchObject({ kind: 'chapter', number: 0, mediaUri: 'ag:(anilist:119257,webtoon:en.2154)', uri: 'webtoon:en.2154-1' })
  expect(relay).toHaveBeenCalledWith('https://m.webtoons.com/api/v1/webtoon/2154/episodes?pageSize=500', expect.objectContaining({ credentials: 'omit' }))
  vi.mocked(readDisabledSources).mockReturnValue(['webtoon'])
  mockMedia(media)
  expect(await details(book)).toMatchObject({ parts: [] })
  expect(relay).toHaveBeenCalledOnce()
})

test('fresh chapter lists paginate without leaking private state between requests', async () => {
  const media = bookWith('https://www.webtoons.com/en/action/omniscient-reader/list?title_no=2154')
  const rows = Array.from({ length: 48 }, (_, i) => ({ episodeTitle: `Episode ${i + 1}`, episodeNo: i + 1, exposureDateMillis: 123 }))
  for (const page of [1, 2]) {
    mockMedia(media)
    vi.mocked(relay).mockResolvedValueOnce(Response.json({ result: { episodeList: rows } }))
    const answer = await details(book, page)
    if (!('parts' in answer)) throw new Error()
    expect(answer.parts[0]?.number).toBe(page === 1 ? 1 : 41)
    expect(answer.parts.length).toBe(page === 1 ? 40 : 8)
    expect(answer.more).toBe(page === 1)
  }
  expect(relay).toHaveBeenCalledTimes(2)
})

test('when a provider fails the other can still answer, with no requests if both are disabled', async () => {
  vi.mocked(browserFetch).mockResolvedValueOnce(json({ anime: { media: [anime] } }))
  vi.mocked(relay).mockRejectedValueOnce(new Error('Unavailable'))
  expect(await list()).toEqual({ cards: [series], more: false })
  vi.mocked(readDisabledSources).mockReturnValue(['anilist', 'jw'])
  expect(await list()).toEqual({ cards: [], more: false })
  expect(browserFetch).toHaveBeenCalledOnce()
  expect(relay).toHaveBeenCalledOnce()
})

test('a late book answer after a source change cannot trigger the publisher request', async () => {
  const media = bookWith('https://www.webtoons.com/en/action/omniscient-reader/list?title_no=2154')
  vi.mocked(browserFetch).mockImplementationOnce(async () => {
    vi.mocked(readDisabledSources).mockReturnValue(['webtoon'])
    return json({ Media: media })
  })
  await expect(details(book)).rejects.toThrow()
  expect(relay).not.toHaveBeenCalled()
})

test('Naver and Tapas rows use the publisher chapter identifier even when it differs from the chapter number', async () => {
  mockMedia(bookWith('https://comic.naver.com/webtoon/list.nhn?titleId=747269'))
  vi.mocked(relay).mockResolvedValueOnce(fixture('naver/list-747269-desc.json')).mockResolvedValueOnce(fixture('naver/list-747269-asc.json'))
  const naver = await details(book)
  if (!('parts' in naver)) throw new Error()
  expect(naver.parts[0]).toMatchObject({ number: 0, uri: 'naver:ko.747269-1' })

  mockMedia({ ...bookWith('https://tapas.io/series/solo-leveling-comic/info'), id: 105398, title: { english: 'Solo Leveling' } })
  vi.mocked(relay).mockResolvedValueOnce(fixture('tapas/series-solo-leveling-comic.html'))
    .mockResolvedValueOnce(fixture('tapas/episodes-202473-newest.json')).mockResolvedValueOnce(fixture('tapas/episodes-202473-oldest.json'))
  const tapas = await details({ ...book, id: 105398, title: 'Solo Leveling' })
  if (!('parts' in tapas)) throw new Error()
  expect(tapas.parts[0]).toMatchObject({ number: 0, uri: 'tapas:en.solo_leveling_comic-2095753' })
})

test('a partial title, a mismatched id and a title removed from the public list cannot mint parts', async () => {
  for (const answer of [null, { ...anime, id: 1 }, { ...anime, isAdult: true }, { ...anime, status: 'NOT_YET_RELEASED' }]) {
    mockMedia(answer)
    await expect(details(series)).rejects.toThrow()
  }
  vi.mocked(relay).mockResolvedValueOnce(json({ node: { ...show, seasons: show.seasons.slice(1) } }))
  await expect(details({ source: 'jw', id: '4-26', title: 'Breaking Bad', format: 'series' })).rejects.toThrow()
})

test('a film watch link on Stub disambiguates a JustWatch number shared with an unrelated series', async () => {
  const film: TitleRecord = { source: 'jw', id: '403680', format: 'film', title: 'Penguin Highway' }
  const node = { ...movie, objectId: 403680, content: { ...movie.content, title: film.title, externalIds: { imdbId: 'tt8076344' } } }
  vi.mocked(relay).mockResolvedValueOnce(json({ node })).mockResolvedValueOnce(json({ node }))
  expect(await details(film)).toMatchObject({ parts: [{
    kind: 'episode', mediaUri: 'ag:(jw:403680,omdb:tt8076344)', uri: 'ag:(jw:403680-1,omdb:tt8076344-1)',
  }] })
  vi.mocked(readDisabledSources).mockReturnValue(['omdb'])
  expect(await details(film)).toMatchObject({ card: film, parts: [] })
})
