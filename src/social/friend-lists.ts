import type { FriendProfileLinks } from '@banou/social'
import type { Medium } from '../generated/schema/types.generated'
import type { CatalogLookup } from '../tracking/identity'

import { identify } from '../tracking/identity'
import { readDisabledSources } from '../sources/disabled-sources'
import { MAL_ORIGIN } from '../sources/mal/session'
import { loadCatalog } from '../sources/offline/catalog'
import { TRAKT_API, TRAKT_HEADERS } from '../sources/trakt/api'

type Service = 'anilist' | 'mal' | 'trakt'
type Section = 'anime' | 'manga' | 'movies' | 'shows'
type Episode = { number: number, count: number, anilist?: string, mal?: string }
type Entry = { status: 'series' | 'current' | 'finished', episode?: Episode }

/** One result per friend. A Trakt show only establishes that some episodes of the series were watched. */
export type FriendMatch = Pick<FriendProfileLinks, 'name' | 'displayName'> & Entry & { sources: Service[] }

type Profile = { service: Service, user: string, sections: Section[] }
type Read = (url: string, init: RequestInit) => Promise<Response>
type Entries = Map<string, Entry>

/** Parse only public profile and list addresses. A profile cannot choose the URL we fetch. */
export const trackerProfile = (link: string): Profile | undefined => {
  if (!URL.canParse(link)) return
  const url = new URL(link)
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return
  const host = url.hostname.replace(/^www\./, '')
  const match = /^\/([a-z]+)\/([a-z0-9_-]{1,64})(?:\/(animelist|mangalist))?\/?$/i.exec(url.pathname)
  if (!match) return
  const prefix = match[1]!.toLowerCase(), user = match[2]!, which = match[3]?.toLowerCase()
  const both: Section[] = ['anime', 'manga']
  if (host === 'anilist.co' && prefix === 'user') {
    return { service: 'anilist', user, sections: !which ? both : [which === 'animelist' ? 'anime' : 'manga'] }
  }
  if (which) return
  if (host === 'myanimelist.net') {
    if (prefix === 'profile') return { service: 'mal', user, sections: both }
    if (prefix === 'animelist' || prefix === 'mangalist') return { service: 'mal', user, sections: [prefix === 'animelist' ? 'anime' : 'manga'] }
  }
  if ((host === 'trakt.tv' || host === 'app.trakt.tv') && prefix === 'users' && user.toLowerCase() !== 'me') {
    return { service: 'trakt', user, sections: ['movies', 'shows'] }
  }
}

const query = (book: boolean) => `query FriendList($name: String!, $type: MediaType!, $chunk: Int!) {
  MediaListCollection(userName: $name, type: $type, chunk: $chunk, perChunk: 500, status_in: [CURRENT, COMPLETED, REPEATING]) {
    hasNextChunk
    lists { entries { mediaId status private ${book ? '' : 'progress'} media { idMal ${book ? '' : 'episodes'} } } }
  }
}`
const number = (id: unknown): id is number => typeof id === 'number' && Number.isSafeInteger(id) && id > 0

const episodeOf = (progress: unknown, count: unknown, completed: boolean): Episode | undefined =>
  number(progress) && number(count) && progress <= count && (!completed || progress === count)
    ? { number: progress, count } : undefined

// Duplicate entries or linked accounts can disagree. Keep the title match without guessing an episode.
const agreed = (a?: Episode, b?: Episode): Episode | undefined =>
  a && b && a.number === b.number && a.count === b.count
    && !(a.anilist && b.anilist && a.anilist !== b.anilist) && !(a.mal && b.mal && a.mal !== b.mal)
    ? { ...a, ...b } : undefined

const record = (entries: Entries, key: string, entry: Entry) => {
  const previous = entries.get(key)
  entries.set(key, previous ? { ...entry, episode: agreed(previous.episode, entry.episode) } : entry)
}

// A public profile links to Recent Anime and Recent Manga. Only a status in that
// feed is evidence. A title missing from these recent updates says nothing.
const recent = (xml: string, user: string, book: boolean): Entries | undefined => {
  if (xml.length > 256_000 || /<!DOCTYPE|<!ENTITY/i.test(xml)) return
  const doc = new DOMParser().parseFromString(xml, 'application/xml')
  const channel = doc.querySelector('rss > channel')
  if (!channel || doc.documentElement.localName !== 'rss' || doc.querySelector('parsererror')) return
  const profile = channel.querySelector(':scope > link')?.textContent?.trim().toLowerCase()
  if (profile !== `${MAL_ORIGIN}/${book ? 'mangalist' : 'profile'}/${user.toLowerCase()}`) return
  const entries: Entries = new Map()
  for (const item of channel.querySelectorAll(':scope > item')) {
    const link = item.querySelector('link')?.textContent?.trim()
    const match = link && /^https:\/\/myanimelist\.net\/(anime|manga)\/([1-9]\d*)(?:\/[^?#\s]*)?$/.exec(link)
    if (!match || match[1] !== (book ? 'manga' : 'anime') || !number(Number(match[2]))) continue
    const text = item.querySelector('description')?.textContent?.trim() ?? ''
    const status = /^(Watching|Reading|Completed) - (\d+) of (\d+|\?) (episodes?|chapters?)$/.exec(text)
    if (!status || status[4]!.startsWith('chapter') !== book) continue
    if (status[1] !== 'Completed' && status[1] !== (book ? 'Reading' : 'Watching')) continue
    const key = `${book ? 'malmanga' : 'mal'}:${match[2]}`
    const completed = status[1] === 'Completed'
    const episode = book ? undefined : episodeOf(Number(status[2]), Number(status[3]), completed)
    if (episode) episode.mal = key
    record(entries, key, { status: completed ? 'finished' : 'current', episode })
  }
  return entries
}

const readList = async (profile: Profile, section: Section, direct: Read, signal: AbortSignal, limited: Set<Service>, relay?: Read) => {
  const entries: Entries = new Map()
  const { user, service } = profile
  const book = section === 'manga'
  const mal = book ? 'malmanga' : 'mal'
  const options = { credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error', cache: 'no-store', signal } as const
  if (service === 'mal') {
    if (!relay || limited.has(service)) return
    const url = `${MAL_ORIGIN}/rss.php?type=${book ? 'rm' : 'rw'}&u=${user}&_=${Date.now()}`
    const response = await relay(url, options)
    if (response.status !== 200 || !/^(?:application\/(?:rss\+)?xml|text\/xml)(?:;|$)/i.test(response.headers.get('content-type') ?? '')) {
      if (response.status === 429 || response.status === 202) limited.add(service)
      await response.body?.cancel()
      return
    }
    return recent(await response.text(), user, book)
  }
  for (let page = 1; ; page++) {
    signal.throwIfAborted()
    if (limited.has(service)) return
    const response = service === 'anilist'
      ? await direct('https://graphql.anilist.co', {
        ...options, method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: query(book), variables: { name: user, type: book ? 'MANGA' : 'ANIME', chunk: page } }),
      })
      : await direct(`${TRAKT_API}/users/${user}/watched/${section}?page=${page}&limit=100`, { ...options, headers: TRAKT_HEADERS })
    if (!response.ok || response.status === 202) {
      if (response.status === 429 || response.status === 202) limited.add(service)
      await response.body?.cancel()
      return
    }
    const body = await response.json()
    if (service === 'anilist') {
      const list = body?.data?.MediaListCollection
      if (body?.errors?.length || !Array.isArray(list?.lists)) return
      const size = entries.size
      for (const group of list.lists) for (const row of group.entries ?? []) {
        if (!number(row?.mediaId) || row.private || !['CURRENT', 'COMPLETED', 'REPEATING'].includes(row.status)) continue
        const key = `anilist:${row.mediaId}`
        const alias = number(row.media?.idMal) ? `${mal}:${row.media.idMal}` : undefined
        const episode = book ? undefined : episodeOf(row.progress, row.media?.episodes, row.status === 'COMPLETED')
        if (episode) {
          episode.anilist = key
          if (alias) episode.mal = alias
        }
        const entry: Entry = { status: row.status === 'CURRENT' ? 'current' : 'finished', episode }
        record(entries, key, entry)
        if (alias) record(entries, alias, entry)
      }
      if (!list.hasNextChunk || size === entries.size) break
    } else {
      if (!Array.isArray(body)) return
      const size = entries.size
      for (const row of body) {
        if (!number(row?.plays)) continue
        if (section === 'movies') {
          const ids = row.movie?.ids
          if (number(ids?.tmdb)) entries.set(`tmdb:movie-${ids.tmdb}`, { status: 'finished' })
          if (/^tt\d+$/.test(ids?.imdb)) entries.set(`omdb:${ids.imdb}`, { status: 'finished' })
        } else {
          const ids = row.show?.ids
          if (number(ids?.tmdb)) entries.set(`series:tmdb:${ids.tmdb}`, { status: 'series' })
          if (ids?.slug && /^[a-z\d-]+$/.test(ids.slug)) entries.set(`trakt:${ids.slug}`, { status: 'series' })
        }
      }
      const pages = Number(response.headers.get('x-pagination-page-count'))
      if (!pages || page >= pages || size === entries.size) break
    }
  }
  return entries
}

const handles = (uri: string, medium: Medium) => {
  try {
    const identity = identify(uri, undefined, medium)
    return identity.kind === 'catalogue' ? [...identity.ids, ...identity.keys]
      : identity.kind === 'keys' ? [...identity.keys] : []
  } catch {
    return []
  }
}

// A merged page must agree with the run named by the entry. Never widen the title lookup.
const sameRun = (uri: string, at: Episode, catalog?: CatalogLookup) => {
  const page = identify(uri, catalog, 'VIDEO')
  const first = at.anilist ?? at.mal
  if (page.kind !== 'catalogue' || !first) return false
  const anchor = identify(first, catalog, 'VIDEO')
  if (anchor.kind !== 'catalogue') return false
  return page.ids.every(id => {
    if (at.anilist && id.startsWith('anilist:')) return id === at.anilist
    if (at.mal && id.startsWith('mal:')) return id === at.mal
    return anchor.ids.includes(id)
  })
}

type Hits = Map<string, FriendMatch>
const merge = (hits: Hits, friend: FriendMatch) => {
  const hit = hits.get(friend.name)
  if (!hit) {
    hits.set(friend.name, { ...friend, sources: [...friend.sources] })
    return
  }
  if (hit.status === 'series') hit.episode = friend.episode
  else if (friend.status !== 'series') hit.episode = agreed(hit.episode, friend.episode)
  if (friend.status === 'finished' || hit.status === 'series') hit.status = friend.status
  for (const source of friend.sources) if (!hit.sources.includes(source)) hit.sources.push(source)
}

/**
 * Read public lists once for a collection of cards. A revoked grant, changed roster or account
 * must abort this scope before another read. No tracker login is sent.
 */
export const readFriendLists = async (
  people: readonly FriendProfileLinks[], sections: readonly Section[],
  { direct, relay, signal }: { direct: Read, relay?: Read, signal: AbortSignal },
) => {
  const disabled = readDisabledSources()
  const index = new Map<string, Hits>()
  let hasProgress = false
  const key = (medium: Medium, id: string) => `${medium}/${id}`
  const add = (person: FriendProfileLinks, medium: Medium, id: string, entry: Entry, source: Service) => {
    if (entry.episode) hasProgress = true
    const at = key(medium, id)
    const hits = index.get(at) ?? new Map<string, FriendMatch>()
    merge(hits, { name: person.name, displayName: person.displayName, ...entry, sources: [source] })
    index.set(at, hits)
  }
  const jobs = new Map<string, { profile: Profile, section: Section, viewers: FriendProfileLinks[] }>()
  for (const person of people) {
    for (const link of person.links) {
      const profile = trackerProfile(link)
      if (!profile || disabled.includes(profile.service)) continue
      for (const section of profile.sections) {
        if (!sections.includes(section)) continue
        const id = `${profile.service}/${profile.user.toLowerCase()}/${section}`
        const job = jobs.get(id) ?? { profile, section, viewers: [] }
        if (!job.viewers.includes(person)) job.viewers.push(person)
        jobs.set(id, job)
      }
    }
  }
  const queue = jobs.values()
  const limited = new Set<Service>()
  const read = async () => {
    for (const { profile, section, viewers } of queue) {
      if (signal.aborted) return
      const lifetime = AbortSignal.any([signal, AbortSignal.timeout(15_000)])
      const result = await readList(profile, section, direct, lifetime, limited, relay).catch(() => undefined)
      if (!result || lifetime.aborted) continue
      for (const viewer of viewers) for (const [id, entry] of result) {
        add(viewer, section === 'manga' ? 'BOOK' : 'VIDEO', id, entry, profile.service)
      }
    }
  }
  await Promise.all([read(), read()])
  jobs.clear()
  const catalog = hasProgress && !signal.aborted && !disabled.includes('offline') ? await loadCatalog() : undefined
  if (signal.aborted) index.clear()
  else signal.addEventListener('abort', () => index.clear(), { once: true })

  return (uri: string, medium: Medium): FriendMatch[] => {
    const found = new Map<string, FriendMatch>()
    const ids = handles(uri, medium)
    for (const id of ids) {
      const season = /^tmdb:(\d+)-s\d+$/.exec(id)
      for (const alias of season ? [id, `series:tmdb:${season[1]}`] : [id]) {
        for (const hit of index.get(key(medium, alias))?.values() ?? []) merge(found, hit)
      }
    }
    // An AniList entry names its MyAnimeList counterpart even when the page only names one.
    for (const hit of found.values()) {
      const at = hit.episode
      if (!at) continue
      if (!sameRun(uri, at, catalog)) {
        hit.episode = undefined
        continue
      }
      for (const alias of [at.anilist, at.mal]) {
        if (!alias || ids.includes(alias)) continue
        const paired = index.get(key(medium, alias))?.get(hit.name)
        if (!agreed(at, paired?.episode)) hit.episode = undefined
      }
    }
    return [...found.values()].sort((a, b) => a.name.localeCompare(b.name))
  }
}
