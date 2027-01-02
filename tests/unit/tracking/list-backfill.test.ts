import { expect, test } from 'vite-plus/test'

import type { ListEntry, ListItem, Medium, Tracker } from '../../../src/generated/schema/types.generated'
import type { CatalogLookup } from '../../../src/tracking/identity'

import { identify } from '../../../src/tracking/identity'
import { openJournal } from '../../../src/tracking/journal'
import { listBackfill } from '../../../src/tracking/list-backfill'
import { ownList } from '../../../src/tracking/lists'
import { memoryStore } from './memory-store'

const catalog: CatalogLookup = { lookup: (origin, id) => [
  { anilist: 1, mal: 2, kitsu: 3, anidb: 4 },
  { anilist: 5, mal: 6, kitsu: 7, anidb: 8 },
].find(row => row[origin] === id) }

const tracker = (id: string): Tracker => ({ id, name: id, signedIn: true, account: 'private-account', canWrite: true, scoreScale: 'POINT_10' })
const list = (id: string, items: ListItem[], medium: Medium = 'VIDEO') =>
  ownList(tracker(id), 'LISTED', items, medium).viewerLists.lists[0]!
const item = (mediaUri: string, entry: Partial<ListEntry> = {}, fields: Partial<ListItem> = {}): ListItem =>
  ({ entry: { _id: 'private-entry-id', tracker: mediaUri.split(':')[0]!, mediaUri, ...entry }, ...fields })

test('imports only the list fields and public snapshot, with the wire score and source timestamp', () => {
  const video = item('mal:2', {
    title: ' A show ', cover: 'https://cdn.myanimelist.net/r/192x272/images/anime/4/19644.jpg?s=private',
    status: 'REWATCHING', progress: 0, score: 80, rewatchCount: 2, updatedAt: '2026-12-20T10:15:00.345Z',
    startedAt: { year: 2024, month: 2, day: 29 }, completedAt: { year: 2025 },
    url: 'https://example.org/private', activityAt: '2026-12-19T00:00:00Z',
  }, { type: 'TV', episodeCount: 26 })
  const imported = listBackfill([list('mal', [video])], 'VIDEO', catalog)
  expect(imported).toEqual([{
    identity: { kind: 'catalogue', ids: ['anidb:4', 'anilist:1', 'kitsu:3', 'mal:2'], keys: [], medium: 'VIDEO' },
    values: {
      title: 'A show', status: 'REWATCHING', progress: 0, score: 80, rewatchCount: 2, type: 'TV', episodeCount: 26,
      startedAt: { year: 2024, month: 2, day: 29 }, completedAt: { year: 2025 },
      cover: 'https://cdn.myanimelist.net/images/anime/4/19644l.webp',
    },
    updatedAt: Date.parse('2026-12-20T10:15:00.345Z'),
  }])
  expect(JSON.stringify(imported)).not.toContain('private')
})

test('book aliases and volumes stay with the book and never pick up an anime id with the same number', () => {
  const manga = item('anilist:1', { status: 'WATCHING', progress: 19, progressVolumes: 2, episodeCount: 77 }, {
    type: 'MANGA', ids: ['anilist:1', 'malmanga:2'], countryOfOrigin: 'KR', volumeCount: 7,
  })
  const books = list('anilist', [manga], 'BOOK')
  expect(listBackfill([books], 'BOOK', catalog)).toEqual([{
    identity: { kind: 'catalogue', ids: ['anilist:1', 'malmanga:2'], keys: ['malmanga:2'], medium: 'BOOK' },
    values: { status: 'WATCHING', progress: 19, episodeCount: 77, progressVolumes: 2, bookType: 'MANGA', countryOfOrigin: 'KR', volumeCount: 7 },
  }])
  expect(listBackfill([books], 'VIDEO', catalog)).toEqual([])
  expect(listBackfill([list('anilist', [
    { ...manga, type: 'MOVIE' }, { ...manga, ids: ['anilist:5'] }, { ...manga, ids: ['mal:2'] },
    { ...manga, ids: ['anilist:1', 'malmanga:2', 'malmanga:3'] },
    item('anilist:1', { progress: 19 }),
  ], 'BOOK')], 'BOOK', catalog)).toEqual([])
  expect(listBackfill([list('mal', [item('malmanga:2', { tracker: 'mal', progress: 9 })], 'BOOK')], 'BOOK'))
    .toMatchObject([{ identity: { ids: ['malmanga:2'] }, values: { progress: 9 } }])
})

test('unusable lists and malformed or conflicting answers cannot create entries or prevent the valid ones', () => {
  const valid = item('anilist:1', { progress: 3 })
  const source = list('anilist', [valid])
  const invalid = [
    { ...source, tracker: { ...source.tracker, signedIn: false } },
    ...(['LOADING', 'NOT_LISTED', 'NO_ID', 'SIGNED_OUT', 'ERROR', 'PAUSED', 'AMBIGUOUS'] as const).map(state => ({ ...source, state })),
    list('stub', [item('anilist:1', { tracker: 'stub', progress: 19 })]),
    list('anilist', [
      item('anilist:1', { tracker: 'stub', progress: 21 }),
      item('anilist:1', { score: 0, title: 'Display only' }),
      item('anilist:1', { score: 101 }), item('anilist:1', { progress: -1 }),
      item('anilist:1', { progress: 1.5 }), item('anilist:1', { rewatchCount: -2 }),
      item('anilist:1', { updatedAt: 'not a date', progress: 7 }),
      item('anilist:1', { progress: 7, episodeCount: 10 }, { episodeCount: 12 }),
      item('anilist:1', { startedAt: { year: 2025, month: 2, day: 29 } }),
      item('anilist:1', { progress: 2 }, { type: 'MANGA' }),
      ...['', 'anilist:0', 'anilist:5,mal:2', 'ag:(anilist:5,mal:2)', 'mal:2', 'anilist:9007199254740993', 'https://private']
        .map(uri => item(uri, { tracker: 'anilist', progress: 3 })),
    ]),
  ]
  expect(listBackfill([...invalid, source], 'VIDEO', catalog)).toEqual([{ identity: identify('anilist:1', catalog, 'VIDEO'), values: { progress: 3 } }])
})

test('Trakt seasons and films, Simkl shows and Crunchyroll progress keep their own keys', () => {
  const trakt = list('trakt', [
    item('tmdb:123-s2', { tracker: 'trakt', progress: 2, score: 90 }, { type: 'TV' }),
    item('omdb:tt9486228', { tracker: 'trakt', status: 'COMPLETED', episodeCount: 1 }, { type: 'MOVIE' }),
    item('trakt:series-slug', { status: 'PLANNING' }, { type: 'TV' }),
  ])
  const simkl = list('simkl', [item('simkl:321', { status: 'PAUSED', progress: 5, cover: 'https://simkl.in/posters/1.jpg' }, { type: 'TV' })])
  const cr = list('cr', [item('cr:SERIES-S2', { status: 'PLANNING', score: 100, progress: 2 })])
  cr.tracker.statuses = ['PLANNING']
  expect(listBackfill([trakt, simkl, cr], 'VIDEO')).toEqual([
    { identity: identify('tmdb:123-s2', undefined, 'VIDEO'), values: { type: 'TV', progress: 2, score: 90 } },
    { identity: identify('omdb:tt9486228', undefined, 'VIDEO'), values: { type: 'MOVIE', status: 'COMPLETED', episodeCount: 1 } },
    { identity: identify('trakt:series-slug', undefined, 'VIDEO'), values: { type: 'TV', status: 'PLANNING' } },
    { identity: identify('simkl:321', undefined, 'VIDEO'), values: { type: 'TV', status: 'PAUSED', progress: 5, cover: 'https://simkl.in/posters/1.jpg' } },
    { identity: identify('cr:SERIES-S2', undefined, 'VIDEO'), values: { progress: 2 } },
  ])
  expect(listBackfill([trakt, simkl, cr], 'BOOK')).toEqual([])
})

test('Trakt seasons that fall back to one show address cannot overwrite each other', () => {
  const season = (n: number) => item('trakt:one-show', { _id: 'private-season-' + n, progress: n }, { type: 'TV' })
  const movie = item('tmdb:movie-7', { tracker: 'trakt', status: 'PLANNING' }, { type: 'MOVIE' })
  const rows = listBackfill([list('trakt', [season(1), movie, season(2)])], 'VIDEO')
  expect(rows).toMatchObject([{ identity: { keys: ['tmdb:movie-7'] }, values: { status: 'PLANNING' } }])
})

test('a later Trakt rating updates the score without moving playback back to the last Trakt episode', async () => {
  const journal = await openJournal(memoryStore(), { now: () => 2000, uuid: () => 'first' })
  const identity = identify('tmdb:123-s2') as Extract<ReturnType<typeof identify>, { kind: 'keys' }>
  await journal.save(identity, { progress: 8, score: 50 })
  const remote = list('trakt', [item('tmdb:123-s2', {
    tracker: 'trakt', progress: 4, score: 90, updatedAt: new Date(500).toISOString(),
  }, { type: 'TV', scoreUpdatedAt: new Date(2001).toISOString() })])
  await journal.importList(journal.device, listBackfill([remote], 'VIDEO'))
  expect(journal.find(identity)).toMatchObject({ values: { progress: 8, score: 90 } })
})

test('prefers the public poster and uses the original thumbnail if only that is valid', () => {
  const poster = 'https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx1.jpg'
  const cover = 'https://s4.anilist.co/file/anilistcdn/media/anime/cover/medium/bx1.jpg'
  const art = (poster: string) => listBackfill([list('anilist', [item('anilist:1', { progress: 3, cover }, { poster })])], 'VIDEO')[0]?.values.cover
  expect(art(poster)).toBe(poster)
  expect(art('https://private.example/secret.jpg')).toBe(cover)
})

test('signed, private or placeholder images and provider URLs never enter a snapshot', () => {
  for (const cover of ['data:image/png,secret', 'http://localhost/private', 'https://s4.anilist.co.evil/1.jpg',
    'https://person@s4.anilist.co/file/anilistcdn/media/anime/cover/medium/b1.jpg',
    'https://s4.anilist.co/file/anilistcdn/media/anime/cover/medium/default.jpg',
    'https://s4.anilist.co/file/anilistcdn/media/anime/cover/medium/b1.jpg?token=secret']) {
    const [row] = listBackfill([list('anilist', [item('anilist:1', { status: 'WATCHING', title: 'file:///private', cover })])], 'VIDEO')
    expect(row?.values).toEqual({ status: 'WATCHING' })
  }
})

test('the journal resolves newer edits, incompatible counts and undated gaps without creating history', async () => {
  const journal = await openJournal(memoryStore(), { now: () => 9000, uuid: () => 'first' })
  const identity = identify('anilist:1', catalog, 'VIDEO')
  const rows = listBackfill([
    list('mal', [item('mal:2', { status: 'WATCHING', progress: 20, score: 10, episodeCount: 24, updatedAt: new Date(2000).toISOString() })]),
    list('anilist', [item('anilist:1', { status: 'PAUSED', progress: 5, episodeCount: 12, updatedAt: new Date(5000).toISOString() })]),
    list('mal', [item('mal:2', { title: 'A show', progress: 6 })]),
  ], 'VIDEO', catalog)
  expect(await journal.importList(journal.device, rows)).toBe(1)
  expect(journal.find(identity)).toMatchObject({ state: 'LISTED', updatedAt: 5000, values: { status: 'PAUSED', progress: 5, title: 'A show' } })
  expect(journal.entries()[0]!.fields.score).toBeUndefined()
  expect(journal.entries()[0]!.fields.title?.stamp.at).toBe(0)
  expect(await journal.importList(journal.device, rows)).toBe(0)
  expect(journal.history()).toEqual([])
})
