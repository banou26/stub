// FIRST: ../components/dom installs the document @emotion/react reads at module scope.
import { mount, unmount, withIntl } from '../components/dom'

// The card friends see while a chapter is read in stub's reader: its rules on the reader's link, on a clock moved by
// hand, then the reading page's hook against Social's three calls, on the test's timers.
import type { LiveActivity } from '@banou/social'

import { render } from 'preact'
import { act } from 'preact/test-utils'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vite-plus/test'

import type { PlaybackState } from '../../../src/party/protocol'
import type { ReadingLink } from '../../../src/router/read/progress'

import { readingCard, useReadingLiveActivity } from '../../../src/router/read/live-activity'
import { createReadingLink, IDLE_MS, SETTLED_MS } from '../../../src/router/read/progress'
import { setPosted, SOCIAL_CATEGORIES_KEY } from '../../../src/social/choices'
import { PAUSED_ACTIVITY_TTL_MS, STUB_DISCORD_APPLICATION_ID } from '../../../src/social/live-activity'
import { reading, SCREEN } from './reading-link'

// Social as the reading page reaches it: every call is kept, and it allows the activity
const fake = vi.hoisted(() => ({ asks: 0, sent: [] as LiveActivity[], clears: 0 }))

vi.mock('../../../src/social', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../src/social')>()
  return {
    ...actual,
    social: {
      ...actual.social,
      liveActivity: async () => {
        fake.asks++
        return { state: 'allowed' as const }
      },
      setActivity: async (activity: LiveActivity) => {
        fake.sent.push(activity)
        return { ok: true as const }
      },
      clearActivity: async () => {
        fake.clears++
        return { ok: true as const }
      },
    },
  }
})
// the chapter list's module, where a chapter is named, draws icons and reaches the worker, neither of which this test uses
vi.mock('lucide-react', () => ({ LayoutList: () => null, List: () => null }))
vi.mock('../../../src/worker', () => ({}))

const key =(key: string) => ({ key, altKey: false, ctrlKey: false, metaKey: false })

/** A chapter's link, and what its card reports, as the live activity session would hear it. */
const carded = () => {
  const read = reading()
  const heard: PlaybackState[] = []
  const stop = readingCard(read.link, read.clock).onReport(state => { heard.push(state) })
  return { ...read, stop, shown: () => heard.map(({ paused, time }) => ({ paused, time })), heard }
}

describe("the card of a chapter's reading", () => {
  // Mutation: start the card on any report that is not paused, and a key in a chapter opened by mistake shares it.
  test("shows nothing before the viewer's own first scroll: not the opening, the reader's own moves, a seek's, a key, a press or Next", async () => {
    const { link, clock, open, scrolled, shown } = carded()
    await open(0.2)
    link.place({ progress: 0.3, moved: 0 })
    link.seek(420)
    scrolled(0.42, 12 * SCREEN)
    link.acted(key('ArrowDown'))
    link.acted({ target: document.createElement('img') })
    link.next()
    clock.advance(IDLE_MS)
    expect(shown()).toEqual([])
    scrolled(0.43, 100)
    clock.advance(SETTLED_MS)
    expect(shown(), "the control: the viewer's first scroll").toEqual([{ paused: false, time: 0 }])
  })

  test('its time is the seconds it has shown as reading, never the place: twenty settled scrolls inside a minute', async () => {
    const { clock, open, scrolled, heard } = carded()
    await open()
    for (let scroll = 1; scroll <= 20; scroll++) {
      scrolled(scroll / 40, 100)
      clock.advance(3_000)
    }
    expect(heard.map(({ paused, time }) => [paused, time])).toEqual(Array.from({ length: 20 }, (_, index) => [false, index * 3]))
    expect(heard.map(({ rate }) => rate)).toEqual(Array.from({ length: 20 }, () => 1))
  })

  // Mutation: follow the link's own pause alone, and a key pressed every few seconds keeps the card reading for good.
  test('goes paused once two minutes pass without a scroll, whatever keys go on, and reads again at the next scroll', async () => {
    const { link, clock, open, scrolled, shown, told } = carded()
    await open()
    scrolled(0.1, 100)
    clock.advance(SETTLED_MS)
    for (let press = 0; press < 11; press++) {
      clock.advance(10_000)
      link.acted(key('ArrowDown'))
    }
    clock.advance(IDLE_MS - 111_000 - 1)
    expect(shown(), 'the control: a minute and 59 s after the scroll').toEqual([{ paused: false, time: 0 }])
    expect(told().at(-1), 'the link itself reading still').toEqual({ paused: false, time: 100 })
    clock.advance(1)
    expect(shown().at(-1)).toEqual({ paused: true, time: 119 })
    link.acted(key('ArrowDown'))
    clock.advance(10_000)
    expect(shown(), 'a key shares nothing').toHaveLength(2)
    scrolled(0.2, 100)
    clock.advance(SETTLED_MS)
    expect(shown().at(-1)).toEqual({ paused: false, time: 119 })
  })

  test('is paused while the link is, the page hidden or a jump, its time stopped there', async () => {
    const { link, clock, open, scrolled, shown } = carded()
    await open()
    scrolled(0.1, 100)
    clock.advance(SETTLED_MS)
    clock.advance(4_000)
    link.hidden(true)
    expect(shown().at(-1)).toEqual({ paused: true, time: 4 })
    clock.advance(60_000)
    link.hidden(false)
    link.next()
    expect(shown().at(-1), 'a report with no scroll since the pause').toEqual({ paused: true, time: 4 })
    scrolled(0.11, 100)
    clock.advance(SETTLED_MS)
    expect(shown().at(-1)).toEqual({ paused: false, time: 4 })
    clock.advance(5_000)
    link.acted(key('End'))
    for (let frame = 1; frame <= 8; frame++) scrolled(0.11 + 0.89 * frame / 8, SCREEN / 2)
    clock.advance(SETTLED_MS)
    expect(shown().at(-1)).toEqual({ paused: true, time: 10 })
  })

  test('a scroll going on past two minutes without stopping keeps it reading', async () => {
    const { clock, open, scrolled, shown } = carded()
    await open()
    scrolled(0.01, 100)
    clock.advance(SETTLED_MS)
    for (let frame = 0; frame < 160; frame++) {
      clock.advance(900)
      scrolled(0.01 + frame / 1000, 10)
    }
    expect(shown().every(({ paused }) => !paused)).toBe(true)
    expect(shown().length, 'the control: the two minutes looked at again').toBeGreaterThan(1)
  })

  test('stopped, it leaves no timer of its own', async () => {
    const { link, clock, open, scrolled, stop } = carded()
    await open()
    scrolled(0.1, 100)
    clock.advance(SETTLED_MS)
    expect(clock.pending(), "the control: the link's idle clock and the card's").toBe(2)
    stop()
    expect(clock.pending()).toBe(1)
    link.dispose()
    expect(clock.pending()).toBe(0)
  })
})

describe("the reading page's card on Social", () => {
  const BOOK = {
    uri: 'ag:(anilist:119257,webtoon:en.2154)',
    title: 'Omniscient Reader',
    cover: 'https://s4.anilist.co/file/anilistcdn/media/manga/cover/large/bx119257.jpg',
    categories: ['MANGA'],
    type: 'MANGA',
    countryOfOrigin: 'KR',
    labels: { genres: ['Action', 'Fantasy'], tags: ['Apocalypse'], adult: false },
  }
  const CHAPTER = 'webtoon:en.2154-315'
  const PAGE = 'https://stub.fkn.app/title/ag:(anilist:119257)/omniscient-reader'
  // the two cards ever sent, whatever the place, the time or how long the chapter is open
  const READING: LiveActivity = {
    kind: 'reading',
    name: 'Stub',
    statusDisplay: 'details',
    title: 'Omniscient Reader',
    detail: 'Chapter 315',
    detailsUrl: PAGE,
    image: BOOK.cover,
    imageText: 'Omniscient Reader',
    imageUrl: PAGE,
    link: PAGE,
    buttons: [{ label: 'Read on Stub', url: PAGE }],
    discord: { applicationId: STUB_DISCORD_APPLICATION_ID },
    ttlMs: 90_000,
  }
  const PAUSED: LiveActivity = { ...READING, detail: 'Chapter 315 (Paused)', ttlMs: PAUSED_ACTIVITY_TTL_MS }

  // the settings that follow the account, where the Post to Social choices are kept: Webtoons turned on unless told
  const stored = new Map<string, string>()
  const hosts: HTMLElement[] = []
  beforeEach(() => {
    vi.useFakeTimers()
    Object.assign(fake, { asks: 0, sent: [], clears: 0 })
    stored.clear()
    stored.set(SOCIAL_CATEGORIES_KEY, JSON.stringify({ webtoons: true }))
    vi.stubGlobal('location', { origin: 'https://stub.fkn.app', hostname: 'stub.fkn.app' })
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => { stored.set(key, value) },
      removeItem: (key: string) => { stored.delete(key) },
    })
  })
  afterEach(() => {
    while (hosts.length) unmount(hosts.pop()!)
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  const Page = ({ link }: { link: ReadingLink | undefined }) => {
    useReadingLiveActivity(link, CHAPTER, BOOK, 315)
    return null
  }

  /** The time passing on the page, Social's answers with it. */
  const pass = (ms: number) => act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
    for (let turn = 0; turn < 5; turn++) await Promise.resolve()
  })

  /** A chapter open on the reading page, its link on the test's timers, and the viewer in it. */
  const opened = async () => {
    const link = createReadingLink({ scroll: () => {}, screen: () => SCREEN })
    link.place({ progress: 0, moved: 0 })
    const host = mount(withIntl(<Page link={link}/>))
    hosts.push(host)
    await pass(0)
    let at = 0
    return {
      link,
      host,
      /** The viewer scrolls on by a screen, or less, and stops there for a second. */
      reads: async () => {
        at += 0.01
        link.place({ progress: at, moved: SCREEN })
        await pass(SETTLED_MS)
      },
      press: (key: string) => act(() => { link.acted({ key, altKey: false, ctrlKey: false, metaKey: false }) }),
    }
  }

  // Mutation: send what the link reports, and a key in a chapter opened by mistake asks Social and shares it.
  test('opening a chapter, the keys and presses in it and coming back to the tab ask Social nothing and send nothing', async () => {
    const { link, press } = await opened()
    await press('ArrowDown')
    await act(() => { link.acted({ target: document.createElement('img') }) })
    await act(() => { document.dispatchEvent(new Event('visibilitychange')) })
    await pass(IDLE_MS * 2)
    expect([fake.asks, fake.sent, fake.clears]).toEqual([0, [], 0])
  })

  // Mutation: feed the session the place in thousandths, and a settled scroll sends the card again nearly every time.
  test('the first scroll sends the reading card once, with no clock; twenty settled scrolls send nothing more until the beat', async () => {
    const { reads } = await opened()
    await reads()
    expect(fake.asks).toBe(1)
    expect(fake.sent).toStrictEqual([READING])
    for (let scroll = 2; scroll <= 20; scroll++) {
      await pass(1_000)
      await reads()
    }
    expect(fake.sent, 'twenty settled scrolls, 39 s in').toHaveLength(1)
    await pass(45_000 - 38_000 - 1)
    expect(fake.sent, 'the control: a moment before the beat').toHaveLength(1)
    await pass(1)
    expect(fake.sent, 'the beat, 45 s after the first').toStrictEqual([READING, READING])
  })

  // Mutation: follow the link's pause alone, and keys pressed every few seconds share the chapter for good.
  test('two minutes with keys but no scroll send it paused once, and the next scroll reading again', async () => {
    const { reads, press } = await opened()
    await reads()
    for (let press_ = 0; press_ < 11; press_++) {
      await pass(10_000)
      await press('ArrowDown')
    }
    await pass(IDLE_MS - SETTLED_MS - 110_000 - 1)
    expect(fake.sent, 'the control: the first card and its two beats').toStrictEqual([READING, READING, READING])
    await pass(1)
    expect(fake.sent.at(-1)).toStrictEqual(PAUSED)
    await press('ArrowDown')
    await pass(10 * 60_000)
    expect(fake.sent, 'once, with no beat').toHaveLength(4)
    await reads()
    expect(fake.sent).toStrictEqual([READING, READING, READING, PAUSED, READING])
  })

  test('the page hidden sends it paused, and so does End', async () => {
    const { link, reads, press } = await opened()
    await reads()
    await act(() => { link.hidden(true) })
    await pass(0)
    expect(fake.sent).toStrictEqual([READING, PAUSED])
    await pass(30_000)
    await act(() => { link.hidden(false) })
    await act(() => { link.next() })
    expect(fake.sent, 'Next with no scroll since').toStrictEqual([READING, PAUSED])
    await reads()
    expect(fake.sent).toStrictEqual([READING, PAUSED, READING])
    await press('End')
    await act(() => { for (let frame = 1; frame <= 8; frame++) link.place({ progress: frame / 8, moved: SCREEN / 2 }) })
    await pass(SETTLED_MS)
    expect(fake.sent).toStrictEqual([READING, PAUSED, READING, PAUSED])
  })

  test('the chapter left, or its link gone, clears it', async () => {
    const left = await opened()
    await left.reads()
    unmount(hosts.pop()!)
    expect(fake.clears).toBe(1)

    const { host, reads } = await opened()
    await reads()
    await act(() => { render(withIntl(<Page link={undefined}/>), host) })
    expect(fake.clears).toBe(2)
    expect(fake.sent).toStrictEqual([READING, READING])
  })

  test('Webtoons turned off under Post to Social mid chapter clears it at once, and Social is asked nothing more', async () => {
    const { reads } = await opened()
    await reads()
    await act(() => { setPosted('webtoons', false) })
    await pass(0)
    expect(fake.clears).toBe(1)
    for (let scroll = 0; scroll < 5; scroll++) await reads()
    await pass(IDLE_MS)
    expect([fake.asks, fake.sent, fake.clears]).toEqual([1, [READING], 1])
  })

  // Mutation: let a read be first sent paused, and Webtoons turned on ten minutes after the last scroll shares it paused.
  test('Webtoons turned on once two minutes passed with no scroll send nothing; turned on within them, the card reads', async () => {
    stored.clear()
    const late = await opened()
    await late.reads()
    await pass(600_000)
    await act(() => { setPosted('webtoons', true) })
    await pass(IDLE_MS)
    expect([fake.sent, fake.clears]).toEqual([[], 0])
    unmount(hosts.pop()!)

    stored.clear()
    const { reads } = await opened()
    await reads()
    await pass(60_000)
    await act(() => { setPosted('webtoons', true) })
    await pass(IDLE_MS)
    expect(fake.sent, 'the control: on 61 s after the scroll, its beat, then paused at two minutes').toStrictEqual([READING, READING, PAUSED])
  })

  test('a book of a kind not turned on under Post to Social, as Manga and Webtoons are until then, asks Social nothing', async () => {
    stored.clear()
    const { reads } = await opened()
    for (let scroll = 0; scroll < 5; scroll++) await reads()
    await pass(IDLE_MS)
    expect([fake.asks, fake.sent, fake.clears]).toEqual([0, [], 0])
  })
})
