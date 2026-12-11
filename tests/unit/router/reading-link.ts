// The reader's link (src/router/read/progress.ts) on a clock moved by hand, for the tests of what reading reports.
import type { PlaybackState } from '../../../src/party/protocol'
import type { Wait } from '../../../src/router/read/progress'

import { createReadingLink } from '../../../src/router/read/progress'

/** The window's height the links below lay their strips out on, in px. */
export const SCREEN = 800

/** A clock and its timers, moved on by `advance` alone. */
export const handClock = () => {
  let at = 0
  let made = 0
  const timers = new Map<number, { due: number, run: () => void }>()
  const wait: Wait = (run, ms) => {
    const id = made++
    timers.set(id, { due: at + ms, run })
    return () => { timers.delete(id) }
  }
  const advance = (ms: number) => {
    const until = at + ms
    for (;;) {
      const [id, timer] = [...timers].filter(([, { due }]) => due <= until).sort(([, a], [, b]) => a.due - b.due)[0] ?? []
      if (id === undefined || !timer) break
      timers.delete(id)
      at = timer.due
      timer.run()
    }
    at = until
  }
  return { now: () => at, wait, advance, pending: () => timers.size }
}

/**
 * A chapter's link, opened `landed` away from its top or not, the reports it made to a listener of its own, and the
 * viewer's scrolls as the Reader tells them.
 */
export const reading = (scroll: (time: number) => void = () => {}, landed = false) => {
  const clock = handClock()
  const link = createReadingLink({ scroll, landed, screen: () => SCREEN, now: clock.now, wait: clock.wait })
  const heard: PlaybackState[] = []
  link.onReport(state => { heard.push(state) })
  return {
    link,
    clock,
    /** The Reader's own first place, and the report a new listener gets. */
    open: async (progress = 0) => {
      link.place({ progress, moved: 0 })
      await Promise.resolve()
    },
    /** The viewer scrolling the window by `moved` px, to `progress`, the place by picture. */
    scrolled: (progress: number, moved: number) => link.place({ progress, moved }),
    told: () => heard.map(({ paused, time }) => ({ paused, time })),
  }
}
