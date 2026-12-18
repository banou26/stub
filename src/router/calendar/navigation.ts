import { addDays, dateOf, dayOf, SPAN } from './model'

/** The rolling view and the two views backed by a range of scheduled airings. */
export const VIEWS = ['days', 'week', 'month'] as const
export type CalendarView = typeof VIEWS[number]

/** An old calendar link, including one with a week offset, opens the rolling view. */
export const viewOf = (search: string): CalendarView => {
  const view = new URLSearchParams(search).get('view')
  return view === 'week' || view === 'month' ? view : 'days'
}

/** Leave room at both ends of AniList's signed 32-bit seconds for the weeks crossing a year boundary. */
export const canSelect = (day: number) => {
  const year = new Date(day).getFullYear()
  return year >= 1902 && year <= 2037
}

/** Read a date as local midnight. Invalid dates, including a day normalized into the next month, follow today. */
export const selectedDay = (search: string, now: number) => {
  const text = new URLSearchParams(search).get('date')
  if (text && /^\d{4}-\d{2}-\d{2}$/.test(text)) {
    const day = new Date(`${text}T00:00:00`).getTime()
    if (canSelect(day) && dateOf(day) === text) return day
  }
  return dayOf(now)
}

/** Change view or date without carrying a different view's offset, or losing unrelated query parameters. */
export const viewSearch = (search: string, view: CalendarView, day?: number) => {
  const params = new URLSearchParams(search)
  params.delete('week')
  if (view === 'days') params.delete('view')
  else params.set('view', view)
  if (view !== 'days' && day !== undefined && canSelect(day)) params.set('date', dateOf(day))
  else params.delete('date')
  const query = params.toString()
  return query ? `?${query}` : ''
}

/** The first instant of the Monday on or before `day`. */
export const monday = (day: number) => addDays(day, -((new Date(day).getDay() + 6) % SPAN))

/** Whole local weeks covering the selected week or month. The end is the first midnight after the last Sunday. */
export const periodOf = (view: 'week' | 'month', selected: number) => {
  if (view === 'week') {
    const start = monday(selected)
    return { start, end: addDays(start, SPAN), heading: addDays(start, 3), previous: addDays(selected, -SPAN), next: addDays(selected, SPAN) }
  }
  const date = new Date(selected)
  const first = (offset: number) => new Date(date.getFullYear(), date.getMonth() + offset, 1).getTime()
  const next = first(1)
  return { start: monday(first(0)), end: addDays(monday(addDays(next, -1)), SPAN), heading: first(0), previous: first(-1), next }
}
