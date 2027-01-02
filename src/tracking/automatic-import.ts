import type { Medium, TrackerList } from '../generated/schema/types.generated'
import type { CatalogLookup } from './identity'
import type { ListSession } from './site-session'
import type { ImportedListEntry } from './import-list'

import { isCalendarTracker } from './account-trackers'
import { listBackfill } from './list-backfill'
import { readTrackerList, type ListProvider } from './read-list'

export type ListWriter = (entries: readonly ImportedListEntry[], current: () => boolean) => Promise<number>

const listed = (list: TrackerList | undefined, origin: string): list is TrackerList =>
  list?.tracker.id === origin && list.tracker.signedIn && list.state === 'LISTED' && list.items.length > 0

/** Only a new answer from a linked tracker can start a copy. A Stub journal update cannot trigger another one. */
export const automaticImport = (
  prepare: (ownsDevice: ListSession['ownsDevice']) => Promise<ListWriter | undefined>,
  catalog: () => Promise<CatalogLookup>,
  scopeOf: (origin: string) => ListSession | undefined | Promise<ListSession | undefined>,
) => {
  const readers = new Set<{ medium: Medium, signal: AbortSignal, table?: Promise<CatalogLookup | undefined> }>()
  const reading = (medium: Medium) => [...readers].find(reader => reader.medium === medium && !reader.signal.aborted)
  return {
    observe(medium: Medium, signal: AbortSignal, table?: Promise<CatalogLookup | undefined>) {
      const reader = { medium, signal, table }
      readers.add(reader)
      return () => readers.delete(reader)
    },

    // The page can hear about a switch later than the worker, or vice versa. Pin the
    // source session and the journal before asking the provider, never on its reply.
    begin(origin: string, medium: Medium) {
      const reader = reading(medium)
      if (!reader || !isCalendarTracker(origin)) return
      const source = scopeOf(origin)
      if (!source) return
      const bind = async (scope?: ListSession) => {
        if (!scope || scope.signal.aborted) return
        const write = await prepare(scope.ownsDevice)
        if (write) return { scope, write }
      }
      const ready = (source instanceof Promise ? source.then(bind) : bind(source)).catch(() => undefined)
      return async (list: TrackerList) => {
        if (!listed(list, origin)) return
        const [bound, lookup] = await Promise.all([ready, reader.table])
        if (!bound) return
        const { scope, write } = bound
        const current = () => !scope.signal.aborted && scopeOf(origin) === scope
        if (current()) await write(listBackfill([list], medium, lookup), current)
      }
    },

    // Settings and a title's sign-in can run without My list or Home being mounted. Only ask the
    // newly connected tracker, and only for the media that have no live list subscription.
    async connected(provider: ListProvider, { signal, ownsDevice }: ListSession) {
      const { origin, media = ['VIDEO'] as const } = provider.extractor
      if (signal.aborted || !isCalendarTracker(origin)) return
      const missing = media.filter(medium => !reading(medium))
      if (!missing.length) return
      const write = await prepare(ownsDevice)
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
