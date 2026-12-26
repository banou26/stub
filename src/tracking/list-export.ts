import type { FuzzyDate, ListItem, Medium, TrackerList } from '../generated/schema/types.generated'
import type { FanoutEntry } from '../worker/fanout'
import type { Activity } from './history'
import type { Journal } from './journal'

import { builtInSources } from '../sources/built-in'
import { ListStatus, MediaType } from '../generated/graphql'
import { listItemsOf } from '../sources/stub/tracker-resolvers'
import { LISTS_DOCUMENT } from '../worker/tracking-document'
import { type CalendarTracker, isCalendarTracker } from './account-trackers'
import { entryMediaUri, originOf } from './identity'
import { entryMedium } from './journal'

export type ExportTracker = 'stub' | CalendarTracker
export type ExportSelection = { trackers: ExportTracker[], history: boolean }
export type ExportResult = { state: 'ready', json: string }
  | { state: 'unavailable' | 'locked' | 'stale' }
  | { state: 'missing', tracker: CalendarTracker }

const origins = new Set([...builtInSources.map(source => source.origin), 'anidb', 'imdb', 'malmanga'])
const statuses = new Set<string>(Object.values(ListStatus))
const types = new Set<string>(Object.values(MediaType))
const count = (value?: number | null) =>
  value === null || (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) ? value : undefined

// Everything in the file is selected here. Provider entry ids can contain the account name,
// and third-party handles, covers and source links can point to private files or servers.
const work = (mediaUri?: string | null, title?: string | null) => {
  if (typeof mediaUri !== 'string' || !/^[\w-]+:[\w.-]{1,256}$/.test(mediaUri) || mediaUri.includes('..') || !origins.has(originOf(mediaUri))) return {}
  const name = typeof title === 'string' ? title.trim() : ''
  return { mediaUri, title: name && !/(?:[a-z][\w+.-]*:\/|file:|data:|blob:|\\|^\/|\bwww\.)/i.test(name) ? name : undefined }
}

const date = (value?: FuzzyDate | null) => {
  if (!value) return
  const { year, month, day } = value
  if (![year, month, day].some(n => typeof n === 'number')) return
  return { year: count(year), month: count(month), day: count(day) }
}

const fields = ({ status, progress, progressVolumes, rewatchCount, score }: Activity['changes']) => ({
  status: status === null || (status && statuses.has(status)) ? status : undefined,
  progress: count(progress), progressVolumes: count(progressVolumes), rewatchCount: count(rewatchCount), score: count(score),
})

const section = (tracker: ExportTracker, medium: Medium, items: ListItem[]) => ({
  tracker, medium,
  items: items.map(({ entry, episodeCount, volumeCount, type }) => ({
    ...work(entry.mediaUri, entry.title),
    type: type && types.has(type) ? type : undefined,
    ...fields(entry),
    startedAt: date(entry.startedAt), completedAt: date(entry.completedAt),
    total: count(entry.episodeCount ?? episodeCount), volumeCount: count(volumeCount),
  })),
})

const datedChanges = (journal: Journal) => {
  const entries = new Map(journal.listEntries().map(entry => [entry.id, entry]))
  return journal.history().flatMap(event => {
    const { at, entry, before, changes } = event
    if (!Number.isSafeInteger(at) || at <= 0 || !Number.isFinite(new Date(at).getTime())) return []
    const saved = entries.get(entry)
    const edits = fields(changes)
    if (Object.values(edits).every(value => value === undefined)) return []
    return [{
      at: new Date(at).toISOString(),
      ...(saved && {
        medium: entryMedium(saved, { bookType: saved.fields.bookType?.value }),
        ...work(entryMediaUri(saved), saved.fields.title?.value),
      }),
      before: fields(before), changes: edits,
      ...(event.sourceId ? { imported: true } : {}),
    }]
  })
}

/** Read the same merged works as My list, including entries its display filters hide. */
export const stubLists = (journal: Journal, history: boolean) => ({
  lists: (['VIDEO', 'BOOK'] as const).map(medium => section('stub', medium, listItemsOf(journal, medium))),
  ...(history ? { history: datedChanges(journal) } : {}),
})

type Provider = Pick<FanoutEntry, 'client'> & { extractor: { origin: string, media?: readonly Medium[] } }

// Use the provider's full list before display grouping. The first settled reply
// may be synchronous if another view already has this subscription open.
const read = async (provider: Provider, medium: Medium, signal: AbortSignal) => {
  signal.throwIfAborted()
  const answer = Promise.withResolvers<TrackerList | undefined>()
  const stop = () => answer.resolve(undefined)
  signal.addEventListener('abort', stop, { once: true })
  let subscription: { unsubscribe(): void } | undefined
  try {
    subscription = provider.client.subscription(LISTS_DOCUMENT, { medium }).subscribe(result => {
      const list: TrackerList | undefined = result?.data?.viewerLists?.lists?.[0]
      if (result?.error || !list) return stop()
      if (list.state === 'LOADING') return
      answer.resolve(list)
    })
    return await answer.promise
  } finally {
    subscription?.unsubscribe()
    signal.removeEventListener('abort', stop)
  }
}

export const collectLists = async (
  selection: ExportSelection, own: ReturnType<typeof stubLists> | undefined,
  providers: readonly Provider[], signal: AbortSignal,
): Promise<ExportResult> => {
  const includeStub = selection.trackers.includes('stub')
  if (includeStub && !own) return { state: 'unavailable' }
  const lists = includeStub && own ? [...own.lists] : []
  for (const id of new Set(selection.trackers)) {
    if (id === 'stub') continue
    if (!isCalendarTracker(id)) return { state: 'unavailable' }
    const provider = providers.find(item => item.extractor.origin === id)
    if (!provider) return { state: 'missing', tracker: id }
    for (const medium of provider.extractor.media ?? ['VIDEO'] as const) {
      const list = await read(provider, medium, signal).catch(() => undefined)
      if (!list || list.tracker.id !== id || !list.tracker.signedIn || list.state !== 'LISTED' || !Array.isArray(list.items)) {
        return { state: 'missing', tracker: id }
      }
      lists.push(section(id, medium, list.items))
    }
  }
  if (signal.aborted || !lists.length) return { state: 'unavailable' }
  const history = includeStub && selection.history ? own?.history : undefined
  return { state: 'ready', json: JSON.stringify({ format: 'stub-list', version: 1, lists, history }, null, 2) }
}
