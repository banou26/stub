// The My list page as data: its tabs and their counts, the title filter and the sorts, and what a + writes.
// Pure but for tracking's own rules, so it is pinned under vitest.

import type { CompactTracking, Fields } from '../../tracking/compact'

import { patchFor, rowOf, targetOf } from '../../tracking/compact'
import { changeOf, countingOf } from '../../tracking/terms'
import { isMovieMedia } from '../home/movie'

/** One work on the lists, as the page reads it off `viewerLists`. */
export type ListedRow = CompactTracking & {
  uri: string
  episodeCount?: number | null
  type?: string | null
  /** A book's volume count, where a list names one. */
  volumeCount?: number | null
  /** A row of the viewer's reading lists, which the page asked apart from the watched ones. */
  book?: boolean
  summary: {
    status?: string | null
    progress?: number | null
    progressVolumes?: number | null
    score?: number | null
    episodeCount?: number | null
    updatedAt?: string | null
    title?: string | null
  }
}

/** The tabs, in their order. Watching holds Rewatching too, and All every row. */
export const TABS = ['WATCHING', 'PLANNING', 'COMPLETED', 'PAUSED', 'DROPPED', 'ALL'] as const
export type Tab = typeof TABS[number]

/** What the page lists, by the medium control: every work, the ones watched, or the ones read. */
export const MEDIA = ['ALL', 'VIDEO', 'BOOK'] as const
export type Shown = typeof MEDIA[number]

/** The rows `shown` lists. */
export const rowsOf = <R extends ListedRow>(rows: readonly R[], shown: Shown): readonly R[] =>
  shown === 'ALL' ? rows : rows.filter(row => !!row.book === (shown === 'BOOK'))

/** How many works each place of the medium control lists. */
export const mediumCounts = (rows: readonly ListedRow[]): Record<Shown, number> => {
  const books = rows.filter(row => row.book).length
  return { ALL: rows.length, VIDEO: rows.length - books, BOOK: books }
}

/** The tab a status files a row under, or none but All for a row with no status. */
export const tabOf = (status: string | null | undefined): Tab | undefined =>
  status === 'REWATCHING' ? 'WATCHING'
  : status && status !== 'ALL' && (TABS as readonly string[]).includes(status) ? status as Tab
  : undefined

export const tabCounts = (rows: readonly ListedRow[]): Record<Tab, number> => {
  const counts = Object.fromEntries(TABS.map(tab => [tab, 0])) as Record<Tab, number>
  for (const row of rows) {
    counts.ALL++
    const tab = tabOf(row.summary.status)
    if (tab) counts[tab]++
  }
  return counts
}

export const SORTS = ['updated', 'title', 'score', 'progress'] as const
export type Sort = typeof SORTS[number]

/**
 * How a row is counted: a video in episodes, a book in chapters, a light novel in volumes, out of the count a list names
 * (tracking/terms.ts `countingOf`). `single` is a film or a one-shot, `value` how far the lists say it is.
 */
export const countOfRow = (row: ListedRow) => {
  const counting = countingOf(row.book ? { type: row.type } : undefined, isMovieMedia(row))
  const current = rowOf(row, row.episodeCount, row.book ? row.volumeCount ?? null : undefined)
  return { ...counting, current, value: current[counting.row.field] ?? 0, total: current[counting.row.total] ?? null }
}

const numberOf = (row: ListedRow, sort: Exclude<Sort, 'title'>) => {
  const value = sort === 'updated' ? Date.parse(row.summary.updatedAt ?? '') : sort === 'score' ? row.summary.score : row.summary[countOfRow(row).row.field]
  return value == null || Number.isNaN(value) ? undefined : value
}

/**
 * The rows of `tab` whose title holds `term`, in `sort`'s order: most recently updated, highest scored or
 * furthest along by its own count first, titles A to Z. A row with no value for the sort goes last whichever
 * it is, and a tie goes by title.
 */
export const shownRows = <R extends ListedRow>(
  rows: readonly R[],
  { tab, term, sort, locale }: { tab: Tab, term: string, sort: Sort, locale: string },
): R[] => {
  const needle = term.trim().toLocaleLowerCase(locale)
  const collator = new Intl.Collator(locale)
  const byTitle = (a: ListedRow, b: ListedRow) => {
    const [left, right] = [a.summary.title, b.summary.title]
    return !left || !right ? Number(!left) - Number(!right) : collator.compare(left, right)
  }
  return rows
    .filter(row => (tab === 'ALL' || tabOf(row.summary.status) === tab) && (row.summary.title ?? '').toLocaleLowerCase(locale).includes(needle))
    .sort((a, b) => {
      if (sort === 'title') return byTitle(a, b)
      const [left, right] = [numberOf(a, sort), numberOf(b, sort)]
      if (left === undefined || right === undefined) return Number(left === undefined) - Number(right === undefined) || byTitle(a, b)
      return right - left || byTitle(a, b)
    })
}

/** Whether a row offers its +: a Watching or Rewatching row with one of its count left past `progress`. */
export const offersOneMore = (row: ListedRow, progress?: number) => {
  const { value, total } = countOfRow(row)
  return tabOf(row.summary.status) === 'WATCHING' && (total == null || (progress ?? value) < total)
}

/**
 * What `change` writes, by tracker: to every tracker of the row the title row would write it to by the viewer's
 * choices in `stored` (tracking/compact-prefs.ts), held back from one that counts other episodes than the row.
 */
export const patchesOf = (row: ListedRow, stored: Record<string, boolean>, change: Fields): Record<string, Fields> => {
  const { current } = countOfRow(row)
  const patches: Record<string, Fields> = {}
  for (const answer of row.answers) {
    const target = targetOf(answer, stored[answer.tracker.id])
    if (target.kind !== 'check' || !target.sendable) continue
    const patch = patchFor(answer, change, { ...current, ...change })
    if (patch) patches[answer.tracker.id] = patch
  }
  return patches
}

/** What a + writes, by tracker: one of what the row counts past `progress`, the row's own unless given. */
export const oneMore = (row: ListedRow, stored: Record<string, boolean>, progress?: number): Record<string, Fields> => {
  const { row: count, value } = countOfRow(row)
  return patchesOf(row, stored, changeOf(count, (progress ?? value) + 1))
}
