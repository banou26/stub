import type { ViewerListsSubscription, WidgetListedReleasesSubscription } from '../generated/graphql'
import type { Release } from '../router/calendar/model'
import type { WidgetCategory, WidgetStatus } from './preferences'

import { MediaCategory } from '../generated/graphql'
import { dateOf } from '../router/calendar/model'
import { filmRelease, releasedAtOf, scheduledAt } from '../router/home/episodes'
import { isMovieMedia } from '../router/home/movie'
import { chapterRows } from '../router/home/units'
import { tabOf } from '../router/list/model'
import { ANIME_CATALOGUES } from '../site'
import { isDateOnly, parseReleaseDate } from '../utils/release-date'
import { originsOfUri } from '../utils/uri'
import { isWebtoon, READING_ORIGINS } from '../worker/graph/plugins/origins'

/** A widget window between local midnights, with an exclusive end. */
export type ListedWindow = {
  start: number
  end: number
  categories: readonly WidgetCategory[]
  statuses: readonly WidgetStatus[]
}

type Row = NonNullable<ViewerListsSubscription['viewerLists']>['rows'][number]
type Media = NonNullable<WidgetListedReleasesSubscription['media']>
type Work = { row: Row, book: boolean }

/** The names of the trackers whose list could not be read or asked to be left alone for a while, each once. */
export const unreadOf = (lists?: readonly { state: string, tracker: { name: string } }[] | null) =>
  [...new Set((lists ?? []).filter(list => list.state === 'ERROR' || list.state === 'PAUSED').map(list => list.tracker.name))]

/** Anime formats and catalogue addresses are never generic series, even when the tracker labels a run TV. */
export const isAnime = (uri: string, type?: string | null) =>
  ['ANIME', 'OVA', 'ONA', 'TV_SHORT'].includes(type ?? '') || originsOfUri(uri).some(origin => origin === 'anidb' || ANIME_CATALOGUES.includes(origin))

const bookSection = (book: Parameters<typeof isWebtoon>[0]) => isWebtoon(book) ? 'WEBTOONS' : 'MANGA'

const priority = ({ row }: Work) =>
  row.mediaStatus === 'RELEASING' || row.mediaStatus === 'NOT_YET_RELEASED' ? 0
  : row.mediaStatus === 'FINISHED' || row.mediaStatus === 'CANCELLED' ? 2 : 1

const updated = ({ row }: Work) => Date.parse(row.summary.updatedAt ?? '') || 0

/**
 * A title lookup can reach several catalogues. Share a single budget across the enabled categories, giving each
 * a turn before taking another title from any of them. Prefer ongoing works and recent list edits within a category.
 */
export const listedWorks = (
  books: readonly Row[], videos: readonly Row[], { categories, statuses }: ListedWindow, disabled: readonly string[], limit: number,
) => {
  const groups = new Map<WidgetCategory, Work[]>()
  const readingOff = [...READING_ORIGINS].every(origin => disabled.includes(origin))
  let incomplete = false
  let count = 0
  const add = (row: Row, book: boolean) => {
    const status = tabOf(row.summary.status)
    if (!statuses.includes('ALL') && !statuses.includes('LISTED') && (!status || !statuses.includes(status))) return
    if (book ? row.type === 'NOVEL' : !isMovieMedia(row) && isAnime(row.uri, row.type)) return
    const film = isMovieMedia(row) || (!row.type && !categories.includes('SERIES'))
    // Stub's tracker may only have an address. Let the catalogue decide before excluding such a book.
    const unknown = !row.type || (row.type === 'MANGA' && !row.countryOfOrigin)
    const section = unknown && !categories.includes('MANGA') ? 'WEBTOONS' : bookSection(row)
    const category = book ? section : film ? 'MOVIE' : 'SERIES'
    if (!categories.includes(category)) return
    const enabled = originsOfUri(row.uri).some(origin => !disabled.includes(origin === 'malmanga' ? 'anilist' : origin))
    if (!enabled || (book && readingOff)) {
      incomplete = true
      return
    }
    if (!groups.has(category)) groups.set(category, [])
    groups.get(category)!.push({ row, book })
    count++
  }
  books.forEach(row => add(row, true))
  videos.forEach(row => add(row, false))
  for (const group of groups.values()) group.sort((a, b) => priority(a) - priority(b) || updated(b) - updated(a))
  const works: Work[] = []
  for (let index = 0; index < limit && works.length < count; index++) {
    for (const group of groups.values()) {
      const work = group[index]
      if (work) works.push(work)
      if (works.length === limit) return { works, incomplete, more: count > limit }
    }
  }
  return { works, incomplete, more: false }
}

// Date.parse accepts partial dates and normalizes e.g. February 30. A time without its zone gives no instant.
const releaseTime = (value?: string | null) => {
  if (!value || !/^\d{4}-\d\d-\d\d(?:T.+(?:Z|[+-]\d\d:?\d\d))?$/.test(value)) return
  const day = value.slice(0, 10)
  const date = parseReleaseDate(day)
  if (!date || date.toISOString().slice(0, 10) !== day) return
  if (isDateOnly(value)) {
    const at = new Date(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()).getTime()
    if (dateOf(at) === value) return { at, dateOnly: true }
  } else {
    const instant = parseReleaseDate(value)
    if (instant) return { at: instant.getTime() }
  }
}

/**
 * Only dated installments of this listed work from the window's start on, those after its end included, so that the
 * next one after an empty window can be named. A film has one release even when a source splits it into parts.
 */
export const listedDates = (
  { row, book }: Work, media: Media, { start, categories }: ListedWindow,
  disabled: readonly string[], languages: readonly string[], special: string,
): Release[] => {
  const releases: Release[] = []
  const add = (
    kind: Release['kind'], id: string, date?: string | null, number?: number | null,
    details: Pick<Release, 'subtitle' | 'episodeUri'> = {},
  ) => {
    const time = releaseTime(date)
    if (!time || time.at < start) return
    releases.push({
      ...time, kind, key: `${kind}:${media._id}:${id}`, uri: row.uri, listed: true, status: row.summary.status ?? undefined,
      title: row.summary.title ?? media.titles[0]?.title ?? row.uri, cover: row.summary.cover ?? media.covers[0]?.url,
      episode: number ?? 0, ...details,
    })
  }
  const episodes = media.episodes.flatMap(episode => {
    const handles = episode.handles.filter(handle => !disabled.includes(handle.node.origin))
    return handles.length || !episode.handles.length ? [{ ...episode, handles }] : []
  })
  if (book) {
    const type = media.type ?? row.type
    const countryOfOrigin = media.countryOfOrigin ?? row.countryOfOrigin
    if (type === 'NOVEL' || !categories.includes(bookSection({ type, countryOfOrigin }))) return []
    for (const chapter of chapterRows(episodes.filter(item => item.unit === 'CHAPTER'), languages)) {
      add('chapter', chapter.key, chapter.date, chapter.number, { subtitle: chapter.number == null ? chapter.title || special : undefined })
    }
  } else if (isMovieMedia(media)) {
    if (!categories.includes('MOVIE')) return []
    // Check the source date before filmRelease normalizes UTC midnight to its calendar day.
    const startDate = releaseTime(media.startDate) ? media.startDate : undefined
    add('movie', 'film', filmRelease({ startDate, episode: episodes[0] }).released)
  } else if (categories.includes('SERIES') && media.categories.includes(MediaCategory.Series)
    && !media.categories.includes(MediaCategory.Anime) && !isAnime(media.uri, media.type)) {
    const next = media.nextAiringEpisode ?? row.nextAiringEpisode
    for (const episode of episodes) {
      add('episode', episode._id, scheduledAt(episode, next) ?? releasedAtOf(episode), episode.episodeNumber, { episodeUri: episode.uri ?? undefined })
    }
    if (next && !episodes.some(episode => episode.episodeNumber === next.episodeNumber)) {
      add('episode', String(next.episodeNumber), next.airingAt, next.episodeNumber)
    }
  }
  return releases
}
