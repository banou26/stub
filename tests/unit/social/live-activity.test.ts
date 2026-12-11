import type { LiveActivity, LiveActivityAnswer, LiveActivityState } from '@banou/social'

import { afterEach, describe, expect, test, vi } from 'vite-plus/test'

import {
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
    expect(Array.from(activity!.detail!).length).toBeLessThanOrEqual(128)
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

  test('a picture address past 512 characters is left out for the next, or for none, never sent for Social to refuse', () => {
    const long = `https://s4.anilist.co/${'a'.repeat(487)}.jpg`
    expect(long).toHaveLength(513)
    const at = { paused: false, time: 0, rate: 1, duration: 1440 }
    expect(watchingActivityOf({ ...BASE_META, ...at, cover: long }, ORIGIN)?.image).toBe(BASE_META.thumbnail)
    const none = watchingActivityOf({ ...BASE_META, ...at, cover: long, thumbnail: long }, ORIGIN)!
    expect([none.image, none.imageText, none.imageUrl]).toEqual([undefined, undefined, undefined])
    expect(watchingActivityOf({ ...BASE_META, ...at, cover: long.slice(0, -5) + '.jpg' }, ORIGIN)?.image, 'the control: 512').toHaveLength(512)
  })

  test("with no duration the start follows the speed too, as the viewer's own time", () => {
    const now = 1_700_000_000_000
    for (const duration of [undefined, 0, Number.NaN]) {
      expect(watchingActivityOf({ ...BASE_META, paused: false, time: 600, rate: 2, duration }, ORIGIN, now)?.timestamps, String(duration)).toEqual({ start: now - 300_000 })
    }
    expect(watchingActivityOf({ ...BASE_META, paused: false, time: 600, rate: 2, duration: 1440 }, ORIGIN, now)?.timestamps, 'the control').toEqual({ start: now - 300_000, end: now + 420_000 })
  })

  // Mutation: build a reading's timestamps as a video's, and friends see how long the chapter has been open.
  test('a reading of a chapter carries the book, the chapter, the cover and the book\'s page, and no timestamps, playing or paused', () => {
    const now = 1_700_000_000_000
    const chapter = { ...BASE_META, uri: 'ag:(anilist:119257,webtoon:en.2154)', title: 'Omniscient Reader', episodeName: 'Chapter 315', thumbnail: undefined, buttonLabel: 'Read on Stub' }
    const book = 'https://stub.fkn.app/title/ag:(anilist:119257)/omniscient-reader'
    const card = {
      kind: 'reading',
      name: 'Stub',
      statusDisplay: 'details',
      title: 'Omniscient Reader',
      detailsUrl: book,
      image: BASE_META.cover,
      imageText: 'Omniscient Reader',
      imageUrl: book,
      link: book,
      buttons: [{ label: 'Read on Stub', url: book }],
      discord: { applicationId: STUB_DISCORD_APPLICATION_ID },
    }
    const reading = watchingActivityOf({ ...chapter, paused: false, time: 600, rate: 1 }, ORIGIN, now, 'reading')
    const paused = watchingActivityOf({ ...chapter, paused: true, time: 600, rate: 1 }, ORIGIN, now, 'reading')
    expect(reading).toStrictEqual({ ...card, detail: 'Chapter 315', ttlMs: 90_000 })
    expect(paused).toStrictEqual({ ...card, detail: 'Chapter 315 (Paused)', ttlMs: PAUSED_ACTIVITY_TTL_MS })
    expect(watchingActivityOf({ ...chapter, paused: false, time: 600, rate: 1 }, ORIGIN, now)?.timestamps, 'the control: a watch').toEqual({ start: now - 600_000 })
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

  // Social, keeping every call, a send included whatever it answers it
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
        sent.push(activity)
        return currentState === 'allowed' ? { ok: true } : { ok: false, reason: 'not-allowed' }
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

    session.report({ paused: true, time: 0, rate: 1, duration: 1440 })
    await flushMicrotasks()
    expect(fake.checks).toBe(0)
    expect(fake.sent).toHaveLength(0)

    session.report({ paused: false, time: 0, rate: 1, duration: 1440 })
    await flushMicrotasks()
    expect(fake.checks).toBe(1)
    expect(fake.sent).toHaveLength(1)
    expect(fake.sent[0]!.timestamps).toEqual({ start: now, end: now + 1_440_000 })

    now += 10_000
    session.report({ paused: false, time: 10, rate: 1, duration: 1440 })
    await flushMicrotasks()
    expect(fake.sent).toHaveLength(1)

    now += 35_000
    await vi.advanceTimersByTimeAsync(LIVE_ACTIVITY_HEARTBEAT_MS)
    await flushMicrotasks()
    expect(fake.sent).toHaveLength(2)
    expect(fake.sent[1]!.timestamps).toEqual({ start: now - 45_000, end: now + 1_395_000 })

    now += 2_000
    session.report({ paused: false, time: 600, rate: 1, duration: 1440 })
    await flushMicrotasks()
    expect(fake.sent).toHaveLength(3)
    expect(fake.sent[2]!.timestamps).toEqual({ start: now - 600_000, end: now + 840_000 })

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

    session.dispose()
    expect(fake.clears).toBe(1)
    session.dispose()
    expect(fake.clears).toBe(1)
  })

  test('a reading session sends its kind and no timestamps, at its start and once at a pause, as a watch', async () => {
    let now = 1_700_000_000_000
    const fake = fakeCalls('allowed')
    const session = createLiveActivitySession(fake.calls, { origin: () => ORIGIN, now: () => now, kind: 'reading' })
    session.updateMeta(BASE_META)
    session.report({ paused: false, time: 0, rate: 1 })
    await flushMicrotasks()
    now += 10_000
    session.report({ paused: false, time: 10, rate: 1 })
    await flushMicrotasks()
    session.report({ paused: true, time: 10, rate: 1 })
    await flushMicrotasks()
    expect(fake.sent.map(({ kind, timestamps, detail }) => [kind, timestamps, detail])).toEqual([
      ['reading', undefined, 'E1015 - Straw Hat Luffy'],
      ['reading', undefined, 'E1015 - Straw Hat Luffy (Paused)'],
    ])
    session.dispose()
  })

  // Mutation: let a read be first sent paused, and a chapter's kind turned on long after its pause shows it 2 more minutes.
  test('a read paused before its title is given is never sent; a watch is, paused, as before', async () => {
    for (const [kind, sent] of [['watching', ['E1015 - Straw Hat Luffy (Paused)']], ['reading', []]] as const) {
      const fake = fakeCalls('allowed')
      const session = createLiveActivitySession(fake.calls, { origin: () => ORIGIN, now: () => 1_700_000_000_000, kind })
      session.report({ paused: false, time: 10, rate: 1 })
      session.report({ paused: true, time: 130, rate: 1 })
      session.updateMeta(BASE_META)
      session.refreshPermission()
      await flushMicrotasks()
      expect(fake.sent.map(({ detail }) => detail), kind).toEqual(sent)
      session.dispose()
    }
  })

  test("a watch party's catch-up nudge of the speed sends nothing, and a speed picked does at once", async () => {
    let now = 1_700_000_000_000
    const fake = fakeCalls('allowed')
    const session = createLiveActivitySession(fake.calls, { origin: () => ORIGIN, now: () => now })
    session.updateMeta(BASE_META)
    let time = 100
    for (const rate of [1, 1.05, 1, 1 / 1.05, 1, 1.25]) {
      session.report({ paused: false, time, rate, duration: 1440 })
      await flushMicrotasks()
      now += 2_000
      time += 2 * rate
    }
    expect(fake.sent.map(({ timestamps }) => timestamps!.end! - timestamps!.start!)).toEqual([1_440_000, 1_152_000])
    session.dispose()
  })

  test('nothing leaves before Social allows it: off or asked, it plays, beats and pauses with no send', async () => {
    vi.useFakeTimers()
    for (const state of ['off', 'asked'] as const) {
      let now = 1_700_000_000_000
      const fake = fakeCalls(state)
      const session = createLiveActivitySession(fake.calls, { origin: () => ORIGIN, now: () => now })
      session.updateMeta(BASE_META)
      for (let time = 0; time < 120; time += 5) {
        session.report({ paused: false, time, rate: 1, duration: 1440 })
        await vi.advanceTimersByTimeAsync(5_000)
        now += 5_000
      }
      session.report({ paused: true, time: 120, rate: 1, duration: 1440 })
      session.updateMeta({ ...BASE_META, episodeName: 'E1016' })
      await vi.advanceTimersByTimeAsync(LIVE_ACTIVITY_HEARTBEAT_MS)
      session.dispose()
      expect([fake.checks, fake.sent, fake.clears], state).toEqual([1, [], 0])
    }
  })

  test('the paused status goes out once: a change under it while paused sends nothing more, a play does', async () => {
    vi.useFakeTimers()
    let now = 1_700_000_000_000
    const fake = fakeCalls('allowed')
    const session = createLiveActivitySession(fake.calls, { origin: () => ORIGIN, now: () => now })
    session.updateMeta({ ...BASE_META, cover: undefined })
    session.report({ paused: false, time: 10, rate: 1, duration: 1440 })
    await flushMicrotasks()
    session.report({ paused: true, time: 12, rate: 1, duration: 1440 })
    await flushMicrotasks()
    expect(fake.sent.map(({ ttlMs }) => ttlMs)).toEqual([90_000, PAUSED_ACTIVITY_TTL_MS])

    session.updateMeta({ ...BASE_META, pausedLabel: 'En pause', buttonLabel: 'Regarder sur Stub' })
    session.refreshPermission()
    now += 600_000
    await vi.advanceTimersByTimeAsync(600_000)
    expect([fake.sent.length, vi.getTimerCount()], 'a language switch, a late picture and a tab return while paused').toEqual([2, 0])

    session.report({ paused: false, time: 12, rate: 1, duration: 1440 })
    await flushMicrotasks()
    expect(fake.sent.slice(2).map(({ image, buttons }) => [image, buttons?.[0]?.label]), 'the control: a play').toEqual([[BASE_META.cover, 'Regarder sur Stub']])
    session.dispose()
  })

  test('the beat stops at the end and on dispose', async () => {
    vi.useFakeTimers()
    const fake = fakeCalls('allowed')
    const session = createLiveActivitySession(fake.calls, { origin: () => ORIGIN, now: () => 1_700_000_000_000 })
    session.updateMeta(BASE_META)
    session.report({ paused: false, time: 10, rate: 1, duration: 1440 })
    await flushMicrotasks()
    expect([fake.sent.length, vi.getTimerCount()], 'the control: a beat waits while it plays').toEqual([1, 1])
    session.report({ paused: false, time: 1440, rate: 1, duration: 1440, ended: true })
    expect(vi.getTimerCount(), 'ended').toBe(0)

    session.report({ paused: false, time: 0, rate: 1, duration: 1440 })
    await flushMicrotasks()
    expect([fake.sent.length, vi.getTimerCount()]).toEqual([2, 1])
    session.dispose()
    expect(vi.getTimerCount(), 'disposed').toBe(0)
  })

  test('a refresh asks Social nothing before a video has played', async () => {
    const fake = fakeCalls('allowed')
    const session = createLiveActivitySession(fake.calls, { origin: () => ORIGIN, now: () => 1_700_000_000_000 })
    session.updateMeta(BASE_META)
    session.refreshPermission()
    session.report({ paused: true, time: 0, rate: 1, duration: 1440 })
    session.refreshPermission()
    await flushMicrotasks()
    expect([fake.checks, fake.sent.length]).toEqual([0, 0])
    session.report({ paused: false, time: 0, rate: 1, duration: 1440 })
    await flushMicrotasks()
    expect([fake.checks, fake.sent.length], 'the control: once it plays').toEqual([1, 1])
    session.dispose()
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
    session.refreshPermission()
    await flushMicrotasks()
    expect(fake.checks).toBe(2)
    expect(fake.sent).toHaveLength(1)
    expect(fake.sent[0]!.timestamps).toEqual({ start: now - 17_000, end: now + 1_423_000 })

    session.dispose()
    expect(fake.clears).toBe(1)
  })

  test('an answer that is neither a yes nor a no is asked again at the next beat, and an off stands until a refresh', async () => {
    vi.useFakeTimers()
    let now = 1_700_000_000_000
    const answers: (LiveActivityState | Error)[] = [{ state: 'unavailable' }, new Error('gone'), { state: 'locked' }, { state: 'allowed' }]
    const fake = fakeCalls('allowed')
    let asks = 0
    const calls: LiveActivityCalls = {
      ...fake.calls,
      liveActivity: async () => {
        asks++
        const answer = answers.shift()!
        if (answer instanceof Error) throw answer
        return answer
      },
    }
    const session = createLiveActivitySession(calls, { origin: () => ORIGIN, now: () => now })
    session.updateMeta(BASE_META)
    const playFor = async (ms: number) => {
      for (let at = 0; at < ms; at += 5_000) {
        session.report({ paused: false, time: (now - 1_700_000_000_000) / 1000, rate: 1, duration: 1440 })
        await vi.advanceTimersByTimeAsync(5_000)
        now += 5_000
      }
    }

    await playFor(40_000)
    expect([asks, fake.sent.length], 'one ask, however many reports').toEqual([1, 0])
    await playFor(5_000)
    expect([asks, fake.sent.length], 'the beat asks again, and a throw is a passing answer too').toEqual([2, 0])
    await playFor(90_000)
    expect([asks, fake.sent.length], 'locked, then allowed at the beat after').toEqual([4, 1])

    answers.push({ state: 'off' })
    session.refreshPermission()
    await playFor(135_000)
    expect([asks, fake.sent.length], 'off is not asked again at a beat').toEqual([5, 1])
    session.dispose()
  })

  test("an answer that holds for the page's life is not asked again at a beat, only when the page asks again", async () => {
    vi.useFakeTimers()
    for (const state of ['outdated', 'unsupported', 'not-here', 'no-name'] as const) {
      let now = 1_700_000_000_000
      let answer: LiveActivityState = { state }
      let asks = 0
      const fake = fakeCalls('allowed')
      const calls: LiveActivityCalls = { ...fake.calls, liveActivity: async () => { asks++; return answer } }
      const session = createLiveActivitySession(calls, { origin: () => ORIGIN, now: () => now })
      session.updateMeta(BASE_META)
      for (let time = 0; time < 150; time += 5) {
        session.report({ paused: false, time, rate: 1, duration: 1440 })
        await vi.advanceTimersByTimeAsync(5_000)
        now += 5_000
      }
      const beats = state === 'no-name' ? 3 : 0
      expect([asks, fake.sent.length], state).toEqual([1 + beats, 0])
      answer = { state: 'allowed' }
      session.refreshPermission()
      await vi.advanceTimersByTimeAsync(0)
      expect([asks, fake.sent.length], `${state}, then a tab return`).toEqual([2 + beats, 1])
      session.dispose()
    }
  })

  test('a send Social answers neither yes nor no is sent again at the next beat', async () => {
    vi.useFakeTimers()
    let now = 1_700_000_000_000
    const fake = fakeCalls('allowed')
    const answers: LiveActivityAnswer[] = [{ ok: false, reason: 'unavailable' }, { ok: true }]
    const calls: LiveActivityCalls = { ...fake.calls, setActivity: async activity => { fake.sent.push(activity); return answers.shift()! } }
    const session = createLiveActivitySession(calls, { origin: () => ORIGIN, now: () => now })
    session.updateMeta(BASE_META)
    for (let at = 0; at < 45_000; at += 5_000) {
      session.report({ paused: false, time: at / 1000, rate: 1, duration: 1440 })
      await vi.advanceTimersByTimeAsync(5_000)
      now += 5_000
    }
    expect([fake.checks, fake.sent.length], 'not at each report').toEqual([1, 1])
    await vi.advanceTimersByTimeAsync(5_000)
    expect([fake.checks, fake.sent.length], 'Social asked again at the beat, then the send').toEqual([2, 2])
    session.dispose()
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
    expect(fake.sent, 'the send Social refuses').toHaveLength(2)

    session.report({ paused: true, time: 80, rate: 1, duration: 100 })
    await flushMicrotasks()
    expect(fake.sent).toHaveLength(2)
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

  // Social keeps one activity per connection, and every session on the page shares the one connection
  test('a session left while its first send was on the way never clears what the next session sent', async () => {
    const fake = fakeCalls('allowed')
    const sets: { activity: LiveActivity, answer: (answer: LiveActivityAnswer) => void }[] = []
    const calls: LiveActivityCalls = { ...fake.calls, setActivity: activity => new Promise(answer => { sets.push({ activity, answer }) }) }
    const left = createLiveActivitySession(calls, { origin: () => ORIGIN, now: () => 1_700_000_000_000 })
    left.updateMeta(BASE_META)
    left.report({ paused: false, time: 10, rate: 1, duration: 1440 })
    await flushMicrotasks()
    left.dispose()

    const next = createLiveActivitySession(calls, { origin: () => ORIGIN, now: () => 1_700_000_000_000 })
    next.updateMeta({ ...BASE_META, episodeName: 'E1016' })
    next.report({ paused: false, time: 0, rate: 1, duration: 1440 })
    await flushMicrotasks()
    expect(sets.map(({ activity }) => activity.detail)).toEqual(['E1015 - Straw Hat Luffy', 'E1016'])
    sets[1]!.answer({ ok: true })
    sets[0]!.answer({ ok: true })
    await flushMicrotasks()
    expect(fake.clears).toBe(0)

    next.dispose()
    expect(fake.clears, 'the control: the next session clears its own').toBe(1)
  })
})
