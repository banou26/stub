import type { ExtractorServerContext } from '../../extractor'
import type { Media, MediaPage, Resolvers } from '../../../generated/schema/types.generated'

// @ts-expect-error
import _schema from './schema.gql?raw'
import { implementsSimilarMedia, proxyRequestToExtractors, similarOutcomeFrom } from '../../extractor'
import { resolveSimilarRuns } from '../../similar-consumer'
import { isListing, siteMedia, sortPage } from '../../store/filter'
import { mediumOfCategories } from '../../../site'
import { type AggregatedMedia, askAddressOf, createMediaReader, createPageReader, episodesOf, followedShowAddress, passSettled } from '../../graph'
import { listen, listenIterator, debouncedListenIterator } from '../../store/events'
import { createSettling } from '../../fanout'
import { descriptionAs } from '../utils'
import { heldViewerLanguages } from '../../../viewer-languages'
import { synopsesIn, translationFirst } from '../../../sources/translations'
import { decodeRouteUri, handleUrisOf, holdsAddress, isAggregatedUri, isUri, originsOfUri } from '../../../utils/uri'

export const schema = _schema as string

// the app's own asks of `similarMedia`, budgeted under one caller like any source's
const askSimilar = similarOutcomeFrom('app')

export const resolvers = {
  Query: {},
  Mutation: {},
  Subscription: {
    media: {
      resolve: (parent: Media) => parent,
      subscribe: async function* (_parent, args, ctx: ExtractorServerContext) {
        const requestedUri = decodeRouteUri(args.input.uri ?? undefined)
        // an address that names no uri is a title no source answers
        if (!requestedUri || !(isUri(requestedUri) || isAggregatedUri(requestedUri))) {
          yield null
          return
        }
        const reader = createMediaReader(requestedUri)
        const iterator = listenIterator('view:changed', { abortSignal: ctx.request.signal })
        // Every source asked about this media, re-asks and the similar asks made on its behalf included,
        // and a read once the last of them has settled, which is what `settled` reports. What a READ
        // starts is never counted itself, only the asks it leads to: a read that counted its own work
        // would wake the next read as that work settled, and the page would never stop reading.
        let settles = 0
        const settling = createSettling(() => { settles++; iterator.wake() })
        // A chapter list is always for a book. A page opened from a listing can already have the book in the graph.
        const isBook = (media: AggregatedMedia) => mediumOfCategories(media.categories as string[] | undefined) === 'BOOK'
        const canSkipVideo = (media?: AggregatedMedia) =>
          !!args.input.units || !!(media && isBook(media) && holdsAddress(media.uri, requestedUri))
        const initial = await reader.read().catch(error => {
          void iterator.return?.()
          throw error
        })
        if (ctx.request.signal.aborted) {
          await iterator.return?.()
          return
        }
        let bookOnly = canSkipVideo(initial)
        const { subscriptions, close, askOrigins, root } = proxyRequestToExtractors(ctx, 'MEDIA', undefined, settling, () => bookOnly)

        /**
         * The uri the sources were asked about is the one the caller had at subscribe time, and a card
         * on the home page links to a narrow one: the listing builds its media without running the
         * mappers that mint a `cr:` handle (sources/anilist/extractor.ts:320 against :295). A source
         * can only recognise itself by finding its own handle in the uri it is handed, so every source
         * missing from that narrow uri answered "not mine" and ENDED, milliseconds before another
         * source contributed its id.
         *
         * So track which origins have been asked with a uri that actually named them, and re-ask the
         * ones that only just became addressable. Asking the newly named origins rather than re-running
         * the whole fan-out matters: nothing caches this path (@envelop/response-cache hooks onExecute
         * and skips subscriptions), so a blanket re-fan would re-hit every upstream on every merge.
         *
         * Keep both sets for the life of this subscription, including across a split. A known
         * origin can be asked again when a more specific handle first arrives.
         */
        const askedOrigins = new Set(originsOfUri(requestedUri))
        const askedUris = new Set(handleUrisOf(requestedUri))
        const askUnasked = (mediaUri: string, primary = false) => {
          const uris = handleUrisOf(mediaUri)
          const newlyScoped = uris
            .filter(uri => !askedUris.has(uri))
            .flatMap(uri => {
              const colon = uri.indexOf(':')
              if (colon <= 0) return []
              const origin = uri.slice(0, colon)
              if (!askedOrigins.has(origin)) return []
              return [...askedUris].some(prev => uri.startsWith(`${prev}-`)) ? [origin] : []
            })
          const unasked = [...new Set([
            ...originsOfUri(mediaUri).filter(origin => !askedOrigins.has(origin)),
            ...newlyScoped,
          ])]
          for (const uri of uris) askedUris.add(uri)
          // The last address that gained an origin can be missing a handle the
          // page has since recovered. A settings refresh needs the current one.
          if (!unasked.length && !primary) return
          for (const origin of unasked) askedOrigins.add(origin)
          const variables = ctx.params.variables as { input?: Record<string, unknown> } | undefined
          askOrigins(unasked, { ...variables, input: { ...variables?.input, uri: mediaUri } }, { primary })
        }

        /**
         * Ask for placeholders and address pointers beside the cluster members. A placeholder is
         * an id named by a claim that no source has described yet. Iterating visible members alone
         * would never ask that source and its row could never join the cluster.
         *
         * The uri handed over names the MEMBERS AND THE PLACEHOLDERS, because a source recognises
         * itself by finding its own handle in the uri it is asked with: handing over the placeholders
         * alone would ask jikan about `mal:39535` and leave a source addressable by two origins with
         * only one of them. `askUnasked` still keys on origins, so an origin enters the asked set
         * once and never leaves, which is what makes the loop terminate.
         *
         * The show a read followed to its run is asked the same way, under its own address, as it
         * would have been had the run attached a pass later (`followedShowAddress`).
         */
        const askAddress = async (address: Promise<string>, primary = false) => {
          const uri = await address.catch(error => {
            // an ask that failed must not take the page down: the row it would have fetched is
            // missing, which is the state the read already renders
            console.error(new Error('media: the address ask failed', { cause: error }))
            return ''
          })
          if (uri) askUnasked(uri, primary)
        }

        // a MEDIA root by construction: only this resolver runs it, so a listing never asks.
        // Resolves once its asks are made, not answered: the consumer makes them all in one pass
        // (`drive` calls `deps.ask` or `deps.wait` before its first await), so the first is the last to
        // wait for. From then until the consumer is done it is one ask out, since the claim it writes
        // after an answer is what joins that answer's episodes (a Netflix season) to the media, and an
        // ask another page made (the title page's, before Play) is waited out the same way.
        const askSimilarRuns = () =>
          new Promise<void>(asked => {
            let done: (() => void) | undefined
            const wait = () => {
              done ??= settling.ask()
              asked()
            }
            const ask: typeof askSimilar = (origin, input) => {
              wait()
              return askSimilar(origin, input)
            }
            void resolveSimilarRuns(requestedUri, root, { ask, wait, implemented: implementsSimilarMedia }).then(() => {
              done?.()
              asked()
            })
          })

        /** The media, and `asking`, which resolves once the asks the read leads to have been made. */
        const read = async (first: boolean) => {
          // 6.2 resolves and then looks up: membership before publication, the container's
          // `preferredRun` followed, and nothing hidden, because the hide rule is a listing rule.
          const media = first ? initial : await reader.read()
          if (!media) return undefined
          bookOnly = canSkipVideo(media)
          askUnasked(String(media.uri), true)
          const asking = Promise.all([
            // the placeholders of the cluster this read landed on, which is the one the page draws:
            // `resolveMedia` follows a container's `preferredRun`, so `_id` is not always the uri's
            askAddress(askAddressOf(String(media._id ?? ''), String(media.uri)), true),
            askAddress(followedShowAddress(requestedUri)),
            bookOnly ? undefined : askSimilarRuns(),
          ])
          return { media: siteMedia(media as unknown as Media), book: isBook(media), asking }
        }

        let drawn = false
        const answer = async (first = false) => {
          // A read under way as the last ask ends holds neither that answer's rows nor the asks they lead
          // to (a Netflix id JustWatch names), so only a read begun after it says settled; its wake follows.
          const since = settles
          // The last answers are a pass away from the published view.
          if (settling.settled()) await passSettled()
          const found = await read(first && !settling.settled())
          // after the read, which may have asked a source the cluster has only just named, and with nothing
          // out, after the asks it makes past awaits of its own, or the page hears settled as one starts
          if (found && settling.settled()) await found.asking
          const settled = settling.settled() && settles === since
          // Null is a title no source answered or the site does not keep, and only once settled: a category can
          // arrive late, and a page on a 404 until it does would flash one. A page already drawn stays, unless the
          // title turned out a book on a site that keeps none, which no later category brings back.
          if (!found?.media) return settled && (!drawn || found?.book) ? null : undefined
          // A book leaving out an id the address names waits for that id's row while anything is left to ask: an
          // address handed out for a film can name a manga's AniList id by mistake, and the film's row, once in, ranks
          // first (`resolveByUris`). With nothing left to ask, the book draws.
          if (found.book && !settled && !holdsAddress(found.media.uri, requestedUri)) return undefined
          drawn = true
          return { ...found.media, settled }
        }

        try {
          const first = await answer(true)
          if (first !== undefined) yield first

          for await (const detail of iterator) {
            // An empty cluster yields null once settled and WAITS, on its requested uris until one resolves and
            // on its cluster id after that. Every other cluster's event is refused here rather than
            // costing a read that answers the same row. No detail is the sources settling.
            if (detail && !reader.wakes(detail)) continue
            const next = await answer()
            if (next !== undefined) yield next
          }
        } finally {
          settling.close()
          close()
          await Promise.allSettled(subscriptions.map(subscription => subscription.unsubscribe()))
        }
      }
    },
    mediaPage: {
      resolve: (parent: { nodes: Media[], settled?: boolean }) => parent,
      subscribe: async function* (_parent, args, ctx: ExtractorServerContext) {
        const page = createPageReader()
        // THE DEBOUNCE STAYS AT 100 ms and the NAMES are collected beside it, because the debounced
        // iterator coalesces events into one wake and drops their payloads with them. A page must
        // re-read every cluster named since its last read, not the clusters of the last event.
        const named = new Set<string>()
        const unlisten = listen('view:changed', detail => { for (const id of detail.clusters) named.add(id) })
        const iterator = debouncedListenIterator(['view:changed'], 100, { abortSignal: ctx.request.signal })
        const listing = isListing(args.input)
        const searching = Boolean(args.input?.search?.trim())
        const browsing = !listing && !searching
        // Search starts against the warm store and narrows once sources settle. Browse and listing
        // pages start narrowed so cached rows cannot appear ahead of source answers; only browse pages
        // fall back to the filtered store if every source settles empty.
        let narrowed = !searching
        let fallback = false
        let closed = false
        let settles = 0
        let settling: ReturnType<typeof createSettling> | undefined
        const { subscriptions, insertedUris, close, search } =
          proxyRequestToExtractors(
            ctx,
            'MEDIA_PAGE',
            (result: { data: { mediaPage: MediaPage } }) => {
              const nodes = result?.data?.mediaPage?.nodes
              const uris = Array.isArray(nodes) ? nodes.flatMap(node => node?.uri ? [node.uri] : []) : []
              if (narrowed && uris?.length) iterator.wake()
              return uris
            },
            searching || browsing || args.input.bookShelf || args.input.animeShelf
              ? (settling = createSettling(() => {
                queueMicrotask(() => {
                  if (closed) return
                  settles++
                  if (searching) {
                    if (!narrowed && insertedUris.size) narrowed = true
                  } else if (browsing && !insertedUris.size && !fallback) {
                    fallback = true
                  }
                  iterator.wake()
                })
              }))
              : undefined
          )
        if (browsing && settling?.settled() && !insertedUris.size) fallback = true

        // How many uris the last SEED read. The seed of 6.1 is a function of `insertedUris`, so a
        // grown fan-out is a new seed rather than an increment: an incremental re-read only ever
        // names clusters that moved, and a uri answered late names a cluster that did not.
        let seeded = -1

        const getPage = async () => {
          const since = settles
          const uris = [...insertedUris]
          narrowed ||= uris.length > 0
          if ((listing || (browsing && !fallback)) && !uris.length) {
            named.clear()
            return { nodes: [], settled: settling ? settling.settled() && settles === since : undefined }
          }
          if (settling?.settled()) await passSettled()
          const ids = [...named]
          named.clear()
          const cards = uris.length === seeded ? await page.apply(ids, uris) : await page.read(uris)
          seeded = uris.length
          return {
            nodes: await sortPage(cards as unknown as Media[], args.input, uris),
            searchUnavailable: search && search.attempted && !search.reached,
            settled: settling ? settling.settled() && settles === since : undefined,
          }
        }

        try {
          yield await getPage()
          for await (const _ of iterator) {
            yield await getPage()
          }
        } finally {
          closed = true
          settling?.close()
          unlisten()
          void iterator.return?.()
          close()
          await Promise.allSettled(subscriptions.map(subscription => subscription.unsubscribe()))
        }
      }
    }
  },
  Media: {
    _id: (parent) => parent._id,
    categories: (parent) => parent.categories ?? [],
    episodes: async (parent) => {
      // Cluster ids name materialized episode lists. A handle's own uri is not a cluster id,
      // so nested handles return no episodes without walking a whole series.
      return await episodesOf(String(parent._id ?? '')) as unknown as NonNullable<typeof parent.episodes>
    },
    // The viewer's language first, and only here: the stored order, which merges, links and every source read, is every
    // viewer's. A synopsis in it replaces the others, which the title page would otherwise outweigh with a longer one.
    titles: (parent) => translationFirst(parent.titles ?? [], heldViewerLanguages().language),
    descriptions: (parent, args) =>
      parent.descriptions && synopsesIn(parent.descriptions, heldViewerLanguages().language).slice(0, args.input?.count || undefined)
        .map(item => ({ ...item, description: descriptionAs(item.description, args.input?.type) })),
    shortDescriptions: (parent, args) =>
      parent.shortDescriptions && synopsesIn(parent.shortDescriptions, heldViewerLanguages().language).slice(0, args.input?.count || undefined)
        .map(item => ({ ...item, shortDescription: descriptionAs(item.shortDescription, args.input?.type) })),
    handles: (parent) => parent.handles ?? [],
  }
} satisfies Resolvers
