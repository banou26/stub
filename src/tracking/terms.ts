// The words and counts a tracking row reads in, by what it tracks: a video is watched in episodes, a book read in
// chapters and volumes. Import free but for the message descriptors, so every rule here is pinned under vitest.

import type { Fields } from './compact'

import { defineMessages, type MessageDescriptor } from 'react-intl'

const WORDS = defineMessages({
  watching: { id: 'Watching#list status', defaultMessage: 'Watching', description: 'list status' },
  rewatching: { id: 'Rewatching#list status', defaultMessage: 'Rewatching', description: 'list status' },
  planToWatch: { id: 'Plan to watch#list status', defaultMessage: 'Plan to watch', description: 'list status' },
  completed: { id: 'Completed#list status', defaultMessage: 'Completed', description: 'list status' },
  paused: { id: 'Paused#list status', defaultMessage: 'Paused', description: 'list status' },
  dropped: { id: 'Dropped#list status', defaultMessage: 'Dropped', description: 'list status' },
  // a book's own, since a language words some as reading where English shares them (Russian Прочитано, not Просмотрено)
  reading: { id: 'Reading#book list status', defaultMessage: 'Reading', description: 'book list status' },
  rereading: { id: 'Rereading#book list status', defaultMessage: 'Rereading', description: 'book list status' },
  planToRead: { id: 'Plan to read#book list status', defaultMessage: 'Plan to read', description: 'book list status' },
  completedBook: { id: 'Completed#book list status', defaultMessage: 'Completed', description: 'book list status' },
  droppedBook: { id: 'Dropped#book list status', defaultMessage: 'Dropped', description: 'book list status' },
  // a list of both's, worded for a show and a book alike (Russian Завершено, where a show's is Просмотрено)
  inProgress: { id: 'In progress#list status, watched or read', defaultMessage: 'In progress', description: 'list status, watched or read' },
  planned: { id: 'Planned#list status, watched or read', defaultMessage: 'Planned', description: 'list status, watched or read' },
  completedEither: { id: 'Completed#list status, watched or read', defaultMessage: 'Completed', description: 'list status, watched or read' },
  droppedEither: { id: 'Dropped#list status, watched or read', defaultMessage: 'Dropped', description: 'list status, watched or read' },
  watched: { id: 'Watched#marked as seen', defaultMessage: 'Watched', description: 'marked as seen' },
  read: { id: 'Read#marked as read', defaultMessage: 'Read', description: 'marked as read' },
  episodes: { id: 'Episodes', defaultMessage: 'Episodes' },
  oneEpisode: { id: 'One episode more', defaultMessage: 'One episode more' },
  chapters: { id: 'Chapters', defaultMessage: 'Chapters' },
  oneChapter: { id: 'One chapter more', defaultMessage: 'One chapter more' },
  volumes: { id: 'Volumes', defaultMessage: 'Volumes' },
  oneVolume: { id: 'One volume more', defaultMessage: 'One volume more' },
})

/** A count a row or a card edits: the entry's field it reads and writes, the row's total it runs to, its word and its +. */
export type Count = { field: 'progress' | 'progressVolumes', total: 'total' | 'volumeTotal', word?: MessageDescriptor, reserve?: MessageDescriptor, more: MessageDescriptor }

/** A count set to `value`, as the fields it writes. */
export const changeOf = (count: Count, value: number): Fields => count.field === 'progress' ? { progress: value } : { progressVolumes: value }

export const EPISODES: Count = { field: 'progress', total: 'total', word: WORDS.episodes, more: WORDS.oneEpisode }
export const CHAPTERS: Count = { field: 'progress', total: 'total', word: WORDS.chapters, more: WORDS.oneChapter }
export const VOLUMES: Count = { field: 'progressVolumes', total: 'volumeTotal', word: WORDS.volumes, more: WORDS.oneVolume }
// Before the format is known reserve the common label's space. Do not show or announce
// Chapters yet, since a novel will turn out to use Volumes.
const UNTOLD: Count = { field: 'progress', total: 'total', reserve: WORDS.chapters, more: WORDS.oneChapter }

/** A medium's words: the six statuses by the list's own names for them, and the toggle of a work in one part. */
export type Terms = { statuses: Record<string, MessageDescriptor>, single: MessageDescriptor }

export const TERMS: Record<'VIDEO' | 'BOOK', Terms> = {
  VIDEO: {
    statuses: { WATCHING: WORDS.watching, REWATCHING: WORDS.rewatching, PLANNING: WORDS.planToWatch, COMPLETED: WORDS.completed, PAUSED: WORDS.paused, DROPPED: WORDS.dropped },
    single: WORDS.watched,
  },
  BOOK: {
    statuses: { WATCHING: WORDS.reading, REWATCHING: WORDS.rereading, PLANNING: WORDS.planToRead, COMPLETED: WORDS.completedBook, PAUSED: WORDS.paused, DROPPED: WORDS.droppedBook },
    single: WORDS.read,
  },
}

/** The statuses of a list holding shows and books alike, as My list's tabs read while it shows both. */
export const EITHER: Terms['statuses'] = {
  WATCHING: WORDS.inProgress, PLANNING: WORDS.planned, COMPLETED: WORDS.completedEither, PAUSED: WORDS.paused, DROPPED: WORDS.droppedEither,
}

/** The count a book's row carries, by its format: a light novel's page leads with its volumes, every other book is read by the chapter. */
export const ROW_COUNT: Record<string, Count> = { MANGA: CHAPTERS, ONE_SHOT: CHAPTERS, NOVEL: VOLUMES }

/** A book as its tracking reads it: its format, none until its details tell it, and how many volumes it has, null while nothing counts them. */
export type Book = { type?: string | null, volumeCount?: number | null }

/** What a work's tracking reads and edits. */
export type Counting = {
  terms: Terms
  /** The count the row carries. */
  row: Count
  /** The counts each tracker's card edits, in this order. */
  card: readonly Count[]
  /** A work in one part: a toggle stands for its counts, on once it reads Completed (a film's Watched, a one-shot's Read). */
  single: boolean
}

/**
 * How a video or a book is tracked. A book's card edits its chapters and, where it has a volume count or its row
 * carries volumes, its volumes: a series AniList counts no volumes for (a webtoon, one still publishing) shows none.
 */
export const countingOf = (book: Book | undefined, movie = false): Counting => {
  if (!book) return { terms: TERMS.VIDEO, row: EPISODES, card: [EPISODES], single: movie }
  const row = book.type ? ROW_COUNT[book.type] ?? CHAPTERS : UNTOLD
  return { terms: TERMS.BOOK, row, card: book.volumeCount || row === VOLUMES ? [CHAPTERS, VOLUMES] : [CHAPTERS], single: book.type === 'ONE_SHOT' }
}
