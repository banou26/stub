// The page scripts as the build ships them, run the way `frame.evaluate` runs a source string on
// the cloud backend: `(<source>\n)` evaluated in the page's realm and, being a function, called with the
// arg (proxy-sandbox locator-modules.ts). Here the page's realm is this one, with its globals stubbed.
import { afterEach, expect, test, vi } from 'vite-plus/test'

import { resolve } from 'node:path'

import { expose } from 'osra'

import type { SessionPageApi } from '../../src/sources/anilist/session-page'
import type { CrunchyrollPageApi } from '../../src/sources/crunchyroll/session-page'
import type { MalPageApi } from '../../src/sources/mal/session-page'
import type { SauceNaoPageApi } from '../../src/scene/saucenao-page'
import type { TapasPageApi } from '../../src/sources/tapas/session-page'
import type { TraktPageApi } from '../../src/sources/trakt/session-page'

import { buildPageScript } from '../../scripts/page-script'
import { cut } from '../../src/sources/tapas/page-parts'
import { READ_SESSION_INSTALL, SESSION_INSTALL, SESSION_PORT_MESSAGE } from '../../src/tracking/session-frames'
import { ACCOUNT_ID, SEASON_ID, SERIES_ID, fakeCrunchyroll } from './sources/crunchyroll/watched-fixtures'
import { EPISODE_4_PAGE, loggedIn } from './sources/tapas/made-pages'

const STATE = Symbol.for(SESSION_INSTALL)

const inPage = (source: string): unknown => (0, eval)(`(${source}\n)`)

afterEach(() => {
  vi.unstubAllGlobals()
  delete (globalThis as Record<symbol, unknown>)[STATE]
})

test('ships one function expression that installs the session server in the page it runs in', async () => {
  const source = await buildPageScript(resolve(__dirname, '../../src/sources/anilist/session-page.ts'))

  const window = new EventTarget()
  const asked: string[] = []
  vi.stubGlobal('addEventListener', window.addEventListener.bind(window))
  vi.stubGlobal('al_token', 'T0kenRenderedForThisSession0000000000000')
  vi.stubGlobal('fetch', async (input: string, init: RequestInit) => {
    asked.push(`${input} ${(init.headers as Record<string, string>)['x-csrf-token']}`)
    return new Response(JSON.stringify({ data: { Viewer: { id: 7 } } }), { status: 200 })
  })

  const compiled = inPage(source)
  const serving = () => (inPage(READ_SESSION_INSTALL) as (name: string) => unknown)(SESSION_INSTALL)
  expect(typeof compiled).toBe('function')
  expect(serving(), 'a document with no install').toBeNull()
  expect((compiled as (arg: unknown) => unknown)({ kind: 'serve', appOrigin: 'https://anime.fkn.app', key: 'k1' })).toBe('installed')
  expect(globalThis, 'nothing but its own state lands on the page').not.toHaveProperty('__stubPageScript')
  expect(serving(), "the key the session frame's read finds").toBe('k1')

  const { port1, port2 } = new MessageChannel()
  window.dispatchEvent(new MessageEvent('message', { data: { type: SESSION_PORT_MESSAGE, key: 'k1' }, origin: 'https://anime.fkn.app', ports: [port2] }))
  const page = await expose<SessionPageApi>({}, { transport: port1 })
  const answer = await page.graphql({ query: 'query { Viewer { id } }' })
  port1.close()

  expect(answer.body).toEqual({ data: { Viewer: { id: 7 } } })
  expect(asked).toEqual(['/graphql T0kenRenderedForThisSession0000000000000'])
  expect(await (compiled as (arg: unknown) => Promise<boolean>)({ kind: 'viewer' }), 'the sign-in check the same script answers').toBe(true)
})

test('ships the MyAnimeList page script the same way, serving whoami and reading USER_NAME', async () => {
  const source = await buildPageScript(resolve(__dirname, '../../src/sources/mal/session-page.ts'))

  const window = new EventTarget()
  const asked: string[] = []
  vi.stubGlobal('addEventListener', window.addEventListener.bind(window))
  vi.stubGlobal('MAL', { USER_NAME: 'viewer' })
  vi.stubGlobal('fetch', async (input: string, init: RequestInit) => {
    asked.push(`${input.split('?')[0]} ${init.credentials}`)
    return new Response('<meta name=\'csrf_token\' content=\'0f9d61e1cb561a5d581cd53c0db5f26d0cf4f559\'>\nwindow.MAL.USER_NAME = "viewer"', { status: 200 })
  })

  const compiled = inPage(source) as (arg: unknown) => unknown
  expect(typeof compiled).toBe('function')
  expect(compiled({ kind: 'viewer' }), 'the sign-in check reads the page, and fetches nothing').toBe(true)
  expect(asked).toEqual([])
  expect(compiled({ kind: 'serve', appOrigin: 'https://anime.fkn.app', key: 'k1' })).toBe('installed')
  expect(globalThis, 'nothing but its own state lands on the page').not.toHaveProperty('__stubPageScript')

  const { port1, port2 } = new MessageChannel()
  window.dispatchEvent(new MessageEvent('message', { data: { type: SESSION_PORT_MESSAGE, key: 'k1' }, origin: 'https://anime.fkn.app', ports: [port2] }))
  const page = await expose<MalPageApi>({}, { transport: port1 })
  const whoami = await page.whoami({})
  port1.close()

  expect(whoami).toMatchObject({ kind: 'whoami', page: true, user: 'viewer', token: true })
  expect(asked).toEqual(['/about.php include'])

  vi.stubGlobal('MAL', { USER_NAME: '' })
  expect(compiled({ kind: 'viewer' }), 'signed out').toBe(false)
})

test("ships the Crunchyroll page script the same way, reading the season's progress and saving it on the site's own device id", async () => {
  const source = await buildPageScript(resolve(__dirname, '../../src/sources/crunchyroll/session-page.ts'))

  const window = new EventTarget()
  const site = fakeCrunchyroll()
  vi.stubGlobal('addEventListener', window.addEventListener.bind(window))
  vi.stubGlobal('location', { origin: 'https://www.crunchyroll.com' })
  vi.stubGlobal('document', { cookie: 'ajs_anonymous_id=x; device_id=the-sites-own-device; c=1' })
  vi.stubGlobal('fetch', site.send)

  const compiled = inPage(source) as (arg: unknown) => unknown
  expect(compiled({ kind: 'serve', appOrigin: 'https://anime.fkn.app', key: 'k1' })).toBe('installed')
  expect(globalThis, 'nothing but its own state lands on the page').not.toHaveProperty('__stubPageScript')

  const { port1, port2 } = new MessageChannel()
  window.dispatchEvent(new MessageEvent('message', { data: { type: SESSION_PORT_MESSAGE, key: 'k1' }, origin: 'https://anime.fkn.app', ports: [port2] }))
  const page = await expose<CrunchyrollPageApi>({}, { transport: port1 })
  const answer = await page.watched({ seriesId: SERIES_ID, seasonId: SEASON_ID })
  const saved = await page.save({ seriesId: SERIES_ID, seasonId: SEASON_ID, progress: 3 })
  port1.close()

  expect(answer).toEqual({ status: 200, body: null, held: { progress: 2, stars: null, watchlisted: false } })
  expect(saved).toEqual({ status: 200, body: null })
  expect(site.writes().map(({ method, url }) => `${method} ${new URL(url).pathname}`)).toEqual([`POST /content/v2/discover/${ACCOUNT_ID}/mark_as_watched/GJAEP0003`])
  expect(new URLSearchParams(site.asked[0]!.init.body as string).get('device_id'), 'no new device on the account').toBe('the-sites-own-device')
})

test('ships the Trakt page script the same way, reading the token from /__data.json and posting once without retrying', async () => {
  const source = await buildPageScript(resolve(__dirname, '../../src/sources/trakt/session-page.ts'))

  const window = new EventTarget()
  const asked: string[] = []
  vi.stubGlobal('addEventListener', window.addEventListener.bind(window))
  vi.stubGlobal('fetch', async (input: string, init: RequestInit) => {
    asked.push(`${init.method ?? 'GET'} ${input.split('?')[0]} ${(init.headers as Record<string, string>).authorization ?? init.credentials}`)
    return input.startsWith('/__data.json')
      ? new Response(JSON.stringify({ type: 'data', nodes: [{ type: 'data', data: [{ oidcAuth: 1 }, { token: 2 }, 'tok-1'] }] }), { status: 200 })
      : input.includes('/users/settings')
        ? new Response(JSON.stringify({ user: { username: 'viewer', email: 'viewer@example.com' } }), { status: 200 })
        : new Response(JSON.stringify({ added: { shows: 1 } }), { status: 201 })
  })

  const compiled = inPage(source) as (arg: unknown) => unknown
  expect(typeof compiled).toBe('function')
  expect(await compiled({ kind: 'viewer' }), 'the sign-in check asks Trakt who the token is').toBe(true)
  expect(compiled({ kind: 'serve', appOrigin: 'https://anime.fkn.app', key: 'k1' })).toBe('installed')
  expect(globalThis, 'nothing but its own state lands on the page').not.toHaveProperty('__stubPageScript')

  const { port1, port2 } = new MessageChannel()
  window.dispatchEvent(new MessageEvent('message', { data: { type: SESSION_PORT_MESSAGE, key: 'k1' }, origin: 'https://anime.fkn.app', ports: [port2] }))
  const page = await expose<TraktPageApi>({}, { transport: port1 })
  const whoami = await page.whoami({})
  const posted = await page.post({ path: '/sync/watchlist', body: { shows: [{ ids: { trakt: 1 } }] } })
  port1.close()

  expect(whoami).toMatchObject({ kind: 'answer', status: 200, body: 'viewer' })
  expect(posted).toMatchObject({ kind: 'answer', status: 201 })
  expect(asked).toEqual([
    'GET /__data.json include',
    'GET https://apiz.trakt.tv/users/settings Bearer tok-1',
    'GET /__data.json include',
    'GET https://apiz.trakt.tv/users/settings Bearer tok-1',
    'POST https://apiz.trakt.tv/sync/watchlist Bearer tok-1',
  ])
})

test('ships the SauceNAO page script the same way, posting FormData to /search.php on the same origin', async () => {
  const source = await buildPageScript(resolve(__dirname, '../../src/scene/saucenao-page.ts'))

  const window = new EventTarget()
  const requests: { input: string, credentials?: RequestCredentials, dbs: string[], fileSize: number }[] = []
  vi.stubGlobal('addEventListener', window.addEventListener.bind(window))
  vi.stubGlobal('fetch', async (input: string, init: RequestInit) => {
    const form = init.body as FormData
    const file = form.get('file') as File
    requests.push({
      input,
      credentials: init.credentials,
      dbs: form.getAll('dbs[]').map(String),
      fileSize: file.size,
    })
    return new Response('<table class="resulttable"></table>', { status: 200 })
  })

  const compiled = inPage(source) as (arg: unknown) => unknown
  expect(typeof compiled).toBe('function')
  expect(compiled({ kind: 'serve', appOrigin: 'https://movies.fkn.app', key: 'k1' })).toBe('installed')
  expect(globalThis, 'nothing but its own state lands on the page').not.toHaveProperty('__stubPageScript')

  const { port1, port2 } = new MessageChannel()
  window.dispatchEvent(new MessageEvent('message', { data: { type: SESSION_PORT_MESSAGE, key: 'k1' }, origin: 'https://movies.fkn.app', ports: [port2] }))
  const page = await expose<SauceNaoPageApi>({}, { transport: port1 })
  const answer = await page.search({ bytes: new Uint8Array([9, 8, 7]), mimeType: 'image/jpeg', dbs: [23, 24] })
  port1.close()

  expect(answer).toEqual({ status: 200, html: '<table class="resulttable"></table>' })
  expect(requests).toEqual([{ input: '/search.php', credentials: 'same-origin', dbs: ['23', '24'], fileSize: 3 }])
})

test('ships the Tapas page script the same way, reading an episode on the page\'s own fetch and handing back its cut', async () => {
  const source = await buildPageScript(resolve(__dirname, '../../src/sources/tapas/session-page.ts'))

  const window = new EventTarget()
  const asked: [string, RequestInit][] = []
  vi.stubGlobal('addEventListener', window.addEventListener.bind(window))
  vi.stubGlobal('fetch', async (input: string, init: RequestInit) => {
    asked.push([input.split('?')[0]!, init])
    return new Response(loggedIn(EPISODE_4_PAGE), { status: 200 })
  })

  const compiled = inPage(source) as (arg: unknown) => unknown
  expect(typeof compiled).toBe('function')
  expect(compiled({ kind: 'serve', appOrigin: 'https://stub.fkn.app', key: 'k1' })).toBe('installed')
  expect(globalThis, 'nothing but its own state lands on the page').not.toHaveProperty('__stubPageScript')

  const { port1, port2 } = new MessageChannel()
  window.dispatchEvent(new MessageEvent('message', { data: { type: SESSION_PORT_MESSAGE, key: 'k1' }, origin: 'https://stub.fkn.app', ports: [port2] }))
  const page = await expose<TapasPageApi>({}, { transport: port1 })
  const episode = await page.episode({ episode: '2099909' })
  port1.close()

  expect(episode).toEqual({ kind: 'answered', status: 200, page: cut(EPISODE_4_PAGE, '2099909'), signedIn: true })
  expect(asked).toEqual([['https://tapas.io/episode/2099909', { credentials: 'include', redirect: 'manual' }]])
})
