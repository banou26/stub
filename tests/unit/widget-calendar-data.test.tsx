import { mount, unmount } from './components/dom'

import type { ReadOptions } from '../../src/router/calendar/schedule'
import type { Airings } from '../../src/widget-calendar/data'
import type { Preferences } from '../../src/widget-calendar/preferences'
import type { FetchLike } from '../../src/worker/backoff'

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

const { remembered, useReleases } = await import('../../src/widget-calendar/data')
const { scheduleReader } = await import('../../src/router/calendar/schedule')
const { windowOf } = await import('../../src/widget-calendar/preferences')

const list = (name: string, state: string) => ({ _id: `list:${name}`, state, tracker: { id: name.toLowerCase(), name } })
const store = (fields: object = {}) => ({ rows: [], stored: {}, asks: null, lists: [], error: undefined, asking: false, ...fields })
const airings = (fields: object = {}) => ({ works: [], schedule: { entries: [], incomplete: false }, settled: true, incomplete: false, graceElapsed: true, again: () => {}, ...fields })
const listed = (fields: object = {}) => ({ releases: [], settled: true, incomplete: false, failed: false, asks: null, waiting: false, unread: [], ...fields })

let host: HTMLElement | undefined
afterEach(() => {
  if (host) unmount(host)
  host = undefined
})

let result: ReturnType<typeof useReleases> | undefined
const read = (categories: Preferences['categories'] = ['ANIME'], statuses: Preferences['statuses'] = ['LISTED']) => {
  const Read = () => {
    result = useReleases({ range: 'month', categories, statuses, layout: 'rows' }, windowOf('month', Date.now()), fake.airings as unknown as Airings)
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

test('Retry asks AniList again for the season only where it named none of the works aired, and reads the lists afresh only where one failed', () => {
  const again = vi.fn()
  const entries = [{ mediaId: 990_001, episode: 2, at: Date.now() + 3_600_000 }]
  const work = (uri: string) => ({ uri, titles: [{ title: uri }], covers: [] })
  fake.listed = listed()
  fake.store = store()
  fake.airings = airings({ works: [work('anilist:990001')], schedule: { entries, incomplete: true }, incomplete: true, again })
  read(['ANIME'], ['ALL'])
  result!.again()
  expect(again, 'the schedule alone stopped short').toHaveBeenLastCalledWith(false)
  expect(result!.listsFailed).toBe(false)
  fake.airings = airings({ works: [work('anilist:5')], schedule: { entries, incomplete: false }, again })
  read(['ANIME'], ['ALL'])
  result!.again()
  expect(again, 'the season named none of the works aired').toHaveBeenLastCalledWith(true)
  expect(result!.listsFailed).toBe(false)
  for (const [state, why] of [
    [{ store: store({ error: new Error('the worker went away') }) }, 'the lists did not answer'],
    [{ store: store({ lists: [list('AniList', 'ERROR')] }) }, 'a list could not be read'],
    [{ store: store({ asking: true }) }, 'a listed title is still asked after the wait'],
    [{ listed: listed({ failed: true }) }, 'a book or video list or title did not answer'],
  ] as const) {
    fake.store = 'store' in state ? state.store : store()
    fake.listed = 'listed' in state ? state.listed : listed()
    read(['ANIME', 'MANGA'], ['ALL'])
    expect(result!.listsFailed, why).toBe(true)
  }
})

test('the books and videos lists still read after their own wait say so too', () => {
  fake.listed = listed({ waiting: true })
  fake.store = store()
  fake.airings = airings()
  expect(read(['ANIME', 'SERIES'])).toEqual({ settled: true, incomplete: false, waiting: true, unread: [] })
})

test('Month goes back to a month read whole with no request, and a refused or cut month goes on through stub\'s reader', async () => {
  const day = 86_400_000
  const first = { mediaId: 1, episode: 1, at: 5 * day }
  const second = { mediaId: 2, episode: 1, at: 20 * day }
  const answers = [{ entries: [first, second], incomplete: false }]
  const read = vi.fn(async (_start: number, _end: number, _signal: AbortSignal) => answers.shift() ?? { entries: [], incomplete: false })
  const kept = remembered(read)
  const signal = new AbortController().signal
  expect(await kept(0, 31 * day, signal)).toEqual({ entries: [first, second], incomplete: false })
  expect(await kept(0, 31 * day, signal), 'the same month again').toEqual({ entries: [first, second], incomplete: false })
  expect(await kept(0, 7 * day, signal), 'a week inside it').toEqual({ entries: [first], incomplete: false })
  expect(read, 'one read').toHaveBeenCalledTimes(1)
  answers.push({ entries: [], incomplete: true }, { entries: [], incomplete: false })
  for (const _ of [1, 2, 3]) await kept(31 * day, 59 * day, signal)
  expect(read, 'the cut month read on, then kept').toHaveBeenCalledTimes(3)
})

test('a month read whole is kept five minutes, as stub\'s reader keeps it, so a delay announced later shows', async () => {
  const day = 86_400_000
  const read = vi.fn(async (_start: number, _end: number, _signal: AbortSignal) => ({ entries: [], incomplete: false }))
  const kept = remembered(read)
  const signal = new AbortController().signal
  vi.useFakeTimers({ toFake: ['Date'] })
  try {
    vi.setSystemTime(0)
    await kept(0, 31 * day, signal)
    vi.setSystemTime(5 * 60_000 - 1)
    await kept(0, 7 * day, signal)
    expect(read, 'within five minutes, a week of it asks nothing').toHaveBeenCalledTimes(1)
    vi.setSystemTime(5 * 60_000)
    await kept(0, 7 * day, signal)
    expect(read, 'after them, asked again').toHaveBeenCalledTimes(2)
  } finally {
    vi.useRealTimers()
  }
})

test('a month read whole is kept only while both clocks say it is fresh: a clock set back or on past five minutes, or a sleep the monotonic clock stood still in, asks again', async () => {
  const day = 86_400_000
  for (const [said, mono, wall, fresh] of [
    ['four minutes on both clocks', 240_000, 240_000, true],
    ['the clock set on 61 s', 1_000, 61_000, true],
    ['the clock set back 1 s', 1_000, -1_000, false],
    ['the clock set back 1 s, 5 s after', 5_000, 4_000, true],
    ['the clock set on 2 h', 1_000, 7_200_000, false],
    ['ten real days after the clock went back 30 days', 10 * day, -20 * day, false],
    ['six minutes on, with the clock set back six minutes', 360_000, 0, false],
    ['a sleep of ten minutes the monotonic clock stood still in', 1_000, 600_000, false],
  ] as const) {
    const clock = { mono: 0, wall: 0 }
    const read = vi.fn(async (_start: number, _end: number, _signal: AbortSignal) => ({ entries: [], incomplete: false }))
    const kept = remembered(read, { now: () => clock.mono, wall: () => clock.wall })
    const signal = new AbortController().signal
    await kept(0, 31 * day, signal)
    clock.mono += mono
    clock.wall += wall
    await kept(0, 7 * day, signal)
    expect(read, said).toHaveBeenCalledTimes(fresh ? 1 : 2)
  }
})

test('a month AniList failed on with a 503 fills in by itself through stub\'s reader, from the page that failed, and is then kept', async () => {
  const clock = { mono: 0, wall: 0 }
  const day = 86_400_000
  const page = (number: number) => Response.json({ data: { Page: { pageInfo: { hasNextPage: number < 2 }, airingSchedules: [{ mediaId: number, episode: 1, airingAt: number * day / 1_000 }] } } })
  const answers = [page(1), new Response(null, { status: 503 }), page(2)]
  const ask = vi.fn<FetchLike>(async () => answers.shift()!)
  const kept = remembered(scheduleReader(ask, { now: () => clock.mono, wall: () => clock.wall }), { now: () => clock.mono, wall: () => clock.wall })
  const signal = new AbortController().signal
  const cut = await kept(0, 31 * day, signal)
  expect(cut, 'the first page, and when the timer reads on').toEqual({ entries: [{ mediaId: 1, episode: 1, at: day }], incomplete: true, retryAt: 60_000 })
  clock.mono = clock.wall = 60_000
  expect(await kept(0, 31 * day, signal, { automatic: true }), 'the timer\'s read fills it in').toEqual({ entries: [1, 2].map(number => ({ mediaId: number, episode: 1, at: number * day })), incomplete: false })
  await kept(0, 7 * day, signal)
  expect(ask.mock.calls.map(([, init]) => JSON.parse(init!.body as string).variables.page), 'the page that failed asked again, then nothing').toEqual([1, 2, 2])
})

test('a read the timer starts reaches stub\'s reader marked as the timer\'s, and a person\'s unmarked', async () => {
  const read = vi.fn(async (_start: number, _end: number, _signal: AbortSignal, _options?: ReadOptions) => ({ entries: [], incomplete: true }))
  const kept = remembered(read)
  const signal = new AbortController().signal
  await kept(0, 86_400_000, signal, { automatic: true })
  await kept(0, 86_400_000, signal)
  expect(read.mock.calls.map(call => call[3])).toEqual([{ automatic: true }, undefined])
})
