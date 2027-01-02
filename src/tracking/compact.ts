// The compact tracking row as data: what it shows, where a change goes, and how saves are paced.
// Import free but for the score scales and the messages it writes, so every rule here is pinned under vitest.

import type { Said } from '../i18n/said'

import { forPage } from '../i18n/said'
import { coarser, isScored, onScale } from './score-scale'

export type CompactEntry = {
  _id?: string | number
  status?: string | null
  progress?: number | null
  score?: number | null
  episodeCount?: number | null
  /** A book's volumes read, beside `progress` in chapters. */
  progressVolumes?: number | null
}

export type CompactAnswer = {
  state: string
  candidates: string[]
  error?: Said | null
  /** How many episodes the tracker counts for the media, listed or not. */
  episodeCount?: number | null
  tracker: {
    id: string
    name: string
    canWrite: boolean
    /** The statuses it keeps, when it keeps only some (Crunchyroll's Plan to watch). */
    statuses?: readonly string[] | null
    scoreScale?: string | null
    /** False when a score given there can never be taken off (Crunchyroll's stars). */
    canClearScore?: boolean | null
    /** A show-wide count can be read even when the tracker cannot accept a season's progress. */
    canWriteProgress?: boolean | null
    icon?: string | null
    color?: string | null
    account?: Said | null
  }
  entry?: CompactEntry | null
}

/** One media's tracking as the row reads it: the worker's summary and every tracker's own answer. */
export type CompactTracking = {
  summary?: CompactEntry | null
  disagreements: readonly string[]
  answers: readonly CompactAnswer[]
}

/** The statuses a list holds, in the order the row offers them. */
export const LIST_STATUSES = ['PLANNING', 'WATCHING', 'REWATCHING', 'COMPLETED', 'PAUSED', 'DROPPED'] as const

/**
 * The fields a change touched. A null score clears it; an absent key is left as the tracker has it.
 * `remove` takes the entry off the tracker's list instead, and never travels with fields.
 */
export type Fields = { status?: string, progress?: number, progressVolumes?: number, score?: number | null, remove?: true }

export type Row = {
  status: string | null
  progress: number
  score: number | null
  /** The episodes the row counts to, or null when nothing says. */
  total: number | null
  /** Which of the row's three fields the listed trackers hold differently. */
  differs: string[]
  /** A book's volumes read, and the volumes it counts, null when nothing says; a video's row has neither. */
  progressVolumes?: number
  volumeTotal?: number | null
}

/** What a save of the row tells the viewer's Social page: `episode`, `chapter` or `volume` being the count a raise reached. */
export type Activity = { kind: 'started' | 'watched' | 'read' | 'completed', episode?: number, chapter?: number, volume?: number }

type Counted = Pick<Row, 'status' | 'progress' | 'progressVolumes'>

/**
 * The strongest change from `from` to `to`: Completed, else progress up, else Watching; or nothing to tell. A book's
 * row (the one counting volumes) raised from no status and nothing read is the book started, as Reading picked is: the
 * raise puts it on the viewer's lists at Reading (`patchFor`), chapters or volumes alike, and only from nothing, so a
 * second raise before the trackers answer is a raise again. Raised from there, it is a read of the chapter it now
 * counts, or of the volume when only its volumes rose.
 */
export const activityOf = (from: Counted, to: Counted): Activity | undefined =>
  to.status === 'COMPLETED' && from.status !== 'COMPLETED' ? { kind: 'completed' }
  : to.progressVolumes !== undefined && !from.status && !from.progress && !from.progressVolumes && (to.progress || to.progressVolumes) ? { kind: 'started' }
  : to.progress > from.progress ? to.progressVolumes === undefined ? { kind: 'watched', episode: to.progress } : { kind: 'read', chapter: to.progress }
  : to.progressVolumes !== undefined && to.progressVolumes > (from.progressVolumes ?? 0) ? { kind: 'read', volume: to.progressVolumes }
  : to.status === 'WATCHING' && from.status !== 'WATCHING' ? { kind: 'started' }
  : undefined

/** Whether a save's fields hold `activity`'s change, so that the save landing is the change landing. */
export const holds = (fields: Fields, activity: Activity) =>
  activity.volume !== undefined ? fields.progressVolumes === activity.volume
  : activity.kind === 'watched' || activity.kind === 'read' ? fields.progress === (activity.episode ?? activity.chapter)
  : fields.status === (activity.kind === 'completed' ? 'COMPLETED' : 'WATCHING')

const WRITABLE_STATES = new Set(['LISTED', 'NOT_LISTED'])
/** A tracker that can write, and has answered with its entry or its lack of one. */
export const writable = (answer: CompactAnswer) => answer.tracker.canWrite && WRITABLE_STATES.has(answer.state)

/** Why a paused or failing tracker cannot write: its own words, or ours when it gave none. */
export const whyNot = (answer: CompactAnswer): Said =>
  answer.error || (answer.state === 'PAUSED' ? forPage.formatMessage({ id: 'Paused for a while', defaultMessage: 'Paused for a while' }) : forPage.formatMessage({ id: 'Could not answer', defaultMessage: 'Could not answer' }))

const positiveCount = (count: number | null | undefined) => count != null && count > 0 ? count : null
const clamped = (count: number, total: number | null | undefined) => Math.max(0, Math.min(positiveCount(total) ?? Infinity, count))

// a book's volumes, which no tracker counts apart from the book itself, so every row and card runs to the book's count
const volumesOf = (progressVolumes: number | null | undefined, volumeCount: number | null | undefined) =>
  volumeCount === undefined ? {} : { progressVolumes: progressVolumes ?? 0, volumeTotal: positiveCount(volumeCount) }

/**
 * What the row shows: the worker's summary, which covers every listed tracker whether or not the viewer writes to it.
 * A book passes `volumeCount`, null when it counts none, and its row holds its volumes beside its chapters.
 */
export const rowOf = (
  tracking: { summary?: CompactEntry | null, disagreements: readonly string[] } | null | undefined,
  episodeCount?: number | null,
  volumeCount?: number | null,
): Row => {
  const summary = tracking?.summary
  return {
    status: summary?.status ?? null,
    progress: summary?.progress ?? 0,
    score: isScored(summary?.score) ? summary!.score! : null,
    total: positiveCount(summary?.episodeCount) ?? positiveCount(episodeCount),
    differs: [...(tracking?.disagreements ?? [])],
    ...volumesOf(summary?.progressVolumes, volumeCount),
  }
}

const countOf = (answer: CompactAnswer) => positiveCount(answer.entry?.episodeCount) ?? positiveCount(answer.episodeCount)

/**
 * One tracker's own entry as a row, which is what its card shows and changes: counted on the episodes
 * that tracker counts, so progress there means what it means on that tracker. A book's holds its volumes, out of
 * `volumeTotal`.
 */
export const rowOfEntry = (answer: CompactAnswer, total: number | null, volumeTotal?: number | null): Row => ({
  status: answer.entry?.status ?? null,
  progress: answer.entry?.progress ?? 0,
  score: isScored(answer.entry?.score) ? answer.entry!.score! : null,
  total: countOf(answer) ?? positiveCount(total),
  differs: [],
  ...volumesOf(answer.entry?.progressVolumes, volumeTotal),
})

/**
 * A work in one part, a film or a one-shot, as its toggle reads it: done once its progress reaches its count, one when
 * nothing counts it, with no tracker disagreeing on it. A press of a done one takes the progress back to none and a
 * Completed back to the plan, and of one not done marks the whole count and Completed.
 */
export const singleToggle = (row: Pick<Row, 'status' | 'progress' | 'total' | 'differs'>): { done: boolean, change: Fields } => {
  const total = positiveCount(row.total) ?? 1
  const done = row.progress >= total && !row.differs.includes('PROGRESS')
  return { done, change: done ? { progress: 0, ...row.status === 'COMPLETED' ? { status: 'PLANNING' } : {} } : { progress: total, status: 'COMPLETED' } }
}

/** A row with the viewer's own values over it, while the trackers have not answered with them. */
export const shownOf = (row: Row, mine: Fields = {}): Row => ({
  ...row,
  ...(mine.status !== undefined ? { status: mine.status } : {}),
  ...(mine.progress !== undefined ? { progress: mine.progress } : {}),
  ...(mine.progressVolumes !== undefined ? { progressVolumes: mine.progressVolumes } : {}),
  ...(mine.score !== undefined ? { score: mine.score } : {}),
})

/** The viewer's own values that `row` does not show yet. */
export const unsettled = (mine: Fields, row: Row): Fields => {
  const left = { ...mine }
  if (left.status === row.status) delete left.status
  if (left.progress === row.progress) delete left.progress
  if (left.progressVolumes === row.progressVolumes) delete left.progressVolumes
  if (left.score !== undefined && (left.score ?? null) === row.score) delete left.score
  return left
}

export type Target =
  | { kind: 'check', checked: boolean, sendable: boolean }
  | { kind: 'login' }
  | { kind: 'cannot', reason: Said }
  | { kind: 'loading' }

/**
 * How one tracker's chip reads. `stored` is the viewer's own choice on this device, if they made one;
 * without it every tracker that can write starts checked. PAUSED and ERROR are about one read, not the
 * tracker, so they are a check that is not sent to whatever `canWrite` says: a tracker answers them
 * without write access until it has read the viewer's account.
 */
export const targetOf = (answer: CompactAnswer, stored: boolean | undefined): Target => {
  switch (answer.state) {
    case 'LOADING': return { kind: 'loading' }
    case 'SIGNED_OUT': return { kind: 'login' }
    case 'AMBIGUOUS': return { kind: 'cannot', reason: forPage.formatMessage({ id: 'Names {candidates}, cannot tell which', defaultMessage: 'Names {candidates}, cannot tell which' }, { candidates: { list: answer.candidates, join: 'and' } }) }
  }
  const checked = stored ?? true
  return { kind: 'check', checked, sendable: checked && writable(answer) }
}

/**
 * Whether a tracker counts the media in other episodes than the row does, listed or not, which makes
 * the row's progress mean something else there (AniList's 24 episode entry against MyAnimeList's 12
 * episode part).
 */
export const countDiffers = (answer: CompactAnswer, total: number | null) => {
  const own = countOf(answer)
  const expected = positiveCount(total)
  return own != null && expected != null && own !== expected
}

/**
 * Whether a removal reaches a tracker: it lists the media, and when it keeps only some statuses, holds
 * one of them (Crunchyroll's Plan to watch, its Watchlist), since nothing else there can be removed.
 */
export const canRemove = (answer: CompactAnswer) => answer.state === 'LISTED' && (!answer.tracker.statuses || !!answer.entry?.status)

// A Simkl entry needs a status even if the first edit is a count or score. A positive episode
// count starts a show. A score alone can follow an existing choice, never invent one for a film.
const editFor = (answer: CompactAnswer, fields: Fields, row: Row): Fields | undefined => {
  if (!Object.keys(fields).length) return undefined
  if (answer.tracker.id !== 'simkl' || answer.state !== 'NOT_LISTED' || fields.status) return fields
  const status = fields.progress ? 'WATCHING' : isScored(fields.score) ? row.status : undefined
  return status && answer.tracker.statuses?.includes(status) ? { ...fields, status } : undefined
}

/**
 * What a change writes to one tracker.
 *
 * A listed tracker gets exactly the fields changed, so a + never overwrites a score or a status that
 * tracker holds differently. A tracker that lists nothing gets the whole row as shown, since a new
 * entry overwrites nothing, with Watching when the row has no status (MyAnimeList refuses an add with
 * none). A tracker that keeps only some statuses gets exactly the fields changed too, listed or not,
 * less a status it keeps no place for: its fields stand alone, and filling in the row's progress would
 * change episodes when the viewer did not touch progress. Progress is held back from a tracker that counts other
 * episodes. A book's volumes go as its chapters do, clamped to the book's volume count. A removal goes only where
 * `canRemove` says.
 */
export const patchFor = (answer: CompactAnswer, change: Fields, row: Row): Fields | undefined => {
  if (change.remove) return canRemove(answer) ? { remove: true } : undefined
  const { statuses } = answer.tracker
  const score = 'score' in change ? change.score : row.score
  const fields: Fields = answer.state === 'LISTED' || statuses
    ? { ...change }
    : {
      status: change.status ?? row.status ?? 'WATCHING',
      progress: change.progress ?? row.progress,
      ...(row.progressVolumes === undefined ? {} : { progressVolumes: change.progressVolumes ?? row.progressVolumes }),
      // nothing to clear on an entry that does not exist yet
      ...(isScored(score) ? { score } : {}),
    }
  if (fields.status !== undefined && statuses && !statuses.includes(fields.status)) delete fields.status
  if (fields.progress !== undefined) {
    if (answer.tracker.canWriteProgress === false || countDiffers(answer, row.total)) delete fields.progress
    else fields.progress = clamped(fields.progress, row.total)
  }
  if (fields.progressVolumes !== undefined) fields.progressVolumes = clamped(fields.progressVolumes, row.volumeTotal)
  return editFor(answer, fields, row)
}

/**
 * The fields needed to bring one checked writable tracker in line with `row`, or undefined when it
 * already matches what the row shows (within its own scale, status set, and episode count). A book's volumes are
 * brought in line as its chapters are.
 */
export const syncPatchFor = (answer: CompactAnswer, row: Row, shownScale?: string | null): Fields | undefined => {
  if (!writable(answer)) return undefined
  if (!row.status && row.progress === 0 && !row.progressVolumes && !isScored(row.score)) return undefined
  const { statuses, scoreScale, canClearScore } = answer.tracker
  const targetStatus = answer.state === 'NOT_LISTED' && !statuses ? (row.status ?? 'WATCHING') : row.status
  const wantStatus = targetStatus && (!statuses || statuses.includes(targetStatus)) ? targetStatus : undefined
  const canProgress = answer.tracker.canWriteProgress !== false && !countDiffers(answer, row.total)
  const targetProgress = clamped(row.progress, row.total)
  const targetVolumes = row.progressVolumes === undefined ? undefined : clamped(row.progressVolumes, row.volumeTotal)
  const entry = answer.entry
  const fields: Fields = {}

  if (answer.state === 'NOT_LISTED' && !statuses) {
    if (wantStatus) fields.status = wantStatus
    if (canProgress) fields.progress = targetProgress
    if (targetVolumes !== undefined) fields.progressVolumes = targetVolumes
    if (isScored(row.score)) fields.score = onScale(row.score, scoreScale)
    return Object.keys(fields).length ? fields : undefined
  }

  if (wantStatus && entry?.status !== wantStatus) fields.status = wantStatus
  if (canProgress) {
    const currentProgress = entry?.progress ?? 0
    if (statuses ? targetProgress > currentProgress : currentProgress !== targetProgress) {
      fields.progress = targetProgress
    }
  }
  if (targetVolumes !== undefined && (entry?.progressVolumes ?? 0) !== targetVolumes) fields.progressVolumes = targetVolumes
  const currentScore = isScored(entry?.score) ? entry!.score : null
  const compareScale = coarser(scoreScale, shownScale ?? scoreScale)
  if (isScored(row.score)) {
    const matches = currentScore !== null && onScale(currentScore, compareScale) === onScale(row.score, compareScale)
    if (!matches) fields.score = onScale(row.score, scoreScale)
  } else if (answer.state === 'LISTED' && currentScore !== null && canClearScore !== false) {
    fields.score = null
  }
  return editFor(answer, fields, row)
}

/** The per-tracker patches needed to sync every checked sendable tracker with `row`. */
export const syncPatches = (
  targets: readonly { answer: CompactAnswer, target: Target }[],
  row: Row,
  shownScale?: string | null,
): Record<string, Fields> => {
  const patches: Record<string, Fields> = {}
  for (const { answer, target } of targets) {
    if (target.kind !== 'check' || !target.sendable) continue
    const patch = syncPatchFor(answer, row, shownScale)
    if (patch) patches[answer.tracker.id] = patch
  }
  return patches
}

/**
 * Crunchyroll marks only the episode named by each save. Simkl's supported status list is
 * also restricted, but it takes the final count, so consecutive raises can travel together.
 */
export const stepsProgress = (tracking: Pick<CompactTracking, 'answers'> | null | undefined, tracker: string) =>
  tracker !== 'simkl' && !!tracking?.answers.find(answer => answer.tracker.id === tracker)?.tracker.statuses

/** The scores a scale's menu offers, on 0 to 100, as each lands on its face (tracking/score-scale.ts). */
export const PICKS: Record<string, number[]> = {
  POINT_3: [30, 50, 85],
  POINT_5: [20, 40, 60, 80, 100],
  POINT_10: [10, 20, 30, 40, 50, 60, 70, 80, 90, 100],
  POINT_10_DECIMAL: [10, 20, 30, 40, 50, 60, 70, 80, 90, 100],
  POINT_100: [10, 20, 30, 40, 50, 60, 70, 80, 90, 100],
}

/**
 * The scale the star offers: the coarsest among the trackers a pick would go to, so no tracker is sent
 * a score it cannot keep. Undefined with none to go to. `mixed` says the scales differ.
 */
export const pickerScale = (scales: readonly (string | null | undefined)[]) => {
  if (!scales.length) return undefined
  const known = scales.map(scale => scale && PICKS[scale] ? scale : 'POINT_100')
  const scale = known.reduce<string>((a, b) => coarser(a, b) ?? 'POINT_100', 'POINT_100')
  return { scale, mixed: new Set(known).size > 1 }
}

/** A pick on `scale`, as the 0 to 100 value that is written. */
export const written = (score: number, scale: string) => onScale(score, scale)

export type Outcome = { outcome: string, error?: Said | null }
/** How one tracker's write went, as `saveListEntry` reports it; a write that reached no tracker names none. */
export type TrackerOutcome = Outcome & { tracker: string }
export type Settled = { tracker: string, outcome: string, fields: Fields, error?: Said | null }
export type QueueState = { busy: boolean, failed?: { fields: Fields, error: Said }, refused?: Said }

type Timers = { set: (run: () => void, ms: number) => unknown, clear: (handle: unknown) => void }

// a removal and a change never fold into one write: the later of the two is what goes
const merge = (earlier: Fields | undefined, later: Fields | undefined): Fields =>
  !later ? earlier ?? {} : earlier?.remove || later.remove ? later : { ...earlier, ...later }

/**
 * The saves of one row, paced PER TRACKER.
 *
 * `stage` merges a change into each tracker's waiting fields (later fields win, and a removal and a
 * change replace each other), but on a tracker that `steps` a higher progress waits as a save of its
 * own behind the one before: there a save marks the one episode it names (Crunchyroll), so folding 19
 * and 20 into 20 would skip 19. An immediate stage sends at once; any other waits for `delay` of quiet,
 * which is what folds rapid + clicks into one save. At most one save is in flight per tracker, and a
 * change made meanwhile goes when it settles. Trackers never wait on each other: stub's own tracker
 * answers at once, MyAnimeList reads, writes and reads back.
 *
 * FAILED keeps its fields for `retry` and for the next change, since every write sets absolute values;
 * on a tracker that steps, with the saves that waited behind it. REFUSED drops them: the same write
 * would be refused again. What `fail` keeps are the row's own fields, which `shape` turns into that
 * tracker's (`patchFor`) when they go, since only then has it answered.
 */
export const createSaveQueue = (
  {
    send,
    onChange = () => {},
    shape = (_tracker, fields) => fields,
    steps = () => false,
    delay = 1000,
    timers = { set: (run, ms) => setTimeout(run, ms), clear: handle => clearTimeout(handle as ReturnType<typeof setTimeout>) },
  }:
  {
    send: (tracker: string, fields: Fields) => Promise<Outcome>
    onChange?: (settled?: Settled) => void
    shape?: (tracker: string, fields: Fields) => Fields | undefined
    steps?: (tracker: string) => boolean
    delay?: number
    timers?: Timers
  }
) => {
  // Keep the manual changes beside a merged save, in case the viewer opts out before it lands.
  type Save = { fields: Fields, manual?: Fields }
  const manual = (fields: Fields): Save => ({ fields, manual: fields })
  const waiting = new Map<string, Save[]>()
  const fromCards = new Map<string, Save[]>()
  const released = new Set<string>()
  const flying = new Map<string, Save | undefined>()
  const failed = new Map<string, { saves: Save[], error: Said, unsent?: true }>()
  const refused = new Map<string, Said>()
  let timer: unknown

  const line = (tracker: string, ...changes: (Save | undefined)[]) => changes.reduce<Save[]>((saves, change) => {
    const last = saves.at(-1)
    if (!change) return saves
    if (!last || (steps(tracker) && last.fields.progress !== undefined && change.fields.progress !== undefined
      && change.fields.progress > last.fields.progress)) return [...saves, change]
    return [...saves.slice(0, -1), {
      fields: merge(last.fields, change.fields),
      manual: last.manual || change.manual ? merge(last.manual, change.manual) : undefined,
    }]
  }, [])

  const kept = (tracker: string) => {
    const failure = failed.get(tracker)
    if (!failure?.unsent) return failure?.saves ?? []
    return failure.saves.map(({ fields, manual }) => {
      const shaped = shape(tracker, fields)
      return shaped && { fields: shaped, manual: manual === fields ? shaped : manual && shape(tracker, manual) }
    })
  }

  const discardCompletions = () => {
    const keep = (saves: Save[]) => saves.flatMap(save => save.manual ? [manual(save.manual)] : [])
    for (const [tracker, pending] of waiting) {
      const saves = keep(pending)
      if (saves.length) waiting.set(tracker, saves)
      else {
        waiting.delete(tracker)
        released.delete(tracker)
      }
    }
    for (const [tracker, failure] of failed) {
      failure.saves = keep(failure.saves)
      if (!failure.saves.length) failed.delete(tracker)
    }
    // An in-flight write can still succeed. If it fails, only its manual fields can be retried.
    for (const [tracker, sent] of flying) flying.set(tracker, sent?.manual && manual(sent.manual))
    onChange()
  }

  const next = (tracker: string) => {
    const [save, ...rest] = waiting.get(tracker) ?? []
    if (!save || !released.has(tracker) || flying.has(tracker)) return
    const { fields } = save
    if (rest.length) waiting.set(tracker, rest)
    else {
      waiting.delete(tracker)
      fromCards.delete(tracker)
      released.delete(tracker)
    }
    flying.set(tracker, save)
    const settle = (outcome: string, error?: Said | null) => {
      const retryable = flying.get(tracker)
      flying.delete(tracker)
      if (outcome === 'SAVED' || outcome === 'QUEUED') failed.delete(tracker)
      else if (!retryable) {
        onChange()
        next(tracker)
        return
      } else if (outcome === 'REFUSED') refused.set(tracker, error ?? forPage.formatMessage({ id: 'Refused', defaultMessage: 'Refused' }))
      else {
        const behind = steps(tracker) ? waiting.get(tracker) ?? [] : []
        if (behind.length) waiting.delete(tracker)
        failed.set(tracker, { saves: [retryable, ...behind], error: error ?? forPage.formatMessage({ id: 'Did not save', defaultMessage: 'Did not save' }) })
        const later = waiting.get(tracker)
        if (later) waiting.set(tracker, line(tracker, retryable, ...later))
      }
      onChange({ tracker, outcome, fields, error })
      next(tracker)
    }
    send(tracker, fields).then(
      ({ outcome, error }) => settle(outcome, error),
      error => settle('FAILED', error instanceof Error ? error.message : String(error)),
    )
    onChange()
  }

  const flush = () => {
    if (timer !== undefined) timers.clear(timer)
    timer = undefined
    for (const tracker of waiting.keys()) released.add(tracker)
    for (const tracker of [...released]) next(tracker)
  }

  return {
    discardCompletions,
    stage: (patches: Record<string, Fields>, immediate: boolean, source?: 'card' | 'completion') => {
      for (const [tracker, fields] of Object.entries(patches)) {
        const carried = kept(tracker)
        failed.delete(tracker)
        refused.delete(tracker)
        waiting.set(tracker, line(tracker, ...carried, ...waiting.get(tracker) ?? [], source === 'completion' ? { fields } : manual(fields)))
        if (source === 'card') fromCards.set(tracker, line(tracker, ...fromCards.get(tracker) ?? [], manual(fields)))
      }
      if (immediate) flush()
      else {
        if (timer !== undefined) timers.clear(timer)
        timer = timers.set(flush, delay)
        onChange()
      }
    },
    flush,
    /** Records fields that could not go at all, a paused or failing tracker, as a failed save. */
    fail: (tracker: string, fields: Fields, error: Said) => {
      failed.set(tracker, { saves: line(tracker, ...failed.get(tracker)?.saves ?? [], manual(fields)), error, unsent: true })
      onChange({ tracker, outcome: 'FAILED', fields, error })
    },
    retry: (tracker: string) => {
      if (!failed.has(tracker)) return
      const saves = line(tracker, ...kept(tracker), ...waiting.get(tracker) ?? [])
      failed.delete(tracker)
      if (saves.length) {
        waiting.set(tracker, saves)
        released.add(tracker)
        next(tracker)
      }
      onChange()
    },
    /**
     * Forgets what waits for a tracker the viewer stopped writing to, but for what its card staged
     * (`fromCard`), which goes to that tracker whether or not the row does.
     */
    drop: (tracker: string) => {
      const card = fromCards.get(tracker)
      if (card) waiting.set(tracker, card)
      else {
        waiting.delete(tracker)
        released.delete(tracker)
      }
      failed.delete(tracker)
      refused.delete(tracker)
      onChange()
    },
    dismiss: (tracker: string) => {
      refused.delete(tracker)
      onChange()
    },
    state: (tracker: string): QueueState => {
      const failure = failed.get(tracker)
      return {
        busy: flying.has(tracker) || waiting.has(tracker),
        failed: failure && { fields: failure.saves[0]!.fields, error: failure.error },
        refused: refused.get(tracker),
      }
    },
    idle: () => !flying.size && !waiting.size,
  }
}

export type SaveQueue = ReturnType<typeof createSaveQueue>
