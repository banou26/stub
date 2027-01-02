import type { Medium, TrackerList } from '../generated/schema/types.generated'
import type { CatalogLookup } from './identity'
import type { ImportedListEntry } from './import-list'

import { isCalendarTracker } from './account-trackers'
import { listBackfill } from './list-backfill'
import { readTrackerList, type ListProvider } from './read-list'

export type ListWriter = (entries: readonly ImportedListEntry[], current: () => boolean) => Promise<number>

const listed = (list: TrackerList | undefined, origin: string): list is TrackerList =>
  list?.tracker.id === origin && list.tracker.signedIn && list.state === 'LISTED' && list.items.length > 0

/** Only a new answer from a linked tracker can start a copy. A Stub journal update cannot trigger another one. */
export const automaticImport = (
  prepare: () => Promise<ListWriter | undefined>,
  catalog: () => Promise<CatalogLookup>,
  scopeOf: (origin: string) => AbortSignal | undefined,
) => {
  const readers = new Set<{ medium: Medium, signal: AbortSignal }>()
  return {
    observe(medium: Medium, signal: AbortSignal, table?: Promise<CatalogLookup | undefined>) {
      const reader = { medium, signal }
      readers.add(reader)
      const latest = new Map<string, TrackerList | undefined>()
      return {
        close: () => readers.delete(reader),
        async receive(origin: string, list?: TrackerList) {
          if (!isCalendarTracker(origin) || latest.get(origin) === list) return
          latest.set(origin, list)
          const scope = scopeOf(origin)
          if (!scope || scope.aborted || signal.aborted || !listed(list, origin)) return
          const current = () => !scope.aborted && scope === scopeOf(origin) && latest.get(origin) === list
          const [write, lookup] = await Promise.all([prepare(), table])
          if (write && current()) await write(listBackfill([list], medium, lookup), current)
        },
      }
    },

    // Settings and a title's sign-in can run without My list or Home being mounted. Only ask the
    // newly connected tracker, and only for the media that have no live list subscription.
    async connected(provider: ListProvider, signal: AbortSignal) {
      const { origin, media = ['VIDEO'] as const } = provider.extractor
      if (signal.aborted || !isCalendarTracker(origin)) return
      const missing = media.filter(medium => ![...readers].some(reader => reader.medium === medium && !reader.signal.aborted))
      if (!missing.length) return
      const write = await prepare()
      if (!write || signal.aborted) return
      const current = () => !signal.aborted
      for (const medium of missing) {
        if (!current()) return
        const list = await readTrackerList(provider, medium, signal).catch(() => undefined)
        if (!listed(list, origin) || !current()) continue
        const table = medium === 'VIDEO' ? await catalog().catch(() => undefined) : undefined
        if (current()) await write(listBackfill([list], medium, table), current)
      }
    },
  }
}
