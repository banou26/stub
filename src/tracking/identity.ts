// What stub's own tracker knows a media by. It imports only modules that load under vitest, so the rules
// can be pinned there.

import type { Medium } from '../generated/schema/types.generated'
import type { CatalogRow, IndexedOrigin } from '../sources/offline/index-lookup'

import { catalogRefs, INDEXED_ORIGINS } from '../sources/offline/index-lookup'
import { origin as offlineOrigin } from '../sources/offline/normalize'
import { BOOK_ORIGINS, READING_ORIGINS } from '../worker/graph/plugins/origins'
import { fromAggregatedUri, fromUri, isAggregatedUri, isUri, type UriValues } from '../utils/uri'
import { mediumOrVideo } from './aggregate'

/** The part of the offline catalogue the identity reads: one row per run, one id per catalogue. */
export type CatalogLookup = { lookup: (origin: IndexedOrigin, id: number) => CatalogRow | undefined }

/**
 * How a media is addressed in the stub tracker.
 *
 * - `catalogue`: the media names at least one catalogue id (anilist, mal, kitsu, anidb, malmanga). Every
 *   catalogue keeps one entry per RUN, so these are the ids an entry is matched on. `ids` is widened
 *   through the offline catalogue, so a media known by its MyAnimeList id finds the entry saved under
 *   its AniList one. `keys` is only there to find an entry saved before the media had any.
 * - `keys`: no catalogue id. `keys` holds the most specific id of each origin, and an entry is matched
 *   when its key EQUALS one of them. Never by overlap: a season shares its show-level id with every
 *   other season of the show.
 * - `ambiguous`: the media names two things and there is no telling which entry is meant, so the
 *   tracker refuses writes and lists them. Either two ids of one origin where neither extends the
 *   other, or catalogue ids the offline catalogue places in two different runs: a cluster that welded
 *   season 1's AniList id to season 2's MyAnimeList id.
 * - `none`: nothing to key on.
 *
 * `medium` is the question's, VIDEO when absent. The journal answers a VIDEO question with VIDEO entries
 * only and a BOOK question with BOOK entries and those of no known medium (`matches` in `./journal`),
 * since a MyAnimeList manga and anime can share one number.
 */
export type MediaIdentity =
  | { kind: 'catalogue', ids: string[], keys: string[], medium?: Medium | null }
  | { kind: 'keys', keys: string[], medium?: Medium | null }
  | { kind: 'ambiguous', candidates: string[] }
  | { kind: 'none' }

const handlesOf = (uri: string): UriValues[] =>
  isAggregatedUri(uri) ? fromAggregatedUri(uri)?.handleUrisValues ?? []
  : isUri(uri) ? [fromUri(uri)]
  : []

const extends_ = (longer: string, shorter: string) => longer === shorter || longer.startsWith(`${shorter}-`)

/**
 * The one id of an origin a media is about, or every id when they disagree.
 *
 * Specificity is prefix extension, the same rule `extractAggregatedUriOrigin` uses: `cr:X-GS1` is a
 * part of `cr:X`, so a season beside its show is the season. Two ids where neither extends the other
 * are two different things, and picking one would be a guess.
 */
const mostSpecific = (ids: string[]): { id: string } | { ambiguous: string[] } => {
  const sorted = [...new Set(ids)].sort((a, b) => a.length - b.length || a.localeCompare(b))
  for (let index = 1; index < sorted.length; index++) {
    if (!extends_(sorted[index]!, sorted[index - 1]!)) return { ambiguous: sorted }
  }
  return { id: sorted.at(-1)! }
}

const CATALOGUE = new Set<string>(INDEXED_ORIGINS)

export const originOf = (id: string) => id.slice(0, id.indexOf(':'))

/** The origins whose ids only a work of the other medium has. AniList names both. */
export const OTHER_MEDIUM: Record<Medium, Set<string>> = {
  VIDEO: BOOK_ORIGINS,
  BOOK: new Set(INDEXED_ORIGINS.filter(origin => origin !== 'anilist')),
}

/**
 * A question never names an id only the other medium has, and a book question is never widened through
 * the bundled table, which holds anime only.
 */
export const identify = (uri: string, catalog?: CatalogLookup, medium?: Medium | null): MediaIdentity => {
  const other = OTHER_MEDIUM[mediumOrVideo(medium)]
  const handles = handlesOf(uri).filter(handle => !other.has(handle.origin))

  // the catalogue ids the media names itself, including the offline source's borrowed `offline:mal-1`
  const refs = catalogRefs(handles, offlineOrigin).filter(ref => !other.has(ref.origin))
  const bookRefs = handles
    .filter(handle => BOOK_ORIGINS.has(handle.origin) && /^[1-9]\d*$/.test(handle.id))
    .map(handle => ({ origin: handle.origin, id: Number(handle.id) }))
  const own = new Map<string, Set<number>>()
  for (const ref of [...refs, ...bookRefs]) own.set(ref.origin, (own.get(ref.origin) ?? new Set()).add(ref.id))
  for (const [origin, ids] of own) {
    if (ids.size > 1) return { kind: 'ambiguous', candidates: [...ids].sort((a, b) => a - b).map(id => `${origin}:${id}`) }
  }

  const keys: string[] = []
  const ambiguousKeys: string[][] = []
  const byOrigin = new Map<string, string[]>()
  for (const handle of handles) {
    // a reading platform's id names an edition or a part, several to a work, so none is a key
    if (CATALOGUE.has(handle.origin) || handle.origin === offlineOrigin || READING_ORIGINS.has(handle.origin)) continue
    byOrigin.set(handle.origin, [...byOrigin.get(handle.origin) ?? [], handle.id])
  }
  for (const [origin, ids] of [...byOrigin].sort(([a], [b]) => a.localeCompare(b))) {
    const picked = mostSpecific(ids)
    if ('id' in picked) keys.push(`${origin}:${picked.id}`)
    else ambiguousKeys.push(picked.ambiguous.map(id => `${origin}:${id}`))
  }

  if (own.size) {
    const named = [...own].map(([origin, set]) => ({ origin, id: [...set][0]! }))
    const rows = medium === 'BOOK' ? [] : refs.flatMap(ref => catalog?.lookup(ref.origin, ref.id) ?? [])
    const row = rows[0]
    // The catalogue holds every id in one row only (24,077 rows, no id in two, measured 2026-09-27), so
    // two rows, or a row naming another id for a catalogue the media names, are two runs in one
    // cluster. Keeping both would link them in the entry for good, and every later save widens it.
    const welded = rows.some(other => INDEXED_ORIGINS.some(origin => other[origin] !== row![origin]))
      || Boolean(row && named.some(({ origin, id }) => row[origin as IndexedOrigin] && row[origin as IndexedOrigin] !== id))
    if (welded) return { kind: 'ambiguous', candidates: named.map(({ origin, id }) => `${origin}:${id}`).sort() }
    // WIDENED, and only where the media is silent: the row fills in the catalogues it does not name
    const ids = [
      ...named.map(({ origin, id }) => `${origin}:${id}`),
      ...row ? INDEXED_ORIGINS.filter(origin => row[origin] && !own.has(origin)).map(origin => `${origin}:${row[origin]}`) : [],
    ].sort()
    return { kind: 'catalogue', ids, keys, medium }
  }

  if (ambiguousKeys.length) return { kind: 'ambiguous', candidates: ambiguousKeys.flat() }
  if (keys.length) return { kind: 'keys', keys, medium }
  return { kind: 'none' }
}

/**
 * The offline catalogue when `uri` names a catalogue id, the only ids it widens, and nothing otherwise
 * or for a BOOK question, which it never widens: `identify` answers the same without it, so a film or a
 * show known only off JustWatch is answered without waiting on the catalogue to load.
 */
export const catalogFor = async (uri: string, load: () => Promise<CatalogLookup>, medium?: Medium | null): Promise<CatalogLookup | undefined> =>
  medium !== 'BOOK' && catalogRefs(handlesOf(uri), offlineOrigin).length ? await load() : undefined

/** What a tracker that IS one catalogue keys a media on, or why it keys it on nothing. */
export type CatalogueTarget = { kind: 'id', id: number } | { kind: 'ambiguous', candidates: string[] } | { kind: 'none' }

/**
 * The id a catalogue's own list (AniList's list keys on AniList ids) holds this media under.
 *
 * Read off `identify`, so that list is read and written exactly where stub's own tracker keeps its
 * entry: the id of `origin` the media names, else the one the offline catalogue pairs with the ids it
 * does name. Ambiguous whenever `identify` is, a cluster that welded two runs included, where the id
 * the media names itself may be the other run's (season 2 reading and writing season 1's entry).
 * `medium` is the question's, as `identify` reads it: a book's id is never found through an anime's, and
 * `malmanga`, MyAnimeList's manga ids, is found for a BOOK question only.
 */
export const catalogueTargetOf = (uri: string, origin: IndexedOrigin | 'malmanga', catalog?: CatalogLookup, medium?: Medium | null): CatalogueTarget => {
  const identity = identify(uri, catalog, medium)
  if (identity.kind === 'ambiguous') return identity
  const id = identity.kind === 'catalogue' ? identity.ids.find(candidate => candidate.startsWith(`${origin}:`)) : undefined
  return id ? { kind: 'id', id: Number(id.slice(origin.length + 1)) } : { kind: 'none' }
}

/** What an entry stores about the media it tracks. */
export type EntryIdentity = { ids: string[], key?: string }

/**
 * Whether an entry is the one this media is tracked under.
 *
 * An entry that carries catalogue ids is matched on those alone. An entry saved while its media had
 * none carries only its key, and is matched by that key's equality with the media's most specific id
 * of the same origin, whatever the media has gained since. A book entry naming another id of an origin
 * the book question names is another book: books have no table to catch a wrong pairing with.
 */
export const entryMatches = (entry: EntryIdentity, identity: MediaIdentity): boolean => {
  if (identity.kind !== 'catalogue' && identity.kind !== 'keys') return false
  if (identity.kind === 'keys') return Boolean(entry.key && identity.keys.includes(entry.key))
  if (identity.medium === 'BOOK' && entry.ids.some(id => !identity.ids.includes(id) && identity.ids.some(own => originOf(own) === originOf(id)))) return false
  return entry.ids.length
    ? entry.ids.some(id => identity.ids.includes(id))
    : Boolean(entry.key && identity.keys.includes(entry.key))
}

/** What a new entry for this media stores. Only for an identity that can hold one. */
export const newEntryIdentity = (identity: Extract<MediaIdentity, { kind: 'catalogue' | 'keys' }>): EntryIdentity =>
  identity.kind === 'catalogue'
    ? { ids: identity.ids }
    : { ids: [], key: identity.keys[0] }

const SHOWN_FIRST = ['anilist', 'mal', 'malmanga', 'kitsu', 'anidb']

/** The id an entry is shown as keyed on, for `ListEntry.mediaUri`. */
export const entryMediaUri = (entry: EntryIdentity): string | null => {
  for (const origin of SHOWN_FIRST) {
    const id = entry.ids.find(candidate => candidate.startsWith(`${origin}:`))
    if (id) return id
  }
  return entry.key ?? null
}
