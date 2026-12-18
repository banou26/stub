import type { ComponentChildren } from 'preact'
import type { Release } from '../router/calendar/model'
import type { Preferences } from './preferences'

import { useMemo } from 'preact/hooks'

import { releasesOf } from '../router/calendar/model'
import { useAirings } from '../router/calendar/releases'
import { useListedStore } from '../router/home/new-episodes-row'
import { tabOf } from '../router/list/model'
import { airsAny } from './agenda'
import { useListedReleases } from './listed'
import { isAnime, unreadOf } from './listed-data'
import { windowOf } from './preferences'

const animeRow = (row: { uri: string, type?: string | null }) => isAnime(row.uri, row.type)

/**
 * Every release the saved filters show, soonest first: the range [start, end) and, where stub knows one, releases
 * after it, so that an empty range can name the next one. `settled` says every source answered or the wait for the
 * lists is over, `incomplete` that one answered only in part, `waiting` that a list is still read after that wait, and
 * `unread` names the trackers whose list could not be read. Render `asks` beside the widget: they read the listed titles.
 */
export const useReleases = ({ range, categories, statuses }: Preferences, now: number): {
  start: number, end: number, releases: Release[], settled: boolean, incomplete: boolean, waiting: boolean, unread: string[],
  more?: () => void, asks: ComponentChildren,
} => {
  const { start, end } = windowOf(range, now)
  const anime = categories.includes('ANIME')
  const airings = useAirings(start, end, anime)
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
  return {
    start, end, releases, settled, incomplete: Boolean(incomplete),
    waiting: listed.waiting || (loading && airings.graceElapsed),
    unread: [...new Set([...anime ? unreadOf(lists) : [], ...listed.unread])],
    more: listed.more, asks: <>{asks}{listed.asks}</>,
  }
}
