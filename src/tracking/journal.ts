// Stub's own tracker as data: a journal of entries whose every field carries the stamp of the write
// that set it. Import free, with the store, the clock and the id minting injected, so the merge rules
// can be pinned under vitest.

import type { FuzzyDate, ListEntryInput, ListStatus, MediaType, Medium } from '../generated/schema/types.generated'
import type { ImportedActivity } from './import-history'
import type { Said } from '../i18n/said'

import { forPage } from '../i18n/said'
import { BOOK_CATEGORY_OF, mediumOf } from '../worker/graph/plugins/origins'
import { mergeHistory, readHistory, recordChange, type Activity, type History } from './history'
import { entryMatches, newEntryIdentity, originOf, OTHER_MEDIUM, type EntryIdentity, type MediaIdentity } from './identity'
import { comparableImports, groupListImports, importedField, type ImportedListEntry } from './import-list'

/**
 * When a field was written, and by which device. Ordered by `at`, then by `by`, so two devices that
 * wrote in the same millisecond still agree on which write won.
 */
export type Stamp = {
  at: number, by: string
  /** Provider of an imported value. A manual edit removes this marker. */
  from?: string
  /** Other trackers that confirmed the same episode count. */
  confirmedBy?: string[]
  /** The scale of an imported rating. */
  scale?: string
  /** Orders undated copies and corrections with matching dates, without dating a play. */
  seen?: number
  /** When an unchanged activity field last changed, before a later tracker confirmation. */
  activityAt?: number
}

export const compareStamps = (a: Stamp | undefined, b: Stamp | undefined): number => {
  if (!a || !b) return a ? 1 : b ? -1 : 0
  return a.at - b.at || (a.seen ?? 0) - (b.seen ?? 0) || (a.by < b.by ? -1 : a.by > b.by ? 1 : 0)
}

const newest = (a: Stamp | undefined, b: Stamp | undefined) => compareStamps(a, b) >= 0 ? a : b

/**
 * A hybrid logical clock: the wall clock, but never at or behind a stamp already seen. A device whose
 * clock runs behind still writes after what it has read, instead of losing every field to it.
 */
export const tick = (clock: number, now: number): number => Math.max(now, clock + 1)

export type EntryValues = {
  status: ListStatus | null
  progress: number | null
  score: number | null
  startedAt: FuzzyDate | null
  completedAt: FuzzyDate | null
  rewatchCount: number | null
  progressVolumes: number | null
  // what the page showed, kept so a list can draw the entry without the page
  title: string | null
  cover: string | null
  episodeCount: number | null
  type: MediaType | null
  /** A book's type, never stored in `type`: stub 0.0.111 and older fail to serialize a book type read from there. */
  bookType: BookType | null
  countryOfOrigin: string | null
  volumeCount: number | null
}

type BookType = 'MANGA' | 'NOVEL' | 'ONE_SHOT'

const isBookType = (value: unknown): value is BookType => typeof value === 'string' && Object.hasOwn(BOOK_CATEGORY_OF, value)

/** The fields that make an entry listed. The rest describe the media and list nothing on their own. */
export const LIST_FIELDS = ['status', 'progress', 'score', 'startedAt', 'completedAt', 'rewatchCount', 'progressVolumes'] as const
const SNAPSHOT_FIELDS = ['title', 'cover', 'episodeCount', 'type', 'bookType', 'countryOfOrigin', 'volumeCount'] as const
const FIELDS = [...LIST_FIELDS, ...SNAPSHOT_FIELDS] as const

type Field = keyof EntryValues
export type Stamped<T> = { value: T, stamp: Stamp }

export type JournalEntry = EntryIdentity & {
  /** minted once, and how devices merge their copies of one entry */
  id: string
  fields: { [K in Field]?: Stamped<EntryValues[K]> }
  /** a tombstone: every field stamped before it is cleared */
  deleted?: Stamp
}

export type JournalFile = {
  version: 1
  device: string
  /** the highest stamp this file has seen, which is what the next write ticks from */
  clock: number
  entries: JournalEntry[]
  history?: History
}

const liveField = (entry: JournalEntry, field: Field) => {
  const stamped = entry.fields[field]
  if (!stamped || compareStamps(stamped.stamp, entry.deleted) <= 0) return undefined
  return field !== 'bookType' || isBookType(stamped.value) ? stamped : undefined
}

/** The fields of an entry its tombstone has not cleared, and when the newest of them was written. */
export const liveValues = (entry: JournalEntry): { values: Partial<EntryValues>, updatedAt?: number } => {
  const values: Partial<Record<Field, unknown>> = {}
  let updatedAt: number | undefined
  for (const field of FIELDS) {
    const stamped = liveField(entry, field)
    if (!stamped) continue
    values[field] = stamped.value
    updatedAt = Math.max(updatedAt ?? 0, stamped.stamp.at)
  }
  return { values: values as Partial<EntryValues>, updatedAt }
}

export const isListed = (values: Partial<EntryValues>) => LIST_FIELDS.some(field => values[field] != null)

/** A book when its live values name a book type or any id it is known by is a book's. */
export const entryMedium = (entry: EntryIdentity, values: Partial<EntryValues>): Medium =>
  values.bookType || [...entry.ids, entry.key ?? ''].some(id => mediumOf(originOf(id)) === 'BOOK') ? 'BOOK' : 'VIDEO'

// older versions stored no medium, so an entry holding no id only a video has may be a book saved by one
const answersBook = (entry: EntryIdentity, values: Partial<EntryValues>) =>
  entryMedium(entry, values) === 'BOOK' || !entry.ids.some(id => OTHER_MEDIUM.BOOK.has(originOf(id)))

/**
 * Two copies of ONE entry: per field the newer write, the later tombstone, and every id either knows. A field this
 * version does not know is carried the same way, so a field a newer version wrote survives this one's merges.
 */
export const mergeEntries = (a: JournalEntry, b: JournalEntry): JournalEntry => {
  const lefts = new Map<string, Stamped<unknown> | undefined>(Object.entries(a.fields))
  const rights = new Map<string, Stamped<unknown> | undefined>(Object.entries(b.fields))
  const fields = new Map<string, Stamped<unknown>>()
  for (const field of new Set([...lefts.keys(), ...rights.keys()])) {
    const left = lefts.get(field)
    const right = rights.get(field)
    const kept = !left ? right : !right ? left : compareStamps(left.stamp, right.stamp) >= 0 ? left : right
    if (kept) fields.set(field, kept)
  }
  const deleted = newest(a.deleted, b.deleted)
  return {
    id: a.id,
    ids: [...new Set([...a.ids, ...b.ids])].sort(),
    ...(a.key ?? b.key ? { key: a.key ?? b.key } : {}),
    fields: Object.fromEntries(fields) as JournalEntry['fields'],
    ...(deleted ? { deleted } : {}),
  }
}

const highestStamp = (entries: JournalEntry[]) => {
  let highest = 0
  for (const entry of entries) {
    highest = Math.max(highest, entry.deleted?.at ?? 0)
    for (const stamped of Object.values(entry.fields)) highest = Math.max(highest, stamped?.stamp.at ?? 0)
  }
  return highest
}

/** Two copies of a journal, merged entry by entry. Commutative in everything but whose `device` it is. */
export const mergeFiles = (own: JournalFile, other: JournalFile): JournalFile => {
  const byId = new Map(own.entries.map(entry => [entry.id, entry]))
  for (const entry of other.entries) {
    const mine = byId.get(entry.id)
    byId.set(entry.id, mine ? mergeEntries(mine, entry) : entry)
  }
  const entries = [...byId.values()].sort((a, b) => a.id.localeCompare(b.id))
  const history = mergeHistory(own.history, other.history)
  return { version: 1, device: own.device, clock: Math.max(own.clock, other.clock, highestStamp(entries)), entries, ...history && { history } }
}

/**
 * The newest live value of every field across several entries, which is how two entries for one media
 * read as one: two devices can each create one before either sees the other's.
 */
export const combine = (entries: JournalEntry[]) => {
  const values: Partial<Record<Field, unknown>> = {}
  const stamps: Partial<Record<Field, Stamp>> = {}
  let updatedAt: number | undefined
  for (const entry of entries) {
    for (const field of FIELDS) {
      const stamped = liveField(entry, field)
      if (!stamped || compareStamps(stamped.stamp, stamps[field]) <= 0) continue
      stamps[field] = stamped.stamp
      values[field] = stamped.value
      updatedAt = Math.max(updatedAt ?? 0, stamped.stamp.at)
    }
  }
  return { values: values as Partial<EntryValues>, updatedAt, stamps }
}

/** A write's fields: `undefined` leaves a field alone, `null` clears it. */
export type Patch = Partial<EntryValues>

const NOT_A_PROGRESS = forPage.formatMessage({ id: 'Progress has to be a whole number of episodes', defaultMessage: 'Progress has to be a whole number of episodes' })
const NOT_A_SCORE = forPage.formatMessage({ id: 'A score is a whole number from 0 to 100', defaultMessage: 'A score is a whole number from 0 to 100' })
const NOT_A_REWATCH_COUNT = forPage.formatMessage({ id: 'The rewatch count has to be a whole number', defaultMessage: 'The rewatch count has to be a whole number' })

const isCount = (value: unknown) => value == null || (Number.isInteger(value) && (value as number) >= 0)

/**
 * The patch a `ListEntryInput` asks for, or why it cannot be written. Only keys the input carries are
 * in the patch, so an absent field is never cleared.
 */
export const patchFrom = (
  input: ListEntryInput,
  snapshot: { [K in typeof SNAPSHOT_FIELDS[number]]?: EntryValues[K] } = {}
): { patch: Patch } | { error: Said } => {
  if (!isCount(input.progress) || !isCount(input.progressVolumes)) return { error: NOT_A_PROGRESS }
  if (!isCount(input.rewatchCount)) return { error: NOT_A_REWATCH_COUNT }
  if (input.score != null && !(Number.isInteger(input.score) && input.score >= 0 && input.score <= 100)) return { error: NOT_A_SCORE }
  const patch: Patch = {}
  for (const field of LIST_FIELDS) {
    if (field in input && input[field] !== undefined) (patch as Record<string, unknown>)[field] = input[field] ?? null
  }
  const shown = isBookType(snapshot.type) ? { ...snapshot, type: null, bookType: snapshot.type } : snapshot
  for (const field of SNAPSHOT_FIELDS) {
    if (shown[field] != null) (patch as Record<string, unknown>)[field] = shown[field]
  }
  return { patch }
}

/**
 * Where the journal lives: this device's own file. On an FKN account the other devices' files are
 * read beside it (tracking/account-link.ts), and only this one is ever written.
 */
export type JournalStore = {
  /**
   * The device this journal writes as, read from the disk NOW. Another tab can move it (a sign out or
   * an account switch starts a new device), and a journal that finds it moved drops what it held.
   */
  device: () => Promise<string>
  /** That device's file as it is on disk NOW, so a write merges what another tab wrote since. */
  read: () => Promise<string | undefined>
  write: (text: string) => Promise<void>
  /** Runs `work` holding the file, so two tabs never interleave a read, merge and write. */
  exclusive: <T>(work: () => Promise<T>) => Promise<T>
}

export const emptyFile = (device: string): JournalFile => ({ version: 1, device, clock: 0, entries: [] })

/** A journal file read back, refusing anything it cannot read rather than overwriting it. */
export const parseJournal = (text: string | undefined, device: string): JournalFile => {
  if (!text) return emptyFile(device)
  const parsed = JSON.parse(text) as Partial<JournalFile>
  if (parsed?.version !== 1 || !Array.isArray(parsed.entries)) throw new Error('The tracking file on this device is in a format this version cannot read')
  const entries = parsed.entries.filter((entry): entry is JournalEntry =>
    typeof entry?.id === 'string' && Array.isArray(entry.ids) && typeof entry.fields === 'object' && entry.fields !== null)
  const history = readHistory(parsed.history)
  return { version: 1, device, clock: Number(parsed.clock) || 0, entries, ...history && { history } }
}

/** How many entries of a file are on the list, which is what a viewer is told a file holds. */
export const listedCount = (file: JournalFile) =>
  file.entries.filter(entry => isListed(liveValues(entry).values)).length

export type Found =
  | { state: 'NO_ID' }
  | { state: 'AMBIGUOUS', candidates: string[] }
  | { state: 'NOT_LISTED' | 'LISTED', entries: JournalEntry[], values: Partial<EntryValues>, updatedAt?: number }

export type Journal = ReturnType<typeof journalOver>

/** How the entries for one media read together. */
export const foundOf = (entries: JournalEntry[]): Extract<Found, { entries: JournalEntry[] }> => {
  const { values, updatedAt } = combine(entries)
  return { state: isListed(values) ? 'LISTED' : 'NOT_LISTED', entries, values, updatedAt }
}

type Writable = Extract<MediaIdentity, { kind: 'catalogue' | 'keys' }>

/** A video question finds video entries, a book question the entries `answersBook` lets it, and then as `entryMatches` says. */
const matches = (identity: Writable, importing = false) => (entry: JournalEntry) => {
  const values = liveValues(entry).values
  if (identity.medium === 'BOOK' ? !answersBook(entry, values) : entryMedium(entry, values) !== 'VIDEO') return false
  // A normal read omits a book with conflicting ids. The import needs to see the conflict so
  // it skips the whole pairing rather than creating a new entry that overlaps the old one.
  if (importing && identity.kind === 'catalogue' && entry.ids.length) return entry.ids.some(id => identity.ids.includes(id))
  return entryMatches(entry, identity)
}

// A list can contain thousands of titles. Narrow each search to entries with a shared id before
// applying the usual matching rules, preserving journal order for ties.
const entryIndex = (entries: JournalEntry[], importing = false) => {
  const byRef = new Map<string, number[]>()
  entries.forEach((entry, index) => {
    for (const ref of [...entry.ids, ...entry.key ? [entry.key] : []]) {
      const ids = byRef.get(ref)
      if (ids) ids.push(index)
      else byRef.set(ref, [index])
    }
  })
  return (identity: Writable) => {
    const refs = identity.kind === 'catalogue' ? [...identity.ids, ...identity.keys] : identity.keys
    return [...new Set(refs.flatMap(ref => byRef.get(ref) ?? []))].sort((a, b) => a - b)
      .map(index => entries[index]!).filter(matches(identity, importing))
  }
}

const newestFirst = (entries: JournalEntry[]) =>
  [...entries].sort((a, b) => (liveValues(b).updatedAt ?? 0) - (liveValues(a).updatedAt ?? 0))

/** This device's copy of an entry the list holds, or a fresh one that names the same entry. */
const ownCopy = (own: JournalFile, entry: JournalEntry): JournalEntry =>
  own.entries.find(mine => mine.id === entry.id)
    ?? { id: entry.id, ids: entry.ids, ...(entry.key ? { key: entry.key } : {}), fields: {} }

/**
 * The journal over its store. Reads answer from memory: this device's file merged with the other
 * devices' files it was handed. Every write reads this device's file back, merges, stamps and writes
 * it, holding the store's lock, so nothing another tab wrote is lost, and nothing is ever written to
 * another device's file.
 */
export const journalOver = (
  store: JournalStore,
  initialDevice: string,
  initial: JournalFile,
  { now, uuid }: { now: () => number, uuid: () => string }
) => {
  let device = initialDevice
  let file = initial
  // the other devices' files, as last read; the list is this file merged with them
  let others: JournalFile[] = []
  let view: JournalFile | undefined
  const listeners = new Set<() => void>()
  // one write at a time inside this worker too, whatever the store's lock does
  let queue: Promise<unknown> = Promise.resolve()

  const viewOf = () => (view ??= others.reduce(mergeFiles, file))
  const notify = () => { for (const listener of listeners) listener() }

  // A device that moved is a session that ended: its file and every other device's file belonged to it
  // (to an account, possibly one that is no longer signed in), so none of it may reach the next write.
  const follow = (current: string) => {
    if (current === device) return false
    device = current
    file = emptyFile(current)
    others = []
    view = undefined
    return true
  }

  const commit = <T>(change: (own: JournalFile, stamp: Stamp, list: JournalFile) => { file?: JournalFile, result: T }): Promise<T> => {
    const run = () => store.exclusive(async () => {
      const moved = follow(await store.device())
      const merged = mergeFiles(file, parseJournal(await store.read(), device))
      const list = others.reduce(mergeFiles, merged)
      // ticked from every stamp the list holds, so a write lands after what another device wrote
      const at = tick(list.clock, now())
      const cleared = list.history?.cleared
      const own = { ...merged, clock: at }
      if (cleared) own.history = mergeHistory(merged.history, { events: [], cleared })
      const { file: next, result } = change(own, { at, by: device }, list)
      // An unchanged import must not write, advance the sync clock or start another list refresh.
      if (!next && !moved && merged.clock === file.clock) return result
      if (next) await store.write(JSON.stringify(next))
      file = next ?? merged
      view = undefined
      notify()
      return result
    })
    const done = queue.then(run, run)
    queue = done.catch(() => {})
    return done
  }

  const indexes = new WeakMap<JournalFile, ReturnType<typeof entryIndex>>()
  const find = (identity: MediaIdentity): Found => {
    if (identity.kind === 'none') return { state: 'NO_ID' }
    if (identity.kind === 'ambiguous') return { state: 'AMBIGUOUS', candidates: identity.candidates }
    const list = viewOf()
    const lookup = indexes.get(list) ?? entryIndex(list.entries)
    indexes.set(list, lookup)
    return foundOf(lookup(identity))
  }

  return {
    get device() { return device },
    /** This device's own entries, as its file holds them. */
    entries: () => file.entries,
    /** Every entry of the list: this device's file merged with the other devices'. */
    listEntries: () => viewOf().entries,
    find,
    /** Import one tracker snapshot without recording plays or stamping old activity with today's date. */
    importList: (expectedDevice: string, records: readonly ImportedListEntry[], stillCurrent?: () => boolean) => commit((own, stamp, list) => {
      if (own.device !== expectedDevice || (stillCurrent && !stillCurrent())) throw new Error('The tracking account changed')
      const byId = new Map(own.entries.map(entry => [entry.id, entry]))
      let changed = 0
      for (const group of groupListImports(records, stamp.at, entryIndex(list.entries, true))) {
        const found = newestFirst([...group.entries])
        const { values: prior, stamps } = combine(found)
        const kept = comparableImports(group, prior, stamps.episodeCount)
        if (!kept?.rows.length) continue
        const imported: JournalEntry['fields'] = {}
        const removed = found.reduce((last, entry) => Math.max(last, entry.deleted?.at ?? -1), -1)
        for (const field of FIELDS) {
          const change = importedField(kept.rows, field, prior, stamps, removed, stamp)
          if (change) Object.assign(imported, { [field]: change })
        }
        // Progress past an imported estimate reopens the total until a suitable count arrives.
        const count = imported.episodeCount?.value ?? prior.episodeCount
        if (count != null && imported.progress?.value != null && imported.progress.value > count) {
          imported.episodeCount = { value: null, stamp: imported.progress.stamp }
        }
        const target = found[0]
        const addedId = target && kept.ids.some(id => !target.ids.includes(id))
        if (!addedId && !Object.keys(imported).length) continue
        if (!isListed(prior) && !LIST_FIELDS.some(field => imported[field])) continue
        // A lone AniList id can be either medium. Never turn a known video into a book or
        // import a book that the journal would subsequently read as a video.
        const identity = kept.rows[0]!.identity
        const medium = identity.medium ?? 'VIDEO'
        if (medium === 'BOOK' && prior.type && !isBookType(prior.type)) continue
        if (entryMedium({ ids: kept.ids }, { bookType: imported.bookType?.value ?? prior.bookType }) !== medium) continue
        const base = target ? byId.get(target.id) ?? { id: target.id, ids: target.ids, key: target.key, fields: {} }
          : { id: uuid(), ...newEntryIdentity(identity), fields: {} }
        byId.set(base.id, { ...base, ids: kept.ids, fields: { ...base.fields, ...imported } })
        changed++
      }
      return { file: changed ? { ...own, entries: [...byId.values()] } : undefined, result: changed }
    }),
    /** Saved tracking changes, including titles removed from the list. */
    history: () => (viewOf().history?.events ?? []).filter(event => Object.keys(event.changes).length),
    /** Import only dated events matched to a single Stub entry. This never creates, edits or restores a list entry. */
    importHistory: (expectedDevice: string, records: readonly ImportedActivity[]) => commit((own, stamp, list) => {
      if (expectedDevice !== own.device) throw new Error('The tracking account changed')
      const seen = new Set(list.history?.events.map(event => event.sourceId))
      const matches = new Map<string, string | null>()
      for (const entry of list.entries) {
        const { values } = liveValues(entry)
        if (!isListed(values)) continue
        const medium = entryMedium(entry, values)
        for (const uri of entry.ids) {
          const key = medium + ':' + uri
          matches.set(key, matches.has(key) ? null : entry.id)
        }
      }
      const added: Activity[] = []
      for (const record of records) {
        const entry = matches.get(record.medium + ':' + record.uri)
        if (!entry || seen.has(record.id) || !Number.isSafeInteger(record.at) || record.at <= 0 || record.at > stamp.at) continue
        seen.add(record.id)
        added.push({ entry, sourceId: record.id, at: record.at, stamp, before: {}, changes: record.changes })
      }
      const history = mergeHistory(own.history, { events: added })
      return { file: { ...own, history }, result: added.length }
    }),
    /** Forget activity on this list without changing entries or writing to another tracker. */
    clearHistory: (expectedDevice = device) => commit((own, stamp) => {
      if (expectedDevice !== own.device) throw new Error('The tracking account changed')
      return { file: { ...own, history: { events: [], cleared: stamp.at } }, result: undefined }
    }),
    /** Persist a clear from another device even if this device never makes another list edit. */
    applyHistoryClear: async () => {
      const cleared = viewOf().history?.cleared
      if (!cleared || cleared <= (file.history?.cleared ?? 0)) return
      const expected = device
      await commit(own => {
        if (own.device !== expected) throw new Error('The tracking account changed')
        return { file: { ...own, history: mergeHistory(own.history, { events: [], cleared }) }, result: undefined }
      })
    },
    /** Write `patch` to the entry this media is tracked under, creating it when there is none. */
    save: (identity: Extract<MediaIdentity, { kind: 'catalogue' | 'keys' }>, patch: Patch, guard?: (found: Found) => boolean) =>
      commit((own, stamp, list) => {
        // the entry written most recently takes the write, whichever device made it; the others still
        // read through `combine`, and every field this write sets is newer than anything they hold
        const found = newestFirst(list.entries.filter(matches(identity)))
        if (guard && !guard(foundOf(found))) throw new Error('The list entry changed')
        const target = found[0]
        const base = target ? ownCopy(own, target) : { id: uuid(), ...newEntryIdentity(identity), fields: {} }
        const fields = { ...base.fields }
        const prior = combine(found)
        for (const [field, value] of Object.entries(patch)) {
          // The title page sends its total alongside unrelated edits. Preserve the
          // provider's count and date so that a later catalogue correction can land.
          if (field === 'episodeCount' && value === prior.values.episodeCount && prior.stamps.episodeCount?.from) continue
          if (value !== undefined) (fields as Record<string, Stamped<unknown>>)[field] = { value, stamp }
        }
        // an entry saved before its media named a catalogue id learns them here, and is matched on
        // them from then on
        const known = [...base.ids, ...target?.ids ?? []]
        const ids = [...new Set(identity.kind === 'catalogue' ? [...known, ...identity.ids] : known)].sort()
        const written: JournalEntry = { ...base, ids, fields }
        // the other entries a book question found hold no medium of their own (an older version made them,
        // maybe on another device): they are this book, and say so from here on
        const marked = identity.medium !== 'BOOK' ? [] : found.slice(1)
          .filter(entry => entryMedium(entry, liveValues(entry).values) !== 'BOOK')
          .map(entry => {
            const copy = ownCopy(own, entry)
            return { ...copy, ids: [...new Set([...copy.ids, ...ids])].sort(), fields: { ...copy.fields, ...fields.bookType && { bookType: fields.bookType } } }
          })
        const rewritten = [written, ...marked]
        const entries = [...own.entries.filter(entry => !rewritten.some(({ id }) => id === entry.id)), ...rewritten]
        const history = recordChange(own.history, base.id, prior.values, patch, stamp, target?.deleted)
        return { file: { ...own, entries, ...history && { history } }, result: written }
      }),
    /** Tombstone every entry this media is tracked under, on whichever device it was made. */
    remove: (identity: Extract<MediaIdentity, { kind: 'catalogue' | 'keys' }>) =>
      commit((own, stamp, list) => {
        const byId = new Map(own.entries.map(entry => [entry.id, entry]))
        for (const entry of list.entries.filter(matches(identity))) {
          byId.set(entry.id, { ...ownCopy(own, entry), deleted: stamp })
        }
        return { file: { ...own, entries: [...byId.values()] }, result: undefined }
      }),
    /**
     * Merge another file's entries into this device's own, keeping every stamp they carry: a list
     * the viewer chose to add. The merge never overrides a newer write, since each field keeps
     * whichever stamp is later.
     */
    mergeIn: (extra: JournalFile) =>
      commit(own => ({ file: mergeFiles(own, extra), result: undefined })),
    /**
     * The other devices' files, read for `forDevice`. Refused when this journal no longer writes as
     * that device: files read for a session that has since ended belong to it, not to this one.
     */
    absorb: (forDevice: string, files: JournalFile[]) => {
      if (forDevice !== device) return false
      others = files
      view = undefined
      notify()
      return true
    },
    /**
     * Read this device's file again: another tab may have written it, or started a new device. Tells
     * the listeners only when something did change, since a page asks for this every time it is seen.
     */
    reload: () => store.exclusive(async () => {
      const before = JSON.stringify(file)
      const moved = follow(await store.device())
      const onDisk = parseJournal(await store.read(), device)
      file = moved ? onDisk : mergeFiles(file, onDisk)
      if (!moved && JSON.stringify(file) === before) return
      view = undefined
      notify()
    }),
    onChange: (listener: () => void) => {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
  }
}

/** Open the journal: this device's id, and its file read back from the store. */
export const openJournal = async (store: JournalStore, deps: { now: () => number, uuid: () => string }): Promise<Journal> => {
  const device = await store.device()
  return journalOver(store, device, parseJournal(await store.read(), device), deps)
}
