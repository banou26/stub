// The viewer's lists: each tracker's whole list, and those lists joined into one row per work. Import free
// apart from the catalogue readers and the site's tables, so the join is pinned under vitest.

import type { ListEntry, ListItem, ListRow, Medium, Tracker, TrackerAnswer, TrackerList, TrackerState, ViewerLists } from '../generated/schema/types.generated'

import { aggregateTracking, mediumSegment } from './aggregate'
import { answerId, latestCollector } from './collect'
import { joinOnIds } from './join-on-ids'
import { entryMediaUri, identify, type CatalogLookup } from './identity'
import { UNLISTED_CATEGORY } from '../site'
import { toAggregatedUri, type Uri } from '../utils/uri'
import { bookCategoryOf } from '../worker/graph/plugins/origins'
import { simklCapabilities } from '../sources/simkl/capabilities'
import { hasCoverImage } from '../sources/cover'

export const viewerListsId = (medium?: Medium | null) => `${mediumSegment(medium)}viewerLists`

/** One tracker's list as its own answer to `viewerLists`: the list alone, with no rows. */
export const ownList = (tracker: Tracker, state: TrackerState, items: ListItem[] = [], medium?: Medium | null): { viewerLists: ViewerLists } =>
  ({ viewerLists: { _id: viewerListsId(medium), lists: [{ _id: `list:${mediumSegment(medium)}${tracker.id}`, tracker, state, items }], rows: [] } })

/** Each tracker's latest list, as `latestCollector` gathers them. */
export const listCollector = <E>(order: readonly E[], trackerOf: (entry: E) => Tracker, medium?: Medium | null) => {
  const empty = (entry: E, state: TrackerState) => ownList(trackerOf(entry), state, [], medium).viewerLists.lists[0]!
  const { latest, ...collector } = latestCollector<E, TrackerList>(order, {
    read: (data: { viewerLists?: { lists?: TrackerList[] } | null } | null | undefined) => data?.viewerLists?.lists?.[0],
    failed: entry => empty(entry, 'ERROR'),
    loading: entry => empty(entry, 'LOADING'),
  })
  return { ...collector, lists: latest }
}

const time = (entry: ListEntry) => entry.updatedAt ? Date.parse(entry.updatedAt) || 0 : 0

/**
 * The work an entry is about, by the catalogue ids the bundled table places it with, so MyAnimeList's
 * `mal:1` and AniList's `anilist:1` land on one key. An entry the table cannot place is keyed on its own
 * address. The uri is the one `entryMediaUri` shows: AniList's id, else MyAnimeList's.
 */
const workOf = (own: string, catalog?: CatalogLookup) => {
  const identity = identify(own, catalog)
  return identity.kind === 'catalogue'
    ? { key: identity.ids.join(' '), uri: entryMediaUri({ ids: identity.ids }) ?? own }
    : { key: own, uri: own }
}

type Held = { tracker: Tracker, item: ListItem }
type Work = { uri: string, held: Held[] }

/** A book's row is at the address of every id its items name. */
const bookWorks = (lists: readonly TrackerList[]): Work[] =>
  joinOnIds(lists.flatMap(({ tracker, items }) => items.map(item => ({ tracker, item }))), ({ item }) => item.ids?.length ? item.ids : [item.entry.mediaUri!])
    .map(({ ids, members }) => ({ uri: toAggregatedUri(ids as Uri[]), held: members }))

const videoWorks = (lists: readonly TrackerList[], catalog?: CatalogLookup): Work[] => {
  const works = new Map<string, Work>()
  for (const { tracker, items } of lists) {
    for (const item of items) {
      const { key, uri } = workOf(item.entry.mediaUri!, catalog)
      works.set(key, { uri: works.get(key)?.uri ?? uri, held: [...works.get(key)?.held ?? [], { tracker, item }] })
    }
  }
  return [...works.values()]
}

const newestOfEachTracker = (held: Held[]) =>
  held.reduce<Held[]>((kept, one) => {
    const twin = kept.findIndex(other => other.tracker.id === one.tracker.id)
    if (twin === -1) return [...kept, one]
    if (time(one.item.entry) > time(kept[twin]!.item.entry)) kept[twin] = one
    return kept
  }, [])

const rowOf = (uri: string, held: Held[], medium?: Medium | null): ListRow => {
  const answers: TrackerAnswer[] = held.map(({ tracker, item }) => ({
    _id: answerId(tracker.id, uri, medium),
    // The list has one tracker header, but its titles can support different edits.
    tracker: tracker.id === 'simkl' ? { ...tracker, ...simklCapabilities(item.type === 'MOVIE', item.type === 'TV') } : tracker,
    state: 'LISTED',
    entry: item.entry,
    candidates: [],
    error: null,
    episodeCount: item.entry.episodeCount ?? null,
  }))
  const { summary, disagreements } = aggregateTracking(uri, answers, medium)
  const first = <T>(read: (item: ListItem) => T | null | undefined) => held.map(({ item }) => read(item)).find(value => value != null) ?? null
  const volumes = held.flatMap(({ item }) => item.volumeCount ?? [])
  const episodeCount = summary?.episodeCount ?? first(item => item.episodeCount)
  // The same title can be split into different runs. Only borrow art from a compatible list entry.
  const matched = held.filter(({ item }) => {
    const count = item.entry.episodeCount ?? item.episodeCount
    return episodeCount == null || count == null || count === episodeCount
  })
  const anilist = matched.find(({ tracker }) => tracker.id === 'anilist')?.item
  const originals = matched.map(({ item }) => item.entry.cover)
  const covers = [
    anilist?.poster,
    ...matched.map(({ item }) => item.poster),
    originals.includes(summary?.cover) ? summary?.cover : undefined,
    ...originals,
  ].filter(hasCoverImage)
  return {
    _id: `row:${mediumSegment(medium)}${uri}`,
    uri,
    answers,
    summary: summary!,
    disagreements,
    episodeCount,
    covers: [...new Set(covers)],
    studios: medium === 'BOOK' ? null : anilist?.studios,
    mediaStatus: first(item => item.mediaStatus),
    type: first(item => item.type),
    countryOfOrigin: first(item => item.countryOfOrigin),
    // the largest: a list's count of a novel still coming out can be an older one, and + must reach the newest volume
    volumeCount: volumes.length ? Math.max(...volumes) : null,
    nextAiringEpisode: first(item => item.nextAiringEpisode),
  }
}

/**
 * Every listed entry of `lists`, one row per work, each summarised by the title row's own rule
 * (`aggregateTracking`). A tracker holds one entry per work, its newest should it hold two. A work's
 * facts (airing, format, schedule) are the first tracker's in `lists` that states them, and its volume count the largest stated.
 * A novel draws no row (`UNLISTED_CATEGORY`), its entries kept on `lists` as the trackers hold them.
 */
export const joinLists = (lists: readonly TrackerList[], catalog?: CatalogLookup, medium?: Medium | null): ListRow[] => {
  const placed = lists.map(list => ({ ...list, items: list.items.filter(item => item.entry.mediaUri) }))
  const works = medium === 'BOOK' ? bookWorks(placed) : videoWorks(placed, catalog)
  return works.map(({ uri, held }) => rowOf(uri, newestOfEachTracker(held), medium)).filter(row => bookCategoryOf(row.type) !== UNLISTED_CATEGORY)
}
