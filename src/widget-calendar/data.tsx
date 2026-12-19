import type { ComponentChildren } from 'preact'
import type { Release } from '../router/calendar/model'
import type { readSchedule } from '../router/calendar/releases'
import type { Clock, Scheduled, Stamp } from '../router/calendar/schedule'
import type { Preferences } from './preferences'

import { useMemo } from 'preact/hooks'

import { releasesOf } from '../router/calendar/model'
import { useAirings } from '../router/calendar/releases'
import { deviceClock, fresh, stamp } from '../router/calendar/schedule'
import { useListedStore } from '../router/home/new-episodes-row'
import { tabOf } from '../router/list/model'
import { airsAny } from './agenda'
import { useListedReleases } from './listed'
import { isAnime, unreadOf } from './listed-data'

const animeRow = (row: { uri: string, type?: string | null }) => isAnime(row.uri, row.type)

/** Dates the widget draws, from the first midnight up to the last. */
export type Window = { start: number, end: number }

type Read = typeof readSchedule

/** How long a window read whole is kept: stub's reader's own five minutes, so a delay announced later still shows. */
const KEPT_MS = 5 * 60_000

/**
 * `read`, keeping every window it read whole for five minutes, while both of `clock`'s clocks say so, as stub's reader
 * keeps its own: Month goes back to any month it read in that time with no request, where stub's reader keeps only its
 * last four windows. A refused or cut read is not kept, so it goes on through `read` from where it stopped, with the
 * options the caller passed.
 */
export const remembered = (read: Read, clock: Clock = deviceClock): Read => {
  let kept: (Window & { entries: Scheduled[], at: Stamp })[] = []
  return async (start, end, signal, options) => {
    kept = kept.filter(window => fresh(window.at, KEPT_MS, clock))
    const held = kept.find(window => window.start <= start && end <= window.end)
    if (held) return { entries: held.entries.filter(({ at }) => start <= at && at < end), incomplete: false }
    const answer = await read(start, end, signal, options)
    if (!answer.incomplete) kept.push({ start, end, entries: answer.entries, at: stamp(clock) })
    return answer
  }
}

/**
 * The season's listing and the public schedule of `window`, read through `read`, once `enabled`. Keep it above what
 * Retry draws afresh.
 */
export const useRangeAirings = ({ start, end }: Window, { categories }: Preferences, enabled: boolean, read: Read) =>
  useAirings(start, end, enabled && categories.includes('ANIME'), read)

export type Airings = ReturnType<typeof useAirings>

/**
 * Every release the saved filters show, soonest first: the window [start, end) and, where stub knows one, releases
 * after it, so that an empty window can name the next one, from `airings` (useRangeAirings) and the viewer's lists.
 * `settled` says every source answered or the wait for the lists is over, `incomplete` that one answered only in part,
 * `waiting` that a list is still read after that wait, `unread` names the trackers whose list could not be read, and
 * `listed` says the viewer's lists hold a title of the chosen categories.
 * Render `asks` beside the widget: they read the listed titles. On Retry, call `again`, which asks AniList again for
 * what it did not answer, and draw the lists' readers afresh when `listsFailed`.
 */
export const useReleases = ({ categories, statuses }: Preferences, { start, end }: Window, airings: Airings): {
  releases: Release[], settled: boolean, incomplete: boolean, waiting: boolean, unread: string[],
  more?: () => void, asks: ComponentChildren, again: () => void, listsFailed: boolean, listed: boolean,
} => {
  const anime = categories.includes('ANIME')
  const { rows, stored, asks, lists, error, asking } = useListedStore(!anime, animeRow)
  const listed = useListedReleases({ start, end, categories, statuses })
  const releases = useMemo(() => {
    const broadcasts = anime ? releasesOf(airings.works, rows, stored, airings.schedule?.entries).filter(release => {
      const status = tabOf(release.status)
      return statuses.includes('ALL') || (release.listed && (statuses.includes('LISTED') || (status && statuses.includes(status))))
    }) : []
    return [...broadcasts, ...listed.releases, ...listed.next ? [listed.next] : []].sort((a, b) => a.at - b.at || a.title.localeCompare(b.title))
  }, [anime, airings.works, airings.schedule, rows, stored, statuses, listed.releases, listed.next])
  // the lists not answered yet or a tracker still loading, unless they failed and never will
  const loading = anime && !error && (!lists || lists.some(list => list.state === 'LOADING'))
  const reading = loading || (anime && asking)
  const settled = listed.settled && (!anime || (airings.settled && (!reading || airings.graceElapsed)))
  const entries = airings.schedule?.entries ?? []
  const unplaced = anime && statuses.includes('ALL') && airings.settled && entries.length > 0 && !airsAny(airings.works, rows, entries)
  const incomplete = listed.incomplete || (anime && (airings.incomplete || unplaced || Boolean(error) || (asking && airings.graceElapsed)))
  const unread = anime ? unreadOf(lists) : []
  return {
    releases, settled, incomplete: Boolean(incomplete),
    waiting: listed.waiting || (loading && airings.graceElapsed),
    unread: [...new Set([...unread, ...listed.unread])],
    more: listed.more, asks: <>{asks}{listed.asks}</>,
    again: () => airings.again(unplaced),
    listsFailed: listed.failed || (anime && (Boolean(error) || unread.length > 0 || (asking && airings.graceElapsed))),
    listed: (anime && rows.length > 0) || listed.held,
  }
}
