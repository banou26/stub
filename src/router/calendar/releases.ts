import type { Filter } from './model'
import type { Schedule } from './schedule'

import { useEffect, useMemo, useRef, useState } from 'preact/hooks'
import { useSubscription } from 'urql'

import { gql } from '../../generated'
import { VIEWER_LISTS } from '../../components/viewer-lists-query'
import { readDisabledSources, watchDisabledSources } from '../../sources/disabled-sources'
import { mediaSeasonNow } from '../../sources/season'
import { useCatalogueFilter } from '../../utils/adult-titles'
import { useNow } from '../../utils/use-now'
import { useSetting } from '../../utils/use-setting'
import { browserFetch } from '../../worker/browser-fetch'
import { CURRENT_SEASON_INPUT } from '../home/current-season'
import { useListedStore } from '../home/listed-store'
import { seasonValue } from '../search/params'
import { daysFrom, releasesOf, shows, spanStart, stepsOf } from './model'
import { scheduleReader } from './schedule'

/**
 * A season's works with their next episode, in the same order as home's Current season. AniList names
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
        isAdult
        titles { language title score }
        covers { language url }
        nextAiringEpisode { episodeNumber airingAt }
      }
    }
  }
`)

/** How long a listing that never says whether it settled is waited for before its silence reads as all there is, as the search page waits. */
const GRACE_MS = 5_000

const seasonAt = (at: number) => {
  const { season, year } = mediaSeasonNow(new Date(at))
  return { ...CURRENT_SEASON_INPUT, season: seasonValue(season)!, seasonYear: year }
}

const useSeason = (input = CURRENT_SEASON_INPUT, pause = false) => {
  const [{ data: season }, again] = useSubscription({ query: SEASON_RELEASES, pause, variables: { input } })
  const [graceElapsed, setGraceElapsed] = useState(false)
  useEffect(() => {
    setGraceElapsed(false)
    if (pause) return
    const timer = setTimeout(() => setGraceElapsed(true), GRACE_MS)
    return () => clearTimeout(timer)
  }, [pause, input.season, input.seasonYear])
  // A source joining later turns settled false again. Keep the first completion for this season alone.
  const finished = useRef('')
  const key = `${input.seasonYear}:${input.season}`
  if (season?.mediaPage?.settled) finished.current = key
  const settled = finished.current === key || (season?.mediaPage?.settled == null && graceElapsed)
  const visible = useCatalogueFilter()
  const works = useMemo(() => season?.mediaPage?.nodes.filter(visible), [season, visible])
  return { works, settled, graceElapsed, again }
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
  const { works, settled: known } = useSeason()
  const { rows, stored, asks, reading } = useListedStore()
  const settled = known && !reading
  const releases = useMemo(() => releasesOf(works ?? [], rows, stored), [works, rows, stored])
  const listed = rows.length > 0
  const shown = listed ? releases.filter(release => shows(filter, release)) : releases
  return { now, days: daysFrom(spanStart(now, offset), shown), steps: stepsOf(now, offset, shown, settled), listed, settled, asks }
}

/** The page's one reader of AniList's public schedule, which every read of it goes through. */
export const readSchedule = scheduleReader(browserFetch)
const disabled = () => readDisabledSources().includes('anilist')

/**
 * The season and public broadcasts in the requested local date range. Stop both when anime is hidden. `again` asks
 * AniList again for what did not answer, and nothing else: the schedule where its read stopped short, and the season's
 * listing where it named nothing, or where `season` says it named none of the works the schedule airs. The listing's
 * subscription must be this hook's alone for that: urql never sends an operation another subscriber holds open. `read`
 * reads the schedule, readSchedule itself unless the caller keeps answers in front of it, and is told `automatic` when
 * the timer reads on at the schedule's retryAt.
 */
export const useAirings = (start: number, end: number, enabled = true, read = readSchedule) => {
  // A window of at most six weeks can touch two quarters, even in the same calendar week.
  const first = seasonAt(start)
  const last = seasonAt(end - 1)
  const crosses = first.season !== last.season
  const initial = useSeason(first, !enabled)
  const final = useSeason(last, !enabled || !crosses)
  const works = useMemo(() => {
    const nodes = initial.works ?? []
    if (!crosses) return nodes
    const both = [...nodes, ...(final.works ?? [])]
    return [...new Map(both.map(work => [work.uri, work])).values()]
  }, [initial.works, final.works, crosses])
  const disabledHere = useSetting(disabled, watchDisabledSources)
  const off = !enabled || disabledHere
  const [answer, setAnswer] = useState<Schedule & { start: number, end: number }>()
  const [reads, readAgain] = useState(0)
  // whether the read the next run of the effect makes is the timer's. Preact runs a pending effect before it renders
  // again, so a range shown or a Retry pressed after the timer is never taken for it.
  const timed = useRef(false)
  useEffect(() => {
    const automatic = timed.current
    timed.current = false
    if (off) return
    const controller = new AbortController()
    void read(start, end, controller.signal, { automatic }).then(result => {
      if (!controller.signal.aborted) setAnswer({ start, end, ...result })
    })
    return () => controller.abort()
  }, [start, end, off, reads])

  const schedule = !off && answer?.start === start && answer.end === end ? answer : undefined
  // a read AniList refused or failed, or one that used up its share of the minute, goes on by itself once its wait is
  // over, at least a second later. A retryAt is at most an hour ahead as the read returns: the hour bounds the delay
  // again, so a clock set back before this runs cannot stretch it.
  useEffect(() => {
    if (schedule?.retryAt === undefined) return
    const timer = setTimeout(() => {
      timed.current = true
      readAgain(count => count + 1)
    }, Math.min(Math.max(schedule.retryAt - Date.now(), 1_000), 3_600_000))
    return () => clearTimeout(timer)
  }, [schedule])
  const settled = initial.settled && (!crosses || final.settled) && (off || schedule !== undefined)
  const missing = !initial.works || (crosses && !final.works)
  const incomplete = off || Boolean(schedule?.incomplete) || (settled && missing)
  const again = (season = false) => {
    if (off) return
    if (schedule?.incomplete) readAgain(count => count + 1)
    if (!season && !missing) return
    initial.again()
    if (crosses) final.again()
  }
  return { works, schedule, settled, incomplete, graceElapsed: initial.graceElapsed, again }
}

/**
 * A Monday week or month grid between local midnights [start, end). Unlike the rolling view, this never opens
 * individual titles. It matches each public broadcast against the season and the viewer's lists on this device.
 * Changing the filter only redraws the days. A late answer can never fill a different week or month.
 */
export const useCalendarWindow = ({ start, end, filter }: { start: number, end: number, filter: Filter }) => {
  const now = useNow()
  const { works, schedule, settled: known, incomplete: partial, graceElapsed } = useAirings(start, end)
  const [{ data, error }] = useSubscription({ query: VIEWER_LISTS })
  const lists = data?.viewerLists
  const listed = Boolean(lists?.rows.length)
  const days = useMemo(() => {
    const releases = releasesOf(works, lists?.rows ?? [], {}, schedule?.entries)
    return daysFrom(start, listed ? releases.filter(release => shows(filter, release)) : releases, end)
  }, [start, end, works, lists, schedule, listed, filter])
  const reading = lists ? lists.lists.some(list => list.state === 'LOADING') : !error && !graceElapsed
  const settled = known && !reading
  const incomplete = partial || (settled && !lists)
  return { now, days, listed, settled, incomplete }
}
