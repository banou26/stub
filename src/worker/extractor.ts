import type { Plugin, YogaInitialContext } from 'graphql-yoga'
import type { Exchange } from 'urql'

import type { Media, Resolvers, SimilarMediaInput } from '../generated/schema/types.generated'
import type { Origin as StoreOrigin } from './store/types'
import type { CatalogActionResult, CatalogItem, CatalogQueryContext, PluginSettingField, PluginValues, SourceAccount, SourceCheck, StubSource, SubtitleQueryContext, ViewerLanguages } from '../plugin-api'

import { useOnResolve } from '@envelop/on-resolve'
import { createSchema, createYoga } from 'graphql-yoga'
import { useResponseCache } from '@graphql-yoga/plugin-response-cache'
import { Client, fetchExchange, getOperationName } from 'urql'
import { getNamedType, GraphQLError } from 'graphql'
import { pipe, tap } from 'wonka'

import { attach } from '@fkn/lib/packages'

import { sourceList } from '../sources/list'
import { mediumOfCategories, siteLists } from '../site'
import { popularFilter } from '../sources/popular'
import { merge } from '../utils/merge'
import { defaultResolvers, providerTypeDefs } from './extractor-defaults'
import { askEntry, collectUris, joinWithFallback, leaveFanout, openFanout, rejoinFanout, type Fanout, type Settling } from './fanout'
import { askable, disabledOrigins, joinOpenFanouts } from './disabled-origins'
import { shouldAskOnOrigins, type Answerable } from '../sources/supported'
import { fetch, fetchWithBackoff } from './fetch'
import { listenIterator } from './store/events'
import {
  askAccount,
  askCheck,
  askPluginCatalogAction,
  askPluginCatalogItems,
  askPluginSubtitleContent,
  askPluginSubtitles,
  handValues,
  readCatalogActionResult,
  readCatalogItems,
  readPluginPayload,
  readPluginChapters,
  readPluginSettings,
  readPluginSources,
  readPluginSubtitles,
  tellCheckDone,
  type NormalizedPluginSubtitle,
  type RegisteredSource,
} from './plugin-sources'
import { recordAnswers } from './graph/answers'
import { resolveMedia } from './graph/read'
import { canBeContained, describeEvidence, hasEvidence, isRunAnswerFrom, printableToken, similarAskKey, type SimilarOutcome } from '../sources/similar'
import { CONTAINING_MEDIA_DOCUMENT, SIMILAR_MEDIA_DOCUMENT } from './similar-document'
import { heldViewerLanguages } from '../viewer-languages'
import { closeRoot, contextOf, descend, openRoot, readContext, stamp, type RequestContext, type RootOperation } from './request-context'

export type ExtractorServerContext = YogaInitialContext & {
  fetch: typeof fetch
  /** Whether the source declares only video categories. */
  videoOnly?: boolean
  findAggregatedMedia: (uri: string) => Promise<Media | undefined>
  listenForMediaChanges: (params: { uri: string }, options?: { abortSignal?: AbortSignal }) => AsyncGenerator<Media | undefined>
  /**
   * Ask ONE other origin which of its runs of a show is ours, by evidence about our run. See
   * `similarMediaFrom` below for what it costs and what it refuses.
   */
  similarMedia: (origin: string, input: SimilarMediaInput) => Promise<Media | undefined>
  /**
   * The language the viewer wants content in, a BCP 47 tag (src/i18n/languages.ts `contentLanguage`), for a source
   * that has a title or synopsis in it. Handed here rather than read, as scripts/offline-pick.ts runs extractors at
   * build time, which has no viewer.
   */
  language: string
}

export type ExtractorUserContext = {

}

const normalizeOrigin = (origin: { id: string; url?: string | null; name: string; icon?: string | null; color?: string | null; isApiOnly: boolean }): StoreOrigin => ({
  id: origin.id,
  url: origin.url ?? null,
  name: origin.name,
  icon: origin.icon ?? null,
  color: origin.color ?? null,
  isApiOnly: origin.isApiOnly,
})

const findAggregatedMediaForContext = async (uri: string) =>
  await resolveMedia(uri) as unknown as Media | undefined

const listenForMediaChangesForContext = async function* (
  params: { uri: string },
  options?: { abortSignal?: AbortSignal }
) {
  yield await findAggregatedMediaForContext(params.uri)

  // A view event follows publication of the merged row. Earlier ingest events would wake a source
  // before the new answer is visible to the same reader that the page uses.
  const iterator = listenIterator('view:changed', { abortSignal: options?.abortSignal })
  for await (const _ of iterator) {
    yield await findAggregatedMediaForContext(params.uri)
  }
}

export type ExtractorDefinition = {
  origin: string
  originUrl: string
  name: string
  icon?: string | null
  color?: string | null
  isApiOnly: boolean
  metadataOnly?: boolean
  /** A source that declares no categories may answer for either medium. */
  categories?: readonly string[]
  supportedUris?: readonly string[]
  /**
   * The country this source's answers are read in, for a source whose answers depend on one: the private source
   * store keeps an answer per country (src/preview/inbox.ts). Never the viewer's own, since pages write nothing there.
   */
  region?: () => string
  resolvers: Resolvers
}

/**
 * One origin, one show id, and evidence about OUR run; the answer is that origin's own run or nothing.
 *
 * A show link can appear on every season of the same series. Ask the provider which run
 * matches the evidence before linking it. A show id alone cannot distinguish the seasons.
 *
 * WHY EVIDENCE AND NOT A SEASON NUMBER. Season numbers do not agree across platforms: Netflix folds
 * two cours into one season, JustWatch numbers by its own list, anime metadata says "Season 2 Part 2".
 * An id minted by ordinal is a guess wearing a precise uri, and on 2026-09-05 two such guesses met in
 * `nf:80987039-3`. What establishes sameness is decided in `sources/similar.ts`, once, and every
 * answering source goes through it.
 *
 * THE SELECTION is `SIMILAR_MEDIA_DOCUMENT` in ./similar-document.ts, with what it selects and why.
 */

// A source may walk every season of a show to answer, which is one request per season on top of the
// seasons call, so this is generous. It is a backstop against a source that never yields, not a
// latency budget: the common answers, a hit and a refusal, both arrive on the first payload.
const SIMILAR_MEDIA_TIMEOUT_MS = 30_000

/**
 * Cycles are ALLOWED here, by decision: a source may call `similarMedia` from inside its own
 * `similarMedia` resolver, and nothing removes that capability. What is bounded is the part that
 * cannot make progress anyway.
 *
 * A repeat of a question already being answered is the only cycle this can see for certain, and
 * returning the in-flight promise to its own caller would deadlock it, so the nested ask is declined
 * with a warning and the OUTER call carries on. The ceiling is the blunt half: a mutual recursion
 * that varies its show id every hop is not a repeat, so nothing above would catch it, and this stops
 * it costing the worker rather than a log line.
 *
 * Neither is exact detection. That would need the call chain threaded through the request, and the
 * only honest places to put it are the public input or a module-level stack, which a browser worker
 * cannot keep straight across awaits (no AsyncLocalStorage). Worth revisiting if a real cycle ever
 * shows up in the warnings.
 */
const MAX_CONCURRENT_SIMILAR_MEDIA = 32

/**
 * And a per-caller share, because the ceiling above is global and a third-party source can spend it.
 *
 * A plugin may register a `similarMedia` resolver that simply never yields, and a slot is then held
 * for the full SIMILAR_MEDIA_TIMEOUT_MS. Enough of those pin the global ceiling, and the next
 * FIRST-PARTY ask is refused: the page looks exactly like a source that had no answer. A per-caller
 * share cannot stop a plugin wasting its own budget, which is fine, and does stop it spending
 * anybody else's.
 */
const MAX_SIMILAR_MEDIA_PER_CALLER = 8

/**
 * What a showId may look like, checked ONCE here rather than in each of the 23 sources.
 *
 * Every source interpolates ids straight into a url (`${CMS}/series/${id}/seasons`, `/tv/${showId}`,
 * `/series/${id}/extended`), which was safe for as long as an id could only have come out of an
 * upstream response. This endpoint is the first place an id is chosen by the CALLER, and a plugin is
 * a caller. `..` segments normalise and a `?` or `#` terminates the path, so an unchecked id steers
 * which path on that host gets fetched and what query it carries. The host cannot move, since the
 * prefix is absolute, and the method, headers and body are the source's own, so this is the whole of
 * the exposure and it closes here.
 *
 * The character set is the union of every id shape actually in use: Crunchyroll `G24H1N3MP`, Apple TV
 * `umc.cmc.1srk2goyh2q2zdxcx605w8vtx`, a Hulu uuid, a numeric TVmaze or TMDB id, and a trakt slug
 * like `mushoku-tensei-jobless-reincarnation`.
 */
const SAFE_SHOW_ID = /^[A-Za-z0-9._~-]{1,128}$/

const similarAsksInFlight = new Map<string, Promise<SimilarOutcome<Media>>>()
const asksByCaller = new Map<string, number>()

/** How one subscription to a source's `similarMedia` ended, before the answer is judged. */
type Delivered = { kind: 'media', media: Media } | { kind: 'null' } | { kind: 'error' } | { kind: 'timeout' }

const firstSimilarMedia = (
  extractor: ReturnType<typeof makeExtractor>,
  input: SimilarMediaInput,
  /** which question is being put: the two documents differ only in the field they select. */
  field: 'similarMedia' | 'containingMedia' = 'similarMedia'
): Promise<Delivered> =>
  new Promise(resolve => {
    let settled = false
    let subscription: { unsubscribe: () => void } | undefined
    const finish = (delivered: Delivered) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      // the callback can fire before `subscribe` has returned, so unsubscribing is deferred a tick
      queueMicrotask(() => { try { subscription?.unsubscribe() } catch { /* already gone */ } })
      resolve(delivered)
    }
    const timer = setTimeout(() => finish({ kind: 'timeout' }), SIMILAR_MEDIA_TIMEOUT_MS)
    try {
      subscription =
        extractor.client
          .subscription(field === 'containingMedia' ? CONTAINING_MEDIA_DOCUMENT : SIMILAR_MEDIA_DOCUMENT, { input })
          .subscribe(result => {
            if (result.error) return finish({ kind: 'error' })
            // any DELIVERED payload settles this, including an explicit null. A source that cannot
            // answer yields null once and ends, and waiting out the timeout for that would turn the
            // ordinary refusal into the slowest path in the system.
            if (!result.data) return
            const media = (result.data as Record<string, Media | null | undefined>)[field]
            finish(media ? { kind: 'media', media } : { kind: 'null' })
          })
    } catch (error) {
      console.error(new Error(`Extractor ${extractor.name} failed to answer ${field}`, { cause: error }))
      finish({ kind: 'error' })
    }
  })

/**
 * Whether a source answers `similarMedia` at all. Read off the DEFINITION's resolvers, never the
 * merged schema, so the yield-null default in `makeExtractor` counts as "not implemented" and a
 * caller can skip the subscription round trip that would only ever answer null.
 */
export const implementsSimilarMedia = (origin: string): boolean =>
  askable(extractors).some(entry =>
    entry.extractor.origin === origin
    && Boolean((entry.extractor.resolvers.Subscription as { similarMedia?: unknown } | undefined)?.similarMedia))

/**
 * Whether a source answers `containingMedia`, read the same way and for a sharper reason: the second
 * question costs a second walk of the same show, and a source that cannot answer it must not be made
 * to walk anything at all. Four of the five sources answering `similarMedia` implement nothing here
 * and are never asked.
 */
export const implementsContainingMedia = (origin: string): boolean =>
  askable(extractors).some(entry =>
    entry.extractor.origin === origin
    && Boolean((entry.extractor.resolvers.Subscription as { containingMedia?: unknown } | undefined)?.containingMedia))

/**
 * The SECOND question, put only where the first came to nothing: "does one of your seasons HOLD this
 * run" (4.4).
 *
 * It is a separate subscription because it is a separate field, and it is asked AFTER the first rather
 * than beside it because the two answers are mutually exclusive and the first is the one worth having:
 * a run that has a season needs no container, and a source that answered one must not be walked twice.
 * Undefined means "nothing to say here", so the caller keeps the refusal the first question earned; a
 * timeout or an error is a DECLINE, because it never reached the source and the pair is not settled.
 *
 * A source that does not implement the field is never subscribed to at all, which is what keeps this
 * free for the four `similarMedia` answerers that do not ship it.
 */
const containingOutcome = async (
  extractor: ReturnType<typeof makeExtractor>,
  origin: string,
  input: SimilarMediaInput,
  caller: string
): Promise<SimilarOutcome<Media> | undefined> => {
  const { showId } = input
  if (!implementsContainingMedia(origin)) return undefined
  // THE SECOND WALK IS THE COST, so the evidence is read before it is paid rather than after. Every
  // containment axis is a comparison against our own length, so a run with no count is inside nothing
  // and the source would walk the whole show again only to say so (`canBeContained`,
  // sources/similar.ts). Undefined and never a decline: the first question's refusal is the outcome,
  // and a decline would have the consumer re-ask the whole pair on the next read.
  if (!canBeContained(input)) {
    console.warn(`containingMedia: not asked ${origin} ${showId} for '${caller}' (${describeEvidence(input)} carries no count to be longer than)`)
    return undefined
  }
  console.warn(`containingMedia: asked ${origin} ${showId} by '${caller}' with ${describeEvidence(input)}`)
  const delivered = await firstSimilarMedia(extractor, input, 'containingMedia')
  if (delivered.kind === 'media') {
    // the SHOW is not a container answer either: the bare title is already what the run hangs under,
    // it asserts nothing about where the run is, and a `PART_OF` onto it would claim a fact nobody
    // measured. Only a season of that show can hold a run.
    if (!isRunAnswerFrom(origin, showId, delivered.media)) {
      console.warn(`containingMedia: refused ${origin} ${showId} to '${caller}' (not-a-run ${delivered.media.uri} scope ${delivered.media.scope ?? 'RUN'})`)
      return { outcome: 'refused', reason: 'not-a-run' }
    }
    console.warn(`containingMedia: containing ${delivered.media.uri} to '${caller}' for ${origin} ${showId} (${delivered.media.episodeCount ?? '-'} episodes)`)
    return { outcome: 'containing', media: delivered.media }
  }
  if (delivered.kind === 'timeout') {
    console.warn(`containingMedia: declined ${origin} ${showId} to '${caller}' (timeout ${SIMILAR_MEDIA_TIMEOUT_MS}ms)`)
    return { outcome: 'declined', reason: 'timeout' }
  }
  if (delivered.kind === 'error') {
    console.warn(`containingMedia: declined ${origin} ${showId} to '${caller}' (error)`)
    return { outcome: 'declined', reason: 'error' }
  }
  console.warn(`containingMedia: refused ${origin} ${showId} to '${caller}' (null)`)
  return undefined
}

/**
 * The ask, bound to the origin doing the asking so a budget can be attributed to it, answering with
 * an outcome and never an error: `declined` never reached the source (no evidence, a showId that is
 * not an id, an origin that does not implement the field, a ceiling, a timeout, an error) and may be
 * retried; `refused` did reach it (null, or an answer that is not a RUN of the asked origin) and is
 * final for that evidence; `answered` carries the run.
 *
 * THE DEDUPE KEY IS THE QUESTION, NORMALISED, by `similarAskKey` in sources/similar.ts: the day, the
 * count, the ordinals the titles agree on, whether any names a part, and the real episode titles.
 * Two asks agreeing on all of it are one question and share one answer; two differing only in their
 * episode titles are two runs of one year (the only evidence Rule 2 has to tell them apart) and a
 * join there would hand the second run the first run's season.
 *
 * Every branch says what it did on one `similarMedia: ` line, for EVERY caller: the funnel is the one
 * place that sees them all, and scripts/check-similar-media.mjs reads these lines off the deployed
 * worker's console.
 */
export const similarOutcomeFrom = (caller: string) =>
  async (origin: string, input: SimilarMediaInput): Promise<SimilarOutcome<Media>> => {
    if (!origin || !input?.showId || !hasEvidence(input)) {
      console.warn(`similarMedia: declined ${printableToken(origin)} ${printableToken(input?.showId)} to '${caller}' (no-evidence)`)
      return { outcome: 'declined', reason: 'no-evidence' }
    }
    // one hop deeper, carrying the caller's origin, so the answering source can see the chain it is
    // part of. A caller that passed no context of its own descends from nothing and the callee reads
    // a miss, which is counted rather than guessed at.
    const parent = readContext(input)
    if (parent) input = { ...input, context: descend(parent, caller) }
    const { showId } = input
    if (!SAFE_SHOW_ID.test(showId)) {
      console.warn(`similarMedia: declined ${origin} ${printableToken(showId)} to '${caller}' (bad-show-id)`)
      return { outcome: 'declined', reason: 'bad-show-id' }
    }
    const extractor = implementsSimilarMedia(origin) ? askable(extractors).find(candidate => candidate.extractor.origin === origin) : undefined
    if (!extractor) {
      console.warn(`similarMedia: declined ${origin} ${showId} to '${caller}' (not-implemented)`)
      return { outcome: 'declined', reason: 'not-implemented' }
    }

    /**
     * A repeat of a question already in flight JOINS it rather than being refused.
     *
     * Most repeats are not cycles. Measured on the real app the first time this shipped: two kitsu
     * records for one show asked `(cr, GT00374354, 2026-07-07)` concurrently, and refusing the second
     * cost it its Crunchyroll handle for no reason, since the answer was seconds away. Sharing the
     * promise gives both the right answer and costs one upstream walk instead of two.
     *
     * A genuine cycle joins its own ancestor, which cannot settle until the ancestor does. That is a
     * stall rather than a deadlock: the ancestor's `firstSimilarMedia` timer settles it at
     * SIMILAR_MEDIA_TIMEOUT_MS and the whole chain unwinds with undefined. Bounded, warned about,
     * and not prevented, which is the shape asked for.
     */
    const key = similarAskKey(origin, showId, input)
    const inFlight = similarAsksInFlight.get(key)
    if (inFlight) {
      // the joined ask's own answered or refused line fires once, for the caller that made it
      console.warn(`similarMedia: joined ${origin} ${showId} by '${caller}' (in flight with the same evidence)`)
      return inFlight
    }

    const byCaller = asksByCaller.get(caller) ?? 0
    if (byCaller >= MAX_SIMILAR_MEDIA_PER_CALLER || similarAsksInFlight.size >= MAX_CONCURRENT_SIMILAR_MEDIA) {
      console.warn(`similarMedia: declined ${origin} ${showId} to '${caller}' (ceiling ${byCaller}/${MAX_SIMILAR_MEDIA_PER_CALLER} by caller, ${similarAsksInFlight.size}/${MAX_CONCURRENT_SIMILAR_MEDIA} global)`)
      return { outcome: 'declined', reason: 'ceiling' }
    }

    asksByCaller.set(caller, byCaller + 1)
    console.warn(`similarMedia: asked ${origin} ${showId} by '${caller}' with ${describeEvidence(input)}`)
    const ask =
      firstSimilarMedia(extractor, input)
        .then(async (delivered): Promise<SimilarOutcome<Media>> => {
          if (delivered.kind === 'media') {
            // the show itself, a container, or another origin's row is not an answer: claiming any of
            // them as SAME_AS of the caller's run is the weld the caller asked in order to avoid
            if (!isRunAnswerFrom(origin, showId, delivered.media)) {
              console.warn(`similarMedia: refused ${origin} ${showId} to '${caller}' (not-a-run ${delivered.media.uri} scope ${delivered.media.scope ?? 'RUN'})`)
              return { outcome: 'refused', reason: 'not-a-run' }
            }
            console.warn(`similarMedia: answered ${delivered.media.uri} to '${caller}' for ${origin} ${showId}`)
            return { outcome: 'answered', media: delivered.media }
          }
          if (delivered.kind === 'null') {
            // the second question, and the only place it is ever put: no season IS the run, so ask
            // whether one HOLDS it (4.4)
            const container = await containingOutcome(extractor, origin, input, caller)
            if (container) return container
            console.warn(`similarMedia: refused ${origin} ${showId} to '${caller}' (null)`)
            return { outcome: 'refused', reason: 'null' }
          }
          if (delivered.kind === 'timeout') {
            console.warn(`similarMedia: declined ${origin} ${showId} to '${caller}' (timeout ${SIMILAR_MEDIA_TIMEOUT_MS}ms)`)
            return { outcome: 'declined', reason: 'timeout' }
          }
          console.warn(`similarMedia: declined ${origin} ${showId} to '${caller}' (error)`)
          return { outcome: 'declined', reason: 'error' }
        })
        .finally(() => {
          similarAsksInFlight.delete(key)
          const left = (asksByCaller.get(caller) ?? 1) - 1
          if (left > 0) asksByCaller.set(caller, left)
          else asksByCaller.delete(caller)
        })
    similarAsksInFlight.set(key, ask)
    return ask
  }

/**
 * The same ask as `similarOutcomeFrom`, answering the run or undefined: the contract `ctx.similarMedia`
 * and a plugin's delegate keep, where a source has no use for why it got nothing.
 */
export const similarMediaFrom = (caller: string) => {
  const ask = similarOutcomeFrom(caller)
  return async (origin: string, input: SimilarMediaInput): Promise<Media | undefined> => {
    const result = await ask(origin, input)
    return result.outcome === 'answered' ? result.media : undefined
  }
}

/**
 * How a provider server differs from a media source's. A media source takes every default; a tracker
 * takes none of these, because its answer is the viewer's own and moves on every write.
 */
export type ExtractorOptions = {
  /** Serve a repeated query from a 15 minute cache. */
  responseCache?: boolean
  /** Record source answers for the catalogue. Preview and test callers may supply their own ingest. */
  ingest?: boolean
  /** Extra fields for each request's context, beside the ones every provider gets. */
  context?: () => Record<string, unknown>
}

// Some sources return an empty page on a network error. Observe the request
// before that fallback, keeping concurrent searches and retries independent.
const searches = new WeakMap<RequestContext, { attempted: boolean, reached: boolean }>()

export const makeExtractor = (
  extractor: ExtractorDefinition,
  { responseCache = true, ingest = true, context }: ExtractorOptions = {}
) => {
  const videoOnly = mediumOfCategories(extractor.categories) === 'VIDEO'
  const originData = normalizeOrigin({ ...extractor, id: extractor.origin, url: extractor.originUrl, icon: extractor.icon ?? null, color: extractor.color ?? null })

  // The fan-out treats a returned event as evidence that this source finished. Its answer must
  // already be in the log so the settling read can wait for the pass that publishes it.
  const ingestPlugin: Plugin = {
    onPluginInit: ({ addPlugin }) => {
      addPlugin(useOnResolve(({ info }) =>
        async ({ result }) => {
          await recordAnswers(info, getNamedType(info.returnType).name, result)
        }
      ))
    }
  }

  const server = createYoga<Omit<ExtractorServerContext, keyof YogaInitialContext>, ExtractorUserContext>({
    context: ({ params, fetch }) => {
      const root = contextOf(params.variables?.input?.context?.token)
      const search = root && searches.get(root)
      if (!search) return {}
      const tracked: typeof fetch = async (input, init) => {
        search.attempted = true
        const response = await fetch(input, init)
        if (response.ok) search.reached = true
        return response
      }
      return { fetch: tracked }
    },
    schema: createSchema<Omit<ExtractorServerContext, keyof YogaInitialContext>>({
      typeDefs: providerTypeDefs,
      resolvers: merge(defaultResolvers(originData), extractor.resolvers) as Resolvers
    }),
    plugins: [
      ...(responseCache ? [useResponseCache({ session: () => null, ttl: 15 * 60 * 1000 })] : []),
      ...(ingest ? [ingestPlugin] : [])
    ],
    maskedErrors: {
      maskError(error) {
        console.error(`Server Extractor ${extractor.name} GQLError occurred:`, error)
        return new GraphQLError((error as Error).message)
      },
    }
  })

  const errorExchange: Exchange = ({ forward }) => (ops$) => {
    return pipe(
      forward(ops$),
      tap((result) => {
        if (result.error) {
          if (result.error.networkError) {
            console.error(new Error(`Client Extractor ${extractor.name} Network error on ${getOperationName(result.operation.query)}:`, { cause: result.error.networkError }))
          }
          if (result.error.graphQLErrors?.length) {
            result.error.graphQLErrors.forEach((err) => {
              console.error(new Error(`Client Extractor ${extractor.name} GraphQL error on ${getOperationName(result.operation.query)}:`, { cause: err }))
            })
          }
        }
      })
    )
  }

  const client = new Client({
    url: 'http://d/graphql',
    exchanges: [errorExchange, fetchExchange],
    fetchSubscriptions: true,
    fetch: async (input: Parameters<typeof globalThis.fetch>[0], init: Parameters<typeof globalThis.fetch>[1]) =>
      server.handleRequest(
        new Request(input, init),
        {
          ...context?.(),
          fetch: fetchWithBackoff,
          videoOnly,
          findAggregatedMedia: (uri: string) => findAggregatedMediaForContext(uri),
          listenForMediaChanges: listenForMediaChangesForContext,
          similarMedia: similarMediaFrom(extractor.origin),
          language: heldViewerLanguages().language,
        }
      )
  })

  return {
    name: extractor.name,
    videoOnly,
    server,
    client,
    extractor,
    pluginUri: undefined as string | undefined
  }
}

// The graph seeds all origins. A provider listed by JustWatch or a page-side reader needs
// its name reserved, but no GraphQL server and client of its own.
const reservedOrigins = new Set(sourceList.map(source => source.origin))
export const extractors = sourceList.filter(definition => definition.resolvers.Subscription).map(definition => makeExtractor(definition))

// data fields materialize locally, resolver functions stay remote and execute inside the plugin's own sandbox frame

/** Everything a plugin source is handed: one function, see `delegate` below for why only this one, and the viewer's languages. */
type RemotePluginContext = { similarMedia: ExtractorServerContext['similarMedia'], languages: ViewerLanguages }
type RemotePluginSubscribe = (parent: undefined, args: unknown, ctx: RemotePluginContext) => Promise<AsyncIterable<any>>
/** One connection may carry several sources, so a package can ship a whole family of them. */
type RemotePluginPayload = RemotePluginSource & { sources?: unknown, settings?: unknown, configure?: unknown, openSettings?: unknown, closeSettings?: unknown }
type RemotePluginSource = {
  origin?: unknown
  originUrl?: unknown
  name?: unknown
  icon?: unknown
  color?: unknown
  isApiOnly?: unknown
  metadataOnly?: unknown
  resolvers?: {
    Subscription?: {
      media?: { subscribe?: RemotePluginSubscribe }
      mediaPage?: { subscribe?: RemotePluginSubscribe }
      similarMedia?: { subscribe?: RemotePluginSubscribe }
      containingMedia?: { subscribe?: RemotePluginSubscribe }
    }
  }
}

// nested handles stay untouched: cross-origin handles are how clustering works (accepted residual, bounded by the aggregation score threshold)
type PluginField = 'media' | 'mediaPage' | 'similarMedia' | 'containingMedia'

const enforcePluginOrigin = (origin: string, field: PluginField, payload: any): any => {
  // similarMedia answers with one media, exactly as `media` does, so it is held to the same rule: a
  // plugin may only ever name ITS OWN run. Without this a plugin asked about its own show could
  // answer with someone else's uri and have it linked as an identity. containingMedia answers with
  // one media too, and the rule is the same one for the same reason: an origin naming another
  // origin's row as the season holding our run is claiming something it cannot know.
  if (field === 'media' || field === 'similarMedia' || field === 'containingMedia') {
    if (payload?.[field] && payload[field].origin !== origin) {
      console.warn(`Plugin source '${origin}' yielded media from origin '${payload[field].origin}', dropped`)
      return { [field]: null }
    }
    return payload
  }
  const nodes = payload?.mediaPage?.nodes
  if (!Array.isArray(nodes)) return payload
  const kept = nodes.filter((node: any) => {
    if (node?.origin === origin) return true
    console.warn(`Plugin source '${origin}' yielded media from origin '${node?.origin}', dropped`)
    return false
  })
  return { ...payload, mediaPage: { ...payload.mediaPage, nodes: kept } }
}

export const makeDelegatingResolvers = (origin: string, remote: RemotePluginSource): Resolvers => {
  const subscription = remote.resolvers?.Subscription
  const delegate = (field: PluginField) => ({
    subscribe: async function* (_parent: unknown, args: unknown) {
      const subscribe = subscription?.[field]?.subscribe
      if (!subscribe) return
      /**
       * The ctx a plugin sees is EXACTLY one function and never the real one. Stub's privileged
       * context, the proxy fetch and the store reads, still does not cross to third-party code; what
       * crosses is the ability to ask a first-party source "which run of this show is the one this
       * evidence describes", which is the same question the app asks on the plugin's behalf anyway.
       * The surface is narrow: scalars and strings that every implementation compares rather than
       * interpolates into a url, answered with a media the app was going to fetch anyway. Beside it,
       * plain strings: the viewer's languages, read when the call is made.
       */
      for await (const payload of await subscribe(undefined, args, { similarMedia: similarMediaFrom(origin), languages: heldViewerLanguages() })) {
        // a plugin written against `handles: [Media!]!` sends bare rows where the store reads edges
        yield enforcePluginOrigin(origin, field, readPluginPayload(field, payload))
      }
    }
  })
  return {
    Query: {},
    Mutation: {},
    Subscription: {
      ...(subscription?.media?.subscribe ? { media: delegate('media') } : {}),
      ...(subscription?.mediaPage?.subscribe ? { mediaPage: delegate('mediaPage') } : {}),
      ...(subscription?.similarMedia?.subscribe ? { similarMedia: delegate('similarMedia') } : {}),
      ...(subscription?.containingMedia?.subscribe ? { containingMedia: delegate('containingMedia') } : {}),
    }
  } as Resolvers
}

// the plugin frame renders its own picker, so the app needs both the package to show and the call
// that drives it; keyed by origin because that is all the source selector knows about a source
type RemotePicker = { pluginUri: string, select: NonNullable<StubSource['selectRelease']> }
const pickers = new Map<string, RemotePicker>()

export const remotePicker = (origin: string): { pluginUri: string } | null => {
  const picker = pickers.get(origin)
  return picker ? { pluginUri: picker.pluginUri } : null
}

export const selectRemoteRelease = async (origin: string, uris: string[], playing?: string): Promise<string | null> => {
  const picker = pickers.get(origin)
  if (!picker) return null
  return (await picker.select(uris, { playing })) ?? null
}

type RemoteCatalogProvider = {
  pluginUri: string
  origin: string
  describe: (uris: string[], context?: CatalogQueryContext) => Promise<unknown>
  runAction?: (uri: string, actionId: string) => Promise<unknown>
}
const catalogProviders = new Map<string, RemoteCatalogProvider>()

/** Fetches generic catalogue item metadata exposed by plugin `origin` for `uris`. */
export const fetchRemoteCatalogItems = async (
  origin: string,
  uris: string[],
  context?: CatalogQueryContext,
): Promise<CatalogItem[]> => {
  if (disabledOrigins().has(origin)) return []
  const provider = catalogProviders.get(origin)
  if (!provider) return []
  const cleanUris = [...new Set(uris.filter((uri): uri is string => typeof uri === 'string' && uri.length > 0))]
  if (!cleanUris.length) return []
  const raw = await askPluginCatalogItems(provider.describe, cleanUris, context)
  return readCatalogItems(raw, new Set(cleanUris))
}

/** Invokes a plugin-declared secondary catalogue action on `uri` owned by `origin`. */
export const runRemoteCatalogAction = async (
  origin: string,
  uri: string,
  actionId: string,
): Promise<CatalogActionResult | null> => {
  if (disabledOrigins().has(origin)) return null
  const provider = catalogProviders.get(origin)
  if (!provider?.runAction) return null
  const raw = await askPluginCatalogAction(provider.runAction, uri, actionId)
  return readCatalogActionResult(raw)
}

// A source that plays its own releases, unlike the picker, is only ever announced here: the app MOUNTS
// the package's frame in its player area and calls `play` on that connection, not on this one. The two
// are different documents of the same package, so a call made here would render into a frame nobody is
// looking at. All the app needs from the worker is which package to mount.
const players = new Map<string, string>()

const readers = new Map<string, { pluginUri: string, list: NonNullable<StubSource['chapters']> }>()
// Leave time for a catalogue lookup followed by a publisher request, including the two port round trips.
const CHAPTER_WAIT_MS = 22_000

/** A late or disconnected reader cannot answer for its replacement or hold up the chapter list. */
export const fetchRemoteChapters = async (pluginUri: string, origin: string, uri: string) => {
  const reader = readers.get(origin)
  if (!reader || reader.pluginUri !== pluginUri || disabledOrigins().has(origin)) return []
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    const answer = await Promise.race([
      reader.list({ uri, languages: heldViewerLanguages() }),
      new Promise<undefined>(resolve => { timer = setTimeout(() => resolve(undefined), CHAPTER_WAIT_MS) }),
    ])
    return readers.get(origin) === reader && !disabledOrigins().has(origin) ? readPluginChapters(origin, answer) : []
  } catch {
    return []
  } finally {
    clearTimeout(timer)
  }
}

export const remotePlayer = (origin: string): { pluginUri: string } | null => {
  const pluginUri = players.get(origin)
  return pluginUri ? { pluginUri } : null
}

// what a source that needs an account says of the viewer's, asked on THIS connection: unlike `play`, the
// answer is about the source's site and not about a frame, so any document of the package can give it
const accounts = new Map<string, { pluginUri: string, ask: () => Promise<unknown> }>()

/** The source's `account` answer, bounded by ACCOUNT_WAIT_MS; undefined for a source that serves none or needs no account. */
export const remoteAccount = async (origin: string): Promise<SourceAccount | undefined> => {
  const entry = accounts.get(origin)
  return entry ? askAccount(entry.ask) : undefined
}

// A completion can arrive after the plugin reconnects under the same origin, or twice while checkDone is pending.
let nextCheckId = 0
const checks = new Map<string, { id: number, pluginUri: string, originUrl: string, ask: () => Promise<unknown>, done?: StubSource['checkDone'] }>()

/** Only offer a validated check from the still-enabled connection that answered it. */
export const remoteCheck = async (origin: string): Promise<(SourceCheck & { id: number }) | undefined> => {
  const entry = checks.get(origin)
  if (!entry || disabledOrigins().has(origin)) return
  const { id } = entry
  const check = await askCheck(entry.ask, entry.originUrl)
  if (check && checks.get(origin)?.id === id && !disabledOrigins().has(origin)) return { ...check, id }
}

/** Release the source's pending check once. Only success resumes the open searches that asked it. */
export const finishSourceCheck = async (origin: string, id: number, outcome: 'passed' | 'dismissed', backend?: SourceCheck['backend']): Promise<void> => {
  const check = checks.get(origin)
  if (!check || check.id !== id || disabledOrigins().has(origin)) return
  check.id = ++nextCheckId
  if (check.done) await tellCheckDone(check.done, backend)
  if (outcome !== 'passed' || checks.get(origin) !== check) return
  const entry = askable(extractors).find(({ extractor }) => extractor.origin === origin)
  if (entry) await Promise.all([...fanouts].map(fanout => rejoinFanout(fanout, entry)))
}

type Panel = {
  open: () => Promise<unknown>
  close?: () => Promise<unknown>
  pending?: { id: string, cancel: () => void }
}
const panels = new Map<string, Panel>()

/** The id belongs to one opening. A late cleanup must never dismiss the next one. */
export const closeRemoteSettings = (uri: string, id: string) => {
  const panel = panels.get(uri)
  if (!panel?.pending || panel.pending.id !== id) return
  panel.pending.cancel()
  panel.pending = undefined
  if (panel.close) void Promise.resolve().then(panel.close).catch(() => {})
}

/** The package owns the UI and its data. Only the outcome crosses back to the main thread. */
export const openRemoteSettings = async (uri: string, id: string): Promise<'changed' | 'cancelled' | 'failed'> => {
  const panel = panels.get(uri)
  if (!panel || panel.pending) return 'failed'
  let cancel!: () => void
  const cancelled = new Promise<void>(resolve => { cancel = resolve })
  const opening = { id, cancel }
  panel.pending = opening
  try {
    const result = await Promise.race([panel.open(), cancelled])
    if (panel.pending !== opening || panels.get(uri) !== panel) return 'cancelled'
    if (result !== 'changed') return result === 'cancelled' ? result : 'failed'
    // As in finishSourceCheck, only re-ask fan-outs that actually queried this source. A settings
    // change is not the completion of a site's verification, so never call checkDone here.
    for (const entry of askable(extractors)) {
      if (entry.pluginUri !== uri) continue
      for (const fanout of fanouts) void rejoinFanout(fanout, entry).catch(() => {})
    }
    return 'changed'
  } catch { return 'failed' }
  finally {
    if (panel.pending === opening) panel.pending = undefined
  }
}

type Configure = (values: PluginValues) => Promise<unknown>
const configurers = new Map<string, Configure>()

type RemoteSubtitleSource = {
  pluginUri: string
  origin: string
  name: string
  find?: (context: SubtitleQueryContext) => Promise<unknown>
  load?: (trackId: string) => Promise<unknown>
  select?: (context: SubtitleQueryContext) => Promise<unknown>
}
const subtitleSources = new Map<string, RemoteSubtitleSource>()

/** Queries enabled subtitle-capable plugins (both `subtitlesOnly` and hybrid sources) for external subtitle candidates. */
export const findRemoteSubtitles = async (
  context: SubtitleQueryContext,
  origins?: string[],
): Promise<NormalizedPluginSubtitle[]> => {
  const disabled = disabledOrigins()
  const allowed = origins ? new Set(origins) : null
  const targets = [...subtitleSources.values()].filter(
    entry => !disabled.has(entry.origin) && (!allowed || allowed.has(entry.origin)) && entry.find,
  )
  const batches = await Promise.all(
    targets.map(async entry => {
      const raw = await askPluginSubtitles(entry.find!, context)
      return readPluginSubtitles(entry.origin, entry.name, raw, Boolean(entry.load))
    }),
  )
  return batches.flat()
}

/** Lazy-loads raw subtitle text for one track owned by plugin `origin`. */
export const loadRemoteSubtitle = async (origin: string, remoteTrackId: string): Promise<string> => {
  const entry = subtitleSources.get(origin)
  if (!entry?.load) throw new Error(`Subtitle loader unavailable for '${origin}'`)
  const text = await askPluginSubtitleContent(entry.load, remoteTrackId)
  if (!text) throw new Error(`Subtitle track '${remoteTrackId}' from '${origin}' returned no content`)
  return text
}

/** Invokes the interactive subtitle picker on plugin `origin` and normalizes any returned track(s). */
export const selectRemoteSubtitle = async (
  origin: string,
  context: SubtitleQueryContext,
): Promise<NormalizedPluginSubtitle[]> => {
  const entry = subtitleSources.get(origin)
  if (!entry?.select) return []
  try {
    const raw = await entry.select(context)
    return raw ? readPluginSubtitles(entry.origin, entry.name, raw, Boolean(entry.load)) : []
  } catch (error) {
    console.warn(`Plugin subtitle picker for '${origin}' failed:`, error)
    return []
  }
}

/** Hands a package the values saved in Settings on its connection; one that serves no `configure` or is gone takes nothing. */
export const configureRemoteExtractor = async (pluginUri: string, values: PluginValues) => {
  const configure = configurers.get(pluginUri)
  if (configure) await handValues(configure, values)
}

export const registerRemoteExtractor = async (
  port: MessagePort,
  pluginUri: string,
  values: PluginValues = {}
): Promise<{ sources: RegisteredSource[], rejected: { origin: string, reason: string }[], settings: PluginSettingField[], hasSettingsPanel?: true }> => {
  const remote = await attach(port) as RemotePluginPayload
  const { sources, rejected } = readPluginSources(remote, pluginUri)

  // a reconnect re-registers the same plugin, so drop its own previous entries before the collision check
  unregisterRemoteExtractor(pluginUri)

  if (typeof remote.configure === 'function') {
    const configure = remote.configure as Configure
    configurers.set(pluginUri, configure)
    // before its sources join: a fan-out still open asks them at once, and an answer needs what the viewer entered
    await handValues(configure, values)
    // removed or replaced during the wait, and nothing would ever remove what joined after that
    if (configurers.get(pluginUri) !== configure) throw new Error(`plugin '${pluginUri}' left while connecting`)
  }

  const registered: RegisteredSource[] = []
  const failed = [...rejected]
  for (const { meta, source } of sources) {
    try {
      if (reservedOrigins.has(meta.origin) || extractors.some(entry => entry.extractor.origin === meta.origin) || subtitleSources.has(meta.origin)) {
        throw new Error(`origin '${meta.origin}' is already registered by another source`)
      }
      const { findSubtitles, loadSubtitle, selectSubtitle } = source as {
        findSubtitles?: unknown
        loadSubtitle?: unknown
        selectSubtitle?: unknown
      }
      const find = typeof findSubtitles === 'function' ? findSubtitles as RemoteSubtitleSource['find'] : undefined
      const load = typeof loadSubtitle === 'function' ? loadSubtitle as RemoteSubtitleSource['load'] : undefined
      const select = typeof selectSubtitle === 'function' ? selectSubtitle as RemoteSubtitleSource['select'] : undefined

      if (meta.subtitlesOnly) {
        if (!find && !select) {
          throw new Error(`subtitlesOnly source '${meta.origin}' must provide findSubtitles or selectSubtitle`)
        }
        subtitleSources.set(meta.origin, {
          pluginUri,
          origin: meta.origin,
          name: meta.name,
          ...(find ? { find } : {}),
          ...(load ? { load } : {}),
          ...(select ? { select } : {}),
        })
        registered.push({
          origin: meta.origin,
          originUrl: meta.originUrl,
          name: meta.name,
          icon: meta.icon,
          isApiOnly: true,
          access: meta.access,
          subtitlesOnly: true,
          ...(find ? { hasSubtitles: true as const } : {}),
          ...(select ? { hasSubtitlePicker: true as const } : {}),
        })
        continue
      }

      const entry = makeExtractor({ ...meta, resolvers: makeDelegatingResolvers(meta.origin, source as RemotePluginSource) })
      entry.pluginUri = pluginUri
      extractors.push(entry)
      const picker = (source as { selectRelease?: unknown }).selectRelease
      if (typeof picker === 'function') {
        pickers.set(meta.origin, { pluginUri, select: picker as RemotePicker['select'] })
      }
      const describe = (source as { catalogItems?: unknown }).catalogItems
      const runAction = (source as { runCatalogAction?: unknown }).runCatalogAction
      if (typeof describe === 'function') {
        catalogProviders.set(meta.origin, {
          pluginUri,
          origin: meta.origin,
          describe: describe as RemoteCatalogProvider['describe'],
          ...(typeof runAction === 'function' ? { runAction: runAction as RemoteCatalogProvider['runAction'] } : {}),
        })
      }
      const hasPlayer = typeof (source as { play?: unknown }).play === 'function'
      if (hasPlayer) players.set(meta.origin, pluginUri)
      // MANGA Plus uses a built-in chapter namespace without an extractor of its own.
      const hasReader = meta.origin !== 'mangaplus' && typeof source.chapters === 'function' && typeof source.read === 'function'
      if (hasReader) readers.set(meta.origin, { pluginUri, list: source.chapters as NonNullable<StubSource['chapters']> })
      const account = (source as { account?: unknown }).account
      if (meta.access !== 'none' && typeof account === 'function') accounts.set(meta.origin, { pluginUri, ask: account as () => Promise<unknown> })
      const { check, checkDone } = source as { check?: unknown, checkDone?: unknown }
      if (typeof check === 'function') {
        checks.set(meta.origin, { id: ++nextCheckId, pluginUri, originUrl: meta.originUrl, ask: check as () => Promise<unknown>, ...typeof checkDone === 'function' ? { done: checkDone as StubSource['checkDone'] } : {} })
      }
      if (find || select) {
        subtitleSources.set(meta.origin, {
          pluginUri,
          origin: meta.origin,
          name: meta.name,
          ...(find ? { find } : {}),
          ...(load ? { load } : {}),
          ...(select ? { select } : {}),
        })
      }
      joinOpenFanouts(fanouts, entry)
      registered.push({
        origin: meta.origin,
        originUrl: meta.originUrl,
        name: meta.name,
        icon: meta.icon,
        isApiOnly: meta.isApiOnly,
        access: meta.access,
        ...(find ? { hasSubtitles: true as const } : {}),
        ...(select ? { hasSubtitlePicker: true as const } : {}),
        ...(typeof describe === 'function' ? { hasCatalog: true as const } : {}),
        ...(hasPlayer ? { hasPlayer: true as const } : {}),
        ...(hasReader ? { hasReader: true as const } : {}),
      })
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error)
      console.error(new Error(`plugin '${pluginUri}': source '${meta.origin}' failed to register`, { cause: error }))
      failed.push({ origin: meta.origin, reason })
    }
  }

  for (const entry of failed) {
    console.warn(`plugin '${pluginUri}': skipped source '${entry.origin}' (${entry.reason})`)
  }
  if (!registered.length) {
    const detail = failed.map(entry => `${entry.origin}: ${entry.reason}`).join('; ')
    throw new Error(`plugin '${pluginUri}': no source could be registered${detail ? ` (${detail})` : ''}`)
  }

  if (typeof remote.openSettings === 'function') {
    panels.set(pluginUri, {
      open: remote.openSettings as Panel['open'],
      ...typeof remote.closeSettings === 'function' ? { close: remote.closeSettings as Panel['close'] } : {},
    })
  }
  return {
    sources: registered, rejected: failed, settings: readPluginSettings(remote.settings),
    ...panels.has(pluginUri) ? { hasSettingsPanel: true as const } : {},
  }
}

export const unregisterRemoteExtractor = (pluginUri: string) => {
  for (const [origin, entry] of subtitleSources) {
    if (entry.pluginUri === pluginUri) subtitleSources.delete(origin)
  }
  for (const [origin, provider] of catalogProviders) {
    if (provider.pluginUri === pluginUri) catalogProviders.delete(origin)
  }
  for (const [origin, picker] of pickers) {
    if (picker.pluginUri === pluginUri) pickers.delete(origin)
  }
  for (const [origin, uri] of players) {
    if (uri === pluginUri) players.delete(origin)
  }
  for (const [origin, reader] of readers) {
    if (reader.pluginUri === pluginUri) readers.delete(origin)
  }
  for (const [origin, account] of accounts) {
    if (account.pluginUri === pluginUri) accounts.delete(origin)
  }
  for (const [origin, check] of checks) {
    if (check.pluginUri === pluginUri) checks.delete(origin)
  }
  const pending = panels.get(pluginUri)?.pending
  if (pending) closeRemoteSettings(pluginUri, pending.id)
  panels.delete(pluginUri)
  configurers.delete(pluginUri)
  for (let index = extractors.length - 1; index >= 0; index -= 1) {
    const entry = extractors[index]!
    if (entry.pluginUri !== pluginUri) continue
    extractors.splice(index, 1)
    for (const fanout of fanouts) leaveFanout(fanout, entry)
  }
}

type ExtractorEntry = (typeof extractors)[number]

type SubscriptionArgs = Parameters<ExtractorEntry['client']['subscription']>

// every in-flight media fan-out, so a source that registers mid-subscription can still join it
const fanouts = new Set<Fanout<ExtractorEntry>>()

// Allow time for the backup to fill a home row before its five-second placeholder expires.
const POPULAR_HEAD_START_MS = 2500

const hasCards = (result: { data?: { mediaPage?: { nodes?: Media[] } } }) => {
  const nodes = result?.data?.mediaPage?.nodes
  return Array.isArray(nodes) && nodes.some(node => node?.uri && (!node.categories || siteLists(node.categories))
    && (!node.titles || node.titles.some(title => title.title.trim())))
}

export const proxyRequestToExtractors = (
  ctx: ExtractorServerContext,
  operation: RootOperation,
  extractUris?: (result: any) => string[],
  /** counts every source asked, re-asks included, until its answer ends */
  settling?: Settling,
  /** A title can turn out to be a book between the first request and an origin joining it. */
  bookOnly?: () => boolean,
) => {
  const input = ctx.params.variables?.input
  const anilistShelf = operation === 'MEDIA_PAGE' && (input?.animeShelf || input?.bookShelf)
  const availableSources = () => {
    const sources = askable(extractors)
    if (anilistShelf) return sources.filter(entry => entry.extractor.origin === 'anilist')
    return bookOnly?.() ? sources.filter(entry => !entry.videoOnly) : sources
  }
  const root = openRoot(operation)
  const search = operation === 'MEDIA_PAGE' && ctx.params.variables?.input?.search
    ? { attempted: false, reached: false } : undefined
  if (search) searches.set(root, search)
  const insertedUris = new Set<string>()
  const answeredPlugins = new Set<ExtractorEntry>()
  const onResult = extractUris ? collectUris(extractUris, insertedUris) : undefined
  const trackResult = (entry: ExtractorEntry, result: any) => {
    if (entry.pluginUri !== undefined && result?.data?.media != null) answeredPlugins.add(entry)
    onResult?.(entry, result)
  }
  const entries = availableSources()
  const ranked = operation === 'MEDIA_PAGE' && input && popularFilter(input)
  const first = ranked && entries.find(entry => entry.extractor.origin === 'jw')
  const backup = ranked && entries.find(entry => entry.extractor.origin === 'omdb')
  const fanout = openFanout({
    entries: first && backup ? entries.filter(entry => entry !== first && entry !== backup) : entries,
    query: ctx.params.query!,
    variables: ctx.params.variables,
    root,
    onResult: trackResult,
    settling,
  })
  const cancelFallback = first && backup
    ? joinWithFallback(fanout, first, backup, hasCards, () => askable([backup]).length > 0, POPULAR_HEAD_START_MS)
    : undefined
  // A late plugin must not add unrelated titles to an AniList ranking.
  if (!anilistShelf) fanouts.add(fanout)

  /**
   * Ask a subset of the sources again, with a question they can actually answer.
   *
   * A source identifies itself by finding its own handle inside the uri it is handed, and that uri is
   * captured once above. So a source whose id is contributed LATER by another source was asked before
   * that id existed, answered "not mine", and ended: its `Subscription.media` is a yield-once
   * generator with no retry (crunchyroll/extractor.ts:247-252). Re-asking is the only way it ever
   * fetches its own data on the click path, which is the whole of what a reload does differently.
   *
   * MATCHED ON `supportedUris` AS WELL AS ON THE SOURCE'S OWN ORIGIN, and the difference is a whole
   * class of source. anizip answers from an anidb or a mal id and publishes under `anizip:`, so its
   * own name cannot appear in the cluster until it has already answered: matching by origin alone, it
   * is never re-asked and never answers at all. Its data only appeared on a RELOAD, where the address
   * bar already carried the mal id it needed (measured 2026-09-09 on
   * `ag:(anilist:166873)`, which settled without anizip and gained it on the second load).
   * `supportedUris` is declared by every source in src/sources and, until this, was read by nothing.
   *
   * The caller tracks the origins and exact handles already tried. A new origin or a more
   * specific season handle can justify a follow-up. A plugin that has already answered for this
   * title gets no further requests in this fan-out.
   *
   * Deliberately NOT recorded in `fanout.joined`, which tracks the original variables so a source
   * registering mid-flight joins exactly once. These land in `subscriptions`, so the caller's
   * teardown collects them with the rest.
   */
  const askOrigins = (originIds: string[], variables: SubscriptionArgs[1], { primary = false } = {}) => {
    if (primary && variables) fanout.variables = variables
    if (!originIds.length) return
    const available = availableSources()
    const pluginOrigins = new Set(available.filter(entry => entry.pluginUri !== undefined).map(entry => entry.extractor.origin))
    for (const extractor of available) {
      const definition = extractor.extractor as Answerable
      if (!shouldAskOnOrigins(definition, originIds, {
        plugin: extractor.pluginUri !== undefined,
        answered: answeredPlugins.has(extractor),
        pluginOrigins,
      })) continue
      const subscription = askEntry(fanout, extractor, stamp(variables ?? {}, root))
      if (subscription) fanout.subscriptions.push(subscription)
    }
  }

  return {
    subscriptions: fanout.subscriptions,
    insertedUris,
    search,
    askOrigins,
    /** the root context of this fan-out, for a consumer that asks other origins on the page's behalf */
    root,
    /** stop accepting late joiners; the caller still unsubscribes what it holds */
    close: () => { cancelFallback?.(); fanouts.delete(fanout); closeRoot(root.rootId) },
  }
}
