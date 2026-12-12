import type { YogaInitialContext } from 'graphql-yoga'
import type { Resolvers as MainThreadResolvers } from '../worker'
import type { RegisteredSource } from './plugin-sources'
import type { CatalogQueryContext, PluginSettingField, PluginValues, SubtitleQueryContext, ViewerLanguages } from '../plugin-api'

import { useDeferStream } from '@graphql-yoga/plugin-defer-stream'
import { createSchema, createYoga, useErrorHandler, useExecutionCancellation } from 'graphql-yoga'
import { expose } from 'osra'

import { typeDefs } from '../generated/schema/typeDefs.generated'
import { resolvers } from './resolvers'
import { configureRemoteExtractor, fetchRemoteCatalogItems, findRemoteSubtitles, loadRemoteSubtitle, registerRemoteExtractor, unregisterRemoteExtractor, remoteAccount, remoteCheck, remotePicker, remotePlayer, runRemoteCatalogAction, searchAgain, selectRemoteRelease, selectRemoteSubtitle } from './extractor'
import { setDisabledOrigins } from './disabled-origins'
import { holdPickedCountry } from '../sources/country'
import { holdViewerLanguages } from '../viewer-languages'
import { enableGraph, exportAnswers, exportAsks, graphCounts, setMergeOrder, setReadStore, traceAnswer, traceGraph } from './graph'
import { stubTrackerLink } from '../sources/stub/tracker'
import { fetchImdbTitleCredits } from '../sources/omdb/extractor'
import { fetchPerson, fetchPersonCreditsPage, type PersonCursors } from '../person'
import { searchScene } from '../scene/search'
import { readChapter } from '../sources/reading/pages'
import { fetch as upstreamFetch } from './fetch'
import { READING_SESSIONS } from './reading-sessions'

export type ServerContext = YogaInitialContext & {

}

export type UserContext = {

}

export const schema = createSchema<Omit<ServerContext, keyof YogaInitialContext>>({
  typeDefs,
  resolvers
})

export const yoga = createYoga<Omit<ServerContext, keyof YogaInitialContext>, UserContext>({
  schema,
  maskedErrors: false,
  plugins: [
    useErrorHandler(({ errors, context }) => {
      for (const error of errors) {
        console.error(new Error(`GQLError occurred on request: ${context.operationName}`, { cause: error }))
      }
    }),
    useDeferStream(),
    useExecutionCancellation()
  ]
})

export const osraResolvers = {
  handleRequest: (input: RequestInfo | URL, init?: RequestInit) =>
    yoga.handleRequest(new Request(input, init), {}),
  // The page owns the `?graph` flag and hands it over once, right after spawning the worker.
  // THE ONE PLACE THE LIVE PASS IS WIRED: `scheduler` is off by default so a caller driving
  // `runPlugins` itself can never race a pass woken by the bus (`./graph/index.ts`).
  setGraphEnabled: (enabled: boolean) => enableGraph(enabled, { scheduler: true }),
  // `?store=graph` IMPLIES `?graph`, and this is the one place that implication lives: a read path
  // over an engine nobody booted answers an empty page forever, and the failure looks like an empty
  // store rather than like a missing flag. The engine is awaited before the switch moves, so the
  // first read of the session cannot land between the two.
  setReadStore: async (store: 'graph' | 'legacy') => {
    if (store === 'graph') await enableGraph(true, { scheduler: true })
    setReadStore(store)
  },
  // the sources turned off in Settings, handed over before the page's first question and again on every change
  setDisabledSources: (origins: string[]) => setDisabledOrigins(origins),
  // the country picked in Settings, handed over the same way
  setPickedCountry: (country: string | undefined) => holdPickedCountry(country),
  // the merge order set in Settings, handed over before the engine boots and again on every change
  setMergeOrder: (order: string[]) => setMergeOrder(order),
  setViewerLanguages: (languages: ViewerLanguages) => holdViewerLanguages(languages),
  registerRemoteSource: async (port: MessagePort, pluginUri: string, values?: PluginValues): Promise<{ ok: { sources: RegisteredSource[], rejected: { origin: string, reason: string }[], settings: PluginSettingField[] } } | { error: string }> => {
    try {
      return { ok: await registerRemoteExtractor(port, pluginUri, values) }
    } catch (error) {
      return { error: error instanceof Error ? error.message : String(error) }
    }
  },
  unregisterRemoteSource: (pluginUri: string) => unregisterRemoteExtractor(pluginUri),
  configureRemoteSource: (pluginUri: string, values: PluginValues) => configureRemoteExtractor(pluginUri, values),
  // The answer log has no options: it is the whole log, ordered by seq, and a caller that wants a
  // subset filters it. A plugin source's answers stay in it, since they are rows about that user's
  // own plugin and the export is the user's own.
  exportAnswers: () => exportAnswers(),
  // The questions the app's own consumer asked through `similarMedia`, ordered by seq. Beside the
  // answer log because they answer opposite halves of one question: the answers say what a source
  // returned, the asks say what was asked and refused, which is the only record of a source that
  // returned nothing (7.3).
  exportAsks: () => exportAsks(),
  // The row count of every table, which is what the ingest of 4.2 produced from that log. Beside the
  // log rather than derived from it by a caller: the two are read in one round trip from the same
  // flush, so a page cannot see answers the ingest has not written yet.
  graphCounts: () => graphCounts(),
  // Section 7.5's panel, in ONE call per cluster. It answers a `reason` rather than throwing when the
  // flag is down or the graph is empty, unlike the three exports above: those are a walk's only way
  // to tell "off" from "empty", while the trace has a field for it and a panel that threw could not
  // draw the sentence saying which of the four it is.
  traceGraph: (uri: string) => traceGraph(uri),
  // and the one row the bundle deliberately leaves out, on demand: an `Answer`'s raw bytes.
  traceAnswer: (seq: number) => traceAnswer(seq),
  remotePicker: (origin: string) => remotePicker(origin),
  remotePlayer: (origin: string) => remotePlayer(origin),
  remoteAccount: (origin: string) => remoteAccount(origin),
  remoteCheck: (origin: string) => remoteCheck(origin),
  searchAgain: (origin: string) => searchAgain(origin),
  selectRemoteRelease: (origin: string, uris: string[], playing?: string) => selectRemoteRelease(origin, uris, playing),
  fetchRemoteCatalogItems: (origin: string, uris: string[], context?: CatalogQueryContext) => fetchRemoteCatalogItems(origin, uris, context),
  runRemoteCatalogAction: (origin: string, uri: string, actionId: string) => runRemoteCatalogAction(origin, uri, actionId),
  findRemoteSubtitles: (context: SubtitleQueryContext, origins?: string[]) => findRemoteSubtitles(context, origins),
  loadRemoteSubtitle: (origin: string, remoteTrackId: string) => loadRemoteSubtitle(origin, remoteTrackId),
  selectRemoteSubtitle: (origin: string, context: SubtitleQueryContext) => selectRemoteSubtitle(origin, context),
  // What only the page sees, for the stub tracker's list: the page starting, coming back online or
  // unlocking the list checks which FKN account is signed in, and the page coming back into view reads
  // the other devices' files (tracking/account-link.ts). An account change the worker hears itself.
  trackerCheck: () => stubTrackerLink().then(link => link.check()),
  trackerFocused: () => stubTrackerLink().then(link => link.focused()),
  // a picture's color code to trace.moe, over the worker's fetch so ./direct-fetch.ts decides the path
  searchScene: (code: string) => searchScene(code, upstreamFetch),
  fetchPerson: (uri: string, hintTitle?: string) => fetchPerson(uri, upstreamFetch, hintTitle),
  fetchPersonCreditsPage: (cursors: PersonCursors) => fetchPersonCreditsPage(cursors, upstreamFetch),
  fetchImdbTitleCredits: (imdbId: string) => fetchImdbTitleCredits(imdbId, upstreamFetch),
  // one read a try, with no backoff: the page asks a failed read again itself (RETRIES, src/components/reader/strip.ts).
  // `opened` for a chapter the viewer opened themselves, never for one read ahead: only then may a chapter its platform
  // did not open be read again on the viewer's own session (./reading-sessions.ts)
  readChapter: (uri: string, retry?: boolean, opened?: boolean) => readChapter(uri, upstreamFetch, retry, undefined, opened ? READING_SESSIONS : undefined),
}

export type Resolvers = typeof osraResolvers

void expose<MainThreadResolvers>(
  osraResolvers,
  {
    transport: globalThis,
    key: 'yoga'
  }
)
