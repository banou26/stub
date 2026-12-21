import type { Access } from '@banou/social'

import { afterEach, describe, expect, test, vi } from 'vite-plus/test'

import {
  ACCESS_AGAIN_MS,
  createLiveActivitySession,
  PAUSED_FOR_MS,
  STUB_DISCORD_APPLICATION_ID,
  watchingActivityOf,
  type WatchingMeta,
} from '../../../src/social/live-activity'
import { expandPath } from '../../../src/utils/share-link'
import { ALLOWED, fakeLive } from './fake-live'

const ORIGIN = 'https://stub.fkn.app'
const PAGE = 'https://stub.fkn.app/title/ag:(anilist:21)/one-piece'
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
const DISCORD = { applicationId: STUB_DISCORD_APPLICATION_ID, name: 'Stub', show: 'title' }

afterEach(() => {
  vi.useRealTimers()
})

describe('watchingActivityOf', () => {
  test('returns undefined when title is empty', () => {
    expect(watchingActivityOf({ ...BASE_META, title: undefined, paused: false, time: 0, rate: 1 }, ORIGIN)).toBeUndefined()
    expect(watchingActivityOf({ ...BASE_META, title: '  \n\t  ', paused: false, time: 0, rate: 1 }, ORIGIN)).toBeUndefined()
  })

  // Social draws Discord's clock from the playback, in the viewer's own time
  test('builds a watching activity for a series episode, shown as Stub on Discord, with its playback in seconds and its speed', () => {
    expect(watchingActivityOf({ ...BASE_META, paused: false, time: 120, rate: 2, duration: 1440 }, ORIGIN)).toStrictEqual({
      kind: 'watching',
      title: 'One Piece',
      detail: 'E1015 - Straw Hat Luffy',
      titleLink: PAGE,
      image: BASE_META.cover,
      imageText: 'One Piece',
      imageLink: PAGE,
      link: PAGE,
      buttons: [{ label: 'Watch on Stub', url: PAGE }],
      playback: { position: 120, duration: 1440, rate: 2 },
      discord: DISCORD,
    })
  })

  test('all live video links open the episode, selected source and plugin list', () => {
    const watchPath = '/watch/ag:(anilist:212888,anizip:20077,kitsu:50743,mal:64340,offline:mal-64340)/ag:(anizip:20077-12,kitsu:403772)/extsrc:2197009?plugins=https:stub.plugins.banou.dev,npm:@banou/stub-jellyfin'
    const origin = 'https://anime.fkn.app'
    const meta = { ...BASE_META, watchPath, paused: false, time: 10, rate: 1 }
    const activity = watchingActivityOf(meta, origin)!
    for (const link of [activity.link, activity.titleLink, activity.detailLink, activity.imageLink, activity.buttons?.[0]?.url]) {
      expect(link).toBe(origin + watchPath)
    }
    expect(watchingActivityOf(meta, ORIGIN, 'reading')?.link).toBe(PAGE)
    expect(watchingActivityOf(meta, 'http://localhost:4560')?.link).toBeUndefined()
  })

  test('a long watch link still opens the full address within each Discord field limit', () => {
    const segment = (n: number) => Array.from({ length: n }, (_, i) => `anilist:${12340 + i}`).join(',')
    for (const count of [19, 40]) {
      const watchPath = `/watch/ag:(${segment(count)})/ag:(mal:21-12)/cr:123?plugins=https:stub.plugins.banou.dev`
      const meta = { ...BASE_META, watchPath, paused: false, time: 10, rate: 1 }
      const activity = watchingActivityOf(meta, ORIGIN)!
      for (const [link, max] of [[activity.titleLink, 256], [activity.buttons?.[0]?.url, 512]] as const) {
        expect(link!.length).toBeLessThanOrEqual(max)
        if ((ORIGIN + watchPath).length <= max) expect(link).toBe(ORIGIN + watchPath)
        else expect(expandPath(link!.slice(ORIGIN.length + 3))).toBe(watchPath)
      }
    }
  })

  test('only a watch route can replace a title link, with no party fragment or unrelated query fields', () => {
    const meta = { ...BASE_META, paused: false, time: 10, rate: 1 }
    for (const watchPath of ['https://example.test/other', '//example.test/watch/a/b/c', '/watch/../settings']) {
      expect(watchingActivityOf({ ...meta, watchPath }, ORIGIN)?.link).toBe(PAGE)
    }
    const path = '/watch/ag:(anilist:21)/ag:(anilist:21-2)/cr:GX2'
    const watchPath = path + '?plugins=npm:@spec/source&token=private&plugins=https:spec.test,https://user:secret@private.test#room-key'
    expect(watchingActivityOf({ ...meta, watchPath }, ORIGIN)?.link).toBe(ORIGIN + path + '?plugins=https:spec.test,npm:@spec/source')
  })

  test('omits episode detail for a single film, and paused carries the word for it, which Social shows after the detail', () => {
    const film = { ...BASE_META, title: 'Spirited Away', episodeName: 'Spirited Away', singleFilm: true, time: 300, rate: 1, duration: 7500 }
    const playing = watchingActivityOf({ ...film, paused: false }, ORIGIN)
    expect([playing?.detail, playing?.playback]).toEqual([undefined, { position: 300, duration: 7500, rate: 1 }])
    const paused = watchingActivityOf({ ...film, paused: true }, ORIGIN)
    expect([paused?.detail, paused?.playback]).toEqual([undefined, { position: 300, duration: 7500, rate: 1, paused: 'Paused' }])

    const series = watchingActivityOf({ ...BASE_META, paused: true, time: 120, rate: 1, duration: 1440 }, ORIGIN)
    expect([series?.detail, series?.playback?.paused]).toEqual(['E1015 - Straw Hat Luffy', 'Paused'])
    expect(watchingActivityOf({ ...BASE_META, pausedLabel: ' ', paused: true, time: 120, rate: 1 }, ORIGIN)?.playback?.paused, 'no word for it').toBe(true)
  })

  test('falls back to the episode thumbnail, a playback with no length, and a non-https origin drops the links and the button', () => {
    expect(watchingActivityOf({ ...BASE_META, cover: undefined, paused: false, time: 42, rate: 1, duration: 0 }, 'http://localhost:4560')).toStrictEqual({
      kind: 'watching',
      title: 'One Piece',
      detail: 'E1015 - Straw Hat Luffy',
      image: BASE_META.thumbnail,
      imageText: 'One Piece',
      playback: { position: 42, rate: 1 },
      discord: DISCORD,
    })
  })

  test('a picture address past 512 characters is left out for the next, or for none, never sent for Social to drop', () => {
    const long = `https://s4.anilist.co/${'a'.repeat(487)}.jpg`
    expect(long).toHaveLength(513)
    const at = { paused: false, time: 0, rate: 1, duration: 1440 }
    expect(watchingActivityOf({ ...BASE_META, ...at, cover: long }, ORIGIN)?.image).toBe(BASE_META.thumbnail)
    const none = watchingActivityOf({ ...BASE_META, ...at, cover: long, thumbnail: long }, ORIGIN)!
    expect([none.image, none.imageText, none.imageLink]).toEqual([undefined, undefined, undefined])
    expect(watchingActivityOf({ ...BASE_META, ...at, cover: long.slice(0, -5) + '.jpg' }, ORIGIN)?.image, 'the control: 512').toHaveLength(512)
  })

  test('with no length the speed goes all the same, so the clock follows it in the viewer\'s own time', () => {
    for (const duration of [undefined, 0, Number.NaN]) {
      expect(watchingActivityOf({ ...BASE_META, paused: false, time: 600, rate: 2, duration }, ORIGIN)?.playback, String(duration)).toEqual({ position: 600, rate: 2 })
    }
    expect(watchingActivityOf({ ...BASE_META, paused: false, time: 600, rate: 2, duration: 1440 }, ORIGIN)?.playback, 'the control').toEqual({ position: 600, duration: 1440, rate: 2 })
  })

  // Mutation: build a reading's playback as a video's, and friends see where the reader is in the chapter.
  test("a reading of a chapter carries the book, the chapter, the cover and the book's page, and no playback but the pause, at 0", () => {
    const chapter = { ...BASE_META, uri: 'ag:(anilist:119257,webtoon:en.2154)', title: 'Omniscient Reader', episodeName: 'Chapter 315', thumbnail: undefined, buttonLabel: 'Read on Stub' }
    const book = 'https://stub.fkn.app/title/ag:(anilist:119257)/omniscient-reader'
    const card = {
      kind: 'reading',
      title: 'Omniscient Reader',
      detail: 'Chapter 315',
      titleLink: book,
      image: BASE_META.cover,
      imageText: 'Omniscient Reader',
      imageLink: book,
      link: book,
      buttons: [{ label: 'Read on Stub', url: book }],
      discord: DISCORD,
    }
    const at = { time: 600, rate: 1, duration: 1000 }
    expect(watchingActivityOf({ ...chapter, ...at, paused: false }, ORIGIN, 'reading')).toStrictEqual(card)
    expect(watchingActivityOf({ ...chapter, ...at, paused: true }, ORIGIN, 'reading')).toStrictEqual({ ...card, playback: { position: 0, paused: 'Paused' } })
    expect(watchingActivityOf({ ...chapter, ...at, paused: false }, ORIGIN)?.playback, 'the control: a watch').toEqual({ position: 600, duration: 1000, rate: 1 })
  })

  test('a title link past its field\'s 256 characters leaves the name out there, and keeps it for the page and the button', () => {
    const longOrigin = `https://${'a'.repeat(175)}.app`
    const activity = watchingActivityOf({
      ...BASE_META,
      title: 'Very Long Anime Series Title Name For Testing Slug Overflow Behavior',
      uri: 'ag:(anilist:21)',
      paused: false,
      time: 1500,
      duration: 1400,
      rate: 1,
    }, longOrigin)

    const bare = `${longOrigin}/title/ag:(anilist:21)`
    expect(activity?.titleLink).toBe(bare)
    expect(activity?.imageLink).toBe(bare)
    expect(activity?.link?.startsWith(`${bare}/very-long-anime`)).toBe(true)
    expect(activity?.buttons?.[0]?.url.startsWith(`${bare}/very-long-anime`)).toBe(true)
  })
})

describe('createLiveActivitySession', () => {
  const flushMicrotasks = async () => {
    for (let turn = 0; turn < 5; turn++) await Promise.resolve()
  }

  // Social as the session reaches it (./fake-live)
  const fakeCalls = (first?: Access) => fakeLive(first)

  test('nothing for a paused start, then at each report while it plays from where it is, a pause once, and dispose ends it', async () => {
    vi.useFakeTimers()
    let now = 1_700_000_000_000
    const fake = fakeCalls()
    const session = createLiveActivitySession(fake.calls, { origin: () => ORIGIN, now: () => now })
    session.updateMeta(BASE_META)

    session.report({ paused: true, time: 0, rate: 1, duration: 1440 })
    await flushMicrotasks()
    expect([fake.listens, fake.sets], 'Social asked nothing').toEqual([0, []])

    session.report({ paused: false, time: 0, rate: 1, duration: 1440 })
    await flushMicrotasks()
    expect(fake.sets.map(activity => activity?.playback)).toEqual([{ position: 0, duration: 1440, rate: 1 }])

    now += 5_000
    session.report({ paused: false, time: 5, rate: 1, duration: 1440 })
    now += 2_000
    session.report({ paused: false, time: 600, rate: 1, duration: 1440 })
    expect(fake.sets.slice(1).map(activity => activity?.playback?.position), 'at each report, a seek included').toEqual([5, 600])
    expect(vi.getTimerCount(), 'no timer while it plays').toBe(0)

    now += 5_000
    session.report({ paused: true, time: 605, rate: 1, duration: 1440 })
    session.report({ paused: true, time: 605, rate: 1, duration: 1440 })
    expect(fake.sets.slice(3).map(activity => activity?.playback)).toEqual([{ position: 605, duration: 1440, rate: 1, paused: 'Paused' }])

    session.dispose()
    session.dispose()
    expect([fake.ended, vi.getTimerCount()]).toEqual([1, 0])
  })

  test('a reading session sets its kind and no playback while read, and once at a pause, as a watch', async () => {
    const fake = fakeCalls()
    const session = createLiveActivitySession(fake.calls, { origin: () => ORIGIN, kind: 'reading' })
    session.updateMeta(BASE_META)
    session.report({ paused: false, time: 0, rate: 1 })
    await flushMicrotasks()
    session.report({ paused: true, time: 0, rate: 1 })
    session.report({ paused: true, time: 0, rate: 1 })
    expect(fake.sets.map(activity => [activity?.kind, activity?.playback, activity?.detail])).toEqual([
      ['reading', undefined, 'E1015 - Straw Hat Luffy'],
      ['reading', { position: 0, paused: 'Paused' }, 'E1015 - Straw Hat Luffy'],
    ])
    session.dispose()
  })

  // Mutation: let a read be first shown paused, and a chapter's kind turned on long after its pause shows it 2 more minutes.
  test('a read paused before its title is given is never set; a watch is, paused, as before', async () => {
    for (const [kind, shown] of [['watching', ['Paused']], ['reading', []]] as const) {
      const fake = fakeCalls()
      const session = createLiveActivitySession(fake.calls, { origin: () => ORIGIN, kind })
      session.report({ paused: false, time: 10, rate: 1 })
      session.report({ paused: true, time: 130, rate: 1 })
      session.updateMeta(BASE_META)
      await flushMicrotasks()
      expect(fake.sets.map(activity => activity?.playback?.paused), kind).toEqual(shown)
      session.dispose()
    }
  })

  // Mutation: pass the player's own speed, and each nudge moves Discord's end time and back.
  test("a watch party's catch-up nudge of the speed leaves the speed set as it was, and a speed picked goes at once", async () => {
    const fake = fakeCalls()
    const session = createLiveActivitySession(fake.calls, { origin: () => ORIGIN })
    session.updateMeta(BASE_META)
    session.report({ paused: false, time: 100, rate: 1, duration: 1440 })
    await flushMicrotasks()
    for (const rate of [1.05, 1, 1 / 1.05, 1, 1.25, 1.25 * 1.05]) session.report({ paused: false, time: 100, rate, duration: 1440 })
    expect(fake.sets.map(activity => activity?.playback?.rate)).toEqual([1, 1, 1, 1, 1, 1.25, 1.25])
    session.dispose()
  })

  // Mutation: set without reading Social's access, and what plays is sent to Social before the viewer allowed it.
  test('nothing is set while Social says live activity is not allowed, asked or not, and it plays from where it is once allowed', async () => {
    vi.useFakeTimers()
    for (const asked of [[], ['activity']] as const) {
      let now = 1_700_000_000_000
      const fake = fakeCalls({ ready: true, posts: ['watched'], activity: false, asked: [...asked] })
      const session = createLiveActivitySession(fake.calls, { origin: () => ORIGIN, now: () => now })
      session.updateMeta(BASE_META)
      for (let time = 0; time < 120; time += 5) {
        session.report({ paused: false, time, rate: 1, duration: 1440 })
        await vi.advanceTimersByTimeAsync(5_000)
        now += 5_000
      }
      session.updateMeta({ ...BASE_META, episodeName: 'E1016' })
      expect([fake.listens, fake.reads, fake.sets], `${asked.join()}: an off stands until Social tells`).toEqual([1, 0, []])

      fake.tell(ALLOWED)
      expect(fake.sets.map(activity => [activity?.detail, activity?.playback?.position]), asked.join()).toEqual([['E1016', 120]])
      fake.tell({ ready: true, posts: [], activity: false, asked: [] })
      expect(fake.sets.at(-1), 'stopped on Social: it shows nothing').toBeNull()
      session.dispose()
    }
  })

  // Mutation: set while Social cannot tell, and what plays reaches Social before it read the viewer's allow.
  test('nothing is set while Social is not ready, whatever the reason, and it plays from where it is once Social tells it is', async () => {
    for (const reason of ['unavailable', 'locked', 'setup', 'signed-out'] as const) {
      let now = 1_700_000_000_000
      const fake = fakeCalls({ ready: false, reason })
      const session = createLiveActivitySession(fake.calls, { origin: () => ORIGIN, now: () => now })
      session.updateMeta(BASE_META)
      session.report({ paused: false, time: 10, rate: 1, duration: 1440 })
      await flushMicrotasks()
      now += 5_000
      session.report({ paused: false, time: 15, rate: 1, duration: 1440 })
      expect(fake.sets, reason).toEqual([])
      now += 3_000
      fake.tell(ALLOWED)
      expect(fake.sets.map(activity => activity?.playback?.position), reason).toEqual([18])
      session.dispose()
    }
  })

  // Mutation: read the access only when Social tells it, and Social back while a video plays in a hidden tab, or over a
  // package with no watch, shares none of it until the page is hidden and shown (@banou/social 0.1.2).
  test('while Social answers not ready, a report that plays reads the access again every 45 seconds, and sets once it is ready', async () => {
    vi.useFakeTimers()
    for (const reason of ['unavailable', 'locked', 'setup', 'signed-out'] as const) {
      const start = 1_700_000_000_000
      let now = start
      const fake = fakeCalls({ ready: false, reason })
      const session = createLiveActivitySession(fake.calls, { origin: () => ORIGIN, now: () => now })
      session.updateMeta(BASE_META)
      const playFor = async (ms: number, paused = false) => {
        for (let at = 0; at < ms; at += 5_000) {
          session.report({ paused, time: (now - start) / 1000, rate: 1, duration: 1440 })
          await vi.advanceTimersByTimeAsync(5_000)
          now += 5_000
        }
      }

      await playFor(ACCESS_AGAIN_MS)
      expect([fake.reads, fake.sets], `${reason}: the first answer stands 45 seconds`).toEqual([0, []])
      await playFor(5_000)
      expect([fake.reads, fake.sets], `${reason}: a read is not a set`).toEqual([1, []])
      fake.answer(ALLOWED)
      await playFor(40_000)
      await playFor(60_000, true)
      expect([fake.reads, fake.sets], `${reason}: a pause reads nothing`).toEqual([1, []])
      await playFor(5_000)
      expect([fake.listens, fake.reads, fake.sets.map(activity => activity?.playback?.position)], reason).toEqual([1, 2, [150]])
      await playFor(90_000)
      expect(fake.reads, `${reason}: ready, it is not read again`).toBe(2)
      session.dispose()
    }
  })

  // Mutation: take every answer of a read of the access, and one sent before Social told a newer one hides what shows.
  test('a read of the access that Social answers after it told a newer one is dropped', async () => {
    let now = 1_700_000_000_000
    const fake = fakeCalls({ ready: false, reason: 'unavailable' })
    const session = createLiveActivitySession(fake.calls, { origin: () => ORIGIN, now: () => now })
    session.updateMeta(BASE_META)
    session.report({ paused: false, time: 0, rate: 1, duration: 1440 })
    await flushMicrotasks()
    now += ACCESS_AGAIN_MS
    session.report({ paused: false, time: 45, rate: 1, duration: 1440 })
    fake.tell(ALLOWED)
    await flushMicrotasks()
    expect([fake.reads, fake.sets.map(activity => activity?.playback?.position ?? null)]).toEqual([1, [45]])
    session.dispose()
  })

  test('a pause shows once: a change under it while paused sets nothing more, and it ends after two minutes, until a play', async () => {
    vi.useFakeTimers()
    const fake = fakeCalls()
    const session = createLiveActivitySession(fake.calls, { origin: () => ORIGIN })
    session.updateMeta({ ...BASE_META, cover: undefined })
    session.report({ paused: false, time: 10, rate: 1, duration: 1440 })
    await flushMicrotasks()
    session.report({ paused: true, time: 12, rate: 1, duration: 1440 })
    expect(fake.sets.map(activity => activity?.playback?.paused)).toEqual([undefined, 'Paused'])

    session.updateMeta({ ...BASE_META, pausedLabel: 'En pause', buttonLabel: 'Regarder sur Stub' })
    fake.tell(ALLOWED)
    await vi.advanceTimersByTimeAsync(PAUSED_FOR_MS - 1)
    expect([fake.sets.length, vi.getTimerCount()], 'a language switch, a late picture and a tab return while paused').toEqual([2, 1])
    await vi.advanceTimersByTimeAsync(1)
    expect([fake.sets.at(-1), vi.getTimerCount()], 'two minutes after the pause').toEqual([null, 0])
    await vi.advanceTimersByTimeAsync(600_000)
    fake.tell(ALLOWED)
    expect(fake.sets, 'nothing more while paused').toHaveLength(3)

    session.report({ paused: false, time: 12, rate: 1, duration: 1440 })
    expect(fake.sets.slice(3).map(activity => [activity?.image, activity?.buttons?.[0]?.label]), 'the control: a play').toEqual([[BASE_META.cover, 'Regarder sur Stub']])
    session.dispose()
  })

  test('the end shows nothing, its pause timer stopped, and dispose ends the session once', async () => {
    vi.useFakeTimers()
    const fake = fakeCalls()
    const session = createLiveActivitySession(fake.calls, { origin: () => ORIGIN })
    session.updateMeta(BASE_META)
    session.report({ paused: false, time: 100, rate: 1, duration: 100 })
    await flushMicrotasks()
    session.report({ paused: true, time: 100, rate: 1, duration: 100 })
    expect(vi.getTimerCount(), 'the control: the pause waits its two minutes').toBe(1)
    session.report({ paused: true, time: 100, rate: 1, duration: 100, ended: true })
    expect([fake.sets.length, fake.sets.at(-1), vi.getTimerCount()]).toEqual([3, null, 0])
    session.report({ paused: true, time: 100, rate: 1, duration: 100 })
    expect(fake.sets, 'a pause after the end, with nothing played since').toHaveLength(3)
    session.dispose()
    expect([fake.ended, fake.listening()]).toEqual([1, 0])
  })

  test('Social is asked nothing before something plays with a title', async () => {
    const fake = fakeCalls()
    const session = createLiveActivitySession(fake.calls, { origin: () => ORIGIN })
    session.report({ paused: false, time: 0, rate: 1, duration: 1440 })
    session.updateMeta(undefined)
    await flushMicrotasks()
    expect(fake.listens, 'playing, with no title').toBe(0)
    session.updateMeta(BASE_META)
    await flushMicrotasks()
    expect([fake.listens, fake.sets.length], 'the control: once it has one').toEqual([1, 1])
    session.dispose()
  })

  test('given no title while it plays, it shows nothing at once, then sets nothing until given one again', async () => {
    const fake = fakeCalls()
    const session = createLiveActivitySession(fake.calls, { origin: () => ORIGIN })
    session.updateMeta(BASE_META)
    session.report({ paused: false, time: 10, rate: 1, duration: 1440 })
    await flushMicrotasks()
    expect(fake.sets).toHaveLength(1)

    session.updateMeta(undefined)
    expect(fake.sets.at(-1)).toBeNull()
    session.report({ paused: false, time: 600, rate: 1, duration: 1440 })
    session.report({ paused: true, time: 605, rate: 1, duration: 1440 })
    expect(fake.sets).toHaveLength(2)

    session.updateMeta(BASE_META)
    expect(fake.sets.at(-1)?.playback).toEqual({ position: 605, duration: 1440, rate: 1, paused: 'Paused' })
    session.dispose()
  })

  test('a title known after play started is set at once, from where it plays then', async () => {
    let now = 1_700_000_000_000
    const fake = fakeCalls()
    const session = createLiveActivitySession(fake.calls, { origin: () => ORIGIN, now: () => now })
    session.report({ paused: false, time: 5, rate: 1, duration: 1440 })
    await flushMicrotasks()
    expect(fake.sets).toHaveLength(0)

    now += 1_000
    session.updateMeta(BASE_META)
    await flushMicrotasks()
    expect(fake.sets.map(activity => [activity?.title, activity?.playback?.position])).toEqual([['One Piece', 6]])
    session.dispose()
  })

  test("an access answered after dispose sets nothing, and dispose stops listening to Social's access", async () => {
    const fake = fakeCalls()
    const session = createLiveActivitySession(fake.calls, { origin: () => ORIGIN })
    session.updateMeta(BASE_META)
    session.report({ paused: false, time: 10, rate: 1, duration: 100 })
    expect(fake.listening()).toBe(1)
    session.dispose()
    await flushMicrotasks()
    fake.tell(ALLOWED)
    expect([fake.sets, fake.ended, fake.listening()]).toEqual([[], 1, 0])
  })

  // each player is a session of its own, which Social keeps apart
  test('each session is its own, and ending one leaves the next as it is', async () => {
    const fake = fakeCalls()
    const left = createLiveActivitySession(fake.calls, { origin: () => ORIGIN })
    const next = createLiveActivitySession(fake.calls, { origin: () => ORIGIN })
    expect(fake.sessions).toBe(2)
    left.updateMeta(BASE_META)
    left.report({ paused: false, time: 10, rate: 1, duration: 1440 })
    next.updateMeta({ ...BASE_META, episodeName: 'E1016' })
    next.report({ paused: false, time: 0, rate: 1, duration: 1440 })
    await flushMicrotasks()
    left.dispose()
    next.report({ paused: false, time: 5, rate: 1, duration: 1440 })
    expect([fake.sets.map(activity => activity?.detail ?? null), fake.ended]).toEqual([['E1015 - Straw Hat Luffy', 'E1016', null, 'E1016'], 1])
    next.dispose()
    expect(fake.ended).toBe(2)
  })
})
