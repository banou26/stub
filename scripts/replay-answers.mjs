#!/usr/bin/env node
/**
 * Replay a recorded `Answer` log into a fresh graph, run the merge on it, and print what each made of it.
 *
 *   npm run corpus:replay -- --limit 800        # about one page, the step 1b measurement
 *   npm run corpus:replay                       # the whole file, which is a season
 *   npm run corpus:replay -- --file corpus/season/summer-2026/answers.jsonl
 *   npm run corpus:replay -- --dump <dir>       # and write every table as sorted lines
 *
 * WHY IT EXISTS. `ingestAnswers` is the one code path: the live hook hands it the rows a flush wrote
 * (`src/worker/graph/answers.ts`), and this hands it rows off a dump. There is no replay-only branch
 * to drift, so what a page did and what this prints are the same decomposition, the same field merge
 * and the same statements. What it adds over the unit suite is SHAPE: 24 real sources, nested nodes
 * four deep, handles that name no node, and the row counts a page actually produces.
 *
 * WHAT IT PRINTS. The ingest report (`rows in`, `ms`, what was written per table, the quarantine and
 * its reasons, the foreign nested episodes the owner rule declines), then a second ingest of the same
 * rows, which must report nothing: that is the idempotence contract of 4.2 step 3.
 * Then the merge: the scheduler's `DEFAULT_PLUGINS` run in passes until one applies
 * nothing, which is the fixed point a page settles at, and the row count of every table.
 *
 * WHAT `--dump DIR` WRITES. Three files of `<Table> <row as JSON>` lines, sorted, so two commits
 * compare with `diff` or a hash:
 *
 *   all.jsonl        every row of every table, every column
 *   noversion.jsonl  the same without the writer's `version` stamp and `Answer.at`: the stamp moves
 *                    whenever `AGGREGATE_VERSION` does and `at` with the clock, so this is the one
 *                    that two sound commits keep equal
 *   episodes.jsonl   each cluster's episode list, every `Slot` row and every `FILLS` edge, without
 *                    the stamp
 *
 * HOW IT LOADS THE ENGINE. Node strips types only, and the tree uses enums and extensionless imports,
 * so the modules are loaded through one vite module runner, the way the unit suite loads them, and
 * share one module graph. No build step stands between this and the modules the tests use.
 */
import { createReadStream, existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { createInterface } from 'node:readline'
import { createHash } from 'node:crypto'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

import { createServer, createServerModuleRunner } from 'vite-plus'

const ROOT = fileURLToPath(new URL('..', import.meta.url))

// a pass already iterates to its own cap, so a second pass that still changes something is a merge
// that does not converge, and a third would only hide it
const MAX_PASSES = 3

const { values: { file: FILE, limit, dump: DUMP } } = parseArgs({
  options: {
    file: { type: 'string', default: 'corpus/season/summer-2026/answers.jsonl' },
    limit: { type: 'string' },
    dump: { type: 'string' },
  },
})
const LIMIT = limit === undefined ? Infinity : Number(limit)
if (limit !== undefined && (!Number.isSafeInteger(LIMIT) || LIMIT < 1)) {
  console.error('--limit must be a positive integer')
  process.exit(1)
}
if (DUMP === '') {
  console.error('--dump needs a directory')
  process.exit(1)
}

if (!existsSync(FILE)) {
  console.error(`no answer log at ${FILE}. Record one with \`npm run corpus:walk\`, or pass --file.`)
  process.exit(1)
}

// streamed rather than read whole: a season is hundreds of MB and `--limit` stops early
const rows = []
let skipped = 0
const lines = createInterface({ input: createReadStream(FILE), crlfDelay: Infinity })
for await (const line of lines) {
  if (rows.length >= LIMIT) break
  if (!line.trim()) continue
  try {
    rows.push(JSON.parse(line))
  } catch {
    // the walk appends as it goes, so the last line of a file being written is routinely half a row
    skipped += 1
  }
}
lines.close()

const server = await createServer({
  root: ROOT,
  configFile: false,
  logLevel: 'error',
  appType: 'custom',
  server: { middlewareMode: true, hmr: false, ws: false },
})
const runner = createServerModuleRunner(server.environments.ssr, { hmr: false })
const load = path => runner.import(resolve(ROOT, path))

const { setGraphEnabled, closeGraph } = await load('src/worker/graph/engine.ts')
const { replayAnswers } = await load('src/worker/graph/ingest.ts')
const { graphCounts } = await load('src/worker/graph/counts.ts')
const { runPlugins } = await load('src/worker/graph/plugins/runner.ts')
const { DEFAULT_PLUGINS } = await load('src/worker/graph/scheduler.ts')
const schema = await load('src/worker/graph/schema.ts')

setGraphEnabled(true)

const print = (label, report) => {
  console.log(`${label}: ${report.answers} rows in, ${report.ms} ms`)
  const written = Object.entries(report.written).filter(([, total]) => total > 0)
  console.log(`  written: ${written.length ? written.map(([table, total]) => `${table} ${total}`).join(', ') : 'nothing'}`)
  console.log(`  changed: media ${report.changed.media.length}, claims ${report.changed.claims.length}, episodes ${report.changed.episodes.length}, raw-only ${report.changed.raw.length}`)
  console.log(`  declined foreign nested episodes: ${report.declinedEpisodes}, handles naming no node: ${report.handlesWithNoNode}`)
  const reasons = new Map()
  for (const entry of report.quarantined) reasons.set(entry.reason, (reasons.get(entry.reason) ?? 0) + 1)
  console.log(`  quarantined: ${report.quarantined.length}${reasons.size ? ` (${[...reasons].map(([reason, total]) => `${total} x ${reason}`).join(', ')})` : ''}`)
  for (const entry of report.quarantined.slice(0, 5)) console.log(`    ${entry.uri || '<no uri>'}: ${entry.reason}`)
}

console.log(`${FILE}: ${rows.length} rows read${skipped ? `, ${skipped} unparsable line(s) skipped` : ''}`)
print('first pass', await replayAnswers(rows))
// the control: the same rows again must write nothing, or a recorded page is not replayable
const second = await replayAnswers(rows)
print('second pass', second)
if (Object.values(second.written).some(total => total > 0)) {
  console.error('replaying the same answers wrote more rows')
  process.exitCode = 1
}

for (let passes = 1; ; passes += 1) {
  const pass = await runPlugins(DEFAULT_PLUGINS, { reason: 'manual' }, { audit: false })
  console.log(`merge pass ${passes}: ${pass.iterations} iterations, ${pass.changes.length} changes, ${pass.ms} ms`)
  for (const run of pass.runs.filter(entry => entry.failed !== undefined)) {
    console.error(`  failed: ${run.id} (iteration ${run.iteration}): ${run.failed}`)
    process.exitCode = 1
  }
  for (const anomaly of pass.anomalies) console.log(`  ${anomaly.rule}: ${anomaly.detail}`)
  if (!pass.changes.length) break
  if (passes === MAX_PASSES) {
    console.error(`the merge still changed ${pass.changes.length} rows on pass ${passes}, so it has no fixed point`)
    process.exitCode = 1
    break
  }
}

const counts = await graphCounts()
console.log('tables:')
for (const [table, total] of Object.entries(counts)) {
  if (total) console.log(`  ${table} ${total}`)
}
console.log(`  (empty: ${Object.entries(counts).filter(([, total]) => !total).map(([table]) => table).join(', ')})`)

// A table's columns, read off its DDL: the body inside the outer parentheses, split on the commas at
// depth zero, with `//` comments dropped. A rel table's `FROM a TO b` pairs come out as parts too.
const partsOf = statement => {
  const body = statement.slice(statement.indexOf('(') + 1, statement.lastIndexOf(')'))
    .split('\n').map(line => line.replace(/\/\/.*$/, '')).join(' ')
  const parts = []
  let depth = 0
  let current = ''
  for (const char of body) {
    if (char === '(') depth += 1
    if (char === ')') depth -= 1
    if (char === ',' && depth === 0) {
      parts.push(current)
      current = ''
    } else current += char
  }
  parts.push(current)
  return parts.map(part => part.trim()).filter(Boolean)
}

// exactly the order a bare `sort()` gives (UTF-16 code units of the string form): dumps taken before
// the comparator was named sort this way, and a hash compared across them must not move
const byText = (a, b) => (String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0)

// a Map's entries sorted and a bigint as a number, so the same row prints the same bytes
const stable = value => JSON.stringify(value, (key, entry) => (entry instanceof Map ? Object.fromEntries([...entry].sort(byText)) : typeof entry === 'bigint' ? Number(entry) : entry))

const without = (row, drop) => Object.fromEntries(Object.entries(row).filter(([key]) => !drop(key)))

const dumpTables = async () => {
  const { query } = await schema.graphReady()
  const out = { all: [], noversion: [], episodes: [] }
  const keyOf = new Map()
  for (const statement of [...schema.SOURCE_NODE_TABLES, ...schema.PLUGIN_NODE_TABLES]) {
    const table = schema.tableNameOf(statement)
    const columns = partsOf(statement).map(part => part.split(/\s+/)[0])
    keyOf.set(table, columns[0])
    const result = await query(`MATCH (n:${table}) RETURN ${columns.map(column => `n.${column} AS ${column}`).join(', ')}`)
    for (const row of result) {
      const kept = without(row, key => key === 'version' || (table === 'Answer' && key === 'at'))
      out.all.push(`${table} ${stable(row)}`)
      out.noversion.push(`${table} ${stable(kept)}`)
      if (table === 'Cluster') out.episodes.push(`Cluster.episodes ${stable({ id: row.id, episodes: row.episodes })}`)
      if (table === 'Slot') out.episodes.push(`Slot ${stable(kept)}`)
    }
  }
  for (const statement of [...schema.SOURCE_REL_TABLES, ...schema.PLUGIN_REL_TABLES]) {
    const table = schema.tableNameOf(statement)
    const parts = partsOf(statement)
    const columns = parts.filter(part => !part.startsWith('FROM ')).map(part => part.split(/\s+/)[0])
    for (const [, from, , to] of parts.filter(part => part.startsWith('FROM ')).map(part => part.split(/\s+/))) {
      const result = await query(`MATCH (a:${from})-[e:${table}]->(b:${to}) RETURN a.${keyOf.get(from)} AS _from, b.${keyOf.get(to)} AS _to${columns.map(column => `, e.${column} AS ${column}`).join('')}`)
      for (const row of result) {
        const kept = without(row, key => key === 'version')
        out.all.push(`${table} ${stable(row)}`)
        out.noversion.push(`${table} ${stable(kept)}`)
        if (table === 'FILLS') out.episodes.push(`FILLS ${stable(kept)}`)
      }
    }
  }
  return out
}

if (DUMP) {
  mkdirSync(DUMP, { recursive: true })
  for (const [name, list] of Object.entries(await dumpTables())) {
    list.sort(byText)
    const text = list.length ? `${list.join('\n')}\n` : ''
    writeFileSync(resolve(DUMP, `${name}.jsonl`), text)
    console.log(`${name}.jsonl: ${list.length} lines, sha256 ${createHash('sha256').update(text).digest('hex')}`)
  }
}

await closeGraph()
await runner.close()
await server.close()
