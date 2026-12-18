// The Home calendar's month as data: the weeks of a month or range in a language's own week, what fits in a frame and
// how, how the keys move and how a week steps. No component imports, so every rule is pinned under vitest.

import type { Release } from '../router/calendar/model'

import { addDays, dayOf } from '../router/calendar/model'
import { canSelect } from '../router/calendar/navigation'

type WeekInfo = { firstDay: number, weekend: readonly number[] }

/**
 * The first day of the week in `locale`, 1 for Monday to 7 for Sunday, and its weekend days, as Intl says; Monday and
 * Saturday and Sunday where the browser cannot say.
 */
export const weekOf = (locale: string): { first: number, weekend: readonly number[] } => {
  try {
    const tag = new Intl.Locale(locale) as Intl.Locale & { getWeekInfo?: () => WeekInfo, weekInfo?: WeekInfo }
    const info = tag.getWeekInfo?.() ?? tag.weekInfo
    if (info && info.firstDay >= 1 && info.firstDay <= 7) return { first: info.firstDay, weekend: info.weekend }
  } catch {}
  return { first: 1, weekend: [6, 7] }
}

/** The first instant of the week holding `day`, in a week starting on `first` (1 for Monday to 7 for Sunday). */
export const weekStart = (day: number, first = 1) => addDays(day, -((new Date(day).getDay() - first % 7 + 7) % 7))

/** The first instant of each day of the whole weeks covering [start, end), week by week. */
export const weeksOf = (start: number, end: number, first = 1): number[][] => {
  const weeks: number[][] = []
  for (let week = weekStart(start, first); week < end; week = addDays(week, 7)) {
    weeks.push(Array.from({ length: 7 }, (_, index) => addDays(week, index)))
  }
  return weeks
}

/** The month holding `day`, from its first midnight to the next month's. */
export const monthOf = (day: number) => {
  const date = new Date(day)
  return { start: new Date(date.getFullYear(), date.getMonth(), 1).getTime(), end: new Date(date.getFullYear(), date.getMonth() + 1, 1).getTime() }
}

/**
 * The day a key moves a month's focus to from `day`: an arrow a day sideways (mirrored right to left) or a week up or
 * down, Home and End to the week's first and last day of [start, end). Without `travel` a move that would leave
 * [start, end) stays on `day`; with it the arrows go on into the next month, and Page Up and Page Down go to the same
 * date of the month before or after, or its last day. Undefined for any other key.
 */
export const moveDay = (key: string, day: number, { start, end, rightToLeft = false, first = 1, travel = false }: {
  start: number, end: number, rightToLeft?: boolean, first?: number, travel?: boolean,
}) => {
  const last = addDays(end, -1)
  if (key === 'Home') return Math.max(weekStart(day, first), start)
  if (key === 'End') return Math.min(addDays(weekStart(day, first), 6), last)
  if (travel && (key === 'PageUp' || key === 'PageDown')) {
    const date = new Date(day)
    const month = date.getMonth() + (key === 'PageUp' ? -1 : 1)
    const target = new Date(date.getFullYear(), month, Math.min(date.getDate(), new Date(date.getFullYear(), month + 1, 0).getDate())).getTime()
    return canSelect(target) ? target : day
  }
  const side = rightToLeft ? -1 : 1
  const step = key === 'ArrowLeft' ? -side : key === 'ArrowRight' ? side : key === 'ArrowUp' ? -7 : key === 'ArrowDown' ? 7 : 0
  if (!step) return
  const target = addDays(day, step)
  if (travel) return canSelect(target) ? target : day
  return target >= start && target <= last ? target : day
}

/**
 * The day the week before or after the one of `day` is drawn at, when the month is drawn a week at a time: each week
 * of a month as the month draws it, so a week shared by two months is drawn twice, once with each month's days. The
 * same weekday where it is in the month, else the month's nearest day; from the month's first or last week, the last
 * day of the month before or the first day of the month after.
 */
export const stepWeek = (day: number, forward: boolean, first = 1) => {
  const { start, end } = monthOf(day)
  const week = weekStart(day, first)
  if (forward) return addDays(week, 7) < end ? Math.min(addDays(day, 7), addDays(end, -1)) : end
  return week > start ? Math.max(addDays(day, -7), start) : addDays(start, -1)
}

/** The day chosen in [start, end) until the person chooses one: today, else the first day with a release, else the first. */
export const firstChoice = (start: number, end: number, now: number, releases: readonly Release[]) => {
  const today = dayOf(now)
  if (today >= start && today < end) return today
  const held = releases.find(release => release.at >= start && release.at < end)
  return held ? dayOf(held.at) : start
}

/** A day is a 44 px target, 4.4 rem each way: seven need 30.8 rem across. */
const DAY = 4.4
/** The weekday letters over the month. */
const WEEKDAYS = 2.4
/** The list under the month: the line of its day and two releases. */
const UNDER = 12.4
/** The list beside the month: at least 24 rem, at most 44 rem, else 30 percent of the room, past a 1.6 rem hairline and gap. */
const BESIDE = 24
const BESIDE_MAX = 44
const SHARE = 0.3
const SEPARATE = 1.6
/** The list goes beside the month in a room at least this much wider than it is tall, where it has its 24 rem. */
const WIDE = 1.3
/** A day's number with the air above and below it, and a line of chips under it, in rem. */
const NUMBER = 3.6
const CHIP = 2
/** A chip's title reads from 7 rem across. */
const CHIP_WIDTH = 7
/** Under the month, the tallest compact week, and the tallest roomy one, three lines of chips. */
const COMPACT = 5.6
const ROOMY = NUMBER + 3 * CHIP

/** How a month is drawn, in rem: see monthLayout(). */
export type MonthLayout = {
  place: 'under' | 'beside', shape: 'month' | 'week', row: number, cell: number, density: 'compact' | 'roomy', lines: number, list: number,
}

/**
 * How a month of `weeks` weeks and the chosen day's list share a room of `width` by `height` rem, or undefined where not
 * even one week of 4.4 rem days fits with two releases of the list under it. The list goes beside the month (`list` rem
 * wide) in a wide room and under it elsewhere. The whole month is drawn where each of its weeks gets 4.4 rem, else the
 * week of the chosen day (`shape`). A day is `cell` rem across: compact, a number and the marks under it, or roomy where
 * it is 7 rem across and has room for two lines of chips under its number, `lines` of them: with one, a day of two
 * releases would show their count alone. Weeks fill the room beside the list (`row` rem each); under it a compact week
 * is at most 5.6 rem tall and a roomy one has at most three lines, and the list has the rest.
 */
export const monthLayout = (width: number, height: number, weeks: number): MonthLayout | undefined => {
  const beside = width >= 7 * DAY + SEPARATE + BESIDE && width >= height * WIDE
  const list = beside ? Math.min(BESIDE_MAX, Math.max(BESIDE, width * SHARE)) : 0
  const cell = (width - (beside ? list + SEPARATE : 0)) / 7
  const room = height - WEEKDAYS - (beside ? 0 : UNDER)
  // a hundredth of a rem, past the float error of the sums above
  if (cell < DAY - 0.01 || room < DAY - 0.01) return undefined
  const rows = room >= weeks * DAY - 0.01 ? weeks : 1
  const fill = room / rows
  const density = cell >= CHIP_WIDTH && fill >= NUMBER + 2 * CHIP - 0.01 ? 'roomy' : 'compact'
  const row = beside ? fill : Math.min(fill, density === 'compact' ? COMPACT : ROOMY)
  const lines = density === 'roomy' ? Math.floor((row - NUMBER) / CHIP + 1e-9) : 0
  return { place: beside ? 'beside' : 'under', shape: rows === weeks ? 'month' : 'week', row, cell, density, lines, list }
}

/** What a frame keeps from the month's room: its padding net of the month's own, the bar and the month's name. */
const FRAME_WIDTH = 0.8
const FRAME_HEIGHT = 0.4 + 5.2 + 4.8

/** Whether Month draws anything in a frame of `width` by `height` rem: else it draws Rows, and is not offered. */
export const monthFits = (width: number, height: number) => monthLayout(width - FRAME_WIDTH, height - FRAME_HEIGHT, 1) !== undefined

/**
 * Whether a small month fits beside the list in a frame of `width` by `height` rem: seven 4.4 rem days and a 26 rem
 * list across, the bar, the month's name, the weekday names and each of its `weeks` down.
 */
export const roomForMonth = (width: number, height: number, weeks: number) => width >= 62 && height >= 11.4 + weeks * DAY

/**
 * Whether the bar holds the switch of `count` views, each a 44 px segment, beside the settings button and 10 rem of its
 * words; else the views are chosen in the settings alone.
 */
export const switchFits = (width: number, count: number) => width >= 1.6 + 14 + 0.8 + count * DAY + (count - 1) * 0.2 + 0.6 - 0.01
