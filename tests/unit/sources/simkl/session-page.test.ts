import { parseHTML } from 'linkedom'
import { describe, expect, test, vi } from 'vite-plus/test'

import type { Frame } from '@fkn/lib'
import type { SimklChange } from '../../../../src/sources/simkl/changes'
import type { SimklTitle } from '../../../../src/sources/simkl/identity'

import { createSimklPage } from '../../../../src/sources/simkl/session-page'
import { simklSignedIn } from '../../../../src/sources/simkl/session'

const { document } = parseHTML('<html></html>')
const title: SimklTitle = { type: 'anime', id: '40002' }
const viewer = '123'
const row = `<a class="SimklItem has-rating list-onhold" href="/anime/40002/show" data-id="40002"
  style="--rating:'8';--last-episode-watched:'3';--episodes-watched-count:'3';--episodes-total-count:'12';"></a>`
const respond = (body: string, path = '/ajax/full/anime.php', status = 200, headers?: HeadersInit) => {
  const response = new Response(body, { status, headers })
  Object.defineProperty(response, 'url', { value: new URL(path, 'https://simkl.com/').href })
  return response
}
const account = () => respond('', '/123/?_=visit')
const rig = (...answers: Response[]) => {
  let n = 0
  const fetch = vi.fn(async (_url: string, _options: RequestInit) => {
    const next = answers.shift()
    if (!next) throw new Error('unexpected request')
    return next
  })
  return { fetch, page: createSimklPage({ document, fetch, nonce: () => String(++n) }) }
}

describe('the Simkl page', () => {
  test('only the profile Simkl redirected to can finish sign-in', async () => {
    const frame = (shownUrl: string, shown = true) => ({
      url: () => 'https://simkl.com/my/',
      currentUrl: async () => shownUrl,
      locator: () => ({ exists: async () => shown }),
    }) as unknown as Frame
    expect(await simklSignedIn(frame('https://simkl.com/123/'))).toBe(true)
    const signingIn = frame('https://passport.simkl.com/login/', false)
    const currentUrl = vi.spyOn(signingIn, 'currentUrl')
    expect(await simklSignedIn(signingIn)).toBe(false)
    expect(currentUrl).not.toHaveBeenCalled()
    expect(await simklSignedIn(frame(''))).toBe(false)
    expect(await simklSignedIn(frame('https://simkl.com/my/'))).toBe(false)
    expect(await simklSignedIn(frame('https://passport.simkl.com/123/'))).toBe(false)
  })

  test('accepts only the viewer profile, distinguishes a sign-in from a missing or blocked page', async () => {
    const { page } = rig(account(), respond('', 'https://passport.simkl.com/login/'), respond('', '/'), respond('', '/123', 429, { 'retry-after': '30' }))
    expect(await page.whoami(null)).toEqual({ kind: 'data', data: viewer })
    expect(await page.whoami(null)).toEqual({ kind: 'signed-out' })
    expect(await page.whoami(null)).toEqual({ kind: 'error' })
    expect(await page.whoami(null)).toEqual({ kind: 'blocked', retryAfter: 30 })
  })

  test('reads a title by its ID, returns only structured fields and checks the viewer', async () => {
    const { page, fetch } = rig(respond(row), account(), respond(row), respond('', '/456'))
    expect(await page.item({ title, viewer })).toEqual({
      kind: 'data', data: { ...title, status: 'PAUSED', progress: 3, lastEpisode: 3, score: 80, episodeCount: 12 },
    })
    const [path, init] = fetch.mock.calls[0]!
    expect(path).toBe('/ajax/full/anime.php?_=1')
    expect(JSON.parse(new URLSearchParams(init.body as string).get('state') ?? '{}')).toEqual({
      type: 'anime', section: 'discover', items: [40002], page: 1, limit: 10, view: { active: 'table' },
    })
    expect(await page.item({ title, viewer })).toEqual({ kind: 'changed' })
  })

  test('a zero count can authorize an anime edit only with a known empty last episode', async () => {
    const zero = row.replace("count:'3'", "count:'0'")
    const { page } = rig(respond(zero.replace("watched:'3'", "watched:'-'")), account(), respond(zero.replace("watched:'3'", "watched:'?'")), account())
    expect(await page.item({ title, viewer })).toMatchObject({ data: { progress: 0, lastEpisode: 0 } })
    expect(await page.item({ title, viewer })).toMatchObject({ data: { progress: 0, lastEpisode: null } })
  })

  test('reads all pages in order and drops a partial list on a block', async () => {
    const list = (item: string, more = '') => respond(`<main style="--count-after-filter-results:'2'">${item}</main>${more}`)
    const first = () => list(row, '<button class="pageMore"></button>')
    const { page, fetch } = rig(first(), list(row.replaceAll('40002', '40003')), account(), first(), respond('', '/', 429))
    const result = await page.list({ type: 'anime', viewer })
    if (result.kind !== 'data') throw new Error(result.kind)
    expect(result.data.map(item => item.entry.mediaUri)).toEqual(['simkl:40002', 'simkl:40003'])
    for (const index of [0, 1]) expect(JSON.parse(new URLSearchParams(fetch.mock.calls[index]![1].body as string).get('state')!))
      .toEqual({ type: 'anime', section: 'list', user: viewer, user_list: 0, page: index + 1, limit: 100, view: { active: 'table' } })
    expect(await page.list({ type: 'anime', viewer })).toEqual({ kind: 'blocked', retryAfter: null })
  })

  test('a change of account prevents the pending write', async () => {
    const { fetch, page } = rig(respond('', '/456'))
    expect(await page.write({ title, viewer, change: { kind: 'remove' } })).toEqual({ kind: 'changed' })
    expect(fetch.mock.calls.map(([, init]) => init.method)).toEqual(['HEAD'])
  })

  test('sends only the requested edit, on fresh addresses, and refuses invalid results', async () => {
    const actions: [SimklChange, string, object][] = [
      [{ kind: 'rating', stars: 0 }, 'action=setStars&id_common=40002&stars=0', { ans: 'OK' }],
      [{ kind: 'status', status: 'PAUSED' }, 'action=moveTo&id=40002&t=5', { ans: 'OK' }],
      [{ kind: 'progress', progress: 3 }, 'action=lastSeenSave&id=40002&format=s1e3&uncheck=false&tvType=anime', { ans: '', lastSeen: '3/12' }],
      [{ kind: 'previous' }, 'action=checkPrev&id=40002&idAsCommon=1&pType=anime', { ans: '2/12', count: 16.6 }],
      [{ kind: 'remove' }, 'action=moveTo&id=40002&t=6', { ans: 'OK' }],
    ]
    const { page, fetch } = rig(...actions.flatMap(([, , answer]) => [account(), respond(JSON.stringify(answer))]), account(), respond('no answer'))
    for (const [change, expected] of actions) {
      expect(await page.write({ viewer, title, change })).toEqual({ kind: 'data', data: true })
      const [url, options] = fetch.mock.calls.at(-1)!
      expect(url).toBe('/ajax/full/my_list.php?_=' + fetch.mock.calls.length)
      expect(options).toMatchObject({ method: 'POST', credentials: 'same-origin', redirect: 'error' })
      expect(options.body).toBe(expected)
    }
    expect(await page.write({ viewer, title, change: { kind: 'remove' } })).toEqual({ kind: 'error' })
  })

  test('refuses unsupported edit shapes without sending anything', async () => {
    const { page, fetch } = rig()
    expect(await page.write({ viewer, title, change: { kind: 'rating', stars: 11 } })).toEqual({ kind: 'error' })
    expect(await page.write({ viewer, title: { ...title, type: 'tv' }, change: { kind: 'progress', progress: 5 } })).toEqual({ kind: 'error' })
    expect(await page.write({ viewer, title: { ...title, type: 'movies' }, change: { kind: 'previous' } })).toEqual({ kind: 'error' })
    expect(await page.item({ viewer, title: { ...title, id: '9x' } })).toEqual({ kind: 'error' })
    expect(fetch).not.toHaveBeenCalled()
  })
})
