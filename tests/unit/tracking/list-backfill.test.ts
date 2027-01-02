import { expect, test } from 'vite-plus/test'

import type { ListEntry, ListItem, Medium, Tracker } from '../../../src/generated/schema/types.generated'
import type { CatalogLookup } from '../../../src/tracking/identity'

import { unchangedForPause } from '../../../src/tracking/auto-pause-guard'
import { identify } from '../../../src/tracking/identity'
import { openJournal } from '../../../src/tracking/journal'
import { listBackfill } from '../../../src/tracking/list-backfill'
import { joinLists, ownList } from '../../../src/tracking/lists'
import { watchedPatches } from '../../../src/tracking/watched'
import { listItemsOf } from '../../../src/sources/stub/tracker-resolvers'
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
const iso = (at: number) => new Date(at).toISOString()
const season = (entry: Partial<ListEntry>, fields: Partial<ListItem> = {}) =>
  listBackfill([list('trakt', [item('tmdb:3-s1', { tracker: 'trakt', ...entry }, fields)])], 'VIDEO')

test('imports only the list fields and public snapshot, with the wire score and source timestamp', () => {
  const video = item('mal:2', {
    title: ' A show ', cover: 'https://cdn.myanimelist.net/r/192x272/images/anime/4/19644.jpg?s=private',
    status: 'REWATCHING', progress: 0, score: 80, rewatchCount: 2, updatedAt: '2026-12-20T10:15:00.345Z',
    startedAt: { year: 2024, month: 2, day: 29 }, completedAt: { year: 2025 },
    url: 'https://example.org/private', activityAt: '2026-12-19T00:00:00Z',
  }, { type: 'TV', episodeCount: 26 })
  const imported = listBackfill([list('mal', [video])], 'VIDEO', catalog)
  expect(imported).toEqual([{
    from: 'mal', scale: 'POINT_10',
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
    from: 'anilist', scale: 'POINT_10',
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
  expect(listBackfill([...invalid, source], 'VIDEO', catalog)).toEqual([{ from: 'anilist', scale: 'POINT_10', identity: identify('anilist:1', catalog, 'VIDEO'), values: { progress: 3 } }])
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
    { from: 'trakt', scale: 'POINT_10', identity: identify('tmdb:123-s2', undefined, 'VIDEO'), values: { type: 'TV', progress: 2, score: 90 } },
    { from: 'trakt', scale: 'POINT_10', identity: identify('omdb:tt9486228', undefined, 'VIDEO'), values: { type: 'MOVIE', status: 'COMPLETED', episodeCount: 1 } },
    { from: 'trakt', scale: 'POINT_10', identity: identify('trakt:series-slug', undefined, 'VIDEO'), values: { type: 'TV', status: 'PLANNING' } },
    { from: 'simkl', scale: 'POINT_10', identity: identify('simkl:321', undefined, 'VIDEO'), values: { type: 'TV', status: 'PAUSED', progress: 5, cover: 'https://simkl.in/posters/1.jpg' } },
    { from: 'cr', scale: 'POINT_10', identity: identify('cr:SERIES-S2', undefined, 'VIDEO'), values: { progress: 2 } },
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

test('a newer list edit cannot lower saved progress, resume a paused title or round a precise score', async () => {
  const journal = await openJournal(memoryStore(), { now: () => 500, uuid: () => 'one' })
  const identity = identify('anilist:1', catalog) as Extract<ReturnType<typeof identify>, { kind: 'catalogue' }>
  await journal.save(identity, { status: 'PAUSED', progress: 9, rewatchCount: 2, score: 85 })
  const copy = (id: string, mediaUri: string, entry: Partial<ListEntry>, at: number) => journal.importList(journal.device,
    listBackfill([list(id, [item(mediaUri, { ...entry, updatedAt: new Date(at).toISOString() })])], 'VIDEO', catalog))
  await copy('mal', 'mal:2', { status: 'WATCHING', progress: 10, score: 80 }, 501)
  expect(journal.find(identity)).toMatchObject({ values: { progress: 10, score: 85, status: 'PAUSED' } })
  await journal.save(identity, { status: 'WATCHING', progress: 11 })
  await copy('mal', 'mal:2', { status: 'WATCHING', progress: 5, score: 70 }, 503)
  expect(journal.find(identity)).toMatchObject({ values: { progress: 11, score: 70, status: 'WATCHING' } })
  await copy('anilist', 'anilist:1', { status: 'PLANNING', progress: 0, rewatchCount: 0 }, 504)
  expect(journal.find(identity)).toMatchObject({ values: { progress: 11, rewatchCount: 2, status: 'WATCHING' } })
})

test('the same tracker can correct a total, but another split of the series cannot replace it', async () => {
  const journal = await openJournal(memoryStore(), { now: () => 1000, uuid: () => 'one' })
  const copy = (id: string, mediaUri: string, progress: number, episodeCount: number, at: number) =>
    journal.importList(journal.device, listBackfill([list(id, [item(mediaUri, {
      status: progress === episodeCount ? 'COMPLETED' : 'WATCHING', progress, episodeCount, updatedAt: new Date(at).toISOString(),
    })])], 'VIDEO', catalog))
  await copy('anilist', 'anilist:1', 10, 12, 100)
  await copy('anilist', 'anilist:1', 13, 13, 200)
  expect(await copy('mal', 'mal:2', 21, 24, 300)).toBe(0)
  expect(journal.find(identify('anilist:1'))).toMatchObject({ values: { progress: 13, episodeCount: 13, status: 'COMPLETED' } })
})

test('undated Simkl updates refresh only Simkl fields without inventing activity or reviving a removal', async () => {
  const store = memoryStore()
  const journal = await openJournal(store, { now: () => 1000, uuid: () => 'one' })
  const remote = await openJournal(memoryStore('tablet'), { now: () => 1000, uuid: () => 'other' })
  const identity = identify('simkl:25') as Extract<ReturnType<typeof identify>, { kind: 'keys' }>
  const copy = (progress: number, score: number) => journal.importList(journal.device, listBackfill([list('simkl', [
    item('simkl:25', { status: progress === 12 ? 'COMPLETED' : 'WATCHING', progress, score, episodeCount: 12 }),
  ])], 'VIDEO'))
  expect(await copy(3, 60)).toBe(1)
  remote.absorb(remote.device, [JSON.parse(store.text()!)])
  expect(await copy(6, 80)).toBe(1)
  expect(await copy(6, 80)).toBe(0)
  remote.absorb(remote.device, [JSON.parse(store.text()!)])
  expect(remote.find(identity)).toMatchObject({ updatedAt: 0, values: { progress: 6, score: 80 } })
  await journal.save(identity, { score: 85 })
  expect(await copy(12, 90)).toBe(1)
  expect(journal.find(identity)).toMatchObject({ values: { status: 'COMPLETED', progress: 12, score: 85 } })
  await journal.remove(identity)
  expect(await copy(12, 90)).toBe(0)
  expect(journal.find(identity).state).toBe('NOT_LISTED')
})

test('a Trakt drop has its own date and does not re-date a play or an undated rating', async () => {
  const journal = await openJournal(memoryStore(), { now: () => 1000, uuid: () => 'one' })
  const copy = (status: 'WATCHING' | 'DROPPED', at?: number) => journal.importList(journal.device,
    listBackfill([list('trakt', [item('tmdb:3-s1', {
      tracker: 'trakt', status, progress: 5, updatedAt: new Date(100).toISOString(), score: 80,
    }, { statusUpdatedAt: at ? new Date(at).toISOString() : null, scoreUpdatedAt: null })])], 'VIDEO'))
  await copy('WATCHING')
  await copy('DROPPED', 200)
  const fields = journal.entries()[0]?.fields
  expect(fields?.progress?.stamp.at).toBe(100)
  expect(fields?.score?.stamp.at).toBe(0)
  expect(fields?.status).toMatchObject({ value: 'DROPPED', stamp: { at: 200 } })
  expect(await copy('WATCHING')).toBe(0)
  expect(listItemsOf(journal, 'VIDEO')[0]?.entry.status).toBe('DROPPED')
})

test.each(['DROPPED', 'REWATCHING'] as const)('a Trakt rating and %s still belong to their original run', async status => {
  let now = 100
  const journal = await openJournal(memoryStore(), { now: () => now, uuid: () => 'season' })
  const identity = identify('tmdb:3-s1') as Extract<ReturnType<typeof identify>, { kind: 'keys' }>
  await journal.save(identity, { status: 'WATCHING', progress: 5, episodeCount: 12, score: 70 })
  now = 1000
  const copy = (episodeCount: number) => journal.importList(journal.device, season({
    status, progress: 6, episodeCount, updatedAt: iso(400), score: 90,
  }, { statusUpdatedAt: iso(300), scoreUpdatedAt: iso(500) }))
  expect(await copy(24)).toBe(0)
  expect(listItemsOf(journal, 'VIDEO')[0]).toMatchObject({
    episodeCount: 12, entry: { status: 'WATCHING', progress: 5, score: 70, updatedAt: iso(100) },
  })
  expect(await copy(12)).toBe(1)
  expect(journal.entries()[0]?.fields).toMatchObject({
    episodeCount: { value: 12, stamp: { at: 100 } }, status: { value: status, stamp: { at: 300 } },
    progress: { value: 6, stamp: { at: 400 } }, score: { value: 90, stamp: { at: 500 } },
  })
})

test('a dated Trakt reset allows the first play of the new run to replace a completion', async () => {
  const journal = await openJournal(memoryStore(), { now: () => 1000, uuid: () => 'season' })
  const copy = (progress: number, at: number, reset?: string | null) => journal.importList(journal.device, season({
    status: progress === 12 ? 'COMPLETED' : 'REWATCHING', progress, episodeCount: 12, updatedAt: iso(at),
  }, { statusUpdatedAt: reset }))
  await copy(12, 100)
  for (const reset of [null, 'invalid', iso(50), iso(100), iso(1200)]) {
    await copy(1, 500, reset)
    expect(listItemsOf(journal, 'VIDEO')[0]?.entry).toMatchObject({ progress: 12, status: 'COMPLETED' })
  }
  await copy(2, 600, iso(550))
  expect(listItemsOf(journal, 'VIDEO')[0]).toMatchObject({
    episodeCount: 12, entry: { status: 'REWATCHING', progress: 2, activityAt: iso(600) },
  })
  expect(journal.entries()[0]?.fields.status?.stamp.at).toBe(550)
  expect(await copy(1, 700, iso(550))).toBe(0)
  expect(await copy(2, 600, iso(550))).toBe(0)
})

test('a Trakt reset older than a local status cannot rewind progress', async () => {
  let now = 575
  const journal = await openJournal(memoryStore(), { now: () => now, uuid: () => 'season' })
  const identity = identify('tmdb:3-s1') as Extract<ReturnType<typeof identify>, { kind: 'keys' }>
  await journal.importList(journal.device, season({ status: 'COMPLETED', progress: 12, updatedAt: iso(100) }))
  await journal.save(identity, { status: 'PAUSED' })
  now = 1000
  await journal.importList(journal.device, season({
    status: 'REWATCHING', progress: 2, updatedAt: iso(600),
  }, { statusUpdatedAt: iso(550) }))
  expect(listItemsOf(journal, 'VIDEO')[0]?.entry).toMatchObject({ progress: 12, status: 'PAUSED' })
})

test('a reset superseded in the same import cannot rewind Trakt progress', async () => {
  const journal = await openJournal(memoryStore(), { now: () => 1000, uuid: () => 'season' })
  await journal.importList(journal.device, season({ status: 'COMPLETED', progress: 12, updatedAt: iso(100) }))
  await journal.importList(journal.device, [
    ...season({ status: 'REWATCHING', progress: 2, updatedAt: iso(600) }, { statusUpdatedAt: iso(550) }),
    ...season({ status: 'DROPPED', progress: 12, updatedAt: iso(100) }, { statusUpdatedAt: iso(575) }),
  ])
  expect(listItemsOf(journal, 'VIDEO')[0]?.entry).toMatchObject({ progress: 12, status: 'DROPPED' })
})

test('a removed Trakt drop cannot undo a manual drop or restore a deletion', async () => {
  let now = 100
  const journal = await openJournal(memoryStore(), { now: () => now, uuid: () => 'season' })
  const identity = identify('tmdb:3-s1') as Extract<ReturnType<typeof identify>, { kind: 'keys' }>
  await journal.save(identity, { status: 'DROPPED', progress: 5 })
  now = 500
  const rows = season({ status: 'WATCHING', progress: 5, updatedAt: iso(50) }, { statusUpdatedAt: iso(400) })
  expect(await journal.importList(journal.device, rows)).toBe(0)
  expect(listItemsOf(journal, 'VIDEO')[0]?.entry.status).toBe('DROPPED')
  await journal.remove(identity)
  expect(await journal.importList(journal.device, rows)).toBe(0)
  expect(listItemsOf(journal, 'VIDEO')).toEqual([])
})

test('a confirmed Trakt restoration protects a prior Watching entry against a late drop', async () => {
  const journal = await openJournal(memoryStore(), { now: () => 1000, uuid: () => 'season' })
  const play = { status: 'WATCHING' as const, progress: 5, updatedAt: iso(100) }
  const write = (rows: ReturnType<typeof season>) => journal.importList(journal.device, rows)
  await write(season(play))
  await write(season(play, { statusUpdatedAt: iso(400) }))
  expect(await write(season({ ...play, status: 'DROPPED' }, { statusUpdatedAt: iso(300) }))).toBe(0)
  expect(listItemsOf(journal, 'VIDEO')[0]?.entry).toMatchObject({ status: 'WATCHING', updatedAt: iso(400), activityAt: iso(100) })
})

test.each(['WATCHING', 'COMPLETED', 'REWATCHING'] as const)('a stale or future Trakt restoration cannot reinstate %s', async status => {
  const journal = await openJournal(memoryStore(), { now: () => 1000, uuid: () => 'season' })
  const play = { status, progress: 5, updatedAt: iso(200) }
  const dropped = season({ ...play, status: 'DROPPED' }, { statusUpdatedAt: iso(500) })
  const restore = (date: number) => season({ ...play, activityAt: iso(date) },
    { statusUpdatedAt: iso(status === 'REWATCHING' ? 100 : date) })
  await journal.importList(journal.device, [...restore(1100), ...dropped, ...restore(400)])
  expect(listItemsOf(journal, 'VIDEO')[0]?.entry).toMatchObject({ status: 'DROPPED', updatedAt: iso(500) })
  expect(await journal.importList(journal.device, restore(1100))).toBe(0)
  expect(await journal.importList(journal.device, restore(400))).toBe(0)
})

test('a play after a Trakt undrop restores the rewatch without losing the reset date', async () => {
  const completed = season({ status: 'COMPLETED', progress: 12, episodeCount: 12, updatedAt: iso(50) })
  const dropped = season({ status: 'DROPPED', progress: 2, episodeCount: 12, updatedAt: iso(200) }, { statusUpdatedAt: iso(300) })
  const current = season({
    status: 'REWATCHING', progress: 3, episodeCount: 12, updatedAt: iso(600), activityAt: iso(400),
  }, { statusUpdatedAt: iso(100) })
  for (const order of [[dropped, current], [current, dropped], [[...dropped, ...current]], [[...current, ...dropped]]]) {
    const journal = await openJournal(memoryStore(), { now: () => 1000, uuid: () => 'season' })
    await journal.importList(journal.device, completed)
    for (const rows of order) await journal.importList(journal.device, rows)
    expect.soft(listItemsOf(journal, 'VIDEO')[0]?.entry).toMatchObject({
      status: 'REWATCHING', progress: 3, updatedAt: iso(600), activityAt: iso(600),
    })
    expect.soft(journal.entries()[0]?.fields.status?.stamp).toMatchObject({ at: 400, activityAt: 100 })
    expect.soft(await journal.importList(journal.device, dropped)).toBe(0)
  }
})

test('a Trakt restoration cannot stand in for a missing rewatch reset', async () => {
  const journal = await openJournal(memoryStore(), { now: () => 1000, uuid: () => 'season' })
  const play = { status: 'REWATCHING' as const, progress: 5, updatedAt: iso(600) }
  await journal.importList(journal.device, season({ ...play, status: 'DROPPED' }, { statusUpdatedAt: iso(700) }))
  expect(await journal.importList(journal.device, season({ ...play, activityAt: iso(800) }))).toBe(0)
  expect(listItemsOf(journal, 'VIDEO')[0]?.entry.status).toBe('DROPPED')
})

test.each(['manual edit', 'edit by another tracker', 'entry deletion'])('a Trakt undrop respects an intervening %s', async change => {
  let now = 350
  const journal = await openJournal(memoryStore(), { now: () => now, uuid: () => 'season' })
  const identity = identify('tmdb:3-s1') as Extract<ReturnType<typeof identify>, { kind: 'keys' }>
  const dropped = season({ status: 'DROPPED', progress: 5, updatedAt: iso(100) }, { statusUpdatedAt: iso(300) })
  await journal.importList(journal.device, dropped)
  if (change === 'entry deletion') await journal.remove(identity)
  else if (change === 'manual edit') await journal.save(identity, { status: 'PAUSED' })
  else await journal.importList(journal.device, [{ identity, from: 'mal', values: { status: 'PAUSED' }, updatedAt: 350 }])
  now = 1000
  const restored = season({ status: 'COMPLETED', progress: 5, updatedAt: iso(100) }, { statusUpdatedAt: iso(400) })
  expect(await journal.importList(journal.device, [...dropped, ...restored])).toBe(0)
  expect(listItemsOf(journal, 'VIDEO')[0]?.entry.status).toBe(change === 'entry deletion' ? undefined : 'PAUSED')
})

test('a newly reported total must fit the progress already saved without a total', async () => {
  const journal = await openJournal(memoryStore(), { now: () => 1000, uuid: () => 'one' })
  const copy = (progress: number, at: number, episodeCount?: number) => journal.importList(journal.device,
    listBackfill([list('mal', [item('mal:2', { progress, episodeCount, updatedAt: iso(at) })])], 'VIDEO'))
  await copy(17, 100)
  expect(await copy(4, 200, 12)).toBe(0)
  expect(listItemsOf(journal, 'VIDEO')[0]).toMatchObject({ episodeCount: null, entry: { progress: 17 } })
  expect(await copy(18, 300, 24)).toBe(1)
  expect(listItemsOf(journal, 'VIDEO')[0]).toMatchObject({ episodeCount: 24, entry: { progress: 18 } })
})

test.each(['mal', 'anilist'])('newer %s progress without a total cannot leave 17 of 12 in either order', async id => {
  const known = list('mal', [item('mal:2', { status: 'WATCHING', progress: 4, episodeCount: 12, updatedAt: iso(100) })])
  const advanced = list(id, [item(id === 'mal' ? 'mal:2' : 'anilist:1', { status: 'WATCHING', progress: 17, updatedAt: iso(200) })])
  for (const batches of [[[known], [advanced]], [[advanced], [known]], [[known, advanced]], [[advanced, known]]]) {
    const journal = await openJournal(memoryStore(), { now: () => 1000, uuid: () => 'one' })
    const copy = (lists: typeof batches[number]) => journal.importList(journal.device, listBackfill(lists, 'VIDEO', catalog))
    for (const batch of batches) await copy(batch)
    expect.soft(listItemsOf(journal, 'VIDEO')).toMatchObject([{
      episodeCount: null, entry: { progress: 17, updatedAt: iso(200) },
    }])
    expect.soft(await copy([known, advanced])).toBe(0)
    const counted = list('mal', [item('mal:2', { status: 'WATCHING', progress: 17, episodeCount: 24, updatedAt: iso(200) })])
    await copy([counted])
    expect(listItemsOf(journal, 'VIDEO')).toMatchObject([{ episodeCount: 24, entry: { progress: 17 } }])
    const fixed = list('mal', [item('mal:2', { status: 'WATCHING', progress: 18, episodeCount: 24, updatedAt: iso(300) })])
    await copy([fixed])
    expect(listItemsOf(journal, 'VIDEO')).toMatchObject([{ episodeCount: 24, entry: { progress: 18 } }])
  }
})

test('an out-of-range import cannot displace a manual total', async () => {
  let now = 100
  const journal = await openJournal(memoryStore(), { now: () => now, uuid: () => 'one' })
  const identity = identify('mal:2', catalog) as Extract<ReturnType<typeof identify>, { kind: 'catalogue' }>
  await journal.save(identity, { progress: 4, episodeCount: 12 })
  now = 500
  await journal.importList(journal.device, listBackfill([list('anilist', [
    item('anilist:1', { progress: 17, updatedAt: iso(200) }),
  ])], 'VIDEO', catalog))
  expect(listItemsOf(journal, 'VIDEO')).toMatchObject([{ episodeCount: 12, entry: { progress: 4 } }])
})

test.each(['mal', 'anilist'])('%s rating changes protect the last play and reject stale edits', async id => {
  const store = memoryStore()
  const now = Date.now()
  const deps = { now: () => now, uuid: () => 'one' }
  const journal = await openJournal(store, deps)
  const copy = (at: number, score: number, progress = 5, status: ListEntry['status'] = 'WATCHING') =>
    journal.importList(journal.device, listBackfill([list(id, [item(id + ':1', {
      status, progress, rewatchCount: 1, score, updatedAt: iso(at),
    })])], 'VIDEO'))
  await copy(100, 50)
  await copy(300, 70)
  await copy(now - 1, 90)
  expect(await copy(400, 60, 6, 'PAUSED')).toBe(0)
  const reopened = await openJournal(store, deps)
  const entry = listItemsOf(reopened, 'VIDEO')[0]!.entry
  expect(entry).toMatchObject({ status: 'WATCHING', progress: 5, score: 90, updatedAt: iso(now - 1), activityAt: iso(100) })
  const guard = { id: String(entry._id), updatedAt: iso(now - 1), progress: 5 }
  expect(unchangedForPause(guard, { status: 'PAUSED' }, entry)).toBe(true)
  expect(unchangedForPause(guard, { status: 'PAUSED' }, { ...entry, activityAt: null })).toBe(false)
  expect(reopened.entries()[0]?.fields.status?.stamp).toMatchObject({ from: id, at: now - 1 })
  expect(await copy(now - 1, 90)).toBe(0)
  await copy(now, 90, 6)
  expect(listItemsOf(journal, 'VIDEO')[0]?.entry.activityAt).toBe(iso(now))
  expect(journal.history()).toEqual([])
})

test('a corrected season total with the same play date restores Watching and allows the next play', async () => {
  const journal = await openJournal(memoryStore(), { now: () => 5000, uuid: () => 'season' })
  const save = (total: number, status: 'COMPLETED' | 'WATCHING') => journal.importList(journal.device, listBackfill([
    list('trakt', [item('tmdb:54-s1', { tracker: 'trakt', status, progress: 3, episodeCount: total, updatedAt: new Date(100).toISOString() })]),
  ], 'VIDEO'))
  await save(3, 'COMPLETED')
  expect(await save(8, 'WATCHING')).toBe(1)
  expect(await save(3, 'COMPLETED')).toBe(0)
  expect(journal.find(identify('tmdb:54-s1'))).toMatchObject({
    values: { status: 'WATCHING', progress: 3, episodeCount: 8 }, updatedAt: 100,
  })
  const [row] = joinLists([
    list('stub', listItemsOf(journal, 'VIDEO')),
    list('trakt', [item('tmdb:54-s1', { tracker: 'trakt', progress: 3, episodeCount: 8, status: 'WATCHING', updatedAt: new Date(100).toISOString() })]),
  ])
  expect(watchedPatches({ played: 1, episode: 4 }, row!, {}, 8)).toEqual({ stub: { progress: 4 }, trakt: { progress: 4 } })
})

test('a dated edit on another tracker cannot undo the progress that advanced a manual save', async () => {
  const journal = await openJournal(memoryStore(), { now: () => 5000, uuid: () => 'progress' })
  const identity = identify('anilist:1', catalog) as Extract<ReturnType<typeof identify>, { kind: 'catalogue' }>
  await journal.save(identity, { status: 'WATCHING', progress: 9, score: 85 })
  const save = (id: string, uri: string, progress: number, score: number, at: number) => journal.importList(journal.device,
    listBackfill([list(id, [item(uri, { status: 'WATCHING', progress, score, updatedAt: new Date(at).toISOString() })])], 'VIDEO', catalog))
  await save('anilist', 'anilist:1', 10, 85, 5001)
  await save('mal', 'mal:2', 4, 80, 5002)
  expect(journal.find(identity)).toMatchObject({ values: { progress: 10, score: 85 } })
})

test('compatible ratings keep the precise value in both arrival orders and in a single batch', async () => {
  const fine = list('anilist', [item('anilist:1', { score: 85, updatedAt: new Date(150).toISOString() })])
  fine.tracker.scoreScale = 'POINT_100'
  const coarse = list('mal', [item('mal:2', { score: 80, updatedAt: new Date(200).toISOString() })])
  for (const batches of [[[fine], [coarse]], [[coarse], [fine]], [[coarse, fine]]]) {
    const journal = await openJournal(memoryStore(), { now: () => 1000, uuid: () => 'score' })
    for (const batch of batches) await journal.importList(journal.device, listBackfill(batch, 'VIDEO', catalog))
    expect.soft(journal.find(identify('anilist:1'))).toMatchObject({ values: { score: 85 } })
    expect(await journal.importList(journal.device, listBackfill([fine, coarse], 'VIDEO', catalog))).toBe(0)
  }
})

test.each(['manual score', 'same total on another site'])('a later correction survives a %s', async step => {
  const journal = await openJournal(memoryStore(), { now: () => 1000, uuid: () => 'total' })
  const identity = identify('anilist:1', catalog) as Extract<ReturnType<typeof identify>, { kind: 'catalogue' }>
  const update = (episodes: number, n: number, at: number, mal = false) => journal.importList(journal.device, listBackfill([
    list(mal ? 'mal' : 'anilist', [item(mal ? 'mal:2' : 'anilist:1', {
      status: 'WATCHING', progress: n, episodeCount: episodes, updatedAt: new Date(at).toISOString(),
    })]),
  ], 'VIDEO', catalog))
  await update(12, 10, 300)
  if (step === 'manual score') await journal.save(identity, { score: 90, episodeCount: 12 })
  else await update(12, 10, 400, true)
  await update(13, 12, 600)
  await update(14, 13, 700)
  expect(journal.find(identity)).toMatchObject({ values: { progress: 13, episodeCount: 14 } })
})

test('a tracker can confirm and later correct an existing title page estimate', async () => {
  const journal = await openJournal(memoryStore(), { now: () => 2000, uuid: () => 'existing' })
  const identity = identify('mal:2', catalog) as Extract<ReturnType<typeof identify>, { kind: 'catalogue' }>
  await journal.save(identity, { status: 'WATCHING', progress: 10, episodeCount: 12 })
  for (const [progress, episodeCount, at] of [[10, 12, 2001], [12, 13, 2002]] as const) {
    const row = item('mal:2', { status: 'WATCHING', progress, episodeCount, updatedAt: new Date(at).toISOString() })
    await journal.importList(journal.device, listBackfill([list('mal', [row])], 'VIDEO', catalog))
  }
  expect(journal.find(identity)).toMatchObject({ values: { progress: 12, episodeCount: 13 } })
})
