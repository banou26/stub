// FIRST: ../components/dom installs the document a press's target is made in.
import '../components/dom'

// The card friends see while a chapter is read in stub's reader: its rules on the reader's link, on a clock moved by hand.
import { describe, expect, test } from 'vite-plus/test'

import type { PlaybackState } from '../../../src/party/protocol'

import { readingCard } from '../../../src/router/read/live-activity'
import { IDLE_MS, SETTLED_MS } from '../../../src/router/read/progress'
import { reading, SCREEN } from './reading-link'

const key = (key: string) => ({ key, altKey: false, ctrlKey: false, metaKey: false })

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
