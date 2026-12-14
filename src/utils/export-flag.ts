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
 * The query and answer hooks can be requested together by repeating the export parameter.
 */
export const readQueryProbeFlag = (url: string, base?: string): boolean => asks(url, EXPORT_QUERY_VALUE, base)

export const TRACE_PARAM = 'trace'
export const TRACE_VALUE = '1'

/**
 * Whether this url asks for the GRAPH TRACE link, exactly `?trace=1`.
 *
 * The flag controls the link on the media view. A direct visit to the trace page needs no flag.
 */
export const readTraceFlag = (url: string, base?: string): boolean => {
  try {
    return new URL(url, base).searchParams.getAll(TRACE_PARAM).includes(TRACE_VALUE)
  } catch {
    return false
  }
}
