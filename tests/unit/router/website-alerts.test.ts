import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'

import {
  disableWebsiteAlerts, EPISODE_ALERTS_KEY, EPISODE_TIMES_KEY, websiteAlerts,
} from '../../../src/router/home/website-alerts'

const at = Date.parse('2026-12-25T03:30:00Z')
const episode = (episodeNumber: number, when: number) => ({ episodeNumber, airingAt: new Date(when).toISOString() })
const work = {
  uri: 'ag:(mal:345,anilist:123)', type: 'TV', mediaStatus: 'RELEASING',
  summary: { status: 'WATCHING', progress: 8, title: 'An example show' }, nextAiringEpisode: episode(9, at),
}
const following = { ...work, uri: 'anilist:123', nextAiringEpisode: episode(10, at + 600_000) }
const send = vi.fn(async (_message: unknown) => true)
const create = (allowed = async () => true) => websiteAlerts(number => `Episode ${number}`, allowed)
const values = new Map<string, string>()
const times = (): Record<string, number> => JSON.parse(values.get(EPISODE_TIMES_KEY) ?? '{}')

beforeEach(() => {
  let tail = Promise.resolve()
  values.clear()
  values.set(EPISODE_ALERTS_KEY, 'on')
  const worker = {
    state: 'activated',
    postMessage: async (notice: unknown, [reply]: [MessagePort]) => reply.postMessage(await send(notice)),
  }
  vi.stubGlobal('navigator', {
    serviceWorker: { register: async () => ({ active: worker }) },
    locks: {
      request: (lock: string, next: () => Promise<void>) => {
        expect(lock).toBe(EPISODE_TIMES_KEY)
        return tail = tail.then(next)
      },
    },
  })
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

test('a cold page catches a scheduled release exactly once, even beside a tab and after the schedule advances', async () => {
  await create().update([work], {}, at - 1)
  expect(Object.entries(times())).toEqual([[expect.stringMatching(/^[a-f0-9]{64}$/), at]])
  const one = create(), two = create()
  await Promise.all([one.update([following], {}, at + 1), two.update([work], {}, at + 1)])
  await create().update([following], {}, at + 10)
  expect(send).toHaveBeenCalledOnce()
  expect(send.mock.calls[0]![0]).toMatchObject({
    category: 'new-episodes', title: work.summary.title, text: 'Episode 9', key: expect.stringMatching(/^[a-f0-9]{64}$/),
  })
  expect(Object.values(times()).sort((a, b) => a - b)).toEqual([-(at + 1), at + 600_000])
  await create().update([following], {}, at + 600_001)
  expect(send).toHaveBeenCalledTimes(2)
})

test('a partial read keeps other alarms, but a complete removal, watched title or cancellation stops one', async () => {
  await create().update([work], {}, at - 5)
  await create().update([], {}, at - 4, true)
  await create().update([work], {}, at)
  expect(send).toHaveBeenCalledOnce()
  for (const rows of [[], [{ ...work, summary: { ...work.summary, progress: 9 } }], [{ ...work, mediaStatus: 'CANCELLED' }]]) {
    values.delete(EPISODE_TIMES_KEY)
    await create().update([work], {}, at - 5)
    await create().update(rows, {}, at - 4)
    await create().update([work], {}, at)
    expect(times()).toEqual({})
  }
  expect(send).toHaveBeenCalledOnce()
})

test('no backlog, corrupt state, date-only release, old release or conflicting season can create a notification', async () => {
  values.set(EPISODE_TIMES_KEY, '{')
  await create().update([work], {}, at)
  const row = { ...work, nextAiringEpisode: null, summary: { ...work.summary, episodeCount: 9 } }
  for (const media of [
    { episodes: [{ episodeNumber: 9, releaseDate: '2026-12-25' }] },
    { episodeCount: 19, episodes: [], nextAiringEpisode: work.nextAiringEpisode },
  ]) await create().update([row], { [row.uri]: media }, at - 5)
  expect(times()).toEqual({})
  await create().update([work], {}, at - 5)
  await create().update([following], {}, at + 86_400_000)
  expect(send).not.toHaveBeenCalled()
  expect(times()).toEqual({})
})

test('a postponement replaces the alarm, and a failed handoff retries after a reload', async () => {
  const later = { ...work, nextAiringEpisode: episode(9, at + 90_000) }
  await create().update([work], {}, at - 5)
  await create().update([later], {}, at + 1)
  expect(Object.values(times())).toEqual([at + 90_000])
  expect(send).not.toHaveBeenCalled()
  send.mockResolvedValueOnce(false)
  await create().update([later], {}, at + 90_000)
  await create().update([later], {}, at + 91_000)
  expect(send).toHaveBeenCalledTimes(2)
  expect(send.mock.calls[1]).toEqual(send.mock.calls[0])
})

test('Stop and account changes withdraw even a delivery that is waiting for an answer', async () => {
  for (const stop of [false, true]) {
    const permission = Promise.withResolvers<boolean>()
    const answer = vi.fn(() => permission.promise)
    const alerts = create(answer)
    await alerts.update([work], {}, at - 1)
    const sending = alerts.update([work], {}, at)
    await vi.waitFor(() => expect(answer).toHaveBeenCalledOnce())
    if (stop) disableWebsiteAlerts()
    else alerts.clear()
    permission.resolve(true)
    await sending
    expect(send).not.toHaveBeenCalled()
  }
  expect(values.size).toBe(0)
  await create().update([work], {}, at - 1)
  expect(values.size).toBe(0)
})

test('a grant ending in the extension leaves the next delivery for a real tab', async () => {
  await create().update([work], {}, at - 1)
  await create(async () => false).update([work], {}, at + 1)
  expect(send).not.toHaveBeenCalled()
  await create().update([work], {}, at + 2)
  expect(send).toHaveBeenCalledOnce()
})

test('closing the tab during worker registration leaves the alert for another reader', async () => {
  await create().update([work], {}, at - 5)
  const registration = Promise.withResolvers<{ active: object }>()
  const register = vi.fn(() => registration.promise)
  const postMessage = vi.fn((_notice: unknown, ports: MessagePort[]) => ports[0]!.postMessage(true))
  const { serviceWorker } = navigator
  Object.assign(navigator, { serviceWorker: { register } })
  const alerts = websiteAlerts(String, async () => true)
  const sending = alerts.update([work], {}, at)
  await vi.waitFor(() => expect(register).toHaveBeenCalledOnce())
  const before = Object.values(times())
  alerts.clear()
  registration.resolve({ active: { state: 'activated', postMessage } })
  await sending
  expect(before).toEqual([at])
  expect(postMessage).not.toHaveBeenCalled()
  Object.assign(navigator, { serviceWorker })
  await create().update([work], {}, at + 1)
  expect(send).toHaveBeenCalledOnce()
})
