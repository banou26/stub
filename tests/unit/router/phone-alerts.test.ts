import type { NotificationState, PlannedNotification } from '@fkn/lib/contract'
import type { Scheduled } from '../../../src/router/calendar/schedule'
import type { Schedule, Work } from '../../../src/router/home/episode-alerts'

import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'

import { deviceKey } from '../../../src/router/home/episode-alerts'
import { phoneAlerts } from '../../../src/router/home/phone-alerts'
import { setSite } from '../../../src/site'
import { DAY_MS } from '../../../src/utils/release-date'

const now = Date.parse('2027-01-02T11:00:00Z')
const next = (episodeNumber: number, at: number) => ({ episodeNumber, airingAt: new Date(at).toISOString() })
const anime = { uri: 'mal:20', type: 'TV', summary: { title: 'Demo', status: 'WATCHING', progress: 3 } }
const series = { ...anime, uri: 'tvmaze:9', nextAiringEpisode: next(4, now + 600_000) }
const broadcast = (episode: number, at: number) => ({ mediaId: 10, idMal: 20, episode, at })
const fixture = () => {
  const schedule = vi.fn<(name: string, list: PlannedNotification[]) => Promise<NotificationState>>().mockResolvedValue('on')
  const read = vi.fn<(date: number, signal: AbortSignal) => Promise<Scheduled[] | undefined>>().mockResolvedValue([])
  const stop = vi.fn()
  const currentDevice = vi.fn(async () => 'viewer')
  const alerts = phoneAlerts({ schedule, read, stop, currentDevice, format: n => `Episode ${n}` })
  const send = (rows: Work[], stored: Schedule = {}, disabled: string[] = []) => alerts.update(rows, stored, 'viewer', disabled)
  return { ...alerts, send, schedule, read, stop, currentDevice }
}

beforeEach(() => { vi.useFakeTimers({ now, toFake: ['Date'] }) })
afterEach(() => { setSite('stub'); vi.useRealTimers() })

test('four weeks of public broadcasts match a MAL-only work, correct a stale time and share keys with AniList', async () => {
  const { read, send, schedule } = fixture()
  const times = [1, 8, 15, 22].map(days => now + days * DAY_MS)
  read.mockResolvedValue([
    ...times.map((at, i) => broadcast(4 + i, at)), broadcast(3, now + 1),
    broadcast(8, now + 28 * DAY_MS), { mediaId: 99, episode: 12, at: now + DAY_MS },
  ])
  await send([{ ...anime, nextAiringEpisode: next(4, now + 100) }, { ...anime, uri: 'anilist:10' }])
  const notices = await Promise.all(times.map(async (at, i) => ({
    at, title: 'Demo', text: `Episode ${4 + i}`, path: '/title/mal:20', key: await deviceKey(`anilist:10:${4 + i}`),
  })))
  expect(schedule).toHaveBeenCalledExactlyOnceWith('new-episodes', notices)
  await send([{ ...anime, summary: { ...anime.summary, progress: 5 } }])
  expect(schedule).toHaveBeenLastCalledWith('new-episodes', notices.slice(2))
})

test('aliases joined only by the schedule honor progress on both lists, including a stale next episode', async () => {
  const { read, send, schedule } = fixture()
  read.mockResolvedValue([broadcast(4, now + DAY_MS), broadcast(5, now + 8 * DAY_MS)])
  const behind = { ...anime, nextAiringEpisode: next(4, now + DAY_MS) }
  const caughtUp = { ...anime, uri: 'anilist:10', summary: { ...anime.summary, progress: 4 } }
  await send([behind, caughtUp])
  expect(schedule.mock.calls[0]![1].map(n => n.text)).toEqual(['Episode 5'])
})

test('the store fills precisely dated series episodes only for a matching run, without a public read', async () => {
  const { read, send, schedule } = fixture()
  const row = { ...series, nextAiringEpisode: null, summary: { ...series.summary, status: 'REWATCHING', episodeCount: 8 } }
  const episodes = [
    { episodeNumber: 3, releaseDate: next(3, now + 1).airingAt },
    { episodeNumber: 4, releaseDate: next(4, now + 1).airingAt },
    { episodeNumber: 5, releaseDate: '2027-01-06' },
    { episodeNumber: 6, releaseDate: next(6, now + 7 * DAY_MS).airingAt },
  ]
  await send([row], { [row.uri]: { episodes, episodeCount: 8 } })
  expect(schedule.mock.calls[0]![1].map(n => n.text)).toEqual(['Episode 4', 'Episode 6'])
  await send([row], { [row.uri]: { episodes, episodeCount: 16 } })
  expect(schedule).toHaveBeenLastCalledWith('new-episodes', [])
  expect(read).not.toHaveBeenCalled()
})

test('no public requests for disabled catalogues, other sites, movies, books or unwatched titles', async () => {
  const { read, send, schedule } = fixture()
  await send([anime], {}, ['anilist'])
  await send([
    { ...anime, mediaStatus: 'CANCELLED' }, { ...anime, type: 'MOVIE' }, { ...anime, type: 'MANGA' },
    { ...anime, summary: { ...anime.summary, status: 'PAUSED' } }, { ...anime, uri: 'anilist:1?new=x' },
  ])
  setSite('series')
  await send([anime])
  expect(read).not.toHaveBeenCalled()
  expect(schedule).toHaveBeenCalledExactlyOnceWith('new-episodes', [])
})

test('a missing or interrupted broadcast read cannot clear or shorten the previous schedule', async () => {
  const { read, send, schedule, cancel } = fixture()
  const pending = Promise.withResolvers<Scheduled[]>()
  read.mockResolvedValueOnce(undefined).mockReturnValueOnce(pending.promise)
  await send([anime, series])
  const stale = send([anime, series])
  cancel()
  pending.resolve([broadcast(4, now + 1)])
  await stale
  expect(schedule).not.toHaveBeenCalled()
  await send([])
  expect(schedule).toHaveBeenCalledExactlyOnceWith('new-episodes', [])
})

test('a new snapshot waits for the previous replacement, including a change back to the original plan', async () => {
  const { send, schedule } = fixture()
  await send([series])
  const pending = Promise.withResolvers<NotificationState>()
  schedule.mockReturnValueOnce(pending.promise)
  const sending = send([])
  await vi.waitFor(() => expect(schedule).toHaveBeenCalledTimes(2))
  const restore = send([series])
  expect(schedule).toHaveBeenCalledTimes(2)
  pending.resolve('on')
  await Promise.all([sending, restore])
  expect(schedule.mock.calls.map(([, notices]) => notices.length)).toEqual([1, 0, 1])
  await send([series])
  expect(schedule).toHaveBeenCalledTimes(3)
})

test('a changed journal blocks the send, a failed call can retry, and revocation stops the reader', async () => {
  const { send, schedule, currentDevice, stop, clear } = fixture()
  currentDevice.mockResolvedValueOnce('different')
  await send([series])
  expect(schedule).not.toHaveBeenCalled()
  schedule.mockRejectedValueOnce(Error('offline'))
  await send([series])
  await send([series])
  await send([series])
  expect(schedule).toHaveBeenCalledTimes(2)
  clear()
  schedule.mockResolvedValueOnce('off')
  await send([series])
  expect(stop).toHaveBeenCalledOnce()
})
