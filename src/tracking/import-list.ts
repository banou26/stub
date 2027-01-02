import type { MediaIdentity } from './identity'
import type { JournalEntry, Patch, Stamp } from './journal'

import { originOf } from './identity'
import { joinOnIds } from './join-on-ids'
import { onScale } from './score-scale'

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
  const revision = sorted.find(row => total?.from && row.from === total.from && row.values.episodeCount != null
    && row.values.episodeCount >= (previous.progress ?? 0) && (row.at > total.at || (row.from === 'simkl' && !total.at)))
  const count = revision?.values.episodeCount ?? previous.episodeCount ?? sorted.find(row => row.values.episodeCount != null)?.values.episodeCount
  return {
    ids: [...ids].sort(),
    rows: sorted.filter(({ values }) => count == null || values.episodeCount == null || values.episodeCount === count),
  }
}

/** A provider may date an entire entry when only its score changed. Protect explicit
 * edits from an older play count, a default zero or the provider's lower precision. */
export const acceptsField = (row: Row, field: keyof Patch, previous: Patch, stamp?: Stamp) => {
  const before = previous[field]
  const value = row.values[field]
  if (field === 'status' && value === 'PLANNING' && (previous.progress || previous.progressVolumes)) return false
  if (!stamp) return true
  // Simkl publishes no dates. Its next result can refresh its own undated values only.
  const refresh = row.from === 'simkl' && stamp.from === 'simkl' && !row.at && !stamp.at
  if (!refresh && row.at <= stamp.at) return false
  if (!row.from) return true
  if (value === before && (refresh || !stamp.from)) return false
  if (field === 'score' && previous.score && onScale(previous.score, row.scale) === value && previous.score !== value) return false
  if (field === 'status' && value === 'WATCHING' && !stamp.from && (before === 'PAUSED' || before === 'DROPPED' || before === 'COMPLETED')) return false
  if (typeof before === 'number' && typeof value === 'number' && value < before) {
    if (field === 'rewatchCount') return false
    if ((field === 'progress' || field === 'progressVolumes') && row.values.status !== 'REWATCHING'
      && (!stamp.from || !value || refresh)) return false
  }
  return true
}
