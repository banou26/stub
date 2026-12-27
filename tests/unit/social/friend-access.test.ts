import type { Access, FriendProfileLinks } from '@banou/social'
import { expect, test, vi } from 'vite-plus/test'
import { allowedHosts, friendFeed } from '../../../src/social/friend-access'
import type { FriendMatch } from '../../../src/social/friend-lists'

const grant = (friendLinks: string[] = []) => ({
  ready: true as const, posts: [], activity: false, friends: true, asked: [], friendLinks,
})
const person = {
  name: 'alex', displayName: 'Lex',
  links: ['https://anilist.co/user/lex', 'https://myanimelist.net/profile/lex', 'https://unlisted.test/lex'],
  shared: [{ uri: 'mal:1', medium: 'VIDEO' as const, status: 'current' as const }],
}
const matches = (): FriendMatch[] => [{ name: 'alex', displayName: 'Lex', sources: ['anilist'], status: 'finished' }]

const setup = () => {
  const access = grant(['anilist.co'])
  let change!: (next: Access) => void
  let notify!: () => void
  let visible = true
  const off = vi.fn()
  const unwatch = vi.fn()
  const api = {
    access: vi.fn(async () => access),
    onAccess: vi.fn((listener: (next: Access) => void) => {
      change = listener
      listener(grant())
      return off
    }),
    ask: vi.fn(), stop: vi.fn(),
    friendLinks: vi.fn(async () => ({ ok: true as const, friends: [person] })),
  }
  const read = vi.fn(async (_people: FriendProfileLinks[], _signal: AbortSignal) => matches)
  const service = friendFeed(api, read, refresh => { notify = refresh; return unwatch }, () => visible)
  return {
    service, api, read, access, off, unwatch,
    setVisible: (isVisible: boolean) => { visible = isVisible; notify() },
    tell: (next: Access) => change(next),
    found: () => service.matches('mal:1', 'VIDEO'),
  }
}

test('room permission alone allows no profile reads, and host grants must be arrays of exact hosts', () => {
  expect(allowedHosts(grant())).toEqual([])
  expect(allowedHosts(grant(['other.test', 'anilist.co.other.test', 'myanimelist.net']))).toEqual(['myanimelist.net'])
  expect(allowedHosts(grant(['app.trakt.tv', 'anilist.co']))).toEqual(['anilist.co', 'app.trakt.tv'])
  expect(allowedHosts({ ...grant(), friendLinks: 'anilist.co' as unknown as string[] })).toEqual([])
})

test('a page of cards uses one subscription and one list read, sending only explicitly allowed links', async () => {
  const { service, api, read, tell, access, off, unwatch, found } = setup()
  const stops = Array.from({ length: 40 }, () => service.subscribe(vi.fn()))
  expect(api.onAccess).toHaveBeenCalledOnce()
  expect(api.friendLinks).not.toHaveBeenCalled()
  expect(api.ask).not.toHaveBeenCalled()
  tell(access)
  await vi.waitFor(() => expect(found()).toEqual(matches()))
  expect(api.friendLinks).toHaveBeenCalledExactlyOnceWith({ hosts: ['anilist.co'] })
  expect(read).toHaveBeenCalledExactlyOnceWith([
    { name: 'alex', displayName: 'Lex', links: ['https://anilist.co/user/lex'] },
  ], expect.any(AbortSignal))
  const signal = read.mock.calls[0]![1]
  for (const stop of stops.slice(1)) stop()
  expect(signal.aborted).toBe(false)
  stops[0]!()
  expect(signal.aborted).toBe(true)
  expect(found()).toEqual([])
  expect(off).toHaveBeenCalledOnce()
  expect(unwatch).toHaveBeenCalledOnce()
})

test('a hidden page clears its audience, and a roster change removes the last match', async () => {
  const { service, api, setVisible, found } = setup()
  const stop = service.subscribe(vi.fn())
  await service.refresh()
  expect(found()).toEqual(matches())
  setVisible(false)
  expect(found()).toEqual([])
  api.friendLinks.mockResolvedValueOnce({ ok: true, friends: [] })
  setVisible(true)
  await vi.waitFor(() => expect(api.friendLinks).toHaveBeenCalledTimes(2))
  expect(found()).toEqual([])
  stop()
})

test('a friend removing a link clears a page left open, even if the app still has permission', async () => {
  vi.useFakeTimers()
  const { service, api, found } = setup()
  const stop = service.subscribe(vi.fn())
  try {
    await service.refresh()
    expect(found()).toEqual(matches())
    api.friendLinks.mockResolvedValueOnce({ ok: true, friends: [] })
    await vi.advanceTimersByTimeAsync(3 * 60_000)
    expect(found()).toEqual([])
    expect(api.friendLinks).toHaveBeenCalledTimes(2)
    stop()
    await vi.advanceTimersByTimeAsync(3 * 60_000)
    expect(api.friendLinks).toHaveBeenCalledTimes(2)
  } finally {
    stop()
    vi.useRealTimers()
  }
})

test('a revoked grant and a late read after an account change never bring the previous names back', async () => {
  const { service, api, read, tell, found } = setup()
  const stop = service.subscribe(vi.fn())
  const delayed = Promise.withResolvers<typeof matches>()
  read.mockReturnValueOnce(delayed.promise)
  const listing = service.refresh()
  await vi.waitFor(() => expect(read).toHaveBeenCalledOnce())
  tell({ ready: false, reason: 'locked' })
  expect(read.mock.calls[0]![1].aborted).toBe(true)
  expect(found()).toEqual([])
  delayed.resolve(matches)
  await listing
  expect(found()).toEqual([])
  await service.refresh()
  expect(found()).toEqual(matches())
  api.friendLinks.mockRejectedValueOnce(Error('unavailable'))
  await service.refresh()
  expect(found()).toEqual([])
  stop()
})
