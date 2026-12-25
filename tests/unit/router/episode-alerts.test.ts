import type { AppNotification, NotificationResult } from '@fkn/lib/contract'

import { expect, test, vi } from 'vite-plus/test'

import { episodeAlerts } from '../../../src/router/home/episode-alerts'

const at = Date.parse('2026-12-25T03:30:00Z')
const next = (episodeNumber = 9, when = at) => ({ episodeNumber, airingAt: new Date(when).toISOString() })
const work = {
  uri: 'ag:(anilist:123,mal:345)', type: 'TV', mediaStatus: 'RELEASING',
  summary: { status: 'WATCHING', progress: 8, title: 'Test show' }, nextAiringEpisode: next(),
}
const series = { ...work, nextAiringEpisode: null }
const watching = (progress: number) => ({ ...work, summary: { ...work.summary, progress } })
const create = () => {
  const send = vi.fn<(message: AppNotification) => Promise<NotificationResult>>().mockResolvedValue('shown')
  return { send, ...episodeAlerts(send, n => `Episode ${n}`) }
}

test('a release crosses the clock once and opens the title without starting playback', async () => {
  const { send, update } = create()
  await update([work], {}, at - 1000)
  await update([work], {}, at - 1)
  expect(send).not.toHaveBeenCalled()
  await Promise.all([update([work], {}, at), update([work], {}, at)])
  expect(send).toHaveBeenCalledOnce()
  expect(send).toHaveBeenCalledWith({
    category: 'new-episodes', title: 'Test show', text: 'Episode 9',
    path: '/title/ag:(anilist:123,mal:345)', key: expect.stringMatching(/^[a-f0-9]{64}$/),
  })
  await update([work], {}, at + 60_000)
  expect(send).toHaveBeenCalledOnce()
})

test('opening at or after the release and adding a title with a backlog are quiet', async () => {
  const alerts = create()
  await alerts.update([watching(0)], {}, at)
  await alerts.update([watching(0), { ...work, uri: 'mal:1' }], {}, at + 60_000)
  await alerts.update([watching(0)], {}, at + 120_000)
  expect(alerts.send).not.toHaveBeenCalled()
})

test('changing the account, marking watched, pausing or removing a title cancels pending work', async () => {
  for (const rows of [[], [watching(9)], [{ ...work, summary: { ...work.summary, status: 'PAUSED' } }]]) {
    const { send, update } = create()
    await update([work], {}, at - 1)
    await update(rows, {}, at)
    await update([work], {}, at + 60_000)
    expect(send).not.toHaveBeenCalled()
  }
  const { send, update, clear } = create()
  await update([work], {}, at - 1)
  const sending = update([work], {}, at)
  clear()
  await sending
  await update([work], {}, at + 60_000)
  expect(send).not.toHaveBeenCalled()
})

test('closing the season at the last airing still announces it once', async () => {
  const { update, send } = create()
  await update([work], {}, at - 50)
  const last = { ...series, episodeCount: 9, mediaStatus: 'FINISHED' }
  await update([last], {}, at)
  await update([last], {}, at + 100)
  expect(send).toHaveBeenCalledOnce()
  expect(send.mock.calls[0]?.[0].text).toBe('Episode 9')
})

test('a long-suspended tab cannot duplicate an episode beyond FKN’s retention window', async () => {
  const { update, send } = create()
  await update([work], {}, at - 50)
  await update([work], {}, at + 86_400_000)
  expect(send).not.toHaveBeenCalled()
})

test('a later time replaces the old one and an advancing schedule preserves a release', async () => {
  const { send, update } = create()
  const later = { ...work, nextAiringEpisode: next(9, at + 300_000) }
  await update([work], {}, at - 60_000)
  await update([later], {}, at)
  expect(send).not.toHaveBeenCalled()
  const following = { ...work, nextAiringEpisode: next(10, at + 600_000) }
  await update([following], {}, at + 300_100)
  expect(send).toHaveBeenCalledOnce()
  expect(send.mock.calls[0]![0].text).toBe('Episode 9')
  await update([following], {}, at + 600_001)
  expect(send).toHaveBeenCalledTimes(2)
  expect(send.mock.calls[1]![0].text).toBe('Episode 10')
  expect(send.mock.calls[0]![0].key).not.toBe(send.mock.calls[1]![0].key)
})

test('the catalogue can supply a precise time to a local list, without guessing from dates or a different season', async () => {
  const { send, update } = create()
  const row = { ...series, summary: { ...series.summary, status: 'REWATCHING', episodeCount: 12 } }
  const stored = { [row.uri]: { episodes: [
    { episodeNumber: 8, releaseDate: next().airingAt },
    { episodeNumber: 9, releaseDate: next().airingAt },
    { episodeNumber: 10, releaseDate: '2026-12-25' },
  ] } }
  await update([row], stored, at - 86_400_000)
  await update([row], stored, at + 86_399_999)
  expect(send).toHaveBeenCalledOnce()
  expect(send.mock.calls[0]![0].text).toBe('Episode 9')
  const split = create()
  const other = { [row.uri]: { episodeCount: 24, episodes: [], nextAiringEpisode: next() } }
  await split.update([row], other, at - 1)
  await split.update([row], other, at + 1)

  expect(split.send).not.toHaveBeenCalled()
})

test('no film, removed schedule, future season, invalid handle or malformed time is announced', async () => {
  const { send, update } = create()
  const rows = [
    { ...work, type: 'MOVIE' }, { ...work, uri: 'anilist:1', mediaStatus: 'CANCELLED' },
    { ...work, uri: 'anilist:2', nextAiringEpisode: next(-1) },
    { ...work, uri: 'anilist:3', nextAiringEpisode: { episodeNumber: 9, airingAt: 'unknown' } },
    { ...work, uri: 'anilist:4?plugins=x' }, { ...work, uri: 'anilist:5', nextAiringEpisode: next(1, at + 60_000) },
  ]
  await update([...rows, { ...work, uri: 'anilist:177' }], {}, at - 1)
  await update([...rows, { ...series, uri: 'anilist:177' }], {}, at)
  expect(send).not.toHaveBeenCalled()
})

test('two tabs with different sets of source handles use the same device key', async () => {
  const a = create(), b = create()
  const alias = { ...work, uri: 'anilist:123' }
  for (const now of [at - 1, at + 1]) {
    await a.update([work], {}, now)
    await b.update([alias], {}, now)
  }
  expect([a.send.mock.calls.length, b.send.mock.calls.length]).toEqual([1, 1])
  expect(a.send.mock.calls[0]![0].key).toBe(b.send.mock.calls[0]![0].key)
})

test('a limited or interrupted send retries the same key, while an off category stays silent', async () => {
  for (const first of ['limited', 'error', 'off', 'unsupported', 'denied'] as const) {
    const { update, send } = create()
    if (first === 'error') send.mockRejectedValueOnce(new Error('offline'))
    else send.mockResolvedValueOnce(first)
    await update([work], {}, at - 1)
    await update([work], {}, at)
    expect(send).toHaveBeenCalledOnce()
    await update([work], {}, at + 1000)
    expect(send).toHaveBeenCalledOnce()
    await update([work], {}, at + 60_000)
    if (first === 'limited' || first === 'error') {
      expect(send).toHaveBeenCalledTimes(2)
      expect(send.mock.calls[1]).toEqual(send.mock.calls[0])
    } else {
      expect(send).toHaveBeenCalledOnce()
    }
  }
})

test.each(['off', 'denied'] as const)('the schedule stops on %s even before the app regains focus', async result => {
  const send = vi.fn(async () => result)
  const stop = vi.fn()
  const alerts = episodeAlerts(send, String, stop)
  const later = { ...work, uri: 'anilist:222', nextAiringEpisode: next(9, at + 90_000) }
  await alerts.update([work, later], {}, at - 1)
  await alerts.update([work, later], {}, at)
  expect(stop).toHaveBeenCalledOnce()
  await alerts.update([work, later], {}, at + 90_000)
  expect(send).toHaveBeenCalledOnce()
})

test('a late refusal cannot turn off a new account’s schedule', async () => {
  const answer = Promise.withResolvers<NotificationResult>()
  const send = vi.fn(() => answer.promise)
  const stop = vi.fn()
  const alerts = episodeAlerts(send, String, stop)
  await alerts.update([work], {}, at - 1)
  const sending = alerts.update([work], {}, at)
  await vi.waitFor(() => expect(send).toHaveBeenCalledOnce())
  alerts.clear()
  await alerts.update([work], {}, at - 1)
  answer.resolve('off')
  await sending
  expect(stop).not.toHaveBeenCalled()
})
