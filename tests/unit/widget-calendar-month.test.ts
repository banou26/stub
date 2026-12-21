import type { Release } from '../../src/router/calendar/model'

import { afterEach, expect, test, vi } from 'vite-plus/test'

import { dateOf } from '../../src/router/calendar/model'
import { firstChoice, monthFits, monthLayout, monthOf, moveDay, rangeGrid, roomForMonth, stepWeek, switchFits, weekOf, weeksOf, weekStart } from '../../src/widget-calendar/month'

const zone = process.env.TZ
afterEach(() => {
  vi.unstubAllGlobals()
  if (zone === undefined) delete process.env.TZ
  else process.env.TZ = zone
})

const at = (month: number, day: number, hours = 0) => new Date(2026, month, day, hours).getTime()
const dates = (week: readonly number[]) => week.map(day => new Date(day).getDate())

test('a language\'s own week: Sunday in American English and Japanese, Monday in French, Saturday in Arabic, else Monday', () => {
  expect(weekOf('en-US')).toEqual({ first: 7, weekend: [6, 7] })
  expect(weekOf('ja')).toMatchObject({ first: 7 })
  expect(weekOf('fr')).toEqual({ first: 1, weekend: [6, 7] })
  expect(weekOf('ar')).toEqual({ first: 6, weekend: [5, 6] })
  vi.stubGlobal('Intl', { ...Intl, Locale: class { constructor() { throw new RangeError('no week') } } })
  expect(weekOf('en-US'), 'a browser that cannot say').toEqual({ first: 1, weekend: [6, 7] })
})

test('the weeks of a month in a week starting on any day, the neighbouring months\' days left for the grid to leave out, across a clock change', () => {
  process.env.TZ = 'Europe/Paris'
  const { start, end } = monthOf(at(11, 16, 18))
  expect([dateOf(start), dateOf(end)]).toEqual(['2026-12-01', '2027-01-01'])
  expect(weeksOf(start, end, 1).map(dates)).toEqual([[30, 1, 2, 3, 4, 5, 6], [7, 8, 9, 10, 11, 12, 13], [14, 15, 16, 17, 18, 19, 20], [21, 22, 23, 24, 25, 26, 27], [28, 29, 30, 31, 1, 2, 3]])
  expect(weeksOf(start, end, 7).map(week => dateOf(week[0]!))).toEqual(['2026-11-29', '2026-12-06', '2026-12-13', '2026-12-20', '2026-12-27'])
  expect(weeksOf(start, end, 6).map(dates).at(-1), 'a Saturday week').toEqual([26, 27, 28, 29, 30, 31, 1])
  // October 2026 ends its summer time on the 25th, a Sunday, the last day of a Monday week and the first of a Sunday one
  const october = monthOf(at(9, 10))
  expect(weeksOf(october.start, october.end, 1).map(dates)).toEqual([[28, 29, 30, 1, 2, 3, 4], [5, 6, 7, 8, 9, 10, 11], [12, 13, 14, 15, 16, 17, 18], [19, 20, 21, 22, 23, 24, 25], [26, 27, 28, 29, 30, 31, 1]])
  expect(weeksOf(october.start, october.end, 7).map(dates).at(-1)).toEqual([25, 26, 27, 28, 29, 30, 31])
  expect(weekStart(at(9, 25, 12), 1), 'the Monday before the change').toBe(at(9, 19))
  // a February of exactly four weeks
  const february = monthOf(new Date(2026, 1, 9).getTime())
  expect(weeksOf(february.start, february.end, 7)).toHaveLength(4)
})

test('the keys without travel stay in the range: a day sideways, mirrored right to left, a week up and down, Home and End to the week\'s ends', () => {
  const start = at(11, 1)
  const end = at(12, 1)
  const move = (key: string, from = at(11, 16), rightToLeft = false, first = 1) => {
    const target = moveDay(key, from, { start, end, rightToLeft, first })
    return target === undefined ? undefined : dateOf(target)
  }
  expect(move('ArrowRight')).toBe('2026-12-17')
  expect(move('ArrowLeft')).toBe('2026-12-15')
  expect(move('ArrowRight', at(11, 16), true)).toBe('2026-12-15')
  expect(move('ArrowLeft', at(11, 16), true)).toBe('2026-12-17')
  expect(move('ArrowUp')).toBe('2026-12-09')
  expect(move('ArrowDown')).toBe('2026-12-23')
  expect(move('Home')).toBe('2026-12-14')
  expect(move('End')).toBe('2026-12-20')
  expect([move('Home', at(11, 16), false, 7), move('End', at(11, 16), false, 7)], 'a Sunday week').toEqual(['2026-12-13', '2026-12-19'])
  expect(move('ArrowUp', at(11, 3)), 'a week up would leave the range').toBe('2026-12-03')
  expect(move('ArrowRight', at(11, 31))).toBe('2026-12-31')
  expect(move('Home', at(11, 2)), 'the week starts before the range').toBe('2026-12-01')
  expect(move('End', at(11, 30))).toBe('2026-12-31')
  expect(move('PageDown'), 'no travel, no month after').toBeUndefined()
  expect(move('Enter')).toBeUndefined()
})

test('the keys with travel go on into the month before and after, and Page Up and Page Down keep the date or take the month\'s last', () => {
  const start = at(11, 1)
  const end = at(12, 1)
  const move = (key: string, from: number, rightToLeft = false) => dateOf(moveDay(key, from, { start, end, rightToLeft, first: 7, travel: true })!)
  expect(move('ArrowRight', at(11, 31))).toBe('2027-01-01')
  expect(move('ArrowLeft', at(11, 1), true)).toBe('2026-12-02')
  expect(move('ArrowRight', at(11, 1), true)).toBe('2026-11-30')
  expect(move('ArrowUp', at(11, 3))).toBe('2026-11-26')
  expect(move('PageUp', at(11, 16))).toBe('2026-11-16')
  expect(move('PageDown', at(11, 16))).toBe('2027-01-16')
  expect(move('PageUp', new Date(2027, 2, 31).getTime())).toBe('2027-02-28')
  expect(move('Home', at(11, 2)), 'Home and End stay in the month').toBe('2026-12-01')
  expect(move('End', at(11, 30))).toBe('2026-12-31')
  expect(dateOf(moveDay('PageDown', new Date(2037, 11, 5).getTime(), { start, end, travel: true })!), 'never past what AniList can be asked').toBe('2037-12-05')
})

test('a week at a time goes through each week of a month as the month draws it, a week shared by two months once with each', () => {
  const step = (day: number, forward: boolean) => dateOf(stepWeek(day, forward, 7))
  // December 2026 in Sunday weeks: 1 to 5, 6 to 12, 13 to 19, 20 to 26, 27 to 31; January 2027: 1 to 2, 3 to 9
  expect(step(at(11, 16), true)).toBe('2026-12-23')
  expect(step(at(11, 24), true), 'the same weekday, the month\'s last day where the week is short').toBe('2026-12-31')
  expect(step(at(11, 29), true), 'from the last week, the first day of the month after').toBe('2027-01-01')
  expect(step(at(12, 1), true)).toBe('2027-01-08')
  expect(step(at(12, 2), false), 'from the first week, the last day of the month before').toBe('2026-12-31')
  expect(step(at(11, 9), false), 'the month\'s first day where the week before starts in the month before').toBe('2026-12-02')
  expect(step(at(11, 1), false)).toBe('2026-11-30')
})

test('the day chosen first: today in today\'s month, else the first day with a release, else the first day', () => {
  const release = (time: number): Release => ({ uri: 'anilist:1', title: 'a', episode: 1, at: time, listed: false })
  const releases = [release(at(11, 30, 9)), release(at(12, 6, 22)), release(at(12, 20, 1))]
  expect(dateOf(firstChoice(at(11, 1), at(12, 1), at(11, 16, 18), releases))).toBe('2026-12-16')
  expect(dateOf(firstChoice(at(12, 1), new Date(2027, 1, 1).getTime(), at(11, 16, 18), releases))).toBe('2027-01-06')
  expect(dateOf(firstChoice(new Date(2027, 1, 1).getTime(), new Date(2027, 2, 1).getTime(), at(11, 16, 18), releases))).toBe('2027-02-01')
})

// Home's frames in rem at 100 percent text, less what the frame keeps (monthFits): 10.8 down
const room = (width: number, height: number, text = 1) => [width / 10 / text, height / 10 / text - 10.8] as const
const layout = (width: number, height: number, weeks = 5, text = 1) => {
  const found = monthLayout(...room(width, height, text), weeks)
  return found && { ...found, row: Math.round(found.row * 100) / 100, cell: Math.round(found.cell * 100) / 100, list: Math.round(found.list * 100) / 100 }
}
/** Today's frames and those of the grid of 10 rem squares (FKN-2350), and the band between them. */
const FRAMES = [[246, 238], [284, 240], [358, 240], [584, 240], [284, 548], [358, 548], [584, 548], [884, 548], [2230, 546], [3526, 1162],
  [308, 320], [318, 318], [478, 318], [318, 638], [478, 638], [400, 473], [640, 360], [700, 349], [498, 632], [755, 520], [1000, 600],
  [1400, 900], [572, 240], [360, 360], [620, 560], [2230, 1100]] as const

test('the month by the room of its days: beside the list on a wide tile, under it elsewhere, compact or roomy, the whole month or a week', () => {
  expect(layout(2230, 546), 'the owner\'s 7 by 2 tile: a line of titles a day').toEqual({ place: 'beside', shape: 'month', row: 8.28, cell: 25.23, density: 'roomy', lines: 1, list: 44 })
  expect(layout(2230, 546, 6), 'a month of six weeks there: drawn alike, its weeks less tall').toEqual({ place: 'beside', shape: 'month', row: 6.9, cell: 25.23, density: 'roomy', lines: 1, list: 44 })
  expect(layout(2230, 546, 5, 1.25), 'at 125 percent').toMatchObject({ place: 'beside', shape: 'month', density: 'compact' })
  expect(layout(2230, 546, 5, 2), 'at 200 percent, the week of titles').toMatchObject({ place: 'beside', shape: 'week', density: 'roomy', lines: 5 })
  expect(layout(1400, 900)).toMatchObject({ place: 'beside', shape: 'month', density: 'roomy', lines: 4 })
  expect(layout(3526, 1162)).toMatchObject({ place: 'beside', shape: 'month', density: 'roomy', lines: 6, list: 44 })
  expect(layout(884, 548), 'days of 8.5 rem: marks').toMatchObject({ place: 'beside', shape: 'month', density: 'compact' })
  expect(layout(1000, 600), 'days of 9.7 rem: titles').toMatchObject({ place: 'beside', shape: 'month', density: 'roomy', lines: 2 })
  expect(layout(584, 548), 'a 2 by 2 tile, the list under').toEqual({ place: 'under', shape: 'month', row: 4.92, cell: 8.34, density: 'compact', lines: 0, list: 0 })
  expect(layout(584, 548, 6), 'six weeks of 44 px, the list giving up its half release').toMatchObject({ place: 'under', shape: 'month', row: 4.4 })
  expect(layout(358, 548, 6), 'a phone\'s two').toMatchObject({ place: 'under', shape: 'month', row: 4.4, density: 'compact' })
  expect(layout(584, 548, 5, 1.25)).toMatchObject({ place: 'under', shape: 'week', row: 5.6 })
  expect(layout(584, 240), 'a 2 by 1 tile: a week beside the list').toMatchObject({ place: 'beside', shape: 'week', density: 'compact', list: 24 })
  expect(layout(640, 360), 'a week of marks beside the list would leave its room empty: over the list').toMatchObject({ place: 'under', shape: 'week', density: 'compact', row: 5.6 })
  expect(layout(884, 548, 5, 1.5)).toMatchObject({ place: 'under', shape: 'week' })
  expect(layout(2230, 546, 5, 1.5), 'a week of titles fills its room beside the list').toMatchObject({ place: 'beside', shape: 'week', density: 'roomy' })
  expect(layout(572, 240), 'the list beside from 572 px, to the hundredth').toMatchObject({ place: 'beside', shape: 'week', cell: 4.4 })
  // the grid of 10 rem squares (FKN-2350), its frames a little smaller than the tiles
  expect(layout(318, 318)).toMatchObject({ place: 'under', shape: 'week', row: 4.4 })
  expect(layout(478, 318)).toMatchObject({ place: 'under', shape: 'week' })
  expect(layout(318, 638, 6)).toMatchObject({ place: 'under', shape: 'month', density: 'compact', row: 5.6 })
  expect(layout(478, 638)).toMatchObject({ place: 'under', shape: 'month', density: 'compact' })
  for (const [width, height] of [[296, 296], [284, 548], [358, 240], [284, 240], [246, 238], [456, 289], [307, 640]] as const) {
    expect(layout(width, height), `${width}x${height}`).toBeUndefined()
  }
})

test('a month of four, five or six weeks is drawn alike in a room: the whole month or a week, its days, its lines of titles and its list', () => {
  for (const text of [1, 1.25, 1.5, 2]) {
    for (const [width, height] of FRAMES) {
      const where = `${width}x${height} at ${text * 100}%`
      const [four, five, six] = [4, 5, 6].map(weeks => layout(width, height, weeks, text))
      if (!six) {
        expect([four, five], where).toEqual([undefined, undefined])
        continue
      }
      const alike = ({ place, shape, cell, density, lines, list }: NonNullable<typeof six>) => ({ place, shape, cell, density, lines, list })
      expect(alike(four!), where).toEqual(alike(six))
      expect(alike(five!), where).toEqual(alike(six))
      const [, tall] = room(width, height, text)
      const drawn = six.shape === 'month' ? 6 : 1
      expect(six.row, `${where}: 44 px weeks`).toBeGreaterThanOrEqual(4.4 - 0.01)
      if (six.place === 'under') expect(tall - 2.4 - drawn * six.row, `${where}: the list keeps its day's line and a release and a half`).toBeGreaterThanOrEqual(3 + 1.5 * 5.6 - 0.01)
      if (six.density === 'roomy') expect(3.6 + six.lines * 2, `${where}: the titles fit six weeks`).toBeLessThanOrEqual(six.row + 0.01)
    }
  }
})

test('the whole month only where six weeks of 44 px fit with a release and a half of the list under them, else a week', () => {
  // weekday letters 2.4 rem, the list's day line and a release and a half 11.4 rem, six weeks 26.4 rem
  expect(monthLayout(40, 2.4 + 11.4 + 6 * 4.4, 5), 'six weeks fit').toMatchObject({ shape: 'month', row: 4.4 })
  expect(monthLayout(40, 2.4 + 11.4 + 6 * 4.4 - 0.1, 5), 'five would, six do not').toMatchObject({ shape: 'week' })
  expect(monthLayout(40, 2.4 + 11.4 + 5 * 4.4, 4), 'four would, six do not').toMatchObject({ shape: 'week' })
  expect(monthLayout(40, 2.4 + 11.4 + 4.4, 6), 'a week').toMatchObject({ shape: 'week', row: 4.4 })
  expect(monthLayout(40, 2.4 + 11.4 + 4.4 - 0.1, 6), 'not a week').toBeUndefined()
  expect(monthLayout(40, 60, 5), 'room to spare: the list has its two and a half releases, the weeks the rest up to 5.6 rem').toMatchObject({ shape: 'month', row: 5.6 })
  expect(monthLayout(40, 2.4 + 17 + 5 * 5, 5)!.row, 'between, the weeks take what the list leaves').toBeCloseTo(5)
})

test('Month is offered from 308 px across where a week and a release and a half of its list fit, at any text size', () => {
  expect(monthFits(30.8, 29)).toBe(true)
  expect(monthFits(30.7, 60), 'seven 44 px days').toBe(false)
  expect(monthFits(45.6, 28.9), 'a week and a release and a half under it').toBe(false)
  expect(monthFits(58.4, 24), 'a week beside the list').toBe(true)
  expect(monthFits(57.2, 17.6)).toBe(true)
  expect(monthFits(57.2, 17.5)).toBe(false)
  expect(monthFits(30.8, 24), 'too narrow for the list beside').toBe(false)
  expect(monthFits(223 / 2, 54.6 / 2), 'the owner\'s tile at 200 percent').toBe(true)
  expect(monthFits(24.6, 23.8)).toBe(false)
})

test('the small month fits beside the list from 62 rem across when every week of the range fits down; the switch holds as many 44 px views as fit beside the settings', () => {
  expect(roomForMonth(62, 11.4 + 5 * 4.4, 5)).toBe(true)
  expect(roomForMonth(61.9, 40, 5)).toBe(false)
  expect(roomForMonth(223, 11.4 + 5 * 4.4 - 0.1, 5)).toBe(false)
  expect(roomForMonth(223, 54.6, 6)).toBe(true)
  expect(switchFits(30.6, 3)).toBe(true)
  expect(switchFits(30.5, 3)).toBe(false)
  expect(switchFits(26, 2)).toBe(true)
  expect(switchFits(25.9, 2)).toBe(false)
})

test('the range rows keep just the requested dates, including seven local days over DST and a year boundary', () => {
  process.env.TZ = 'Europe/Paris'
  const march = rangeGrid(222.4, 34.4, at(2, 23), at(2, 30), 7)!
  expect(march.weeks.map(dates)).toEqual([[23, 24, 25, 26, 27, 28, 29]])
  expect(march.first).toBe(1)
  expect(march.stacked).toBe(true)
  const october = rangeGrid(60, 30, at(9, 22), at(9, 29), 1)!
  expect(october.weeks.map(dates)).toEqual([[22, 23, 24, 25, 26, 27, 28]])
  const december = rangeGrid(36, 28, at(11, 30), at(12, 2), 6)!
  expect(december.weeks.map(dates)).toEqual([[30, 31, 1]])
  expect(moveDay('End', at(11, 30), { start: at(11, 30), end: at(12, 2), first: december.first })).toBe(at(12, 1))
})

test('a compact calendar keeps the list readable above or beside it, and leaves tiny panes to Rows', () => {
  const week = (width: number, height: number) => rangeGrid(width, height, at(11, 14), at(11, 21), 7)
  expect(week(32.4, 24)).toMatchObject({ stacked: true, row: 4.4 })
  expect(week(32.3, 24)).toBeUndefined()
  expect(week(45, 23.9)).toBeUndefined()
  const month = (width: number, height: number) => rangeGrid(width, height, at(11, 1), at(12, 1), 7)
  expect(month(58.4, 54.8)).toMatchObject({ stacked: true })
  expect(month(58.4, 35)).toBeUndefined()
  const wide = month(222.4, 54.6)!
  expect(wide.stacked).toBe(false)
  expect(wide.width).toBeGreaterThan(month(88.4, 54.6)!.width)
  expect(wide.weeks[0]!.map(day => new Date(day).getDay())).toEqual([0, 1, 2, 3, 4, 5, 6])
})
