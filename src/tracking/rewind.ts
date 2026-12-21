import type { Activity } from './history'
import type { JournalEntry } from './journal'

import { builtInSources } from '../sources/built-in'
import { asAggregatedUri } from '../utils/uri'
import { BOOK_ORIGINS, bookCategoryOf } from '../worker/graph/plugins/origins'
import { entryMediaUri, originOf } from './identity'

/** A saved observation. An update's number is its endpoint, never a number of completions. */
export type RewindRecord = {
  entry: string
  at: number
  title?: string
  /** Cache lookup only. Rewind never requests a cover from the network. */
  cover?: string
  uri?: string
  kind: 'episode' | 'film' | 'chapter' | 'rewatch' | 'reread' | 'update'
  unit?: 'episode' | 'film' | 'chapter' | 'volume'
  number?: number
  imported?: boolean
}

/** Only the selected local year's records. firstAt is the earliest saved evidence across all years. */
export type RewindYear = { years: number[], year: number, firstAt?: number, records: RewindRecord[] }

const origins = new Set([...builtInSources.map(source => source.origin), 'anidb', 'imdb'])
const series = new Set(['TV', 'TV_SHORT', 'OVA', 'ONA', 'SPECIAL'])
const publicArt = /^https:\/\/(?:s4\.anilist\.co\/file\/anilistcdn\/media\/(?:anime|manga)\/cover|cdn\.myanimelist\.net\/images\/(?:anime|manga)|images\.justwatch\.com\/poster|m\.media-amazon\.com\/images|image\.tmdb\.org\/t\/p|static\.tvmaze\.com\/uploads\/images)\/[\w@./-]+$/
const count = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0

// A removal clears live list fields, not the historical evidence. A snapshot can provide the name
// and format, but its stamp and today's status can say nothing about when or how a unit was logged.
const snapshot = ({ fields, ids, key, deleted }: JournalEntry) => {
  const handles = ids.filter(id => typeof id === 'string')
  const own = entryMediaUri({ ids: handles, key })
  const unique = new Set(handles.map(originOf)).size === handles.length
  const uri = unique && typeof own === 'string' && own.length <= 512 && /^[\w-]+:[\w.-]+$/.test(own)
    && !own.includes('..') && origins.has(originOf(own))
    && (!handles.includes(own) || /:[1-9]\d*$/.test(own)) ? asAggregatedUri(own) : undefined
  const title = fields.title?.value
  const art = fields.cover?.value
  const type = fields.bookType?.value ?? fields.type?.value
  const sources = [...handles, ...typeof key === 'string' ? [key] : []].map(originOf)
  const book = !!bookCategoryOf(type) || sources.some(origin => BOOK_ORIGINS.has(origin))
  const video = type === 'ANIME' || type === 'LIVE_ACTION'
    || sources.some(origin => origins.has(origin) && origin !== 'anilist' && !BOOK_ORIGINS.has(origin))
  // Older saves omitted the series type. episodeCount also holds a book's chapter count.
  const episodes = fields.episodeCount?.value
  const unit: RewindRecord['unit'] = book ? 'chapter' : type === 'MOVIE' ? 'film'
    : series.has(type ?? '') || (video && count(episodes) && episodes > 1) ? 'episode' : undefined
  return {
    unit, video, removed: deleted?.at, uri,
    title: typeof title === 'string' ? title.trim().slice(0, 512) || undefined : undefined,
    cover: typeof art === 'string' && art.length <= 1024 && publicArt.test(art) && !art.includes('..') ? art : undefined,
  }
}

type Snapshot = ReturnType<typeof snapshot>
type Previous = { status: Activity['changes']['status'], at: number, film?: 'progress' | 'status' }
type Evidence = Pick<RewindRecord, 'kind' | 'unit' | 'number'>

const observation = (event: Activity, work: Snapshot | undefined, prior: Previous['status']): Evidence | undefined => {
  const { before, changes, sourceId } = event
  const start = before.progress ?? 0
  const progress = count(start) && count(changes.progress) && changes.progress > start ? changes.progress : undefined
  const unit = work?.unit ?? (work?.video && progress && progress > 1 ? 'episode' : undefined)
  const completed = changes.status === 'COMPLETED' && prior !== 'COMPLETED'
  const film = unit === 'film' && (completed || progress === 1)
  const step = !sourceId && progress === start + 1
  const repeat = count(before.rewatchCount) && count(changes.rewatchCount) && changes.rewatchCount > before.rewatchCount
  const repeating = changes.status === 'REWATCHING' || (prior === 'REWATCHING' && (changes.status === undefined || completed))
  if (!sourceId && (repeat || (repeating && (film || step))) && (unit || work?.video)) {
    return {
      kind: unit === 'chapter' ? 'reread' : 'rewatch',
      unit: unit === 'film' || step ? unit : undefined,
      number: step && unit !== 'film' ? progress : undefined,
    }
  }
  if (film && changes.status !== 'REWATCHING') return { kind: 'film', unit: 'film' }
  if (step && (unit === 'episode' || unit === 'chapter')) return { kind: unit, unit, number: progress }
  if (progress) return { kind: 'update', unit, number: progress }
  if (count(changes.progressVolumes) && changes.progressVolumes > (before.progressVolumes ?? 0)) {
    return { kind: 'update', unit: 'volume', number: changes.progressVolumes }
  }
  if (completed) return { kind: 'update', unit }
}

type Row = { record: RewindRecord, by: string, repeatCount?: number | null }

// Only compare the same unit of one work on the same civil day. Two devices can independently
// record a step while offline. Different repeat counters are evidence of independent repeats.
const reconcile = (rows: Row[]): RewindRecord[] => {
  if (rows.length === 1) return [rows[0]!.record]
  const local: Row[] = []
  const imports: RewindRecord[] = []
  for (const row of rows) {
    if (row.record.imported) imports.push(row.record)
    else if (!local.some(other => other.by !== row.by && other.record.kind === row.record.kind && other.repeatCount === row.repeatCount)) {
      local.push(row)
    }
  }
  const repeats = local.filter(({ record }) => record.kind === 'rewatch' || record.kind === 'reread')
  const ordinary = local.filter(row => !repeats.includes(row))
  if (local.length === 1 && imports.length === 1) return [local[0]!.record]
  if (ordinary.length === 1 || (!imports.length && ordinary.every(row => row.by === ordinary[0]?.by))) {
    return local.map(row => row.record)
  }
  if (!local.length && imports.length === 1) return imports
  const first = ordinary[0]?.record ?? imports[0]!
  return [...repeats.map(row => row.record), { ...first, kind: 'update' }]
}

/**
 * Read a single merged journal view. History already coalesced corrections at the first save
 * and discarded undos and cleared events. Replay sparse statuses before selecting a local year.
 */
export function rewindYear(entries: readonly JournalEntry[], events: readonly Activity[], year?: number, now = Date.now()): RewindYear {
  const works = new Map(entries.map(entry => [entry.id, snapshot(entry)]))
  const previous = new Map<string, Previous>()
  const titles = new Map<string, string>()
  const groups = new Map<string, Row[]>()
  const records: RewindRecord[] = []
  let firstAt: number | undefined
  for (const event of [...events].sort((a, b) => a.at - b.at)) {
    const { entry, at, sourceId, before, changes } = event
    const date = new Date(at)
    if (!Number.isSafeInteger(at) || at <= 0 || !Number.isFinite(date.getTime())) continue
    if (!before || typeof before !== 'object' || !changes || typeof changes !== 'object' || !Object.keys(changes).length) continue
    firstAt ??= at
    const work = works.get(entry)
    const saved = previous.get(entry)
    const last = work?.removed && work.removed < at && saved && saved.at <= work.removed ? undefined : saved
    const prior = 'status' in before ? before.status : last?.status
    const evidence = observation(event, work, sourceId ? undefined : prior)
    // Imported statuses must never change how later Stub edits are classified. A film's progress
    // and Completed can land separately. Pair those two signals until a reset or a new repeat.
    if (!sourceId) {
      const next: Previous = { status: 'status' in changes ? changes.status : prior, at }
      previous.set(entry, next)
      if (work?.unit === 'film' && changes.rewatchCount === undefined) {
        if (changes.progress === undefined && changes.status === undefined) next.film = last?.film
        else if (changes.progress === 1 && changes.status !== 'COMPLETED') next.film = 'progress'
        else if (changes.status === 'COMPLETED' && changes.progress === undefined) next.film = 'status'
        if (next.film && last?.film && next.film !== last.film && changes.status !== 'REWATCHING') {
          next.film = undefined
          continue
        }
      }
    }
    if (!evidence) continue
    const { uri, cover, title } = work ?? {}
    // Two devices can start the same title offline. Share its display row only when both the
    // handle and format agree, while prior status stays attached to the original journal entry.
    const identity = uri && work?.unit && work.unit + ':' + uri
    const primary = identity ? titles.get(identity) ?? entry : entry
    if (identity) titles.set(identity, primary)
    const record: RewindRecord = { entry: primary, at, uri, cover, title, ...evidence, ...sourceId && { imported: true } }
    if (record.kind === 'update' && record.unit !== 'film' && record.number === undefined) {
      records.push(record)
      continue
    }
    const key = JSON.stringify([primary, date.toDateString(), record.unit, record.unit === 'film' ? undefined : record.number,
      work?.removed !== undefined && at > work.removed])
    const group = groups.get(key) ?? []
    group.push({ record, by: event.stamp.by, repeatCount: changes.rewatchCount })
    groups.set(key, group)
  }
  for (const group of groups.values()) records.push(...reconcile(group))
  records.sort((a, b) => a.at - b.at)
  const current = new Date(now).getFullYear()
  const selected = year ?? (records.length ? new Date(records.at(-1)!.at).getFullYear() : current)
  const years = new Set([current, selected])
  const selectedRows = records.filter(record => {
    const saved = new Date(record.at).getFullYear()
    years.add(saved)
    return saved === selected
  })
  return { years: [...years].sort((a, b) => b - a), year: selected, firstAt, records: selectedRows }
}
