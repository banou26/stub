/**
 * The row count of every table, so a page can be asked what the ingest produced.
 *
 * Available with `?export=answers` as `window.__stubGraphCounts()`. Flush the answer log and
 * its ingest first so the counts include the rows still queued.
 *
 * It then waits out the PASS that flush woke, so the plugin tables of 2.2 are read at a fixed point
 * rather than half written: the flush ends in a `graph:changed`, which is a pass, and a count taken
 * between the two would report the ingest's rows with none of the rows they produce. With no
 * scheduler started the wait is free, since nothing is ever in flight.
 */
import { flushAnswers } from './answers'
import { passSettled } from './scheduler'
import { graphReady, GRAPH_NODE_TABLES, GRAPH_REL_TABLES } from './schema'

/** Every table of section 2, in creation order, with the number of rows or edges it holds. */
export const graphCounts = async (): Promise<Record<string, number>> => {
  await flushAnswers()
  await passSettled()
  const { query } = await graphReady()
  const counts: Record<string, number> = {}
  for (const table of GRAPH_NODE_TABLES) {
    const rows = await query(`MATCH (n:${table}) RETURN count(n) AS total`)
    counts[table] = Number(rows[0]?.total ?? 0)
  }
  for (const table of GRAPH_REL_TABLES) {
    const rows = await query(`MATCH ()-[e:${table}]->() RETURN count(e) AS total`)
    counts[table] = Number(rows[0]?.total ?? 0)
  }
  return counts
}
