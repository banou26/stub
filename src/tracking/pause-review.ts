import type { Client } from 'urql'
import type { ViewerListsSubscription } from '../generated/graphql'

import { AUTO_PAUSE_MEDIA } from '../components/auto-pause-query'
import { SAVE_LIST_ENTRY } from '../components/media-tracking-query'
import { VIEWER_LISTS } from '../components/viewer-lists-query'
import { Medium } from '../generated/graphql'
import { namesSameWork } from '../router/home/modal-media'
import { listsBooks } from '../site'
import { settled } from '../utils/settled-subscription'
import { coveredCatalogues, currentPauses, listedPauses, PAUSE_TIMEOUT, pauseCandidates, pauseMediaInput, pauseSnapshot, pauseTrackers, pauseVariables } from './auto-pause'

type Row = NonNullable<ViewerListsSubscription['viewerLists']>['rows'][number]
type Job = { row: Row, medium: Medium }
type Target = ReturnType<typeof currentPauses>[number] & { name: string, saved?: boolean }
export type ReviewedTitle = Job & { title: string, targets: Target[] }

const details = async (client: Client, { row, medium }: Job, signal: AbortSignal) => {
  const source = client.subscription(AUTO_PAUSE_MEDIA, { input: pauseMediaInput(row.uri, medium) })
  const data = await settled(source, result => result.media === null || !!result.media?.settled, signal, PAUSE_TIMEOUT)
  // A catalogue outage can leave only an unrelated offline identifier.
  // We cannot infer an empty check or approve a write from that result.
  return data?.media && namesSameWork(row.uri, data.media.uri) ? data.media : undefined
}

const MAX_LOOKUPS = 4

const reviewed = (job: Job, matches: ReturnType<typeof currentPauses>, fallback?: string): ReviewedTitle => ({
  ...job,
  title: job.row.summary.title || fallback || job.row.uri,
  targets: matches.map(target => ({
    ...target, name: job.row.answers.find(answer => answer.tracker.id === target.tracker)?.tracker.name ?? target.tracker,
  })),
})

/** Review the list answers first. Only unresolved titles need a catalogue subscription. */
export const reviewPauses = async (
  client: Client, signal: AbortSignal, progress: (index: number, total: number) => void, found: (title: ReviewedTitle, index: number) => void,
) => {
  const { disabled } = pauseSnapshot()
  const enabled = (id: string) => pauseTrackers.has(id) && !disabled.includes(id)
  const readList = async (medium: Medium) => {
    const source = client.subscription(VIEWER_LISTS, { medium })
    const data = await settled(source, ({ viewerLists }) => !viewerLists?.lists.some(list =>
      enabled(list.tracker.id) && list.state === 'LOADING'), signal, PAUSE_TIMEOUT)
    return data?.viewerLists
  }
  const kinds = listsBooks() ? [Medium.Video, Medium.Book] : [Medium.Video]
  const answers = kinds.map(medium => readList(medium).catch(() => undefined))
  const pending: { job: Job, index: number }[] = []
  let total = 0
  let incomplete = false
  for (const [i, answer] of answers.entries()) {
    const lists = await answer
    signal.throwIfAborted()
    if (!lists) { incomplete = true; continue }
    if (lists.lists.some(list => enabled(list.tracker.id) && (list.state === 'ERROR' || list.state === 'PAUSED'))) incomplete = true
    const medium = kinds[i]!
    const state = pauseSnapshot()
    const covered = medium === Medium.Video ? coveredCatalogues(state) : undefined
    for (const row of lists.rows) {
      const candidates = pauseCandidates(row, medium, state)
      if (!candidates.length) continue
      const index = total++
      const job = { row, medium }
      const matches = covered && listedPauses(row, candidates, state.now, covered)
      if (!matches) pending.push({ job, index })
      else if (matches.length) found(reviewed(job, matches), index)
    }
  }
  const queue = pending.values()
  let checked = total - pending.length
  if (pending.length) progress(checked, total)
  const check = async () => {
    for (const { job, index } of queue) {
      signal.throwIfAborted()
      const media = await details(client, job, signal).catch(() => undefined)
      signal.throwIfAborted()
      if (!media) incomplete = true
      else {
        const matches = currentPauses(job.row, job.medium, media)
        if (matches.length) found(reviewed(job, matches, media.titles?.[0]?.title), index)
      }
      if (++checked < total) progress(checked, total)
    }
  }
  await Promise.all(Array.from({ length: Math.min(MAX_LOOKUPS, pending.length) }, check))
  return { incomplete }
}

/** Only the reviewed entries can be changed. Refresh releases and resume points first,
 * then send each tracker its original guard so a subsequent edit or removal wins. */
export const applyPauses = async (client: Client, titles: ReviewedTitle[], signal: AbortSignal, progress: (index: number, total: number) => void) => {
  signal.throwIfAborted()
  // Read ahead only after confirmation. Writes stay serial and check local activity at each turn.
  const refresh = (job: Job) => details(client, job, signal).catch(() => undefined)
  const pending = titles.slice(0, MAX_LOOKUPS).map(refresh)
  const results: ReviewedTitle[] = []
  for (const [index, job] of titles.entries()) {
    progress(index, titles.length)
    const { row, medium } = job
    const media = await pending.shift()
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
    signal.throwIfAborted()
    const next = titles[index + MAX_LOOKUPS]
    if (next) pending.push(refresh(next))
  }
  return results
}
