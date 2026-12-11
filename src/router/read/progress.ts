import type { Place } from '../../components/reader'
import type { ProgressLink } from '../../party/bridge'
import type { PlaybackState } from '../../party/protocol'

import { cancelReset } from '../scroll-reset'

/** A chapter's length in a report: its `time` is where the viewer is by picture (`placeOf`), in thousandths. */
const LENGTH = 1000

/** How long a scroll of the viewer's has to have stopped before it is reported. */
export const SETTLED_MS = 1_000

/** How long with no act of the viewer's before reading counts as paused. */
export const IDLE_MS = 120_000

const JUMP_SCREENS = 2

/** Runs `run` in `ms`, and returns what cancels it. */
export type Wait = (run: () => void, ms: number) => () => void

/** `Wait` on the page's own timers. */
export const later: Wait = (run, ms) => {
  const timer = setTimeout(run, ms)
  return () => clearTimeout(timer)
}

/** A keydown or a pointerdown, as `acted` reads it. */
type Act = Pick<KeyboardEvent, 'key' | 'altKey' | 'ctrlKey' | 'metaKey'> | Pick<PointerEvent, 'target'>

const MODIFIERS = ['Alt', 'AltGraph', 'CapsLock', 'Control', 'Meta', 'Shift']

const actsIn = (event: Act) => 'key' in event
  ? !event.altKey && !event.ctrlKey && !event.metaKey && !MODIFIERS.includes(event.key)
  : !(event.target instanceof Element && event.target.closest('a[href]'))

// the keys that take the window to an end of the strip, the Mac's Cmd with an arrow among them: measured in Chromium,
// they move it in 9 to 16 frames whatever the distance, so on a strip under about ten screens no frame passes two
const leaps = (event: Act) =>
  'key' in event && (['End', 'Home'].includes(event.key) || (event.metaKey && ['ArrowDown', 'ArrowUp'].includes(event.key)))

/**
 * A chapter in stub's reader as the watch page's rules read a player (`ProgressLink`), so `usePlayed` counts it and
 * `useResume` keeps and restores its place, with its place by picture as the time, in thousandths over a length of 1000.
 * Fed by the reading page: `place` with each of the Reader's `onPlace`, `acted` with each keydown and pointerdown,
 * `hidden` when the page is hidden or shown, `next` on Next, and `dispose` when the chapter is left. A modifier key, a
 * key held with Alt, Ctrl or Meta (the browser's shortcuts, as Alt+Tab or Cmd+W) and a press on a link (which leaves
 * the chapter) are not the viewer acting in it; `acted` with no event is. End or Home, with any modifier or none, and
 * an up or down arrow held with Meta, make the viewer's scroll that starts within SETTLED_MS after them a jump.
 */
export type ReadingLink = ProgressLink & {
  place: (place: Pick<Place, 'progress' | 'moved'>) => void
  acted: (event?: Act) => void
  hidden: (hidden: boolean) => void
  next: () => void
  dispose: () => void
  /**
   * When the viewer last scrolled the strip, a jump included, on the link's clock (`now`), and undefined before their
   * first scroll in this chapter: the reader's own moves and a seek's are not theirs.
   */
  scrolled: () => number | undefined
}

/**
 * The link of one chapter, made once its strip is laid out. It reports at once to a new listener, then once a scroll of
 * the viewer's has stopped for SETTLED_MS, on Next, on hiding the page, on an `acted` that ends a pause (so a chapter
 * that fits on one screen counts once the viewer acts in it) and on going idle while not paused. A scroll not stopped
 * yet when a jump starts, the page is hidden or the link disposed is reported first, as it would be once stopped, so a
 * chapter read to its end and left at once, or with End, counts: on `dispose`, to the listeners it has at that moment,
 * then it drops them. A report is paused until the viewer's own first act in this chapter (a scroll, `acted` or Next);
 * after a jump, the scroll End or Home starts or one move of more than two screens as a scroll bar drag makes, through
 * the whole of its motion and until the viewer scrolls again once it has stopped, each report meanwhile at the place
 * the jump left rather than where it went; while the page is hidden; and after IDLE_MS with no act. A link `landed`
 * opens as a jump that has landed, so on Back to a chapter's end an act or Next counts nothing until the viewer scrolls
 * on, each report at the strip's own place until their first act. It is ended with
 * the strip's end on screen and not paused. A place with `moved` 0 is the reader's own, neither reading nor a jump, and so is the first place
 * after a `seek` that moves the strip, which drops a pending scroll reset (src/router/scroll-reset.ts) and then calls
 * `scroll`. `screen` is the window's height; `now` and `wait` are the clock and the timers, for a test to drive.
 */
export const createReadingLink = ({ scroll, landed = false, screen = () => innerHeight, now = Date.now, wait: after = later }: {
  /** Puts the strip at `time` thousandths at once, before the Reader tells its next place. */
  scroll: (time: number) => void
  /** The strip opens away from its top, where the page put it: Back, another language, the strip drawn again. */
  landed?: boolean
  screen?: () => number
  now?: () => number
  wait?: Wait
}): ReadingLink => {
  const listeners = new Set<(state: PlaybackState) => void>()
  let time = 0
  let held = 0
  let acted = false
  let away = false
  let idle = false
  // a jump is `moving` until its scroll stops, then `landed` until the viewer scrolls on from there
  let jump: 'none' | 'moving' | 'landed' = landed ? 'landed' : 'none'
  let own = false
  let live = true
  let scrolled: number | undefined
  // set while a scroll of the viewer's has not stopped for SETTLED_MS, and cancels the wait for it
  let unsettle: (() => void) | undefined
  // set while a key that leaps marks the scroll that follows it as a jump, and cancels that mark
  let unleap: (() => void) | undefined
  let unidle = () => {}

  const paused = () => !acted || jump !== 'none' || away || idle
  const stateOf = (): PlaybackState => ({ paused: paused(), time: jump === 'none' ? time : held, rate: 1, at: now() })
  const report = () => { const state = stateOf(); for (const listener of listeners) listener(state) }
  const idleFromNow = () => {
    unidle()
    if (!live) return
    unidle = after(() => {
      const was = paused()
      idle = true
      if (!was) report()
    }, IDLE_MS)
  }
  const act = () => {
    acted = true
    idle = false
    idleFromNow()
  }
  const settled = () => {
    unsettle = undefined
    report()
    if (jump === 'moving') jump = 'landed'
  }
  // a scroll that has not stopped yet, reported now as it would be once stopped
  const settle = () => {
    unsettle?.()
    if (unsettle) settled()
  }
  idleFromNow()

  return {
    onReport: listener => {
      listeners.add(listener)
      queueMicrotask(() => { if (listeners.has(listener)) listener(stateOf()) })
      return () => { listeners.delete(listener) }
    },
    duration: () => LENGTH,
    ended: () => !paused() && time >= LENGTH,
    seek: target => {
      cancelReset()
      own ||= target !== time
      scroll(target)
    },
    place: ({ progress, moved }) => {
      const to = Math.round(progress * LENGTH)
      if (own || !moved) {
        own = false
        time = to
        if (!acted) held = to
        return
      }
      if (unleap || Math.abs(moved) > JUMP_SCREENS * screen()) {
        if (jump === 'none') {
          settle()
          held = time
        }
        unleap?.()
        unleap = undefined
        jump = 'moving'
      } else if (jump === 'landed') jump = 'none'
      time = to
      scrolled = now()
      act()
      unsettle?.()
      unsettle = live ? after(settled, SETTLED_MS) : undefined
    },
    acted: event => {
      if (event && leaps(event) && live) {
        unleap?.()
        unleap = after(() => { unleap = undefined }, SETTLED_MS)
      }
      if (event && !actsIn(event)) return
      const was = paused()
      act()
      if (was && !paused()) report()
    },
    hidden: hidden => {
      if (hidden === away) return
      if (hidden) settle()
      away = hidden
      if (away) report()
    },
    next: () => {
      act()
      unsettle?.()
      unsettle = undefined
      report()
    },
    dispose: () => {
      settle()
      live = false
      unleap?.()
      unidle()
      listeners.clear()
    },
    scrolled: () => scrolled,
  }
}
