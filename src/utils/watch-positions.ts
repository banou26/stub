import { useEffect, useState } from 'preact/hooks'

import { createSettings } from '../settings-store'
import { WATCHED_AT } from '../tracking/watched'
import { CONTINUE_WATCHING_KEY, mergeWatchCards, type WatchVideo } from './watch-card-data'

/** Where the viewer stopped in each episode not finished, in localStorage: a list of `KeptPosition`, oldest first. */
export const WATCH_POSITIONS_KEY = 'stub.player.positions'

/**
 * The same for each chapter read in stub's reader, its time the place by picture in thousandths, over a length of 1000,
 * kept apart so that chapters never push an episode's points out.
 */
export const READER_POSITIONS_KEY = 'stub.reader.positions'

/** The keys the points are kept under, each with its own KEPT_POSITIONS. */
export type PositionsKey = typeof WATCH_POSITIONS_KEY | typeof READER_POSITIONS_KEY

/** The localStorage key holding the FKN account's points as last read, while this browser uses them. */
export const ACCOUNT_POSITIONS_KEY = 'stub.player.positions.account'

/**
 * How many points are kept under each `PositionsKey`, and as many finished sources: past it, the oldest goes. Each
 * episode takes up to three, its source's and its `episodeKeys`'.
 */
export const KEPT_POSITIONS = 600

/** The seconds into an episode under which no point is kept, and under which a player opened is resumed. */
export const RESUME_FROM = 30

/** Where a source stopped, in seconds, its length, 0 for a player that never says it, and when, in ms. */
export type WatchPosition = [sourceUri: string, time: number, duration: number, savedAt: number]

/** A source played to WATCHED_AT or its end, and when: kept so that its point leaves every device. */
export type Finished = [sourceUri: string, savedAt: number]

/** What is kept of a source: where it stopped, or that it was finished. */
export type KeptPosition = WatchPosition | Finished

const savedAt = (kept: KeptPosition) => kept.length === 2 ? kept[1] : kept[3]

// A finish replaces the card with a dated title mark. Keep the association for
// this tab only, without adding episode details to the mark or the synced file.
const playedTitles = new Map<string, { at: number, uri: string }>()

/** The title this tab recorded for this exact position, if still known. */
export const playedTitle = (point: KeptPosition) => {
  const title = playedTitles.get(point[0])
  return title?.at === savedAt(point) ? title.uri : undefined
}

// a point kept before the points had a time, [source, time, length], reads as the oldest
const keptOf = (value: unknown): KeptPosition[] => {
  if (!Array.isArray(value) || typeof value[0] !== 'string' || !value.slice(1).every(item => typeof item === 'number')) return []
  const [uri, ...numbers] = value as [string, ...number[]]
  if (numbers.length === 1) return [[uri, numbers[0]!]]
  return numbers.length === 2 || numbers.length === 3 ? [[uri, numbers[0]!, numbers[1]!, numbers[2] ?? 0]] : []
}

const parse = (text: string | null): KeptPosition[] => {
  try {
    const saved: unknown = JSON.parse(text ?? '[]')
    return Array.isArray(saved) ? saved.flatMap(keptOf) : []
  } catch {
    return []
  }
}

/**
 * Two lists of `KeptPosition` as one, either null for none: each source's newest entry, `mine` on a tie,
 * oldest first, then only the KEPT_POSITIONS newest points and as many of the newest finished sources.
 */
export const mergePositions = (theirs: string | null, mine: string | null): string => {
  const newest = new Map<string, KeptPosition>()
  for (const kept of [...parse(theirs), ...parse(mine)]) {
    const before = newest.get(kept[0])
    if (before && savedAt(before) > savedAt(kept)) continue
    // moved to the end, so a tie of times still sorts the newer one last
    newest.delete(kept[0])
    newest.set(kept[0], kept)
  }
  const sorted = [...newest.values()].sort((a, b) => savedAt(a) - savedAt(b))
  const kept = new Set([
    ...sorted.filter(entry => entry.length === 4).slice(-KEPT_POSITIONS),
    ...sorted.filter(entry => entry.length === 2).slice(-KEPT_POSITIONS),
  ])
  return JSON.stringify(sorted.filter(entry => kept.has(entry)))
}

/** The store of the points over `storage`, following the FKN account through src/settings-sync.ts's `positionsSync`. */
export const positionsStore = (storage?: Parameters<typeof createSettings>[0]) =>
  createSettings(storage, {
    accountKey: ACCOUNT_POSITIONS_KEY,
    merge: (theirs, mine, key) => key === CONTINUE_WATCHING_KEY ? mergeWatchCards(theirs, mine) : mergePositions(theirs, mine),
  })

/** This browser's points, one store for every reader on the page. */
export const positions = positionsStore()

/** The points and finished sources kept under `key`, oldest first; none when storage cannot be read. */
export const readPositions = (key: PositionsKey = WATCH_POSITIONS_KEY): KeptPosition[] => parse(positions.getItem(key))

/** The newest point or finished mark in `kept`, the episodes' by default, for any of `uris`, an episode's sources. */
export const newestKept = (uris: readonly string[], kept = readPositions()): KeptPosition | undefined =>
  kept.findLast(([uri]) => uris.includes(uri))

/** The newest point in `kept`, the episodes' by default, for any of `uris`, an episode's sources; none once the newest of them is finished. */
export const newestPosition = (uris: readonly string[], kept = readPositions()): WatchPosition | undefined => {
  const newest = newestKept(uris, kept)
  return newest?.length === 4 ? newest : undefined
}

/**
 * How much of an episode its newest kept point says was played, from 0 to 1: all of it once finished,
 * and for a point from a player that never said its length, out of the episode's `runtime` in minutes.
 */
export const playedShare = (kept: KeptPosition | undefined, runtime?: number | null): number | undefined => {
  if (!kept) return undefined
  if (kept.length === 2) return 1
  const length = kept[2] || (runtime ? runtime * 60 : 0)
  return length ? Math.min(1, kept[1] / length) : undefined
}

// the catalogues whose episode ids every device gets whatever plays the episode, the ones free of a key first
const EPISODE_KEY_ORIGINS = ['anizip', 'kitsu', 'anilist', 'tvmaze', 'jw', 'tmdb', 'trakt', 'simkl']

/**
 * Up to two of an episode's `uris` (its SAME_AS handles) that name the episode itself rather than a
 * source playing it: a point kept under them as well is found on a device, or a day, where the source
 * it was played from is not listed. Older versions read them as any other source's.
 */
export const episodeKeys = (uris: readonly string[], sourceUri: string): string[] =>
  EPISODE_KEY_ORIGINS
    .flatMap(origin => uris.filter(uri => uri !== sourceUri && uri.startsWith(`${origin}:`)))
    .filter((uri, index, all) => all.indexOf(uri) === index)
    .slice(0, 2)

/** The points kept under `key`, kept current with this tab, another one and the account. */
export const usePositions = (key: PositionsKey = WATCH_POSITIONS_KEY): KeptPosition[] => {
  const [kept, setKept] = useState(() => readPositions(key))
  useEffect(() => positions.watch(key, () => setKept(readPositions(key))), [key])
  return kept
}

/**
 * Keeps where `uri` is: finished once the share played reaches WATCHED_AT or the player ended, left as
 * it was under RESUME_FROM seconds or while `duration` is 0 (a player that says its length has not said
 * it yet), and otherwise moved to the newest place. `duration` is undefined for a player that never
 * says its length. The same is kept under each of `also`, the episode's `episodeKeys`. All of it goes under the
 * store's `key`, the episodes' unless given. Merged into what is stored on each save, so two tabs do not undo each
 * other. When the watch page knows the title, also record the card for this exact point, or a finish mark.
 */
export const savePosition = (
  uri: string,
  { time, duration, ended = false }: { time: number, duration?: number, ended?: boolean },
  also: readonly string[] = [],
  key: PositionsKey = WATCH_POSITIONS_KEY,
  card?: { uri: string, video: WatchVideo },
) => {
  const finished = ended || (duration !== undefined && duration > 0 && time / duration >= WATCHED_AT)
  if (!finished && (!Number.isFinite(time) || time < RESUME_FROM || duration === 0)) return
  const before = finished ? readPositions(key) : []
  const at = Date.now()
  const kept = [uri, ...also]
    // through the credits, a source stays finished when it first was
    .filter(source => !finished || before.findLast(([stored]) => stored === source)?.length !== 2)
    .map((source): KeptPosition => finished ? [source, at] : [source, time, duration ?? 0, at])
  if (!kept.length) return
  try {
    positions.setItem(key, JSON.stringify(kept))
    if (key === WATCH_POSITIONS_KEY && card?.video.source === uri) {
      positions.setItem(CONTINUE_WATCHING_KEY, JSON.stringify([{ uri: card.uri, at, video: finished ? undefined : card.video }]))
      for (const [source] of kept) {
        playedTitles.delete(source)
        playedTitles.set(source, { at, uri: card.uri })
      }
      while (playedTitles.size > 2 * KEPT_POSITIONS) playedTitles.delete(playedTitles.keys().next().value!)
    }
  } catch {}
}
