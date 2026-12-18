import type { ComponentChildren } from 'preact'
import type { Release } from '../router/calendar/model'
import type { Preferences } from './preferences'

import { useMemo } from 'preact/hooks'

import { releasesOf } from '../router/calendar/model'
import { useAirings } from '../router/calendar/releases'
import { useListedStore } from '../router/home/new-episodes-row'
import { tabOf } from '../router/list/model'
import { useListedReleases } from './listed'
import { isAnime } from './listed-data'
import { windowOf } from './preferences'

const animeRow = (row: { uri: string, type?: string | null }) => isAnime(row.uri, row.type)

/**
 * Every release the saved filters show, soonest first: the range [start, end) and, where stub knows one, releases
 * after it, so that an empty range can name the next one. `settled` says every source answered, `incomplete` that one
 * answered only in part. Render `asks` beside the widget: they read the listed titles.
 */
export const useReleases = ({ range, categories, statuses }: Preferences, now: number): {
  start: number, end: number, releases: Release[], settled: boolean, incomplete: boolean, more?: () => void, asks: ComponentChildren,
} => {
  const { start, end } = windowOf(range, now)
  const anime = categories.includes('ANIME')
  const airings = useAirings(start, end, anime)
  const { rows, stored, asks, reading } = useListedStore(!anime, animeRow)
  const listed = useListedReleases({ start, end, categories, statuses })
  const releases = useMemo(() => {
    const broadcasts = anime ? releasesOf(airings.works, rows, stored, airings.schedule?.entries).filter(release => {
      const status = tabOf(release.status)
      return statuses.includes('ALL') || (release.listed && (statuses.includes('LISTED') || (status && statuses.includes(status))))
    }) : []
    return [...broadcasts, ...listed.releases, ...listed.next ? [listed.next] : []].sort((a, b) => a.at - b.at || a.title.localeCompare(b.title))
  }, [anime, airings.works, airings.schedule, rows, stored, statuses, listed.releases, listed.next])
  const settled = listed.settled && (!anime || (airings.settled && (!reading || airings.graceElapsed)))
  const incomplete = listed.incomplete || (anime && (airings.incomplete || (reading && airings.graceElapsed)))
  return { start, end, releases, settled, incomplete, more: listed.more, asks: <>{asks}{listed.asks}</> }
}
