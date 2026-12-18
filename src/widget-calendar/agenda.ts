// The Home calendar's rules as data: which releases sit above the time now and which below, how their number fills the
// list, where the small month fits, how its keys move and which notes the list ends with. No component imports, so
// every rule is pinned under vitest.

import type { IntlShape } from 'react-intl'
import type { ListedWork, Release, SeasonWork } from '../router/calendar/model'
import type { Scheduled } from '../router/calendar/schedule'

import { addDays, dayOf } from '../router/calendar/model'
import { monday } from '../router/calendar/navigation'
import { handleUrisOf } from '../utils/uri'

/**
 * The releases of the range [start, end) around the time now, from `releases` soonest first: `earlier` already out,
 * `ahead` still to come, and when the range holds none, `next`, the first release after it that stub knows.
 */
export const agendaOf = (start: number, end: number, releases: readonly Release[], now: number) => {
  const shown = releases.filter(release => release.at >= start && release.at < end)
  return {
    earlier: shown.filter(release => release.at <= now),
    ahead: shown.filter(release => release.at > now),
    next: shown.length ? undefined : releases.find(release => release.at >= end),
  }
}

/**
 * Whether any airing of `schedule` is of a work of `season` or `rows`, matched on its AniList or MyAnimeList id as
 * releasesOf() places it. None is when the season's listing came from stub's bundled data alone, or from nothing:
 * AniList refused it or never answered, and every airing of a work off the lists is left out.
 */
export const airsAny = (season: readonly SeasonWork[], rows: readonly ListedWork[], schedule: readonly Scheduled[]) => {
  const aired = new Set(schedule.flatMap(({ mediaId, idMal }) => [`anilist:${mediaId}`, ...idMal ? [`mal:${idMal}`] : []]))
  return [...season, ...rows].some(({ uri }) => handleUrisOf(uri).some(handle => aired.has(handle)))
}

/** The narrowest column of compact rows and the gap between cards, in rem. */
const COLUMN = 26
const GAP = 1.2
/** A card's cover is at least CARD rem tall, else the releases stay compact rows, and at most POSTER rem. */
const CARD = 9
const POSTER = 44
/** What a card needs beside its cover, in rem: its padding, the gap to the text and the text's own 18 rem. */
const BESIDE = 1.6 + 1.4 + 18
const PADDING = 1.6

/** How releases fill the list: compact rows (`s`) or cards (`m`, and `l` from 18 rem), in `columns` with a `cover` rem tall. */
export type Size = { step: 's' | 'm' | 'l', columns: number, cover: number }

/**
 * How `count` releases fill a list of `width` by `height` rem with no scrolling: the arrangement whose cover is the
 * tallest wins, and of two with the same cover the one leaving fewer empty places. When no cover reaches CARD rem the
 * releases are compact rows in as many COLUMN rem columns as fit. One rule at every count, so three releases are three
 * large cards and ninety are rows.
 */
export const sizeFor = (width: number, height: number, count: number): Size => {
  let best: Size & { empty: number } = { step: 's', columns: Math.max(1, Math.min(count, Math.floor((width + 2 * GAP) / (COLUMN + 2 * GAP)))), cover: 0, empty: 0 }
  for (let columns = 1; columns <= Math.min(count, 8); columns++) {
    const rows = Math.ceil(count / columns)
    const column = (width - (columns - 1) * GAP) / columns
    const room = (height - (rows - 1) * GAP) / rows - PADDING
    // down to a tenth of a rem, past the float error of the sums above (22.4 - 1.6 is 20.799999999999997)
    const cover = Math.floor(Math.min(POSTER, room, (column - BESIDE) * 7 / 5) * 10 + 1e-9) / 10
    const empty = rows * columns - count
    if (cover >= CARD && (cover > best.cover || (cover === best.cover && empty < best.empty))) {
      best = { step: cover >= 18 ? 'l' : 'm', columns, cover, empty }
    }
  }
  return { step: best.step, columns: best.columns, cover: best.cover }
}

/**
 * Whether a small month fits beside the list in a frame of `width` by `height` rem: seven 4.4 rem days and a 26 rem
 * list across, the bar, the weekday names and each of its `weeks` down.
 */
export const roomForMonth = (width: number, height: number, weeks: number) => width >= 62 && height >= 9 + weeks * 4.6

/** The first instant of each day of the whole Monday weeks covering [start, end), week by week. */
export const weeksOf = (start: number, end: number): number[][] => {
  const weeks: number[][] = []
  for (let week = monday(start); week < end; week = addDays(week, 7)) {
    weeks.push(Array.from({ length: 7 }, (_, index) => addDays(week, index)))
  }
  return weeks
}

/**
 * The day a key moves the small month's choice to from `day`: an arrow a day sideways (mirrored right to left) or a
 * week up or down, Home and End to the week's first and last day. A move that would leave [start, end) stays on `day`,
 * and Home and End stop at its ends. Undefined for any other key.
 */
export const moveDay = (key: string, day: number, start: number, end: number, rightToLeft = false) => {
  const last = addDays(end, -1)
  const side = rightToLeft ? -1 : 1
  if (key === 'Home') return Math.max(monday(day), start)
  if (key === 'End') return Math.min(addDays(monday(day), 6), last)
  const step = key === 'ArrowLeft' ? -side : key === 'ArrowRight' ? side : key === 'ArrowUp' ? -7 : key === 'ArrowDown' ? 7 : 0
  if (!step) return
  const target = addDays(day, step)
  return target >= start && target <= last ? target : day
}

/** A day as a release names it: Today in stub's words, yesterday and tomorrow in the browser's (Intl), else its date. */
export const dayName = (intl: IntlShape, day: number, now: number) => {
  const today = dayOf(now)
  if (day === today) return intl.formatMessage({ id: 'Today', defaultMessage: 'Today' })
  const offset = day === addDays(today, 1) ? 1 : day === addDays(today, -1) ? -1 : 0
  if (offset) {
    const word = intl.formatRelativeTime(offset, 'day', { numeric: 'auto' })
    return word.charAt(0).toLocaleUpperCase(intl.locale) + word.slice(1)
  }
  const year = new Date(day).getFullYear() === new Date(now).getFullYear() ? undefined : 'numeric'
  return intl.formatDate(day, { weekday: 'short', day: 'numeric', month: 'short', year })
}

/**
 * What the list says besides its releases: Loading before anything is known; while a list is still read after the
 * wait for it, that the trackers are loading, in place of No releases; with none in the range, No releases and the next
 * release after it; Show more while more listed titles wait; each tracker whose list could not be read, by name; and
 * after a partial answer the line saying some may be missing. Retry comes with a list not read or a partial answer when
 * nothing came. Each line is added to the rest, never in place of it.
 */
export const notesOf = ({ count, settled, incomplete, more, next, waiting = false, unread = [] }: {
  count: number, settled: boolean, incomplete: boolean, more: boolean, next?: Release, waiting?: boolean, unread?: readonly string[],
}) => {
  const loading = !count && !settled
  const none = !count && !loading && !waiting
  return {
    loading,
    waiting: !loading && waiting,
    none,
    next: none ? next : undefined,
    more: !loading && more,
    unread: loading ? [] : unread,
    missing: !loading && incomplete,
    retry: none && (incomplete || unread.length > 0),
  }
}
