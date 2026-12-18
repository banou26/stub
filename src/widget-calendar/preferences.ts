import { readCalendarFilter, watchCalendarFilter } from '../router/calendar/filter'
import { addDays, dateOf, dayOf, SPAN } from '../router/calendar/model'
import { canSelect, periodOf } from '../router/calendar/navigation'
import { settings } from '../settings-store'

/** Home's choices are independent of the full calendar once saved. */
export const WIDGET_CALENDAR_KEY = 'stub.calendar.widget'

/** Categories with a broadcast schedule or dated items on a viewer's lists. */
export const CATEGORIES = ['ANIME', 'MANGA', 'WEBTOONS', 'SERIES', 'MOVIE'] as const
export type WidgetCategory = typeof CATEGORIES[number]

/** ALL and LISTED stand alone. Individual list tabs can be combined. */
export const STATUSES = ['ALL', 'LISTED', 'WATCHING', 'PLANNING', 'PAUSED', 'COMPLETED', 'DROPPED'] as const
export type WidgetStatus = typeof STATUSES[number]

/** Presets follow the local date. Both ends of a custom range are inclusive. */
export type Range = 'today' | 'days' | 'week' | 'month' | { from: string, to: string }

/** Rows, the list beside a small month (Calendar), and the month itself (Month), which draws a month whatever the range. */
export const LAYOUTS = ['rows', 'calendar', 'month'] as const
export type Layout = typeof LAYOUTS[number]

export type Preferences = {
  layout: Layout
  categories: readonly WidgetCategory[]
  statuses: readonly WidgetStatus[]
  range: Range
}

/** The largest window the public schedule reader budgets for, a six-week month grid. */
export const MAX_DAYS = 42

const localDay = (text: string) => {
  const day = new Date(`${text}T00:00:00`).getTime()
  return canSelect(day) && dateOf(day) === text ? day : NaN
}

/** Validate both saved settings and the date fields, including across clock changes. */
export const validCustom = (range: unknown): range is { from: string, to: string } => {
  if (!range || typeof range !== 'object' || !('from' in range) || !('to' in range)
    || typeof range.from !== 'string' || typeof range.to !== 'string') return false
  const start = localDay(range.from)
  const last = localDay(range.to)
  return start <= last && last < addDays(start, MAX_DAYS)
}

/** The exclusive end is always the following local midnight, including on 23-hour days. */
export const windowOf = (range: Range, now: number) => {
  if (typeof range === 'object') return { start: localDay(range.from), end: addDays(localDay(range.to), 1) }
  const start = dayOf(now)
  if (range === 'week') return periodOf('week', start)
  if (range === 'month') {
    const { heading, next } = periodOf('month', start)
    return { start: heading, end: next }
  }
  return { start, end: addDays(start, range === 'today' ? 1 : SPAN) }
}

/** Before customization, keep following the main calendar's list filter. */
const defaults = (): Preferences => ({
  layout: 'rows', categories: ['ANIME'], statuses: [readCalendarFilter()], range: 'days',
})

/**
 * A bad or newer setting must not issue an unbounded schedule request. A view this build does not know, saved by a
 * newer one, draws Rows and keeps the rest; 0.0.145 and the builds before Month read a saved Month as no setting at
 * all, and draw the defaults until the person saves.
 */
export const readPreferences = (): Preferences => {
  try {
    const { categories, statuses, layout, range } = JSON.parse(settings.getItem(WIDGET_CALENDAR_KEY) ?? '{}') as Preferences
    const selected = CATEGORIES.filter(value => Array.isArray(categories) && categories.includes(value))
    const tabs = STATUSES.filter(value => Array.isArray(statuses) && statuses.includes(value))
    if (selected.length && tabs.length &&
      (range === 'days' || range === 'week' || range === 'today' || range === 'month' || validCustom(range))) {
      return {
        layout: LAYOUTS.includes(layout) ? layout : 'rows',
        categories: selected, statuses: tabs[0] === 'ALL' || tabs[0] === 'LISTED' ? [tabs[0]] : tabs, range,
      }
    }
  } catch {}
  return defaults()
}

/** Clear the override to resume following the app's list filter. */
export const savePreferences = (value?: Preferences) => {
  try {
    if (value) settings.setItem(WIDGET_CALENDAR_KEY, JSON.stringify(value))
    else settings.removeItem(WIDGET_CALENDAR_KEY)
  } catch {}
}

/** Refresh an open widget after another tab or account changes its settings. */
export const watchPreferences = (listener: () => void) => {
  const stop = settings.watch(WIDGET_CALENDAR_KEY, listener)
  const stopFilter = watchCalendarFilter(listener)
  return () => {
    stop()
    stopFilter()
  }
}
