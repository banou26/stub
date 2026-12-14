/**
 * Confirm that a plain page starts the graph without exposing its export hooks. Then open a media
 * page with `?export=answers` and compare the answer log with the rows actually ingested. A log
 * full of answers with no Media or CLAIMS rows means the ingest rejected the page.
 *
 * Run it from inside the repo, against a `vp build` output:
 *   node_modules/.bin/vp build && node scripts/check-graph-engine.mjs
 */
import { createReadStream, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { extname, join, normalize } from 'node:path'

import { probeBrowser } from './probe-browser.mjs'

const ROOT = new URL('../build/', import.meta.url).pathname
// Mushoku Tensei season 1, as `getRoutePath(Route.MEDIA, { uri })` spells it (`src/router/path.ts`):
// one real uri that most of the 25 sources can answer about, so the fan-out is a real one.
const ANSWER_URI = 'ag:(anilist:108465)'
const TYPES = {
  '.css': 'text/css',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.json': 'application/json',
  '.map': 'application/json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.wasm': 'application/wasm',
  '.woff2': 'font/woff2',
}

const fileFor = (pathname) => {
  const candidate = join(ROOT, normalize(pathname).replace(/^(\.\.[/\\])+/, ''))
  try {
    if (statSync(candidate).isFile()) return candidate
  } catch {}
  // clean URLs: a route with no extension falls back to the app shell, as Pages does
  return extname(pathname) ? undefined : join(ROOT, 'index.html')
}

await using server = createServer((request, response) => {
  const file = fileFor(new URL(request.url, 'http://localhost').pathname)
  if (!file) {
    response.writeHead(404).end()
    return
  }
  response.setHeader('content-type', TYPES[extname(file)] ?? 'application/octet-stream')
  createReadStream(file).pipe(response)
})
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
const origin = `http://127.0.0.1:${server.address().port}`

await using browser = await probeBrowser()

const failures = []

const unflagged = await browser.newPage()
const started = Date.now()
const ready = unflagged.waitForEvent('console', {
  predicate: message => message.text().includes('graph: engine ready'),
  timeout: 60_000,
}).catch(() => null)
await unflagged.goto(origin, { waitUntil: 'domcontentloaded' })
const message = await ready
if (message) console.log(`"${message.text()}" after ${Date.now() - started} ms`)
else failures.push('the default load never logged "graph: engine ready"')
const exposed = await unflagged.evaluate(() =>
  ['__stubExportAnswers', '__stubExportAsks', '__stubGraphCounts', '__stubGraphQL'].filter(name => name in window))
if (exposed.length) failures.push(`unexpected hooks on a plain page: ${exposed.join(', ')}`)
await unflagged.close()

/**
 * The absence of `window.__stubExportAnswers` is what tells the caller the flag never reached the
 * app, so it is waited for separately from the rows: a page that installed nothing and a page whose
 * sources answered nothing are different failures and are reported as such.
 */
const answersArm = async (route, waitMs) => {
  const context = await browser.newContext()
  const page = await context.newPage()
  const errors = []
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()) })

  const started = Date.now()
  await page.goto(`${origin}${route}?export=answers`, { waitUntil: 'domcontentloaded' })
  const installed = await page
    .waitForFunction(() => typeof window.__stubExportAnswers === 'function', null, { timeout: 15000 })
    .then(() => true)
    .catch(() => false)

  const read = () => page.evaluate(async () => {
    try {
      const started = performance.now()
      const rows = await window.__stubExportAnswers()
      // the read is a worker round trip plus every row crossing it as a string: the number step 1b's
      // tee has to fit beside, measured rather than assumed
      const ms = Math.round(performance.now() - started)
      // the same flush answers both, so the counts can never describe a log the page has not seen
      const counts = typeof window.__stubGraphCounts === 'function' ? await window.__stubGraphCounts() : undefined
      const compare = (a, b) => (a < b ? -1 : a > b ? 1 : 0)
      return { ms, counts, rows: rows.length, bytes: rows.reduce((total, row) => total + row.raw.length, 0), origins: [...new Set(rows.map(row => row.origin))].sort(compare), kinds: [...new Set(rows.map(row => row.kind))].sort(compare) }
    } catch (error) {
      return { failed: String(error?.message ?? error) }
    }
  })

  let first
  let last = { rows: 0, bytes: 0, origins: [], kinds: [] }
  while (installed && Date.now() - started < waitMs) {
    const outcome = await read()
    // a read that failed is kept only until one succeeds: early in a cold load the worker is still
    // booting, and ending the arm on that would report a failure the next second would not have
    last = { ...last, ...outcome, failed: outcome.failed }
    if (outcome.rows > 0) { first ??= Date.now() - started; break }
    await page.waitForTimeout(1000)
  }
  // the first row says the path works; the rest of the window says what a fan-out costs
  if (first) {
    await page.waitForTimeout(Math.max(0, waitMs - (Date.now() - started)))
    last = { ...last, ...await read() }
  }
  await context.close()
  return { installed, first, ...last, errors }
}

const answers = await answersArm(`/media/${ANSWER_URI}`, 30000)
console.log(`with ?export=answers on /media/${ANSWER_URI}:`)
console.log(`  window.__stubExportAnswers: ${answers.installed ? 'installed' : 'NEVER INSTALLED'}`)
console.log(`  rows ${answers.rows}, ${answers.bytes} bytes of raw, first row after ${answers.first ?? '-'} ms, read back in ${answers.ms ?? '-'} ms`)
if (answers.failed) console.log(`  the page could not read the log: ${answers.failed}`)
console.log(`  kinds: ${answers.kinds.join(', ') || 'none'}`)
console.log(`  origins (${answers.origins.length}): ${answers.origins.join(', ') || 'none'}`)
const counts = answers.counts ?? {}
const filled = Object.entries(counts).filter(([, total]) => total > 0)
console.log(`  tables: ${filled.map(([table, total]) => `${table} ${total}`).join(', ') || 'none'}`)
if (!answers.installed) failures.push('the flagged load never installed window.__stubExportAnswers')
if (answers.failed) failures.push(`window.__stubExportAnswers threw: ${answers.failed}`)
if (answers.installed && !answers.failed && !answers.counts) failures.push('the flagged load never installed window.__stubGraphCounts')
// the ingest is the point of the arm, not the log: a page whose sources answered must produce rows
// and the claims between them, and zero on either is a tee that ran and wrote nothing
if (answers.rows && !(counts.Media > 0)) failures.push(`the log filled but Media is ${counts.Media ?? 'absent'}`)
if (answers.rows && !(counts.CLAIMS > 0)) failures.push(`the log filled but CLAIMS is ${counts.CLAIMS ?? 'absent'}`)
if (answers.installed && !answers.failed && !answers.rows) {
  // this machine could not complete the arm: say so with what the page reported, rather than
  // asserting something weaker that a session with no network would also pass
  failures.push(`no Answer row after 30 s of a real fan-out${answers.errors.length ? `, console errors: ${JSON.stringify(answers.errors.slice(0, 3))}` : ', and the page logged no error'}`)
}

if (failures.length) {
  for (const failure of failures) console.log(`FAIL: ${failure}`)
  process.exitCode = 1
}
if (!process.exitCode) console.log('PASS: the graph starts on an ordinary page and the requested answer log matches its ingest')
