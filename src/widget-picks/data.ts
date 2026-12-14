import type { WidgetData } from '@banou/social'
import type { AggregatedUri } from '../utils/uri'

import { isAggregatedUri, isRoutableUri, matchAggregatedUris } from '../utils/uri'
import { getRoutePath, Route } from '../router/path'
import { legacyPickUri } from './legacy'

export const MAX_PICKS = 12
export const MAX_DATA_BYTES = 2_048
const encoder = new TextEncoder()

/** A pick is the exact aggregate address Stub returned. Do not rebuild it from the card's handles. */
export type AnimePick = AggregatedUri

export const stubLink = (uri: AnimePick) => `https://stub.fkn.app${getRoutePath(Route.TITLE, { uri })}`

/** Only whole media addresses belong on a shelf. Social limits links to 512 characters. */
export const isPick = (uri: unknown): uri is AnimePick => {
  if (typeof uri !== 'string' || !uri.startsWith('ag:(') || !uri.endsWith(')') || /[\\/?#\s\p{Cc}\p{Cf}]/u.test(uri)) return false
  const handles = uri.slice(4, -1).split(',')
  return handles.every(handle => isRoutableUri(handle) && /^[^:]+:[^:]+$/.test(handle))
    && isAggregatedUri(uri) && new URL(stubLink(uri)).href.length <= 512
}

export const readPicks = (data: unknown): AnimePick[] => {
  if (typeof data !== 'object' || data === null) return []
  const { picks: raw, v } = data as { picks?: unknown, v?: unknown }
  if (!Array.isArray(raw)) return []
  const picks: AnimePick[] = []
  for (const item of raw) {
    const uri = v === 1 ? legacyPickUri(item) : item
    if (isPick(uri) && !picks.some(other => matchAggregatedUris(other, uri))) picks.push(uri)
    if (picks.length === MAX_PICKS) break
  }
  return picks
}

export const dataOf = (picks: readonly AnimePick[]): WidgetData | null =>
  picks.length ? { picks: [...picks], v: 2 } : null

export const bytesOf = (data: WidgetData | null) => encoder.encode(JSON.stringify(data)).length

/** Keep every handle intact, even when the next aggregate would exceed Social's cap. */
export const fits = (picks: readonly AnimePick[]) =>
  picks.length <= MAX_PICKS && picks.every(isPick) && bytesOf(dataOf(picks)) <= MAX_DATA_BYTES
