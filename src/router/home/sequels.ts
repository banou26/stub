import type { FetchLike } from '../../worker/backoff'
import type { ListedWork } from './new-episodes'

import { CALENDAR_TRACKERS } from '../../tracking/account-trackers'
import { anilistTitles } from '../../sources/anilist/titles'
import { hasCoverImage } from '../../sources/cover'
import { handleUrisOf, isAggregatedUri, toAggregatedUri } from '../../utils/uri'
import { isWatching, MOST } from './new-episodes'

type Work = ListedWork & {
  answers: readonly {
    episodeCount?: number | null
    entry?: { mediaUri?: string | null, episodeCount?: number | null, progress?: number | null } | null
  }[]
}
type List = { state: string, tracker: { id: string, signedIn: boolean } }
type Run = { counts: Set<number>, progress: number }

/** A disconnected tracker has no list. Failure or silence from an enabled one is not an empty list. */
export const listsComplete = (lists: readonly List[], disabled: readonly string[]) =>
  ['stub', ...CALENDAR_TRACKERS].every(id => {
    const list = lists.find(item => item.tracker.id === id)
    // Only Simkl's catalogue switch also disconnects its tracking session (site-sessions.ts).
    // Wait for any stale entries to leave the subscription before using the remaining lists.
    if (id === 'simkl' && disabled.includes(id)) {
      return !list || (!list.tracker.signedIn && (list.state === 'NO_ID' || list.state === 'SIGNED_OUT'))
    }
    return (list?.state === 'LISTED' && list.tracker.signedIn)
      || (id !== 'stub' && list?.state === 'SIGNED_OUT' && !list.tracker.signedIn)
  })

const validId = (id: unknown): id is number => typeof id === 'number' && Number.isInteger(id) && id > 0 && id <= 2_147_483_647
const MAX_SEEDS = 50
const knownHandles = (uri: string) => (isAggregatedUri(uri) ? handleUrisOf(uri) : [uri]).filter(handle =>
  /^(anilist|mal):[1-9]\d*$/.test(handle) && validId(Number(handle.split(':')[1])))

// The joined video lists already map MyAnimeList through Stub's offline catalogue.
// Include the original answers too, even for dropped or planned titles and older entries outside this lookup.
export const sequelLookup = (rows: readonly Work[]) => {
  const listed = new Map<string, Run>()
  const recent = new Map<string, number>()
  for (const row of rows) {
    const handles = [...knownHandles(row.uri), ...row.answers.flatMap(({ entry }) => entry?.mediaUri ? knownHandles(entry.mediaUri) : [])]
    if (!handles.length) continue
    // A merged summary can hide a different episode count from another tracker.
    const counts = [row.episodeCount, row.summary.episodeCount,
      ...row.answers.flatMap(answer => [answer.episodeCount, answer.entry?.episodeCount])].filter(validId)
    const progress = Math.max(row.summary.progress ?? 0, ...row.answers.map(answer => answer.entry?.progress ?? 0))
    for (const handle of handles) {
      const run = listed.get(handle) ?? { counts: new Set<number>(), progress: 0 }
      for (const count of counts) run.counts.add(count)
      run.progress = Math.max(run.progress, progress)
      listed.set(handle, run)
    }
    if (!isWatching(row) && row.summary.status !== 'COMPLETED') continue
    const ids = new Set(handles.filter(handle => handle.startsWith('anilist:')))
    const candidates = ids.size ? ids : new Set(handles)
    // A mixed aggregate can hold unrelated seasons. Never guess which one the viewer watched.
    if (candidates.size !== 1) continue
    const [key] = candidates
    if (key) recent.set(key, Math.max(recent.get(key) ?? 0, Date.parse(row.summary.updatedAt ?? '') || 0))
  }
  const seeds = [...recent.keys()].sort((a, b) => recent.get(b)! - recent.get(a)! || a.localeCompare(b)).slice(0, MAX_SEEDS)
  return { listed, seeds }
}

// One request for the 50 most recent runs, including MAL-only entries the offline table couldn't map.
// Skip empty filters so a catalogue never interprets an empty list as a request for everything.
const QUERY = `query MissedSequels($ids: [Int], $mal: [Int], $byId: Boolean!, $byMal: Boolean!) {
  Page(perPage: ${MAX_SEEDS}) @include(if: $byId) { media(id_in: $ids, type: ANIME) { ...SequelParents } }
  mal: Page(perPage: ${MAX_SEEDS}) @include(if: $byMal) { media(idMal_in: $mal, type: ANIME) { ...SequelParents } }
}
fragment SequelParents on Media {
  id idMal episodes
  relations {
    edges {
      relationType(version: 2)
      node {
        id idMal type format status isAdult episodes
        title { english romaji native }
        coverImage { extraLarge large }
        studios(isMain: true) { nodes { name } }
      }
    }
  }
}`

type Sequel = {
  id: number, idMal?: number | null, type?: string, format?: string, status?: string, isAdult?: boolean, episodes?: number
  title?: { english?: string | null, romaji?: string | null, native?: string | null } | null
  coverImage?: { extraLarge?: string | null, large?: string | null } | null
  studios?: { nodes?: ({ name?: string } | null)[] | null } | null
}
type Parent = {
  id: number, idMal?: number | null, episodes?: number | null
  relations?: { edges?: ({ relationType?: string, node?: Sequel | null } | null)[] | null } | null
}
type Page = { media?: (Parent | null)[] | null }

const handlesOf = ({ id, idMal }: Parent | Sequel) =>
  [`anilist:${id}` as const, ...validId(idMal) ? [`mal:${idMal}` as const] : []]

const card = (node: Sequel) => {
  if (node.type !== 'ANIME' || node.isAdult !== false || !validId(node.id)
    || (node.status !== 'FINISHED' && node.status !== 'RELEASING')) return
  const covers = [node.coverImage?.extraLarge, node.coverImage?.large]
    .filter((url): url is string => typeof url === 'string' && url.startsWith('https://') && hasCoverImage(url))
  const titles = anilistTitles(node.title).filter(item => typeof item.title === 'string' && item.title.trim())
  if (!covers.length || !titles.length) return
  const handles = handlesOf(node)
  const uri = toAggregatedUri(handles)
  const names = node.studios?.nodes
  return {
    handles,
    media: {
      _id: uri, uri, titles, covers: [...new Set(covers)].map(url => ({ url })),
      studios: Array.isArray(names) ? names.flatMap(item => typeof item?.name === 'string' ? [item.name] : []) : [],
      type: node.format, episodeCount: validId(node.episodes) ? node.episodes : undefined,
      trailers: [], shortDescriptions: [],
    },
  }
}

export const askSequels = async (seeds: readonly string[], fetch: FetchLike, signal: AbortSignal) => {
  if (!seeds.length) return []
  // Keep the viewer's activity order local. The catalogue only needs the numbers.
  const numbers = (prefix: string) => seeds.filter(key => key.startsWith(prefix)).map(key => Number(key.slice(prefix.length))).sort((a, b) => a - b)
  const ids = numbers('anilist:')
  const mal = numbers('mal:')
  const response = await fetch('https://graphql.anilist.co/', {
    method: 'POST', credentials: 'omit', referrerPolicy: 'no-referrer', signal,
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ query: QUERY, variables: { ids, mal, byId: !!ids.length, byMal: !!mal.length } }),
  })
  if (!response.ok) return []
  const { data } = await response.json() as { data?: { Page?: Page | null, mal?: Page | null } | null }
  const parents = new Map<string, Parent>()
  const watched = new Set(seeds)
  for (const page of [data?.Page, data?.mal]) {
    if (!Array.isArray(page?.media)) continue
    for (const parent of page.media) {
      if (!parent || !validId(parent.id)) continue
      const handles = handlesOf(parent)
      const key = handles.find(handle => seeds.includes(handle))
      if (!key) continue
      parents.set(key, parent)
      for (const handle of handles) watched.add(handle)
    }
  }
  return seeds.flatMap(key => {
    const source = parents.get(key)
    const edges = source?.relations?.edges
    if (!source || !Array.isArray(edges)) return []
    const parent = { handles: handlesOf(source), episodes: source.episodes }
    return edges.flatMap(edge => {
      if (edge?.relationType !== 'SEQUEL' || !edge.node) return []
      const item = card(edge.node)
      return item && !item.handles.some(handle => watched.has(handle)) ? [{ ...item, parent }] : []
    })
  })
}

/** A write on any tracker can remove a suggestion without changing the shows we asked about. */
export const unlistedSequels = (cards: Awaited<ReturnType<typeof askSequels>>, listed: ReadonlyMap<string, Run>) => {
  const seen = new Set(listed.keys())
  return cards.flatMap(({ handles, media, parent }) => {
    // Corrector Yui has 52 episodes on MyAnimeList but two seasons of 26 on AniList.
    // A longer entry can already include the proposed sequel. Check both IDs locally.
    const count = parent.episodes
    if (validId(count) && parent.handles.some(handle => {
      const run = listed.get(handle)
      return run && (run.progress > count || [...run.counts].some(total => total !== count))
    })) return []
    const skip = handles.some(handle => seen.has(handle))
    for (const handle of handles) seen.add(handle)
    return skip ? [] : [{ media }]
  }).slice(0, MOST)
}
