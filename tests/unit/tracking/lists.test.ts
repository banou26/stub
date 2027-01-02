// HOR-1064 (a My list page): every tracker's whole list joined into one row per work through the
// bundled id table, each row summarised by the title row's own rule.
import { describe, expect, test } from 'vite-plus/test'

import type { ListEntry, ListItem, Tracker, TrackerList } from '../../../src/generated/schema/types.generated'
import type { CatalogLookup } from '../../../src/tracking/identity'

import { joinLists } from '../../../src/tracking/lists'

const ROWS = [
  { mal: 52991, anilist: 154587, kitsu: 46474, anidb: 17617 },
  { mal: 21, anilist: 21, kitsu: 12, anidb: 69 },
]
const catalog: CatalogLookup = { lookup: (origin, id) => ROWS.find(row => row[origin] === id) }

const tracker = (id: string, scoreScale = 'POINT_100'): Tracker =>
  ({ id, name: id, icon: null, color: null, signedIn: true, account: 'viewer', canWrite: true, scoreScale })

const entry = (tracker: string, mediaUri: string, fields: Partial<ListEntry> = {}): ListEntry =>
  ({ _id: `${tracker}:${mediaUri}`, tracker, mediaUri, status: 'WATCHING', progress: 3, score: null, updatedAt: '2026-10-01T00:00:00.000Z', episodeCount: 28, ...fields })

const item = (listed: ListEntry, facts: Partial<ListItem> = {}): ListItem =>
  ({ entry: listed, episodeCount: listed.episodeCount ?? null, mediaStatus: null, type: null, nextAiringEpisode: null, ...facts })

const list = (id: string, items: ListItem[], scale?: string): TrackerList => ({ _id: `list:${id}`, tracker: tracker(id, scale), state: 'LISTED', items })

test('a row prefers full-size AniList art and keeps other matching posters and thumbnails as fallbacks', () => {
  const mal = list('mal', [item(entry('mal', 'mal:52991', { cover: 'mal-thumb' }), { poster: 'mal-large' })])
  const anilist = list('anilist', [item(entry('anilist', 'anilist:154587', { cover: 'al-thumb' }), { poster: 'al-large', studios: ['Madhouse'] })])
  for (const lists of [[mal, anilist], [anilist, mal]]) {
    expect(joinLists(lists, catalog)[0]).toMatchObject({
      covers: ['al-large', 'mal-large', 'al-thumb', 'mal-thumb'], studios: ['Madhouse'],
    })
  }
})

test('a different episode count cannot supply artwork or a studio to the current run', () => {
  const mal = list('mal', [item(entry('mal', 'mal:52991', { cover: 'current' }), { poster: 'current' })])
  const older = entry('anilist', 'anilist:154587', { cover: 'different', episodeCount: 56, updatedAt: '2025-01-01' })
  const anilist = list('anilist', [item(older, { poster: 'different-large', studios: ['Wrong studio'] })])
  const [row] = joinLists([anilist, mal], catalog)
  expect(row?.covers).toEqual(['current'])
  expect(row?.studios?.length ?? 0).toBe(0)
})

test("a MyAnimeList entry and an AniList entry of one work are one row, at AniList's address, with a mark where they differ", () => {
  const rows = joinLists([
    list('anilist', [item(entry('anilist', 'anilist:154587', { progress: 5, updatedAt: '2026-10-20T00:00:00.000Z' }), { mediaStatus: 'RELEASING', type: 'TV', nextAiringEpisode: { episodeNumber: 6, airingAt: '2026-11-01T00:00:00.000Z' } })]),
    list('mal', [item(entry('mal', 'mal:52991', { progress: 4 }), { mediaStatus: 'FINISHED', type: 'ONA' })], 'POINT_10'),
  ], catalog)

  expect(rows).toHaveLength(1)
  expect(rows[0]).toMatchObject({
    _id: 'row:anilist:154587',
    uri: 'anilist:154587',
    summary: { progress: 5, status: 'WATCHING' },
    disagreements: ['PROGRESS'],
    episodeCount: 28,
    mediaStatus: 'RELEASING',
    type: 'TV',
    nextAiringEpisode: { episodeNumber: 6 },
  })
  expect(rows[0]!.answers.map(answer => [answer.tracker.id, answer.state, answer.entry?.progress])).toEqual([['anilist', 'LISTED', 5], ['mal', 'LISTED', 4]])
})

test('an entry the table cannot place stays a row of its own, and so does every work only one tracker lists', () => {
  const rows = joinLists([
    list('anilist', [item(entry('anilist', 'anilist:999'))]),
    list('mal', [item(entry('mal', 'mal:999')), item(entry('mal', 'mal:21'))]),
  ], catalog)

  expect(rows.map(row => row.uri)).toEqual(['anilist:999', 'mal:999', 'anilist:21'])
  expect(rows.map(row => row.answers.length)).toEqual([1, 1, 1])
})

test('without the table, nothing is joined', () => {
  const rows = joinLists([list('anilist', [item(entry('anilist', 'anilist:21'))]), list('mal', [item(entry('mal', 'mal:21'))])])
  expect(rows.map(row => row.uri)).toEqual(['anilist:21', 'mal:21'])
})

test("a row with no tracker counting episodes counts the ones stub's own list last saw", () => {
  const [row] = joinLists([list('stub', [item(entry('stub', 'anilist:21', { episodeCount: null }), { episodeCount: 1155 })])], catalog)
  expect(row).toMatchObject({ episodeCount: 1155, summary: { episodeCount: null } })
})

test('one tracker holding two entries of one work gives its newest', () => {
  const [row, ...rest] = joinLists([list('stub', [
    item(entry('stub', 'mal:21', { progress: 1, updatedAt: '2026-09-01T00:00:00.000Z' })),
    item(entry('stub', 'anilist:21', { progress: 9, updatedAt: '2026-10-01T00:00:00.000Z' })),
  ])], catalog)
  expect(rest).toEqual([])
  expect(row!.answers.map(answer => answer.entry?.progress)).toEqual([9])
})

// Monster: AniList's manga 30001 is MyAnimeList's manga 1, and MyAnimeList's anime 1 is Cowboy Bebop
// (AniList 1), a number it shares. Each tracker names a book by the ids it knows: stub's entry here was
// saved from an address holding the AniList id alone, and MyAnimeList's knows only its own.
describe('the books', () => {
  const MONSTER = 'ag:(anilist:30001,malmanga:1)'
  const book = (tracker: string, mediaUri: string, ids: string[] | null, progress: number) =>
    list(tracker, [item(entry(tracker, mediaUri, { progress, title: 'Monster' }), { ids, type: 'MANGA' })])
  const LISTS = [
    book('anilist', 'anilist:30001', ['anilist:30001', 'malmanga:1'], 12),
    book('mal', 'malmanga:1', null, 12),
    book('stub', 'anilist:30001', ['anilist:30001'], 12),
  ]
  const ORDERS = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]]

  test.each(ORDERS)('are one row whatever the order of the lists (%i, %i, %i), at every id they name', (...order) => {
    const rows = joinLists(order.map(index => LISTS[index]!), catalog, 'BOOK')
    expect(rows.map(row => row.uri)).toEqual([MONSTER])
    expect(rows[0]!._id).toBe(`row:book:${MONSTER}`)
    expect(rows[0]!.answers.map(answer => answer.tracker.id).sort()).toEqual(['anilist', 'mal', 'stub'])
  })

  test('joined through an item naming one id of each of two works, are one row at every id of both', () => {
    const rows = joinLists([
      book('stub', 'anilist:30001', ['anilist:30001', 'malmanga:2'], 12),
      book('mal', 'malmanga:1', ['anilist:99', 'malmanga:1'], 12),
      book('anilist', 'anilist:30001', ['anilist:30001', 'malmanga:1'], 12),
    ], catalog, 'BOOK')
    expect(rows.map(row => row.uri)).toEqual(['ag:(anilist:30001,anilist:99,malmanga:1,malmanga:2)'])
  })

  test('keep a tracker\'s newest entry once its entries are joined', () => {
    const rows = joinLists([list('stub', [
      item(entry('stub', 'malmanga:1', { progress: 9, updatedAt: '2026-10-01T00:00:00.000Z' }), { ids: ['malmanga:1'] }),
      item(entry('stub', 'anilist:30001', { progress: 1, updatedAt: '2026-09-01T00:00:00.000Z' }), { ids: ['anilist:30001'] }),
    ]), LISTS[0]!], catalog, 'BOOK')
    expect(rows.map(row => row.answers.map(answer => [answer.tracker.id, answer.entry?.progress]))).toEqual([[['stub', 9], ['anilist', 12]]])
  })

  test("carry the country the first of their trackers names, a webtoon's, and the largest volume count any names, a light novel's last", () => {
    const [stub, anilist] = [list('stub', [item(entry('stub', 'anilist:119257'), { ids: ['anilist:119257'], type: 'MANGA' })]), list('anilist', [item(entry('anilist', 'anilist:119257'), { ids: ['anilist:119257'], type: 'MANGA', countryOfOrigin: 'KR', volumeCount: 12 })])]
    expect(joinLists([stub, anilist], catalog, 'BOOK').map(row => [row.countryOfOrigin, row.volumeCount])).toEqual([['KR', 12]])
    expect(joinLists([stub], catalog, 'BOOK').map(row => [row.countryOfOrigin, row.volumeCount])).toEqual([[null, null]])
    const older = list('stub', [item(entry('stub', 'anilist:119257'), { ids: ['anilist:119257'], type: 'MANGA', volumeCount: 11 })])
    expect(joinLists([older, anilist], catalog, 'BOOK').map(row => row.volumeCount), 'a count stub kept from an older save').toEqual([12])
  })

  // the owner's answer of 2026-12-09: novels and light novels are out of stub for now, and nothing tracked is deleted
  test('draw no row of a novel, though one of its trackers names no format, and leave its entries on the lists', () => {
    const NOVEL = ['anilist:85470']
    const lists = [
      list('stub', [item(entry('stub', 'anilist:85470', { title: 'Mushoku Tensei' }), { ids: NOVEL })]),
      list('anilist', [item(entry('anilist', 'anilist:85470', { title: 'Mushoku Tensei' }), { ids: NOVEL, type: 'NOVEL' })]),
      ...LISTS,
    ]
    expect(joinLists(lists, catalog, 'BOOK').map(row => row.uri)).toEqual([MONSTER])
    expect(lists.map(({ items }) => items.length), 'every entry, as its tracker holds it').toEqual([1, 1, 1, 1, 1])
  })

  test('are never joined with the anime of the same MyAnimeList number and title, nor that anime with them', () => {
    const anime = [
      list('anilist', [item(entry('anilist', 'anilist:1', { title: 'Monster' }))]),
      list('mal', [item(entry('mal', 'mal:1', { title: 'Monster' }))]),
    ]
    const catalogue: CatalogLookup = { lookup: (origin, id) => [{ mal: 1, anilist: 1, kitsu: 1, anidb: 23 }].find(row => row[origin] === id) }

    expect(joinLists(anime, catalogue).map(row => [row.uri, row.answers.length])).toEqual([['anilist:1', 2]])
    expect(joinLists(LISTS, catalogue, 'BOOK').map(row => [row.uri, row.answers.length])).toEqual([[MONSTER, 3]])
    expect(joinLists([...anime, ...LISTS], catalogue, 'BOOK').map(row => row.uri), 'ids of the two media never meet').toEqual(['ag:(anilist:1)', 'ag:(mal:1)', MONSTER])
  })
})

test('the one Simkl header gives films, anime and whole TV shows their own edit controls', () => {
  const answers = joinLists([list('simkl', [
    item(entry('simkl', 'simkl:40002'), { type: 'ANIME' }),
    item(entry('simkl', 'simkl:60002'), { type: 'MOVIE' }),
    item(entry('simkl', 'simkl:10002'), { type: 'TV' }),
  ])]).map(row => row.answers[0]!)
  const trackerFor = (id: string) => answers.find(answer => answer.entry?.mediaUri === id)?.tracker
  expect(trackerFor('simkl:40002')?.canWriteProgress).toBe(true)
  expect(trackerFor('simkl:40002')?.statuses).toContain('WATCHING')
  expect(trackerFor('simkl:60002')?.statuses).toEqual(['PLANNING', 'COMPLETED', 'DROPPED'])
  expect(trackerFor('simkl:10002')?.canWriteProgress).toBe(false)
})
