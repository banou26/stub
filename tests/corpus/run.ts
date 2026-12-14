// Shared case loader, adapter contract and checks for episode identity and containment.
import { readFileSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  validateCase,
  type CorpusCase, type CorpusClaim, type CorpusEpisode, type CorpusEpisodeRange, type CorpusIncludes,
  type CorpusMedia,
} from './types'

/**
 * What an implementation has to provide, and deliberately nothing more.
 *
 * Seven methods, none of which names a mechanism. A store is free to cluster through a union-find, a
 * graph database, merge plugins or anything else: the corpus only ever asks who ended up with whom,
 * what holds what, and which two rows are one episode.
 *
 * `upsert` takes the whole case in ONE call and is expected to return once the store has settled,
 * including any pass the app would run before a page is built. A store that merges lazily does that
 * work here.
 *
 * `clusters` returns EVERY cluster the store holds, each as its member uris. A uri that was never
 * merged with anything comes back as a cluster of one, because "this row stands alone" is an answer
 * the corpus asserts as often as "these two are together".
 *
 * `episodesOf` returns how many DISTINCT episode numbers the cluster holding that uri would draw,
 * which is the number a page renders as rows.
 *
 * A STORE THAT LACKS ONE OF THESE CONCEPTS RETURNS AN EMPTY RESULT AND NEVER THROWS. An empty answer
 * is readable as "this store cannot hold that fact", which a case can be marked `pending` against; a
 * throw is a broken adapter, and the two must not look alike.
 */
export type CorpusStore = {
  reset(): Promise<void>
  upsert(rows: CorpusMedia[], claims: CorpusClaim[], episodes?: CorpusEpisode[]): Promise<void>
  clusters(): Promise<string[][]>
  episodesOf(uri: string): Promise<number>
  /**
   * The uris this row's cluster is attached to AS A CONTAINER: every whole it is a part of, expanded
   * to every member of the whole's own cluster, so a run that is part of a show names every id that
   * show has. Never includes the row's own cluster. Empty when the row is part of nothing.
   */
  containersOf(uri: string): Promise<string[]>
  /**
   * Every INCLUDES edge naming this uri, as the container or as the run, with the range when the
   * store knows which of the container's episodes the run is. Empty when the store holds no INCLUDES.
   */
  includesOf(uri: string): Promise<CorpusIncludes[]>
  /**
   * The other episode rows this store would draw as the SAME broadcast episode, never including the
   * uri asked about. Empty when the row stands alone, which is the right answer for an inserted
   * special.
   */
  episodePairsOf(episodeUri: string): Promise<string[]>
}

const CASES_DIR = join(dirname(fileURLToPath(import.meta.url)), 'cases')

export type LoadedCase = { file: string, corpusCase: CorpusCase }

/** Every case file, parsed and validated. A malformed file throws here, naming the exact path. */
export const loadCases = (): LoadedCase[] =>
  readdirSync(CASES_DIR)
    .filter(file => file.endsWith('.json'))
    .sort()
    .map(file => ({
      file,
      corpusCase: validateCase(JSON.parse(readFileSync(join(CASES_DIR, file), 'utf8')), file),
    }))

const clusterHolding = (clusters: string[][], uri: string): string[] =>
  clusters.find(cluster => cluster.includes(uri)) ?? []

const describeRange = (range: CorpusEpisodeRange): string =>
  `${range.fromStart}..${range.fromEnd} onto ${range.toStart}..${range.toEnd}`

const describeIncludes = (edge: CorpusIncludes): string =>
  `${edge.container} holds ${edge.run}${edge.range ? ` at ${describeRange(edge.range)}` : ' with no range'}`

const sameRange = (a: CorpusEpisodeRange, b: CorpusEpisodeRange): boolean =>
  a.fromStart === b.fromStart && a.fromEnd === b.fromEnd && a.toStart === b.toStart && a.toEnd === b.toEnd

const list = (values: string[]): string => values.length ? values.join(', ') : 'nothing'

/**
 * Everything the case asks that a cluster listing cannot answer: containment, ranges and episode
 * identity. Returns one line per broken promise, each naming the kind and what the store actually
 * said, because "PART_OF failed" is not a thing anybody can act on.
 *
 * The store is asked as it stands, so the caller drives the case first.
 *
 * The controls in relation-checks.test.ts feed each rule a deliberately incorrect answer.
 */
export const checkRelations = async (corpusCase: CorpusCase, store: CorpusStore, clusters: string[][]): Promise<string[]> => {
  const failures: string[] = []
  const { partOf, includes, episodePairs, episodeApart, unrelated } = corpusCase.expect

  for (const { part, whole } of partOf ?? []) {
    const containers = await store.containersOf(part)
    if (!containers.includes(whole)) {
      failures.push(`PART_OF: ${part} must be attached to ${whole} as a container. containersOf(${part}) is [${list(containers)}]`)
    }
    const cluster = clusterHolding(clusters, part)
    if (cluster.includes(whole)) {
      failures.push(`PART_OF MERGED: ${part} and ${whole} are one cluster and must not be, because a container holds the run and is not the run. Cluster is [${list(cluster)}]`)
    }
  }

  for (const edge of includes ?? []) {
    const held = await store.includesOf(edge.container)
    const actual = held.find(candidate => candidate.container === edge.container && candidate.run === edge.run)
    if (!actual) {
      failures.push(`INCLUDES: ${edge.container} must hold ${edge.run}. includesOf(${edge.container}) is [${list(held.map(describeIncludes))}]`)
      continue
    }
    if (edge.range && !(actual.range && sameRange(actual.range, edge.range))) {
      failures.push(
        `INCLUDES RANGE: ${edge.container} holds ${edge.run} at ${describeRange(edge.range)} and the store says `
        + `${actual.range ? describeRange(actual.range) : 'no range'}`
      )
    }
  }

  for (const { a, b } of episodePairs ?? []) {
    for (const [from, to] of [[a, b], [b, a]] as [string, string][]) {
      const paired = await store.episodePairsOf(from)
      if (!paired.includes(to)) {
        failures.push(`EPISODE_PAIR: ${from} and ${to} are one broadcast episode. episodePairsOf(${from}) is [${list(paired)}]`)
      }
    }
  }

  for (const { a, b } of episodeApart ?? []) {
    for (const [from, to] of [[a, b], [b, a]] as [string, string][]) {
      const paired = await store.episodePairsOf(from)
      if (paired.includes(to)) {
        failures.push(`EPISODE_WELD: ${from} and ${to} are two different episodes and must never be one row. episodePairsOf(${from}) is [${list(paired)}]`)
      }
    }
  }

  for (const uri of unrelated ?? []) {
    const cluster = clusterHolding(clusters, uri)
    if (cluster.length > 1) failures.push(`UNRELATED MERGED: ${uri} must stand alone and its cluster is [${list(cluster)}]`)
    const containers = await store.containersOf(uri)
    if (containers.length) failures.push(`UNRELATED ATTACHED: ${uri} must be part of nothing and containersOf(${uri}) is [${list(containers)}]`)
    const held = await store.includesOf(uri)
    if (held.length) failures.push(`UNRELATED HELD: ${uri} must be in no INCLUDES and includesOf(${uri}) is [${list(held.map(describeIncludes))}]`)
    // the other direction, which is the half a row's own answers cannot see: nothing in the case may
    // point AT a row that is supposed to stay a lone badge
    for (const row of corpusCase.rows) {
      if (row.uri === uri) continue
      if ((await store.containersOf(row.uri)).includes(uri)) {
        failures.push(`UNRELATED HOLDS: ${row.uri} is attached to ${uri}, which must hold nothing in this case`)
      }
    }
  }

  return failures
}
