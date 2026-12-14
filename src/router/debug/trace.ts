// The trace contract as the PAGE sees it, plus the one place this page reaches the worker.
//
// The bundle type is written out here rather than imported from the worker half. Two reasons, both
// load bearing: the two halves were built at the same time against one agreed shape, so neither can
// import the other's types, and `src/worker.ts` spawns a Worker and awaits an osra handshake AT
// MODULE SCOPE, so a page that statically imports it cannot be rendered in a test at all. The import
// below is therefore dynamic and happens only when a trace is actually asked for.

import { getRoutePath, Route } from '../path'

/** The cluster a uri reached, named three ways because a bug report quotes whichever it has. */
export type TraceResolved = {
  clusterId: string
  aggUri: string
  scope: string
  kind: string | null
  /**
   * The clusters this address ALSO reaches and this bundle is not about: an `ag:(a,b)` whose members
   * sit in two clusters resolves to one, and the other's members are absent from `members`. Optional
   * because a worker build without it sends nothing here, never because it may be skipped.
   */
  otherClusters?: string[]
}

/** An empty graph, an unanswered uri or a row still waiting to be clustered. */
export type TraceReason = 'no-row' | 'no-cluster' | 'graph-empty'

/** One uri the cluster carries. `via` says how it got in, `owned` whether this cluster owns the row. */
export type TraceMember = {
  uri: string
  origin: string
  owned: boolean
  scope: string | null
  title: string | null
  episodeCount: number | null
  countKind: string | null
  startDate: string | null
  via: 'member' | 'placeholder'
}

/** A CLAIMS row: an origin's own statement, straight from the answer that carried it. Never derived. */
export type TraceClaim = {
  fromUri: string
  toUri: string
  kind: string
  claimer: string
  provenance: string
  answerSeq: number
  targetScope: string | null
  key: string
}

/**
 * A LINK row, active or REFUSED.
 *
 * A refused row is the most valuable one in the bundle, because the question a reader arrives with is
 * usually "why is this not here", so nothing here is filtered by status. `evidence` and `gates` stay
 * JSON STRINGS: their content is per rule, and the page parses them for display rather than the
 * bundle reshaping them. `supports` names the edge keys this link was derived from, which is the
 * descent the inspector walks.
 */
export type TraceLink = {
  fromUri: string
  toUri: string
  kind: string
  status: string
  by: string
  reason: string
  confidence: number | null
  version: number | null
  evidence: string | null
  supports: string[]
  gates: string | null
  key: string
}

/**
 * A run attached to a container, with who attached it and on what evidence.
 *
 * `supports` is optional here and required on the worker's own type: it arrived with the read layer
 * after this contract was agreed, and an optional field means the page renders it when it is there
 * without refusing a bundle that predates it.
 */
export type TraceAttachment = {
  runUri: string
  containerUri: string
  via: string
  by: string
  evidence: string | null
  supports?: string[]
}

/** One episode filling a slot: which uri, from which origin, and by which rule (`via`). */
export type TraceFill = {
  episodeUri: string
  origin: string
  via: string
  by: string
  number: number | null
  supports: string[]
}

/** One slot of the cluster, in the order the cluster itself holds them. */
export type TraceSlot = {
  slotId: string
  number: number | null
  title: string | null
  fills: TraceFill[]
}

/** An EPISODE_LINK row, active or refused, carrying both ends' numbers so a pairing reads at a glance. */
export type TraceEpisodeLink = {
  fromUri: string
  toUri: string
  kind: string
  status: string
  by: string
  reason: string
  fromNumber: number | null
  toNumber: number | null
  evidence: string | null
  supports: string[]
  key: string
}

/**
 * A HAS_EPISODE row: one source's own episode list, as one edge per episode.
 *
 * Source truth, like a claim, and in the bundle for one reason: a `via: member` fill's `supports`
 * names exactly these keys, so with the table absent every such descent ended in "not in this
 * bundle". `answerSeq` carries it one step further, to the answer the list arrived in.
 */
export type TraceEpisodeSource = {
  fromUri: string
  toUri: string
  claimer: string
  answerSeq: number
  key: string
}

/** An episode level CLAIMS row. Same shape as a media claim, minus the target scope. */
export type TraceEpisodeClaim = {
  fromUri: string
  toUri: string
  kind: string
  claimer: string
  provenance: string
  answerSeq: number
  key: string
}

/** The run length the cluster settled on, with where it came from and how many origins agreed. */
export type TraceRunLength = {
  value: number | null
  from: string | null
  tier: string | null
  witnesses: number | null
}

/** A rule that fired on this cluster and did not like what it saw. */
export type TraceAnomaly = { rule: string, detail: string }

/**
 * One request to an origin and what came back. A declined ask is half the answer to "why is X
 * missing".
 *
 * `seq` is the ask's own sequence, which is what the page draws: `at` is null by contract (the `Ask`
 * table carries no timestamp) and a column that can never carry anything is not drawn at all.
 */
export type TraceAsk = {
  seq?: number
  origin: string
  outcome: string
  reason: string | null
  at: number | null
}

/** One stored answer, by sequence. A claim names a seq, and `traceAnswer` loads that answer's bytes. */
export type TraceAnswerRow = { seq: number, uri: string, origin: string, operation: string, bytes: number }

/**
 * Everything the page draws, for one asked uri, in one osra call.
 *
 * `resolved` null means the uri reached no cluster and `reason` says which of the four cases it was.
 * Nothing here is invented: a field the graph does not carry is null, so the page can render the word
 * null rather than something that looks like data.
 */
export type TraceBundle = {
  asked: string
  resolved: TraceResolved | null
  reason?: TraceReason
  members: TraceMember[]
  claims: TraceClaim[]
  links: TraceLink[]
  attachments: TraceAttachment[]
  episodes: TraceSlot[]
  episodeLinks: TraceEpisodeLink[]
  episodeClaims: TraceEpisodeClaim[]
  /** Optional for the same reason `cost` is: a worker build that does not send it refuses nothing. */
  episodeSources?: TraceEpisodeSource[]
  runLength: TraceRunLength
  anomalies: TraceAnomaly[]
  asks: TraceAsk[]
  answers: TraceAnswerRow[]
  counts: Record<string, number>
  /** What the bundle cost to build. Optional for the same reason `supports` above is. */
  cost?: { statements: number, ms: number }
}

/** What the page needs from the worker, and the only thing it asks of it. */
export type TraceApi = {
  traceGraph: (uri: string) => Promise<TraceBundle>
  traceAnswer: (seq: number) => Promise<unknown>
}


/** What a build with no trace layer gets told, in the words the page shows. */
export const NO_TRACE_LAYER =
  'this build of the worker exposes no traceGraph, so there is nothing to read a trace from'

const workerApi = async (): Promise<Partial<TraceApi>> =>
  await import('../../worker') as unknown as Partial<TraceApi>

/**
 * The bundle for one uri: an `ag:(...)` uri, a bare member uri, or a `cl:` cluster id.
 *
 * Refuses by throwing, and the two refusals are different: a worker that carries no trace layer says
 * so in `NO_TRACE_LAYER`, anything else is the worker's own error passed through untouched.
 */
export const loadTrace = async (uri: string): Promise<TraceBundle> => {
  const api = await workerApi()
  if (typeof api.traceGraph !== 'function') throw new Error(NO_TRACE_LAYER)
  return api.traceGraph(uri)
}

/**
 * The raw bytes of one stored answer, by sequence.
 *
 * Typed `unknown` on purpose: the worker half decides what an answer's bytes come back as, and the
 * inspector renders a string, a byte array, or a row object carrying its `raw`, without needing to be
 * told which. Refuses the same way `loadTrace` does.
 */
export const loadAnswer = async (seq: number): Promise<unknown> => {
  const api = await workerApi()
  if (typeof api.traceAnswer !== 'function') throw new Error(NO_TRACE_LAYER)
  return api.traceAnswer(seq)
}

/** The param the asked uri rides in, so a link into this page can be pasted into a bug report. */
export const TRACE_URI_PARAM = 'uri'

/** A shareable trace link contains only the requested uri. Every fresh tab builds its own graph. */
export const debugTracePath = (uri: string): string =>
  `${getRoutePath(Route.DEBUG_TRACE)}?${new URLSearchParams({ [TRACE_URI_PARAM]: uri })}`

// A navigation within the same tab can leave the original query behind. Keep trace links available
// on the next view when the tab was opened with `?trace=1`.
const OPENED_WITH = typeof location === 'undefined' ? '' : location.search

/** Merge the initial search with the current route. A route's explicit trace choice takes precedence. */
export const sessionSearch = (routeSearch = ''): string => {
  const merged = new URLSearchParams(OPENED_WITH)
  for (const [name, value] of new URLSearchParams(routeSearch)) merged.set(name, value)
  return merged.toString()
}

/** The asked uri read back out of a query string. Absent is the empty string, never undefined. */
export const traceUriFromSearch = (search: string): string =>
  new URLSearchParams(search).get(TRACE_URI_PARAM) ?? ''
