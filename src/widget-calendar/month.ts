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
/** A day's line of the list, and the room counted for one of its releases, in rem: a release with its cover is 6.2. */
const LINE = 3
const EVENT = 5.6
/**
 * The list under the month: its day's line and the room of two and a half releases where the room allows, about two
 * and a quarter with their covers, and never less than the line and the room of one and a half, about one and a third,
 * so a further release always shows that the list goes on.
 */
const UNDER = LINE + 2.5 * EVENT
const UNDER_LEAST = LINE + 1.5 * EVENT
/** The list beside the month: at least 24 rem, at most 44 rem, else 30 percent of the room, past 2.4 rem of air. */
const BESIDE = 24
const BESIDE_MAX = 44
const SHARE = 0.3
const SEPARATE = 2.4
/**
 * The list goes beside the month in a room at least this much wider than it is tall, where it has its 24 rem: a 2 by 2
 * tile's room, 1.33 to 1, keeps it under the month, where its days are wide.
 */
const WIDE = 1.5
/** A day's number with the air above and below it, and a line of chips under it, in rem. */
const NUMBER = 3.6
const CHIP = 2
/** A chip's title reads from 6 rem across, beside the count of the rest: a day of 9.5 rem. */
const CHIP_WIDTH = 9.5
/** Under the month, the tallest compact week, and the tallest roomy one, three lines of chips. */
const COMPACT = 5.6
const ROOMY = NUMBER + 3 * CHIP
/** The most weeks a month spans: what a room draws is decided for them, so every month of a tile is drawn alike. */
const WEEKS = 6

/** How a month is drawn, in rem: see monthLayout(). */
export type MonthLayout = {
  place: 'under' | 'beside', shape: 'month' | 'week', row: number, cell: number, density: 'compact' | 'roomy', lines: number, list: number,
}

/** The month in a room as monthLayout() draws it with the list beside or under it, or undefined where it does not fit. */
const arrange = (width: number, height: number, weeks: number, beside: boolean): MonthLayout | undefined => {
  const list = beside ? Math.min(BESIDE_MAX, Math.max(BESIDE, width * SHARE)) : 0
  const cell = (width - (beside ? list + SEPARATE : 0)) / 7
  const room = height - WEEKDAYS
  const spare = room - (beside ? 0 : UNDER_LEAST)
  if (cell < DAY - 0.01 || spare < DAY - 0.01) return undefined
  const month = spare >= WEEKS * DAY - 0.01
  const week = (count: number) => beside ? room / count : Math.max(DAY, (room - UNDER) / count)
  const fill = week(month ? WEEKS : 1)
  const density = cell >= CHIP_WIDTH && fill >= NUMBER + CHIP - 0.01 ? 'roomy' : 'compact'
  const tallest = beside ? Infinity : density === 'compact' ? COMPACT : ROOMY
  const lines = density === 'roomy' ? Math.floor((Math.min(fill, tallest) - NUMBER) / CHIP + 1e-9) : 0
  const row = Math.min(week(month ? weeks : 1), tallest)
  return { place: beside ? 'beside' : 'under', shape: month ? 'month' : 'week', row, cell, density, lines, list }
}

/**
 * How a month of `weeks` weeks and the chosen day's list share a room of `width` by `height` rem, or undefined where
 * not even one week of 4.4 rem days fits with the room of a release and a half of the list under it. The list goes
 * beside the month (`list` rem wide) in a wide room and under it elsewhere, and under a week of marks wherever it fits
 * there, as such a week beside it leaves most of its room empty. Everything but the height of a week is decided for a
 * month of six weeks, so a month of four, five or six weeks is drawn alike in one room: the whole month where six weeks
 * of 4.4 rem fit, the list under it giving up room down to that of a release and a half first, else the week of the
 * chosen day (`shape`); each day `cell` rem across, compact (a number and the marks under it), or roomy where it is 7
 * rem across and six weeks leave room for a line of chips under its number, `lines` of them. Weeks fill the room beside
 * the list (`row` rem each); under it a compact week is at most 5.6 rem tall and a roomy one has at most three lines,
 * and the list has the rest.
 */
export const monthLayout = (width: number, height: number, weeks: number): MonthLayout | undefined => {
  // a hundredth of a rem, past the float error of the sums here
  const wide = width >= 7 * DAY + SEPARATE + BESIDE - 0.01 && width >= height * WIDE
  const beside = wide ? arrange(width, height, weeks, true) : undefined
  return beside && (beside.shape === 'month' || beside.density === 'roomy') ? beside : arrange(width, height, weeks, false) ?? beside
}

/** What a frame keeps from the month's room: its padding over the bar, the bar and the month's name. */
const FRAME_HEIGHT = 0.4 + 5.2 + 5.2

/**
 * Whether Month draws anything in a frame of `width` by `height` rem, its days spanning the frame's whole width: else it
 * draws Rows, and is not offered.
 */
export const monthFits = (width: number, height: number) => monthLayout(width, height - FRAME_HEIGHT, 1) !== undefined

/**
 * Whether a small month fits beside the list in a frame of `width` by `height` rem: seven 4.4 rem days and a 26 rem
 * list across, the bar, the month's name, the weekday names and each of its `weeks` down.
 */
export const roomForMonth = (width: number, height: number, weeks: number) => width >= 62 && height >= 11.4 + weeks * DAY

/** The Calendar view keeps one week together, even when its first day differs from the locale's.
 * Keep longer ranges aligned to the local week, with the list beside them or below on tall tiles.
 * Sizes are in rem. Reserve the bar, month heading, weekday line, gap and one release below. */
export const rangeGrid = (width: number, height: number, start: number, end: number, first: number) => {
  const short = end <= addDays(start, 7)
  const lead = short ? new Date(start).getDay() || 7 : first
  const weeks = weeksOf(start, end, lead)
  if (short) weeks[0] = weeks[0]!.filter(day => day < end)
  const columns = weeks[0]!.length
  const across = width - 1.6
  const header = 5.6 + 3.6 + 2
  const above = height - header - .8 - 7.6
  const fitsAbove = across >= DAY * columns - .01 && above >= DAY * weeks.length - .01
  const fitsBeside = roomForMonth(width, height, weeks.length)
  if (!fitsAbove && !fitsBeside) return
  const stacked = fitsAbove && (short || !fitsBeside)
  const gridWidth = stacked ? across : Math.max(7 * DAY, Math.min(70, across * .36))
  const heightPerWeek = (stacked ? above : height - 11.4) / weeks.length
  const row = Math.max(DAY, Math.min(heightPerWeek, stacked ? 6 : 7.2))
  const cell = gridWidth / columns
  const weekday: 'long' | 'short' | 'narrow' = cell >= 16 ? 'long' : cell >= 7 ? 'short' : 'narrow'
  return { first: lead, weeks, stacked, width: gridWidth, row, weekday }
}

/**
 * Whether the bar holds the switch of `count` views, each a 44 px segment, beside the settings button and 10 rem of its
 * words; else the views are chosen in the settings alone.
 */
export const switchFits = (width: number, count: number) => width >= 1.6 + 14 + 0.8 + count * DAY + (count - 1) * 0.2 + 0.6 - 0.01
