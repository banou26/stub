import type { Media } from '../../../src/generated/schema/types.generated'

import { flushAsks } from '../../../src/worker/graph/asks'
import { closeGraph } from '../../../src/worker/graph/engine'
import { replayAnswers } from '../../../src/worker/graph/ingest'
import { resetPassState, runPlugins } from '../../../src/worker/graph/plugins/runner'
import { DEFAULT_PLUGINS } from '../../../src/worker/graph/scheduler'
import { GRAPH_NODE_TABLES, graphReady } from '../../../src/worker/graph/schema'
import { answer } from './graph/plugins/fixtures'

/** Ingest source answers without running a pass, as a page can read them before the next pass. */
export const land = async (...answers: Media[]) => {
  await replayAnswers(await Promise.all(answers.map(media => answer('media', media))))
}

/** The graph's passes run to a fixed point: its own clusters, which `clusterRunsOf` reads. */
export const joinInGraph = async () => {
  for (let pass = 0; pass < 8; pass++) {
    if (!(await runPlugins(DEFAULT_PLUGINS, { reason: 'manual' })).changes.length) return
  }
  throw new Error('Graph did not settle in eight passes')
}

/** Drain the consumer's asynchronous log before clearing the tables for the next case. */
export const resetGraphRows = async () => {
  await flushAsks()
  const { query } = await graphReady()
  for (const table of GRAPH_NODE_TABLES) await query(`MATCH (n:${table}) DETACH DELETE n`)
  resetPassState()
}

/** An ask waiting for its key must not reopen the engine after teardown. */
export const closeAfterAsks = async () => {
  await flushAsks()
  await closeGraph()
}
