// The release calendar as data: the releases stub knows of, from the season's listing and the viewer's lists, the days
// they fall on in the viewer's own zone, the filter and the steps. No component imports, so every rule is pinned under
// vitest.

import type { Scheduled } from './schedule'
import type { DisplayTitle } from '../../utils/title-preference'

import { tabOf } from '../list/model'
import { handleUrisOf } from '../../utils/uri'

/** An episode's air time, as AniList's next episode reads. */
export type Airing = { episodeNumber: number, airingAt: string }

/** A dated release. Episodes have a time by default. Chapters and films can have just a local date. */
export type Release = {
  uri: string
  title: string
  titles?: readonly DisplayTitle[]
  cover?: string
  episode: number
  episodeUri?: string
  at: number
  listed: boolean
  status?: string
  kind?: 'episode' | 'chapter' | 'movie'
  dateOnly?: boolean
  subtitle?: string
  /** A publisher's stable chapter id when several chapters share a number. */
  key?: string
}

/** A work of the season's listing, as the calendar asks it. */
export type SeasonWork = { uri: string, titles: readonly DisplayTitle[], covers: readonly { url: string }[], nextAiringEpisode?: Airing | null }

/** A work on the viewer's lists, as a `viewerLists` row reads. */
export type ListedWork = { uri: string, nextAiringEpisode?: Airing | null, summary: { status?: string | null, title?: string | null, cover?: string | null } }

/** What stub's merged data says of a listed work's next episode, for a list that names none (MyAnimeList's, stub's own). */
export type StoredWork = { nextAiringEpisode?: Airing | null }

/**
 * Every release stub knows of, soonest first: the next episode of each work of the season and of each work on the
 * viewer's lists, from the list's own schedule or, where the list names none, from `stored`. A work both listed and in
 * the season is one release, matched on any id the two share, and keeps its list status. A week or month also has
 * the public schedule: join it here, on the device, using its MyAnimeList ids to place a row named by that id alone.
 * The schedule's time wins over an older next episode, which still fills a gap when the schedule is incomplete.
 */
export const releasesOf = (
  season: readonly SeasonWork[],
  rows: readonly ListedWork[],
  stored: Readonly<Record<string, StoredWork | undefined>> = {},
  schedule: readonly Scheduled[] = [],
): Release[] => {
  const times = new Map<string, Map<number, number>>()
  const aliases = new Map<string, string>()
  for (const { mediaId, idMal, episode, at } of schedule) {
    const id = `anilist:${mediaId}`
    if (idMal) aliases.set(`mal:${idMal}`, id)
    const episodes = times.get(id) ?? new Map<number, number>()
    episodes.set(episode, at)
    times.set(id, episodes)
  }
  const handles = (uri: string) => handleUrisOf(uri).map(id => aliases.get(id) ?? id)
  const byHandle = new Map<string, ListedWork>()
  for (const row of rows) for (const handle of handles(row.uri)) byHandle.set(handle, row)
  const matched = new Set<ListedWork>()
  const releases: Release[] = []
  // The schedule sometimes links two list rows that the bundled catalogue has not joined yet.
  const seen = new Set<string>()
  const add = (release: Omit<Release, 'episode' | 'at'>, airing: Airing | null | undefined) => {
    const id = times.size ? handles(release.uri).find(handle => times.has(handle)) : undefined
    const episodeAt = (at: number, episode: number) => {
      if (id) {
        const key = `${id}:${episode}`
        if (seen.has(key)) return
        seen.add(key)
      }
      releases.push({ ...release, episode, at })
    }
    if (id) times.get(id)?.forEach(episodeAt)
    const at = airing ? Date.parse(airing.airingAt) : Number.NaN
    if (airing && Number.isFinite(at)) episodeAt(at, airing.episodeNumber)
  }
  const listing = (row: ListedWork | undefined) => row ? { listed: true, ...row.summary.status ? { status: row.summary.status } : {} } : { listed: false }
  for (const work of season) {
    const row = handles(work.uri).map(handle => byHandle.get(handle)).find(Boolean)
    if (row) matched.add(row)
    const cover = work.covers[0]?.url ?? row?.summary.cover ?? undefined
    add({
      uri: work.uri, title: work.titles[0]?.title ?? row?.summary.title ?? work.uri,
      ...work.titles.length > 1 ? { titles: work.titles } : {}, ...cover ? { cover } : {}, ...listing(row),
    }, work.nextAiringEpisode ?? row?.nextAiringEpisode)
  }
  for (const row of rows) {
    if (matched.has(row)) continue
    const cover = row.summary.cover ?? undefined
    add({ uri: row.uri, title: row.summary.title ?? row.uri, ...cover ? { cover } : {}, ...listing(row) }, row.nextAiringEpisode ?? stored[row.uri]?.nextAiringEpisode)
  }
  return releases.sort((a, b) => a.at - b.at || a.title.localeCompare(b.title))
}

/**
 * What the calendar shows: every release stub knows of, the works on the viewer's lists whatever their status, or those
 * Watching (Rewatching with them) or Planning, as My list's tabs file them.
 */
export const FILTERS = ['ALL', 'LISTED', 'WATCHING', 'PLANNING'] as const

export type Filter = typeof FILTERS[number]

/** Whether `filter` shows a release: every one for ALL, a listed one for LISTED, else one its status files under the filter's tab. */
export const shows = (filter: Filter, release: Release) =>
  filter === 'ALL' || (release.listed && (filter === 'LISTED' || tabOf(release.status) === filter))

/** How many days a span holds, and so how far a step goes. */
export const SPAN = 7

/** Midnight in this zone of the day holding `at`: that day's first instant, wherever a clock change put it. */
export const dayOf = (at: number) => {
  const date = new Date(at)
  date.setHours(0, 0, 0, 0)
  return date.getTime()
}

/** The first instant of the day `count` days after the one starting at `day`, counted in calendar days, not hours. */
export const addDays = (day: number, count: number) => {
  const date = new Date(day)
  date.setDate(date.getDate() + count)
  date.setHours(0, 0, 0, 0)
  return date.getTime()
}

/** The first day of the span `offset` steps on from the one starting today. */
export const spanStart = (now: number, offset: number) => addDays(dayOf(now), offset * SPAN)

/** One day of a span: its first instant, and its releases by their time. */
export type Day = { day: number, releases: Release[] }

/**
 * The days from `start` up to `end` (by default a week), including empty days. Count local midnights, since a week
 * crossing a clock change need not be 168 hours long.
 */
export const daysFrom = (start: number, releases: readonly Release[], end = addDays(start, SPAN)): Day[] => {
  const days: Day[] = []
  for (let day = start; day < end;) {
    const next = addDays(day, 1)
    days.push({ day, releases: releases.filter(release => release.at >= day && release.at < next) })
    day = next
  }
  return days
}

/**
 * Which steps lead anywhere from the span `offset` steps on: back only after a step on, since stub knows nothing that
 * already aired; Today only away from today's span; on while a release lies past the span, or while `settled` says the
 * releases are not all known yet, so a listing still out never reads as nothing to come.
 */
export const stepsOf = (now: number, offset: number, releases: readonly Release[], settled = true) => {
  const end = spanStart(now, offset + 1)
  return { previous: offset > 0, today: offset !== 0, next: !settled || releases.some(release => release.at >= end) }
}

/**
 * How many steps on from today's span the calendar's address shows (`?week=2`), so a preview opened from it closes back
 * to that span, after a reload too: today's for none, or for one no step reaches.
 */
export const weekOf = (search: string) => {
  const week = new URLSearchParams(search).get('week') ?? ''
  return /^[1-9]\d{0,2}$/.test(week) ? Number(week) : 0
}

/** `search` naming the span `offset` steps on from today's, beside whatever else it holds: today's names none. */
export const weekSearch = (search: string, offset: number) => {
  const params = new URLSearchParams(search)
  if (offset > 0) params.set('week', String(offset))
  else params.delete('week')
  const query = params.toString()
  return query ? `?${query}` : ''
}

/** A day's date in this zone as `YYYY-MM-DD`, what its `time` element and its `data-day` carry. */
export const dateOf = (day: number) => {
  const date = new Date(day)
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()].map((part, index) => String(part).padStart(index ? 2 : 4, '0')).join('-')
}
