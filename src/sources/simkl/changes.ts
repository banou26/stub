import type { ListEntryInput, ListStatus } from '../../generated/schema/types.generated'
import type { SimklTitle } from './identity'
import type { SimklRow } from './list-api'

import { nativeScore } from '../../tracking/score-scale'

type Status = Exclude<ListStatus, 'REWATCHING'>

export type SimklChange =
  | { kind: 'status', status: Status }
  | { kind: 'rating', stars: number }
  | { kind: 'progress', progress: number }
  | { kind: 'previous' }
  | { kind: 'remove' }

export type SimklPlan = {
  kind: 'plan'
  title: SimklTitle
  changes: SimklChange[]
  expect: { status?: Status, progress?: number, score?: number | null } | null
}

export type SimklRefusal = 'unreadable' | 'unsupported' | 'status' | 'rating' | 'progress' | 'tv-progress' | 'history' | 'lower'

const refusal = (reason: SimklRefusal) => ({ kind: 'refused' as const, reason })
const whole = (n: number) => Number.isInteger(n) && n >= 0 && n <= 2_147_483_647
const validTitle = ({ type, id, film }: SimklTitle) =>
  /^[1-9]\d*$/.test(id) && Number.isSafeInteger(Number(id)) &&
  (type === 'anime' || (type === 'tv' && !film) || (type === 'movies' && film !== false))

const isFilm = (title: SimklTitle) => title.type === 'movies' || title.film === true
const supported = (status: ListStatus, film: boolean): status is Status =>
  status === 'PLANNING' || status === 'COMPLETED' || status === 'DROPPED' ||
  (!film && (status === 'WATCHING' || status === 'PAUSED'))

const sameEntry = (title: SimklTitle, row: SimklRow) => {
  if (!validTitle(row) || row.id !== title.id || row.type !== title.type) return false
  if (title.film != null && row.film != null && title.film !== row.film) return false
  const film = isFilm(title) || isFilm(row)
  if (!supported(row.status, film)) return false
  if (row.score !== null && (!whole(row.score) || row.score < 10 || row.score > 100 || row.score % 10 !== 0)) return false
  if (film) return row.progress === Number(row.status === 'COMPLETED') && row.episodeCount === 1
  if (row.episodeCount !== null && (!whole(row.episodeCount) || !row.episodeCount)) return false
  return row.progress === null || (whole(row.progress) && (row.episodeCount === null || row.progress <= row.episodeCount))
}

/** A missing response cannot authorize an edit. Only an explicit null means an unlisted work. */
export const planSimklChange = (
  title: SimklTitle,
  before: SimklRow | null | undefined,
  input: ListEntryInput | 'remove',
): SimklPlan | { kind: 'refused', reason: SimklRefusal } => {
  if (!validTitle(title) || before === undefined || (before && !sameEntry(title, before))) return refusal('unreadable')
  if (input === 'remove') return { kind: 'plan', title, changes: before ? [{ kind: 'remove' }] : [], expect: null }
  if (input.progressVolumes !== undefined || input.startedAt !== undefined ||
    input.completedAt !== undefined || input.rewatchCount !== undefined) return refusal('unsupported')

  const film = isFilm(title) || before?.film === true
  if (input.status === null || (input.status !== undefined && !supported(input.status, film))) return refusal('status')
  if (input.score != null && (!whole(input.score) || input.score > 100)) return refusal('rating')
  const progress = input.progress === undefined ? undefined : input.progress ?? 0
  const total = film ? 1 : before?.episodeCount
  if (progress !== undefined && (!whole(progress) || (total != null && progress > total))) return refusal('progress')

  const changes: SimklChange[] = []
  const expect: NonNullable<SimklPlan['expect']> = {}
  let status = input.status
  if (film) {
    // Viewing a movie is a single status move. There is no episode history to edit.
    if (progress !== undefined) {
      status ??= progress === 1 ? 'COMPLETED' : before?.status === 'DROPPED' ? 'DROPPED' : 'PLANNING'
      if (progress !== Number(status === 'COMPLETED')) return refusal('progress')
    }
    if (status !== undefined) expect.progress = Number(status === 'COMPLETED')
  } else if (progress !== undefined) {
    expect.progress = progress
    const current = before ? before.progress : 0
    if (progress !== current) {
      // TV counts span seasons. An anime count describes a prefix only when it equals the last
      // episode watched. Advancing over a gap would silently mark every skipped episode.
      if (title.type === 'tv') return refusal('tv-progress')
      if (current == null || (before && before.lastEpisode !== current)) return refusal('history')
      if (progress < current - 1) return refusal('lower')
      // A single step back preserves the earlier episodes. Never clear and recreate history.
      changes.push(progress < current ? { kind: 'previous' } : { kind: 'progress', progress })
    }
    if (status === 'PLANNING' && progress > 0) return refusal('progress')
    if (status === 'COMPLETED' && (progress === 0 || (total != null && progress !== total))) return refusal('progress')
  }

  if (!before && !status) return refusal('status')
  if (status !== undefined) {
    expect.status = status
    // Add before sending episode edits. Progress can change the status, so set an explicit
    // pause or drop after it. A score-only edit never sends another status or episode count.
    if (!before && changes.length) {
      changes.unshift({ kind: 'status', status: 'WATCHING' })
      if (status !== 'WATCHING') changes.push({ kind: 'status', status })
    } else if (status !== before?.status || (changes.length && status !== 'WATCHING')) {
      changes.push({ kind: 'status', status })
    }
  }

  if (input.score !== undefined) {
    const stars = input.score ? nativeScore(input.score, 'POINT_10') : 0
    expect.score = stars ? stars * 10 : null
    if (expect.score !== (before?.score ?? null)) changes.push({ kind: 'rating', stars })
  }
  return { kind: 'plan', title, changes, expect }
}

/** Confirm the title and each requested field on the fresh discover row. */
export const simklMatches = ({ title, changes, expect }: SimklPlan, after: SimklRow | null | undefined): boolean => {
  if (!expect) return after === null
  if (!after || !sameEntry(title, after)) return false
  if (expect.status !== undefined && expect.status !== after.status) return false
  if (expect.score !== undefined && expect.score !== after.score) return false
  if (expect.progress === undefined) return true
  if (expect.progress !== after.progress) return false
  // A sync can repeat a count alongside a new rating. Only a real episode edit requires
  // the resulting history to be contiguous.
  const editedEpisodes = changes.some(change => change.kind === 'progress' || change.kind === 'previous')
  return !editedEpisodes || (!isFilm(after) && after.lastEpisode === expect.progress)
}
