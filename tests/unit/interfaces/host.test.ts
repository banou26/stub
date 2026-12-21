import { expect, test, vi } from 'vite-plus/test'

import type { UiResult, UiScreen } from '../../../src/plugin-sdk'
import { createUiHost, type TitleRecord } from '../../../src/interfaces/host'

const title: TitleRecord = {
  source: 'anilist', id: 154587, format: 'series', title: 'Frieren', year: 2023, art: 'https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/test.png',
}
const page = {
  card: title, synopsis: 'Example', parts: [{ kind: 'episode' as const, number: 1, mediaUri: 'anilist:154587', uri: 'anilist:154587-1' }],
}
const setup = () => {
  const open = vi.fn(async () => true)
  const navigate = vi.fn()
  const read = vi.fn(async () => ({ cards: [title], ...page }))
  const host = createUiHost({ read, open, navigate })
  const query = async (screen: UiScreen = { kind: 'home' }, cursor?: string) => {
    const rows: UiResult[] = []
    await host.api.browse({ id: 'r1', screen, cursor }, async row => { rows.push(row) })
    return rows.at(-1)!
  }
  const result = async () => {
    const row = await query()
    if (row.tag !== 'results') throw new Error(row.tag)
    return row.cards[0]!.ref
  }
  return { host, read, open, navigate, query, result }
}
const description = { protocol: 'stub-ui@1', screens: ['home', 'search', 'title'] }

test('no calls before negotiation, after revocation, or through another connection', async () => {
  const { query, host, read, result } = setup()
  expect(await query()).toEqual({ tag: 'denied' })
  expect(host.enable({ ...description, screens: ['home'] })).toBe(false)
  expect(host.enable({ ...description, protocol: 'stub-source@1' })).toBe(false)
  expect(read).not.toHaveBeenCalled()
  expect(host.enable(description)).toBe(true)
  const ref = await result()
  const other = setup()
  other.host.enable(description)
  expect(await other.query({ kind: 'title', ref })).toEqual({ tag: 'denied' })
  expect(other.read).not.toHaveBeenCalled()
  host.close()
  expect(host.enable(description)).toBe(false)
  expect(await host.api.requestOpen(ref)).toBe('stale')
  expect(await query()).toEqual({ tag: 'denied' })
})

test('a forged request cannot select a private field, provider, URL or arbitrary cursor', async () => {
  const { query, host, read, open } = setup()
  host.enable(description)
  for (const screen of [null, {}, { kind: 'history' }, { kind: 'search', text: 'x'.repeat(129) }, { kind: 'home', query: 'raw' }, { kind: 'title', ref: 'anilist:154587' }]) {
    expect(await query(screen as UiScreen)).toEqual({ tag: 'denied' })
    expect(await host.api.navigate(screen as UiScreen)).toBe(false)
  }
  expect(await query({ kind: 'home' }, 'https://example.org')).toEqual({ tag: 'denied' })
  expect(await host.api.requestOpen('/watch/a/b')).toBe('stale')
  expect(open).not.toHaveBeenCalled()
  expect(read).not.toHaveBeenCalled()
})

test('the plugin can browse and open an issued part without ever seeing internal data', async () => {
  const { host, query, result, navigate, open, read } = setup()
  host.enable(description)
  const ref = await result()
  expect(await host.api.navigate({ kind: 'title', ref }, 228)).toBe(true)
  expect(navigate).toHaveBeenCalledWith({ kind: 'title', title }, 228)
  const row = await query({ kind: 'title', ref })
  if (row.tag !== 'title') throw new Error(row.tag)
  expect(row.card).toEqual({ ref, title: 'Frieren', format: 'series', year: 2023, art: title.art })
  expect(row.parts).toEqual([{ ref: expect.any(String), kind: 'episode', number: 1 }])
  expect(await host.api.requestOpen(row.parts[0]!.ref)).toBe('opened')
  expect(open).toHaveBeenCalledOnce()
  read.mockResolvedValue({ ...page, cards: [], parts: [] })
  expect(await host.api.requestOpen(row.parts[0]!.ref)).toBe('stale')
  expect(open).toHaveBeenCalledOnce()
})

test('cancellation and teardown suppress a pending response without exposing errors', async () => {
  const { host, read, query } = setup()
  host.enable(description)
  const pending = Promise.withResolvers<Awaited<ReturnType<typeof read>>>()
  read.mockReturnValueOnce(pending.promise)
  const answer = query()
  await host.api.cancel('r1')
  pending.resolve({ cards: [title], ...page })
  expect(await answer).toEqual({ tag: 'cancelled' })
  read.mockRejectedValueOnce(new Error('private'))
  expect(await query()).toEqual({ tag: 'unavailable' })
  const again = Promise.withResolvers<Awaited<ReturnType<typeof read>>>()
  read.mockReturnValueOnce(again.promise)
  const late = query()
  host.close()
  again.resolve({ cards: [title], ...page })
  expect(await late).toBeUndefined()
})

test('only a matching screen can use a page cursor, and responses never pass through unapproved fields or signed links', async () => {
  const { host, query, read } = setup()
  host.enable(description)
  const untrusted = {
    ...page, more: true, cards: Array.from({ length: 40 }, () => ({
      ...title, title: '<strong>Frieren</strong>', art: title.art + '?secret=1', private: 'secret',
    })),
  }
  read.mockResolvedValue(untrusted)
  const first = await query()
  if (first.tag !== 'results') throw Error(first.tag)
  expect(first.cards).toHaveLength(24)
  expect(first.cards[0]).toEqual({ title: 'Frieren', year: 2023, format: 'series', ref: expect.any(String) })
  expect(JSON.stringify(first)).not.toContain('secret')
  expect(first.next).toBeTruthy()
  expect(await query({ kind: 'search', text: 'Other' }, first.next)).toEqual({ tag: 'denied' })
  expect(await query({ kind: 'home' }, first.next)).toMatchObject({ tag: 'results' })
  expect(read).toHaveBeenCalledTimes(2)
  expect(read).toHaveBeenLastCalledWith({ kind: 'home' }, 2, expect.any(AbortSignal))
})

test('duplicate requests and too many outstanding reads cannot consume more catalogue slots', async () => {
  const { host, read, query } = setup()
  host.enable(description)
  const pending = Promise.withResolvers<Awaited<ReturnType<typeof read>>>()
  read.mockReturnValue(pending.promise)
  const started = ['r1', 'r2', 'r3', 'r4'].map(id => host.api.browse({ id, screen: { kind: 'home' } }, async () => {}))
  expect(await query()).toEqual({ tag: 'denied' })
  const receive = vi.fn(async () => {})
  await host.api.browse({ id: 'r5', screen: { kind: 'home' } }, receive)
  expect(receive).toHaveBeenCalledWith({ tag: 'denied' })
  expect(read).toHaveBeenCalledTimes(4)
  host.close()
  await Promise.all(started)
})

test('a pending handoff cannot survive an exit or a different title response', async () => {
  const { host, read, result, open } = setup()
  host.enable(description)
  const ref = await result()
  read.mockResolvedValueOnce({ ...page, cards: [], card: { ...title, id: 99 } })
  expect(await host.api.requestOpen(ref)).toBe('stale')
  const pending = Promise.withResolvers<Awaited<ReturnType<typeof read>>>()
  read.mockReturnValueOnce(pending.promise)
  const first = host.api.requestOpen(ref)
  expect(await host.api.requestOpen(ref)).toBe('stale')
  host.close()
  expect(await first).toBe('stale')
  expect(open).not.toHaveBeenCalled()
})

test('Back cancels revalidation and restores a fresh title reference on another mount', async () => {
  const { host, read, result, open } = setup()
  host.enable(description)
  const ref = await result()
  const pending = Promise.withResolvers<Awaited<ReturnType<typeof read>>>()
  read.mockReturnValueOnce(pending.promise)
  const action = host.api.requestOpen(ref)
  host.restore({ kind: 'home' })
  pending.resolve({ ...page, cards: [title] })
  expect(await action).toBe('stale')
  expect(open).not.toHaveBeenCalled()
  const other = setup()
  other.host.enable(description)
  expect(other.host.restore({ kind: 'title', title })).toEqual({ kind: 'title', ref: expect.not.stringMatching(ref) })
})
