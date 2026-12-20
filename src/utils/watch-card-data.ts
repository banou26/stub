import { handleUrisOf } from './uri'
import { safeHttpUrl } from './url'

/** The account's most recent videos, stored separately from the older per-source position tuples. */
export const CONTINUE_WATCHING_KEY = 'stub.player.continue'

/** Keep a card for at most this many titles, including marks that prevent a stale device restoring an old card. */
export const KEPT_WATCH_CARDS = 200

/** Enough to draw a return link without looking up the viewer's recent activity on third-party sites. */
export type WatchVideo = {
  title: string
  cover?: string
  categories: string[]
  episode: number
  episodeUri: string
  source: string
  runtime?: number
  episodeCount?: number
}

/** The newest episode played of a title. A finish or removal replaces the details with a dated mark. */
export type WatchCard = { uri: string, at: number, video?: WatchVideo }

const address = (value: unknown): value is string => typeof value === 'string' && value.length <= 4096
  && !/[/?#\\\s\p{Cc}]/u.test(value) && /^(?:ag:\([^:,()]+:[^:,()]+(?:,[^:,()]+:[^:,()]+)*\)|[^:,()]+:[^:,()]+)$/.test(value)

/** Only the most specific handle per site matches. Two seasons can both carry the parent show's ID. */
export const videoKeys = (uri: string): string[] => {
  if (!address(uri)) return []
  const ids = handleUrisOf(uri)
  return ids.filter(id => !ids.some(other => other.startsWith(id + '-')))
}

/** Reads the supported card fields only, ignoring invalid addresses, display data and times. */
export const parseWatchCards = (text: string | null): WatchCard[] => {
  if (!text) return []
  try {
    const cards = JSON.parse(text)
    if (!Array.isArray(cards)) return []
    const read: WatchCard[] = []
    for (const card of cards) {
      if (!address(card?.uri) || !Number.isSafeInteger(card.at) || card.at < 0) continue
      const { uri, at, video } = card
      if (video === undefined) { read.push({ uri, at }); continue }
      if (!address(video?.episodeUri) || !address(video.source) || !Number.isFinite(video.episode)
        || typeof video.title !== 'string' || !video.title.trim() || !Array.isArray(video.categories)) continue
      const categories = video.categories.filter((kind: unknown) => kind === 'ANIME' || kind === 'MOVIE' || kind === 'SERIES')
      if (!categories.length) continue
      const cover = typeof video.cover === 'string' && video.cover.length <= 2048 ? safeHttpUrl(video.cover) : undefined
      read.push({ uri, at, video: {
        title: video.title.slice(0, 512), cover: cover?.startsWith('https://') ? cover : undefined, categories,
        episode: video.episode, episodeUri: video.episodeUri, source: video.source,
        runtime: Number.isFinite(video.runtime) && video.runtime > 0 ? video.runtime : undefined,
        episodeCount: Number.isSafeInteger(video.episodeCount) && video.episodeCount > 0 ? video.episodeCount : undefined,
      } })
    }
    return read
  } catch { return [] }
}

/** Newest card per title across devices. A tie belongs to the current edit. */
export const mergeWatchCards = (theirs: string | null, mine: string | null): string => {
  const entries = [...parseWatchCards(theirs), ...parseWatchCards(mine)].sort((a, b) => a.at - b.at)
  const seen = new Set<string>()
  const kept: WatchCard[] = []
  for (const entry of entries.reverse()) {
    const ids = videoKeys(entry.uri)
    const matched = ids.some(id => seen.has(id))
    for (const id of ids) seen.add(id)
    if (!matched && ids.length) kept.push(entry)
    if (kept.length === KEPT_WATCH_CARDS) break
  }
  return JSON.stringify(kept.reverse())
}
