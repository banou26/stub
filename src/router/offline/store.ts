import type { GetMediaDetailsSubscription } from '../../generated/graphql'

import { useSyncExternalStore } from 'preact/compat'
import { useLayoutEffect, useMemo } from 'preact/hooks'

import { mediumOfCategories, siteAllows } from '../../site'
import { builtInSources } from '../../sources/built-in'
import { decodeEntities } from '../../sources/entities'
import { identify } from '../../tracking/identity'
import { handleUrisOf, isAggregatedUri, isRoutableUri } from '../../utils/uri'

type Media = NonNullable<GetMediaDetailsSubscription['media']>
type Summary = Pick<Media, 'uri' | 'categories' | 'type' | 'isAdult' | 'episodeCount' | 'chapterCount' | 'startDate' | 'genres'> & {
  title: string
  description: string
  book: boolean
}
const publicOrigins = new Set([...builtInSources.map(item => item.origin), 'imdb', 'tvdb', 'anidb', 'offline'])
const handles = (uri: string) => isAggregatedUri(uri) || isRoutableUri(uri) ? handleUrisOf(uri) : []

// Only the built-in catalogue's compact display fields. Source packages can mix private results into a title.
export const summaryOf = (media: Media, title: string | undefined): Summary | undefined => {
  const medium = mediumOfCategories(media.categories)
  if (!title || !medium || !siteAllows(media.categories) || media.uri.length > 4096) return
  const ids = handles(media.uri)
  if (!ids.length || ids.some(id => !publicOrigins.has(id.split(':')[0]!) || !/^[\w-]+:[\w.-]+$/.test(id))) return
  const identity = identify(media.uri, undefined, medium)
  if (identity.kind === 'ambiguous' || identity.kind === 'none') return
  const raw = media.descriptions?.[0]?.description ?? ''
  let description = ''
  try { description = decodeEntities(raw.slice(0, 6000).replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim().slice(0, 2500) } catch {}
  return {
    uri: media.uri, book: medium === 'BOOK', type: media.type, title: title.slice(0, 300), description,
    categories: media.categories.slice(0, 12), isAdult: media.isAdult,
    startDate: media.startDate?.slice(0, 10), episodeCount: media.episodeCount, chapterCount: media.chapterCount,
    genres: media.genres?.slice(0, 12).map(genre => genre.slice(0, 50)),
  }
}

// A shared show ID alone cannot identify a season. The same origin may not name conflicting IDs.
export const sameTitle = (left: string, right: string) => {
  const a = handles(left)
  const b = handles(right)
  if (!a.length || !b.length) return false
  const catalogue = (id: string) => /^(?:anilist|mal|malmanga|kitsu|anidb):/.test(id)
  if (a.some(catalogue) && b.some(catalogue) && !a.some(id => catalogue(id) && b.includes(id))) return false
  const exact = (id: string) => a.includes(id) && b.includes(id)
  const other = (id: string, ids: string[]) => !exact(id) && ids.some(value => id.split(':')[0] === value.split(':')[0])
  return a.some(exact) && !a.some(id => other(id, b)) && !b.some(id => other(id, a))
}

let recent: Summary[] = []
const listeners = new Set<() => void>()
let state = { offline: globalThis.navigator?.onLine === false, generation: 0, blocked: false }
const notify = () => { for (const listener of listeners) listener() }
const connection = ({ type }: Event) => {
  const offline = type === 'offline'
  if (state.offline === offline) return
  state = { ...state, offline, blocked: false }
  notify()
}
const subscribe = (listener: () => void) => {
  if (listeners.size === 0) {
    window.addEventListener('offline', connection)
    window.addEventListener('online', connection)
    if (state.offline !== (globalThis.navigator?.onLine === false)) connection(new Event(state.offline ? 'online' : 'offline'))
  }
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
    if (!listeners.size) {
      window.removeEventListener('offline', connection)
      window.removeEventListener('online', connection)
    }
  }
}

export const useOffline = () => useSyncExternalStore(subscribe, () => state)
export const recentTitles = () => recent

export const forgetOfflineBrowse = () => {
  recent = []
  state = { offline: state.offline, generation: state.generation + 1, blocked: state.offline }
  notify()
}

export const useRememberTitle = (requested: string | undefined, media: Media | undefined, title: string | undefined) => {
  // The requested address stays fixed as more catalogues answer, including after a switch.
  const generation = useMemo(() => state.generation, [requested])
  useLayoutEffect(() => {
    if (!media || state.offline || generation !== state.generation) return
    const item = summaryOf(media, title)
    if (!item) return
    recent = [item, ...recent.filter(held => held.book !== item.book || !sameTitle(held.uri, item.uri))].slice(0, 50)
  }, [generation, media, title])
}
