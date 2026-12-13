import type { Filter } from './model'
import type { Schedule } from './schedule'

import { useEffect, useMemo, useRef, useState } from 'preact/hooks'
import { useSubscription } from 'urql'

import { gql } from '../../generated'
import { VIEWER_LISTS } from '../../components/viewer-lists-query'
import { readDisabledSources, watchDisabledSources } from '../../sources/disabled-sources'
import { useNow } from '../../utils/use-now'
import { useSetting } from '../../utils/use-setting'
import { browserFetch } from '../../worker/browser-fetch'
import { CURRENT_SEASON_INPUT } from '../home/current-season'
import { useListedStore } from '../home/new-episodes-row'
import { daysFrom, releasesOf, shows, spanStart, stepsOf } from './model'
import { scheduleReader } from './schedule'

/**
 * The current season's works with their next episode, asked with home's Current season input: AniList names
 * `nextAiringEpisode` with every work of a season's listing, so this asks the sources nothing home does not. AniList
 * lists a season's 150 most followed works (three pages of 50, `browse` in sources/anilist/extractor.ts) and no other
 * source names a next episode, so a season larger than that misses its least followed works here.
 */
const SEASON_RELEASES = gql(`
  subscription CalendarSeason($input: MediaPageInput!) {
    mediaPage(input: $input) {
      settled
      nodes {
        _id
        uri
        titles { language title score }
        covers { language url }
        nextAiringEpisode { episodeNumber airingAt }
      }
    }
  }
`)

/** How long a listing that never says whether it settled is waited for before its silence reads as all there is, as the search page waits. */
const GRACE_MS = 5_000

const useSeason = () => {
  const [{ data: season }] = useSubscription({ query: SEASON_RELEASES, variables: { input: CURRENT_SEASON_INPUT } })
  const [graceElapsed, setGraceElapsed] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setGraceElapsed(true), GRACE_MS)
    return () => clearTimeout(timer)
  }, [])
  // settled once stays settled: a source joining later turns it false again (see useSettledOnce)
  const seasonSettled = useRef(false)
  seasonSettled.current ||= season?.mediaPage?.settled === true
  const settled = seasonSettled.current || (season?.mediaPage?.settled == null && graceElapsed)
  return { season, settled, graceElapsed }
}

/**
 * The release calendar's data, apart from any frame that draws it: the SPAN days `offset` steps on from today, each with
 * the releases `filter` shows (every one while the viewer has no list), which steps lead anywhere, whether the viewer
 * has a list to filter, whether every release is known yet (`settled`: the season's listing and the viewer's lists
 * have answered), and the asks of stub's merged data for the listed works no list schedules, as Continue watching
 * makes them, to render beside the view.
 */
export const useCalendar = ({ offset, filter }: { offset: number, filter: Filter }) => {
  const now = useNow()
  const { season, settled: known } = useSeason()
  const { rows, stored, asks, reading } = useListedStore()
  const settled = known && !reading
  const releases = useMemo(() => releasesOf(season?.mediaPage?.nodes ?? [], rows, stored), [season, rows, stored])
  const listed = rows.length > 0
  const shown = listed ? releases.filter(release => shows(filter, release)) : releases
  return { now, days: daysFrom(spanStart(now, offset), shown), steps: stepsOf(now, offset, shown, settled), listed, settled, asks }
}

const readSchedule = scheduleReader(browserFetch)
const disabled = () => readDisabledSources().includes('anilist')

/**
 * A Monday week or month grid between local midnights [start, end). Unlike the rolling view, this never opens
 * individual titles. It matches each public broadcast against the season and the viewer's lists on this device.
 * Changing the filter only redraws the days. A late answer can never fill a different week or month.
 */
export const useCalendarWindow = ({ start, end, filter }: { start: number, end: number, filter: Filter }) => {
  const now = useNow()
  const { season, settled: known, graceElapsed } = useSeason()
  const [{ data, error }] = useSubscription({ query: VIEWER_LISTS })
  const lists = data?.viewerLists
  const off = useSetting(disabled, watchDisabledSources)
  const [answer, setAnswer] = useState<Schedule & { start: number, end: number }>()
  useEffect(() => {
    if (off) return
    const controller = new AbortController()
    void readSchedule(start, end, controller.signal).then(result => {
      if (!controller.signal.aborted) setAnswer({ start, end, ...result })
    })
    return () => controller.abort()
  }, [start, end, off])

  const schedule = !off && answer?.start === start && answer.end === end ? answer : undefined
  const listed = Boolean(lists?.rows.length)
  const days = useMemo(() => {
    const releases = releasesOf(season?.mediaPage?.nodes ?? [], lists?.rows ?? [], {}, schedule?.entries)
    return daysFrom(start, listed ? releases.filter(release => shows(filter, release)) : releases, end)
  }, [start, end, season, lists, schedule, listed, filter])
  const reading = lists ? lists.lists.some(list => list.state === 'LOADING') : !error && !graceElapsed
  const settled = known && !reading && (off || schedule !== undefined)
  const incomplete = off || Boolean(schedule?.incomplete) || (settled && (!lists || !season?.mediaPage))
  return { now, days, listed, settled, incomplete }
}
