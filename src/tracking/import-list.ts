import type { MediaIdentity } from './identity'
import type { JournalEntry, Patch, Stamp } from './journal'

import { originOf } from './identity'
import { joinOnIds } from './join-on-ids'
import { refinesScore } from './score-scale'

/** Only the provider name and its score scale, never a viewer name or account id. */
export type ImportedListEntry = {
  identity: MediaIdentity
  values: Patch
  from?: string
  scale?: string
  updatedAt?: number | null
  /** A separately dated field still belongs to this run, but cannot revise its total. */
  runCount?: number | null
  resetAt?: number
  resumedAt?: number
}

type Writable = Extract<MediaIdentity, { kind: 'catalogue' | 'keys' }>
type Row = Omit<ImportedListEntry, 'identity' | 'updatedAt'> & { identity: Writable, at: number }
type Group = { rows: Row[], entries: Set<JournalEntry> }

/**
 * Join tracker answers by catalogue id or an existing Stub entry. Two catalogue runs sharing a
 * show's playback key stay separate. A bridge can join groups that arrived earlier in either order.
 */
export const groupListImports = (
  records: readonly ImportedListEntry[], now: number, find: (identity: Writable) => JournalEntry[],
) => {
  const candidates: { row: Row, entries: JournalEntry[], refs: string[] }[] = []
  for (const { identity, values, updatedAt, ...metadata } of records) {
    if (identity.kind !== 'catalogue' && identity.kind !== 'keys') continue
    const at = updatedAt ?? 0
    if (!Number.isSafeInteger(at) || at < 0 || at > now) continue
    const aliases = identity.kind === 'catalogue' ? identity.ids : identity.keys
    if (!aliases.length) continue
    const entries = find(identity)
    const refs = aliases.map(id => (identity.medium ?? 'VIDEO') + ':' + id)
    for (const entry of entries) refs.push('entry:' + entry.id)
    const runCount = values.episodeCount ?? metadata.runCount
    const revision = metadata.resumedAt
    const resumedAt = metadata.from === 'trakt' && revision && revision > at && revision <= now ? revision : undefined
    candidates.push({ row: { ...metadata, identity, values, at, runCount, resumedAt }, entries, refs })
  }
  return joinOnIds(candidates, item => item.refs).map(({ members }): Group => ({
    rows: members.map(item => item.row),
    entries: new Set(members.flatMap(item => item.entries)),
  }))
}

const confirmed = (stamp: Stamp, from?: string) =>
  !!from && (stamp.from === from || stamp.confirmedBy?.includes(from))

const increasedTotal = (values: Patch, previous: Patch) =>
  values.episodeCount != null && previous.episodeCount != null && values.episodeCount > previous.episodeCount

/** A conflicting catalogue id or two incompatible media cannot be permanently joined in the journal. */
export const comparableImports = ({ rows, entries }: Group, previous: Patch, total?: Stamp) => {
  const ids = new Set<string>()
  const keys = new Set<string>()
  for (const entry of entries) for (const id of entry.ids) ids.add(id)
  for (const { identity } of rows) {
    if ((identity.medium ?? 'VIDEO') !== (rows[0]?.identity.medium ?? 'VIDEO')) return
    if (identity.kind === 'catalogue') for (const id of identity.ids) ids.add(id)
    else for (const key of identity.keys) keys.add(key)
  }
  const refs = [...ids, ...keys]
  if (new Set(refs.map(originOf)).size !== refs.length) return
  const sorted = rows.filter(row => row.runCount == null || row.runCount >= Math.max(previous.progress ?? 0, row.values.progress ?? 0))
    .sort((a, b) => b.at - a.at || (b.resumedAt ?? 0) - (a.resumedAt ?? 0))
  // A tracker's own estimate can change as episodes air. A different provider's
  // conflicting total can instead describe a different split of the same work.
  const revision = sorted.find(row => total && confirmed(total, row.from) && row.values.episodeCount != null
    && (row.at > total.at || (row.at === total.at && increasedTotal(row.values, previous)) || (row.from === 'simkl' && !total.at)))
  const estimate = revision ?? (previous.episodeCount == null ? sorted.find(row => row.values.episodeCount != null) : undefined)
  const count = estimate?.values.episodeCount ?? previous.episodeCount
  const origin = estimate ?? total
  const matching = sorted.filter(({ runCount, values, at }) => {
    if (count == null) return true
    if (runCount != null) return runCount === count
    return (values.progress ?? 0) <= count || (origin?.from && at > origin.at)
  })
  const resumed = matching.reduce((at, row) => Math.max(at, row.resumedAt ?? 0), 0)
  // A late dropped response may still carry the latest play or rating.
  const kept = !resumed ? matching : matching.map(row =>
    row.from === 'trakt' && row.values.status === 'DROPPED' && row.at < resumed
      ? { ...row, values: { ...row.values, status: undefined } } : row)
  return { ids: [...ids].sort(), rows: kept }
}

// A new total can appear without a new play. A corrected 3/8 reopens a Trakt
// season that was marked complete at 3/3, but never reopens a manual completion.
const correctsTotal = (row: Row, field: keyof Patch, previous: Patch, stamp: Stamp) => {
  if (field === 'episodeCount' && previous.episodeCount == null && stamp.from && row.at === stamp.at) return true
  if (row.at !== stamp.at || !confirmed(stamp, row.from) || !increasedTotal(row.values, previous)) return false
  return field === 'episodeCount' || (field === 'status' && previous.status === 'COMPLETED'
    && row.values.status === 'WATCHING' && row.values.progress === previous.progress)
}

// Removing a drop can restore an older Trakt status, but never over a more recent edit elsewhere.
const statusDate = (row: Row, prior: Patch, old?: Stamp) =>
  row.resumedAt && (!old || old.at < row.at || (old.from === 'trakt' && (prior.status === 'DROPPED' || prior.status === row.values.status)))
    ? row.resumedAt : row.at

// The reset must still be the winning status and fall between the two plays.
const startsRewatch = (source: Row, rows: Row[], prior: Patch, progress: Stamp, status?: Stamp) => {
  if (source.from !== 'trakt') return source.values.status === 'REWATCHING'
  const reset = source.resetAt
  if (!reset || reset <= progress.at || reset > source.at) return false
  const latest = rows.find(row => row.values.status != null)
  if (latest?.from !== 'trakt' || latest.values.status !== 'REWATCHING' || latest.at !== reset) return false
  return !status || statusDate(latest, prior, status) > status.at
    || (reset === (status.activityAt ?? status.at) && status.from === 'trakt' && prior.status === 'REWATCHING')
}

/** A provider may date an entire entry when only its score changed. A read never
 * rewinds progress outside a rewatch or replaces a precise rating with a rounded one. */
export const importedField = (
  rows: Row[], field: keyof Patch, prior: Patch, stamps: Partial<Record<keyof Patch, Stamp>>, removed: number, write: Stamp,
) => {
  const latest = rows.find(row => row.values[field] != null && row.at > removed)
  if (!latest) return
  const precise = field === 'score' && rows.find(row => row.at > removed
    && refinesScore(row.values.score, row.scale, latest.values.score, latest.scale))
  const source = precise || latest
  const before = prior[field]
  const old = stamps[field]
  const value = source.values[field]
  const at = field === 'status' ? statusDate(source, prior, old) : latest.at
  const stamp: Stamp = { at, by: write.by, from: source.from }
  if (at > latest.at) {
    stamp.activityAt = before === value && old ? Math.max(old.activityAt ?? old.at, source.at) : source.at
  }
  if (field === 'score' && source.scale) stamp.scale = source.scale
  if (!latest.at && source.from === 'simkl') stamp.seen = write.at
  if (field === 'status' && value === 'PLANNING' && (prior.progress || prior.progressVolumes)) return
  if (!old) return { value, stamp }

  if (field === 'episodeCount' && before === value && source.from) {
    if (confirmed(old, source.from)) return
    const confirmation = old.from
      ? { confirmedBy: [...old.confirmedBy ?? [], source.from] }
      : { from: source.from }
    return { value, stamp: { ...old, ...confirmation, seen: write.at } }
  }

  // Keep the latest agreement's date in both arrival orders. A direct Stub edit
  // has no source scale and cannot be refined by an older entry.
  if (field === 'score') {
    if (refinesScore(prior.score, old.scale, source.values.score, source.scale)) {
      if (!old.from || latest.at <= old.at) return
      return { value: before, stamp: { ...old, at: latest.at, by: write.by } }
    }
    if (old.from && latest.at <= old.at && refinesScore(source.values.score, source.scale, prior.score, old.scale)) {
      return { value, stamp: { ...stamp, at: old.at, seen: write.at } }
    }
  }

  const refresh = source.from === 'simkl' && old.from === 'simkl' && !latest.at && !old.at
  if (!refresh && stamp.at <= old.at) {
    if (!correctsTotal(source, field, prior, old)) return
    stamp.seen = write.at
  }
  if (value === before && (refresh || !old.from)) return
  if (value === before && (source.from === 'mal' || source.from === 'anilist')
    && (field === 'status' || field === 'progress' || field === 'progressVolumes' || field === 'rewatchCount')) {
    stamp.activityAt = old.activityAt ?? old.at
  }
  if (field === 'status' && value === 'WATCHING' && !old.from
    && (before === 'PAUSED' || before === 'DROPPED' || before === 'COMPLETED')) return
  if (typeof before === 'number' && typeof value === 'number' && value < before) {
    if (field === 'rewatchCount') return
    if ((field === 'progress' || field === 'progressVolumes') && !startsRewatch(source, rows, prior, old, stamps.status)) return
  }
  return { value, stamp }
}
