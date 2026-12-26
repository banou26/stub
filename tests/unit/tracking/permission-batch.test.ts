import { describe, expect, test, vi } from 'vite-plus/test'
import { CRUNCHYROLL_DOMAINS } from '../../../src/sources/crunchyroll/session'
import { createFirstPermissions, FIRST_PERMISSIONS_KEY, firstSites, permissionRows } from '../../../src/tracking/permission-batch'

const targets = firstSites('stub', 'JP', [])
const memory = () => {
  const values = new Map<string, string>()
  return { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => values.set(key, value) }
}
const yes = { allow: true }
const no = { allow: false }

describe('the first permission card', () => {
  test('one cloud entry per purpose, including the actual tracker and player hosts', () => {
    const rows = permissionRows('cloud', targets)
    expect(rows.map(row => row.reason)).toEqual([
      'Read and update your lists', 'Play episodes and films', 'Open chapters', 'Find a scene from a picture',
    ])
    expect(rows.every(row => row.category === 'evaluation' && row.hosts.length <= 16)).toBe(true)
    expect(rows[0]!.hosts).toEqual(['anilist.co', 'myanimelist.net', 'simkl.com', 'app.trakt.tv'])
    expect(rows[1]!.hosts).toEqual([...CRUNCHYROLL_DOMAINS, 'www.amazon.co.jp'])
    expect(rows[2]!.hosts).toEqual(['mangaplus.shueisha.co.jp', 'tapas.io'])
    expect(rows[3]!.hosts).toEqual(['saucenao.com'])
  })

  test('one entry per website on the extension, including just the regional Prime site', () => {
    const rows = permissionRows('extension', firstSites('stub', 'FR', []))
    expect(rows.map(row => row.hosts)).toEqual([
      ['anilist.co'], ['myanimelist.net'], ['simkl.com'], ['app.trakt.tv'], CRUNCHYROLL_DOMAINS,
      ['www.primevideo.com'], ['mangaplus.shueisha.co.jp'], ['tapas.io'], ['saucenao.com'],
    ])
    expect(rows.slice(0, 4).every(row => row.reason === 'Read and update your lists')).toBe(true)
  })

  test('leaves out disabled sources and the ones a branded site never reaches', () => {
    for (const site of ['movie', 'series'] as const) {
      const rows = permissionRows('cloud', firstSites(site, 'GB', ['simkl']))
      expect(rows.map(row => row.hosts)).toEqual([['app.trakt.tv'], ['www.amazon.co.uk'], ['saucenao.com']])
    }
    expect(firstSites('anime', 'DE', ['cr', 'mal']).map(site => site.id))
      .toEqual(['anilist', 'simkl', 'trakt', 'amazon', 'saucenao'])
  })

  test('pending consent holds only the protected reads, and a refusal survives reload until an explicit retry', async () => {
    const store = memory()
    const pending = Promise.withResolvers<{ allow: boolean }[]>()
    const ask = vi.fn(() => pending.promise)
    const gate = createFirstPermissions(ask, () => store)
    const open = () => gate.start('app', async () => ({ backend: 'cloud', sites: targets }))
    open()
    open()
    const result = vi.fn()
    const read = gate.before('anilist')!.then(result)
    expect(gate.before('plugin')).toBeUndefined()
    await vi.waitFor(() => expect(ask).toHaveBeenCalledOnce())
    expect(result).not.toHaveBeenCalled()
    pending.resolve([no, yes, yes, no])
    await read
    expect(result).toHaveBeenCalledExactlyOnceWith(false)
    expect(await gate.before('trakt')).toBe(false)
    expect(await gate.before('cr')).toBe(true)
    const again = createFirstPermissions(ask, () => store)
    again.start('app', async () => ({ backend: 'cloud', sites: targets }))
    expect(await again.before('anilist')).toBe(false)
    expect(ask).toHaveBeenCalledOnce()
    again.resume('anilist')
    expect(await again.before('anilist')).toBe(true)
    expect(await again.before('mal')).toBe(false)
  })

  test('partial extension choices apply only to their own websites', async () => {
    const ask = vi.fn(async () => targets.map(site => site.id === 'mal' ? no : yes))
    const store = memory()
    const gate = createFirstPermissions(ask, () => store)
    gate.start('app', async () => ({ backend: 'extension', sites: targets }))
    expect(await gate.before('mal')).toBe(false)
    expect(await gate.before('anilist')).toBe(true)
    expect(ask).toHaveBeenCalledExactlyOnceWith('extension', permissionRows('extension', targets))
  })

  test('Home handles Not now, a silent refusal after reload and Allow on a fresh Calendar', async () => {
    const store = memory()
    const ask = vi.fn(async () => [yes]).mockResolvedValueOnce([no]).mockResolvedValueOnce([no])
    const load = async () => ({ backend: 'cloud' as const, sites: targets.slice(0, 1) })
    for (const allowed of [false, false, true]) {
      const tile = createFirstPermissions(ask, () => store)
      tile.start('calendar', load)
      tile.start('calendar', load)
      expect(await tile.before('anilist')).toBe(allowed)
      expect(tile.deferred('anilist')).toBe(!allowed)
    }
    expect(ask.mock.calls).toEqual(Array(3).fill(['cloud', permissionRows('cloud', targets.slice(0, 1))]))
    expect(store.getItem(FIRST_PERMISSIONS_KEY)).toBeNull()

    const app = createFirstPermissions(ask.mockResolvedValueOnce([yes, yes, yes, yes]), () => store)
    app.start('app', async () => ({ backend: 'cloud', sites: targets }))
    expect(await app.before('anilist')).toBe(true)
    expect(ask).toHaveBeenLastCalledWith('cloud', permissionRows('cloud', targets))
  })

  test.each([
    { widget: ['anilist'], deferred: ['anilist'] },
    { started: true, deferred: ['anilist', 'cr'] },
  ])('the refreshed widget checks Home independently of an earlier pause in %j', async earlier => {
    const store = memory()
    store.setItem(FIRST_PERMISSIONS_KEY, JSON.stringify(earlier))
    const ask = vi.fn(async () => [yes])
    const tile = createFirstPermissions(ask, () => store)
    tile.start('calendar', async () => ({ backend: 'cloud', sites: targets.slice(0, 1) }))
    expect(await tile.before('anilist')).toBe(true)
    expect(ask).toHaveBeenCalledOnce()
    const changed = vi.fn()
    const stop = tile.watch('anilist', changed)
    tile.defer('anilist')
    expect(await tile.before('anilist')).toBe(false)
    expect(await tile.retry('anilist', 'cloud')).toBe(true)
    expect(changed).toHaveBeenCalledTimes(2)
    stop()
    expect(store.getItem(FIRST_PERMISSIONS_KEY)).toBe(JSON.stringify(earlier))
  })

  test('an empty widget makes no request and does not consume the app visit', async () => {
    const store = memory()
    const ask = vi.fn(async () => [yes])
    const empty = createFirstPermissions(ask, () => store)
    empty.start('calendar', async () => ({ backend: 'cloud', sites: [] }))
    await empty.before('mal')
    expect(ask).not.toHaveBeenCalled()
    expect(store.getItem(FIRST_PERMISSIONS_KEY)).toBeNull()
  })

  test('a first app visit can pick up Home approval after an older widget saved Not now', async () => {
    const store = memory()
    const previous = JSON.stringify({ started: false, widget: ['anilist', 'mal'], deferred: ['anilist', 'mal'] })
    store.setItem(FIRST_PERMISSIONS_KEY, previous)
    const ask = vi.fn(async () => [yes]).mockResolvedValueOnce([no]).mockResolvedValueOnce([no])
    const load = async () => ({ backend: 'cloud' as const, sites: targets.slice(0, 2) })
    for (const allowed of [false, true]) {
      const tile = createFirstPermissions(ask, () => store)
      tile.start('calendar', load)
      expect(await tile.before('anilist')).toBe(allowed)
      expect(await tile.before('mal')).toBe(allowed)
      expect(store.getItem(FIRST_PERMISSIONS_KEY)).toBe(previous)
    }
    const app = createFirstPermissions(ask, () => store)
    app.start('app', load)
    expect(await app.before('anilist')).toBe(true)
    expect(await app.before('mal')).toBe(true)
    app.defer('mal')
    const reopened = createFirstPermissions(ask, () => store)
    reopened.start('app', load)
    expect(await reopened.before('anilist')).toBe(true)
    expect(await reopened.before('mal')).toBe(false)
    expect(ask).toHaveBeenCalledTimes(5)
  })

  test('a tracker connected after Home started keeps a later refusal in that widget alone', async () => {
    const store = memory()
    const app = JSON.stringify({ started: true, deferred: ['cr'] })
    store.setItem(FIRST_PERMISSIONS_KEY, app)
    const tile = createFirstPermissions(vi.fn(), () => store)
    tile.start('calendar', async () => ({ backend: 'cloud', sites: [] }))
    expect(await tile.before('mal')).toBe(true)
    tile.defer('mal')
    expect(store.getItem(FIRST_PERMISSIONS_KEY)).toBe(app)
    expect(tile.deferred('mal')).toBe(true)
    expect(await tile.before('mal')).toBe(false)
  })

  test('the extension keeps its own dismissal across visits while cloud answers come from Home', async () => {
    const store = memory()
    const ask = vi.fn(async (backend: string) => [backend === 'cloud' ? yes : no])
    for (let visit = 0; visit < 2; visit++) {
      const tile = createFirstPermissions(ask, () => store)
      tile.start('calendar', async () => ({ backend: 'extension', sites: targets.slice(0, 2), synced: ['anilist'] }))
      expect(await tile.before('anilist')).toBe(true)
      expect(await tile.before('mal')).toBe(false)
    }
    expect(ask.mock.calls.map(([backend]) => backend)).toEqual(['cloud', 'extension', 'cloud'])
    expect(JSON.parse(store.getItem(FIRST_PERMISSIONS_KEY)!)).toEqual({ started: false, widget: ['mal'], deferred: ['mal'] })
  })

  test('a list already approved by FKN is available while another tracker waits for a decision', async () => {
    const store = memory()
    const answer = Promise.withResolvers<{ allow: boolean }[]>()
    const ask = vi.fn(() => answer.promise).mockResolvedValueOnce([yes])
    const tile = createFirstPermissions(ask, () => store)
    tile.start('calendar', async () => ({ backend: 'cloud', sites: targets.slice(0, 2) }))
    const read = vi.fn()
    const waiting = vi.fn()
    const first = tile.before('anilist')!.then(read)
    const second = tile.before('mal')!.then(waiting)
    try {
      await vi.waitFor(() => expect(read).toHaveBeenCalledExactlyOnceWith(true))
      expect(waiting).not.toHaveBeenCalled()
      expect(ask.mock.calls).toEqual(targets.slice(0, 2).map(site => ['cloud', permissionRows('cloud', [site])]))
    } finally {
      answer.resolve([no])
      await Promise.all([first, second])
    }
    expect(waiting).toHaveBeenCalledExactlyOnceWith(false)
    expect(tile.deferred('mal')).toBe(true)
    expect(tile.deferred('anilist')).toBe(false)
  })

  test('a failed Home request leaves that tracker unread until Retry or a fresh start', async () => {
    const store = memory()
    const ask = vi.fn(async () => [yes]).mockRejectedValueOnce(Error('broker unavailable')).mockResolvedValueOnce([])
    const tile = createFirstPermissions(ask, () => store)
    tile.start('calendar', async () => ({ backend: 'cloud', sites: targets.slice(0, 3) }))
    expect(await tile.before('anilist')).toBe(false)
    expect(await tile.before('mal')).toBe(false)
    expect(await tile.before('simkl')).toBe(true)
    expect(await tile.retry('mal', 'cloud')).toBe(true)
    expect(await tile.before('mal')).toBe(true)
    expect(await tile.before('anilist')).toBe(false)
    expect(store.getItem(FIRST_PERMISSIONS_KEY)).toBeNull()
  })

  test('the viewer can retry one site after the broker failed, without reloading or granting the rest', async () => {
    const store = memory()
    const ask = vi.fn(async () => [yes]).mockRejectedValueOnce(Error('broker unavailable'))
    const gate = createFirstPermissions(ask, () => store)
    const changed = vi.fn()
    const stop = gate.watch('anilist', changed)
    gate.start('app', async () => ({ backend: 'cloud', sites: targets }))
    expect(await gate.before('anilist')).toBe(false)
    expect(changed).toHaveBeenCalledOnce()
    expect(await gate.retry('anilist', 'cloud')).toBe(true)
    expect(changed).toHaveBeenCalledTimes(2)
    stop()
    expect(await gate.before('mal')).toBe(false)
    expect(await gate.before('anilist')).toBe(true)
    expect(ask).toHaveBeenLastCalledWith('cloud', permissionRows('cloud', targets.slice(0, 1)))
  })

  test('a browser that denies the lock still asks once and respects Not now', async () => {
    const store = memory()
    const ask = vi.fn(async () => [no, no, no, no])
    const gate = createFirstPermissions(ask, () => store)
    vi.stubGlobal('navigator', { locks: { request: async () => { throw Error('Unavailable') } } })
    try {
      gate.start('app', async () => ({ backend: 'cloud', sites: targets }))
      expect(await gate.before('mal')).toBe(false)
      expect(ask).toHaveBeenCalledOnce()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  test('a later refusal leaves only that site paused, including after reload and an unsuccessful retry', async () => {
    const store = memory()
    const ask = vi.fn(async () => [yes, yes, yes, yes])
    const app = createFirstPermissions(ask, () => store)
    app.start('app', async () => ({ backend: 'cloud', sites: targets }))
    expect(await app.before('simkl')).toBe(true)
    app.defer('simkl')
    app.defer('plugin')
    const again = createFirstPermissions(ask, () => store)
    again.start('app', async () => ({ backend: 'cloud', sites: targets }))
    expect(await again.before('simkl')).toBe(false)
    expect(await again.before('mal')).toBe(true)
    expect(again.deferred('plugin')).toBe(false)
    ask.mockResolvedValueOnce([no])
    expect(await again.retry('simkl', 'cloud')).toBe(false)
    expect(again.deferred('simkl')).toBe(true)
    expect(ask).toHaveBeenCalledTimes(2)
  })

  test('two starts in the same storage share the first answer, even while the viewer considers it', async () => {
    const store = memory()
    const answer = Promise.withResolvers<{ allow: boolean }[]>()
    const ask = vi.fn(() => answer.promise)
    const first = createFirstPermissions(ask, () => store)
    const second = createFirstPermissions(ask, () => store)
    const visit = async () => ({ backend: 'cloud' as const, sites: targets })
    first.start('app', visit)
    second.start('app', visit)
    await vi.waitFor(() => expect(ask).toHaveBeenCalledOnce())
    answer.resolve([yes, no, yes, yes])
    expect(await first.before('mal')).toBe(true)
    expect(await second.before('mal')).toBe(true)
    expect(await second.before('cr')).toBe(false)
    expect(ask).toHaveBeenCalledOnce()
  })

  test('a blocked local store and a failed request leave the app usable', async () => {
    const ask = vi.fn(async () => { throw Error('unavailable') })
    const gate = createFirstPermissions(ask, () => { throw Error('storage disabled') })
    gate.start('app', async () => ({ backend: 'cloud', sites: targets }))
    expect(await gate.before('mal')).toBe(false)
    gate.resume('mal')
    expect(await gate.before('mal')).toBe(true)
    expect(ask).toHaveBeenCalledOnce()
  })
})
