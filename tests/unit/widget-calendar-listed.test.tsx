import { mount, unmount, withIntl } from './components/dom'

import type { ListedWindow } from '../../src/widget-calendar/listed-data'

import { render } from 'preact'
import { act } from 'preact/test-utils'
import { afterEach, expect, test, vi } from 'vite-plus/test'

type Input = { uri: string, units?: boolean }
const source = vi.hoisted(() => ({
  books: [] as unknown[],
  videos: [] as unknown[],
  media: new Map<string, unknown>(),
  lists: new Set<string>(),
  // each list subscription by its exact variables, as urql keys it: { medium: 'VIDEO' } and none are two operations
  keys: new Set<string>(),
  asked: new Map<string, Input>(),
  disabled: [] as string[],
  changed: () => {},
  state: 'LISTED',
}))

vi.mock('../../src/sources/disabled-sources', () => ({
  readDisabledSources: () => source.disabled,
  watchDisabledSources: (notify: () => void) => {
    source.changed = notify
    return () => { source.changed = () => {} }
  },
}))

vi.mock('urql', () => ({
  useSubscription: ({ query, variables, pause }: {
    query: { definitions: { name: { value: string } }[] }, variables?: { medium?: string, input?: Input }, pause?: boolean,
  }) => {
    if (pause) return [{}]
    const name = query.definitions[0]!.name.value
    if (name === 'ViewerLists') {
      const medium = variables?.medium ?? 'VIDEO'
      source.lists.add(medium)
      source.keys.add(JSON.stringify(variables ?? null))
      const lists = [{ state: source.state, tracker: { name: 'AniList' } }, { state: 'LISTED', tracker: { name: 'Stub' } }]
      return [{ data: { viewerLists: { rows: medium === 'BOOK' ? source.books : source.videos, lists } } }]
    }
    if (name !== 'WidgetListedReleases') throw new Error(name)
    const input = variables!.input!
    source.asked.set(input.uri, input)
    return [{ data: { media: source.media.get(input.uri) } }]
  },
}))

// what Home's row draws with, which loading useListedStore takes along: none of it is drawn here
vi.mock('lucide-react', () => ({ ChevronLeft: () => null, ChevronRight: () => null }))
vi.mock('react-window', () => ({ useGridCallbackRef: () => [null, () => {}], Grid: () => null }))

const { useListedReleases } = await import('../../src/widget-calendar/listed')
const { useListedStore } = await import('../../src/router/home/new-episodes-row')

const row = (uri: string, type: string, status: string | null = 'WATCHING', countryOfOrigin?: string) => ({
  uri, type, countryOfOrigin, summary: { status, title: uri, progress: 100 },
})
const work = (uri: string, categories: string[], episodes: unknown[] = []) => ({
  uri, categories, episodes, _id: uri, settled: true, titles: [], covers: [],
})
const edition = (origin: string, language: string, releaseDate: string, title?: string) => ({
  relation: 'SAME_AS', node: { origin, language, releaseDate, url: `https://${origin}.example`, titles: title ? [{ title }] : [] },
})
const chapter = (uri: string, unitNumber: number | null, ...handles: unknown[]) => ({ uri, unit: 'CHAPTER', unitNumber, handles })
const episode = (episodeNumber: number, releaseDate: string, ...handles: unknown[]) => ({ _id: String(episodeNumber), episodeNumber, releaseDate, handles })

let host: HTMLElement | undefined
let calendar: ReturnType<typeof useListedReleases>
const Read = (window: ListedWindow) => {
  calendar = useListedReleases(window)
  return <>{calendar.asks}</>
}
const show = (categories: ListedWindow['categories'], statuses: ListedWindow['statuses'] = ['ALL'], day = 8) => {
  const view = withIntl(<Read start={new Date(2026, 2, day).getTime()} end={new Date(2026, 2, day + 1).getTime()} categories={categories} statuses={statuses}/>)
  if (host) act(() => render(view, host!))
  else host = mount(view)
}

const zone = process.env.TZ
afterEach(() => {
  if (host) unmount(host)
  host = undefined
  source.asked.clear()
  source.lists.clear()
  source.keys.clear()
  source.media.clear()
  source.books = []
  source.videos = []
  source.disabled = []
  source.state = 'LISTED'
  vi.useRealTimers()
  if (zone === undefined) delete process.env.TZ
  else process.env.TZ = zone
})

test('only the selected medium, categories and status union reach title lookup, with no progress or other list fields', () => {
  source.books = [
    row('anilist:1', 'MANGA', 'REWATCHING', 'KR'), row('anilist:2', 'MANGA', 'PAUSED', 'CN'),
    row('anilist:3', 'MANGA', 'WATCHING', 'JP'), row('anilist:4', 'MANGA', 'DROPPED', 'KR'),
    row('anilist:5', 'ONE_SHOT', 'WATCHING', 'KR'), row('anilist:6', 'NOVEL'),
  ]
  show(['ANIME'])
  expect(source.lists.size).toBe(0)
  show(['WEBTOONS'], ['WATCHING', 'PAUSED'])
  expect([...source.lists]).toEqual(['BOOK'])
  expect([...source.asked.values()]).toEqual([{ uri: 'anilist:1', units: true }, { uri: 'anilist:2', units: true }])
  source.asked.clear()
  show(['MANGA'])
  expect([...source.asked.keys()]).toEqual(['anilist:3', 'anilist:5'])
})

test('the chosen edition supplies the chapter date, with zero, decimals and separate unnumbered chapters', () => {
  const uri = 'ag:(anilist:1,malmanga:3)'
  source.books = [row(uri, 'MANGA', 'PLANNING', 'KR')]
  const en = (title?: string) => edition('webtoon', 'en', '2026-03-08', title)
  const ko = edition('naver', 'ko', '2026-03-09')
  source.media.set(uri, { ...work(uri, ['MANGA'], [
    chapter('zero', 0, en()), chapter('half', 1.5, ko, en()), chapter('note', null, en('Note')),
    chapter('extra', null, en()), chapter('other', null, ko), chapter('undated', 4, edition('webtoon', 'en', '')),
    { ...chapter('volume', 1, en()), unit: 'VOLUME' },
  ]), type: 'MANGA', countryOfOrigin: 'KR' })
  show(['WEBTOONS'], ['PLANNING'])
  expect(calendar).toMatchObject({ settled: true, incomplete: false })
  expect(calendar.releases.map(item => [item.episode, item.subtitle])).toEqual([[0, 'Note'], [0, 'Special'], [1.5, undefined], [0, undefined]])
  expect(new Set(calendar.releases.map(item => item.key)).size).toBe(4)
  expect(calendar.releases[0]).toMatchObject({ kind: 'chapter', listed: true, status: 'PLANNING', dateOnly: true })
  source.disabled = ['webtoon']
  act(() => source.changed())
  expect(calendar.releases).toEqual([])
  show(['WEBTOONS'], ['LISTED'], 9)
  expect(calendar.releases.map(item => item.episode)).toEqual([0, 1.5])
})

test('ranked episode times and movie dates respect a 23 hour local day, and aliases of one work yield one release', () => {
  process.env.TZ = 'America/Los_Angeles'
  const series = 'tvmaze:1'
  const film = 'tmdb:2'
  source.videos = [row(series, 'TV', 'COMPLETED'), row('trakt:3', 'TV', 'COMPLETED'), row(film, 'MOVIE', null), row('tmdb:4', 'MOVIE')]
  const showData = work(series, ['SERIES'], [
    episode(1, '2026-03-08T07:59:59Z'), episode(2, '2026-03-08T08:00:00Z'),
    episode(3, '2026-03-09', edition('tmdb', 'en', '2026-03-09'), edition('tvmaze', 'en', '2026-03-09T06:59:59Z')),
    episode(4, '2026-03-09T07:00:00Z'), episode(5, '2026-03'), episode(6, '2026-03-08T10:00:00'),
  ])
  source.media.set(series, showData)
  source.media.set('trakt:3', showData)
  source.media.set(film, { ...work(film, ['MOVIE'], [episode(1, '2026-03-09'), episode(2, '2026-03-08')]), startDate: '2026-03-08' })
  source.media.set('tmdb:4', { ...work('tmdb:4', ['MOVIE']), startDate: '2026-03' })
  show(['SERIES', 'MOVIE'], ['LISTED'])
  expect([...source.lists]).toEqual(['VIDEO'])
  expect(source.asked.get(series)).toEqual({ uri: series })
  expect(calendar.releases.map(item => [item.kind, item.episode, item.at, item.dateOnly])).toEqual([
    ['movie', 0, new Date(2026, 2, 8).getTime(), true],
    ['episode', 2, Date.parse('2026-03-08T08:00:00Z'), undefined],
    ['episode', 3, Date.parse('2026-03-09T06:59:59Z'), undefined],
  ])
  expect(calendar.next, 'the first release after the window, for an empty one to name').toMatchObject({ kind: 'episode', episode: 4, at: Date.parse('2026-03-09T07:00:00Z') })
  source.asked.clear()
  show(['SERIES', 'MOVIE'], ['COMPLETED'], 9)
  expect(calendar.releases.map(item => item.episode)).toEqual([4])
  expect(source.asked.size).toBe(0)
})

test('a series lookup excludes anime from both the list and the merged result and skips disabled sources', () => {
  source.videos = [
    row('ag:(mal:1,kitsu:3)', 'TV'), row('anilist:2', 'TV'), row('simkl:8', 'ANIME'),
    row('tmdb:3', 'MOVIE'), row('tmdb:4', 'TV'), row('tvmaze:5', 'TV'),
  ]
  source.media.set('tmdb:4', work('tmdb:4', ['ANIME', 'SERIES'], [episode(1, '2026-03-08')]))
  source.disabled = ['tvmaze']
  show(['SERIES'])
  expect([...source.asked.keys()]).toEqual(['tmdb:4'])
  expect(calendar).toMatchObject({ settled: true, incomplete: true, releases: [] })
})

test('a movie with an impossible date never rolls into March, and a partial start defers to a real release time', () => {
  process.env.TZ = 'Asia/Tokyo'
  source.videos = [row('tmdb:1', 'MOVIE'), row('tmdb:2', 'MOVIE')]
  source.media.set('tmdb:1', { ...work('tmdb:1', ['MOVIE']), startDate: '2026-02-30' })
  source.media.set('tmdb:2', { ...work('tmdb:2', ['MOVIE'], [episode(1, '2026-03-01T16:00:00Z')]), startDate: '2026' })
  show(['MOVIE'], ['ALL'], 2)
  expect(calendar.releases.map(item => [item.uri, item.at])).toEqual([['tmdb:2', new Date(2026, 2, 2, 1).getTime()]])
})

test('two concurrent requests, eight automatically, and more titles only on demand with room for each category', () => {
  const manga = Array.from({ length: 20 }, (_, index) => row(`anilist:${index}`, 'MANGA'))
  source.books = [...manga, row('anilist:99', 'MANGA', 'WATCHING', 'KR')]
  show(['MANGA', 'WEBTOONS'])
  expect([...source.asked.keys()]).toEqual(['anilist:0', 'anilist:99'])
  expect(calendar.more).toBeUndefined()
  for (const book of manga) source.media.set(book.uri, work(book.uri, ['MANGA']))
  source.media.set('anilist:99', work('anilist:99', ['MANGA']))
  show(['MANGA', 'WEBTOONS'])
  expect(source.asked.size).toBe(8)
  expect(calendar.settled).toBe(true)
  act(() => calendar.more!())
  expect(source.asked.size).toBe(16)
  act(() => calendar.more!())
  expect(source.asked.size).toBe(21)
  expect(calendar.more).toBeUndefined()
  show(['ANIME'])
  source.asked.clear()
  show(['MANGA', 'WEBTOONS'])
  expect(source.asked.size).toBe(8)
})

test('a stalled tracker and title cannot leave the widget waiting or erase known releases', () => {
  vi.useFakeTimers()
  source.videos = [row('tvmaze:1', 'TV'), row('tvmaze:2', 'TV'), row('tvmaze:3', 'TV')]
  source.state = 'LOADING'
  source.media.set('tvmaze:1', { ...work('tvmaze:1', ['SERIES'], [episode(1, '2026-03-08')]), settled: false })
  source.media.set('tvmaze:3', null)
  show(['SERIES'])
  expect(source.asked.size).toBe(0)
  act(() => { vi.advanceTimersByTime(5_000) })
  expect(source.asked.size).toBe(2)
  expect(calendar.settled).toBe(false)
  act(() => { vi.advanceTimersByTime(12_000) })
  expect(calendar).toMatchObject({ settled: true, incomplete: true })
  expect(source.asked.size).toBe(3)
  expect(calendar.releases.map(item => item.episode)).toEqual([1])
})

test('a tracker can leave the book format unknown until a catalogue identifies a webtoon', () => {
  const uri = 'anilist:99'
  source.books = [row(uri, '')]
  source.media.set(uri, { ...work(uri, ['MANGA'], [
    chapter('one', 1, edition('webtoon', 'en', '2026-03-08')),
  ]), type: 'MANGA', countryOfOrigin: 'KR' })
  show(['WEBTOONS'])
  expect(calendar.releases.map(release => release.title)).toEqual([uri])
  show(['MANGA'])
  expect(calendar.releases).toEqual([])
})

test('a list still read after the wait says so, and a list not read is named once across books and videos', () => {
  vi.useFakeTimers()
  source.books = [row('anilist:1', 'MANGA')]
  source.videos = [row('tvmaze:2', 'TV')]
  source.state = 'LOADING'
  show(['MANGA', 'SERIES'])
  expect(calendar).toMatchObject({ settled: false, waiting: false, unread: [] })
  act(() => { vi.advanceTimersByTime(5_000) })
  expect(calendar, 'read on with what came').toMatchObject({ waiting: true, unread: [] })
  for (const state of ['ERROR', 'PAUSED']) {
    source.state = state
    show(['MANGA', 'SERIES'])
    expect(calendar, state).toMatchObject({ waiting: false, unread: ['AniList'] })
  }
  source.state = 'SIGNED_OUT'
  show(['MANGA', 'SERIES'])
  expect(calendar).toMatchObject({ waiting: false, unread: [] })
})

test('the Trackers page reads the lists the calendar already reads: the watched lists for anime, the reading lists for manga or webtoons alone, the watched lists with series or films', async () => {
  const { useTrackerLists } = await import('../../src/widget-calendar/tracker-lists')
  const { booksAlone } = await import('../../src/widget-calendar/trackers-data')
  for (const categories of [['ANIME'], ['MANGA'], ['WEBTOONS', 'MANGA'], ['SERIES'], ['MOVIE', 'MANGA'], ['ANIME', 'MANGA']] as const) {
    // the calendar's lists, as useReleases reads them: Anime's through useListedStore, the rest through useListedReleases
    const Calendar = () => {
      useListedStore(!(categories as readonly string[]).includes('ANIME'))
      return null
    }
    show(categories)
    const calendar = mount(<Calendar/>)
    const read = [...source.keys]
    source.keys.clear()
    const Page = () => {
      useTrackerLists(booksAlone(categories))
      return null
    }
    const page = mount(<Page/>)
    const named = categories.join(' ')
    expect(read.length, named).toBeGreaterThan(0)
    expect(read, `${named}: no list of its own`).toEqual(expect.arrayContaining([...source.keys]))
    unmount(page)
    unmount(calendar)
    source.keys.clear()
  }
})
