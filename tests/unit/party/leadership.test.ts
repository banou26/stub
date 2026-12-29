import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'

import { createPartyStore, PARTY_SESSION_KEY } from '../../../src/party/store'
import { decodePartyMessage, encodePartyMessage } from '../../../src/party/protocol'
import { api, fakeRoom, INVITE, memoryStorage } from './fake-room'

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers() })

const together = async () => {
  const peers = ['host', 'guest', 'friend'].map(self => {
    const room = fakeRoom({ self, owner: 'host', members: ['host', 'guest', 'friend'] })
    const storage = memoryStorage()
    return { ...room, storage, party: createPartyStore(api(room.room), storage) }
  })
  const [host, guest, friend] = peers as [typeof peers[number], typeof peers[number], typeof peers[number]]
  await host.party.create()
  await guest.party.join(INVITE)
  await friend.party.join(INVITE)
  let seq = 0
  const deliver = (sender: typeof host, text: string) => {
    const message = { envelope: null, seq: ++seq, from: sender.room.self.id, at: Date.now(), text }
    peers.forEach(peer => peer.emit({ type: 'message', message, replayed: false }))
  }
  const handoff = (sender: typeof host) => {
    const text = sender.sent.findLast(value => JSON.parse(value).t === 'leader')
    expect(text).toBeDefined()
    deliver(sender, text!)
  }
  return { peers, host, guest, friend, deliver, handoff }
}

test('handing off and taking back the lead applies in room order, with moderation staying with the owner', async () => {
  const { host, guest, friend, deliver, handoff } = await together()
  const heard = vi.fn()
  friend.party.onMessage(heard)
  await host.party.transferLeader('guest')
  expect(guest.party.getState()).toMatchObject({ role: 'guest' })
  handoff(host)
  expect(host.party.getState()).toMatchObject({ owner: 'host', leader: 'guest', role: 'guest' })
  expect(guest.party.getState()).toMatchObject({ owner: 'host', leader: 'guest', role: 'host' })
  await guest.party.kick('friend')
  expect(guest.room.remove).not.toHaveBeenCalled()
  await host.party.kick('friend')
  expect(host.room.remove).toHaveBeenCalledWith('friend')
  const nav = encodePartyMessage({ t: 'nav', path: '/watch/a/b' })
  deliver(host, nav)
  expect(heard).not.toHaveBeenCalled()
  deliver(guest, nav)
  expect(heard).toHaveBeenCalledExactlyOnceWith({ t: 'nav', path: '/watch/a/b' }, expect.objectContaining({ from: 'guest' }))
  expect(friend.party.hostPath()).toBe('/watch/a/b')
  await host.party.reclaimLeader()
  handoff(host)
  expect(host.party.getState()).toMatchObject({ role: 'host', owner: 'host' })
  expect(guest.party.getState()).toMatchObject({ role: 'guest' })
  expect(friend.party.hostPath()).toBeUndefined()
  deliver(guest, nav)
  expect(heard).toHaveBeenCalledOnce()
  deliver(host, nav)
  expect(heard).toHaveBeenCalledTimes(2)
})

test('a follower cannot take the lead, and a departed leader returns control to the host', async () => {
  const { host, guest, friend, handoff, deliver } = await together()
  await expect(friend.party.transferLeader('guest')).rejects.toMatchObject({ code: 'not-authorized' })
  await expect(friend.party.reclaimLeader()).rejects.toMatchObject({ code: 'not-authorized' })
  deliver(friend, JSON.stringify({ wt: 1, t: 'leader', to: 'friend' }))
  expect(friend.party.getState()).toMatchObject({ role: 'guest' })
  await host.party.transferLeader('guest')
  handoff(host)
  deliver(guest, encodePartyMessage({ t: 'state', path: '/watch/a/b', y: 0, grants: { all: ['play'], by: {} } }))
  expect(friend.party.may('play')).toBe(true)
  for (const peer of [host, friend]) peer.emit({ type: 'left', id: 'guest', reason: 'left' })
  expect(host.party.getState()).toMatchObject({ status: 'active', role: 'host' })
  expect(friend.party.may('play')).toBe(false)
  expect(friend.party.hostPath()).toBeUndefined()
  friend.emit({ type: 'left', id: 'host', reason: 'left' })
  expect(friend.party.getState()).toEqual({ status: 'ended', reason: 'host-left' })
})

test('a guest reopening an empty room does not displace the party owner or inherit playback', async () => {
  const { host, guest, friend, deliver } = await together()
  const snapshot = encodePartyMessage({ t: 'state', path: '/watch/a/b', y: 0, s: { time: 8, rate: 1, paused: false, at: Date.now() } })
  deliver(host, snapshot)
  expect(friend.party.hostPath()).toBe('/watch/a/b')
  for (const peer of [host, guest, friend]) {
    peer.room.owner = 'guest'
    peer.emit({ type: 'rejoined', seq: 0 })
  }
  await vi.advanceTimersByTimeAsync(0)
  expect(host.party.getState()).toMatchObject({ status: 'active', role: 'host', owner: 'host' })
  expect(guest.party.getState()).toMatchObject({ status: 'active', role: 'guest', owner: 'host' })
  expect(friend.party.hostPath()).toBeUndefined()
  deliver(guest, snapshot)
  expect(friend.party.hostPath()).toBeUndefined()
  deliver(host, snapshot)
  expect(friend.party.hostPath()).toBe('/watch/a/b')
  expect(host.storage.getItem(PARTY_SESSION_KEY + ':owner')).toBe('host')
  expect(host.room.leave).not.toHaveBeenCalled()
  await host.party.leave()
  expect(host.storage.getItem(PARTY_SESSION_KEY + ':owner')).toBeNull()
})

test('a tab returning from a break remembers who started its party', async () => {
  const { host } = await together()
  const returning = fakeRoom({ owner: 'guest', self: 'host', members: ['guest', 'host'] })
  const store = createPartyStore(api(returning.room), host.storage)
  await store.resume()
  expect(store.getState()).toMatchObject({ owner: 'host', role: 'host' })
  store.send({ t: 'nav', path: '/watch/a/b' })
  expect(returning.sent.map(decodePartyMessage)).toContainEqual({ t: 'nav', path: '/watch/a/b' })
})

test('a returning host ignores an older guest’s guess but can still hand over playback', async () => {
  const { host, guest, deliver, handoff } = await together()
  host.room.owner = 'guest'
  host.emit({ type: 'rejoined', seq: 0 })
  await vi.advanceTimersByTimeAsync(0)
  // Older guests report the first seat in a reopened room without saying who started the party.
  deliver(guest, JSON.stringify({ wt: 1, t: 'leader.sync', leaderId: 'guest', sinceSeq: 0 }))
  expect(host.party.getState()).toMatchObject({ owner: 'host', role: 'host' })
  expect(host.party.may('play')).toBe(true)
  await host.party.transferLeader('guest')
  handoff(host)
  expect(host.party.getState()).toMatchObject({ owner: 'host', leader: 'guest', role: 'guest' })
})

test('a new guest who reopened the room restores moderation when the party host returns', async () => {
  const friend = fakeRoom({ self: 'friend', owner: 'friend', members: ['friend', 'host'] })
  const party = createPartyStore(api(friend.room), memoryStorage())
  await party.join(INVITE)
  expect(friend.room.grant).not.toHaveBeenCalled()
  const text = JSON.stringify({ wt: 1, t: 'leader.sync', leaderId: 'host', owner: 'host', sinceSeq: 0 })
  friend.emit({ type: 'message', message: { envelope: null, seq: 1, from: 'host', at: Date.now(), text }, replayed: false })
  expect(party.getState()).toMatchObject({ owner: 'host', role: 'guest' })
  expect(friend.room.grant).toHaveBeenCalledWith('host', 'remove')
  expect(friend.room.grant).toHaveBeenCalledWith('host', 'block')
})

test('a different participant cannot inherit an invitation from a reconnect', async () => {
  const { host } = await together()
  host.room.self.id = 'another'
  host.emit({ type: 'rejoined', seq: 4 })
  await vi.advanceTimersByTimeAsync(0)
  expect(host.party.invite()).toBeUndefined()
  expect(host.storage.getItem(PARTY_SESSION_KEY)).toBeNull()
  expect(host.room.leave).toHaveBeenCalledOnce()
})

test('an automatic party survives a new room owner without persisting an invitation or member id', async () => {
  const room = fakeRoom({ owner: 'host', self: 'host', members: ['host', 'guest'] })
  const storage = memoryStorage()
  const store = createPartyStore(api(room.room), storage)
  const changed = vi.fn()
  const stop = store.hostActivity('/watch/a/b', changed)
  await vi.advanceTimersByTimeAsync(0)
  room.room.owner = 'guest'
  room.emit({ type: 'rejoined', seq: 0 })
  await vi.advanceTimersByTimeAsync(0)
  expect(store.getState()).toMatchObject({ owner: 'host', role: 'host', automatic: true })
  expect(changed).toHaveBeenCalledExactlyOnceWith(INVITE)
  expect(storage.store.size).toBe(0)
  stop()
  expect(store.getState()).toEqual({ status: 'idle' })
  expect(room.room.leave).toHaveBeenCalledOnce()
})
