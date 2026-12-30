import type { Client } from 'urql'
import type { ViewerListsSubscription } from '../generated/graphql'

import { AUTO_PAUSE_MEDIA } from '../components/auto-pause-query'
import { SAVE_LIST_ENTRY } from '../components/media-tracking-query'
import { VIEWER_LISTS } from '../components/viewer-lists-query'
import { Medium } from '../generated/graphql'
import { namesSameWork } from '../router/home/modal-media'
import { listsBooks } from '../site'
import { settled } from '../utils/settled-subscription'
import { readAutoPause } from './auto-pause-setting'
import { coveredCatalogues, currentPauses, listedPauses, PAUSE_TIMEOUT, pauseCandidates, pauseMediaInput, pauseSnapshot, pauseTrackers, pauseVariables } from './auto-pause'

type Lists = NonNullable<ViewerListsSubscription['viewerLists']>
type Row = Lists['rows'][number]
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

const readLists = (client: Client, signal: AbortSignal, receive?: (medium: Medium, lists: Lists) => void) => {
  const { disabled } = pauseSnapshot()
  const enabled = (id: string) => pauseTrackers.has(id) && !disabled.includes(id)
  const readList = async (medium: Medium) => {
    const source = client.subscription(VIEWER_LISTS, { medium })
    const data = await settled(source, ({ viewerLists }) => {
      if (viewerLists) receive?.(medium, viewerLists)
      return !viewerLists?.lists.some(list => enabled(list.tracker.id) && list.state === 'LOADING')
    }, signal, PAUSE_TIMEOUT)
    return data?.viewerLists
  }
  const kinds = listsBooks() ? [Medium.Video, Medium.Book] : [Medium.Video]
  return kinds.map(async medium => {
    const lists = await readList(medium).catch(() => undefined)
    const incomplete = !lists || lists.lists.some(list => enabled(list.tracker.id) && (list.state === 'ERROR' || list.state === 'PAUSED'))
    return { medium, rows: lists?.rows ?? [], incomplete }
  })
}

const saveTarget = async (client: Client, { row, medium }: Job, target: Target) => {
  try {
    const result = await client.mutation(SAVE_LIST_ENTRY, pauseVariables(row.uri, medium, target)).toPromise()
    return !!result.data?.saveListEntry.some(edit => edit.tracker === target.tracker && edit.outcome === 'SAVED')
  } catch {
    // An ambiguous write is never retried.
    return false
  }
}

/** Review the list answers first. Only unresolved titles need a catalogue subscription. */
export const reviewPauses = async (
  client: Client, signal: AbortSignal, progress: (index: number, total: number) => void, found: (title: ReviewedTitle, index: number) => void,
) => {
  const pending: { job: Job, index: number }[] = []
  let total = 0
  let incomplete = false
  for (const answer of readLists(client, signal)) {
    const { medium, rows, incomplete: missing } = await answer
    signal.throwIfAborted()
    if (missing) incomplete = true
    const state = pauseSnapshot()
    const covered = medium === Medium.Video ? coveredCatalogues(state) : undefined
    for (const row of rows) {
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
      const saved = !!media && currentPauses(row, medium, media).some(change => change.tracker === target.tracker)
        && await saveTarget(client, job, target)
      targets.push({ ...target, saved })
    }
    results.push({ ...job, targets })
    signal.throwIfAborted()
    const next = titles[index + MAX_LOOKUPS]
    if (next) pending.push(refresh(next))
  }
  return results
}

/** The opted-in action consumes each settled answer once. A slot stays occupied through its
 * write so even a very slow tracker cannot build up a backlog of stale catalogue results. */
export const checkAndPause = async (
  client: Client, signal: AbortSignal, progress: (checked: number, total: number) => void, updated: (title: ReviewedTitle) => void,
) => {
  const active = () => !signal.aborted && readAutoPause()
  const running = new Set<Promise<void>>()
  const aliases = new Map<string, Set<string>>()
  let writing = Promise.resolve()
  let checked = 0
  let total = 0
  let incomplete = false

  const check = async (job: Job, trackers: ReadonlySet<string>) => {
    const media = await details(client, job, signal).catch(() => undefined)
    if (!active()) return
    progress(++checked, total)
    if (!media) { incomplete = true; return }
    const { row, medium } = job
    // Queue in order of arrival, so a slow lookup cannot hold up ready titles.
    writing = writing.then(async () => {
      if (!active()) return
      const eligible = () => currentPauses(row, medium, media, aliases.get(row.uri))
      const matches = eligible().filter(target => trackers.has(target.tracker))
      if (!matches.length) return
      const title = reviewed(job, matches, media.titles?.[0]?.title)
      for (const [index, target] of title.targets.entries()) {
        if (!active()) return
        // Local activity can also change during the previous tracker's save.
        if (index && !eligible().some(entry => entry.tracker === target.tracker)) continue
        const saved = await saveTarget(client, job, target)
        updated({ ...title, targets: [{ ...target, saved }] })
      }
    }).catch(() => { incomplete = true })
    await writing
  }

  const fill = async (medium: Medium, rows: Row[], trackers: ReadonlySet<string>) => {
    const state = pauseSnapshot()
    const jobs = rows.filter(row => pauseCandidates(row, medium, state).some(target => trackers.has(target.tracker)))
    total += jobs.length
    if (jobs.length) progress(checked, total)
    for (const row of jobs) {
      while (running.size >= MAX_LOOKUPS) await Promise.race(running)
      if (!active()) return
      const task = check({ row, medium }, trackers).catch(() => { incomplete = true }).finally(() => running.delete(task))
      running.add(task)
    }
  }

  // Each snapshot joins the latest whole lists. Only take a tracker's first listed
  // answer, since our own edits can already be producing further snapshots.
  const seen = new Set<string>()
  const batches: Promise<void>[] = []
  const receive = (medium: Medium, lists: Lists) => {
    if (!active()) return
    const ready = new Set<string>()
    for (const { uri, answers } of lists.rows) {
      for (const { tracker, state, entry } of answers) {
        // Preserve the original entry guards, but let later lists veto a pending
        // write through a playback ID that wasn't on the first row.
        if (medium === Medium.Video && entry?.mediaUri && entry.mediaUri !== uri) {
          const ids = aliases.get(uri) ?? new Set<string>()
          aliases.set(uri, ids.add(entry.mediaUri))
        }
        const key = medium + ':' + tracker.id
        if (state !== 'LISTED' || !pauseTrackers.has(tracker.id) || seen.has(key)
          || lists.lists.some(list => list.tracker.id === tracker.id && list.state !== 'LISTED')) continue
        seen.add(key)
        ready.add(tracker.id)
      }
    }
    if (ready.size) batches.push(fill(medium, lists.rows, ready).catch(() => { incomplete = true }))
  }

  if (active()) {
    const lists = await Promise.all(readLists(client, signal, receive))
    if (lists.some(list => list.incomplete)) incomplete = true
    await Promise.all(batches)
    // Stop detaches subscriptions immediately. Keep the lock until a submitted save settles.
    await Promise.all(running)
  }
  return { incomplete, stopped: !active() }
}
