import { expect, test, vi } from 'vite-plus/test'
import { accountTrackers, type TrackerLinkStorage } from '../../../src/tracking/account-trackers'
import { createConnections, siteSessionResolvers } from '../../../src/tracking/connections'
import type { PageApi } from '../../../src/tracking/site-session'
import type { SessionFrames } from '../../../src/tracking/session-frames'
import { trackerRows } from '../../../src/widget-calendar/trackers-data'
import { releasesOf } from '../../../src/router/calendar/model'

const file = (value: string, updatedAt = '1') => ({
  data: new TextEncoder().encode(value), sealedAt: '2026-12-22T00:00:00Z', updatedAt,
})
const fail = (code: string) => Object.assign(Error('refused'), { code })
const account = () => {
  let value: ReturnType<typeof file> | undefined
  let version = 0
  const guard = (stamp: string | null) => {
    if ((value?.updatedAt ?? null) !== stamp) throw fail('FKN_STORAGE_CONFLICT')
  }
  const readFileSealed = vi.fn(async () => {
    if (!value) throw fail('FKN_STORAGE_NOT_FOUND')
    return value
  })
  const write = vi.fn(async (_path: string, text: string, stamp: string | null) => {
    guard(stamp)
    value = file(text, String(++version))
  })
  const remove = vi.fn(async (_path: string, stamp: string) => {
    guard(stamp)
    value = undefined
  })
  return { readFileSealed, write, remove, text: () => value && new TextDecoder().decode(value.data) }
}

const device = (storage: ReturnType<typeof account>, timeout?: number) => {
  const reload = vi.fn()
  const stop = vi.fn()
  let change!: (event: { switched: boolean }) => void
  const broker = {
    ...storage,
    onChange: async listener => { change = listener; return stop },
    availability: vi.fn<TrackerLinkStorage['availability']>().mockResolvedValue('connected'),
    encryption: vi.fn(async () => ({ unlocked: true })),
  } satisfies TrackerLinkStorage
  const links = accountTrackers(broker, reload, { timeout })
  return { ...links, broker, reload, stop, change: (switched = true) => change({ switched }) }
}

test('the sync option disappears on lock even before this account has linked a tracker', async () => {
  const deviceA = device(account())
  await deviceA.check()
  expect(deviceA.ready()).toBe(true)
  const choices: boolean[] = []
  const stop = deviceA.watchChoice(() => choices.push(deviceA.ready()))
  deviceA.broker.encryption.mockResolvedValueOnce({ unlocked: false })
  await deviceA.check()
  expect(choices).toEqual([false])
  expect(deviceA.reload).not.toHaveBeenCalled()
  await deviceA.check()
  expect(choices.at(-1)).toBe(true)
  stop()
  deviceA.close()
})

test('a second device reads a live list with no local connection after the first device closes', async () => {
  const storage = account()
  const first = device(storage)
  const confirmed = first.begin('anilist')
  expect(storage.write).not.toHaveBeenCalled()
  expect(await confirmed.save()).toBe(true)
  first.close()
  expect(storage.text()).toBe('["anilist"]')
  const second = device(storage)
  const save = vi.fn()
  const local = createConnections(() => ({ getItem: () => null, setItem: save }), { postMessage: vi.fn() })
  let episode = 5
  const page = { list: async () => [{ uri: 'anilist:12', nextAiringEpisode: { episodeNumber: ++episode, airingAt: '2026-12-26T00:00:00Z' }, summary: { status: 'CURRENT', title: 'Fixture' } }] }
  const use = vi.fn(async (_site, read) => read(page))
  const frames = { use, watch: () => () => {} } as unknown as SessionFrames<PageApi>
  const sessions = siteSessionResolvers(frames, local, { account: second.scope })
  const calendar = async () => {
    const response = await sessions.call('anilist', 'list', {})
    return response.kind === 'response' ? releasesOf([], response.response as Awaited<ReturnType<typeof page.list>>) : []
  }
  expect(await calendar()).toEqual([])
  await second.check()
  expect(second.reload).toHaveBeenCalledExactlyOnceWith('anilist')
  expect(await calendar()).toMatchObject([{ episode: 6, listed: true }])
  expect(await calendar()).toMatchObject([{ episode: 7, listed: true }])
  expect(save).not.toHaveBeenCalled()
  expect(storage.write).toHaveBeenCalledOnce()
  const row = () => trackerRows({
    lists: [{ state: 'SIGNED_OUT', tracker: { id: 'anilist', name: 'AniList', signedIn: false } }],
    connected: id => Boolean(second.scope(id)), simkl: false, backend: 'cloud',
  })[0]
  expect(row()).toMatchObject({ state: 'signed-out', control: 'sign-in' })
  const linked = second.scope('anilist')!
  second.disconnect('anilist')
  expect(linked.aborted).toBe(true)
  expect(row()).toMatchObject({ state: 'not-connected' })
  expect(await calendar()).toEqual([])
  expect(use).toHaveBeenCalledTimes(2)
  expect(storage.text()).toBe('["anilist"]')
  expect(storage.remove).not.toHaveBeenCalled()
  second.close()
})

test('signing out here never disables the tracker on a second device or reopens it here on refresh', async () => {
  const storage = account()
  const phone = device(storage)
  const home = device(storage)
  await phone.begin('anilist').save()
  await home.check()
  const attached = home.scope('anilist')
  expect(attached).toBeDefined()
  phone.disconnect('anilist')
  await Promise.all([phone.check(), home.check()])
  expect(home.scope('anilist')).toBe(attached)
  expect(phone.scope('anilist')).toBeUndefined()
  await phone.begin('anilist').save()
  expect(phone.scope('anilist')?.aborted).toBe(false)
  expect(storage.write).toHaveBeenCalledOnce()
  expect(storage.remove).not.toHaveBeenCalled()
  home.close()
  phone.close()
})

test('a switch retires the old frame immediately and ignores a late sign-in and late storage answer', async () => {
  const storage = account()
  const current = device(storage)
  await current.begin('mal').save()
  const old = current.scope('mal')!
  const confirm = current.begin('anilist')
  const stale = Promise.withResolvers<ReturnType<typeof file>>()
  storage.readFileSealed.mockReturnValueOnce(stale.promise).mockResolvedValueOnce(file('["simkl"]'))
  const checking = current.check()
  await vi.waitFor(() => expect(storage.readFileSealed).toHaveBeenCalledTimes(2))
  current.change()
  expect(old.aborted).toBe(true)
  expect(current.scope('mal')).toBeUndefined()
  expect(await checking).toBe(false)
  expect(await confirm.save()).toBe(false)
  await vi.waitFor(() => expect(current.scope('simkl')).toBeTruthy())
  stale.resolve(file('["anilist"]'))
  await Promise.resolve()
  expect(current.scope('anilist')).toBeUndefined()
  expect(storage.write).toHaveBeenCalledOnce()
  current.close()
})

test('replacing an AniList viewer retires the previous session before storage answers', async () => {
  const storage = account()
  const current = device(storage)
  await current.begin('anilist').save()
  await current.begin('mal').save()
  const other = current.scope('mal')
  for (const change of ['window', 'another tab'] as const) {
    const before = current.scope('anilist')!
    const reading = Promise.withResolvers<ReturnType<typeof file>>()
    storage.readFileSealed.mockReturnValueOnce(reading.promise)
    current.reload.mockClear()
    const saved = change === 'window' ? current.begin('anilist').save() : current.recheck('anilist')
    expect(before.aborted, change).toBe(true)
    expect(current.scope('anilist')?.aborted).toBe(false)
    expect(current.scope('mal')).toBe(other)
    expect(current.reload).toHaveBeenCalledExactlyOnceWith('anilist')
    reading.resolve(file(storage.text()!))
    expect(await saved).toBe(true)
    expect(current.reload).toHaveBeenCalledOnce()
  }
  expect(storage.write).toHaveBeenCalledTimes(2)
  current.close()
})

test('the sign-in action waits for the new account if the first one changes during startup', async () => {
  const storage = account()
  const current = device(storage)
  const first = Promise.withResolvers<ReturnType<typeof file>>()
  const second = Promise.withResolvers<ReturnType<typeof file>>()
  storage.readFileSealed.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
  current.change()
  let settled = false
  const waiting = current.settled().then(() => { settled = true })
  await vi.waitFor(() => expect(storage.readFileSealed).toHaveBeenCalledOnce())
  current.change()
  await vi.waitFor(() => expect(storage.readFileSealed).toHaveBeenCalledTimes(2))
  const offeredEarly = settled
  second.resolve(file('["anilist"]'))
  await waiting
  first.resolve(file('[]'))
  expect(offeredEarly).toBe(false)
  expect(current.scope('anilist')).toBeDefined()
  expect(storage.write).not.toHaveBeenCalled()
  current.close()
})

test('a locked or disconnected account never reads or writes a sealed file or opens a tracker', async () => {
  const storage = account()
  const current = device(storage)
  current.broker.availability.mockResolvedValueOnce('disconnected').mockResolvedValueOnce('unknown')
  current.broker.encryption.mockResolvedValue({ unlocked: false })
  expect(await current.check()).toBe(false)
  expect(await current.begin('mal').save()).toBe(false)
  expect(await current.begin('anilist').save()).toBe(false)
  expect(storage.readFileSealed).not.toHaveBeenCalled()
  expect(storage.write).not.toHaveBeenCalled()
  expect(current.reload).not.toHaveBeenCalled()
  current.close()
})

test('no new connection is inferred from unsealed, unrecognized or malformed data', async () => {
  const storage = account()
  const current = device(storage)
  for (const answer of [
    file('["tapas"]'), file('["anilist","unknown"]'), file('bad data'), file('{}'),
    file('["simkl"]', ''), { ...file('["anilist"]'), sealedAt: '' },
  ]) {
    storage.readFileSealed.mockResolvedValueOnce(answer)
    expect(await current.begin('anilist').save()).toBe(false)
  }
  expect(storage.write).not.toHaveBeenCalled()
  expect(storage.remove).not.toHaveBeenCalled()
  expect(current.reload).not.toHaveBeenCalled()
  current.close()
})

test('concurrent device changes preserve other trackers and a quiet check never writes', async () => {
  const storage = account()
  const a = device(storage)
  const b = device(storage)
  expect(await Promise.all([a.begin('mal').save(), b.begin('trakt').save()])).toEqual([true, true])
  expect(JSON.parse(storage.text()!).sort()).toEqual(['mal', 'trakt'])
  const count = storage.write.mock.calls.length
  await a.check()
  const previous = a.scope('mal')
  await a.check()
  expect(a.scope('mal')).toBe(previous)
  expect(storage.write).toHaveBeenCalledTimes(count)
  b.disconnect('mal')
  await a.check()
  expect(a.scope('mal')).toBe(previous)
  expect(b.scope('mal')).toBeUndefined()
  expect(JSON.parse(storage.text()!).sort()).toEqual(['mal', 'trakt'])
  a.close()
  b.close()
})

test('returning to the app during a read checks the account once more, even with several focus events', async () => {
  const storage = account()
  const current = device(storage)
  const slow = Promise.withResolvers<ReturnType<typeof file>>()
  storage.readFileSealed.mockReturnValueOnce(slow.promise).mockResolvedValue(file('["anilist"]', '2'))
  const first = current.check()
  await vi.waitFor(() => expect(storage.readFileSealed).toHaveBeenCalledOnce())
  const returning = Array.from({ length: 12 }, () => current.check())
  slow.resolve(file('[]'))
  await Promise.all([first, ...returning])
  expect(storage.readFileSealed).toHaveBeenCalledTimes(2)
  expect(current.scope('anilist')).toBeDefined()
  expect(storage.write).not.toHaveBeenCalled()
  current.close()
})

test('a stalled read times out, and completing it later cannot save to the account', async () => {
  const storage = account()
  const current = device(storage, 40)
  const stalled = Promise.withResolvers<ReturnType<typeof file>>()
  storage.readFileSealed.mockReturnValueOnce(stalled.promise)
  expect(await current.begin('anilist').save()).toBe(false)
  stalled.resolve(file('[]'))
  await Promise.resolve()
  await Promise.resolve()
  expect(storage.write).not.toHaveBeenCalled()
  current.close()
})

test('a lock cancels a pending login, even if the same account is unlocked before the reply', async () => {
  const storage = account()
  const current = device(storage)
  await current.check()
  const linking = current.begin('anilist')
  current.broker.encryption.mockResolvedValueOnce({ unlocked: false })
  await current.check()
  expect(linking.signal.aborted).toBe(true)
  await current.check()
  expect(await linking.save()).toBe(false)
  expect(storage.write).not.toHaveBeenCalled()
  current.close()
})

test('a failed name upload keeps the confirmed frame here and a later refresh can finish the save', async () => {
  const storage = account()
  const current = device(storage)
  await current.check()
  storage.write.mockRejectedValueOnce(fail('FKN_STORAGE_UNAVAILABLE'))
  await current.begin('anilist').save()
  const signedIn = current.scope('anilist')
  expect(signedIn).toBeDefined()
  expect(storage.text()).toBeUndefined()
  await current.check()
  expect(current.scope('anilist')).toBe(signedIn)
  expect(storage.text()).toBe('["anilist"]')
  current.close()
})

test('an unanswered account probe preserves a pending save without granting a new connection', async () => {
  const storage = account()
  const current = device(storage)
  await current.check()
  current.broker.availability.mockResolvedValueOnce('unknown')
  expect(await current.begin('anilist').save()).toBe(false)
  const scope = current.scope('anilist')
  expect(scope).toBeDefined()
  expect(storage.write).not.toHaveBeenCalled()
  expect(await current.check()).toBe(true)
  expect(current.scope('anilist')).toBe(scope)
  expect(storage.text()).toBe('["anilist"]')

  current.disconnect('anilist')
  current.broker.availability.mockResolvedValueOnce('unknown')
  await current.check()
  await current.check()
  expect(current.scope('anilist')).toBeUndefined()
  current.close()
})

test('a failed name upload cannot follow an account switch or a local sign-out', async () => {
  for (const change of ['switch', 'disconnect'] as const) {
    const storage = account()
    const current = device(storage)
    await current.check()
    storage.write.mockRejectedValueOnce(fail('FKN_STORAGE_UNAVAILABLE'))
    await current.begin('anilist').save()
    if (change === 'switch') current.change()
    else current.disconnect('anilist')
    await current.check()
    expect(storage.write).toHaveBeenCalledOnce()
    expect(storage.text()).toBeUndefined()
    expect(current.scope('anilist')).toBeUndefined()
    current.close()
  }
})

test('finishing a prior login cannot undo a more recent disconnect of the same tracker', async () => {
  const storage = account()
  const current = device(storage)
  await current.begin('mal').save()
  const late = current.begin('mal')
  current.disconnect('mal')
  expect(await late.save()).toBe(false)
  expect(current.scope('mal')).toBeUndefined()
  expect(storage.text()).toBe('["mal"]')
  current.close()
})

test('a locked account drops a restored session and the next refresh can reopen it', async () => {
  const storage = account()
  const current = device(storage)
  await current.begin('anilist').save()
  const previous = current.scope('anilist')
  current.broker.encryption.mockResolvedValueOnce({ unlocked: false })
  expect(await current.check()).toBe(false)
  expect(previous?.aborted).toBe(true)
  expect(current.scope('anilist')).toBeUndefined()
  expect(await current.check()).toBe(true)
  expect(current.scope('anilist')?.aborted).toBe(false)
  expect(storage.write).toHaveBeenCalledOnce()
  current.close()
})
