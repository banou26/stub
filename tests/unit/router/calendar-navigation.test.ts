import { afterEach, expect, test } from 'vite-plus/test'

import { dateOf, daysFrom } from '../../../src/router/calendar/model'
import { canSelect, periodOf, selectedDay, viewOf, viewSearch } from '../../../src/router/calendar/navigation'

const zone = process.env.TZ
afterEach(() => {
  if (zone === undefined) delete process.env.TZ
  else process.env.TZ = zone
})

const midnight = (date: string) => new Date(`${date}T00:00:00`).getTime()

test('a date and view survive a preview, and switching views drops unrelated offsets only', () => {
  process.env.TZ = 'America/Los_Angeles'
  const now = Date.UTC(2026, 11, 17, 1)
  const chosen = midnight('2026-12-20')
  expect(viewOf('week=2')).toBe('days')
  expect(viewOf('view=unknown')).toBe('days')
  const month = viewSearch('trace=1&week=2', 'month', chosen)
  expect(month).toBe('?trace=1&view=month&date=2026-12-20')
  expect(viewOf(month)).toBe('month')
  expect(selectedDay(month, now)).toBe(chosen)
  const week = viewSearch(month, 'week')
  expect(week).toBe('?trace=1&view=week')
  expect(viewOf(week)).toBe('week')
  expect(dateOf(selectedDay(week, now))).toBe('2026-12-16')
  expect(viewSearch(month, 'days')).toBe('?trace=1')
  expect(viewSearch('view=week&date=2026-12-20', 'days')).toBe('')
})

test('only real dates with a full grid inside the schedule range are selectable', () => {
  process.env.TZ = 'Asia/Tokyo'
  const today = midnight('2026-12-16')
  for (const date of ['1901-12-31', '2038-01-01', '2027-02-29', '2026-09-31', '2026-1-01', '2026-00-00', '2026-01-01Z', '']) {
    expect(selectedDay(`date=${date}`, today), date).toBe(today)
  }
  expect(dateOf(selectedDay('date=2028-02-29', today))).toBe('2028-02-29')
  expect(canSelect(periodOf('month', midnight('1902-01-01')).previous)).toBe(false)
  expect(canSelect(periodOf('month', midnight('2037-12-31')).next)).toBe(false)
})

test('week starts on Monday even on a Sunday, with the heading in the month of its Thursday', () => {
  const { start, end, previous, next, heading } = periodOf('week', midnight('2027-01-03'))
  expect([start, end, previous, next, heading].map(dateOf)).toEqual(['2026-12-28', '2027-01-04', '2026-12-27', '2027-01-10', '2026-12-31'])
  expect(periodOf('week', start).start).toBe(start)
})

test('a month fills only its four, five or six weeks and steps from the first, including after the 31st', () => {
  for (const [selected, first, after, count] of [
    ['2027-02-14', '2027-02-01', '2027-03-01', 28],
    ['2026-12-16', '2026-11-30', '2027-01-04', 35],
    ['2027-05-31', '2027-04-26', '2027-06-07', 42],
    ['2028-02-29', '2028-01-31', '2028-03-06', 35],
  ] as const) {
    const { start, end } = periodOf('month', midnight(selected))
    expect([dateOf(start), dateOf(end), daysFrom(start, [], end).length], selected).toEqual([first, after, count])
  }
  const { previous, next } = periodOf('month', midnight('2027-01-31'))
  expect([dateOf(previous), dateOf(next)]).toEqual(['2026-12-01', '2027-02-01'])
})

test('clock changes change the number of hours without changing local week and month boundaries', () => {
  process.env.TZ = 'Europe/Paris'
  for (const [date, hours] of [['2026-03-29', 167], ['2026-10-25', 169]] as const) {
    const week = periodOf('week', midnight(date))
    expect(week.end - week.start).toBe(hours * 3_600_000)
    const month = periodOf('month', midnight(date))
    expect(new Date(month.start).getHours()).toBe(0)
    expect(new Date(month.end).getHours()).toBe(0)
    expect(daysFrom(month.start, [], month.end).every(({ day }) => new Date(day).getHours() === 0)).toBe(true)
  }
})
