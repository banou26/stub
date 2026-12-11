// FIRST: ../components/dom installs the document the resume hook mounts in.
import { mount, unmount } from '../components/dom'

// What reading a chapter in stub's reader reports, in the terms the watch page's rules read a player: the link's own
// rules here, and today's useResume keeping and restoring a chapter's place through it.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vite-plus/test'
import { act } from 'preact/test-utils'

import type { PlaybackState } from '../../../src/party/protocol'

import { IDLE_MS, SETTLED_MS } from '../../../src/router/read/progress'
import { cancelReset, resetPending, scheduleReset } from '../../../src/router/scroll-reset'
import { useResume } from '../../../src/router/watch/resume'
import { READER_POSITIONS_KEY, WATCH_POSITIONS_KEY } from '../../../src/utils/watch-positions'
import { reading, SCREEN } from './reading-link'

describe('the link of a chapter in the reader', () => {
  test('answers a new listener at once with where the strip is, in thousandths over 1000, and one that left before it nothing', async () => {
    const { link, open, told } = reading()
    expect(link.duration?.()).toBe(1000)
    await open(0.42)
    expect(told()).toEqual([{ paused: true, time: 420 }])
    const later: PlaybackState[] = []
    link.onReport(state => { later.push(state) })
    const gone: PlaybackState[] = []
    link.onReport(state => { gone.push(state) })()
    expect(later, 'not before its microtask').toEqual([])
    await Promise.resolve()
    expect(later.map(({ paused, time }) => ({ paused, time }))).toEqual([{ paused: true, time: 420 }])
    expect(gone).toEqual([])
  })

  describe('seek', () => {
    const pending = new Map<number, () => void>()
    let next = 1
    beforeEach(() => {
      pending.clear()
      vi.stubGlobal('requestAnimationFrame', (callback: () => void) => { pending.set(next, callback); return next++ })
      vi.stubGlobal('cancelAnimationFrame', (handle: number) => { pending.delete(handle) })
    })
    afterEach(() => { cancelReset(); vi.unstubAllGlobals() })

    // Mutation: scroll without cancelling, and the push's reset a frame later puts the strip back at its top.
    test('drops the reset a push left for the next frame, then scrolls the strip there', () => {
      const order: [number, boolean][] = []
      const { link } = reading(time => { order.push([time, resetPending()]) })
      scheduleReset()
      expect(resetPending(), 'the control: a push left its reset').toBe(true)
      link.seek(420)
      expect(order).toEqual([[420, false]])
      expect(pending.size).toBe(0)
    })
  })

  // Mutation: take the seek's own move for the viewer's, and a chapter opened at its kept place is read with no act.
  test("the reader's own moves, and the move a seek makes, are neither the viewer's act nor a jump", async () => {
    const { link, clock, open, scrolled, told } = reading()
    await open()
    link.place({ progress: 0.3, moved: 0 })
    link.seek(420)
    scrolled(0.42, 12 * SCREEN)
    clock.advance(SETTLED_MS * 5)
    expect(told(), 'no report, and still paused').toEqual([{ paused: true, time: 0 }])
    expect(link.ended?.()).toBe(false)
    scrolled(0.425, 100)
    clock.advance(SETTLED_MS)
    expect(told().at(-1), 'the first scroll of the viewer\'s own plays, from the kept place').toEqual({ paused: false, time: 425 })
  })

  test('a seek to where the strip already is leaves the next move the viewer\'s', async () => {
    const { link, clock, open, scrolled, told } = reading()
    await open(0.42)
    link.seek(420)
    scrolled(0.43, 100)
    clock.advance(SETTLED_MS)
    expect(told().at(-1)).toEqual({ paused: false, time: 430 })
  })

  // the Reader's resize observer can tell the place the seek's scroll made before the scroll's own event, which then moved 0
  test('a seek\'s move told as the Reader\'s own leaves the next move the viewer\'s', async () => {
    const { link, clock, open, scrolled, told } = reading()
    await open()
    link.seek(420)
    link.place({ progress: 0.42, moved: 0 })
    scrolled(0.43, 100)
    clock.advance(SETTLED_MS)
    expect(told().at(-1)).toEqual({ paused: false, time: 430 })
  })

  test('is paused until the viewer\'s own first act: a scroll once it stops for 1 s, a key, a touch or a click at once', async () => {
    const first = reading()
    await first.open()
    first.clock.advance(IDLE_MS)
    expect(first.told(), 'opening alone reports nothing more, its idle clock running out included').toEqual([{ paused: true, time: 0 }])
    first.link.acted()
    expect(first.told().at(-1)).toEqual({ paused: false, time: 0 })
    first.link.acted()
    expect(first.told(), 'an act while playing reports nothing').toHaveLength(2)

    const second = reading()
    await second.open()
    second.scrolled(0.01, 100)
    second.clock.advance(SETTLED_MS / 2)
    second.scrolled(0.02, 100)
    second.clock.advance(SETTLED_MS - 1)
    expect(second.told(), 'the control: still scrolling').toHaveLength(1)
    second.clock.advance(1)
    expect(second.told().at(-1)).toEqual({ paused: false, time: 20 })
  })

  // Mutation: take every key and press for an act, and Alt+Tab, or the click that leaves, reads a chapter on one screen.
  test('a modifier key, a key held with Alt, Ctrl or Meta, and a press on a link are not the viewer\'s act; any other key or press is', async () => {
    const keys = reading()
    await keys.open(1)
    const held = { altKey: false, ctrlKey: false, metaKey: false }
    for (const key of [{ key: 'Alt', altKey: true }, { key: 'Shift' }, { key: 'w', metaKey: true }, { key: 'Tab', ctrlKey: true }]) keys.link.acted({ ...held, ...key })
    expect(keys.told()).toEqual([{ paused: true, time: 1000 }])
    keys.link.acted({ ...held, key: 'ArrowDown' })
    expect(keys.told().at(-1)).toEqual({ paused: false, time: 1000 })

    const presses = reading()
    await presses.open(1)
    const away = document.createElement('a')
    away.setAttribute('href', '/title/anilist:119257')
    presses.link.acted({ target: away.appendChild(document.createElement('span')) })
    expect(presses.told()).toEqual([{ paused: true, time: 1000 }])
    presses.link.acted({ target: document.createElement('img') })
    expect(presses.told().at(-1)).toEqual({ paused: false, time: 1000 })
  })

  // Mutation: a move of two screens or less is a jump, and a reader on a phone flicking fast never counts.
  test('after a jump, more than two screens in one move, it is paused until the viewer scrolls on once the jump stopped', async () => {
    const { link, clock, open, scrolled, told } = reading()
    await open()
    scrolled(0.1, 2 * SCREEN)
    clock.advance(SETTLED_MS)
    expect(told().at(-1), 'the control: two screens is reading').toEqual({ paused: false, time: 100 })
    scrolled(1, 2 * SCREEN + 1)
    scrolled(1, 40)
    clock.advance(SETTLED_MS)
    expect(told().at(-1), 'the jump with the tail of its own motion, at the place it left').toEqual({ paused: true, time: 100 })
    expect(link.ended?.(), 'its end on screen, paused').toBe(false)
    scrolled(0.99, -100)
    clock.advance(SETTLED_MS)
    expect(told().at(-1)).toEqual({ paused: false, time: 990 })
    scrolled(1, 100)
    clock.advance(SETTLED_MS)
    expect(told().at(-1)).toEqual({ paused: false, time: 1000 })
    expect(link.ended?.()).toBe(true)
  })

  // Mutation: let a jump's first move drop the scroll not stopped yet, and the place read to before a drag is never told.
  test('a scroll not stopped yet when a jump starts is reported first, as reading, then the jump at that place', async () => {
    const { clock, open, scrolled, told } = reading()
    await open()
    scrolled(0.3, 100)
    clock.advance(SETTLED_MS / 2)
    scrolled(0.9, 3 * SCREEN)
    expect(told().slice(1)).toEqual([{ paused: false, time: 300 }])
    clock.advance(SETTLED_MS)
    expect(told().slice(1)).toEqual([{ paused: false, time: 300 }, { paused: true, time: 300 }])
  })

  describe('End and Home', () => {
    const held = { altKey: false, ctrlKey: false, metaKey: false }
    // the eight frames of half a screen End or Home crosses a strip of five screens in, none of them a jump's alone
    const leap = ({ scrolled }: ReturnType<typeof reading>, from: number, to: number) => {
      for (let frame = 1; frame <= 8; frame++) scrolled(from + (to - from) * frame / 8, Math.sign(to - from) * SCREEN / 2)
    }

    // Mutation: drop the keys' mark, and End then Next on a short chapter counts it read.
    test('End or Home, with any modifier or none, and Meta with an up or down arrow make the scroll that follows a jump, whatever its frames', async () => {
      for (const [key, from, to] of [
        [{ key: 'End' }, 0.1, 1],
        [{ key: 'End', ctrlKey: true }, 0.1, 1],
        [{ key: 'Home' }, 0.9, 0],
        [{ key: 'Home', altKey: true }, 0.9, 0],
        [{ key: 'ArrowDown', metaKey: true }, 0.1, 1],
        [{ key: 'ArrowUp', metaKey: true }, 0.9, 0],
      ] as const) {
        const read = reading()
        await read.open(from)
        read.link.acted()
        read.link.acted({ ...held, ...key })
        leap(read, from, to)
        read.clock.advance(SETTLED_MS)
        expect(read.told().at(-1), JSON.stringify(key)).toEqual({ paused: true, time: from * 1000 })
      }
      for (const key of [undefined, 'PageDown', ' ', 'ArrowDown']) {
        const read = reading()
        await read.open(0.1)
        read.link.acted(key === undefined ? undefined : { ...held, key })
        leap(read, 0.1, 1)
        read.clock.advance(SETTLED_MS)
        expect(read.told().at(-1), `the control: ${key ?? 'no key'}, reading`).toEqual({ paused: false, time: 1000 })
      }
    })

    test('a key\'s mark lapses when no scroll starts within 1 s of it, as at the strip\'s end already, and goes with the link', async () => {
      const control = reading()
      await control.open(1)
      control.link.acted({ ...held, key: 'End' })
      control.clock.advance(SETTLED_MS - 1)
      control.scrolled(0.99, -100)
      control.clock.advance(SETTLED_MS)
      expect(control.told().at(-1), 'the control: a scroll within 1 s').toEqual({ paused: true, time: 1000 })

      const { link, clock, open, scrolled, told } = reading()
      await open(1)
      link.acted({ ...held, key: 'End' })
      clock.advance(SETTLED_MS)
      scrolled(0.99, -100)
      clock.advance(SETTLED_MS)
      expect(told().at(-1)).toEqual({ paused: false, time: 990 })

      link.acted({ ...held, key: 'Home' })
      link.dispose()
      expect(clock.pending()).toBe(0)
    })
  })

  test('is paused while the page is hidden, reported at once on hiding, and plays again on the viewer\'s next scroll', async () => {
    const { link, clock, open, scrolled, told } = reading()
    await open()
    scrolled(0.3, 100)
    link.hidden(true)
    expect(told().slice(1), 'the scroll not stopped yet is reported first, as reading, then the hiding').toEqual([{ paused: false, time: 300 }, { paused: true, time: 300 }])
    link.hidden(true)
    clock.advance(SETTLED_MS)
    expect(told(), 'once each, the scroll\'s own wait gone').toHaveLength(3)
    link.hidden(false)
    expect(told(), 'showing the page reports nothing').toHaveLength(3)
    scrolled(0.31, 100)
    clock.advance(SETTLED_MS)
    expect(told().at(-1)).toEqual({ paused: false, time: 310 })
  })

  test('is paused after 2 minutes with no act, reported then, and plays again on the viewer\'s next scroll', async () => {
    const { clock, open, scrolled, told } = reading()
    await open()
    scrolled(0.3, 100)
    clock.advance(SETTLED_MS)
    clock.advance(IDLE_MS - SETTLED_MS - 1)
    expect(told().at(-1), 'the control: a minute and 59 s after the scroll').toEqual({ paused: false, time: 300 })
    clock.advance(1)
    expect(told().at(-1)).toEqual({ paused: true, time: 300 })
    scrolled(0.31, 100)
    clock.advance(SETTLED_MS)
    expect(told().at(-1)).toEqual({ paused: false, time: 310 })
  })

  test('reports on Next, which is an act; after a jump, still paused', async () => {
    const fits = reading()
    await fits.open(1)
    fits.clock.advance(IDLE_MS)
    fits.link.next()
    expect(fits.told().at(-1), 'a chapter that fits on one screen, read for over 2 minutes').toEqual({ paused: false, time: 1000 })

    const jumped = reading()
    await jumped.open()
    jumped.scrolled(1, 30 * SCREEN)
    jumped.link.next()
    expect(jumped.told().at(-1)).toEqual({ paused: true, time: 0 })
    jumped.clock.advance(SETTLED_MS)
    expect(jumped.told(), 'the scroll\'s own report dropped').toHaveLength(2)
  })

  // Mutation: open every link as a fresh one, and Back to a chapter's end, then a tap or Next there, counts it read.
  test('opened away from its top, as on Back to its end, an act or Next counts nothing until the viewer scrolls on, the place it opened at told', async () => {
    const control = reading()
    await control.open(1)
    control.link.acted()
    expect(control.told().at(-1), 'the control: opened at its top, a tap reads').toEqual({ paused: false, time: 1000 })

    const { link, clock, open, scrolled, told } = reading(undefined, true)
    await open(1)
    link.acted()
    link.acted({ altKey: false, ctrlKey: false, metaKey: false, key: 'Tab' })
    link.next()
    clock.advance(IDLE_MS)
    expect(told(), 'opened, a tap, a key and Next').toEqual([{ paused: true, time: 1000 }, { paused: true, time: 1000 }])
    expect(link.ended?.()).toBe(false)
    expect(link.scrolled(), 'no scroll of the viewer\'s').toBeUndefined()
    scrolled(0.99, -100)
    clock.advance(SETTLED_MS)
    expect(told().at(-1), 'the viewer\'s scroll on from there').toEqual({ paused: false, time: 990 })
  })

  test('reports nothing once disposed, and leaves no timer behind', async () => {
    const { link, clock, open, scrolled, told } = reading()
    await open()
    scrolled(0.3, 100)
    expect(clock.pending(), 'the control: the scroll\'s and the idle clock\'s').toBe(2)
    link.dispose()
    expect(clock.pending()).toBe(0)
    expect(told(), 'the scroll not stopped yet, reported as it goes').toEqual([{ paused: true, time: 0 }, { paused: false, time: 300 }])
    scrolled(0.4, 100)
    link.acted()
    link.hidden(true)
    link.dispose()
    clock.advance(IDLE_MS)
    expect(told()).toHaveLength(2)
    expect(clock.pending()).toBe(0)
  })
})

describe("today's useResume, on the reader's link and key", () => {
  const stored = new Map<string, string>()
  const hosts: HTMLElement[] = []
  beforeEach(() => {
    stored.clear()
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => { stored.set(key, value) },
    })
  })
  afterEach(() => {
    while (hosts.length) unmount(hosts.pop()!)
    vi.unstubAllGlobals()
  })
  const CHAPTER = 'webtoon:en.2154-315'
  const keep = (time: number) => stored.set(READER_POSITIONS_KEY, JSON.stringify([[CHAPTER, time, 1000, 1]]))
  const kept = () => JSON.parse(stored.get(READER_POSITIONS_KEY) ?? 'null')

  const opened = async (progress: number) => {
    const scroll = vi.fn<(time: number) => void>()
    const read = reading(scroll)
    read.link.place({ progress, moved: 0 })
    const Page = () => { useResume(read.link, CHAPTER, [CHAPTER], false, undefined, READER_POSITIONS_KEY); return null }
    hosts.push(mount(<Page/>))
    await act(async () => { await Promise.resolve() })
    return { ...read, scroll }
  }

  test('restores a kept place: one seek, inside the first report, and the move it makes is kept as the place', async () => {
    keep(420)
    stored.set(WATCH_POSITIONS_KEY, JSON.stringify([[CHAPTER, 600, 1000, 2]]))
    const { link, clock, scroll, scrolled } = await opened(0)
    expect(scroll.mock.calls).toEqual([[420]])
    scrolled(0.42, 30 * SCREEN)
    await act(() => { link.hidden(true) })
    expect(kept()).toEqual([[CHAPTER, 420, 1000, expect.any(Number)]])
    await act(() => { link.hidden(false) })
    scrolled(0.5, 100)
    await act(() => { clock.advance(SETTLED_MS) })
    expect(scroll.mock.calls, 'once per link').toEqual([[420]])
    expect(kept()).toEqual([[CHAPTER, 500, 1000, expect.any(Number)]])
    expect(JSON.parse(stored.get(WATCH_POSITIONS_KEY)!), "the episodes' points as they were").toEqual([[CHAPTER, 600, 1000, 2]])
  })

  // Mutation: report where a jump went, and a look at a chapter's end puts a finished mark over its kept place.
  test('a jump keeps the place it left, the page hidden or the chapter left after it, until the viewer scrolls on from it', async () => {
    // a chapter resumed at its kept 400, then a jump to 950
    const jumped = async () => {
      keep(400)
      const read = await opened(0)
      read.scrolled(0.4, 12 * SCREEN)
      read.scrolled(0.95, 20 * SCREEN)
      return read
    }
    const hidden = await jumped()
    await act(() => { hidden.link.hidden(true) })
    expect(kept(), 'hidden').toEqual([[CHAPTER, 400, 1000, expect.any(Number)]])

    const left = await jumped()
    await act(() => { left.clock.advance(SETTLED_MS) })
    unmount(hosts.pop()!)
    left.link.dispose()
    expect(kept(), 'left').toEqual([[CHAPTER, 400, 1000, expect.any(Number)]])

    const on = await jumped()
    await act(() => { on.clock.advance(SETTLED_MS) })
    on.scrolled(0.96, 100)
    await act(() => { on.clock.advance(SETTLED_MS) })
    expect(on.told().at(-1)).toEqual({ paused: false, time: 960 })
    expect(kept(), 'scrolled on').toEqual([[CHAPTER, expect.any(Number)]])
  })

  test('does not restore when the first report is already 30 thousandths in, as on Back to where the chapter was left', async () => {
    keep(420)
    const control = await opened(0.029)
    expect(control.scroll.mock.calls, 'the control: 29 thousandths in').toEqual([[420]])
    keep(420)
    const { scroll } = await opened(0.03)
    expect(scroll).not.toHaveBeenCalled()
  })
})
