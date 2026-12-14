/**
 * Count the Netflix episodes each season's media view receives through its own GraphQL subscription.
 * A second query checks which of those episodes include a synopsis. Optional CLICKS exercises the
 * same route through the relation cards a viewer would use.
 *
 * Run it from inside the repo, against a `vp build` output:
 *   node_modules/.bin/vp build && node scripts/check-netflix-episodes.mjs
 *
 * Env: SETTLE_MS (per document), ROUTES (semicolon separated uris; an aggregated uri carries commas), CONSOLE=1 to dump the page's
 * similarMedia lines, which is how every stop in this chain was found, and CLICKS for the walk below
 * (semicolon separated `startUri|card text|card text`), which is the only arm that measures what a
 * person actually does.
 */
import { createReadStream, readFileSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { extname, join, normalize } from 'node:path'

import { probeBrowser } from './probe-browser.mjs'

const ROOT = new URL('../build/', import.meta.url).pathname
const DEFAULT_ROUTES = [
  ['s3', 'ag:(anilist:178789,anizip:18727,cr:G24H1N3MP-GS00374452,jw:222366-490814,kitsu:49002,mal:59193,offline:mal-59193)'],
  ['s1', 'ag:(anilist:108465)'],
  ['s2', 'ag:(anilist:127720)'],
]
const ROUTES = process.env.ROUTES
  ? process.env.ROUTES.split(';').map((uri, index) => [`r${index}`, uri])
  : DEFAULT_ROUTES
const SETTLE_MS = Number(process.env.SETTLE_MS ?? 45_000)
const DUMP_CONSOLE = process.env.CONSOLE === '1'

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

const sourceOf = (file) => readFileSync(new URL(file, import.meta.url).pathname, 'utf-8')
const documentNamed = (file, name) => {
  const block = [...sourceOf(file).matchAll(/gql\(`([\s\S]*?)`\)/g)]
    .map(match => match[1])
    .find(entry => entry.includes(`subscription ${name}(`) || entry.includes(`fragment ${name} on`))
  if (!block) throw new Error(`no document named ${name} in ${file}: the client renamed it`)
  return block
}

const MEDIA_FRAGMENT = documentNamed('../src/worker/resolvers/media/fragment.ts', 'MediaFragment')
const EPISODE_FRAGMENT = documentNamed('../src/worker/resolvers/episode/fragment.ts', 'EpisodeFragment')
const MEDIA_MODAL = documentNamed('../src/router/home/media-details.tsx', 'GetMediaDetails')
const MODAL_DOCUMENT = [MEDIA_MODAL, MEDIA_FRAGMENT, EPISODE_FRAGMENT].join('\n')

// A PROBE, not the page: the client's own `EpisodeFragment` asks a handle node for its uri and
// nothing else, so it cannot express whether Netflix's own synopsis arrived (1d). This asks the same
// route for the fields that would carry one. The nf COUNT above is always read off the client's
// document; only the `described` column comes from here.
const PROBE_DOCUMENT = `
  subscription NetflixProbe($input: MediaInput!) {
    media(input: $input) {
      uri
      episodes {
        uri
        handles {
          node {
            uri
            origin
            episodeNumber
            titles { title }
            descriptions { description }
            thumbnails { url }
          }
        }
      }
    }
  }
`

await using browser = await probeBrowser()

const readRoute = async (name, uri) => {
  const context = await browser.newContext()
  const page = await context.newPage()
  const lines = []
  page.on('console', message => lines.push(message.text()))
  page.on('pageerror', error => lines.push(`pageerror: ${String(error?.message ?? error)}`))

  await page.goto(`${origin}/media/${uri}?export=query`, { waitUntil: 'domcontentloaded' })
  const installed = await page
    .waitForFunction(() => typeof window.__stubGraphQL === 'function', null, { timeout: 30_000 })
    .then(() => true)
    .catch(() => false)
  if (!installed) {
    await context.close()
    return { name, uri, installed: false, lines }
  }

  const result = await page.evaluate(async ([modal, probe, target, settleMs]) => {
    try {
      const answer = await window.__stubGraphQL(
        modal,
        { input: { uri: target }, descriptionInput: { type: 'HTML' } },
        { settleMs }
      )
      const detail = await window.__stubGraphQL(probe, { input: { uri: target } }, { settleMs: 8_000 })
      return { answer, detail }
    } catch (error) {
      return { failed: String(error?.message ?? error) }
    }
  }, [MODAL_DOCUMENT, PROBE_DOCUMENT, uri, SETTLE_MS])

  await context.close()

  const media = result.answer?.last?.data?.media
  const episodes = media?.episodes ?? []
  const originsOf = (episode) => (episode?.handles ?? []).map(handle => handle?.node?.origin).filter(Boolean)
  const counted = (want) => episodes.filter(episode => originsOf(episode).includes(want)).length
  return {
    name,
    uri,
    installed: true,
    failed: result.failed,
    media: media && {
      _id: media._id,
      uri: media.uri,
      handleUris: (media.handles ?? []).map(handle => `${handle.relation}:${handle.node?.uri}`),
    },
    episodes: episodes.length,
    nf: counted('nf'),
    // These sources distinguish missing Netflix episodes from an empty response.
    cr: counted('cr'),
    anizip: counted('anizip'),
    // 1d's probe: Netflix's own season endpoint is the only thing that describes an nf episode
    nfDescribed: (result.detail?.last?.data?.media?.episodes ?? []).filter(episode =>
      (episode?.handles ?? []).some(handle =>
        handle?.node?.origin === 'nf' && (handle?.node?.descriptions ?? []).some(entry => (entry?.description ?? '').trim())
      )
    ).length,
    nfProbed: (result.detail?.last?.data?.media?.episodes ?? []).filter(episode =>
      (episode?.handles ?? []).some(handle => handle?.node?.origin === 'nf')
    ).length,
    // WHICH Netflix episode landed on which row, by id. A count cannot tell a right placement from a
    // wrong one, and a wrong Netflix episode is worse than none: this is what a reader checks against
    // the season payload the id belongs to.
    nfMap: (result.detail?.last?.data?.media?.episodes ?? []).map((episode, index) => {
      const handle = (episode?.handles ?? []).map(entry => entry?.node).find(node => node?.origin === 'nf')
      return handle && `${index + 1}->${handle.uri}${handle.episodeNumber == null ? '' : `#${handle.episodeNumber}`} ${JSON.stringify(handle.titles?.[0]?.title ?? '')}`
    }).filter(Boolean),
    // THE CONTROL for the column above: an origin that does describe its episodes. A probe that
    // reports zero for both is a broken probe, not a missing synopsis.
    crDescribed: (result.detail?.last?.data?.media?.episodes ?? []).filter(episode =>
      (episode?.handles ?? []).some(handle =>
        handle?.node?.origin === 'cr' && (handle?.node?.descriptions ?? []).some(entry => (entry?.description ?? '').trim())
      )
    ).length,
    lines,
  }
}

const rows = []
for (const [name, uri] of ROUTES) rows.push(await readRoute(name, uri))

/**
 * What is on screen: the address, the title, the relation cards and the SOURCE BADGE of every
 * episode row. Evaluated in the page, so it reads the rendered DOM and never a document of our own.
 */
const READ_SCREEN = () => ({
  address: location.pathname + location.search,
  title: document.querySelector('.content > .header > .title')?.textContent ?? null,
  // the TEXT beside the href, because a walk names a card by what it reads and a walk that names one
  // the page does not draw has to be able to say what WAS drawn instead of only that it missed
  relations: [...document.querySelectorAll('a.relation-card')].map(node => ({
    href: node.getAttribute('href'),
    text: (node.textContent ?? '').replace(/\s+/g, ' ').trim(),
  })),
  episodes: [...document.querySelectorAll('.episodes > .episode')].map(node =>
    [...node.querySelectorAll('[title]')].map(entry => entry.getAttribute('title')).filter(Boolean)),
})

const tallyOf = (episodes) => {
  const tally = {}
  for (const sources of episodes) for (const source of new Set(sources)) tally[source] = (tally[source] ?? 0) + 1
  return tally
}

/** Wait until the screen stops changing, or `SETTLE_MS`, whichever comes first. */
const settle = async (page) => {
  const start = Date.now()
  let last = ''
  let stable = 0
  while (Date.now() - start < SETTLE_MS) {
    await page.waitForTimeout(3_000)
    const shot = await page.evaluate(READ_SCREEN)
    const key = JSON.stringify([shot.address, shot.episodes])
    stable = key === last ? stable + 1 : 0
    if (stable >= 3) break
    last = key
  }
  return await page.evaluate(READ_SCREEN)
}

/**
 * `CLICKS` is one walk per entry, `startUri|card text|card text`, the text being whatever the
 * relation card reads (wouter renders the href, playwright matches the text). The Netflix count is
 * read off the RENDERED EPISODE ROWS, with the Crunchyroll count beside it as the control: a walk
 * reporting zero for both has a broken reader, not a missing badge.
 */
const walks = []
for (const spec of (process.env.CLICKS ?? '').split(';').filter(Boolean)) {
  const [start, ...steps] = spec.split('|')
  const context = await browser.newContext({ viewport: { width: 1600, height: 1200 } })
  const page = await context.newPage()
  const lines = []
  page.on('console', message => lines.push(message.text()))
  page.on('pageerror', error => lines.push(`pageerror: ${String(error?.message ?? error)}`))
  await page.goto(`${origin}/media/${start}`, { waitUntil: 'domcontentloaded' })
  await page.waitForSelector('.episodes, .content > .header > .title', { timeout: 30_000 }).catch(() => {})
  const stops = [{ step: `open ${start}`, ...await settle(page) }]
  for (const step of steps) {
    const link = page.locator('a.relation-card').filter({ hasText: step }).first()
    const href = await link.getAttribute('href').catch(() => null)
    if (href === null) {
      const drawn = (stops[stops.length - 1]?.relations ?? []).map(card => card.text)
      console.log(`  no card reads ${JSON.stringify(step)}. The page draws: ${drawn.map(text => JSON.stringify(text)).join(', ') || '(no cards)'}`)
      stops.push({ step: `click ${step}`, missing: true, address: null, title: null, relations: [], episodes: [] })
      break
    }
    await link.scrollIntoViewIfNeeded()
    await link.click()
    await page.waitForTimeout(2_000)
    stops.push({ step: `click ${step}`, href, ...await settle(page) })
  }
  await context.close()
  walks.push({ spec, stops, lines })
}

const cell = (result) =>
  !result.installed ? 'NOT INSTALLED'
    : result.failed ? `THREW ${result.failed}`
      : !result.media ? 'NULL media'
        : `${result.nf} of ${result.episodes}`

console.log('')
console.log('| route | nf | cr | anizip | nf described |')
console.log('| --- | --- | --- | --- | --- |')
for (const row of rows) {
  console.log(`| ${row.name} | ${cell(row)} | ${row.cr} | ${row.anizip} | ${row.nfDescribed} of ${row.nfProbed} (cr control ${row.crDescribed}) |`)
}

for (const row of rows) {
  console.log(`\n[${row.name}] ${row.uri}`)
  console.log(`  _id ${row.media?._id} cluster ${row.media?.uri}`)
  console.log(`  handles: ${(row.media?.handleUris ?? []).join(' ')}`)
  console.log(`  nf episode map: ${(row.nfMap ?? []).join(' | ') || '(none)'}`)
  if (DUMP_CONSOLE) {
    const pattern = new RegExp(process.env.CONSOLE_GREP ?? 'DIAG|Netflix|netflix|nf:|unogs')
    const interesting = row.lines.filter(line => pattern.test(line))
    for (const line of interesting.slice(0, 400)) console.log(`    | ${line}`)
  }
}

if (walks.length) {
  console.log('')
  console.log('| walk | step | address | title | episodes | nf | cr (control) |')
  console.log('| --- | --- | --- | --- | --- | --- | --- |')
  for (const walk of walks) {
    for (const stop of walk.stops) {
      const tally = tallyOf(stop.episodes)
      const nf = Object.entries(tally).filter(([name]) => /netflix/i.test(name)).reduce((sum, [, n]) => sum + n, 0)
      const cr = Object.entries(tally).filter(([name]) => /crunchyroll/i.test(name)).reduce((sum, [, n]) => sum + n, 0)
      console.log(`| ${walk.spec.split('|')[0]} | ${stop.missing ? `${stop.step} NO SUCH CARD` : stop.step} | ${stop.address ?? '-'} | ${stop.title ?? '-'} | ${stop.episodes.length} | ${nf} | ${cr} |`)
    }
  }
  // the cards each stop drew, which is what the NEXT step of a walk has to name. Printed every run
  // rather than only on a miss, so one run maps a whole chain instead of one hop per run
  for (const walk of walks) {
    console.log(`\n[walk] ${walk.spec}`)
    for (const stop of walk.stops) {
      console.log(`  ${stop.step}: ${(stop.relations ?? []).map(card => JSON.stringify(card.text)).join(', ') || '(no cards)'}`)
    }
  }
}

// A WALK THAT COULD NOT BE WALKED IS NOT A RESULT. A card the page never drew reports as zero
// episodes on every row after it, which reads exactly like a missing badge and is a broken rig.
const unwalked = walks.filter(walk => walk.stops.some(stop => stop.missing))
if (unwalked.length) {
  console.log(`FAIL: ${unwalked.length} walk(s) named a relation card the page does not draw: ${
    unwalked.map(walk => walk.spec).join(' ; ')}`)
  process.exitCode = 1
}

const zeroed = rows.filter(row => !row.nf)
console.log('')
if (zeroed.length) {
  console.log(`FAIL: ${zeroed.length} of ${rows.length} route(s) show no Netflix episode on the graph store: ${zeroed.map(row => row.name).join(' ')}`)
  process.exitCode = 1
}
if (!process.exitCode) console.log('ok: every route shows Netflix episodes on the graph store')
