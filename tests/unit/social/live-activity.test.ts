import type { LiveActivity } from '@banou/social'

import { afterEach, describe, expect, test, vi } from 'vite-plus/test'

import {
  cleanLine,
  createLiveActivitySession,
  LIVE_ACTIVITY_HEARTBEAT_MS,
  PAUSED_ACTIVITY_TTL_MS,
  STUB_DISCORD_APPLICATION_ID,
  watchingActivityOf,
  type LiveActivityCalls,
  type WatchingMeta,
} from '../../../src/social/live-activity'

const ORIGIN = 'https://stub.fkn.app'
const BASE_META: WatchingMeta = {
  uri: 'ag:(anilist:21,mal:21)',
  title: 'One Piece',
  episodeName: 'E1015 - Straw Hat Luffy',
  singleFilm: false,
  cover: 'https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/one-piece.jpg',
  thumbnail: 'https://cdn.example.com/ep1015.jpg',
  pausedLabel: 'Paused',
  buttonLabel: 'Watch on Stub',
}

afterEach(() => {
  vi.useRealTimers()
})

describe('cleanLine', () => {
  test('strips control characters, newlines, and bidi isolates while clamping code points', () => {
    expect(cleanLine('\u2068E5 - \u202aHello\u202c\nWorld\u0007\u2069', 128)).toBe('E5 - Hello World')
    expect(cleanLine('\ud800bad', 10)).toBe('\ufffdbad')
    expect([...cleanLine('a😀b'.repeat(60), 128)]).toHaveLength(128)
  })
})

describe('watchingActivityOf', () => {
  test('returns undefined when title is empty', () => {
    expect(watchingActivityOf({ ...BASE_META, title: undefined, paused: false, time: 0, rate: 1 }, ORIGIN)).toBeUndefined()
    expect(watchingActivityOf({ ...BASE_META, title: '  \n\t  ', paused: false, time: 0, rate: 1 }, ORIGIN)).toBeUndefined()
  })

  test('builds a Discord watching activity for a series episode with rate-scaled timestamps', () => {
    const now = 1_700_000_000_000
    const activity = watchingActivityOf({
      ...BASE_META,
      paused: false,
      time: 120,
      rate: 2,
      duration: 1440,
    }, ORIGIN, now)

    expect(activity).toEqual({
      kind: 'watching',
      name: 'Stub',
      statusDisplay: 'details',
      title: 'One Piece',
      detail: 'E1015 - Straw Hat Luffy',
      timestamps: {
        start: now - 60_000,
        end: now + 660_000,
      },
      detailsUrl: 'https://stub.fkn.app/title/ag:(anilist:21)/one-piece',
      image: BASE_META.cover,
      imageText: 'One Piece',
      imageUrl: 'https://stub.fkn.app/title/ag:(anilist:21)/one-piece',
      link: 'https://stub.fkn.app/title/ag:(anilist:21)/one-piece',
      buttons: [{ label: 'Watch on Stub', url: 'https://stub.fkn.app/title/ag:(anilist:21)/one-piece' }],
      discord: { applicationId: STUB_DISCORD_APPLICATION_ID },
      ttlMs: 90_000,
    })
  })

  test('omits episode detail while playing a single film, and shows Paused when paused', () => {
    const playingFilm = watchingActivityOf({
      ...BASE_META,
      title: 'Spirited Away',
      episodeName: 'Spirited Away',
      singleFilm: true,
      paused: false,
      time: 300,
      rate: 1,
      duration: 7500,
    }, ORIGIN, 1_700_000_000_000)

    expect(playingFilm?.detail).toBeUndefined()
    expect(playingFilm?.timestamps).toEqual({ start: 1_700_000_000_000 - 300_000, end: 1_700_000_000_000 + 7_200_000 })

    const pausedFilm = watchingActivityOf({
      ...BASE_META,
      title: 'Spirited Away',
      episodeName: 'Spirited Away',
      singleFilm: true,
      paused: true,
      time: 300,
      rate: 1,
      duration: 7500,
    }, ORIGIN, 1_700_000_000_000)

    expect(pausedFilm?.detail).toBe('Paused')
    expect(pausedFilm?.timestamps).toBeUndefined()
    expect(pausedFilm?.ttlMs).toBe(PAUSED_ACTIVITY_TTL_MS)

    const pausedSeries = watchingActivityOf({
      ...BASE_META,
      paused: true,
      time: 120,
      rate: 1,
      duration: 1440,
    }, ORIGIN, 1_700_000_000_000)

    expect(pausedSeries?.detail).toBe('E1015 - Straw Hat Luffy (Paused)')
    expect(pausedSeries?.timestamps).toBeUndefined()
  })

  test('preserves the paused suffix when clipping long episode labels to 128 code points', () => {
    const longEpisode = 'E1 - ' + 'A'.repeat(160)
    const activity = watchingActivityOf({
      ...BASE_META,
      episodeName: longEpisode,
      paused: true,
      time: 10,
      rate: 1,
    }, ORIGIN, 1_700_000_000_000)

    expect(activity?.detail?.endsWith(' (Paused)')).toBe(true)
    expect([...activity!.detail!].length).toBeLessThanOrEqual(128)
  })

  test('falls back to episode thumbnail, start-only timestamps without duration, and non-https origin drops links/buttons', () => {
    const now = 1_700_000_000_000
    const activity = watchingActivityOf({
      ...BASE_META,
      cover: undefined,
      paused: false,
      time: 42,
      rate: 1,
      duration: 0,
    }, 'http://localhost:4560', now)

    expect(activity).toEqual({
      kind: 'watching',
      name: 'Stub',
      statusDisplay: 'details',
      title: 'One Piece',
      detail: 'E1015 - Straw Hat Luffy',
      timestamps: { start: now - 42_000 },
      image: BASE_META.thumbnail,
      imageText: 'One Piece',
      discord: { applicationId: STUB_DISCORD_APPLICATION_ID },
      ttlMs: 90_000,
    })
  })

  test('clamps over-duration time and strips slug when title URL exceeds per-field cap', () => {
    const now = 1_700_000_000_000
    const longOrigin = `https://${'a'.repeat(175)}.app`
    const activity = watchingActivityOf({
      ...BASE_META,
      title: 'Very Long Anime Series Title Name For Testing Slug Overflow Behavior',
      uri: 'ag:(anilist:21)',
      paused: false,
      time: 1500,
      duration: 1400,
      rate: 1,
    }, longOrigin, now)

    const bare = `${longOrigin}/title/ag:(anilist:21)`
    expect(activity?.timestamps).toEqual({ start: now - 1_400_000, end: now })
    expect(activity?.detailsUrl).toBe(bare)
    expect(activity?.imageUrl).toBe(bare)
    expect(activity?.link?.startsWith(`${bare}/very-long-anime`)).toBe(true)
    expect(activity?.buttons?.[0]?.url.startsWith(`${bare}/very-long-anime`)).toBe(true)
  })
})

describe('createLiveActivitySession', () => {
  const flushMicrotasks = async () => {
    await Promise.resolve()
    await Promise.resolve()
    await Promise.resolve()
  }

  const fakeCalls = (state: 'allowed' | 'off' | 'asked' = 'allowed') => {
    const sent: LiveActivity[] = []
    let clears = 0
    let checks = 0
    let currentState = state
    const calls: LiveActivityCalls = {
      liveActivity: async () => {
        checks++
        return { state: currentState }
      },
      setActivity: async (activity) => {
        if (currentState !== 'allowed') return { ok: false, reason: 'not-allowed' }
        sent.push(activity)
        return { ok: true }
      },
      clearActivity: async () => {
        clears++
        return { ok: true }
      },
    }
    return {
      calls,
      sent,
      get clears() { return clears },
      get checks() { return checks },
      setState: (next: 'allowed' | 'off' | 'asked') => { currentState = next },
    }
  }

  test('ignores initial paused reports, sends on play, coalesces continuous progress to 45s heartbeats, and clears on dispose', async () => {
    vi.useFakeTimers()
    let now = 1_700_000_000_000
    const fake = fakeCalls('allowed')
    const session = createLiveActivitySession(fake.calls, { origin: () => ORIGIN, now: () => now })
    session.updateMeta(BASE_META)

    // initial paused report before user hits play sends nothing and asks nothing
    session.report({ paused: true, time: 0, rate: 1, duration: 1440 })
    await flushMicrotasks()
    expect(fake.checks).toBe(0)
    expect(fake.sent).toHaveLength(0)

    // play starts
    session.report({ paused: false, time: 0, rate: 1, duration: 1440 })
    await flushMicrotasks()
    expect(fake.checks).toBe(1)
    expect(fake.sent).toHaveLength(1)
    expect(fake.sent[0]!.timestamps).toEqual({ start: now, end: now + 1_440_000 })

    // normal progress 10s later does not re-send
    now += 10_000
    session.report({ paused: false, time: 10, rate: 1, duration: 1440 })
    await flushMicrotasks()
    expect(fake.sent).toHaveLength(1)

    // heartbeat fires at 45s
    now += 35_000
    await vi.advanceTimersByTimeAsync(LIVE_ACTIVITY_HEARTBEAT_MS)
    await flushMicrotasks()
    expect(fake.sent).toHaveLength(2)
    expect(fake.sent[1]!.timestamps).toEqual({ start: now - 45_000, end: now + 1_395_000 })

    // manual seek > 3s sends immediately
    now += 2_000
    session.report({ paused: false, time: 600, rate: 1, duration: 1440 })
    await flushMicrotasks()
    expect(fake.sent).toHaveLength(3)
    expect(fake.sent[2]!.timestamps).toEqual({ start: now - 600_000, end: now + 840_000 })

    // pause sends single paused update without timestamps and stops heartbeat timer
    now += 5_000
    session.report({ paused: true, time: 605, rate: 1, duration: 1440 })
    await flushMicrotasks()
    expect(fake.sent).toHaveLength(4)
    expect(fake.sent[3]!.timestamps).toBeUndefined()
    expect(fake.sent[3]!.detail).toBe('E1015 - Straw Hat Luffy (Paused)')

    now += 60_000
    await vi.advanceTimersByTimeAsync(60_000)
    await flushMicrotasks()
    expect(fake.sent).toHaveLength(4)

    // dispose clears once
    session.dispose()
    expect(fake.clears).toBe(1)
    session.dispose()
    expect(fake.clears).toBe(1)
  })

  test('does not send or clear when Live Activity grant is off, then starts once granted on visibility refresh', async () => {
    let now = 1_700_000_000_000
    const fake = fakeCalls('off')
    const session = createLiveActivitySession(fake.calls, { origin: () => ORIGIN, now: () => now })
    session.updateMeta(BASE_META)

    session.report({ paused: false, time: 12, rate: 1, duration: 1440 })
    await flushMicrotasks()
    expect(fake.checks).toBe(1)
    expect(fake.sent).toHaveLength(0)

    fake.setState('allowed')
    now += 5_000
    await session.refreshPermission()
    await flushMicrotasks()
    expect(fake.checks).toBe(2)
    expect(fake.sent).toHaveLength(1)
    expect(fake.sent[0]!.timestamps).toEqual({ start: now - 17_000, end: now + 1_423_000 })

    session.dispose()
    expect(fake.clears).toBe(1)
  })

  test('clears immediately when playback ends without double clearing on dispose', async () => {
    const fake = fakeCalls('allowed')
    const session = createLiveActivitySession(fake.calls, { origin: () => ORIGIN, now: () => 1_700_000_000_000 })
    session.updateMeta(BASE_META)

    session.report({ paused: false, time: 100, rate: 1, duration: 100 })
    await flushMicrotasks()
    expect(fake.sent).toHaveLength(1)

    session.report({ paused: true, time: 100, rate: 1, duration: 100, ended: true })
    await flushMicrotasks()
    expect(fake.clears).toBe(1)

    session.dispose()
    expect(fake.clears).toBe(1)
  })

  test('given no title while it plays, it clears at once, then asks and sends nothing until given one again', async () => {
    const fake = fakeCalls('allowed')
    const session = createLiveActivitySession(fake.calls, { origin: () => ORIGIN, now: () => 1_700_000_000_000 })
    session.updateMeta(BASE_META)
    session.report({ paused: false, time: 10, rate: 1, duration: 1440 })
    await flushMicrotasks()
    expect([fake.checks, fake.sent.length, fake.clears]).toEqual([1, 1, 0])

    session.updateMeta(undefined)
    expect(fake.clears).toBe(1)
    session.report({ paused: false, time: 600, rate: 1, duration: 1440 })
    session.report({ paused: true, time: 605, rate: 1, duration: 1440 })
    await flushMicrotasks()
    expect([fake.checks, fake.sent.length, fake.clears]).toEqual([1, 1, 1])

    session.updateMeta(BASE_META)
    await flushMicrotasks()
    expect(fake.sent).toHaveLength(2)
    session.dispose()
  })

  test('waits for metadata to arrive after play starts and emits immediately once title is known', async () => {
    let now = 1_700_000_000_000
    const fake = fakeCalls('allowed')
    const session = createLiveActivitySession(fake.calls, { origin: () => ORIGIN, now: () => now })

    session.report({ paused: false, time: 5, rate: 1, duration: 1440 })
    await flushMicrotasks()
    expect(fake.sent).toHaveLength(0)

    now += 1_000
    session.updateMeta(BASE_META)
    await flushMicrotasks()
    expect(fake.sent).toHaveLength(1)
    expect(fake.sent[0]!.title).toBe('One Piece')
    expect(fake.sent[0]!.timestamps).toEqual({ start: now - 6_000, end: now + 1_434_000 })
    session.dispose()
  })

  test('stops retrying when setActivity returns not-allowed and ignores stale async completions after dispose', async () => {
    const fake = fakeCalls('allowed')
    let resolveCheck!: (state: { state: 'allowed' }) => void
    const slowCalls: LiveActivityCalls = {
      liveActivity: () => new Promise(resolve => { resolveCheck = resolve }),
      setActivity: fake.calls.setActivity,
      clearActivity: fake.calls.clearActivity,
    }
    const slowSession = createLiveActivitySession(slowCalls, { origin: () => ORIGIN, now: () => 1_700_000_000_000 })
    slowSession.updateMeta(BASE_META)
    slowSession.report({ paused: false, time: 10, rate: 1, duration: 100 })
    slowSession.dispose()
    resolveCheck({ state: 'allowed' })
    await flushMicrotasks()
    expect(fake.sent).toHaveLength(0)
    expect(fake.clears).toBe(0)

    const session = createLiveActivitySession(fake.calls, { origin: () => ORIGIN, now: () => 1_700_000_000_000 })
    session.updateMeta(BASE_META)
    session.report({ paused: false, time: 10, rate: 1, duration: 100 })
    await flushMicrotasks()
    expect(fake.sent).toHaveLength(1)

    fake.setState('off')
    session.report({ paused: false, time: 80, rate: 1, duration: 100 })
    await flushMicrotasks()
    expect(fake.sent).toHaveLength(1)

    // subsequent report stays silent while blocked
    session.report({ paused: true, time: 80, rate: 1, duration: 100 })
    await flushMicrotasks()
    expect(fake.sent).toHaveLength(1)
    session.dispose()
  })

  test('clears once when an in-flight first setActivity resolves ok after dispose', async () => {
    const fake = fakeCalls('allowed')
    let resolveSet!: (answer: { ok: true }) => void
    const slowCalls: LiveActivityCalls = {
      liveActivity: fake.calls.liveActivity,
      setActivity: () => new Promise(resolve => { resolveSet = resolve }),
      clearActivity: fake.calls.clearActivity,
    }
    const session = createLiveActivitySession(slowCalls, { origin: () => ORIGIN, now: () => 1_700_000_000_000 })
    session.updateMeta(BASE_META)
    session.report({ paused: false, time: 10, rate: 1, duration: 100 })
    await flushMicrotasks()

    session.dispose()
    expect(fake.clears).toBe(0)

    resolveSet({ ok: true })
    await flushMicrotasks()
    expect(fake.clears).toBe(1)
  })
})
