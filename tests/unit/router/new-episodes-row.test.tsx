// FIRST: ../components/dom installs the document @emotion/react reads at module scope.
import { mount, unmount, withIntl } from '../components/dom'

import { afterEach, expect, test, vi } from 'vite-plus/test'
import { render } from 'preact'
import { act } from 'preact/test-utils'
import { Router } from 'wouter'
import { memoryLocation } from 'wouter/memory-location'

// HOR-1074 (new episodes of shows being watched): home's row over the joined lists, with urql faked as the lists
// and stub's merged data for each work it asks about. HOR-1114 (the row's heading and its own page): the page.

const urql = vi.hoisted(() => ({
  lists: undefined as unknown,
  error: undefined as unknown,
  media: {} as Record<string, unknown>,
  asked: [] as string[],
}))
type Field = { name?: { value: string }, selectionSet: { selections: Field[] } }
vi.mock('urql', () => ({
  useSubscription: ({ query, variables }: { query: { definitions: Field[] }, variables?: { input: { uri: string } } }) => {
    const operation = query.definitions[0]!
    if (operation.name?.value === 'ViewerLists') return [{ data: urql.lists, error: urql.error }]
    const uri = variables!.input.uri
    if (!urql.asked.includes(uri)) urql.asked.push(uri)
    // a field the query does not ask for never reaches the page, so a fixture naming one would answer what the worker does not
    const fields = operation.selectionSet.selections[0]!.selectionSet.selections.map(field => field.name?.value)
    const unasked = Object.keys(urql.media[uri] ?? {}).filter(key => !fields.includes(key))
    if (unasked.length) throw new Error(`the store ask does not select ${unasked.join(', ')}`)
    return [{ data: urql.media[uri] ? { media: urql.media[uri] } : undefined }]
  },
}))

vi.mock('lucide-react', () => ({ Bell: () => null, ChevronLeft: () => null, ChevronRight: () => null }))
// listens on the window, which node's globalThis is not
vi.mock('../../../src/components/draggable', () => ({ default: ({ children }: { children: unknown }) => children }))
// every column drawn, as tests/unit/router/media-section.test.tsx draws them
vi.mock('react-window', async () => {
  const { h } = await import('preact')
  return {
    useGridCallbackRef: () => [null, () => {}],
    Grid: ({ cellComponent, cellProps, columnCount }: { cellComponent: (props: object) => null, cellProps: object, columnCount: number }) =>
      h('div', null, Array.from({ length: columnCount }, (_, columnIndex) =>
        h(cellComponent, { ...cellProps, key: `0-${columnIndex}`, columnIndex, rowIndex: 0, style: {} }))),
  }
})

const { MediaCategory } = await import('../../../src/generated/graphql')
const { useListedStore } = await import('../../../src/router/home/listed-store')
const { EpisodeOffer } = await import('../../../src/router/home/episode-notifications')
const { default: NewEpisodes } = await import('../../../src/router/home/new-episodes-row')
const { default: NewEpisodesPage } = await import('../../../src/router/continue')
const { MOST } = await import('../../../src/router/home/new-episodes')

const DAY = 86_400_000
const ago = (ms: number) => new Date(Date.now() - ms).toISOString()
const row = (uri: string, title: string, mediaStatus: string | null, progress: number, updatedAt: string, episodeCount: number | null = 12) => ({
  _id: `row:${uri}`,
  uri,
  episodeCount,
  mediaStatus,
  type: 'TV',
  nextAiringEpisode: null,
  disagreements: [],
  answers: [],
  summary: { _id: `summary:${uri}`, status: 'WATCHING', progress, score: null, episodeCount, updatedAt, title, cover: null },
})

const hosts: HTMLElement[] = []
afterEach(() => {
  while (hosts.length) unmount(hosts.pop()!)
  urql.media = {}
  urql.asked.length = 0
  urql.error = undefined
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const show = (rows: unknown[] | undefined, page = false) => {
  urql.lists = rows && { viewerLists: { _id: 'viewerLists', lists: [], rows } }
  const location = memoryLocation({ path: '/' })
  const host = mount(withIntl(<Router hook={location.hook} searchHook={location.searchHook}>{page ? <NewEpisodesPage/> : <NewEpisodes/>}</Router>))
  hosts.push(host)
  return host
}

const posters = (host: HTMLElement) => [...host.querySelectorAll('a.card:not(.link), .category-item')]

test('Notify me stays reachable for a caught-up viewer, and no empty row remains after the choice', () => {
  const request = vi.fn()
  const location = memoryLocation({ path: '/' })
  const showOffer = (work: unknown, grant = false) => {
    urql.lists = { viewerLists: { lists: [], rows: [work] } }
    const host = mount(withIntl(
      <Router hook={location.hook}>
        <EpisodeOffer.Provider value={grant ? undefined : { request, busy: false }}>
          <NewEpisodes/>
        </EpisodeOffer.Provider>
      </Router>,
    ))
    hosts.push(host)
    return host
  }
  const current = {
    ...row('anilist:1', 'Series', 'RELEASING', 7, ago(DAY)),
    nextAiringEpisode: { episodeNumber: 8, airingAt: ago(-DAY) },
  }
  const caughtUp = showOffer(current)
  expect(caughtUp.querySelector('h2')?.textContent).toBe('New episodes')
  expect(posters(caughtUp)).toHaveLength(0)
  const action = caughtUp.querySelector('button')!
  expect(action.textContent).toBe('Notify me')
  action.click()
  expect(request).toHaveBeenCalledOnce()
  expect(showOffer(current, true).querySelector('[data-continue-watching]')).toBeNull()
  const behind = showOffer({ ...current, summary: { ...current.summary, progress: 4 } })
  expect(behind.querySelector('h2 a')?.textContent).toBe('Continue watching')
  expect(behind.querySelector('h2 a button')).toBeNull()
  expect(behind.querySelector('button')?.textContent).toBe('Notify me')
  expect(showOffer({ ...current, type: 'MOVIE' }).querySelector('button')).toBeNull()
})
const cards = (host: HTMLElement) => posters(host).map(card => [card.getAttribute('href') ?? card.querySelector('a.link')?.getAttribute('href'), card.querySelector('.title')?.textContent, card.querySelector('.facts')?.textContent])
const tags = (host: HTMLElement) => posters(host).map(card => [card.querySelector('.title')?.textContent, card.querySelector('.kind-tag')?.textContent])

test('is not drawn while nothing is new', () => {
  const host = show([row('mal:1', 'Cowboy Bebop', 'FINISHED', 12, ago(DAY))])
  expect(host.innerHTML).toBe('')
})

test("asks stub's merged data only about the show airing with no schedule, and draws each new episode as a card", () => {
  urql.media['mal:21'] = { _id: 'm', uri: 'mal:21', status: 'RELEASING', episodeCount: null, nextAiringEpisode: null, episodes: [
    { _id: 'e1', episodeNumber: 1100, releaseDate: ago(8 * DAY), handles: [] },
    { _id: 'e2', episodeNumber: 1101, releaseDate: ago(DAY), handles: [] },
  ] }
  const host = show([
    row('mal:21', 'One Piece', 'RELEASING', 1099, ago(200 * DAY), null),
    row('mal:48', '.hack//Sign', 'FINISHED', 20, ago(2 * DAY), 26),
  ])
  act(() => {})

  expect(urql.asked).toEqual(['mal:21'])
  const heading = host.querySelector('section > h2.title > a')
  expect([heading?.textContent, heading?.getAttribute('href')], 'its heading opens its own page, as the season row\'s opens its search').toEqual(['Continue watching', '/continue'])
  expect(cards(host)).toEqual([
    ['/media/mal:21/one-piece', 'One Piece', 'Episode 11002 new'],
    ['/media/mal:48/hack-sign', '.hack//Sign', 'Episode 216 new'],
  ])
})

// 25 shows that ended, each changed a minute after the next and watched to episode 3 of 12
const many = Array.from({ length: 25 }, (_, n) => row(`mal:${n}`, `Show ${n}`, 'FINISHED', 3, ago(n * 60_000)))

test('Continue watching uses the catalogue poster and keeps the episode details and title link', () => {
  vi.stubGlobal('Image', class {})
  const cover = 'https://images.example/cover.jpg'
  const home = show([{ ...many[0], summary: { ...many[0]!.summary, cover } }])
  const card = home.querySelector<HTMLElement>('.category-item')!
  expect(card).not.toBeNull()
  expect(card.style.backgroundImage).toContain(cover)
  expect([card.style.width, card.style.height]).toEqual(['250px', '350px'])
  expect(card.querySelector('.information .title-text')?.getAttribute('href')).toBe('/media/mal:0/show-0')
  expect(card.querySelector('.information .facts')?.textContent).toBe('Episode 49 new')
  expect(show(many, true).querySelector<HTMLElement>('a.card')!.style.height).toBeFalsy()
})

test(`the row holds the newest ${MOST}, and its page every one, in the same order and the same cards`, () => {
  const onRow = cards(show(many))
  const onPage = cards(show(many, true))
  expect(onRow).toHaveLength(MOST)
  expect(onPage).toHaveLength(25)
  expect(onPage.slice(0, MOST)).toEqual(onRow)
  expect(onPage[24]).toEqual(['/media/mal:24/show-24', 'Show 24', 'Episode 49 new'])
})

test('the page says there is none once the lists answer with nothing new, and nothing while they are read', () => {
  expect(show(undefined, true).querySelector('.status'), 'the lists not answered yet').toBeNull()
  for (const rows of [[], [row('mal:1', 'Cowboy Bebop', 'FINISHED', 12, ago(DAY))]]) {
    const host = show(rows, true)
    expect(host.querySelector('h1.heading')?.textContent).toBe('Continue watching')
    expect(host.querySelector('.status')?.textContent).toBe('No new episodes')
    expect(cards(host)).toEqual([])
  }
})

test('on the device\'s own list, which names no status or schedule, the page waits until stub\'s merged data has settled', () => {
  const location = memoryLocation({ path: '/continue' })
  const tree = () => withIntl(<Router hook={location.hook}><NewEpisodesPage/></Router>)
  const again = () => act(() => { render(tree(), host) })
  const media = (settled: boolean, out: number[]) => ({
    _id: 'm', uri: 'stub:7', status: 'RELEASING', settled, episodeCount: 12, nextAiringEpisode: null,
    episodes: out.map(number => ({ _id: `e${number}`, episodeNumber: number, releaseDate: ago(DAY), handles: [] })),
  })
  urql.lists = { viewerLists: { _id: 'viewerLists', lists: [], rows: [row('stub:7', 'Frieren', null, 1, ago(DAY))] } }
  const host = mount(tree())
  hosts.push(host)
  const status = () => host.querySelector('.status')?.textContent ?? null

  expect([urql.asked, status()], 'not answered yet').toEqual([['stub:7'], null])
  urql.media['stub:7'] = media(false, [1])
  again()
  expect(status(), 'answered before every source has, with nothing new so far').toBeNull()
  urql.media['stub:7'] = media(true, [1])
  again()
  expect(status(), 'settled with nothing new').toBe('No new episodes')
  urql.media['stub:7'] = media(false, [1])
  again()
  expect(status(), 'a source joining later does not take the line away again').toBe('No new episodes')
  urql.media['stub:7'] = media(false, [1, 2])
  again()
  expect([status(), cards(host)]).toEqual([null, [['/media/stub:7/frieren', 'Frieren', 'Episode 21 new']]])
})

// AniList's and MyAnimeList's lists name a format, a device's own does not
test('a card tags the format its list names, on the row and on its page, and a format nothing names not at all', () => {
  const typed = (uri: string, title: string, type: string | null) => ({ ...row(uri, title, 'FINISHED', 1, ago(DAY)), type })
  const rows = [typed('mal:199', 'Spirited Away', 'MOVIE'), typed('mal:1', 'Cowboy Bebop', 'TV'), typed('mal:2', 'Dandadan', 'ONA'), typed('mal:3', 'A Music Video', null)]
  const shown = { 'Spirited Away': 'Movie', 'Cowboy Bebop': 'Series', Dandadan: 'Series', 'A Music Video': undefined }
  expect(Object.fromEntries(tags(show(rows)))).toStrictEqual(shown)
  expect(Object.fromEntries(tags(show(rows, true)))).toStrictEqual(shown)
})

test('a card on the device\'s own list, which names no format, tags what stub\'s merged data names', () => {
  const answer = (uri: string, fields: object) => ({
    _id: uri, uri, status: 'FINISHED', settled: true, episodeCount: 12, nextAiringEpisode: null,
    episodes: [{ _id: `e:${uri}`, episodeNumber: 2, releaseDate: ago(DAY), handles: [] }], ...fields,
  })
  urql.media = {
    'stub:1': answer('stub:1', { type: 'MOVIE', categories: ['ANIME', 'MOVIE'], handles: [] }),
    'stub:2': answer('stub:2', { type: 'TV', categories: ['ANIME', 'SERIES'], handles: [] }),
    'stub:3': answer('stub:3', { type: null, categories: ['ANIME', 'SERIES'], handles: [{ node: { _id: 'jw:3', origin: 'jw' } }] }),
    'stub:4': answer('stub:4', { type: null, categories: ['ANIME', 'SERIES'], handles: [] }),
  }
  const device = (uri: string, title: string) => ({ ...row(uri, title, null, 0, ago(DAY)), type: null })
  const host = show([device('stub:1', 'Your Name'), device('stub:2', 'Frieren'), device('stub:3', 'One Piece'), device('stub:4', 'Unknown')])
  act(() => {})
  expect(Object.fromEntries(tags(host))).toStrictEqual({ 'Your Name': 'Movie', Frieren: 'Series', 'One Piece': 'Series', Unknown: undefined })
})


const seed = async (at: number, film = false) => {
  const CONTINUE_WATCHING_KEY = 'stub.player.continue'
  const { WATCH_POSITIONS_KEY } = await import('../../../src/utils/watch-positions')
  const video = {
    title: 'Interrupted', cover: 'https://covers.test/pic.jpg', episode: film ? 1 : 3,
    episodeUri: 'ag:(nf:7,kitsu:42)', source: 'nf:7', categories: film ? ['MOVIE'] : ['ANIME', 'SERIES'],
    episodeCount: film ? 1 : 12,
  }
  const saved = new Map([
    [CONTINUE_WATCHING_KEY, JSON.stringify([{ uri: 'ag:(anilist:7,mal:99)', at, video }])],
    [WATCH_POSITIONS_KEY, JSON.stringify([['nf:7', 630, 1000, at]])],
  ])
  vi.stubGlobal('Image', class {})
  const write = vi.fn()
  vi.stubGlobal('localStorage', { getItem: (key: string) => saved.get(key) ?? null, setItem: write })
  return { write, saved, WATCH_POSITIONS_KEY }
}

const bar = (host: HTMLElement) => host.querySelector<HTMLElement>('.card [role="progressbar"]')

test('an unlisted card opens its saved episode on both surfaces and makes no tracker or catalogue request', async () => {
  const { write } = await seed(Date.now() - DAY)
  const listed = row('mal:2', 'From a tracker', 'FINISHED', 5, ago(3 * DAY))
  for (const page of [false, true]) {
    const host = show([listed], page)
    expect(cards(host)).toEqual([
      ['/watch/ag:(anilist:7,mal:99)/ag:(nf:7,kitsu:42)', 'Interrupted', 'Episode 3'],
      ['/media/mal:2/from-a-tracker', 'From a tracker', 'Episode 67 new'],
    ])
    expect(bar(host)?.style.width).toBe('63%')
    expect(bar(host)?.getAttribute('aria-valuenow')).toBe('63')
    expect(host.querySelectorAll('.card .bar')).toHaveLength(1)
  }
  expect(urql.asked).toEqual([])
  expect(write).not.toHaveBeenCalled()
})

test('a listed work gets a bar only on its next episode, with no duplicate after the tracker answers', async () => {
  await seed(Date.now() - DAY)
  expect(cards(show(undefined, true))).toEqual([])
  const listed = row('mal:99', 'Listed', 'FINISHED', 2, ago(4 * DAY))
  const host = show([listed])
  expect(cards(host)).toEqual([['/media/mal:99/listed', 'Listed', 'Episode 310 new']])
  expect(bar(host)?.style.width).toBe('63%')
  expect(bar(show([row('mal:99', 'Later', 'FINISHED', 3, ago(DAY))]))).toBeNull()
  expect(bar(show([row('mal:99', 'Split', 'FINISHED', 2, ago(DAY), 24)]))).toBeNull()
  for (const status of ['PAUSED', 'DROPPED', 'PLANNING', 'COMPLETED']) {
    expect(cards(show([{ ...listed, summary: { ...listed.summary, status } }]))).toEqual([])
  }
})

test('a finished alternate source and an absent resume point both suppress an unlisted card', async () => {
  const at = Date.now() - DAY
  const { saved, WATCH_POSITIONS_KEY } = await seed(at)
  expect(cards(show([]))).toHaveLength(1)
  saved.set(WATCH_POSITIONS_KEY, JSON.stringify([['nf:7', 630, 1000, at], ['kitsu:42', at + 5]]))
  expect(cards(show([]))).toEqual([])
  saved.delete(WATCH_POSITIONS_KEY)
  expect(cards(show([]))).toEqual([])
})

test('a film appears without an episode count and expires at one calendar month without changing storage', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  const { write } = await seed(Date.parse('2028-01-31T16:25:00Z'), true)
  vi.setSystemTime(Date.parse('2028-02-29T16:24:59Z'))
  const current = show([])
  expect(cards(current)[0]?.slice(1)).toEqual(['Interrupted', 'Continue'])
  expect(bar(current)?.style.width).toBe('63%')
  vi.setSystemTime(Date.parse('2028-02-29T16:25:00Z'))
  expect(cards(show([]))).toEqual([])
  expect(cards(show([], true))).toEqual([])
  expect(write).not.toHaveBeenCalled()
})

test('Home keeps Continue watching within the selected category', () => {
  urql.lists = { viewerLists: { lists: [], rows: [
    row('mal:1', 'Cowboy Bebop', 'FINISHED', 1, ago(DAY)),
    row('tvmaze:82', 'Live series', 'FINISHED', 2, ago(DAY)),
  ] } }
  const host = mount(withIntl(<Router hook={memoryLocation({ path: '/' }).hook}><NewEpisodes category={MediaCategory.Anime}/></Router>))
  hosts.push(host)
  expect(cards(host).map(card => card[1])).toEqual(['Cowboy Bebop'])
})

test('the listed store hands each list\'s state, the lists\' error and whether an asked work is still read, as reading always did', () => {
  let store: ReturnType<typeof useListedStore> | undefined
  const Read = () => {
    store = useListedStore()
    return <>{store.asks}</>
  }
  const lists = [
    { _id: 'list:anilist', state: 'ERROR', tracker: { id: 'anilist', name: 'AniList' } },
    { _id: 'list:stub', state: 'LOADING', tracker: { id: 'stub', name: 'Stub' } },
  ]
  urql.lists = { viewerLists: { _id: 'viewerLists', lists, rows: [row('stub:7', 'Frieren', null, 1, ago(DAY))] } }
  hosts.push(mount(withIntl(<Read/>)))
  expect(store).toMatchObject({ lists, error: undefined, asking: true, reading: true })
  urql.lists = undefined
  urql.error = new Error('the worker went away')
  hosts.push(mount(withIntl(<Read/>)))
  expect(store).toMatchObject({ lists: undefined, error: urql.error, asking: false, reading: true })
})
