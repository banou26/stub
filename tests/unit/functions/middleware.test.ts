import type { Answer, Preview } from '../../../src/preview'
import type { InboxObject, Run } from '../../../src/preview/inbox'
import type { AnswerRow } from '../../../src/worker/graph'

import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { gunzipSync } from 'node:zlib'

import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'

import { offlineShow } from '../../../src/preview'
import { shortenPath, SHORT_PATH } from '../../../src/utils/share-link'
import { inboxLines, inboxObject } from '../../../src/preview/inbox'
import wasmModule from './stub-wasm'

// stub's offline data as the build bundles it: Cowboy Bebop with a title, MyAnimeList's cover, and Kitsu's banner and
// synopsis; its film with a title and no picture; a show stub's merge chose every value of from other sources; a film
// of a bundled season
vi.mock('../../../src/generated/anime-index', () => ({ default: { mal: [1], anilist: [0], kitsu: [1], anidb: [23], ann: [13] } }))
vi.mock('../../../src/generated/anime-seasons', () => ({
  default: { tag: 'test', updated: '', seasons: { '2026-FALL': [{ t: 'Sekiro: No Defeat', ty: 'MOVIE', p: '1/62312.jpg', ml: 62312 }] } },
}))
vi.mock('../../../src/sources/offline/history-shards', () => {
  const sets: Record<string, Record<number, Record<string, unknown>>> = {
    dump: { 1: { 'mal-1': ['Cowboy Bebop', '4/19644.jpg'] }, 5: { 'mal-5': ['Cowboy Bebop: Tengoku no Tobira', ''] }, 6: { 'mal-6': ['Trigun', '7/20310.jpg'] } },
    stub: {
      1: { 'mal-1': { b: 'cover_images/1/original.jpg', d: 'In the year 2071, humanity has colonized several of the planets.' } },
      6: { 'mal-6': { t: 'Trigun as AniList titles it', p: 'https://img.anili.st/media/6', d: 'A synopsis the job kept from AniList.' } },
    },
  }
  return { loadShard: async (set: string, shard: number) => sets[set]?.[shard] && { records: sets[set]![shard] } }
})
// what a copy boots to ask the sources, which an offline answer must not reach
const booted = vi.hoisted(() => [] as string[])
vi.mock('../../../src/worker/resolvers', () => {
  booted.push('resolvers')
  return { resolvers: {} }
})
vi.mock('../../../src/worker/graph', () => {
  booted.push('graph')
  return {}
})

const ROOT = resolve(import.meta.dirname, '../../..')
const SHELL = readFileSync(resolve(ROOT, 'index.html'), 'utf8')

const DISCORD = 'Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)'
const CHROME = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36'

const SETTLED: Preview = { title: 'Black Clover Season 2', description: 'Asta returns.', image: 'https://artworks.thetvdb.com/banners/331753.jpg', wide: true, color: '#f1a143' }
// what the merge reads before every source has answered (measured 2026-10-23)
const INTERIM: Preview = { ...SETTLED, title: 'Black Clover Second Season' }

type Options = { deadline: number, settleBy?: number, after?: Promise<unknown> }
type Asked = Options & { uri: string, site: string, wasm: unknown }
type Put = { key: string, value: ArrayBuffer, options: unknown, cached: string[] }

// what a copy hands the inbox, as src/preview/inbox.ts builds it
const OBJECT: InboxObject = { key: 'inbox/2026-10-26/6f1c2a4e-9b0d-4e8a-a1f3-5c7d9e2b4a60.jsonl.gz', body: new Uint8Array([31, 139, 8]).buffer }

let onRequest: typeof import('../../../functions/_middleware').onRequest
let createPreview: ReturnType<typeof vi.fn>
let asked: Asked[]
let cache: Map<string, Response>
let matching: () => Promise<void>
let putting: () => Promise<void>
let fetched: ReturnType<typeof vi.fn>
let inboxes: number
let stopped: string[]

const deferred = <T>() => {
  let settle!: (value: T) => void
  const promise = new Promise<T>(resolve => { settle = resolve })
  return { promise, settle }
}

/**
 * A copy of stub's worker with its own offline answer, whose sources' answer is the one given, and its inbox `object`
 * (null: none). Stopped, it ends with no card once `unwound` settles.
 */
const copy = (first?: Preview | Promise<Preview | undefined>, last: Preview | undefined | Promise<Preview | undefined> = first, object: InboxObject | null = OBJECT, unwound: Promise<unknown> = Promise.resolve()) => ({
  offlineShow,
  answer: (uri: string, site: string, wasm: unknown, options: Options): Answer => {
    asked.push({ uri, site, wasm, ...options })
    const cut = deferred<undefined>()
    const settled = Promise.race([Promise.resolve(last), cut.promise])
    return {
      first: Promise.resolve(first),
      last: settled,
      inbox: async () => {
        await settled
        inboxes++
        return object ?? undefined
      },
      stop: () => {
        stopped.push(uri)
        void unwound.then(() => cut.settle(undefined))
      },
    }
  },
})

/** A `STUB_SOURCES` binding whose puts are kept in `puts`, each with the edge cache's keys at the time, and answered by `answer`. */
const bucket = (answer: () => Promise<unknown> = async () => ({})) => {
  const puts: Put[] = []
  const STUB_SOURCES = {
    put: async (key: string, value: ArrayBuffer, options: unknown) => {
      puts.push({ key, value, options, cached: [...cache.keys()] })
      return answer()
    },
  }
  return { puts, env: { STUB_SOURCES } }
}

beforeEach(async () => {
  vi.resetModules()
  ;({ onRequest } = await import('../../../functions/_middleware'))
  ;({ createPreview } = await import('./stub-preview'))
  createPreview.mockImplementation(() => copy(SETTLED))
  asked = []
  inboxes = 0
  stopped = []
  cache = new Map()
  matching = async () => {}
  putting = async () => {}
  vi.stubGlobal('caches', {
    default: {
      match: async (key: Request) => {
        await matching()
        return cache.get(key.url)?.clone()
      },
      put: async (key: Request, value: Response) => {
        await putting()
        cache.set(key.url, value)
      },
    },
  })
  fetched = vi.fn(async () => { throw new Error('nothing is fetched here') })
  vi.stubGlobal('fetch', fetched)
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

const call = async (address: string, userAgent = DISCORD, method = 'GET', env: Parameters<typeof onRequest>[0]['env'] = {}) => {
  const pages: Response[] = []
  const next = vi.fn(async () => {
    const page = new Response(SHELL, { headers: { 'content-type': 'text/html; charset=utf-8' } })
    pages.push(page)
    return page
  })
  const pending: Promise<unknown>[] = []
  const request = new Request(address, { method, headers: { 'user-agent': userAgent } })
  const response = await onRequest({ request, next, waitUntil: promise => { pending.push(promise) }, env })
  return { response, html: await response.clone().text(), next, pages, kept: Promise.all(pending) }
}

const meta = (html: string, key: string) =>
  [...html.matchAll(/<meta (?:property|name)="([^"]+)" content="([^"]*)"/g)].filter(([, name]) => name === key).map(([, , content]) => content)

const title = (html: string) => /<title>([^<]*)<\/title>/.exec(html)?.[1]

const canonicals = (html: string) => [...html.matchAll(/<link rel="canonical" href="([^"]*)">/g)].map(([, href]) => href)

const kept = (site: string, segment: string) => cache.get(`https://preview.cache/${site}/${segment}`)

const BEBOP = 'https://anime.fkn.app/title/ag:(mal:1)'
const COPY = { wasm: { frizbee: wasmModule, sacha: wasmModule }, deadline: expect.any(Number), settleBy: 20_000 }

// Mutation: give `og:url` the request's url again, or drop the canonical link.
test.each([
  { address: 'https://anime.fkn.app/title/ag:(anilist:195604,mal:61967)', uri: 'ag:(anilist:195604,mal:61967)', site: 'anime', name: 'Stub Anime', canonical: 'https://anime.fkn.app/title/ag:(anilist:195604,mal:61967)/black-clover-season-2' },
  { address: 'https://stub.fkn.app/media/ag:(mal:61469,offline:mal-61469)', uri: 'ag:(mal:61469,offline:mal-61469)', site: 'stub', name: 'Stub', canonical: 'https://stub.fkn.app/title/ag:(mal:61469,offline:mal-61469)/black-clover-season-2' },
  { address: 'https://anime.fkn.app/watch/ag:(anilist:195604)/ag:(anizip:19444-1)', uri: 'ag:(anilist:195604)', site: 'anime', name: 'Stub Anime', canonical: 'https://anime.fkn.app/watch/ag:(anilist:195604)/ag:(anizip:19444-1)' },
  { address: 'https://movies.fkn.app/title/ag%3A(nf%3A70125365)', uri: 'ag:(nf:70125365)', site: 'movie', name: 'Stub Movies', canonical: 'https://movies.fkn.app/title/ag:(nf:70125365)/black-clover-season-2' },
  { address: 'https://series.fkn.app/media/jw:131317', uri: 'ag:(jw:131317)', site: 'series', name: 'Stub Series', canonical: 'https://series.fkn.app/title/ag:(jw:131317)/black-clover-season-2' },
  { address: 'https://anime.fkn.app/title/ag:(anilist:195604)/black-clover', uri: 'ag:(anilist:195604)', site: 'anime', name: 'Stub Anime', canonical: 'https://anime.fkn.app/title/ag:(anilist:195604)/black-clover-season-2' },
])('a crawler on $address gets what stub draws for $uri on $site, at $canonical', async ({ address, uri, site, name, canonical }) => {
  const { response, html } = await call(address)
  expect(response.status).toBe(200)
  expect(asked).toEqual([{ uri, site, wasm: { frizbee: wasmModule, sacha: wasmModule }, deadline: expect.any(Number), settleBy: 20_000 }])
  expect(title(html)).toBe(`Black Clover Season 2 - ${name}`)
  expect(meta(html, 'og:title')).toEqual(['Black Clover Season 2'])
  expect(meta(html, 'og:description')).toEqual(['Asta returns.'])
  expect(meta(html, 'og:image')).toEqual([SETTLED.image])
  expect(meta(html, 'og:site_name')).toEqual([name])
  expect(meta(html, 'og:type')).toEqual(['video.other'])
  expect(meta(html, 'og:url')).toEqual([canonical])
  expect(canonicals(html)).toEqual([canonical])
  expect(meta(html, 'twitter:card')).toEqual(['summary_large_image'])
  expect(meta(html, 'theme-color')).toEqual(['#f1a143'])
})

// Mutation: restore `if (known) return known` ahead of the run.
test.each([
  ['its Kitsu id', 'https://anime.fkn.app/title/ag:(kitsu:1)', 'anime', 'Stub Anime'],
  ['its Kitsu id, percent-encoded', 'https://anime.fkn.app/title/ag%3A(kitsu%3A1)', 'anime', 'Stub Anime'],
  ['its offline record', 'https://stub.fkn.app/media/ag:(offline:mal-1)', 'stub', 'Stub'],
])('a show the offline data holds with a title and a cover, named by %s, is answered from it, its sources behind it', async (_, address, site, name) => {
  const { html } = await call(address)
  expect(title(html)).toBe(`Cowboy Bebop - ${name}`)
  expect(meta(html, 'og:title')).toEqual(['Cowboy Bebop'])
  expect(meta(html, 'og:description')).toEqual(['In the year 2071, humanity has colonized several of the planets.'])
  expect(meta(html, 'og:image')).toEqual(['https://media.kitsu.app/anime/cover_images/1/original.jpg'])
  expect(meta(html, 'twitter:card')).toEqual(['summary_large_image'])
  expect(asked).toEqual([{ uri: 'ag:(offline:mal-1)', site, ...COPY, after: expect.any(Promise) }])
  expect(fetched).not.toHaveBeenCalled()
})

// Mutations: read only the dump's set in `historyEntry`; give the media the dump's title or picture over the pick's.
test('a link preview draws what stub\'s merge chose, the same data a page starts from, its sources behind it', async () => {
  const { html } = await call('https://anime.fkn.app/title/ag:(mal:6)')
  expect(meta(html, 'og:title')).toEqual(['Trigun as AniList titles it'])
  expect(meta(html, 'og:description')).toEqual(['A synopsis the job kept from AniList.'])
  expect(meta(html, 'og:image')).toEqual(['https://img.anili.st/media/6'])
  expect(asked.map(({ uri }) => uri)).toEqual(['ag:(offline:mal-6)'])
})

test('the offline card boots none of what asks the sources', async () => {
  expect(meta((await call('https://anime.fkn.app/title/ag:(mal:1)')).html, 'og:title')).toEqual(['Cowboy Bebop'])
  expect(booted).toEqual([])
})

// Mutation: read the offline data ahead of the edge cache, or skip the read.
test('a cache hit answers the settled card and runs nothing, with no copy of stub built', async () => {
  await (await call(BEBOP)).kept
  expect(createPreview).toHaveBeenCalledTimes(1)
  const again = await call(BEBOP, 'TelegramBot (like TwitterBot)')
  expect(meta(again.html, 'og:title')).toEqual(['Black Clover Season 2'])
  expect(createPreview).toHaveBeenCalledTimes(1)
  expect(asked).toHaveLength(1)
})

// Mutations: answer `await first`; keep nothing; put nothing; hand the run to nothing but the request.
test('on a miss the offline card answers without waiting on the run, and the run keeps the card and writes the inbox', async () => {
  const settles = deferred<Preview | undefined>()
  createPreview.mockImplementation(() => copy(settles.promise))
  const { puts, env } = bucket()
  const started = performance.now()
  const miss = await call(BEBOP, DISCORD, 'GET', env)
  expect(performance.now() - started).toBeLessThan(2_000)
  expect(meta(miss.html, 'og:title')).toEqual(['Cowboy Bebop'])
  expect(asked).toHaveLength(1)
  expect(kept('anime', 'ag:(mal:1)')).toBeUndefined()
  expect(puts).toEqual([])

  settles.settle(SETTLED)
  await miss.kept
  expect(await kept('anime', 'ag:(mal:1)')!.clone().json()).toEqual(SETTLED)
  expect(kept('anime', 'ag:(mal:1)')!.headers.get('cache-control')).toBe('max-age=86400')
  expect(puts.map(({ key }) => key)).toEqual([OBJECT.key])
  expect(meta((await call(BEBOP)).html, 'og:title')).toEqual(['Black Clover Season 2'])
  expect(asked).toHaveLength(1)
})

// Mutation: restore `if (known) return known` ahead of the run.
test('a bundled-season show runs on a miss', async () => {
  const { html, kept: done } = await call('https://anime.fkn.app/title/ag:(offline:mal-62312)')
  expect(meta(html, 'og:title')).toEqual(['Sekiro: No Defeat'])
  expect(asked).toEqual([{ uri: 'ag:(offline:mal-62312)', site: 'anime', ...COPY, after: expect.any(Promise) }])
  await done
  expect(await kept('anime', 'ag:(offline:mal-62312)')!.json()).toEqual(SETTLED)
})

// Mutations: answer no card when the turn is taken; take no turn for an offline card.
test('a busy turn skips the run, and the offline card still answers', async () => {
  const settles = deferred<Preview | undefined>()
  createPreview.mockImplementationOnce(() => copy(SETTLED, settles.promise))
  const one = await call('https://anime.fkn.app/title/ag:(anilist:195604)')
  // control: the one turn is taken
  expect(meta((await call('https://anime.fkn.app/title/ag:(anilist:2)')).html, 'og:title')).toEqual(['Stub Anime'])

  const busy = await call(BEBOP)
  expect(meta(busy.html, 'og:title')).toEqual(['Cowboy Bebop'])
  await busy.kept
  expect(asked).toHaveLength(1)
  expect(kept('anime', 'ag:(mal:1)')).toBeUndefined()

  settles.settle(SETTLED)
  await one.kept
  await call(BEBOP)
  expect(asked).toHaveLength(2)
})

// Mutations: let a busy turn refuse every crawler; let a crawler with an offline card cut the run; start the cutting
// copy at once; keep the cut run's card or answers; cut one run twice; let the cutting copy hold no turn of its own.
test('a crawler with no card of its own cuts a run behind the offline card short, and its copy waits for that run to end', async () => {
  const unwound = deferred<undefined>()
  const settles = deferred<Preview | undefined>()
  createPreview
    .mockImplementationOnce(() => copy(SETTLED, new Promise(() => {}), OBJECT, unwound.promise))
    .mockImplementationOnce(() => copy(SETTLED))
    .mockImplementationOnce(() => copy(SETTLED, settles.promise))
  const { puts, env } = bucket()
  const SERIES = 'https://series.fkn.app/media/jw:131317'
  const behind = await call(BEBOP, DISCORD, 'GET', env)
  // control: a crawler the offline data answers leaves the run alone
  expect(meta((await call('https://anime.fkn.app/title/ag:(mal:6)', DISCORD, 'GET', env)).html, 'og:title')).toEqual(['Trigun as AniList titles it'])
  expect(stopped).toEqual([])

  const movie = await call('https://movies.fkn.app/title/ag%3A(nf%3A70125365)', DISCORD, 'GET', env)
  expect(meta(movie.html, 'og:title')).toEqual(['Black Clover Season 2'])
  expect(stopped).toEqual(['ag:(offline:mal-1)'])
  expect(meta((await call(SERIES, DISCORD, 'GET', env)).html, 'og:title')).toEqual(['Stub Series'])
  expect(stopped).toHaveLength(1)
  let started = false
  void asked[1]!.after!.then(() => { started = true })
  await new Promise(resolve => setTimeout(resolve, 10))
  expect(started).toBe(false)

  unwound.settle(undefined)
  await behind.kept
  expect(started).toBe(true)
  expect(meta((await call(SERIES, DISCORD, 'GET', env)).html, 'og:title')).toEqual(['Stub Series'])
  settles.settle(SETTLED)
  await movie.kept
  expect(kept('anime', 'ag:(mal:1)')).toBeUndefined()
  expect([inboxes, puts.length]).toEqual([1, 1])
  await call(BEBOP)
  expect(asked.map(({ uri }) => uri)).toEqual(['ag:(offline:mal-1)', 'ag:(nf:70125365)', 'ag:(offline:mal-1)'])
})

// Mutation: keep the run's card whatever its inbox holds.
test('a run behind the offline card that reached no source keeps no card, so the offline card answers with no run for five minutes', async () => {
  createPreview.mockImplementation(() => copy(SETTLED, SETTLED, null))
  const { puts, env } = bucket()
  await (await call(BEBOP, DISCORD, 'GET', env)).kept
  expect([inboxes, puts.length]).toEqual([1, 0])
  expect(await kept('anime', 'ag:(mal:1)')!.clone().json()).toBeNull()
  expect(kept('anime', 'ag:(mal:1)')!.headers.get('cache-control')).toBe('max-age=300')
  expect(meta((await call(BEBOP, DISCORD, 'GET', env)).html, 'og:title')).toEqual(['Cowboy Bebop'])
  expect(asked).toHaveLength(1)
})

// Mutation: pass `uri` to `answer` rather than the show's address.
test.each([
  ['another catalogue\'s id, which names another show or none', 'https://anime.fkn.app/title/ag:(anilist:30,mal:1)', 'ag:(offline:mal-1)'],
  ['another source\'s show', 'https://anime.fkn.app/title/ag:(jw:34435,mal:1)', 'ag:(offline:mal-1)'],
  ['a season of another source', 'https://anime.fkn.app/title/ag:(mal:1,nf:80001305-1)', 'ag:(offline:mal-1)'],
  ['a show it holds with no cover, and another source\'s show', 'https://anime.fkn.app/title/ag:(jw:34435,mal:5)', 'ag:(offline:mal-5)'],
])('a run asks the show the offline data holds and nothing else the address names: %s', async (_, address, uri) => {
  await call(address)
  expect(asked.map(({ uri }) => uri)).toEqual([uri])
})

// Mutations: drop `after`; give the run its start with no timer.
test('the run starts only once the crawler has its answer', async () => {
  let page = false
  let started = false
  const answered = onRequest({
    request: new Request(BEBOP, { headers: { 'user-agent': DISCORD } }),
    next: async () => {
      await new Promise(resolve => setTimeout(resolve, 5))
      void asked[0]!.after!.then(() => { started = true })
      await new Promise(resolve => setTimeout(resolve, 5))
      page = !started
      return new Response(SHELL)
    },
    waitUntil: () => {},
    env: {},
  })
  await answered
  expect(page).toBe(true)
  expect(started).toBe(false)
  await asked[0]!.after
  expect(started).toBe(true)
})

// Mutation: hold back every copy of a show the offline data holds, with a card or not.
test.each([
  ['the offline data lacks', 'https://anime.fkn.app/title/ag:(anilist:195604)'],
  ['it holds with no cover', 'https://anime.fkn.app/title/ag:(mal:5)'],
])('a crawler waiting on the sources of a show %s is not held back', async (_, address) => {
  await call(address)
  expect(asked[0]!.after).toBeUndefined()
})

// Mutation: answer `undefined` on a kept `null`.
test('a run that ends with no card leaves the offline card answering, with no second run for five minutes', async () => {
  createPreview.mockImplementation(() => copy(undefined))
  await (await call(BEBOP)).kept
  expect(await kept('anime', 'ag:(mal:1)')!.clone().json()).toBeNull()
  expect(kept('anime', 'ag:(mal:1)')!.headers.get('cache-control')).toBe('max-age=300')
  expect(meta((await call(BEBOP)).html, 'og:title')).toEqual(['Cowboy Bebop'])
  expect(asked).toHaveLength(1)
})

// Mutations: rethrow a failed answer; let `last`'s rejection skip `first`.
test.each([
  ['its answer throws', () => ({ offlineShow, answer: () => { throw new Error('the answer failed') } })],
  ['its reads reject', () => ({ offlineShow, answer: () => ({ first: Promise.reject(new Error('read')), last: Promise.reject(new Error('read')), inbox: () => Promise.reject(new Error('read')) }) })],
])('when %s behind the offline card, the card answers and the turn is given back', async (_, failing) => {
  createPreview.mockImplementationOnce(failing)
  const { html, kept: done } = await call(BEBOP)
  expect(meta(html, 'og:title')).toEqual(['Cowboy Bebop'])
  await done
  expect(cache.size).toBe(0)
  await call(BEBOP)
  expect(asked).toHaveLength(1)
})

test('a run the runtime cancels leaves the offline card answering, and the show runs again once its turn lapses', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  createPreview.mockImplementation(() => copy(SETTLED, new Promise(() => {})))
  const { puts, env } = bucket()
  await call(BEBOP, DISCORD, 'GET', env)
  vi.setSystemTime(Date.now() + 34_000)
  expect(meta((await call(BEBOP, DISCORD, 'GET', env)).html, 'og:title')).toEqual(['Cowboy Bebop'])
  expect(asked).toHaveLength(1)
  vi.setSystemTime(Date.now() + 1_001)
  expect(meta((await call(BEBOP, DISCORD, 'GET', env)).html, 'og:title')).toEqual(['Cowboy Bebop'])
  expect(asked).toHaveLength(2)
  expect(cache.size).toBe(0)
  expect(puts).toEqual([])
})

test.each([
  ['a show the offline data lacks', 'https://anime.fkn.app/title/ag:(mal:999)', 'ag:(mal:999)', 'anime'],
  ['a show it holds with a title and no cover', 'https://anime.fkn.app/title/ag:(mal:5)', 'ag:(offline:mal-5)', 'anime'],
  ['a film it holds, on movies, which never asks it', 'https://movies.fkn.app/title/ag:(offline:mal-62312)', 'ag:(offline:mal-62312)', 'movie'],
  ['a show it holds, on series, which never asks it', 'https://series.fkn.app/title/ag:(mal:1)', 'ag:(mal:1)', 'series'],
])('%s is answered by stub\'s sources, from the same copy', async (_, address, uri, site) => {
  const { html } = await call(address)
  expect(asked).toEqual([{ uri, site, wasm: { frizbee: wasmModule, sacha: wasmModule }, deadline: expect.any(Number), settleBy: 20_000 }])
  expect(meta(html, 'og:title')).toEqual(['Black Clover Season 2'])
  expect(createPreview).toHaveBeenCalledTimes(1)
})

test('a cover rather than a banner is the small card, and no colour keeps the shell\'s theme-color', async () => {
  createPreview.mockImplementation(() => copy({ title: 'I Am Love', image: 'https://occ.nflxso.net/cover.jpg', wide: false }))
  const { html } = await call('https://movies.fkn.app/title/ag:(nf:70125365)')
  expect(meta(html, 'twitter:card')).toEqual(['summary'])
  expect(meta(html, 'og:description')).toEqual([])
  expect(meta(html, 'theme-color')).toEqual(['#0f0f0f'])
})

test('a source\'s text is escaped in every attribute and in the title', async () => {
  createPreview.mockImplementation(() => copy({ title: 'Tom & "Jerry" <Live> $& $\'', description: 'A "cat" & a mouse', image: 'https://s4.anilist.co/b.jpg?w=1&h="2"', wide: true, color: '#fff" onload="x' }))
  const { html } = await call('https://anime.fkn.app/title/ag:(anilist:1)')
  const name = 'Tom &amp; &quot;Jerry&quot; &lt;Live&gt; $&amp; $\''
  expect(html).toContain(`<title>${name} - Stub Anime</title>`)
  expect(html).toContain(`<meta property="og:title" content="${name}">`)
  expect(html).toContain('<meta property="og:description" content="A &quot;cat&quot; &amp; a mouse">')
  expect(html).toContain('<meta property="og:image" content="https://s4.anilist.co/b.jpg?w=1&amp;h=&quot;2&quot;">')
  expect(html).toContain('<meta name="theme-color" content="#fff&quot; onload=&quot;x">')
  expect(html).not.toContain('<Live>')
  expect(html.match(/<title>/g)).toHaveLength(1)
})

test.each([
  ['a desktop browser on a title', 'https://anime.fkn.app/title/ag:(anilist:195604)', CHROME],
  ['a desktop browser on a watch address', 'https://movies.fkn.app/watch/ag:(jw:985864)/ag:(jw:985864)', CHROME],
  ['a crawler on the home', 'https://anime.fkn.app/', DISCORD],
  ['a crawler on a party', 'https://anime.fkn.app/party', DISCORD],
  ['Pinterest\'s in-app browser', 'https://anime.fkn.app/title/ag:(anilist:195604)', 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [Pinterest/iOS]'],
])('%s gets next() byte for byte, and no copy of stub is built', async (_, address, userAgent) => {
  const { html, next, pages, response } = await call(address, userAgent)
  expect(next).toHaveBeenCalledTimes(1)
  expect(response).toBe(pages[0])
  expect(html).toBe(SHELL)
  expect(createPreview).not.toHaveBeenCalled()
  expect(cache.size).toBe(0)
})

test('a crawler\'s HEAD gets next(), and no copy of stub is built', async () => {
  const { next, pages, response } = await call('https://series.fkn.app/title/ag:(tmdb:52762)', DISCORD, 'HEAD')
  expect(next).toHaveBeenCalledTimes(1)
  expect(response).toBe(pages[0])
  expect(createPreview).not.toHaveBeenCalled()
  expect(cache.size).toBe(0)
})

test.each([
  'Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)',
  'Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)',
  'TelegramBot (like TwitterBot)',
  'Twitterbot/1.0',
  'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)',
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_11_1) AppleWebKit/601.2.4 (KHTML, like Gecko) Version/9.0.1 Safari/601.2.4 facebookexternalhit/1.1 Facebot Twitterbot/1.0',
  'WhatsApp/2.23.20.0',
  'LinkedInBot/1.0 (compatible; Mozilla/5.0; Apache-HttpClient +http://www.linkedin.com)',
  'Mozilla/5.0 (compatible; redditbot/1.0; +http://www.reddit.com/feedback)',
  'http.rb/5.1.1 (Mastodon/4.2.1; +https://mastodon.social/)',
  'Mozilla/5.0 (Windows NT 6.1; WOW64) SkypeUriPreview Preview/0.5',
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/42.0.2311.135 Safari/537.36 Edge/12.10136 MicrosoftPreview/2.0',
  'Mozilla/5.0 (compatible; Embedly/0.2; +http://support.embed.ly/)',
  'vkShare; +http://vk.com/dev/Share',
  'Pinterest/0.2 (+https://www.pinterest.com/bot.html)',
  'Mozilla/5.0 (compatible; Pinterestbot/1.0; +https://www.pinterest.com/bot.html)',
  'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
  'Mozilla/5.0 (Linux; Android 6.0.1; Nexus 5X Build/MMB29P) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.6998.165 Mobile Safari/537.36 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
  'Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)',
])('%s gets the work\'s card', async userAgent => {
  expect(meta((await call('https://anime.fkn.app/title/ag:(anilist:195604)', userAgent)).html, 'og:title')).toEqual(['Black Clover Season 2'])
})

test('the deadline counts from the request, so time spent before the copy is not added to it', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  matching = async () => { vi.setSystemTime(Date.now() + 400) }
  await call('https://anime.fkn.app/title/ag:(anilist:195604)')
  expect(asked[0]!.deadline).toBe(2_100)
})

test('the settled preview is what is kept for a day, and a later crawler gets it with no source asked', async () => {
  createPreview.mockImplementation(() => copy(INTERIM, SETTLED))
  const first = await call('https://anime.fkn.app/title/ag:(anilist:195604)')
  expect(meta(first.html, 'og:title')).toEqual(['Black Clover Second Season'])
  await first.kept
  expect(await kept('anime', 'ag:(anilist:195604)')!.clone().json()).toEqual(SETTLED)
  expect(kept('anime', 'ag:(anilist:195604)')!.headers.get('cache-control')).toBe('max-age=86400')

  const later = await call('https://anime.fkn.app/title/ag:(anilist:195604)', 'TelegramBot (like TwitterBot)')
  expect(meta(later.html, 'og:title')).toEqual(['Black Clover Season 2'])
  expect(asked).toHaveLength(1)

  await call('https://stub.fkn.app/title/ag:(anilist:195604)')
  expect(asked).toHaveLength(2)
})

test('when the read ends with no title, the deadline\'s preview is kept', async () => {
  createPreview.mockImplementation(() => copy(INTERIM, Promise.resolve(undefined)))
  await (await call('https://anime.fkn.app/title/ag:(anilist:195604)')).kept
  expect(await kept('anime', 'ag:(anilist:195604)')!.json()).toEqual(INTERIM)
})

test('a link with no title, as a copy that reached no source ends too, gets the plain card, kept five minutes', async () => {
  createPreview.mockImplementation(() => copy(undefined))
  const first = await call('https://series.fkn.app/title/ag:(tmdb:52762)')
  expect(first.response.status).toBe(200)
  expect(title(first.html)).toBe('Stub Series')
  expect(meta(first.html, 'og:title')).toEqual(['Stub Series'])
  expect(meta(first.html, 'og:image')).toEqual([])
  await first.kept
  expect(await kept('series', 'ag:(tmdb:52762)')!.clone().json()).toBeNull()
  expect(kept('series', 'ag:(tmdb:52762)')!.headers.get('cache-control')).toBe('max-age=300')

  const later = await call('https://series.fkn.app/title/ag:(tmdb:52762)')
  expect(meta(later.html, 'og:title')).toEqual(['Stub Series'])
  expect(asked).toHaveLength(1)
})

test('the copy\'s work is handed to waitUntil before the crawler is answered, so a crawler that leaves cannot cut it', async () => {
  const atDeadline = deferred<Preview | undefined>()
  createPreview.mockImplementation(() => copy(atDeadline.promise, new Promise(() => {})))
  const handed: Promise<unknown>[] = []
  const answered = onRequest({
    request: new Request('https://anime.fkn.app/title/ag:(anilist:195604)', { headers: { 'user-agent': DISCORD } }),
    next: async () => new Response(SHELL),
    waitUntil: promise => { handed.push(promise) },
    env: {},
  })
  await vi.waitFor(() => expect(asked).toHaveLength(1))
  expect(handed).toHaveLength(1)
  atDeadline.settle(SETTLED)
  expect(title(await (await answered).text())).toBe('Black Clover Season 2 - Stub Anime')
})

test('while a copy answers, a second crawler gets the plain card at once, and the copy gives its turn back as it ends', async () => {
  const settles = deferred<Preview | undefined>()
  createPreview.mockImplementationOnce(() => copy(SETTLED, settles.promise))
  const one = await call('https://anime.fkn.app/title/ag:(anilist:1)')
  expect(meta(one.html, 'og:title')).toEqual(['Black Clover Season 2'])

  const started = performance.now()
  const second = await call('https://anime.fkn.app/title/ag:(anilist:2)')
  expect(performance.now() - started).toBeLessThan(200)
  expect(meta(second.html, 'og:title')).toEqual(['Stub Anime'])
  expect(asked).toHaveLength(1)
  await second.kept
  expect(kept('anime', 'ag:(anilist:2)')).toBeUndefined()

  settles.settle(SETTLED)
  await one.kept
  expect(meta((await call('https://anime.fkn.app/title/ag:(anilist:2)')).html, 'og:title')).toEqual(['Black Clover Season 2'])
  expect(asked).toHaveLength(2)
})

test('a crawler answered from the edge cache takes no turn, its preview or its plain card', async () => {
  createPreview.mockImplementationOnce(() => copy(SETTLED)).mockImplementationOnce(() => copy(undefined))
  await (await call('https://anime.fkn.app/title/ag:(anilist:1)')).kept
  await (await call('https://series.fkn.app/title/ag:(tmdb:52762)')).kept
  await call('https://anime.fkn.app/title/ag:(anilist:1)')
  await call('https://series.fkn.app/title/ag:(tmdb:52762)')
  expect(asked).toHaveLength(2)

  createPreview.mockImplementation(() => copy(SETTLED, new Promise(() => {})))
  expect(meta((await call('https://anime.fkn.app/title/ag:(anilist:2)')).html, 'og:title')).toEqual(['Black Clover Season 2'])
})

test('an edge cache that will not keep the preview still has the run\'s object put, and the turn given back', async () => {
  putting = async () => { throw new Error('put') }
  const { puts, env } = bucket()
  await (await call('https://anime.fkn.app/title/ag:(anilist:1)', DISCORD, 'GET', env)).kept
  expect(cache.size).toBe(0)
  expect(puts.map(({ key }) => key)).toEqual([OBJECT.key])
  createPreview.mockImplementation(() => copy(SETTLED, new Promise(() => {})))
  expect(meta((await call('https://anime.fkn.app/title/ag:(anilist:2)')).html, 'og:title')).toEqual(['Black Clover Season 2'])
})

test.each([
  ['building the copy throws', () => { throw new Error('the copy failed') }],
  ['its answer throws', () => ({ offlineShow, answer: () => { throw new Error('the answer failed') } })],
  ['its reads reject', () => ({ offlineShow, answer: () => ({ first: Promise.reject(new Error('read')), last: Promise.reject(new Error('read')), inbox: () => Promise.reject(new Error('read')) }) })],
])('when %s, the crawler gets the page as is and the turn is given back', async (_, failing) => {
  createPreview.mockImplementationOnce(failing).mockImplementationOnce(failing)
  for (const id of [1, 2]) {
    const { html, pages, response, kept: done } = await call(`https://anime.fkn.app/title/ag:(anilist:${id})`)
    expect(response).toBe(pages.at(-1))
    expect(html).toBe(SHELL)
    await done
  }
  createPreview.mockImplementation(() => copy(SETTLED, new Promise(() => {})))
  expect(meta((await call('https://anime.fkn.app/title/ag:(anilist:3)')).html, 'og:title')).toEqual(['Black Clover Season 2'])
})

test('a turn whose work the runtime cancelled lapses on its own after 35 s', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  createPreview.mockImplementation(() => copy(SETTLED, new Promise(() => {})))
  await call('https://anime.fkn.app/title/ag:(anilist:1)')

  vi.setSystemTime(Date.now() + 34_000)
  expect(meta((await call('https://anime.fkn.app/title/ag:(anilist:2)')).html, 'og:title')).toEqual(['Stub Anime'])
  vi.setSystemTime(Date.now() + 1_001)
  expect(meta((await call('https://anime.fkn.app/title/ag:(anilist:2)')).html, 'og:title')).toEqual(['Black Clover Season 2'])
  expect(asked).toHaveLength(2)
})

// Mutation: let a failed read reach the crawler's catch.
test('an edge cache that cannot be read runs nothing, and the offline card still answers', async () => {
  matching = async () => { throw new Error('cache') }
  expect(meta((await call(BEBOP)).html, 'og:title')).toEqual(['Cowboy Bebop'])
  expect(meta((await call('https://anime.fkn.app/title/ag:(anilist:195604)')).html, 'og:title')).toEqual(['Stub Anime'])
  expect(asked).toEqual([])
})

test('with the STUB_SOURCES binding, a run\'s object goes to the inbox once its preview is kept, and the card is the same', async () => {
  createPreview.mockImplementation(() => copy(INTERIM, SETTLED))
  const plain = await call('https://anime.fkn.app/title/ag:(anilist:1)')
  await plain.kept
  const { puts, env } = bucket()
  const kept = await call('https://anime.fkn.app/title/ag:(anilist:2)', DISCORD, 'GET', env)
  expect(kept.html).toBe(plain.html.replaceAll('ag:(anilist:1)', 'ag:(anilist:2)'))
  await kept.kept
  expect(puts).toEqual([{ key: OBJECT.key, value: OBJECT.body, options: { httpMetadata: { contentType: 'application/gzip' } }, cached: expect.arrayContaining(['https://preview.cache/anime/ag:(anilist:2)']) }])
})

test('without the binding the run\'s answers are never read, and the card is the same', async () => {
  createPreview.mockImplementation(() => copy(INTERIM, SETTLED))
  const { html, kept: done } = await call('https://anime.fkn.app/title/ag:(anilist:1)')
  await done
  expect(inboxes).toBe(0)
  expect(meta(html, 'og:title')).toEqual(['Black Clover Second Season'])
  expect(await kept('anime', 'ag:(anilist:1)')!.json()).toEqual(SETTLED)
})

test('a run whose sources answered no media puts nothing, and with no offline card its card is still kept a day', async () => {
  createPreview.mockImplementation(() => copy(SETTLED, SETTLED, null))
  const { puts, env } = bucket()
  await (await call('https://anime.fkn.app/title/ag:(anilist:1)', DISCORD, 'GET', env)).kept
  expect(inboxes).toBe(1)
  expect(puts).toEqual([])
  expect(kept('anime', 'ag:(anilist:1)')!.headers.get('cache-control')).toBe('max-age=86400')
})

// Mutation: let a failed read of the run's answers skip the keep.
test('a run whose answers cannot be read still keeps its card, and puts nothing', async () => {
  createPreview.mockImplementation(() => ({ offlineShow, answer: () => ({ first: Promise.resolve(SETTLED), last: Promise.resolve(SETTLED), inbox: () => Promise.reject(new Error('read')), stop: () => {} }) }))
  const { puts, env } = bucket()
  await (await call('https://anime.fkn.app/title/ag:(anilist:1)', DISCORD, 'GET', env)).kept
  expect(await kept('anime', 'ag:(anilist:1)')!.json()).toEqual(SETTLED)
  expect(puts).toEqual([])
})

test.each([
  ['refuses the object', () => Promise.reject(new Error('put'))],
  ['throws as it is called', () => { throw new Error('put') }],
])('a store that %s leaves the card and the kept preview, and gives the turn back', async (_, answer) => {
  createPreview.mockImplementation(() => copy(SETTLED))
  const { puts, env } = bucket(answer as () => Promise<unknown>)
  const { html, response, kept: done } = await call('https://anime.fkn.app/title/ag:(anilist:1)', DISCORD, 'GET', env)
  expect(response.status).toBe(200)
  expect(meta(html, 'og:title')).toEqual(['Black Clover Season 2'])
  await done
  expect(puts).toHaveLength(1)
  expect(await kept('anime', 'ag:(anilist:1)')!.json()).toEqual(SETTLED)
  createPreview.mockImplementation(() => copy(SETTLED, new Promise(() => {})))
  expect(meta((await call('https://anime.fkn.app/title/ag:(anilist:2)')).html, 'og:title')).toEqual(['Black Clover Season 2'])
})

test('the crawler is answered while the object is still being put, and the copy holds its turn until it is', async () => {
  const stored = deferred<unknown>()
  createPreview.mockImplementation(() => copy(SETTLED))
  const { puts, env } = bucket(() => stored.promise)
  const one = await call('https://anime.fkn.app/title/ag:(anilist:1)', DISCORD, 'GET', env)
  expect(meta(one.html, 'og:title')).toEqual(['Black Clover Season 2'])
  await vi.waitFor(() => expect(puts).toHaveLength(1))

  expect(meta((await call('https://anime.fkn.app/title/ag:(anilist:2)')).html, 'og:title')).toEqual(['Stub Anime'])
  stored.settle({})
  await one.kept
  expect(meta((await call('https://anime.fkn.app/title/ag:(anilist:2)')).html, 'og:title')).toEqual(['Black Clover Season 2'])
})

test('nothing from the request reaches the copy, the object or its key', async () => {
  const run: Run = { run: 'ag:(anilist:195604)', handles: [], settled: true, fetchedAt: '2026-10-26T14:05:31.000Z', writer: { by: 'stub-preview', stub: '0.0.62', commit: 'bdd2430e' }, regionOf: () => null }
  const rows: AnswerRow[] = [{ key: 'sha-1', seq: 1, uri: 'anilist:195604', origin: 'anilist', kind: 'media', operation: 'MEDIA', selection: ['id'], raw: '{"id":"195604"}' }]
  const object = (await inboxObject(inboxLines(rows, run), run.fetchedAt))!
  createPreview.mockImplementation(() => copy(SETTLED, SETTLED, object))
  const { puts, env } = bucket()
  const requester = {
    'user-agent': 'Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com) requester-agent',
    'cf-connecting-ip': '203.0.113.71',
    'x-forwarded-for': '198.51.100.23',
    'x-real-ip': '192.0.2.45',
    'cf-ipcountry': 'NZ',
    cookie: 'session=requester-cookie',
    authorization: 'Bearer requester-token',
    'accept-language': 'mi-NZ',
    referer: 'https://requester-referer.example/',
  }
  const pending: Promise<unknown>[] = []
  await onRequest({
    request: new Request('https://anime.fkn.app/title/ag:(anilist:195604)?ref=requester-query', { headers: requester }),
    next: async () => new Response(SHELL),
    waitUntil: promise => { pending.push(promise) },
    env,
  })
  await Promise.all(pending)
  expect(puts).toHaveLength(1)
  const stored = `${puts[0]!.key}\n${gunzipSync(Buffer.from(puts[0]!.value)).toString('utf8')}\n${JSON.stringify(asked)}`
  // control: what the run answered is there
  expect(stored).toContain('"source":"anilist"')
  for (const value of [...Object.values(requester), 'requester', 'NZ', 'mi-NZ', '203.0.113', '198.51.100', '192.0.2']) expect(stored).not.toContain(value)
})

const indexPath = '/.well-known/fkn-package.json'
const archivePath = '/packages/stub-0.0.146-site.1.zip'

test('Pages routes the package index and archives to the Function and keeps other assets static', () => {
  expect(JSON.parse(readFileSync(resolve(ROOT, 'public/_routes.json'), 'utf8'))).toEqual({
    version: 1, include: ['/title/*', '/media/*', '/watch/*', '/read/*', '/s/*', indexPath, '/packages/*'], exclude: [],
  })
})

test('both update hosts serve identical public package files without a redirect or a link preview', async () => {
  for (const host of ['stub.fkn.app', 'anime.fkn.app']) {
    for (const [path, key, type] of [
      [indexPath, 'public/stub/fkn-package.json', 'application/json'],
      [archivePath, 'public/stub/stub-0.0.146-site.1.zip', 'application/zip'],
    ] as const) {
      const get = vi.fn(async () => ({ body: new Response('fixture').body!, size: 7 }))
      const env = { STUB_SOURCES: { ...bucket().env.STUB_SOURCES, get } }
      const { html, response, next } = await call('https://' + host + path + '?x=ignored', DISCORD, 'GET', env)
      expect(get).toHaveBeenCalledExactlyOnceWith(key)
      expect(next).not.toHaveBeenCalled()
      expect(html).toBe('fixture')
      expect(response.status).toBe(200)
      expect(response.headers.get('content-type')).toContain(type)
      expect(response.headers.get('access-control-allow-origin')).toBe('*')
      expect(response.headers.get('cache-control')).toContain(path === indexPath ? 'no-cache' : 'immutable')
      const head = await call('https://' + host + path, DISCORD, 'HEAD', env)
      expect(head.html).toBe('')
      expect(head.response.headers.get('content-length')).toBe('7')
    }
  }
})

test('no private bucket key or unrelated host is addressable through the package routes', async () => {
  const get = vi.fn(async () => null)
  const env = { STUB_SOURCES: { ...bucket().env.STUB_SOURCES, get } }
  for (const path of ['/packages/manifest.json', '/packages/%2e%2e%2fmanifest.json', '/packages/inbox/a', '/packages/stub-0.0.146-site.1.zip/other', '/packages/stub-0.0.146-site.1.zip%00']) {
    expect((await call('https://stub.fkn.app' + path, DISCORD, 'GET', env)).response.status).toBe(404)
  }
  expect((await call('https://movies.fkn.app' + indexPath, DISCORD, 'GET', env)).response.status).toBe(404)
  expect((await call('https://stub.fkn.app' + indexPath, DISCORD, 'POST', env)).response.status).toBe(405)
  expect(get).not.toHaveBeenCalled()
  expect((await call('https://anime.fkn.app' + archivePath, DISCORD, 'GET', env)).response.status).toBe(404)
  expect((await call('https://stub.fkn.app' + indexPath)).response.status).toBe(503)
  get.mockRejectedValueOnce(new Error('unreachable'))
  expect((await call('https://stub.fkn.app' + indexPath, DISCORD, 'GET', env)).response.status).toBe(503)
})

const BOOK_URI = 'ag:(anilist:119257,webtoon:en.2154)'
const READER = `https://stub.fkn.app/read/${BOOK_URI}/webtoon:en.2154-315`
const BOOK: Preview = { title: 'Omniscient Reader', description: 'Dokja was an average office worker.', image: 'https://s4.anilist.co/file/anilistcdn/media/manga/cover/large/bx119257.jpg', wide: false }

// Mutations: leave `read` out of TITLE_PATH; hand the copy the chapter; give a reader address the work's title address.
test('a crawler on a reader address gets its book\'s card, as the book\'s title address has it, at the address it asked, and a browser the app', async () => {
  createPreview.mockImplementation(() => copy(BOOK))
  const { html, kept: done } = await call(READER)
  expect(asked).toEqual([{ uri: BOOK_URI, site: 'stub', ...COPY }])
  expect(JSON.stringify(asked), 'nothing of the chapter reaches the copy').not.toContain('2154-315')
  expect(fetched).not.toHaveBeenCalled()
  expect(title(html)).toBe('Omniscient Reader - Stub')
  expect(meta(html, 'og:title')).toEqual([BOOK.title])
  expect(meta(html, 'og:description')).toEqual([BOOK.description])
  expect(meta(html, 'og:image')).toEqual([BOOK.image])
  expect(meta(html, 'og:type')).toEqual(['video.other'])
  expect(meta(html, 'og:url')).toEqual([READER])
  expect(canonicals(html)).toEqual([READER])
  await done

  const book = await call(`https://stub.fkn.app/title/${BOOK_URI}`)
  expect(asked, 'the title address reads the card the reader address kept').toHaveLength(1)
  expect(['og:title', 'og:description', 'og:image', 'og:type', 'twitter:card'].map(key => meta(book.html, key)))
    .toEqual(['og:title', 'og:description', 'og:image', 'og:type', 'twitter:card'].map(key => meta(html, key)))

  const browser = await call(READER, CHROME)
  expect(browser.response).toBe(browser.pages[0])
  expect(browser.html).toBe(SHELL)
})

// Mutation: read only a reader address that names a chapter.
test('a crawler on a book\'s own reader address, with no chapter, gets the book\'s card at the address it asked', async () => {
  createPreview.mockImplementation(() => copy(BOOK))
  const address = `https://stub.fkn.app/read/${BOOK_URI}`
  const { html, kept: done } = await call(address)
  expect(asked).toEqual([{ uri: BOOK_URI, site: 'stub', ...COPY }])
  expect(meta(html, 'og:title')).toEqual([BOOK.title])
  expect(meta(html, 'og:url')).toEqual([address])
  expect(canonicals(html)).toEqual([address])
  await done
})

// Mutation: read a reader address's book part otherwise than a title address's.
test.each(['not-a-book', 'ag:(anilist:1192'])('a reader address whose book part is %s, no address, gets what a title address of it gets', async segment => {
  createPreview.mockImplementation(() => copy(undefined))
  const work = `https://stub.fkn.app/title/${segment}`
  const reader = `https://stub.fkn.app/read/${segment}/webtoon:en.2154-315`
  const titled = await call(work)
  await titled.kept
  const titleAsked = asked.splice(0).map(({ uri, site }) => ({ uri, site }))
  cache.clear()
  const read = await call(reader)
  await read.kept
  expect(asked.map(({ uri, site }) => ({ uri, site }))).toEqual(titleAsked)
  expect(meta(read.html, 'og:title'), 'the control: the plain card').toEqual(['Stub'])
  expect(read.html).toBe(titled.html.replaceAll(work, reader))
})

test('a crawler on a short link gets its address\'s card, kept under the same key, with the short link as its url', async () => {
  const watch = '/watch/ag:(anilist:195604,mal:61967)/ag:(anizip:19444-1)/extsrc:9166874?plugins=https:stub.plugins.banou.dev'
  const address = `https://anime.fkn.app${SHORT_PATH}${shortenPath(watch)}`
  const { html, kept: done } = await call(address)
  await done
  expect(asked.map(({ uri, site }) => ({ uri, site }))).toEqual([{ uri: 'ag:(anilist:195604,mal:61967)', site: 'anime' }])
  expect(meta(html, 'og:title')).toEqual(['Black Clover Season 2'])
  expect(meta(html, 'og:url')).toEqual([address])
  expect(kept('anime', 'ag:(anilist:195604,mal:61967)')).toBeDefined()
})

// Mutation: leave `read` out of the short links' routes.
test('a crawler on a short link to a reader address gets its book\'s card, with the short link as its url', async () => {
  createPreview.mockImplementation(() => copy(BOOK))
  const address = `https://stub.fkn.app${SHORT_PATH}${shortenPath(new URL(READER).pathname)}`
  const { html } = await call(address)
  expect(asked.map(({ uri, site }) => ({ uri, site }))).toEqual([{ uri: BOOK_URI, site: 'stub' }])
  expect(meta(html, 'og:title')).toEqual([BOOK.title])
  expect(meta(html, 'og:url')).toEqual([address])
})

// Mutation: read the canonical off the request's url rather than the address the short link opens.
test('a crawler on a short link to a title, its name an old one, gets the title page under the work\'s name as its url', async () => {
  const named = '/title/ag:(anilist:195604)/black-clover?plugins=https:stub.plugins.banou.dev'
  const address = `https://anime.fkn.app${SHORT_PATH}${shortenPath(named)}`
  expect(address, 'the control: the short link carries the name').toMatch(/\/s\/[\w-]+\/black-clover$/)
  const { html } = await call(address)
  const canonical = 'https://anime.fkn.app/title/ag:(anilist:195604)/black-clover-season-2'
  expect(meta(html, 'og:url')).toEqual([`${canonical}?plugins=https:stub.plugins.banou.dev`])
  expect(canonicals(html)).toEqual([canonical])
})

// Mutation: keep the address's whole query on either.
test('a work\'s canonical address carries no query, and its card\'s url the sources the address names alone', async () => {
  const { html } = await call('https://anime.fkn.app/media/ag:(anilist:195604)/old?trace=1&plugins=https:stub.plugins.banou.dev&fbclid=abc')
  const canonical = 'https://anime.fkn.app/title/ag:(anilist:195604)/black-clover-season-2'
  expect(canonicals(html)).toEqual([canonical])
  expect(meta(html, 'og:url')).toEqual([`${canonical}?plugins=https:stub.plugins.banou.dev`])
  const repeated = await call(`${canonical}?plugins=npm:@banou/stub-jellyfin&trace=1&plugins=https:stub.plugins.banou.dev`)
  expect(meta(repeated.html, 'og:url')).toEqual([`${canonical}?plugins=https:stub.plugins.banou.dev,npm:@banou/stub-jellyfin`])
  const plain = await call('https://anime.fkn.app/title/ag:(anilist:195604)?trace=1&utm_source=chat')
  expect(canonicals(plain.html)).toEqual([canonical])
  expect(meta(plain.html, 'og:url')).toEqual([canonical])
  const watch = 'https://anime.fkn.app/watch/ag:(anilist:195604)/ag:(anizip:19444-1)'
  const watched = await call(`${watch}?trace=1`)
  expect(canonicals(watched.html), 'a watch address is its own').toEqual([watch])
  expect(meta(watched.html, 'og:url')).toEqual([`${watch}?trace=1`])
  const shared = await call(`${watch}?plugins=npm:one&t=12&plugins=npm:two`)
  expect(meta(shared.html, 'og:url')).toEqual([`${watch}?t=12&amp;plugins=npm:one,npm:two`])
})

test('a work titled in no Latin letters gets its own letters as its name, a valid address', async () => {
  createPreview.mockImplementation(() => copy({ title: '葬送のフリーレン' }))
  const { html } = await call('https://anime.fkn.app/title/ag:(anilist:154587)')
  const [canonical] = canonicals(html)
  expect(canonical).toBe('https://anime.fkn.app/title/ag:(anilist:154587)/%E8%91%AC%E9%80%81%E3%81%AE%E3%83%95%E3%83%AA%E3%83%BC%E3%83%AC%E3%83%B3')
  expect(new URL(canonical!).href).toBe(canonical)
  expect(decodeURIComponent(new URL(canonical!).pathname.split('/').at(-1)!)).toBe('葬送のフリーレン')
})

test('a short link that does not open gets the page untouched', async () => {
  const { html, next } = await call(`https://anime.fkn.app${SHORT_PATH}AAAA`)
  expect(next).toHaveBeenCalledTimes(1)
  expect(html).toBe(SHELL)
  expect(asked).toEqual([])
})
