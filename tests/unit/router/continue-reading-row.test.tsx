// FIRST: ../components/dom installs the document @emotion/react reads at module scope.
import { mount, unmount, withIntl } from '../components/dom'

import { afterEach, expect, test, vi } from 'vite-plus/test'
import { Router } from 'wouter'
import { memoryLocation } from 'wouter/memory-location'

// Home's Continue reading over the reading lists, with urql faked as the lists of each medium and a record of every
// subscription the row opens.

const urql = vi.hoisted(() => ({
  lists: {} as Record<string, unknown>,
  asked: [] as string[],
}))
type Operation = { name?: { value: string } }
vi.mock('urql', () => ({
  useSubscription: ({ query, variables }: { query: { definitions: Operation[] }, variables?: { medium?: string } }) => {
    const name = query.definitions[0]!.name?.value
    const medium = variables?.medium ?? 'VIDEO'
    urql.asked.push(`${name} ${medium}`)
    return [{ data: name === 'ViewerLists' ? urql.lists[medium] : undefined }]
  },
}))

vi.mock('lucide-react', () => ({ ChevronLeft: () => null, ChevronRight: () => null }))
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

const { default: ContinueReading } = await import('../../../src/router/home/continue-reading-row')

const DAY = 86_400_000
const ago = (ms: number) => new Date(Date.now() - ms).toISOString()
const book = (uri: string, title: string, status: string, progress: number, updatedAt: string, type: string | null, countryOfOrigin: string | null, episodeCount: number | null = null) => ({
  _id: `row:book:${uri}`,
  uri,
  episodeCount,
  mediaStatus: null,
  type,
  countryOfOrigin,
  volumeCount: null,
  nextAiringEpisode: null,
  disagreements: [],
  answers: [],
  summary: { _id: `summary:book:${uri}`, status, progress, progressVolumes: null, score: null, episodeCount, updatedAt, title, cover: `https://s4.anilist.co/${uri}.jpg` },
})

const hosts: HTMLElement[] = []
afterEach(() => {
  while (hosts.length) unmount(hosts.pop()!)
  urql.lists = {}
  urql.asked.length = 0
})

const show = (books: unknown[] | undefined, lists: { state: string }[] = []) => {
  urql.lists = { BOOK: books && { viewerLists: { _id: 'book:viewerLists', lists, rows: books } } }
  const location = memoryLocation({ path: '/' })
  const host = mount(withIntl(<Router hook={location.hook} searchHook={location.searchHook}><ContinueReading/></Router>))
  hosts.push(host)
  return host
}

const cards = (host: HTMLElement) => [...host.querySelectorAll('.card')].map(card =>
  [card.getAttribute('href'), card.querySelector('.title')?.textContent, card.querySelector('.facts')?.textContent, card.querySelector('.kind-tag')?.textContent])

test('draws every book being read as a card opening its preview, the most recently moved first, each naming its next chapter and its format', () => {
  const host = show([
    book('ag:(anilist:105778)', 'Chainsaw Man', 'WATCHING', 1, ago(3 * DAY), 'MANGA', 'JP'),
    book('ag:(anilist:119257)', 'Omniscient Reader', 'WATCHING', 312, ago(DAY), 'MANGA', 'KR'),
    book('ag:(anilist:136807)', 'Look Back', 'REWATCHING', 0, ago(2 * DAY), 'ONE_SHOT', 'JP', 1),
    book('ag:(anilist:105398)', 'Solo Leveling', 'COMPLETED', 200, ago(0), 'MANGA', 'KR', 200),
    book('ag:(anilist:30013)', 'One Piece', 'PLANNING', 0, ago(0), 'MANGA', 'JP'),
  ])
  const heading = host.querySelector('section.home-row > h2.title')
  expect([heading?.textContent, heading?.querySelector('a')], 'a plain heading: no page lists them all').toEqual(['Continue reading', null])
  expect(cards(host)).toEqual([
    ['/media/ag:(anilist:119257)/omniscient-reader', 'Omniscient Reader', 'Chapter 313', 'Webtoon'],
    ['/media/ag:(anilist:136807)/look-back', 'Look Back', 'Chapter 1', 'One Shot'],
    ['/media/ag:(anilist:105778)/chainsaw-man', 'Chainsaw Man', 'Chapter 2', 'Manga'],
  ])
  expect(host.querySelector('.card .new'), 'no count of new chapters').toBeNull()
  expect(host.querySelector('.card img')?.getAttribute('src'), 'the cover its list names').toBe('https://s4.anilist.co/ag:(anilist:119257).jpg')
})

test('asks the reading lists alone, and nothing of stub\'s merged data, so no reading platform', () => {
  show([book('ag:(anilist:119257)', 'Omniscient Reader', 'WATCHING', 312, ago(DAY), 'MANGA', 'KR')])
  expect(urql.asked.length, 'the control: it asked').toBeGreaterThan(0)
  expect(new Set(urql.asked)).toEqual(new Set(['ViewerLists BOOK']))
})

test('is not drawn while the lists are read, nor once they hold no book being read', () => {
  expect(show(undefined).innerHTML, 'not answered yet').toBe('')
  expect(show([], [{ state: 'LOADING' }]).innerHTML, 'still reading').toBe('')
  expect(show([]).innerHTML, 'no book').toBe('')
  expect(show([
    book('ag:(anilist:105398)', 'Solo Leveling', 'COMPLETED', 200, ago(0), 'MANGA', 'KR', 200),
    book('ag:(anilist:105778)', 'Chainsaw Man', 'WATCHING', 232, ago(0), 'MANGA', 'JP', 232),
  ]).innerHTML, 'none being read, one read to its count').toBe('')
  expect(cards(show([book('ag:(anilist:105778)', 'Chainsaw Man', 'WATCHING', 1, ago(0), 'MANGA', 'JP')])), 'the control').toHaveLength(1)
})
