import type { FuzzyDate, ListItem, Medium, Tracker, TrackerList } from '../generated/schema/types.generated'
import type { CatalogLookup } from './identity'
import type { ImportedListEntry } from './import-list'

import { ListStatus, MediaType } from '../generated/graphql'
import { hasCoverImage } from '../sources/cover'
import { malLargeImage } from '../sources/mal-image'
import { toAggregatedUri, type Uri } from '../utils/uri'
import { bookCategoryOf } from '../worker/graph/plugins/origins'
import { isAccountTracker } from './account-trackers'
import { identify, newEntryIdentity } from './identity'
import { entryMedium, isListed, patchFrom } from './journal'

const statuses = new Set<string>(Object.values(ListStatus))
const types = new Set<string>(Object.values(MediaType))
const count = (n?: number | null) => n == null || (Number.isInteger(n) && n >= 0 && n <= 2_147_483_647)

const dateOf = (date?: FuzzyDate | null) => {
  if (!date) return
  const { year, month, day } = date
  if (!year || !count(year) || year > 9999) return
  if (month != null && (!count(month) || month < 1 || month > 12)) return
  if (day != null && (!month || !count(day) || day < 1 || day > new Date(Date.UTC(year, month, 0)).getUTCDate())) return
  return { year, month, day }
}

// Keep only public artwork from the list readers. Drop the resize signature on a MAL thumbnail.
const publicArt = /^https:\/\/(?:s4\.anilist\.co\/file\/anilistcdn\/media\/(?:anime|manga)\/cover|cdn\.myanimelist\.net\/images\/(?:anime|manga)|simkl\.in\/posters)\/[\w./-]+$/
const coverOf = (url?: string | null) => {
  if (typeof url !== 'string' || url.length > 1024 || url.includes('..') || !hasCoverImage(url)) return
  const cover = malLargeImage(url)
  return publicArt.test(cover) ? cover : undefined
}

const bookId = /^(?:anilist|malmanga):[1-9]\d{0,14}$/
const identityOf = ({ entry, ids, type }: ListItem, tracker: string, medium: Medium, catalog?: CatalogLookup) => {
  const uri = entry.mediaUri
  if (entry.tracker !== tracker || typeof uri !== 'string' || !/^[\w-]+:[\w-][\w.-]{0,255}$/.test(uri) || uri.includes('..')) return
  if (type != null && (!types.has(type) || Boolean(bookCategoryOf(type)) !== (medium === 'BOOK'))) return
  if (medium === 'BOOK') {
    if (tracker !== 'anilist' && tracker !== 'mal') return
    if (!uri.startsWith(tracker === 'mal' ? 'malmanga:' : 'anilist:') || !bookId.test(uri)) return
    if (ids && (!Array.isArray(ids) || !ids.every(id => typeof id === 'string' && bookId.test(id)))) return
    return identify(toAggregatedUri([uri, ...ids ?? []] as Uri[]), undefined, medium)
  }
  if (ids?.length || entry.progressVolumes != null) return
  // Trakt names films by IMDb id and seasons by TMDB key when it has one.
  if (tracker === 'trakt') {
    if (!/^(?:trakt:[\w.-]+|omdb:tt\d+|tmdb:(?:movie-\d+|\d+-s\d+))$/.test(uri)) return
  } else if (!uri.startsWith(tracker + ':') || (tracker !== 'cr' && !/:[1-9]\d{0,14}$/.test(uri))) return
  return identify(uri, catalog, medium)
}

const incoming = (item: ListItem, tracker: Tracker, medium: Medium, catalog?: CatalogLookup): ImportedListEntry | undefined => {
  const { entry } = item
  const identity = identityOf(item, tracker.id, medium, catalog)
  if (identity?.kind !== 'catalogue' && identity?.kind !== 'keys') return
  const updatedAt = entry.updatedAt == null ? undefined : Date.parse(entry.updatedAt)
  if (updatedAt !== undefined && (!Number.isSafeInteger(updatedAt) || updatedAt < 0)) return
  if (entry.episodeCount != null && item.episodeCount != null && entry.episodeCount !== item.episodeCount) return
  const episodeCount = entry.episodeCount ?? item.episodeCount
  if (![entry.progress, entry.rewatchCount, entry.progressVolumes, episodeCount, item.volumeCount].every(count)) return
  if (entry.status != null && !statuses.has(entry.status)) return
  // Crunchyroll's watchlist flag and stars belong to the whole show, unlike its progress.
  const show = tracker.id === 'cr' && tracker.statuses
  const title = typeof entry.title === 'string' ? entry.title.trim() : ''
  const result = patchFrom({
    status: show ? undefined : entry.status ?? undefined,
    score: show || !entry.score ? undefined : entry.score,
    progress: entry.progress ?? undefined,
    progressVolumes: entry.progressVolumes ?? undefined,
    rewatchCount: entry.rewatchCount ?? undefined,
    startedAt: dateOf(entry.startedAt),
    completedAt: dateOf(entry.completedAt),
  }, {
    title: title && !/(?:[a-z][\w+.-]*:\/|file:|data:|blob:|\\|^\/|\bwww\.)/i.test(title) ? title.slice(0, 512) : undefined,
    cover: coverOf(item.poster) ?? coverOf(entry.cover),
    type: item.type,
    episodeCount,
    volumeCount: medium === 'BOOK' ? item.volumeCount : undefined,
    countryOfOrigin: medium === 'BOOK' && item.countryOfOrigin && /^[A-Z]{2}$/.test(item.countryOfOrigin) ? item.countryOfOrigin : undefined,
  })
  if ('error' in result || !isListed(result.patch) || entryMedium(newEntryIdentity(identity), result.patch) !== medium) return
  return { identity, values: result.patch, from: tracker.id, scale: tracker.scoreScale, updatedAt }
}

// Without a TMDB season key Trakt can name multiple seasons by the same show slug or IMDb id.
const ambiguousTraktKeys = (items: readonly ListItem[]) => {
  const seen = new Map<string, string | number>()
  const ambiguous = new Set<string>()
  for (const { entry } of items) {
    const key = entry.mediaUri
    if (!key) continue
    if (seen.has(key) && seen.get(key) !== entry._id) ambiguous.add(key)
    seen.set(key, entry._id)
  }
  return ambiguous
}

/** Copy each signed-in tracker's fields. The journal matches identities and resolves freshness per field. */
export const listBackfill = (lists: readonly TrackerList[], medium: Medium, catalog?: CatalogLookup): ImportedListEntry[] => {
  const rows: ImportedListEntry[] = []
  for (const { _id, state, tracker, items } of lists) {
    if (state !== 'LISTED' || tracker.signedIn !== true || !isAccountTracker(tracker.id)) continue
    if (medium === 'VIDEO' && typeof _id === 'string' && _id.startsWith('list:book:')) continue
    const ambiguous = tracker.id === 'trakt' ? ambiguousTraktKeys(items) : undefined
    for (const item of items) {
      if (item.entry.mediaUri && ambiguous?.has(item.entry.mediaUri)) continue
      const row = incoming(item, tracker, medium, catalog)
      if (!row) continue
      // A rating, a drop and a play can each have a different date on Trakt.
      if (tracker.id === 'trakt') {
        const separate = (field: 'score' | 'status', date?: string | null) => {
          const value = row.values[field]
          const updatedAt = date == null ? undefined : Date.parse(date)
          if (value === 'REWATCHING') row.resetAt = updatedAt
          if (value == null || updatedAt === row.updatedAt) return
          rows.push({ ...row, runCount: row.values.episodeCount, values: { [field]: value }, updatedAt })
          delete row.values[field]
        }
        separate('score', item.scoreUpdatedAt)
        const status = row.values.status
        if (status === 'REWATCHING' && item.entry.activityAt && item.statusUpdatedAt) {
          // Removing the drop restores the reset even if another play has happened since.
          const revision = Date.parse(item.entry.activityAt)
          if (revision > Date.parse(item.statusUpdatedAt)) row.resumedAt = revision
        }
        if ((status === 'WATCHING' || status === 'COMPLETED') && item.statusUpdatedAt) row.resumedAt = Date.parse(item.statusUpdatedAt)
        if (status === 'DROPPED' || status === 'REWATCHING') separate('status', item.statusUpdatedAt)
      }
      rows.push(row)
    }
  }
  return rows
}
