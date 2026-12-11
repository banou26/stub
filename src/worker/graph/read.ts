/**
 * THE READ PATH of section 6, behind `?store=graph`.
 *
 * Every export here is a LOOKUP: it reads JSON that `plugin:aggregate` and `plugin:containment`
 * materialized, and writes nothing. No id is minted, no alias is written, nothing is unioned, and
 * the fuzzy title pass does not run inside a page read any more: that is `plugin:title`, woken by
 * the scheduler.
 *
 * WHY THIS FILE EXISTS AT ALL, rather than living in `../resolvers/media/index.ts`. That module
 * reaches urql and, through it, a CommonJS `require('react')` no alias intercepts, so it cannot be
 * imported under vitest (`vitest.config.ts` records the measurement). Nothing here imports a resolver
 * or `../extractor.ts`, so every rule below is pinned by `tests/unit/worker/graph/read.test.ts`
 * against a real engine. The resolvers become thin switches on the read store.
 *
 * WHAT IT PROMISES.
 * - A page is at most two statements, an episode list exactly one, and a detail view five: a member
 *   resolve, a `published` scan, a `Cluster` id lookup, an `Alias` lookup, then the view. A live one
 *   costs a sixth for its member uris. Those figures are asserted rather than claimed
 *   (`read.test.ts`, "the statement budget"); the two-segment resolve below is the one caller that
 *   can exceed them, and no route reaches it. `placeholdersOf` is off that budget: it feeds the ask
 *   of 7.1 step 3, not the draw, and a page that never asks anything still costs what is stated.
 * - A statement never runs with an empty `UNWIND` list, which dies at runtime on this engine rather
 *   than returning nothing (the engine facts of 2026-09-12).
 * - Nothing it returns has been merged, filtered or sorted: `applyMediaFilters`, `searchRelevance`
 *   and `applyMediaSorts` are the caller's, unchanged, and run over the cards this hands back.
 */
import type { Media as SourceMedia } from '../../generated/schema/types.generated'
import type { AggregatedEpisode, AggregatedMedia, ClusterCard, MemberRow } from './plugins/fields'
import type { Media, Origin } from '../store/types'

import {
  isAggregatedUri, isRoutableUri, isUri, fromAggregatedUri, toAggregatedUri,
  type AggregatedUri, type Uri,
} from '../../utils/uri'
import { siteAllows } from '../../site'
import { listen } from '../store/events'
import { normalizeToStoreMedia } from '../store/normalize'
import { inTurn } from './engine'
import { foldContributions } from './ingest'
import { mediumOf } from './plugins/origins'
import { aggregateFields } from './plugins/fields'
import { graphReady } from './schema'

/**
 * The two MATERIALIZED reads, memoized until the graph next moves.
 *
 * `Cluster.media` and `Cluster.episodes` are columns a pass WRITES, so between two commits every read
 * of one is the same bytes. Nothing here was re-reading them because the data changed: a page's
 * subscriptions re-render many times while the sources answer, and each render asked again. Measured
 * on a Mushoku Tensei modal, 2026-09-13: `episodesOf` 63 calls returning 6 rows for 1.7 s, and
 * `viewOfCluster` 52 calls for 0.7 s, which is 2.4 s of the ~9.5 s the engine burned for that page.
 *
 * The cost was not the rows, it was the CALL: about 6 round trips into the LadybugDB worker at ~0.7
 * ms each, plus the wasm to JS marshalling, whatever the statement returned. THAT ENGINE IS GONE
 * since 2026-09-14 and the store is in this worker, so a call costs microseconds and the cache no
 * longer saves seconds. It is kept because the second reason it existed is unchanged: 63 identical
 * calls are 63 identical answers, and re-deriving them re-renders subscribers that had nothing new to
 * show.
 *
 * CLEARED WHOLESALE ON ANY CHANGE, never per cluster, and that is what makes it safe to reason about:
 * there is no rule here about which clusters a commit touched, so there is no rule to get wrong.
 *
 * ALL THREE EVENTS, and `view:changed` is the one that matters most. The INGEST emits `graph:changed`
 * and `row:changed`; a plugin PASS emits neither, it emits `view:changed` (`scheduler.ts`), and a
 * pass is precisely what rewrites `Cluster.media` and `Cluster.episodes`. Listening to the first two
 * alone leaves the cache holding the view from before the pass forever, so the modal stops updating
 * while the sources are still answering, which is the exact failure this cache exists to speed up.
 * The unit suite caught that before it shipped; `clearReadCache` is how a test that seeds the graph
 * directly, emitting nothing, starts from a known state.
 */
const materialized = new Map<string, unknown>()
let materializedLive = false

/** Drop everything memoized. For a test that writes to the graph directly and emits nothing. */
export const clearReadCache = (): void => { materialized.clear() }

const rememberMaterialized = <T>(key: string, value: T): T => {
  // subscribed LAZILY, on the first read rather than at module scope: importing this file must not
  // attach a listener in a test that never touches the store (the header's own rule about imports)
  if (!materializedLive) {
    materializedLive = true
    listen('graph:changed', () => materialized.clear())
    listen('row:changed', () => materialized.clear())
    listen('view:changed', () => materialized.clear())
  }
  materialized.set(key, value)
  return value
}

/**
 * Which store answers `mediaPage`, `media`, `Media.episodes` and `ctx.findAggregatedMedia`.
 *
 * SEPARATE FROM `?graph`, and that is the point of having two flags. `?graph` warms the engine and
 * runs the tee and the pass beside the old store, which is what the shadow of step 2 needs; this one
 * switches what the app actually READS. With it on `legacy` the graph can be fully warm and nothing a
 * user sees has moved, which is what makes the switch reversible in one query parameter.
 */
export type ReadStore = 'graph' | 'legacy'

let store: ReadStore = 'legacy'

/** Which store the reads are on. `legacy` until something switches it, `?graph` on or off. */
export const readStore = (): ReadStore => store

/**
 * Switch the reads. The caller owns turning the ENGINE on: `?store=graph` implies `?graph`, and the
 * one place that implication lives is `../yoga.ts`, so a test can move the flag without booting one.
 */
export const setReadStore = (next: ReadStore): void => { store = next }

/** One row of the page statements: the cluster, whether a listing draws it, and what it draws. */
type PageRow = {
  id: string
  hidden: boolean
  hiddenBy: string[]
  card: ClusterCard | null
}

/** The cluster a resolve landed on, before its view is read. */
type ResolvedCluster = {
  id: string
  scope: string
  preferredRun: string | null
}

const parse = <T>(value: unknown): T | null => {
  if (typeof value !== 'string' || !value) return null
  try {
    return JSON.parse(value) as T
  } catch {
    // a column the writer could not have written: report it once and answer nothing, since throwing
    // here takes a whole page down for one corrupt row
    console.error(new Error(`graph read: a cluster column is not JSON: ${value.slice(0, 80)}`))
    return null
  }
}

// An empty `STRING[]` reads back as NULL on this engine, so every list column is normalized on the
// way out rather than at each use.
const stringsOf = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string') : []

const pageRowOf = (row: Record<string, unknown>): PageRow => ({
  id: String(row.id),
  hidden: row.hidden === true,
  hiddenBy: stringsOf(row.hiddenBy),
  card: parse<ClusterCard>(row.card),
})

// The two statements that select `id` and `card` alone: `pageRowOf` over those would manufacture a
// `hidden` and a `hiddenBy` out of columns nobody asked for, which is a type claiming more than the
// row carries.
const cardsOf = (rows: readonly Record<string, unknown>[]): ClusterCard[] =>
  rows.map(row => parse<ClusterCard>(row.card)).filter((card): card is ClusterCard => card !== null)

// `NOT c.hidden` is NULL for a row whose `hidden` was never written, and a NULL `WHERE` drops the
// row, so such a cluster would be in NEITHER bucket: not drawn by this and not hidden behind
// anything either, simply absent from every listing with no error anywhere. `schema.ts` says the
// column is written false explicitly, and 0 of 330 clusters carried a NULL over 3,000 recorded rows
// (2026-09-12), so this is the one line standing between the read and a plugin's habit.
const NOT_HIDDEN = 'coalesce(c.hidden, false) = false'

/**
 * The uris statement 1 of 6.2 asks about: an aggregated address is every member it names, and a bare
 * uri is itself.
 *
 * The address is a LIST OF SOURCES TO ASK and never a statement about how they relate (3.3), so a
 * uri in it that the graph relates to nothing simply matches no cluster here.
 */
export const addressUris = (uri: string): string[] => {
  if (isAggregatedUri(uri)) return fromAggregatedUri(uri as AggregatedUri)?.handleUris ?? []
  return uri ? [uri] : []
}

/**
 * The clusters a listing draws (6.1), as their materialized cards.
 *
 * With no uris the seed is EVERY visible cluster, and that whole-store case is load bearing rather
 * than a convenience: a page only re-reads on an event, and a second subscription over a warm store
 * fires none, so answering nothing here leaves the page empty forever (measured on the search page,
 * 2026-09-06). With uris it is their clusters plus the runs a hidden one hides behind, which is what
 * keeps a query only unogs or JustWatch answered from drawing nothing at all.
 *
 * A cluster with no card is a cluster no member of which is owned ("a placeholder cluster is never a
 * card"), and it is absent from both cases rather than drawn empty.
 */
export const pageClusters = async (uris?: readonly string[]): Promise<ClusterCard[]> => {
  const { query } = await graphReady()
  if (!uris) {
    const rows = await query(
      `MATCH (c:Cluster) WHERE ${NOT_HIDDEN} RETURN c.id AS id, c.card AS card`
    )
    return cardsOf(rows)
  }
  if (!uris.length) return []

  const seeds = (await query(
    `UNWIND $uris AS u
     MATCH (m:Media {uri: u})-[:MEMBER_OF]->(c:Cluster)
     RETURN DISTINCT c.id AS id, c.hidden AS hidden, c.hiddenBy AS hiddenBy, c.card AS card`,
    { uris: [...uris] }
  )).map(pageRowOf)

  return withHiddenRuns(seeds, query)
}

/**
 * The visible cards of a seed set, plus the runs its hidden rows hide behind.
 *
 * The second hop drops ids already in hand, so a run that is both a seed and a `hiddenBy` target is
 * read once and drawn once.
 */
const withHiddenRuns = async (
  seeds: readonly PageRow[],
  query: (cypher: string, params?: Record<string, unknown>) => Promise<Record<string, unknown>[]>
): Promise<ClusterCard[]> => {
  const drawn = new Map<string, ClusterCard>()
  const wanted = new Set<string>()
  for (const row of seeds) {
    if (!row.hidden && row.card) drawn.set(row.id, row.card)
    if (row.hidden) for (const id of row.hiddenBy) wanted.add(id)
  }
  for (const id of drawn.keys()) wanted.delete(id)
  if (wanted.size) {
    const rows = await query(
      `UNWIND $ids AS hid MATCH (c:Cluster {id: hid}) WHERE ${NOT_HIDDEN} RETURN c.id AS id, c.card AS card`,
      { ids: [...wanted].sort() }
    )
    for (const card of cardsOf(rows)) drawn.set(card._id, card)
  }
  return [...drawn.values()]
}

/**
 * A listing that keeps its page as a map keyed on cluster id, re-read one cluster at a time (6.1).
 *
 * `read` is the whole seed, `apply` is what a `view:changed` costs: the named clusters only, never
 * the store. THE REMOVAL RULE is the half that is easy to miss. A named cluster that comes back
 * hidden, cardless or absent is DELETED from the map, because from the outside it is otherwise
 * indistinguishable from one that did not change and would sit on the page forever.
 *
 * Admitting a cluster the page never asked for is the mirror mistake, so a named cluster enters the
 * map only when the page is the whole store, or when the map already holds it, or when it holds one
 * of the uris the fan-out has answered.
 *
 * Each read is a turn of its own (`inTurn`), so a page only ever reads a pass's fixed point.
 */
export const createPageReader = () => {
  const cards = new Map<string, ClusterCard>()

  const admits = (card: ClusterCard, uris: readonly string[]): boolean =>
    !uris.length || cards.has(card._id) || card.members.some(member => uris.includes(member))

  return {
    /** The seed read, which replaces the map. */
    read: (uris: readonly string[]): Promise<ClusterCard[]> => inTurn(async () => {
      cards.clear()
      for (const card of await pageClusters(uris.length ? uris : undefined)) cards.set(card._id, card)
      return [...cards.values()]
    }),
    /** One `view:changed` applied: the named clusters re-read, the removal rule run over them. */
    apply: async (ids: readonly string[], uris: readonly string[]): Promise<ClusterCard[]> => {
      if (!ids.length) return [...cards.values()]
      return inTurn(async () => {
        const { query } = await graphReady()
        const rows = (await query(
          `UNWIND $ids AS i MATCH (c:Cluster {id: i})
           RETURN c.id AS id, c.hidden AS hidden, c.hiddenBy AS hiddenBy, c.card AS card`,
          { ids: [...ids] }
        )).map(pageRowOf)

        const seen = new Set(rows.map(row => row.id))
        // absent: retired into another cluster, or never existed. Either way it is not on the page.
        for (const id of ids) if (!seen.has(id)) cards.delete(id)

        // WHICH HIDDEN ROWS ARE THIS PAGE'S, read before the removal loop takes them out of the map.
        // A row the page was drawing, or one whose members meet the uris this fan-out answered: the
        // two ways the seed read would have returned it. An event names every cluster that MOVED,
        // store-wide, so any other hidden row is a fold somewhere else entirely, and following its
        // `hiddenBy` would put a card on this page that no state justifies and that nothing will ever
        // name again.
        const displaced = rows.filter(row =>
          row.hidden && (cards.has(row.id) || (row.card !== null && admits(row.card, uris))))

        for (const row of rows) {
          if (row.hidden || !row.card) cards.delete(row.id)
          else if (admits(row.card, uris)) cards.set(row.id, row.card)
        }
        // a row that JUST became hidden takes its run's place, so the run is drawn here exactly as the
        // seed read draws it. Every card this hop answers is the `hiddenBy` target of a displaced row,
        // so `displaced` IS the admission test and there is nothing left for a second one to say.
        const runs = await withHiddenRuns(displaced, query)
        for (const card of runs) cards.set(card._id, card)

        // THE NAMES CAN PREDATE THE PASS this read waited for, whose event has not named what it moved
        // yet. Membership is a partition at a fixed point, so a card this read did not touch that holds
        // a member of one it did is stale, and drawing it would draw that member twice.
        const fresh = [...rows.flatMap(row => row.card ?? []), ...runs]
        const freshIds = new Set(fresh.map(card => card._id))
        const held = new Set(fresh.flatMap(card => card.members))
        for (const [id, card] of cards) {
          if (!freshIds.has(id) && card.members.some(member => held.has(member))) cards.delete(id)
        }
        return [...cards.values()]
      })
    },
    /** The page as it stands, for a caller that wants it without a read. */
    cards: (): ClusterCard[] => [...cards.values()],
  }
}

const resolveColumns = (mediumRank = '0') =>
  `RETURN DISTINCT c.id AS id, c.scope AS scope, c.preferredRun AS preferredRun, c.key AS key,
          ${mediumRank} AS mediumRank,
          CASE WHEN c.scope = 'RUN' THEN 0 ELSE 1 END AS scopeRank,
          CASE WHEN c.hidden THEN 1 ELSE 0 END AS hiddenRank
   ORDER BY mediumRank, scopeRank, hiddenRank, key
   LIMIT 1`

const RESOLVE_COLUMNS = resolveColumns()

const clusterOf = (row: Record<string, unknown> | undefined): ResolvedCluster | undefined =>
  row === undefined
    ? undefined
    : {
      id: String(row.id),
      scope: String(row.scope ?? 'RUN'),
      preferredRun: typeof row.preferredRun === 'string' && row.preferredRun ? row.preferredRun : null,
    }

/**
 * Statement 1 of 6.2, and only on its empty answer statement 1a.
 *
 * MEMBERSHIP RANKS ABOVE PUBLICATION, by construction rather than by a score: a uri once published
 * under one cluster's id and now a member of its own would otherwise open the other cluster's page
 * (`mal:51535`, 8.6). `published` is append-only, so the scan below is the ONLY way a departed member
 * still resolves, and it is taken on the fallthrough and never level with membership.
 *
 * A VISIBLE CLUSTER RANKS BEFORE A HIDDEN ONE, then the lowest key as it stands now. Right after a
 * split that is the fragment that kept the id, since it kept the old key, but a fragment that later
 * takes in a lower uri takes the old address with it. When the lowest is a hidden row, the address
 * opens the visible rest instead.
 *
 * A VIDEO CLUSTER RANKS BEFORE A BOOK ONE, above all of that. Every address handed out before books was a video's, and
 * one naming a manga's AniList id beside a film's ids (a video source's mistake, welded until AniList answers MANGA)
 * keeps opening the film, where the lowest key would open the book. A book's own address names book ids alone.
 */
const resolveByUris = async (uris: readonly string[]): Promise<ResolvedCluster | undefined> => {
  if (!uris.length) return undefined
  const { query } = await graphReady()
  const [member] = await query(
    `UNWIND $uris AS u MATCH (m:Media {uri: u})-[:MEMBER_OF]->(c:Cluster)
     OPTIONAL MATCH (p:MediaProfile {uri: m.uri})
     ${resolveColumns(`CASE WHEN p.medium = 'BOOK' THEN 1 ELSE 0 END`)}`,
    { uris: [...uris] }
  )
  if (member) return clusterOf(member)
  const [published] = await query(
    `UNWIND $uris AS u MATCH (c:Cluster) WHERE u IN c.published ${RESOLVE_COLUMNS}`,
    { uris: [...uris] }
  )
  return clusterOf(published)
}

/** Statement 1b: a cluster id, current, then retired. */
const resolveById = async (id: string): Promise<ResolvedCluster | undefined> => {
  const { query } = await graphReady()
  const [current] = await query(
    'MATCH (c:Cluster {id: $id}) RETURN c.id AS id, c.scope AS scope, c.preferredRun AS preferredRun',
    { id }
  )
  if (current) return clusterOf(current)
  const [aliased] = await query(
    `MATCH (x:Alias {id: $id}) MATCH (c:Cluster {id: x.clusterId})
     RETURN c.id AS id, c.scope AS scope, c.preferredRun AS preferredRun`,
    { id }
  )
  return clusterOf(aliased)
}

/**
 * Whether one cluster holds any uri of an address, which is what the fallthrough of 6.2 asks.
 *
 * The ADDRESS and not the raw string: a second segment is spelled `ag:(...)` as often as it is
 * spelled bare, and matching the whole aggregated string against `Media.uri` matches nothing, so the
 * fallthrough below would fire unconditionally and discard the first segment.
 */
const holds = async (id: string, uris: readonly string[]): Promise<boolean> => {
  if (!uris.length) return false
  const { query } = await graphReady()
  const rows = await query(
    'UNWIND $uris AS u MATCH (m:Media {uri: u})-[:MEMBER_OF]->(c:Cluster {id: $id}) RETURN c.id AS id',
    { id, uris: [...uris] }
  )
  return rows.length > 0
}

/**
 * A detail view (6.2): resolve, then one lookup.
 *
 * `uri` is the decoded route uri, an aggregated address, or a cluster id, current or retired.
 *
 * `member` IS THE ONE ARGUMENT NOTHING PASSES YET, and it is here rather than later on purpose. It is
 * a member uri as the second segment of `/media/:uri/:mediaUri`, which no route reads: the second
 * segment `Route.MEDIA` reads is the work's name, which never holds a ':', so every caller today
 * passes one argument. 6.2 states the rule it implements ("a
 * resolve by `_id`, or through `published`, that lands on a cluster not holding the member the route
 * names falls through to resolving that member uri"), and the reason to keep it is that the rule is
 * about an address a client may ALREADY hold: a bookmark on a retired `_id` is exactly what statement
 * 1b answers, and the day the route is wired the fallthrough has to exist or a stale first segment
 * silently wins over the row the user asked for. When the first resolves to a cluster that does NOT
 * hold it, the member is resolved on its own instead.
 *
 * A CONTAINER with a `preferredRun` follows to that run, which is "a show page follows to its
 * attached run, earliest first". A REQUESTED URI IS NEVER HIDDEN: the hide rule only ranks the
 * clusters an address reaches (`resolveByUris`) and never drops one.
 *
 * Returns undefined when no cluster resolves, which is what keeps the modal on its loading state
 * rather than on a null while the sources are still answering.
 */
export const resolveMedia = async (uri: string, member?: string): Promise<AggregatedMedia | undefined> => {
  const resolved = await resolveCluster(uri, member)
  return resolved && viewOfResolved(resolved)
}

const resolveCluster = async (uri: string, member?: string): Promise<ResolvedCluster | undefined> => {
  const memberUris = member ? addressUris(member) : []
  // statement 1 then 1a over the address's members, then 1b over the same string read as a cluster
  // id: a value that is neither matches nothing in either, at the cost of two key lookups
  let resolved = await resolveByUris(addressUris(uri))
  if (!resolved && uri) resolved = await resolveById(uri)
  if (!resolved) resolved = await resolveByUris(memberUris)
  if (!resolved) return undefined

  if (memberUris.length && !(await holds(resolved.id, memberUris))) {
    const fallthrough = await resolveByUris(memberUris)
    if (fallthrough) resolved = fallthrough
  }

  return resolved
}

const isFollowed = (resolved: ResolvedCluster): resolved is ResolvedCluster & { preferredRun: string } =>
  resolved.scope === 'CONTAINER' && Boolean(resolved.preferredRun)

const kept = (view: AggregatedMedia | undefined): view is AggregatedMedia =>
  view !== undefined && siteAllows((view.categories ?? []) as string[])

/** The earliest run of a show the site keeps, in `preferredRunOf`'s order: by earliest start day, then by key. */
const earliestKeptRun = async (show: string): Promise<AggregatedMedia | undefined> => {
  const { query } = await graphReady()
  const runs = await query(
    `MATCH (p:MediaProfile)-[:PROFILE_OF]->(:Media)-[:MEMBER_OF]->(run:Cluster {scope: 'RUN'})
       -[:ATTACHED_TO]->(:Cluster {id: $show})
     RETURN run.id AS id, run.key AS key, min(p.startDay) AS day
     ORDER BY day, key`,
    { show }
  )
  for (const { id } of runs) {
    const view = await viewOfCluster(String(id))
    if (kept(view)) return view
  }
  return undefined
}

/**
 * The view of a resolved cluster: a show's run when it has one, else the cluster's own.
 *
 * A run the site does not keep (a film a source files under a show, on the series site) gives way to the next one it
 * does, then to the show's own view: `siteMedia` answers nothing for that run, so following it would leave the page and
 * the sources waiting on it with no answer at all.
 */
const viewOfResolved = async (resolved: ResolvedCluster): Promise<AggregatedMedia | undefined> => {
  if (!isFollowed(resolved)) return viewOfCluster(resolved.id)
  const run = await viewOfCluster(resolved.preferredRun)
  return kept(run) ? run : await earliestKeptRun(resolved.id) ?? viewOfCluster(resolved.id)
}

/**
 * The address of the show `uri` opens when the page is drawn as that show's `preferredRun`, empty on any other page.
 *
 * A page drawn as the run names none of its show's members, so a source that found only the show once the run had
 * attached is in no address the page reads. JustWatch lands that way when its search reads the show before the run
 * attaches: its season, which Netflix's claim hangs on, then takes an ask by its own id (8 of 29 searches for Squid
 * Game drew no Netflix, 2026-10-31).
 */
export const followedShowAddress = async (uri: string): Promise<string> => {
  const resolved = await resolveCluster(uri)
  if (!resolved || !isFollowed(resolved)) return ''
  return String((await viewOfCluster(resolved.id))?.uri ?? '')
}

/**
 * The cluster of a member that says it IS one of `uris` (a `SAME_AS` claim, never an `address` echo), for an address
 * no cluster holds. A catalogue id the offline source names stays a placeholder with no scope until that catalogue's
 * own source describes it (its claims are `seed`), so a link naming only catalogue ids (`ag:(anilist:20)`) resolved to
 * nothing while the offline record was the only answer: no payload in 9 s with every request refused (2026-10-25).
 * The reader's alone, as `provisionalView` is, and taken only after `resolveMedia` found nothing and the provisional
 * view drew no title.
 */
const resolveByClaims = async (uris: readonly string[]): Promise<ResolvedCluster | undefined> => {
  if (!uris.length) return undefined
  const { query } = await graphReady()
  const [claimed] = await query(
    `UNWIND $uris AS u MATCH (c:Cluster)<-[:MEMBER_OF]-(:Media)-[k:CLAIMS]->(:Media {uri: u})
     WHERE k.kind = 'SAME_AS' AND k.provenance <> 'address' ${RESOLVE_COLUMNS}`,
    { uris: [...uris] }
  )
  return clusterOf(claimed)
}

/** Statement 2: the materialized view of one cluster, with the page `kind` of 6.5 beside it. */
const viewOfCluster = async (id: string): Promise<AggregatedMedia | undefined> => {
  const cacheKey = `view#${id}`
  if (materialized.has(cacheKey)) return materialized.get(cacheKey) as AggregatedMedia | undefined
  const { query } = await graphReady()
  const [row] = await query('MATCH (c:Cluster {id: $id}) RETURN c.media AS media, c.kind AS kind', { id })
  if (!row) return rememberMaterialized(cacheKey, undefined)
  const media = parse<AggregatedMedia>(row.media)
  if (!media) return rememberMaterialized(cacheKey, undefined)
  // `kind` is the CLUSTER's column, not the view's: `plugin:containment` computes `FOLD` and
  // `aggregateFields` is not handed it, so the JSON carries the scope standing in for it. Reading it
  // from the same row costs no second statement and is what makes a folded season draw its own page.
  return rememberMaterialized(
    cacheKey,
    typeof row.kind === 'string' && row.kind ? { ...media, kind: row.kind } : media
  )
}

/**
 * The view of a row that EXISTS but that no pass has clustered yet: one member, drawn immediately.
 *
 * WHY THE MODAL NEEDS IT. Opening a relation from another modal navigates to a uri whose `Media` row
 * the ingest already wrote, from the parent's own answer, so its title and cover are in the store
 * before the click. But `resolveMedia` answers off `Cluster.media`, a column `plugin:aggregate`
 * writes, and `plugin:aggregate` skips a row whose effective scope is neither RUN nor CONTAINER
 * (`aggregate.ts`, `readSubjects`), which a freshly named relation's row usually is. So the modal had
 * nothing to draw until a pass ran.
 *
 * Measured on a cold media page, 2026-09-14, clicking the first relation: the `Media` row was present
 * 58 ms after the click and the modal drew at 940 to 1,835 ms, against 90 ms on `?store=legacy`. The
 * old store had no such gap for a structural reason rather than a clever one: its union-find made
 * every uri a claim named resolvable at once, so a relation was a cluster of one from the moment it
 * was mentioned.
 *
 * IT IS PROVISIONAL AND IT IS NOT CACHED. `viewOfCluster` memoizes on a cluster id because a
 * materialized column cannot move between writes; this has no cluster and its whole point is to be
 * replaced by the real one, so it is recomputed per read and never enters `materialized`.
 *
 * `_id` IS THE MEMBER URI, which is deliberate and is the same spelling a handle node already uses
 * (see `episodesOf`, which answers `[]` for one). It matches no `Cluster.id`, so nothing downstream
 * can mistake it for a cluster: the episode list is empty until the real cluster lands, which is what
 * it would have drawn anyway.
 *
 * ONLY `createMediaReader` USES IT, never `resolveMedia`. The seven `waitForMedia` callers block on
 * `resolveMedia` through `findAggregatedMediaForContext`, and a source waiting for a cluster must not
 * be released by a row that is not one yet.
 */
/**
 * A JSON column as a record, tolerating a value the store already handed back DECODED.
 *
 * `parse` above refuses a non string, which is right for `Cluster.media` (always TEXT) and wrong
 * here: `Media.raw` reads back as an object, so `parse` answered null and the provisional view came
 * out with no titles at all. Same shape as `plugins/aggregate.ts` `parseRecord`, which is the reader
 * this one has to agree with.
 */
const record = (value: unknown): Record<string, unknown> => {
  if (value !== null && typeof value === 'object' && !Array.isArray(value)) return value as Record<string, unknown>
  if (typeof value !== 'string' || !value) return {}
  try {
    const parsed = JSON.parse(value) as unknown
    return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {}
  } catch {
    return {}
  }
}

const provisionalView = async (uri: string): Promise<AggregatedMedia | undefined> => {
  const uris = addressUris(uri)
  if (!uris.length) return undefined
  const { query } = await graphReady()
  // an empty `UNWIND` list dies at runtime on this engine, which the guard above is what prevents
  const rows = await query(
    `UNWIND $uris AS u
     MATCH (m:Media {uri: u})
     RETURN m.uri AS uri, m.origin AS origin, m.id AS id, m.owned AS owned, m.score AS score,
       m.raw AS raw, m.fieldSeq AS fieldSeq
     ORDER BY uri`,
    { uris }
  )

  if (!rows.length) return undefined

  // THE ROW IS USUALLY EMPTY, which is the whole case this path exists for: a relation's `Media` row
  // is created because a claim named it, and `raw` stays `{}` until a source describes it. What the
  // parent DID say about it is on the edge, as `CLAIMS.node` and `RELATED.node`, "the claimer's
  // DESCRIPTION of the target" (2.2). Falling back to it is 6.3's own placeholder rule, which already
  // takes a placeholder's `url` from "the best claimer's `node.url`"; this takes the rest of the row
  // the same way, and the best claimer is the latest answer to have said anything.
  const described = new Map<string, Record<string, unknown>>()
  for (const table of ['CLAIMS', 'RELATED']) {
    const edges = await query(
      `UNWIND $uris AS u
       MATCH (a:Media)-[c:${table}]->(b:Media {uri: u})
       RETURN u AS uri, c.node AS node, c.answerSeq AS answerSeq
       ORDER BY uri, answerSeq`,
      { uris }
    )
    for (const edge of edges) {
      const node = record(edge.node)
      if (!Object.keys(node).length) continue
      // ORDER BY answerSeq ascending, so the last write per uri is the latest description
      described.set(String(edge.uri), node)
    }
  }

  const members: MemberRow[] = rows.map(row => ({
    uri: String(row.uri),
    origin: String(row.origin ?? ''),
    id: String(row.id ?? ''),
    // OWNED IS FORCED TRUE when the row itself is empty and a claimer described it, and nothing else
    // in this function matters more. `aggregateFields` reads fields off OWNED members only, so a
    // placeholder (`owned` false, which is what a row nobody has answered about is) produces a view
    // with no title, no cover and no description: exactly the blank modal this path exists to avoid.
    // It is safe here and only here, because this view is never written to the store and never
    // reaches a plugin: it is one read, replaced by the real cluster on the next pass.
    owned: row.owned === true || described.has(String(row.uri)),
    score: typeof row.score === 'number' ? row.score : null,
    raw: Object.keys(record(row.raw)).length ? record(row.raw) : described.get(String(row.uri)) ?? {},
    fieldSeq: Object.fromEntries(
      Object.entries(record(row.fieldSeq))
        .map(([key, value]) => [key, typeof value === 'number' ? value : Number(value)])
        .filter(([, value]) => Number.isFinite(value as number))
    ) as Record<string, number>,
  }))
  const found = members.map(member => member.uri)
  // the profile carries the effective scope, and a row this path draws often has none yet: RUN is the
  // reading that costs least when it is wrong, since a CONTAINER drawn as a run shows its own page
  // rather than following a `preferredRun` that does not exist yet either
  const [profile] = await query(
    `UNWIND $uris AS u MATCH (p:MediaProfile)-[:PROFILE_OF]->(m:Media {uri: u})
     RETURN p.scope AS scope ORDER BY u`,
    { uris: found }
  )
  const scope = profile?.scope === 'CONTAINER' ? 'CONTAINER' : 'RUN'

  return aggregateFields({
    cluster: {
      id: found[0]!,
      aggUri: toAggregatedUri(found as Uri[]),
      scope,
      runLength: null,
      runLengthTier: null,
      runLengthWitnesses: 0,
      runLengthFrom: [],
      anomalies: [],
    },
    members,
    related: [],
    relations: [],
    locationOrigin: typeof location === 'undefined' ? '' : location.origin,
  })
}

/**
 * A live detail view: the read, and the test for whether one `view:changed` concerns it (6.6).
 *
 * Two states, and the first is the one a wake on cluster ids alone would miss. Before a cluster
 * exists for the requested uri there is no id to wake on, so the subscription wakes on its REQUESTED
 * URIS until one resolves. After that it wakes on its cluster id, or on any member uri, which is how
 * a retirement reaches it: the surviving cluster's event names members the retired one held.
 *
 * `member` is the second segment of the route `resolveMedia` documents, and nothing passes it yet.
 */
export const createMediaReader = (uri: string, member?: string) => {
  const requested = new Set([...addressUris(uri), ...(member ? addressUris(member) : [])])
  let clusterId: string | undefined
  let wakeUris = new Set(requested)

  return {
    read: async (): Promise<AggregatedMedia | undefined> => {
      const settle = async (media: AggregatedMedia) => {
        clusterId = media._id
        wakeUris = new Set([...requested, ...await memberUrisOf([media._id])])
        return media
      }
      const media = await resolveMedia(uri, member)
      if (media) return settle(media)
      // NO CLUSTER YET, so draw the row itself rather than nothing (`provisionalView`). `clusterId`
      // and `wakeUris` are deliberately NOT touched: the reader stays waking on its requested uris,
      // which is what the real cluster's `view:changed` names, so the provisional view is replaced on
      // the very next pass rather than becoming the state this reader settles in.
      const provisional = await provisionalView(uri)
      // a parent's description of a relation outranks the offline record claiming it, so the claim is followed only
      // for a row nothing has titled
      if ((provisional?.titles as unknown[] | undefined)?.length) return provisional
      const claimed = await resolveByClaims(addressUris(uri))
      const view = claimed && await viewOfResolved(claimed)
      return view ? settle(view) : provisional
    },
    // The middle clause is the one an id-shaped address needs: 6.2 lets the route uri BE a cluster
    // id, `clusterId` is only set by a successful read, and a read only runs on a wake, so a reader
    // addressed by an id that has no cluster yet would compare its id against `detail.uris` alone
    // and wait forever on the event that names exactly it.
    wakes: (detail: { clusters: readonly string[], uris: readonly string[] }): boolean =>
      (clusterId !== undefined && detail.clusters.includes(clusterId)) ||
      detail.clusters.some(named => requested.has(named)) ||
      detail.uris.some(named => wakeUris.has(named)),
    /** The cluster this reader last resolved to, for a caller that logs or keys on it. */
    clusterId: (): string | undefined => clusterId,
  }
}

/**
 * The episode list of one cluster (6.4): ONE lookup of the materialized row, never a walk from a
 * media uri, so it can never be handed a container's flat list of every season at once.
 *
 * A parent that is not a cluster answers `[]` rather than erroring, which is what a handle node is:
 * its `_id` is the member's own uri and matches no `Cluster.id`.
 *
 * ROWS WITH NO NUMBER ARE DROPPED, which is parity with today (`media/index.ts` filters
 * `episodeNumber == null`) and NOT what `Cluster.episodes` holds: a special gets its own slot and is
 * listed last. Listing specials is a visible change nobody has priced, since the modal and the watch
 * page both sort on the number and have never drawn a row without one, so it is decision 7 for the
 * owner and this read stays at parity until it is made. A book's unit is kept, special or not: it never
 * carries an episode number, and only a book's chapter list, which places its specials itself, draws it.
 */
export const episodesOf = async (clusterId: string): Promise<AggregatedEpisode[]> => {
  if (!clusterId) return []
  const cacheKey = `episodes#${clusterId}`
  if (materialized.has(cacheKey)) return materialized.get(cacheKey) as AggregatedEpisode[]
  const { query } = await graphReady()
  const [row] = await query('MATCH (c:Cluster {id: $id}) RETURN c.episodes AS episodes', { id: clusterId })
  if (!row) return rememberMaterialized(cacheKey, [])
  const episodes = parse<AggregatedEpisode[]>(row.episodes)
  if (!Array.isArray(episodes)) return rememberMaterialized(cacheKey, [])
  return rememberMaterialized(
    cacheKey,
    episodes.filter(episode => (episode.episodeNumber !== null && episode.episodeNumber !== undefined) || episode.unit)
  )
}

/**
 * One uri a member's claim NAMED and no source has described (4.3), or an `address` claim named outside
 * the cluster, with the provenance of the claim that named it.
 *
 * `provenance` is carried rather than filtered on, which is the whole of 3.3 as the ask sees it: an
 * `address` claim asserts nothing and never enters the closure, so its target can stay outside the
 * cluster forever, and it still names a source to ask. A caller that wants to tell an echo of the
 * address bar from a source's own statement reads this column; a caller that only wants the origins
 * ignores it.
 */
export type Placeholder = {
  uri: string
  origin: string
  provenance: string
}

/**
 * The cluster's placeholders and `address` pointers, verbatim from 7.1 step 3.
 *
 * WHAT THIS IS FOR, and why the aggregated view cannot answer it. A placeholder is a `Media` row with
 * `owned: false`: a uri a claim named that no source has described. It is not a member and it carries
 * no field, so it appears in NEITHER the cluster's members nor its `handles`, which is exactly why a
 * read that walked those asked nobody about it. That is self-reinforcing, because the origin is never
 * asked, so its row never arrives, so it never becomes a member: measured 2026-09-12 on
 * `ag:(anilist:108465)`, where `kitsu:42323` was answered once on the old store and 0 times on the
 * graph path, so the page drew four members against the old store's six.
 *
 * `owned = false` is read without a `coalesce`, because `Media.owned` is written by the ingest on both
 * of its branches (`ingest.ts`: `false` on the placeholder `MERGE`, `cast(r.owned AS BOOLEAN)` on the
 * owner's) and no plugin writes the `Media` table at all, so the column is never NULL.
 *
 * An `address` pointer is reported whether or not another answer described its target, as long as the
 * target is not a member here (STUB-391): IMDb's search row for Casablanca (1942) is owned and is its
 * own cluster, so JustWatch's film (1943-01-23) naming it was never re-asked, and the title page opened
 * from search never asked IMDb with its address.
 *
 * One uri may come back more than once, once per provenance a claim gave it, which is what the
 * spec's `RETURN DISTINCT` over three columns says. The order is this function's, not the engine's,
 * since row order inside a tie is not stable between two passes in one process.
 */
export const placeholdersOf = async (clusterId: string): Promise<Placeholder[]> => {
  if (!clusterId) return []
  const { query } = await graphReady()
  const rows = await query(
    `MATCH (c:Cluster {id: $id})<-[:MEMBER_OF]-(:Media)-[cl:CLAIMS]->(t:Media)
     WHERE t.owned = false OR (cl.provenance = 'address' AND NOT EXISTS { MATCH (t)-[:MEMBER_OF]->(c) })
     RETURN DISTINCT t.uri AS uri, t.origin AS origin, cl.provenance AS provenance`,
    { id: clusterId }
  )
  return rows
    .map(row => ({
      uri: String(row.uri),
      origin: String(row.origin ?? ''),
      provenance: String(row.provenance ?? ''),
    }))
    .sort((a, b) => a.uri.localeCompare(b.uri) || a.provenance.localeCompare(b.provenance))
}

/**
 * The address 7.1 step 3 re-asks with: the cluster's members BESIDE the placeholders they name.
 *
 * Here rather than in the resolver because it is the one thing a caller cannot build from the view:
 * the view holds members, and a placeholder is by definition not one. A source recognises itself by
 * finding its own handle in the uri it is handed (`extractAggregatedUriOrigin`), so an address of the
 * placeholders alone would ask a source addressable by two origins with only one of them, and an
 * address of the members alone is the defect this exists to close.
 *
 * A uri a claim named is only proven to PARSE, so anything that could not survive a route segment is
 * dropped: inside `ag:(...)` a comma or a bracket splits the list and addresses a page that is not
 * this one. Empty when the cluster names no placeholder, which is what tells the caller to ask
 * nothing rather than to ask about the members again.
 */
export const askAddressOf = async (clusterId: string, mediaUri: string): Promise<string> => {
  const placeholders = await placeholdersOf(clusterId)
  if (!placeholders.length) return ''
  const named = [...addressUris(mediaUri), ...placeholders.map(placeholder => placeholder.uri)]
  // `isRoutableUri` goes FIRST because `isUri` THROWS on a comma in the id rather than answering
  // false, and this list is the one place a uri nobody validated arrives
  const uris = [...new Set(named.filter(uri => isRoutableUri(uri) && isUri(uri)))] as Uri[]
  return uris.length ? toAggregatedUri(uris) : ''
}

/** What the similar consumer (`../similar-consumer.ts`) reads of a page: see `similarRows`. */
export type SimilarRows = {
  /** The rows the page's address reaches. */
  rows: Media[]
  /** The rows sources' own sameness claims join to `uri`, an address's echoes left out, `uri` included. */
  claimed: (uri: string) => Promise<Media[]>
  /** The shows sources' own claims hang `rows` off, an address's echoes left out. */
  claimedShows: (rows: readonly Media[]) => Media[]
  /** Every show `rows` hang off, each with the shows a sameness claim joins it to. */
  containers: (rows: readonly Media[]) => Media[]
  /** The titles of the episodes `rows` hold: the rows in turn, each one's episodes by number, a number's titles together. */
  episodeTitles: (rows: readonly Media[]) => string[]
}

type Claim = { from: string, to: string, kind: string, provenance: string, claimer: string, node: Record<string, unknown>, seq: number }

const SIMILAR_HOPS = 20

// The fields that name a row rather than describe it: a uri these alone describe is no row.
const IDENTITY_FIELDS = new Set(['uri', 'origin', 'id', 'scope'])
const describes = (media: Media): boolean =>
  Object.entries(media).some(([field, value]) => !IDENTITY_FIELDS.has(field) && value != null && !(Array.isArray(value) && !value.length))

const textOf = (value: unknown): string => typeof value === 'string' ? value : ''

const startOf = (rows: readonly Media[]): number => Math.min(...rows.map(media => {
  const time = media.startDate ? Date.parse(media.startDate) : NaN
  return Number.isNaN(time) ? Infinity : time
}))
const keyOf = (rows: readonly Media[]): string => rows.map(media => media.uri).sort()[0] ?? ''

/**
 * The rows the page at `address` reaches, as a store that joins every sameness claim holds them, read off the source
 * tables alone (`Media`, `CLAIMS`, `HAS_EPISODE`, `Episode`). An address's echoes join rows here where the cluster the
 * page draws refuses them, so the consumer asks about the shows it always asked about, and its `agreeingRows` keeps out
 * the rows whose titles disagree.
 *
 * - A uri is a row once something describes it beyond its identity: its owner's answer, or the node another source's
 *   claim carries, never the consumer's own `ask` node and never a book's description.
 * - Its fields fold those descriptions in answer order, and its scope is CONTAINER for an IMDb id or once one of them
 *   says so.
 * - A `SAME_AS` claim of any provenance joins two runs, or two shows, and any claim between a run and a show hangs the
 *   run off the show. `INCLUDES` and the consumer's own `PART_OF` join nothing, nor does a claim whose node is a book or
 *   whose own answer is one.
 * - The rows start at the first uri of the address that is a run; an address of shows alone reads their earliest
 *   attached run, then the one with the lowest uri.
 *
 * No pass writes those tables (`plugins/runner.ts` `AUDITED`), so this needs no turn and never meets a pass's half
 * state. Every walk stops at `SIMILAR_HOPS` and says so.
 */
export const similarRows = async (address: string): Promise<SimilarRows> => {
  const { query } = await graphReady()
  const known = new Map<string, { media?: Media, since: number, book?: boolean, claims: Claim[] }>()

  // A row, and the answer that first described it: an answer's own row, then the nodes it names. That is the order the
  // older store took rows in, which `runEvidence` keeps for rows whose scores tie.
  const rowOf = (uri: string, owner: Record<string, unknown> | undefined, named: readonly Claim[], first: unknown) => {
    if (!owner) return { since: Infinity }
    const origin = textOf(owner.origin)
    const id = textOf(owner.id)
    const video = (description: Record<string, unknown>) => mediumOf(origin, description.type) === 'VIDEO'
    const shaped = (description: Record<string, unknown>) => normalizeToStoreMedia({ ...description, uri, origin, id } as SourceMedia)
    const raw = record(owner.raw)
    const fieldSeq = record(owner.fieldSeq)
    const owned = owner.owned === true && video(raw)
    const nodes = named.filter(claim => claim.provenance !== 'ask' && video(claim.node))
    // the owner's fields each at the answer that wrote it, so a claim node of a later answer folds over the ones before
    const descriptions = [
      ...owned ? Object.entries(raw).map(([field, value]) => ({ seq: Number(fieldSeq[field] ?? 0), value: { [field]: value } })) : [],
      ...nodes.map(claim => ({ seq: claim.seq, value: claim.node })),
    ]
    const stamped = descriptions.some(({ value }) => value.scope === 'CONTAINER')
    const media: Media = { ...shaped(foldContributions(descriptions, undefined, {})), scope: stamped || origin === 'imdb' ? 'CONTAINER' : 'RUN' }
    if (!stamped && !describes(media)) return { since: Infinity }
    const described = nodes.filter(claim => claim.node.scope === 'CONTAINER' || describes(shaped(claim.node)))
    return { media, since: Math.min(owned ? Number(first ?? Infinity) : Infinity, ...described.map(claim => claim.seq + 0.5)), book: owner.owned === true && !owned }
  }

  const load = async (uris: readonly string[]): Promise<void> => {
    const wanted = [...new Set(uris)].filter(uri => !known.has(uri))
    if (!wanted.length) return
    const params = { uris: wanted }
    const owners = await query(
      'UNWIND $uris AS u MATCH (m:Media {uri: u}) RETURN m.uri AS uri, m.origin AS origin, m.id AS id, m.owned AS owned, m.raw AS raw, m.fieldSeq AS fieldSeq',
      params
    )
    const columns = 'a.uri AS from, b.uri AS to, k.kind AS kind, k.provenance AS provenance, k.claimer AS claimer, k.node AS node, k.answerSeq AS seq'
    const claimOf = (row: Record<string, unknown>): Claim => ({
      from: textOf(row.from), to: textOf(row.to), kind: textOf(row.kind), provenance: textOf(row.provenance), claimer: textOf(row.claimer),
      node: record(row.node), seq: Number(row.seq),
    })
    const out = (await query(`UNWIND $uris AS u MATCH (a:Media {uri: u})-[k:CLAIMS]->(b:Media) RETURN ${columns}`, params)).map(claimOf)
    const into = (await query(`UNWIND $uris AS u MATCH (a:Media)-[k:CLAIMS]->(b:Media {uri: u}) RETURN ${columns}`, params)).map(claimOf)
    const firsts = await query('UNWIND $uris AS u MATCH (a:Answer)-[:ABOUT]->(m:Media {uri: u}) RETURN u AS uri, min(a.seq) AS seq', params)
    for (const uri of wanted) {
      const named = into.filter(claim => claim.to === uri)
      known.set(uri, {
        ...rowOf(uri, owners.find(owner => owner.uri === uri), named, firsts.find(first => first.uri === uri)?.seq),
        claims: [...out.filter(claim => claim.from === uri), ...named],
      })
    }
  }

  // the row `claim` joins `uri` to, if it joins anything
  const across = (uri: string, claim: Claim): Media | undefined => {
    if (claim.kind === 'INCLUDES' || (claim.kind === 'PART_OF' && claim.provenance === 'ask')) return undefined
    const from = known.get(claim.from)
    const to = known.get(claim.to)?.media
    // a book owner's claim made in its own answer, even where another source's description makes a row of the book's uri
    const ownBook = from?.book && claim.claimer === from.media?.origin
    if (!to || !from?.media || ownBook || mediumOf(to.origin, claim.node.type) === 'BOOK') return undefined
    return claim.from === uri ? to : from.media
  }

  const walk = async (start: readonly Media[], joins: (claim: Claim, here: Media, there: Media) => boolean): Promise<Media[]> => {
    const found = new Map(start.map(media => [media.uri, media]))
    let frontier = [...start]
    for (let hop = 0; frontier.length; hop++) {
      if (hop === SIMILAR_HOPS) {
        console.warn(`similarRows: a walk from ${address} stopped at ${SIMILAR_HOPS} hops`)
        break
      }
      await load(frontier.flatMap(here => known.get(here.uri)?.claims.flatMap(claim => [claim.from, claim.to]) ?? []))
      const next: Media[] = []
      for (const here of frontier) {
        for (const claim of known.get(here.uri)?.claims ?? []) {
          const there = across(here.uri, claim)
          if (!there || found.has(there.uri) || !joins(claim, here, there)) continue
          found.set(there.uri, there)
          next.push(there)
        }
      }
      frontier = next
    }
    return [...found.values()]
  }

  const component = (media: Media) => walk([media], (claim, here, there) => claim.kind === 'SAME_AS' && there.scope === here.scope)

  const showsOf = (rows: readonly Media[], own: boolean): Media[] => {
    const shows = new Map<string, Media>()
    for (const row of rows) {
      if (row.scope === 'CONTAINER') continue
      for (const claim of known.get(row.uri)?.claims ?? []) {
        const show = across(row.uri, claim)
        if (show?.scope === 'CONTAINER' && !(own && claim.provenance === 'address') && !shows.has(show.uri)) shows.set(show.uri, show)
      }
    }
    return [...shows.values()]
  }

  const earliestRun = async (shows: Media[]): Promise<Media[]> => {
    const runs: Media[][] = []
    for (const show of shows) {
      for (const claim of known.get(show.uri)?.claims ?? []) {
        const run = across(show.uri, claim)
        if (run?.scope === 'RUN' && !runs.some(members => members.includes(run))) runs.push(await component(run))
      }
    }
    return runs.sort((a, b) => startOf(a) - startOf(b) || (keyOf(a) < keyOf(b) ? -1 : 1))[0] ?? shows
  }

  const starts = addressUris(address)
  await load(starts)
  const named = starts.flatMap(uri => known.get(uri)?.media ?? [])
  const run = named.find(media => media.scope === 'RUN')
  const since = (media: Media) => known.get(media.uri)?.since ?? Infinity
  const rows = (run ? await component(run) : named[0] ? await earliestRun(await component(named[0])) : []).sort((a, b) => since(a) - since(b))

  const widened = new Map<string, Media[]>()
  for (const show of showsOf(rows, false)) {
    if (widened.has(show.uri)) continue
    const members = await component(show)
    for (const member of members) widened.set(member.uri, members)
  }
  const episodes = new Map<string, { number: number, titles: string[] }[]>()
  const listed = rows.length
    ? await query(
      'UNWIND $uris AS u MATCH (m:Media {uri: u})-[:HAS_EPISODE]->(e:Episode) RETURN u AS uri, e.episodeNumber AS number, e.titles AS titles',
      { uris: rows.map(media => media.uri) }
    )
    : []
  for (const { uri, number, titles } of listed) {
    const list = (Array.isArray(titles) ? titles : parse<unknown[]>(titles) ?? []) as { title: string }[]
    const episode = { number: typeof number === 'number' ? number : Infinity, titles: list.map(title => title.title) }
    episodes.set(textOf(uri), [...episodes.get(textOf(uri)) ?? [], episode])
  }

  return {
    rows,
    claimed: async uri => {
      const media = known.get(uri)?.media
      return media
        ? walk([media], (claim, here, there) => claim.kind === 'SAME_AS' && claim.provenance !== 'address' && here.scope === 'RUN' && there.scope === 'RUN')
        : []
    },
    claimedShows: kept => showsOf(kept, true),
    containers: kept => [...new Map(showsOf(kept, false).flatMap(show => widened.get(show.uri) ?? [show]).map(media => [media.uri, media])).values()],
    episodeTitles: kept => {
      // a number's titles together where it first appears, as the older store grouped them (`mergeByEpisodeNumber`)
      const byNumber = new Map<unknown, string[]>()
      for (const episode of kept.flatMap(media => (episodes.get(media.uri) ?? []).toSorted((a, b) => a.number - b.number))) {
        const key = Number.isInteger(episode.number) && episode.number > 0 ? episode.number : episode
        byNumber.set(key, [...byNumber.get(key) ?? [], ...episode.titles])
      }
      return [...byNumber.values()].flat()
    },
  }
}

/**
 * The `Origin` rows of `ids` that pass every filter, in the order of `ids`: an id asked twice answers twice, and one
 * with no row answers nothing. Empty in, empty out.
 *
 * NOT IN A TURN, unlike a page read. `Origin` is a source table that the ingest writes and no pass ever does
 * (`plugins/runner.ts` `AUDITED`), so a read during a pass sees no half state, and a turn would hold the source links
 * until the pass in flight ends.
 */
export const originsOf = async (ids: readonly string[], filters: readonly ('IS_API_ONLY' | 'IS_NOT_API_ONLY')[] = []): Promise<Origin[]> => {
  if (!ids.length) return []
  const { query } = await graphReady()
  const rows = await query('UNWIND $ids AS i MATCH (o:Origin {id: i}) RETURN o.id AS id, o.raw AS raw', { ids: [...new Set(ids)] })
  const byId = new Map(rows.map(row => [String(row.id), parse<Origin>(row.raw)]))
  return ids
    .flatMap(id => byId.get(id) ?? [])
    .filter(origin => filters.every(filter => filter === 'IS_API_ONLY' ? origin.isApiOnly : !origin.isApiOnly))
}

/** Every member uri of the named clusters, sorted and deduplicated. Empty in, empty out. */
export const memberUrisOf = async (clusterIds: readonly string[]): Promise<string[]> => {
  if (!clusterIds.length) return []
  const { query } = await graphReady()
  const rows = await query(
    'UNWIND $ids AS i MATCH (m:Media)-[:MEMBER_OF]->(c:Cluster {id: i}) RETURN m.uri AS uri',
    { ids: [...clusterIds] }
  )
  return [...new Set(rows.map(row => String(row.uri)))].sort()
}
