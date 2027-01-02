import type { MediaIdentity } from './identity'
import type { JournalEntry, Patch } from './journal'

import { originOf } from './identity'
import { joinOnIds } from './join-on-ids'

/** The source's update time in milliseconds since the epoch. An undated value can only fill a gap. */
export type ImportedListEntry = {
  identity: MediaIdentity
  values: Patch
  updatedAt?: number | null
}

type Writable = Extract<MediaIdentity, { kind: 'catalogue' | 'keys' }>
type Row = { identity: Writable, values: Patch, at: number }
type Group = { rows: Row[], entries: Set<JournalEntry> }

/**
 * Join tracker answers by catalogue id or an existing Stub entry. Two catalogue runs sharing a
 * show's playback key stay separate. A bridge can join groups that arrived earlier in either order.
 */
export const groupListImports = (
  records: readonly ImportedListEntry[], now: number, find: (identity: Writable) => JournalEntry[],
) => {
  const candidates: { row: Row, entries: JournalEntry[], refs: string[] }[] = []
  for (const { identity, values, updatedAt } of records) {
    if (identity.kind !== 'catalogue' && identity.kind !== 'keys') continue
    const at = updatedAt ?? 0
    if (!Number.isSafeInteger(at) || at < 0 || at > now) continue
    const aliases = identity.kind === 'catalogue' ? identity.ids : identity.keys
    if (!aliases.length) continue
    const entries = find(identity)
    const refs = aliases.map(id => (identity.medium ?? 'VIDEO') + ':' + id)
    for (const entry of entries) refs.push('entry:' + entry.id)
    candidates.push({ row: { identity, values, at }, entries, refs })
  }
  return joinOnIds(candidates, item => item.refs).map(({ members }): Group => ({
    rows: members.map(item => item.row),
    entries: new Set(members.flatMap(item => item.entries)),
  }))
}

/** A conflicting catalogue id or two incompatible media cannot be permanently joined in the journal. */
export const comparableImports = ({ rows, entries }: Group, episodeCount?: number | null) => {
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
  const count = episodeCount ?? sorted.find(row => row.values.episodeCount != null)?.values.episodeCount
  return {
    ids: [...ids].sort(),
    rows: sorted.filter(({ values }) => count == null || values.episodeCount == null || values.episodeCount === count),
  }
}
