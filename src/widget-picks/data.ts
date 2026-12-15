import type { WidgetData } from '@banou/social'
import type { AggregatedUri } from '../utils/uri'

import { isAggregatedUri, isRoutableUri, matchAggregatedUris, routeMediaUri } from '../utils/uri'
import { isSiteHost } from '../site'
import { expandPath, SHORT_PATH } from '../utils/share-link'
import { getRoutePath, Route } from '../router/path'
import { legacyPickUri } from './legacy'

export const MAX_PICKS = 12
export const MAX_DATA_BYTES = 2_048
const encoder = new TextEncoder()

/** A pick is the exact aggregate address Stub returned. Do not rebuild it from the card's handles. */
export type MediaPick = AggregatedUri

export const stubLink = (uri: MediaPick) => `https://stub.fkn.app${getRoutePath(Route.TITLE, { uri })}`

/** Only whole media addresses belong on a shelf. Social limits links to 512 characters. */
export const isPick = (uri: unknown): uri is MediaPick => {
  if (typeof uri !== 'string' || !uri.startsWith('ag:(') || !uri.endsWith(')') || /[\\/?#\s\p{Cc}\p{Cf}]/u.test(uri)) return false
  const handles = uri.slice(4, -1).split(',')
  return handles.every(handle => isRoutableUri(handle) && /^[^:]+:[^:]+$/.test(handle))
    && isAggregatedUri(uri) && new URL(stubLink(uri)).href.length <= 512
}

/** Read only the title segment, including from a shared short link. Never
 * send pasted URL parameters to a catalogue or apply a link's plugin choices. */
export const linkedTitle = (term: string): MediaPick | null | undefined => {
  if (!/^https?:\/\//i.test(term)) return undefined
  try {
    const url = new URL(term)
    if (url.protocol !== 'https:' || url.port || url.username || url.password || !isSiteHost(url.hostname)) return null
    const path = url.pathname.startsWith(SHORT_PATH) ? expandPath(url.pathname.slice(SHORT_PATH.length)) : url.pathname
    const uri = routeMediaUri(/^\/(?:title|media|read|watch)\/([^/?]+)/.exec(path ?? '')?.[1])
    return isPick(uri) ? uri : null
  } catch {
    return null
  }
}

export const readPicks = (data: unknown): MediaPick[] => {
  if (typeof data !== 'object' || data === null) return []
  const { picks: raw, v } = data as { picks?: unknown, v?: unknown }
  if (!Array.isArray(raw)) return []
  const picks: MediaPick[] = []
  for (const item of raw) {
    const uri = v === 1 ? legacyPickUri(item) : item
    if (isPick(uri) && !picks.some(other => matchAggregatedUris(other, uri))) picks.push(uri)
    if (picks.length === MAX_PICKS) break
  }
  return picks
}

export const dataOf = (picks: readonly MediaPick[]): WidgetData | null =>
  picks.length ? { picks: [...picks], v: 2 } : null

export const bytesOf = (data: WidgetData | null) => encoder.encode(JSON.stringify(data)).length

/** Keep every handle intact, even when the next aggregate would exceed Social's cap. */
export const fits = (picks: readonly MediaPick[]) =>
  picks.length <= MAX_PICKS && picks.every(isPick) && bytesOf(dataOf(picks)) <= MAX_DATA_BYTES
