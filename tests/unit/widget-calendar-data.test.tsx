import { mount, unmount } from './components/dom'

import type { Preferences } from '../../src/widget-calendar/preferences'

import { afterEach, expect, test, vi } from 'vite-plus/test'

// APP-1743 (the Home calendar showed none of the owner's list, with "Some releases may be missing."): what the widget
// knows of the viewer's lists, from the hooks it reads, faked here, so each state is named rather than one vague line.

const fake = vi.hoisted(() => ({
  airings: {} as Record<string, unknown>,
  store: {} as Record<string, unknown>,
  listed: {} as Record<string, unknown>,
}))
vi.mock('../../src/router/calendar/releases', () => ({ useAirings: () => fake.airings }))
vi.mock('../../src/router/home/new-episodes-row', () => ({ useListedStore: () => fake.store }))
vi.mock('../../src/widget-calendar/listed', () => ({ useListedReleases: () => fake.listed }))

const { useReleases } = await import('../../src/widget-calendar/data')

const list = (name: string, state: string) => ({ _id: `list:${name}`, state, tracker: { id: name.toLowerCase(), name } })
const store = (fields: object = {}) => ({ rows: [], stored: {}, asks: null, lists: [], error: undefined, asking: false, ...fields })
const airings = (fields: object = {}) => ({ works: [], schedule: { entries: [], incomplete: false }, settled: true, incomplete: false, graceElapsed: true, ...fields })
const listed = (fields: object = {}) => ({ releases: [], settled: true, incomplete: false, asks: null, waiting: false, unread: [], ...fields })

let host: HTMLElement | undefined
afterEach(() => {
  if (host) unmount(host)
  host = undefined
})

const read = (categories: Preferences['categories'] = ['ANIME'], statuses: Preferences['statuses'] = ['LISTED']) => {
  let result: ReturnType<typeof useReleases> | undefined
  const Read = () => {
    result = useReleases({ range: 'month', categories, statuses, layout: 'rows' }, Date.now())
    return null
  }
  if (host) unmount(host)
  host = mount(<Read/>)
  const { settled, incomplete, waiting, unread } = result!
  return { settled, incomplete, waiting, unread }
}

test('a list still read waits for the grace, then says so rather than that some releases may be missing', () => {
  fake.listed = listed()
  fake.store = store({ lists: [list('Stub', 'LOADING'), list('AniList', 'SIGNED_OUT')] })
  fake.airings = airings({ graceElapsed: false })
  expect(read()).toEqual({ settled: false, incomplete: false, waiting: false, unread: [] })
  fake.airings = airings()
  expect(read()).toEqual({ settled: true, incomplete: false, waiting: true, unread: [] })
  fake.store = store({ lists: undefined })
  expect(read(), 'the lists not answered at all').toEqual({ settled: true, incomplete: false, waiting: true, unread: [] })
})

test('a list that could not be read, or asked to be left alone, is named once, and a signed out one is not', () => {
  fake.listed = listed({ unread: ['AniList'] })
  fake.store = store({ lists: [list('AniList', 'ERROR'), list('MyAnimeList', 'PAUSED'), list('Simkl', 'SIGNED_OUT'), list('Stub', 'LISTED')] })
  fake.airings = airings()
  expect(read(['ANIME', 'MANGA'])).toEqual({ settled: true, incomplete: false, waiting: false, unread: ['AniList', 'MyAnimeList'] })
  expect(read(['MANGA']), 'the anime lists only with anime').toEqual({ settled: true, incomplete: false, waiting: false, unread: ['AniList'] })
})

test('the lists failing to answer at all end the wait at once, as a partial answer', () => {
  fake.listed = listed()
  fake.store = store({ lists: undefined, error: new Error('the worker went away') })
  fake.airings = airings({ graceElapsed: false })
  expect(read()).toEqual({ settled: true, incomplete: true, waiting: false, unread: [] })
})

test('a season listing that names none of the works the schedule airs is a partial answer with All', () => {
  fake.listed = listed()
  fake.store = store()
  const entries = [{ mediaId: 990_001, episode: 2, at: Date.now() + 3_600_000 }]
  const work = (uri: string) => ({ uri, titles: [{ title: uri }], covers: [] })
  fake.airings = airings({ works: [], schedule: { entries, incomplete: false } })
  expect(read(['ANIME'], ['ALL']), 'AniList never answered the season').toEqual({ settled: true, incomplete: true, waiting: false, unread: [] })
  fake.airings = airings({ works: [work('anilist:5')], schedule: { entries, incomplete: false } })
  expect(read(['ANIME'], ['ALL']), 'AniList refused it, and stub\'s bundled season names other works').toEqual({ settled: true, incomplete: true, waiting: false, unread: [] })
  expect(read(['ANIME'], ['LISTED']), 'My list places the schedule by the lists alone').toEqual({ settled: true, incomplete: false, waiting: false, unread: [] })
  fake.airings = airings({ works: [work('anilist:5')], schedule: { entries: [], incomplete: false } })
  expect(read(['ANIME'], ['ALL']), 'no airing in the range to leave out').toEqual({ settled: true, incomplete: false, waiting: false, unread: [] })
  fake.airings = airings({ works: [work('anilist:5'), work('anilist:990001')], schedule: { entries, incomplete: false } })
  expect(read(['ANIME'], ['ALL']), 'the season answered').toEqual({ settled: true, incomplete: false, waiting: false, unread: [] })
})

test('the books and videos lists still read after their own wait say so too', () => {
  fake.listed = listed({ waiting: true })
  fake.store = store()
  fake.airings = airings()
  expect(read(['ANIME', 'SERIES'])).toEqual({ settled: true, incomplete: false, waiting: true, unread: [] })
})
