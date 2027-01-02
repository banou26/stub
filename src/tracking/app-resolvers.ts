// The app-level tracking resolvers over whichever trackers they are handed. worker/resolvers/tracking
// hands them the real ones; a test hands them fakes, since the real ones are built by
// worker/extractor.ts, which cannot load under vitest.

import type { Medium, Resolvers, SaveListEntryInput, Tracker, Tracking, ViewerLists } from '../generated/schema/types.generated'
import type { CatalogLookup } from './identity'
import type { automaticImport } from './automatic-import'

import { openFanout, type FanoutEntry } from '../worker/fanout'
import { DELETE_LIST_ENTRY_DOCUMENT, ENTRY_DETAILS_DOCUMENT, LISTS_DOCUMENT, SAVE_LIST_ENTRY_DOCUMENT, TRACKING_DOCUMENT } from '../worker/tracking-document'
import { forPage } from '../i18n/said'
import { supportsEntryDetails } from './entry-details'
import { aggregateTracking, mediumOrVideo } from './aggregate'
import { answerCollector, changes, writeToTargets } from './collect'
import { joinLists, listCollector, viewerListsId } from './lists'
import { decodeRouteUri, isAggregatedUri, isUri } from '../utils/uri'

/**
 * A tracker as the app reaches it: the fan-out's entry, which also takes mutations. `media` is what its
 * definition exports as the media it keeps, VIDEO alone when it exports none.
 */
export type TrackerProvider = FanoutEntry & {
  extractor: { origin: string, media?: readonly Medium[] }
  client: FanoutEntry['client'] & { mutation: (query: any, variables: any) => { toPromise: () => Promise<any> } }
}

// Validate before the fan-out splits the write into single-target requests. A private
// field, even one being cleared, must never reach a second tracker.
const validEdit = (input: SaveListEntryInput) => {
  const personal = input.previousLists != null || ['notes', 'isPrivate', 'customLists', 'favorite'].some(key => key in input.entry)
  if (!personal && input.editId == null && input.stubDevice == null) return true
  const [tracker] = input.trackers
  if (input.trackers.length !== 1 || !tracker || !supportsEntryDetails(tracker) || !input.editId || input.autoPause) return false
  return tracker === 'stub' ? !personal && Boolean(input.stubDevice) : input.stubDevice == null
}

/**
 * Every question names a medium, VIDEO when it names none, and reaches only the trackers that keep it.
 * `tracking` asks every such tracker (or those `input.trackers` names) through the shared fan-out and
 * yields every answer with a display-only summary, again whenever any tracker answers anew.
 * `viewerLists` asks every such tracker for its whole list the same way, and yields them joined through
 * `catalog`, the bundled id table. `saveListEntry` and `deleteListEntry` go to the trackers the input
 * names and to no other, and one that does not keep the medium is refused.
 */
export const trackingResolvers = <E extends TrackerProvider>(
  entries: readonly E[], trackerOf: (entry: E) => Tracker, catalog?: () => Promise<CatalogLookup>,
  copies?: ReturnType<typeof automaticImport>,
) => {
  const keeping = (medium?: Medium | null) => entries.filter(entry => (entry.extractor.media ?? [mediumOrVideo()]).includes(mediumOrVideo(medium)))
  const find = (id: string) => entries.find(entry => entry.extractor.origin === id)
  const send = (document: string, input: { medium?: Medium | null }) =>
    async (entry: E, tracker: string) =>
      keeping(input.medium).includes(entry)
        ? await entry.client.mutation(document, { input: { ...input, trackers: [tracker] } }).toPromise()
        : { data: null }

  return {
    Query: {},
    Mutation: {
      saveListEntry: (_parent, { input }) => {
        if (!validEdit(input)) return input.trackers.map(tracker => ({
          tracker, outcome: 'REFUSED' as const, entry: null,
          error: forPage.formatMessage({ id: 'Unsupported or missing parameters', defaultMessage: 'Unsupported or missing parameters' }),
        }))
        return writeToTargets(input.trackers, find, send(SAVE_LIST_ENTRY_DOCUMENT, input), 'saveListEntry')
      },
      deleteListEntry: (_parent, { input }) =>
        writeToTargets(input.trackers, find, send(DELETE_LIST_ENTRY_DOCUMENT, input), 'deleteListEntry'),
    },
    Subscription: {
      tracking: {
        resolve: (parent: Tracking) => parent,
        subscribe: async function* (_parent, { input }, ctx) {
          const uri = decodeRouteUri(input.uri)
          if (!uri || !(isUri(uri) || isAggregatedUri(uri))) {
            console.warn(`tracking: refused '${input.uri}', which names no uri`)
            yield null
            return
          }
          const kept = keeping(input.medium)
          const asked = input.trackers ? kept.filter(entry => input.trackers!.includes(entry.extractor.origin)) : kept
          if (input.details && (input.trackers?.length !== 1 || asked.length !== 1 || !supportsEntryDetails(asked[0]!.extractor.origin))) {
            yield null
            return
          }
          const collected = answerCollector(uri, asked, trackerOf, input.medium)
          // listening before asking, so no answer can land ahead of the wake it should cause; a burst
          // of answers is one yield. The first wake is the subscription's own, so every tracker is drawn
          // (loading) without waiting on the slowest start, with whatever answered in its first 30 ms
          const wakes = changes(listener => {
            const stop = collected.subscribe(listener)
            listener()
            return stop
          }, { signal: ctx.request.signal, debounceMs: 30 })
          // the same fan-out the media page asks its sources through, over the trackers alone and
          // with a document of its own (see tracking-document.ts for why not the page's)
          const fanout = openFanout({
            entries: asked, query: input.details ? ENTRY_DETAILS_DOCUMENT : TRACKING_DOCUMENT,
            variables: { input: { uri, medium: input.medium, ...input.details && { details: true, trackers: input.trackers } } },
            onResult: collected.onResult,
          })
          try {
            for await (const _ of wakes) {
              const tracking = aggregateTracking(uri, collected.answers(), input.medium)
              // Keep a single provider's details separate from the cached row of all trackers.
              if (input.details) tracking._id = `edit:${input.trackers![0]}:${tracking._id}`
              yield tracking
            }
          } finally {
            await Promise.allSettled(fanout.subscriptions.map(subscription => subscription.unsubscribe()))
          }
        }
      },
      viewerLists: {
        resolve: (parent: ViewerLists) => parent,
        subscribe: async function* (_parent, { medium }, ctx) {
          const asked = keeping(medium)
          const collected = listCollector(asked, trackerOf, medium)
          // asked beside the trackers rather than before them; without it every entry is its own row. It
          // holds anime only, so a book list never asks for it
          const table = medium === 'BOOK' ? undefined : catalog?.().catch(() => undefined)
          const wakes = changes(listener => {
            const stop = collected.subscribe(listener)
            listener()
            return stop
          }, { signal: ctx.request.signal, debounceMs: 30 })
          const stopCopy = copies?.observe(mediumOrVideo(medium), ctx.request.signal, table)
          const fanout = openFanout({ entries: asked, query: LISTS_DOCUMENT, variables: { medium }, onResult: collected.onResult })
          try {
            for await (const _ of wakes) {
              const lookup = await table
              const lists = collected.lists()
              yield { _id: viewerListsId(medium), lists, rows: joinLists(lists, lookup, medium) }
            }
          } finally {
            stopCopy?.()
            await Promise.allSettled(fanout.subscriptions.map(subscription => subscription.unsubscribe()))
          }
        }
      },
    }
  } satisfies Resolvers
}
