import type { ViewerListsSubscription } from '../generated/graphql'

import { useEffect, useRef, useState } from 'preact/hooks'
import { useLocation } from 'wouter'
import { useMutation, useSubscription } from 'urql'

import { Medium } from '../generated/graphql'
import { listsBooks } from '../site'
import { readDisabledSources } from '../sources/disabled-sources'
import { currentPauses, PAUSE_LOCK, PAUSE_TIMEOUT, pauseCandidates, pauseMediaInput, pauseSnapshot, pauseVariables } from '../tracking/auto-pause'
import { readAutoPause, watchAutoPause } from '../tracking/auto-pause-setting'
import { viewerPrefs } from '../tracking/compact-prefs'
import { useNow } from '../utils/use-now'
import { useSetting } from '../utils/use-setting'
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

const Check = ({ job: { row, medium }, done }: { job: Job, done: () => void }) => {
  const [result] = useSubscription({
    query: AUTO_PAUSE_MEDIA, variables: { input: pauseMediaInput(row.uri, medium) },
  })
  const [, save] = useMutation(SAVE_LIST_ENTRY)
  const active = useRef(true)
  const started = useRef(false)
  useEffect(() => {
    const timer = setTimeout(() => { if (!started.current) done() }, PAUSE_TIMEOUT)
    return () => { active.current = false; clearTimeout(timer) }
  }, [])
  useEffect(() => {
    if (started.current || !active.current) return
    const media = result.data?.media
    if (result.error || media === null) { done(); return }
    if (!media?.settled) return
    started.current = true
    const run = async () => {
      for (const target of currentPauses(row, medium, media)) {
        if (!active.current || !visible() || !readAutoPause()) return
        if (readDisabledSources().includes(target.tracker) || viewerPrefs.read().targets[target.tracker] === false) continue
        await save(pauseVariables(row.uri, medium, target))
      }
    }
    const write = navigator.locks
      ? navigator.locks.request(PAUSE_LOCK, { ifAvailable: true }, async lock => { if (lock) await run() })
      : run()
    void write.catch(() => {}).finally(() => { if (active.current) done() })
  }, [result])
  return null
}

const Queue = () => {
  const [path] = useLocation()
  // Leave the viewer time to open the preview or turn automatic pausing off.
  const away = !useSetting(visible, watchVisibility) || /^\/(watch|read|party|settings|rewind)(\/|$)/i.test(path)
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
    const state = pauseSnapshot()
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
