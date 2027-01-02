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
  for (const { identity, values, updatedAt, from, scale } of records) {
    if (identity.kind !== 'catalogue' && identity.kind !== 'keys') continue
    const at = updatedAt ?? 0
    if (!Number.isSafeInteger(at) || at < 0 || at > now) continue
    const aliases = identity.kind === 'catalogue' ? identity.ids : identity.keys
    if (!aliases.length) continue
    const entries = find(identity)
    const refs = aliases.map(id => (identity.medium ?? 'VIDEO') + ':' + id)
    for (const entry of entries) refs.push('entry:' + entry.id)
    candidates.push({ row: { identity, values, at, from, scale }, entries, refs })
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
  const sorted = [...rows].sort((a, b) => b.at - a.at)
  // A tracker's own estimate can change as episodes air. A different provider's
  // conflicting total can instead describe a different split of the same work.
  const revision = sorted.find(row => total && confirmed(total, row.from) && row.values.episodeCount != null
    && row.values.episodeCount >= (previous.progress ?? 0)
    && (row.at > total.at || (row.at === total.at && increasedTotal(row.values, previous)) || (row.from === 'simkl' && !total.at)))
  const count = revision?.values.episodeCount ?? previous.episodeCount ?? sorted.find(row => row.values.episodeCount != null)?.values.episodeCount
  return {
    ids: [...ids].sort(),
    rows: sorted.filter(({ values }) => count == null || values.episodeCount == null || values.episodeCount === count),
  }
}

// A new total can appear without a new play. A corrected 3/8 reopens a Trakt
// season that was marked complete at 3/3, but never reopens a manual completion.
const correctsTotal = (row: Row, field: keyof Patch, previous: Patch, stamp: Stamp) => {
  if (row.at !== stamp.at || !confirmed(stamp, row.from) || !increasedTotal(row.values, previous)) return false
  return field === 'episodeCount' || (field === 'status' && previous.status === 'COMPLETED'
    && row.values.status === 'WATCHING' && row.values.progress === previous.progress)
}

/** A provider may date an entire entry when only its score changed. A read never
 * rewinds progress outside a rewatch or replaces a precise rating with a rounded one. */
export const importedField = (
  rows: Row[], field: keyof Patch, prior: Patch, old: Stamp | undefined, removed: number, write: Stamp,
) => {
  const latest = rows.find(row => row.values[field] != null && row.at > removed)
  if (!latest) return
  const precise = field === 'score' && rows.find(row => row.at > removed
    && refinesScore(row.values.score, row.scale, latest.values.score, latest.scale))
  const source = precise || latest
  const before = prior[field]
  const value = source.values[field]
  const stamp: Stamp = { at: latest.at, by: write.by, from: source.from }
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
  if (!refresh && latest.at <= old.at) {
    if (!correctsTotal(source, field, prior, old)) return
    stamp.seen = write.at
  }
  if (value === before && (refresh || !old.from)) return
  if (field === 'status' && value === 'WATCHING' && !old.from
    && (before === 'PAUSED' || before === 'DROPPED' || before === 'COMPLETED')) return
  if (typeof before === 'number' && typeof value === 'number' && value < before) {
    if (field === 'rewatchCount') return
    if ((field === 'progress' || field === 'progressVolumes') && source.values.status !== 'REWATCHING') return
  }
  return { value, stamp }
}
