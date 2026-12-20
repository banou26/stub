import type { ViewerListsSubscription } from '../generated/graphql'

import { useEffect, useRef, useState } from 'preact/hooks'
import { useLocation } from 'wouter'
import { useMutation, useSubscription } from 'urql'

import { ListStatus, Medium } from '../generated/graphql'
import { listsBooks } from '../site'
import { readDisabledSources } from '../sources/disabled-sources'
import { pauseCandidates, pausesFor } from '../tracking/auto-pause'
import { readAutoPause, watchAutoPause } from '../tracking/auto-pause-setting'
import { viewerPrefs } from '../tracking/compact-prefs'
import { useNow } from '../utils/use-now'
import { useSetting } from '../utils/use-setting'
import { readWatchCards } from '../utils/watch-cards'
import { readPositions, READER_POSITIONS_KEY, WATCH_POSITIONS_KEY } from '../utils/watch-positions'
import { AUTO_PAUSE_MEDIA } from './auto-pause-query'
import { SAVE_LIST_ENTRY } from './media-tracking-query'
import { VIEWER_LISTS } from './viewer-lists-query'

type Lists = ViewerListsSubscription['viewerLists']
type Job = { row: NonNullable<Lists>['rows'][number], medium: Medium }

const visible = () => document.visibilityState !== 'hidden' && navigator.onLine !== false
const watchVisibility = (listener: () => void) => {
  document.addEventListener('visibilitychange', listener)
  window.addEventListener('online', listener)
  window.addEventListener('offline', listener)
  return () => {
    document.removeEventListener('visibilitychange', listener)
    window.removeEventListener('online', listener)
    window.removeEventListener('offline', listener)
  }
}
const snapshot = () => ({
  now: Date.now(), cards: readWatchCards(), disabled: [
    ...readDisabledSources(),
    ...Object.entries(viewerPrefs.read().targets).flatMap(([id, enabled]) => enabled ? [] : [id]),
  ],
})

const Check = ({ job: { row, medium }, done }: { job: Job, done: () => void }) => {
  const [result] = useSubscription({
    query: AUTO_PAUSE_MEDIA, variables: { input: { uri: row.uri, ...medium === Medium.Book ? { units: true } : {} } },
  })
  const [, save] = useMutation(SAVE_LIST_ENTRY)
  const active = useRef(true)
  const started = useRef(false)
  useEffect(() => {
    const timer = setTimeout(() => { if (!started.current) done() }, 45_000)
    return () => { active.current = false; clearTimeout(timer) }
  }, [])
  useEffect(() => {
    if (started.current || !active.current) return
    const media = result.data?.media
    if (result.error || media === null) { done(); return }
    if (!media?.settled) return
    started.current = true
    const run = async () => {
      const points = readPositions(medium === Medium.Book ? READER_POSITIONS_KEY : WATCH_POSITIONS_KEY)
      for (const { tracker, guard } of pausesFor(row, medium, media, { ...snapshot(), points })) {
        if (!active.current || !visible() || !readAutoPause()) return
        if (readDisabledSources().includes(tracker) || viewerPrefs.read().targets[tracker] === false) continue
        await save({ input: { uri: row.uri, medium, trackers: [tracker], entry: { status: ListStatus.Paused }, autoPause: guard } })
      }
    }
    const write = navigator.locks
      ? navigator.locks.request('stub:auto-pause', { ifAvailable: true }, async lock => { if (lock) await run() })
      : run()
    void write.catch(() => {}).finally(() => { if (active.current) done() })
  }, [result])
  return null
}

const Queue = () => {
  const [path] = useLocation()
  const away = !useSetting(visible, watchVisibility) || /^\/(watch|read|party)(\/|$)/.test(path)
  const [{ data: video }] = useSubscription({ query: VIEWER_LISTS, pause: away })
  const [{ data: books }] = useSubscription({ query: VIEWER_LISTS, variables: { medium: Medium.Book }, pause: away || !listsBooks() })
  const [job, setJob] = useState<Job>()
  const checked = useRef(new Map<string, number>())
  const next = useRef(0)
  const now = useNow()

  // No scan of all titles at sign-in. Resolve at most one every half-minute,
  // and hold off for a day before looking at the same title again.
  useEffect(() => {
    if (away) { setJob(undefined); return }
    if (job || now < next.current || !readAutoPause()) return
    const state = snapshot()
    const pick = (lists: Lists, medium: Medium) => {
      if (!lists || lists.lists.some(list => list.state === 'LOADING')) return
      for (const row of lists.rows) {
        const id = medium + ':' + row.uri
        if ((checked.current.get(id) ?? 0) > now || !pauseCandidates(row, medium, state).length) continue
        checked.current.set(id, now + 86_400_000)
        next.current = now + 30_000
        setJob({ medium, row })
        return true
      }
    }
    if (!pick(video?.viewerLists, Medium.Video) && listsBooks()) pick(books?.viewerLists, Medium.Book)
  }, [away, now, job, video, books])
  return !away && job ? <Check job={job} done={() => setJob(undefined)}/> : null
}

/** Only an opted-in device with its own tracker open subscribes to lists or starts checks. */
const AutoPause = () => useSetting(readAutoPause, watchAutoPause) ? <Queue/> : null

export default AutoPause
