export const EXPORT_PARAM = 'export'
export const EXPORT_ANSWERS_VALUE = 'answers'

const asks = (url: string, value: string, base?: string): boolean => {
  try {
    return new URL(url, base).searchParams.getAll(EXPORT_PARAM).includes(value)
  } catch {
    return false
  }
}

/**
 * Whether this url asks for the ANSWER LOG export hook. Exactly `?export=answers`, never mere presence,
 * so a stray `?export=1` in a shared link cannot attach anything. Never throws: an unparseable url
 * reads false. `base` resolves a relative url, the same way `readPluginUris` takes one.
 */
export const readAnswersExportFlag = (url: string, base?: string): boolean => asks(url, EXPORT_ANSWERS_VALUE, base)

export const EXPORT_QUERY_VALUE = 'query'

/**
 * Whether this url asks for the GRAPHQL PROBE hook, exactly `?export=query`.
 *
 * Its own value on the same param, so a page can carry it beside the answer log's and neither reads
 * the other's flag. What it publishes is a way to put a document through the worker exactly as the
 * app's own client does, which is the only way to compare the two read stores on what they ANSWER
 * rather than on what a page happens to render.
 */
export const readQueryProbeFlag = (url: string, base?: string): boolean => asks(url, EXPORT_QUERY_VALUE, base)

export const STORE_PARAM = 'store'
export const STORE_LEGACY_VALUE = 'legacy'

/**
 * Whether this url carries the old store's opt out, `?store=legacy`. NO PAGE READS IT: every page
 * reads the graph, whatever its url, and this goes with the `?store` and `?graph` flags.
 *
 * It was inverted until 2026-09-13, when the graph became the store the app ships on: `?store=graph`
 * was the switch and its absence meant the old store. Anything written before that date describing
 * `?store=graph` as "turning the graph on" is describing the old default rather than a flag that
 * still does something, and `?store=graph` remains harmless because only the explicit opt out is read.
 *
 * ONLY THE EXACT OPT OUT COUNTS, never mere presence of the param, so a typo (`?store=legcy`,
 * `?store=1`) lands on the default rather than silently on the store being retired. That asymmetry is
 * deliberate: a page that quietly reads the old store looks like a page whose data is stale, which is
 * the hardest kind of wrong to notice.
 *
 * Never throws: an unparseable url reads as the default, the same as every other reader here.
 */
export const readsLegacyStore = (url: string, base?: string): boolean => {
  try {
    return new URL(url, base).searchParams.get(STORE_PARAM) === STORE_LEGACY_VALUE
  } catch {
    return false
  }
}

export const TRACE_PARAM = 'trace'
export const TRACE_VALUE = '1'

/**
 * Whether this url asks for the GRAPH TRACE link, exactly `?trace=1`.
 *
 * The trace page itself is a route and needs no flag: this is only about whether a media view puts a
 * link to it on screen, which is section 7.5's "behind `?trace=1` on the modal". Its own param rather
 * than a value on `export`, because the other three publish a window function to a walk while this
 * one is a link a person clicks. Never throws: an unparseable url reads false.
 */
export const readTraceFlag = (url: string, base?: string): boolean => {
  try {
    return new URL(url, base).searchParams.getAll(TRACE_PARAM).includes(TRACE_VALUE)
  } catch {
    return false
  }
}
