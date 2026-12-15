import { expect, test } from 'vite-plus/test'

import { STATUS_HEARTBEAT_MS, type HeardStatus } from '../../../src/party/store'
import { groupMarkers, hostPosition, partyMarkers } from '../../../src/party/positions'

const path = '/watch/show/episode'
const now = 100_000
const host = { time: 20, rate: 2, at: now - 5_000, paused: false }
const other: HeardStatus = { status: { path, s: 'loading', rate: 0, time: 12 }, at: now - 1_000 }

test('positions drift with the reported rate, keep pauses, reject other episodes and expire on silence', () => {
  const seen = new Map<string, HeardStatus>([
    ['paused', other],
    ['moving', { status: { path, s: 'ready', rate: 2, time: 8 }, at: now - 1_000 }],
    ['away', { status: { s: 'away' }, at: now }],
    ['other', { status: { s: 'ready', path: path + '2', time: 3, rate: 0 }, at: now }],
    ['old', { ...other, at: now - 2 * STATUS_HEARTBEAT_MS - 1 }],
  ])
  expect(partyMarkers(seen, path, 50, now)).toEqual([{ id: 'paused', time: 12 }, { id: 'moving', time: 10 }])
  expect(partyMarkers(seen, path, 10, now + 500)[1]!.time).toBe(10)
  for (const duration of [0, -1, NaN, Infinity]) expect(partyMarkers(seen, path, duration, now)).toEqual([])
})

test('host playback uses the party clock, with the same skew cap as playback sync', () => {
  expect(hostPosition({ t: 'playback', s: host }, path, undefined, now)?.status.time).toBe(24)
  expect(hostPosition({ t: 'playback', s: host }, path, -2_000, now)?.status.time).toBe(26)
  expect(hostPosition({ t: 'state', s: { ...host, paused: true }, path, y: 0 }, path, 0, now)?.status.rate).toBe(0)
  expect(hostPosition({ t: 'state', path, y: 0 }, path, 0, now)).toBeUndefined()
})

test('group nearby markers and keep both edges reachable without moving isolated viewers', () => {
  const peers = [{ id: 'a', time: 0 }, { id: 'b', time: 99 }, { id: 'c', time: 50 }, { id: 'd', time: 99.9 }]
  const groups = groupMarkers(peers, 100, 300)
  expect(groups.map(g => g.left)).toEqual([16, 150, 284])
  expect(groups[2]?.members.map(m => m.id)).toEqual(['b', 'd'])
  expect(groupMarkers(peers, 100, 0)).toEqual([])
})
