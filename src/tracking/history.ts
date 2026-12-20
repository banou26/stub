import type { EntryValues, Patch, Stamp } from './journal'

const FIELDS = ['progress', 'progressVolumes', 'status', 'rewatchCount', 'score'] as const
type Values = Partial<Pick<EntryValues, typeof FIELDS[number]>>
const CORRECTION_MS = 5 * 60_000

/** The first and final values of one edit, addressed by the existing Stub list entry ID. */
export type Activity = {
  entry: string
  /** Provider, media and time for a one-way import. No viewer or activity identifier. */
  sourceId?: string
  at: number
  stamp: Stamp
  before: Values
  changes: Values
}

/** Each device writes its own events. A clear also suppresses older events from offline devices. */
export type History = { events: Activity[], cleared?: number }

const valid = (event: Activity) => typeof event?.entry === 'string'
  && Number.isSafeInteger(event.at) && Number.isSafeInteger(event.stamp?.at)
  && typeof event.stamp.by === 'string' && event.before != null && event.changes != null

/** Old files have no events. No date is inferred from the list's last update. */
export const readHistory = (raw?: History): History | undefined => {
  if (!raw || !Array.isArray(raw.events)) return undefined
  const cleared = Number.isSafeInteger(raw.cleared) ? raw.cleared : undefined
  return { cleared, events: raw.events.filter(event => valid(event) && event.stamp.at > (cleared ?? 0)) }
}

/** Merge revisions of the same correction without duplicating it or reviving an undo. */
export const mergeHistory = (a?: History, b?: History): History | undefined => {
  if (!a && !b) return undefined
  const cleared = Math.max(a?.cleared ?? 0, b?.cleared ?? 0)
  const byId = new Map<string, Activity>()
  for (const event of [...a?.events ?? [], ...b?.events ?? []]) {
    if (event.stamp.at <= cleared) continue
    const key = event.sourceId ?? event.stamp.by + ':' + event.at
    const old = byId.get(key)
    if (!old || old.stamp.at < event.stamp.at || (old.stamp.at === event.stamp.at && old.stamp.by < event.stamp.by)) byId.set(key, event)
  }
  return { cleared: cleared || undefined, events: [...byId.values()].sort((x, y) => x.at - y.at || x.stamp.by.localeCompare(y.stamp.by)) }
}

/** Record only actual changes to Stub tracking fields. No-op saves and refreshed artwork add nothing. */
export const recordChange = (history: History | undefined, entry: string, values: Partial<EntryValues>, patch: Patch, stamp: Stamp, removed?: Stamp): History | undefined => {
  const changed = FIELDS.filter(key => patch[key] !== undefined && patch[key] !== (values[key] ?? null))
  if (!changed.length) return history
  const events = history?.events ?? []
  const prior = events.findLast(e => e.entry === entry && !e.sourceId && e.stamp.by === stamp.by)
  const correcting = prior && prior.at > (removed?.at ?? 0) && stamp.at - prior.at <= CORRECTION_MS
  const before: Values = correcting ? { ...prior.before } : {}
  const changes: Values = correcting ? { ...prior.changes } : {}
  for (const key of changed) {
    if (!(key in before)) Object.assign(before, { [key]: values[key] ?? null })
    if (patch[key] === before[key]) delete changes[key]
    else Object.assign(changes, { [key]: patch[key] })
  }
  // An empty revision is a tombstone until another tab has seen the undo.
  const next = { entry, at: correcting ? prior.at : stamp.at, stamp, before, changes }
  return { ...history, events: correcting ? events.map(event => event === prior ? next : event) : [...events, next] }
}
