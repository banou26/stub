import type { Answer, Preview } from '../src/preview'

import { siteOf, type Site } from '../src/site'
import { readPluginUris, writePluginUris } from '../src/utils/plugin-links'
import { nameSegment } from '../src/utils/slug'
import { routeMediaUri } from '../src/utils/uri'
import { expandPath, SHORT_PATH } from '../src/utils/share-link'
import { createPreview } from '../functions-lib/preview.js'
import frizbee from '../functions-lib/frizbee_wasm_bg.wasm'
import sacha from '../functions-lib/sacha_bg.wasm'

/** As much of an R2 bucket binding as the Function uses. */
type Bucket = {
  put: (key: string, value: ArrayBuffer, options: { httpMetadata: { contentType: string } }) => Promise<unknown>
  get?: (key: string) => Promise<{ body: ReadableStream<Uint8Array>, size: number } | null>
}

/** `STUB_SOURCES`, bound on the Pages project, is the private source store's bucket; unbound, nothing is kept there. */
type Env = { STUB_SOURCES?: Bucket }

type Context = { request: Request, next: () => Promise<Response>, waitUntil: (promise: Promise<unknown>) => void, env: Env }

const PACKAGE_INDEX = '/.well-known/fkn-package.json'

// The same bucket holds private source history. Only the fixed index and a single versioned
// filename can select a key, and both live under a separate public prefix.
const sitePackage = async (url: URL, method: string, bucket?: Bucket) => {
  const headers = new Headers({ 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' })
  const empty = (status: number) => new Response(null, { status, headers })
  const index = url.pathname === PACKAGE_INDEX
  const file = index ? 'fkn-package.json' : /^\/packages\/(stub-\d+\.\d+\.\d+-site\.\d+\.zip)$/.exec(url.pathname)?.[1]
  if (!file || (url.hostname !== 'stub.fkn.app' && url.hostname !== 'anime.fkn.app')) return empty(404)
  if (method !== 'GET' && method !== 'HEAD') {
    headers.set('Allow', 'GET, HEAD')
    return empty(405)
  }
  if (!bucket?.get) return empty(503)
  try {
    const object = await bucket.get(`public/stub/${file}`)
    if (!object) return empty(404)
    headers.set('Content-Type', index ? 'application/json' : 'application/zip')
    headers.set('Content-Length', String(object.size))
    headers.set('Cache-Control', index ? 'no-cache' : 'public, max-age=31536000, immutable')
    if (method === 'HEAD') await object.body.cancel()
    return new Response(method === 'HEAD' ? null : object.body, { headers })
  } catch {
    return empty(503)
  }
}

const CRAWLER = /googlebot|bingbot|discordbot|slackbot|telegrambot|twitterbot|facebookexternalhit|whatsapp|linkedinbot|redditbot|mastodon|skypeuripreview|microsoftpreview|embedly|vkshare|pinterestbot|pinterest\/0\./i
const TITLE_PATH = /^\/(?:title|media|watch|read)\/([^/]+)/
const WORK_PATH = /^\/(?:title|media)\/([^/]+)/
const SITE_NAMES: Record<Site, string> = { anime: 'Stub Anime', movie: 'Stub Movies', series: 'Stub Series', stub: 'Stub' }
// from the request; no unfurler documents how long it waits for a page
const DEADLINE_MS = 2_500
// against an isolate's 128 MB: with no episodes kept (src/preview), a long series' copy alone completes under a 100 MiB
// V8 heap and peaks at 93 to 123 MB with no cap, garbage included (Detective Conan, One Piece; workerd, 1 run each,
// 2026-10-24)
const AT_ONCE = 1
// a copy still asking here is stopped, and holds its turn until it has unwound (src/preview)
const SETTLE_MS = 20_000
// a turn is given back when its copy ends; the runtime ends `waitUntil` work 30 s after the response at the latest,
// and work it cancels never reaches its `finally`, so a turn also lapses on its own
const TURN_MS = 35_000
const DAY_S = 86_400
// short, since a copy that reached no source (the relays restarting, or metering this data centre's address) ends
// the same way as a link stub cannot name, and a run behind the offline card that reached none gathered nothing
const PLAIN_S = 300

/** A copy's hold on the isolate; `cut` ends a run behind an offline card early and gives the end of its work. */
type Turn = { until: number, cut?: () => Promise<void> }

let turns: Turn[] = []

const take = (now: number, cuts: boolean) => {
  turns = turns.filter(({ until }) => until > now)
  let ending: Promise<void> | undefined
  if (turns.length >= AT_ONCE) {
    // a crawler with no card of its own cuts a run behind an offline card short rather than lose the turn to it, and
    // its copy waits for that run's end, so two copies still never meet
    const behind = cuts ? turns.find(({ cut }) => cut) : undefined
    if (!behind) return undefined
    ending = behind.cut!()
    behind.cut = undefined
  }
  const turn: Turn = { until: now + TURN_MS }
  turns.push(turn)
  return { turn, ending, release: () => { turns = turns.filter(other => other !== turn) } }
}

// a title with no preview is kept too, as `null`, so a link stub cannot name does not take a turn on every fetch
const keep = (cache: Cache, key: Request, preview?: Preview) =>
  cache.put(key, new Response(JSON.stringify(preview ?? null), { headers: { 'cache-control': `max-age=${preview ? DAY_S : PLAIN_S}` } }))

const lookup = async (segment: string, site: Site, started: number, answered: Promise<void>, waitUntil: Context['waitUntil'], bucket?: Bucket): Promise<Preview | undefined> => {
  const cache = (caches as CacheStorage & { default: Cache }).default
  const key = new Request(`https://preview.cache/${site}/${segment}`)
  // `null`, a run with no card or nothing gathered, or a cache that cannot be read, says not to run: the offline card
  // may still answer
  const settled = await cache.match(key).then(hit => hit?.json() as Promise<Preview | null> | undefined).catch(() => null)
  if (settled) return settled
  const uri = routeMediaUri(segment)
  const copy = createPreview()
  const show = await copy.offlineShow(uri, site)
  const known = show?.preview
  if (settled === null) return known
  const taken = take(Date.now(), !known)
  if (!taken) return known
  let answer: Answer
  try {
    answer = copy.answer(show?.address ?? uri, site, { frizbee, sacha }, { deadline: DEADLINE_MS - (Date.now() - started), settleBy: SETTLE_MS, after: known ? answered : taken.ending })
  } catch (error) {
    taken.release()
    if (known) return known
    throw error
  }
  const { first, last, inbox, stop } = answer
  let cut = false
  // the run's answers go to the store once the card is kept, and the copy's turn is held until they have, so two
  // copies never meet in the isolate; a store that refuses them costs that run's answers, never the card
  const ended = last.catch(() => undefined).then(async preview => {
    if (cut) return
    const object = bucket && await inbox().catch(() => undefined)
    // unbound, the run's answers are never read, so nothing says it gathered none
    const gathered = !known || !bucket || object
    await keep(cache, key, gathered ? preview ?? await first : undefined).catch(() => {})
    if (object) await bucket.put(object.key, object.body, { httpMetadata: { contentType: 'application/gzip' } })
  }).catch(() => {}).finally(taken.release)
  if (known) {
    taken.turn.cut = () => {
      cut = true
      stop()
      return ended
    }
  }
  waitUntil(ended)
  return known ?? await first
}

const escapeHtml = (value: string) => value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

const tag = (attribute: 'property' | 'name', key: string, value: string) => `<meta ${attribute}="${key}" content="${escapeHtml(value)}">`

// A work goes by one address, its title page's with its name and no query, whether asked as the preview, the page or a
// short link. The card's url keeps the sources the sharer named, the one parameter a short link carries.
const addressesOf = (url: URL, address: URL, title?: string) => {
  const segment = WORK_PATH.exec(address.pathname)?.[1]
  if (!segment || !title) {
    const plugins = readPluginUris(url.href)
    return { canonical: `${url.origin}${url.pathname}`, card: plugins.length ? writePluginUris(url.href, plugins, url.href) : url.href }
  }
  const canonical = new URL(`/title/${routeMediaUri(segment)}${nameSegment(title)}`, url).href
  return { canonical, card: writePluginUris(canonical, readPluginUris(address.href), canonical) }
}

const withPreview = async (page: Response, url: URL, address: URL, site: Site, preview?: Preview) => {
  const name = SITE_NAMES[site]
  const { canonical, card } = addressesOf(url, address, preview?.title)
  const tags = [
    `<link rel="canonical" href="${escapeHtml(canonical)}">`,
    tag('property', 'og:site_name', name),
    tag('property', 'og:type', 'video.other'),
    tag('property', 'og:url', card),
    tag('property', 'og:title', preview?.title ?? name),
    preview?.description && tag('property', 'og:description', preview.description),
    preview?.image && tag('property', 'og:image', preview.image),
    tag('name', 'twitter:card', preview?.wide ? 'summary_large_image' : 'summary'),
  ].filter(Boolean).join('')
  // replacer functions, since a `$&` in a title would otherwise splice the matched text back in
  let html = (await page.text())
    .replace(/<title>[^<]*<\/title>/, () => `<title>${escapeHtml(preview ? `${preview.title} - ${name}` : name)}</title>`)
    .replace('</head>', () => `${tags}</head>`)
  if (preview?.color) html = html.replace(/<meta name="theme-color"[^>]*>/, () => tag('name', 'theme-color', preview.color!))
  return new Response(html, page)
}

/**
 * Gives a link-preview crawler's GET on a title, media, watch or reader address, or a short link to one, the title,
 * description and art stub itself draws for it, and every other request the page untouched: the settled card the last
 * run kept in the edge cache, else stub's offline data when it holds a title and a cover for the address, else stub's
 * own sources run here (src/preview). On that cache miss the sources run behind the offline card too, holding the
 * isolate's one turn, once the crawler has its answer, and what they settle on is kept for the next; a crawler with no
 * card of its own cuts such a run short rather than wait on it. Reads nothing about the requester but its user agent,
 * logs nothing about it, and keeps only public show data: a title's preview in the edge cache, and what the sources
 * answered for it in the private source store. An edge cache that cannot be read runs nothing, so the offline card or
 * the plain one answers; any other failure answers the offline card when there is one, else the page as is.
 */
export const onRequest = async ({ request, next, waitUntil, env }: Context) => {
  const started = Date.now()
  const url = new URL(request.url)
  if (url.pathname === PACKAGE_INDEX || url.pathname.startsWith('/packages/')) return sitePackage(url, request.method, env.STUB_SOURCES)
  // a short link gets its address's card, kept under the same key
  const short = url.pathname.startsWith(SHORT_PATH) ? expandPath(url.pathname.slice(SHORT_PATH.length)) : undefined
  const address = short ? new URL(short, url) : url
  const segment = TITLE_PATH.exec(address.pathname)?.[1]
  if (request.method !== 'GET' || !segment || !CRAWLER.test(request.headers.get('user-agent') ?? '')) return next()
  const { promise: answered, resolve } = Promise.withResolvers<void>()
  try {
    const site = siteOf(url.hostname)
    const preview = await lookup(segment, site, started, answered, waitUntil, env.STUB_SOURCES)
    return await withPreview(await next(), url, address, site, preview)
  } catch {
    return next()
  } finally {
    // a timer, since a microtask would boot the copy before the runtime had the response
    setTimeout(resolve)
  }
}
