// A source's answers as the worker takes them in (`ingestPlugin` in src/worker/extractor.ts): the older store's rows and
// episodes as its two inserters write them, and the same answers through the log's ingest into the graph.
import type { Media } from '../../../src/generated/schema/types.generated'

import { replayAnswers } from '../../../src/worker/graph/ingest'
import { resetPassState, runPlugins } from '../../../src/worker/graph/plugins/runner'
import { DEFAULT_PLUGINS } from '../../../src/worker/graph/scheduler'
import { GRAPH_NODE_TABLES, graphReady } from '../../../src/worker/graph/schema'
import { recursivelyUnwrapMediaHandles } from '../../../src/worker/store/aggregate'
import { resetStore, upsertEpisodes, upsertMedia } from '../../../src/worker/store/db'
import { handleClaims, legacyKept, normalizeToStoreMedia } from '../../../src/worker/store/normalize'
import { answer } from './graph/plugins/fixtures'

export const land = async (...answers: Media[]) => {
  const rows = legacyKept(answers.flatMap(recursivelyUnwrapMediaHandles))
  await upsertMedia(rows.map(normalizeToStoreMedia), handleClaims(rows))
  const episodes = rows.flatMap(row => row.episodes ?? [])
  if (episodes.length) await upsertEpisodes(episodes as never, [])
  await replayAnswers(await Promise.all(answers.map(media => answer('media', media))))
}

/** The graph's passes run to a fixed point: its own clusters, which `clusterRunsOf` reads. */
export const joinInGraph = async () => {
  for (let pass = 0; pass < 8; pass++) {
    if (!(await runPlugins(DEFAULT_PLUGINS, { reason: 'manual' })).changes.length) return
  }
}

/** Both stores emptied: the graph engine stays open for the file, so its rows would carry from case to case. */
export const resetStores = async () => {
  resetStore()
  const { query } = await graphReady()
  for (const table of GRAPH_NODE_TABLES) await query(`MATCH (n:${table}) DETACH DELETE n`)
  resetPassState()
}
