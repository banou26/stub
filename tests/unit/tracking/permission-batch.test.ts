import { describe, expect, test, vi } from 'vite-plus/test'
import { CRUNCHYROLL_DOMAINS } from '../../../src/sources/crunchyroll/session'
import { createFirstPermissions, firstSites, permissionRows } from '../../../src/tracking/permission-batch'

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

  test('Home asks only for connected trackers, once, without using up the full app visit', async () => {
    const store = memory()
    const ask = vi.fn(async () => [no])
    const widget = createFirstPermissions(ask, () => store)
    const load = async () => ({ backend: 'cloud' as const, sites: targets.slice(0, 2) })
    widget.start('calendar', load)
    expect(await widget.before('mal')).toBe(false)
    expect(ask).toHaveBeenCalledExactlyOnceWith('cloud', permissionRows('cloud', targets.slice(0, 2)))
    const cold = createFirstPermissions(ask, () => store)
    cold.start('calendar', load)
    expect(await cold.before('anilist')).toBe(false)
    expect(ask).toHaveBeenCalledOnce()
    ask.mockResolvedValueOnce([yes, yes, yes, yes])
    const app = createFirstPermissions(ask, () => store)
    app.start('app', async () => ({ backend: 'cloud', sites: targets }))
    expect(await app.before('simkl')).toBe(true)
    expect(ask).toHaveBeenLastCalledWith('cloud', permissionRows('cloud', targets.slice(2)))
    expect(await app.before('mal')).toBe(false)
  })

  test('the widget after the app and an unconnected widget have no new request to make', async () => {
    const store = memory()
    const ask = vi.fn(async () => [yes, yes, yes, yes])
    const empty = createFirstPermissions(ask, () => store)
    empty.start('calendar', async () => ({ backend: 'cloud', sites: [] }))
    await empty.before('mal')
    expect(ask).not.toHaveBeenCalled()
    const app = createFirstPermissions(ask, () => store)
    app.start('app', async () => ({ backend: 'cloud', sites: targets }))
    expect(await app.before('trakt')).toBe(true)
    const widget = createFirstPermissions(ask, () => store)
    widget.start('calendar', async () => ({ backend: 'cloud', sites: targets.slice(0, 4) }))
    expect(await widget.before('trakt')).toBe(true)
    expect(ask).toHaveBeenCalledOnce()
  })

  test('a list already approved on Home does not wait for a different permission card', async () => {
    const store = memory()
    const answer = Promise.withResolvers<{ allow: boolean }[]>()
    const ask = vi.fn(() => answer.promise).mockResolvedValueOnce([yes])
    const first = createFirstPermissions(ask, () => store)
    first.start('calendar', async () => ({ backend: 'cloud', sites: targets.slice(0, 1) }))
    expect(await first.before('anilist')).toBe(true)
    const second = createFirstPermissions(ask, () => store)
    second.start('calendar', async () => ({ backend: 'cloud', sites: targets.slice(0, 2) }))
    const read = vi.fn()
    try {
      await vi.waitFor(() => expect(ask).toHaveBeenCalledTimes(2))
      void second.before('anilist')!.then(read)
      await Promise.resolve()
      expect(read).toHaveBeenCalledExactlyOnceWith(true)
    } finally {
      answer.resolve([no])
      await second.before('mal')
    }
    expect(second.deferred('mal')).toBe(true)
    expect(second.deferred('anilist')).toBe(false)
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
    const tile = createFirstPermissions(ask, () => store)
    tile.start('calendar', async () => ({ backend: 'cloud', sites: targets.slice(0, 4) }))
    expect(await tile.before('simkl')).toBe(false)
    expect(await tile.before('mal')).toBe(true)
    expect(tile.deferred('plugin')).toBe(false)
    ask.mockResolvedValueOnce([no])
    expect(await tile.retry('simkl', 'cloud')).toBe(false)
    expect(tile.deferred('simkl')).toBe(true)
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
