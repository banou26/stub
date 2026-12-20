import type { Client, OperationResult, OperationResultSource } from 'urql'
import type { ViewerListsSubscription } from '../generated/graphql'

import { AUTO_PAUSE_MEDIA } from '../components/auto-pause-query'
import { SAVE_LIST_ENTRY } from '../components/media-tracking-query'
import { VIEWER_LISTS } from '../components/viewer-lists-query'
import { Medium } from '../generated/graphql'
import { namesSameWork } from '../router/home/modal-media'
import { listsBooks } from '../site'
import { currentPauses, PAUSE_TIMEOUT, pauseCandidates, pauseMediaInput, pauseSnapshot, pauseTrackers, pauseVariables } from './auto-pause'

type Row = NonNullable<ViewerListsSubscription['viewerLists']>['rows'][number]
type Job = { row: Row, medium: Medium }
type Target = ReturnType<typeof currentPauses>[number] & { name: string, saved?: boolean }
export type ReviewedTitle = Job & { title: string, targets: Target[] }

/** A subscription can answer immediately from the shared cache or in several parts.
 * Detach even on cancellation, timeout or a synchronous first answer. */
async function settled<T>(source: OperationResultSource<OperationResult<T>>, ready: (data: T) => boolean, signal: AbortSignal) {
  signal.throwIfAborted()
  const { promise, resolve } = Promise.withResolvers<T | undefined>()
  const stop = () => resolve(undefined)
  const timer = setTimeout(stop, PAUSE_TIMEOUT)
  signal.addEventListener('abort', stop, { once: true })
  let sub: { unsubscribe(): void } | undefined
  try {
    sub = source.subscribe(({ data, error }) => {
      if (error) stop()
      else if (data && ready(data)) resolve(data)
    })
    const result = await promise
    signal.throwIfAborted()
    return result
  } finally {
    sub?.unsubscribe()
    signal.removeEventListener('abort', stop)
    clearTimeout(timer)
  }
}

const details = async (client: Client, { row, medium }: Job, signal: AbortSignal) => {
  const source = client.subscription(AUTO_PAUSE_MEDIA, { input: pauseMediaInput(row.uri, medium) })
  const data = await settled(source, result => result.media === null || !!result.media?.settled, signal)
  // A catalogue outage can leave only an unrelated offline identifier.
  // We cannot infer an empty check or approve a write from that result.
  return data?.media && namesSameWork(row.uri, data.media.uri) ? data.media : undefined
}

/** A single pass over the current lists. Only one title lookup runs at a time. */
export const reviewPauses = async (
  client: Client, signal: AbortSignal, progress: (index: number, total: number) => void, found: (title: ReviewedTitle) => void,
) => {
  const state = pauseSnapshot()
  const enabled = (id: string) => pauseTrackers.has(id) && !state.disabled.includes(id)
  const jobs: Job[] = []
  let incomplete = false
  for (const medium of listsBooks() ? [Medium.Video, Medium.Book] : [Medium.Video]) {
    const source = client.subscription(VIEWER_LISTS, { medium })
    const data = await settled(source, ({ viewerLists }) => !viewerLists?.lists.some(list =>
      enabled(list.tracker.id) && list.state === 'LOADING'), signal)
    const lists = data?.viewerLists
    if (!lists) { incomplete = true; continue }
    if (lists.lists.some(list => enabled(list.tracker.id) && (list.state === 'ERROR' || list.state === 'PAUSED'))) incomplete = true
    for (const row of lists.rows) if (pauseCandidates(row, medium, state).length) jobs.push({ row, medium })
  }
  for (const [index, job] of jobs.entries()) {
    progress(index, jobs.length)
    const media = await details(client, job, signal).catch(() => undefined)
    signal.throwIfAborted()
    if (!media) { incomplete = true; continue }
    const { row, medium } = job
    const targets = currentPauses(row, medium, media).map(target => ({
      ...target, name: row.answers.find(answer => answer.tracker.id === target.tracker)?.tracker.name ?? target.tracker,
    }))
    if (targets.length) found({ ...job, title: row.summary.title || media.titles[0]?.title || row.uri, targets })
  }
  return { incomplete }
}

/** Only the reviewed entries can be changed. Refresh releases and resume points first,
 * then send each tracker its original guard so a subsequent edit or removal wins. */
export const applyPauses = async (client: Client, titles: ReviewedTitle[], signal: AbortSignal, progress: (index: number, total: number) => void) => {
  const results: ReviewedTitle[] = []
  for (const [index, job] of titles.entries()) {
    progress(index, titles.length)
    const { row, medium } = job
    const media = await details(client, job, signal).catch(() => undefined)
    const targets: Target[] = []
    for (const target of job.targets) {
      signal.throwIfAborted()
      let saved = false
      if (media && currentPauses(row, medium, media).some(change => change.tracker === target.tracker)) {
        try {
          const result = await client.mutation(SAVE_LIST_ENTRY, pauseVariables(row.uri, medium, target)).toPromise()
          saved = !!result.data?.saveListEntry.some(edit => edit.tracker === target.tracker && edit.outcome === 'SAVED')
        } catch {
          // Keep the other trackers' outcomes. Do not retry an ambiguous write.
        }
      }
      targets.push({ ...target, saved })
    }
    results.push({ ...job, targets })
  }
  return results
}
