import type { Release } from '../../src/router/calendar/model'

import { createIntl } from 'react-intl'
import { afterEach, expect, test } from 'vite-plus/test'

import { dateOf } from '../../src/router/calendar/model'
import { agendaOf, airsAny, dayName, moveDay, notesOf, roomForMonth, sizeFor, weeksOf } from '../../src/widget-calendar/agenda'

const zone = process.env.TZ
afterEach(() => {
  if (zone === undefined) delete process.env.TZ
  else process.env.TZ = zone
})

const at = (day: number, hours = 0, minutes = 0) => new Date(2026, 11, day, hours, minutes).getTime()
const release = (title: string, time: number): Release => ({ uri: `anilist:${title}`, title, episode: 1, at: time, listed: false })

test('the list from now: releases of the range only, out at or before now above the line, the rest below, and no day without one', () => {
  const now = at(16, 18)
  const releases = [release('before', at(15, 23)), release('morning', at(16, 9)), release('now', now), release('evening', at(16, 21)),
    release('sunday', at(20, 14)), release('after', at(23, 1))]
  const { earlier, ahead, next } = agendaOf(at(16), at(23), releases, now)
  expect(earlier.map(item => item.title)).toEqual(['morning', 'now'])
  expect(ahead.map(item => item.title)).toEqual(['evening', 'sunday'])
  expect(next, 'a range with releases names no next one').toBeUndefined()
})

test('an empty range names the first release after it, and none when stub knows of none', () => {
  const releases = [release('earlier', at(1)), release('later', at(30, 22)), release('latest', at(31, 1))]
  expect(agendaOf(at(16), at(23), releases, at(16, 18))).toEqual({ earlier: [], ahead: [], next: releases[1] })
  expect(agendaOf(at(16), at(23), releases.slice(0, 1), at(16, 18)).next).toBeUndefined()
})

test('an airing of the schedule is placed by a work of the season or of the lists on its AniList id or its MyAnimeList id', () => {
  const schedule = [{ mediaId: 10, episode: 3, at: at(16, 21) }, { mediaId: 20, idMal: 77, episode: 7, at: at(17, 1) }]
  const work = (uri: string) => ({ uri, titles: [{ title: uri }], covers: [] })
  const row = (uri: string) => ({ uri, summary: { title: uri } })
  expect(airsAny([work('anilist:10')], [], schedule)).toBe(true)
  expect(airsAny([], [row('mal:77')], schedule), 'a list row named by its MyAnimeList id').toBe(true)
  expect(airsAny([work('ag:(anilist:10,mal:5)')], [], schedule), 'a work of several catalogues').toBe(true)
  expect(airsAny([work('anilist:30'), work('mal:20')], [row('anilist:77')], schedule), 'other works, and ids of the other catalogue').toBe(false)
  expect(airsAny([], [], schedule)).toBe(false)
})

test('one size rule: a few releases are cards that fill the list, many are compact rows in as many 26 rem columns as fit', () => {
  // the owner's 7 by 2 tile, its list beside a small month: about 170 by 46 rem
  const wide = (count: number) => sizeFor(170, 46, count)
  expect(wide(1)).toEqual({ step: 'l', columns: 1, cover: 44 })
  expect(wide(3)).toEqual({ step: 'l', columns: 3, cover: 44 })
  expect(wide(8), 'two rows of four, as tall as the list allows').toEqual({ step: 'l', columns: 4, cover: 20.8 })
  expect(wide(40)).toEqual({ step: 's', columns: 6, cover: 0 })
  expect(wide(400)).toEqual({ step: 's', columns: 6, cover: 0 })
  for (const count of [1, 2, 3, 8, 40, 400]) {
    const { columns, cover, step } = wide(count)
    const rows = Math.ceil(count / columns)
    expect(columns, `${count}: at least one column, never more than releases`).toBeGreaterThanOrEqual(1)
    expect(columns).toBeLessThanOrEqual(count)
    if (step !== 's') expect(rows * (cover + 1.6) + (rows - 1) * 1.2, `${count} cards fit the list's height`).toBeLessThanOrEqual(46 + 0.01)
  }
  // a 2 by 2 tile: three cards one under another, twelve rows in two columns
  expect(sizeFor(56.6, 40, 3)).toMatchObject({ step: 'm', columns: 1 })
  expect(sizeFor(56.6, 40, 12)).toEqual({ step: 's', columns: 2, cover: 0 })
  // the smallest frame holds compact rows whatever the count, and no width gives no column
  for (const count of [1, 3, 400]) expect(sizeFor(21.4, 16, count)).toEqual({ step: 's', columns: 1, cover: 0 })
  expect(sizeFor(0, 0, 5).columns).toBe(1)
  // of two arrangements with the same cover, the one leaving fewer empty places: three across, not two and one
  expect(sizeFor(400, 100, 3)).toEqual({ step: 'l', columns: 3, cover: 44 })
  expect(sizeFor(400, 100, 4)).toEqual({ step: 'l', columns: 2, cover: 44 })
})

test('the small month fits beside the list from 62 rem across and when every week of the range fits down', () => {
  expect(roomForMonth(62, 9 + 5 * 4.6, 5)).toBe(true)
  expect(roomForMonth(61.9, 40, 5)).toBe(false)
  expect(roomForMonth(223, 9 + 5 * 4.6 - 0.1, 5)).toBe(false)
  expect(roomForMonth(223, 54.6, 1)).toBe(true)
})

test('the weeks of a range are whole Monday weeks, across a clock change', () => {
  process.env.TZ = 'Europe/Paris'
  const december = weeksOf(new Date(2026, 11, 1).getTime(), new Date(2027, 0, 1).getTime())
  expect(december.map(week => dateOf(week[0]!))).toEqual(['2026-11-30', '2026-12-07', '2026-12-14', '2026-12-21', '2026-12-28'])
  expect(december.at(-1)!.map(dateOf).at(-1)).toBe('2027-01-03')
  const october = weeksOf(new Date(2026, 9, 21).getTime(), new Date(2026, 9, 28).getTime())
  expect(october.map(week => week.map(day => new Date(day).getDate()))).toEqual([[19, 20, 21, 22, 23, 24, 25], [26, 27, 28, 29, 30, 31, 1]])
})

test('the small month\'s keys: a day sideways, mirrored right to left, a week up and down, Home and End, never out of the range', () => {
  const start = at(1)
  const end = at(32)
  const day = at(16)
  const move = (key: string, from = day, rightToLeft = false) => {
    const target = moveDay(key, from, start, end, rightToLeft)
    return target === undefined ? undefined : dateOf(target)
  }
  expect(move('ArrowRight')).toBe('2026-12-17')
  expect(move('ArrowLeft')).toBe('2026-12-15')
  expect(move('ArrowRight', day, true)).toBe('2026-12-15')
  expect(move('ArrowLeft', day, true)).toBe('2026-12-17')
  expect(move('ArrowUp')).toBe('2026-12-09')
  expect(move('ArrowDown')).toBe('2026-12-23')
  expect(move('Home')).toBe('2026-12-14')
  expect(move('End')).toBe('2026-12-20')
  expect(move('ArrowUp', at(3)), 'a week up would leave the range').toBe('2026-12-03')
  expect(move('ArrowRight', at(31))).toBe('2026-12-31')
  expect(move('Home', at(2)), 'the week starts before the range').toBe('2026-12-01')
  expect(move('End', at(30))).toBe('2026-12-31')
  expect(move('Enter')).toBeUndefined()
  expect(move('a')).toBeUndefined()
})

test('a release says its day as a person would: Today, Tomorrow and Yesterday, else its weekday and date', () => {
  const now = at(18, 12)
  const english = createIntl({ locale: 'en-US', defaultLocale: 'en-US' })
  expect([at(18, 23), at(19, 1), at(17, 9), at(21, 22)].map(time => dayName(english, new Date(time).setHours(0, 0, 0, 0), now)))
    .toEqual(['Today', 'Tomorrow', 'Yesterday', 'Mon, Dec 21'])
  expect(dayName(english, new Date(2027, 0, 4).getTime(), now)).toBe('Mon, Jan 4, 2027')
  expect(dayName(createIntl({ locale: 'fr' }), at(19), now)).toBe('Demain')
})

test('the notes: Loading alone before anything is known, then one block for an empty range, the line after a partial answer', () => {
  const next = release('next', at(30))
  const notes = (count: number, settled: boolean, incomplete = false, more = false) => notesOf({ count, settled, incomplete, more, next })
  const quiet = { waiting: false, unread: [] }
  expect(notes(0, false)).toEqual({ ...quiet, loading: true, none: false, next: undefined, more: false, missing: false, retry: false })
  expect(notes(0, false, true, true), 'nothing but Loading while unsettled').toMatchObject({ loading: true, missing: false, more: false })
  expect(notes(0, true)).toEqual({ ...quiet, loading: false, none: true, next, more: false, missing: false, retry: false })
  expect(notes(0, true, true), 'never the line alone').toEqual({ ...quiet, loading: false, none: true, next, more: false, missing: true, retry: true })
  expect(notes(4, true, true), 'after the releases, with no Retry').toEqual({ ...quiet, loading: false, none: false, next: undefined, more: false, missing: true, retry: false })
  expect(notes(4, false, false, true)).toMatchObject({ loading: false, more: true })
})

test('the notes name what is known: a list still read stands in for No releases, and a list not read comes with Retry', () => {
  const next = release('next', at(30))
  const notes = (count: number, { settled = true, incomplete = false, waiting = false, unread = [] as string[] } = {}) =>
    notesOf({ count, settled, incomplete, more: false, next, waiting, unread })
  expect(notes(0, { settled: false, waiting: true, unread: ['AniList'] }), 'Loading alone before the wait is over')
    .toEqual({ loading: true, waiting: false, none: false, next: undefined, more: false, unread: [], missing: false, retry: false })
  expect(notes(0, { waiting: true }), 'a list still read: no No releases, no next release and no Retry')
    .toEqual({ loading: false, waiting: true, none: false, next: undefined, more: false, unread: [], missing: false, retry: false })
  expect(notes(3, { waiting: true })).toMatchObject({ waiting: true, none: false, retry: false })
  expect(notes(0, { unread: ['AniList', 'Stub'] }), 'a list not read: named, with No releases and Retry')
    .toEqual({ loading: false, waiting: false, none: true, next, more: false, unread: ['AniList', 'Stub'], missing: false, retry: true })
  expect(notes(3, { unread: ['AniList'] }), 'after the releases, with no Retry').toMatchObject({ unread: ['AniList'], none: false, retry: false })
  expect(notes(0, { waiting: true, unread: ['AniList'], incomplete: true }), 'each line beside the others')
    .toMatchObject({ waiting: true, unread: ['AniList'], missing: true, none: false, retry: false })
})
