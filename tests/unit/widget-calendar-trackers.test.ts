import type { TrackerId, TrackerList } from '../../src/widget-calendar/trackers-data'

import { expect, test } from 'vite-plus/test'

import * as definitions from '../../src/sources/trackers'
import { BOOK_TRACKERS, TRACKERS, booksAlone, trackerRows } from '../../src/widget-calendar/trackers-data'

const THIS_DEVICE = { message: 'This device' }
const list = (id: string, state: string, account: unknown = null, signedIn = state !== 'SIGNED_OUT'): TrackerList =>
  ({ state, tracker: { id, name: { anilist: 'AniList', mal: 'MyAnimeList', simkl: 'Simkl', trakt: 'Trakt', stub: 'Stub' }[id]!, icon: `https://icons.test/${id}.png`, signedIn, account: account as never } })
const connectedTo = (...ids: TrackerId[]) => (id: TrackerId) => ids.includes(id)
const shape = (rows: ReturnType<typeof trackerRows>) => rows.map(({ id, state, control, account }) => [id, state, control, account].filter(value => value !== undefined))

test.each(TRACKERS)('%s uses Sign in for both a restored account and a supported native window', site => {
  const input = { backend: 'extension' as const, simkl: true, lists: [list(site, 'SIGNED_OUT')] }
  for (const connected of [connectedTo(), connectedTo(site)]) {
    const rows = trackerRows({ ...input, connected, usesAccount: id => id === site })
    expect(rows.find(row => row.id === site)?.control).toBe('sign-in')
    expect(rows.find(row => row.id !== site)?.control).toBe('connect')
    const native = trackerRows({ ...input, connected, nativeWindow: true })
    expect(native.find(row => row.id === site)?.control).toBe('sign-in')
  }
})

test('the rows are AniList, MyAnimeList, Simkl, Trakt and Stub, Simkl only while its source is on, and a tracker the site does not ask is left out', () => {
  const lists = [list('stub', 'LISTED', THIS_DEVICE)]
  expect(trackerRows({ lists, connected: connectedTo(), simkl: true, backend: 'cloud' }).map(row => row.id)).toEqual(['anilist', 'mal', 'simkl', 'trakt', 'stub'])
  expect(trackerRows({ lists, connected: connectedTo(), simkl: false, backend: 'cloud' }).map(row => row.id)).toEqual(['anilist', 'mal', 'trakt', 'stub'])
  expect(trackerRows({ lists, connected: connectedTo(), simkl: true, asks: id => id !== 'anilist' && id !== 'mal', backend: 'cloud' }).map(row => row.id),
    'a site of films and series asks no anime catalogue').toEqual(['simkl', 'trakt', 'stub'])
})

test('a tracker not connected on this device says so whatever its list answers, and offers Sign in on the cloud, Connect with the extension, nothing before the backend is known', () => {
  const lists = [list('anilist', 'LISTED', 'Someone'), list('mal', 'SIGNED_OUT'), list('stub', 'LISTED', THIS_DEVICE)]
  for (const [backend, control] of [['cloud', 'sign-in'], ['extension', 'connect'], [undefined, undefined]] as const) {
    const [anilist, mal] = trackerRows({ lists, connected: connectedTo(), simkl: true, backend })
    expect([anilist!.state, anilist!.control, mal!.state, mal!.control], String(backend)).toEqual(['not-connected', control, 'not-connected', control])
  }
})

test('an expired saved sign-in links back to Stub even with the extension installed', () => {
  const rows = trackerRows({
    lists: [list('anilist', 'SIGNED_OUT'), list('mal', 'SIGNED_OUT')],
    connected: connectedTo('anilist', 'mal'), simkl: false, backend: 'extension', usesAccount: id => id === 'anilist',
  })
  expect(rows[0]?.control).toBe('sign-in')
  expect(rows[1]?.control).toBeUndefined()
})

test('a connected tracker stands where its list says: loading, signed out with the app card\'s Sign in on the cloud and none with the extension, unread, signed in, or its account', () => {
  const rows = trackerRows({
    lists: [list('anilist', 'LISTED', 'Hoshino Mira'), list('mal', 'SIGNED_OUT'), list('simkl', 'ERROR'), list('trakt', 'LOADING'), list('stub', 'LISTED', THIS_DEVICE)],
    connected: connectedTo('anilist', 'mal', 'simkl', 'trakt'), simkl: true, backend: 'cloud',
  })
  expect(shape(rows)).toEqual([
    ['anilist', 'account', 'Hoshino Mira'],
    ['mal', 'signed-out', 'sign-in'],
    ['simkl', 'unread'],
    ['trakt', 'loading'],
    ['stub', 'account', THIS_DEVICE],
  ])
  expect(rows.map(row => row.icon), 'no list\'s mark from another site').toEqual([undefined, undefined, undefined, undefined, undefined])
  const own = 'data:image/svg+xml,%3Csvg%2F%3E'
  const marked = trackerRows({
    lists: [list('trakt', 'LISTED'), list('stub', 'LISTED', THIS_DEVICE)].map(each => ({ ...each, tracker: { ...each.tracker, icon: own } })),
    connected: connectedTo('trakt'), simkl: true, backend: 'cloud',
  })
  expect(marked.map(row => row.icon), 'a mark drawn with no request').toEqual([undefined, undefined, undefined, own, own])
  const other = trackerRows({
    lists: [list('anilist', 'LISTED'), list('mal', 'PAUSED'), list('trakt', 'LISTED', null, false)],
    connected: connectedTo('anilist', 'mal', 'trakt'), simkl: false, backend: 'extension',
  })
  expect(shape(other), 'no account named, a pause, and a list that says nobody is signed in, whose card with the extension only links to the site').toEqual([
    ['anilist', 'signed-in'], ['mal', 'unread'], ['trakt', 'signed-out'], ['stub', 'loading'],
  ])
  const unknown = trackerRows({ lists: [list('mal', 'SIGNED_OUT')], connected: connectedTo('mal'), simkl: true }).find(row => row.id === 'mal')
  expect([unknown!.state, unknown!.control], 'before the backend is known').toEqual(['signed-out', undefined])
})

test('before the lists answer, a connected tracker and Stub are loading, by their own names, and Stub never has a control', () => {
  const rows = trackerRows({ lists: undefined, connected: connectedTo('trakt'), simkl: true, backend: 'cloud' })
  expect(rows.map(({ name, state, control }) => [name, state, control])).toEqual([
    ['AniList', 'not-connected', 'sign-in'], ['MyAnimeList', 'not-connected', 'sign-in'], ['Simkl', 'not-connected', 'sign-in'],
    ['Trakt', 'loading', undefined], ['Stub', 'loading', undefined],
  ])
  for (const state of ['SIGNED_OUT', 'ERROR', 'LISTED']) {
    const stub = trackerRows({ lists: [list('stub', state, { message: 'FKN account' })], connected: connectedTo(), simkl: true, backend: 'cloud' }).at(-1)!
    expect(stub.control, state).toBeUndefined()
  }
  expect(trackerRows({ lists: [list('stub', 'LISTED', { message: 'FKN account' })], connected: connectedTo(), simkl: true, backend: 'cloud' }).at(-1))
    .toMatchObject({ state: 'account', account: { message: 'FKN account' } })
})

test('a calendar of manga or webtoons alone reads the reading lists, and one of anime, series or films with them the watched lists', () => {
  expect([['MANGA'], ['WEBTOONS', 'MANGA'], ['MANGA', 'ANIME'], ['SERIES'], ['MOVIE', 'WEBTOONS'], ['ANIME']].map(booksAlone)).toEqual([true, true, false, false, false, false])
})

// the reading lists as app-resolvers answers them: only the trackers that keep books, then Stub
test('for books alone, only the trackers that keep books have a row, so a connected Trakt is never left loading', () => {
  const lists = [list('anilist', 'LISTED'), list('mal', 'LISTED'), list('stub', 'LISTED', THIS_DEVICE)]
  const rows = trackerRows({ lists, connected: connectedTo('anilist', 'simkl', 'trakt'), simkl: true, books: true, backend: 'cloud' })
  expect(shape(rows)).toEqual([['anilist', 'signed-in'], ['mal', 'not-connected', 'sign-in'], ['stub', 'account', THIS_DEVICE]])
  expect(trackerRows({ lists, connected: connectedTo('trakt'), simkl: true, books: false, backend: 'cloud' }).map(row => row.id), 'the watched lists keep them')
    .toEqual(['anilist', 'mal', 'simkl', 'trakt', 'stub'])
})

test('the trackers that keep books are those whose definition keeps BOOK', () => {
  const keeps = Object.values(definitions)
    .filter(definition => (TRACKERS as readonly string[]).includes(definition.origin))
    .filter(definition => ((definition as { media?: readonly string[] }).media ?? ['VIDEO']).includes('BOOK'))
    .map(definition => definition.origin)
  expect(Object.values(definitions).map(definition => definition.origin), 'every tracker of the page has a definition').toEqual(expect.arrayContaining([...TRACKERS]))
  expect([...BOOK_TRACKERS].sort()).toEqual(keeps.sort())
})
