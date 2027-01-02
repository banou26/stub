// The stub tracker's resolvers over a journal it is handed, so a test can serve them over a journal
// kept in memory. ./tracker.ts hands them this device's.

import type { ListEntry, ListItem, Medium, Resolvers, SaveListEntryInput, Tracker, TrackerAnswer, Tracking, TrackingInput, WriteOutcome } from '../../generated/schema/types.generated'
import type { SessionScope } from '../../tracking/account-link'
import type { Found, Journal, JournalEntry, Patch } from '../../tracking/journal'

import { unchangedForPause } from '../../tracking/auto-pause-guard'
import { forPage, saidOf, type Said } from '../../i18n/said'
import { answerId, changes, errorAnswer } from '../../tracking/collect'
import { mediumOrVideo, trackingId } from '../../tracking/aggregate'
import { catalogFor, entryMediaUri, identify, newEntryIdentity, type CatalogLookup, type MediaIdentity } from '../../tracking/identity'
import { compareStamps, entryMedium, foundOf, liveValues, patchFrom } from '../../tracking/journal'
import { joinOnIds } from '../../tracking/join-on-ids'
import { ownList } from '../../tracking/lists'
import { STUB_ICON } from './icon'

export const STUB_TRACKER_ID = 'stub'

const ON_THIS_DEVICE = forPage.formatMessage({ id: 'This device', defaultMessage: 'This device' })

/** What the tracker reads off its request context, beside what every provider gets. */
export type StubTrackerContext = {
  catalog: () => Promise<CatalogLookup>
  request: { signal: AbortSignal }
}

export const stubTracker: Tracker = {
  id: STUB_TRACKER_ID,
  name: 'Stub',
  icon: STUB_ICON,
  color: null,
  // nothing to sign in to: the list is this device's, or the FKN account's while one is signed in
  signedIn: true,
  account: ON_THIS_DEVICE,
  canWrite: true,
  scoreScale: 'POINT_100',
}

/** The tracker as it answers, naming whose list it holds. */
export const stubTrackerAt = (where: SessionScope): Tracker =>
  ({ ...stubTracker, account: where === 'account' ? forPage.formatMessage({ id: 'FKN account', defaultMessage: 'FKN account' }) : ON_THIS_DEVICE })

const iso = (at: number | undefined) => at ? new Date(at).toISOString() : null

// The entry can span several devices. Score and cover edits change updatedAt without moving playback.
const lastActivity = (entries: JournalEntry[]) => {
  let newest = 0
  for (const { fields, deleted } of entries) {
    for (const key of ['status', 'progress', 'progressVolumes', 'rewatchCount'] as const) {
      const stamp = fields[key]?.stamp
      if (stamp && compareStamps(stamp, deleted) > 0) newest = Math.max(newest, stamp.activityAt ?? stamp.at)
    }
  }
  return iso(newest)
}

const listEntryOf = (entry: JournalEntry, values: Found & { state: 'LISTED' | 'NOT_LISTED' }): ListEntry => ({
  _id: `${STUB_TRACKER_ID}:${entry.id}`,
  tracker: STUB_TRACKER_ID,
  mediaUri: entryMediaUri(entry),
  status: values.values.status ?? null,
  progress: values.values.progress ?? null,
  score: values.values.score ?? null,
  startedAt: values.values.startedAt ?? null,
  completedAt: values.values.completedAt ?? null,
  rewatchCount: values.values.rewatchCount ?? null,
  progressVolumes: values.values.progressVolumes ?? null,
  updatedAt: iso(values.updatedAt),
  activityAt: lastActivity(values.entries),
  url: null,
  title: values.values.title ?? null,
  cover: values.values.cover ?? null,
  // the count a write keeps is the page's at the time, not one this tracker counts, so progress here is
  // read on the page's count now
  episodeCount: null,
})

/** The entry a write lands on is the one read back as `_id`, so the cache updates the row it holds. */
const primaryOf = (found: Found & { state: 'LISTED' | 'NOT_LISTED' }) =>
  [...found.entries].sort((a, b) => (liveValues(b).updatedAt ?? 0) - (liveValues(a).updatedAt ?? 0))[0]

export const answerFor = (uri: string, found: Found, tracker: Tracker = stubTracker, medium?: Medium | null, device?: string): TrackerAnswer => {
  const base = { _id: answerId(STUB_TRACKER_ID, uri, medium), tracker, entry: null, candidates: [], error: null }
  if (found.state === 'NO_ID') return { ...base, state: 'NO_ID' }
  if (found.state === 'AMBIGUOUS') return { ...base, state: 'AMBIGUOUS', candidates: found.candidates }
  const primary = primaryOf(found)
  if (found.state === 'NOT_LISTED' || !primary) return { ...base, state: 'NOT_LISTED' }
  // Re-adding a title reuses its journal ID. Only a detail edit also needs to recognize that deletion.
  const stubDevice = device && primary.deleted ? `${device}:${primary.deleted.at}` : device
  return { ...base, state: 'LISTED', entry: listEntryOf(primary, found), ...stubDevice && { stubDevice } }
}

const trackingOf = (uri: string, answer: TrackerAnswer, medium?: Medium | null): Tracking =>
  ({ _id: trackingId(uri, medium), answers: [answer], summary: null, disagreements: [] })

const refused = (error: Said): WriteOutcome[] => [{ tracker: STUB_TRACKER_ID, outcome: 'REFUSED', entry: null, error }]
const failed = (error: unknown): WriteOutcome[] =>
  [{ tracker: STUB_TRACKER_ID, outcome: 'FAILED', entry: null, error: saidOf(error) }]

type Writable = Extract<MediaIdentity, { kind: 'catalogue' | 'keys' }>

/**
 * Every listed media of `medium` in the journal, each as its title row reads it: the entries for one
 * media, from whichever devices, combined. A video's entries are those its first entry's ids find, which
 * a save widened through the catalogue already. A book's are joined as the lists join books, and it names
 * every id they know, so a list can join it on any of them.
 */
export const listItemsOf = (journal: Journal, medium: Medium): ListItem[] => {
  const entries = journal.listEntries().filter(entry => entryMediaUri(entry) && entryMedium(entry, liveValues(entry).values) === medium)
  const seen = new Set<string>()
  const groups = medium === 'BOOK'
    ? joinOnIds(entries, entry => entry.ids.length ? entry.ids : [entry.key!]).map(group => foundOf(group.members))
    : entries.flatMap(entry => {
      if (seen.has(entry.id)) return []
      const found = journal.find(entry.ids.length ? { kind: 'catalogue', ids: entry.ids, keys: [] } : { kind: 'keys', keys: [entry.key!] })
      if (!('entries' in found)) return []
      for (const one of found.entries) seen.add(one.id)
      return [found]
    })
  return groups.flatMap(found => found.state === 'LISTED' ? [{
    entry: listEntryOf(primaryOf(found)!, found),
    episodeCount: found.values.episodeCount ?? null,
    mediaStatus: null,
    type: found.values.bookType ?? found.values.type ?? null,
    countryOfOrigin: found.values.countryOfOrigin ?? null,
    volumeCount: found.values.volumeCount ?? null,
    nextAiringEpisode: null,
    ids: medium === 'BOOK' ? [...new Set(found.entries.flatMap(one => one.ids))].sort() : null,
  }] : [])
}

const NO_ID = forPage.formatMessage({ id: 'This media names no id stub can track', defaultMessage: 'This media names no id stub can track' })
const UNSUPPORTED = forPage.formatMessage({ id: 'Unsupported or missing parameters', defaultMessage: 'Unsupported or missing parameters' })

/** Why an identity cannot take a write, or undefined when it can. */
const refusal = (identity: MediaIdentity): Said | undefined =>
  identity.kind === 'none' ? NO_ID
  : identity.kind === 'ambiguous' ? forPage.formatMessage({ id: 'This media names {candidates}, and stub cannot tell which one is meant', defaultMessage: 'This media names {candidates}, and stub cannot tell which one is meant' }, { candidates: { list: identity.candidates, join: 'and' } })
  : undefined

/** Whether the entry a save writes onto, or the one it creates, reads as a book once written. */
const leavesBook = (found: Found, identity: Writable, patch: Patch) => {
  const target = 'entries' in found ? primaryOf(found) : undefined
  const stored = target ?? newEntryIdentity(identity)
  const ids = [...stored.ids, ...identity.kind === 'catalogue' ? identity.ids : []]
  return entryMedium({ ...stored, ids }, { ...target && liveValues(target).values, ...patch }) === 'BOOK'
}

// An import can finish between building the initial answer and GraphQL asking for
// the next one. Subscribe first so the new journal entry cannot go unnoticed.
const journalReads = (journal: Journal, signal: AbortSignal) => changes(notify => {
  const stop = journal.onChange(notify)
  notify()
  return stop
}, { signal })

export const stubTrackerResolvers = (open: () => Promise<Journal>, where: () => Promise<SessionScope> = async () => 'device') => ({
  Subscription: {
    tracking: {
      subscribe: async function* (_parent: unknown, { input }: { input: TrackingInput }, ctx: StubTrackerContext) {
        const { uri, medium } = input
        let journal: Journal
        let identity: MediaIdentity
        try {
          journal = await open()
          identity = identify(uri, await catalogFor(uri, ctx.catalog, medium), medium)
        } catch (error) {
          yield { tracking: trackingOf(uri, errorAnswer(uri, stubTracker, saidOf(error), medium), medium) }
          return
        }
        const answer = async () => {
          const tracker = stubTrackerAt(await where().catch(() => 'device' as const))
          return answerFor(uri, journal.find(identity), tracker, medium, input.details ? journal.device : undefined)
        }
        for await (const _ of journalReads(journal, ctx.request.signal)) {
          yield { tracking: trackingOf(uri, await answer(), medium) }
        }
      }
    },
    viewerLists: {
      subscribe: async function* (_parent: unknown, { medium }: { medium?: Medium | null }, ctx: StubTrackerContext) {
        let journal: Journal
        try {
          journal = await open()
        } catch {
          yield ownList(stubTracker, 'ERROR', [], medium)
          return
        }
        for await (const _ of journalReads(journal, ctx.request.signal)) {
          const tracker = stubTrackerAt(await where().catch(() => 'device' as const))
          const answer = ownList(tracker, 'LISTED', listItemsOf(journal, mediumOrVideo(medium)), medium)
          // Read the device in the same turn as its rows. Other trackers can publish during an account switch.
          answer.viewerLists.lists[0]!.stubDevice = journal.device
          yield answer
        }
      }
    }
  },
  Mutation: {
    saveListEntry: async (
      _parent: unknown,
      { input }: { input: SaveListEntryInput },
      ctx: StubTrackerContext
    ): Promise<WriteOutcome[]> => {
      try {
        const { entry, editId, autoPause, stubDevice } = input
        const editing = editId != null
        if (editing !== (stubDevice != null) || (editing && autoPause)
          || 'notes' in entry || 'isPrivate' in entry || 'customLists' in entry || 'favorite' in entry) return refused(UNSUPPORTED)
        const identity = identify(input.uri, await catalogFor(input.uri, ctx.catalog, input.medium), input.medium)
        const why = refusal(identity)
        if (why) return refused(why)
        const target = identity as Writable
        const result = patchFrom(entry, editing ? { type: input.type } : input)
        if ('error' in result) return refused(result.error)
        const { patch } = result
        const journal = await open()
        if (input.medium === 'BOOK' ? !leavesBook(journal.find(target), target, patch) : patch.bookType) return refused(NO_ID)
        if (editing) delete patch.type
        await journal.save(target, patch, editing || autoPause
          ? found => {
            const current = answerFor(input.uri, found, stubTracker, input.medium, journal.device)
            if (autoPause) return unchangedForPause(autoPause, entry, current.entry)
            if (current.entry?._id !== editId || current.stubDevice !== stubDevice) return false
            // Only an unmarked legacy book needs the page's type. Another tab may just have supplied it.
            if (patch.bookType && leavesBook(found, target, {})) delete patch.bookType
            return true
          }
          : undefined)
        const found = journal.find(identity)
        return [{ tracker: STUB_TRACKER_ID, outcome: 'SAVED', entry: answerFor(input.uri, found).entry ?? null, error: null }]
      } catch (error) {
        return failed(error)
      }
    },
    deleteListEntry: async (_parent: unknown, { input }: { input: { uri: string, medium?: Medium | null } }, ctx: StubTrackerContext): Promise<WriteOutcome[]> => {
      try {
        const identity = identify(input.uri, await catalogFor(input.uri, ctx.catalog, input.medium), input.medium)
        const why = refusal(identity)
        if (why) return refused(why)
        await (await open()).remove(identity as Writable)
        return [{ tracker: STUB_TRACKER_ID, outcome: 'SAVED', entry: null, error: null }]
      } catch (error) {
        return failed(error)
      }
    },
  },
}) satisfies Resolvers
