import type { AutoPauseGuard, ListEntry, ListEntryInput } from '../generated/schema/types.generated'

import { monthAfter } from '../utils/month-after'

/** Recheck the tracker's own entry at the write boundary. A pause can never add a title or set other fields. */
export const unchangedForPause = (guard: AutoPauseGuard, change: ListEntryInput, current: ListEntry | null | undefined): boolean =>
  change.status === 'PAUSED' && Object.keys(change).length === 1 && current?.status === 'WATCHING'
  && current._id === guard.id && current.updatedAt === guard.updatedAt
  && (current.progress ?? null) === (guard.progress ?? null) && (current.progressVolumes ?? null) === (guard.progressVolumes ?? null)
  && monthAfter(Date.parse(current.activityAt ?? guard.updatedAt)) <= Date.now()
