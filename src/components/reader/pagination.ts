// The rules of the reader's pages, with no imports but types and the strip's own rules, so each is tested alone: where a
// page starts and ends in each way of turning pages, the turns kept for turning back, where a gap between panels lies
// in a page's last third, and what a key or a click turns.

import type { PageMode } from '../../utils/reader-view'

import { atOf, placeOf, TAKEN } from './strip'

/**
 * How far a page turn goes down the strip where no gap ends the page, in screens: the next page shows again the last 12
 * percent of the one before.
 */
export const STEP = 0.88

/** Where a page's last third starts, as a share of the page from its top: the part searched for a gap. */
export const GAP_FROM = 2 / 3

// a pixel's rounding, which a scroll of the window makes, is no other place
const EDGE = 0.5

/**
 * What of a page the bars hide while they show, at its top and at its bottom, in pixels. None where they are gone, and
 * beside the sidebar, where a page starts under stub's header.
 */
export type Room = readonly [top: number, bottom: number]

const NONE: Room = [0, 0]

/**
 * Where the page after the one starting `at` starts, down the strip laid out at `edges` (`edgesOf`, or `boxesOf` for
 * "Pages, one picture each") with a page `screen` tall: the next picture's box in `image`; at `cut` where the page ends
 * at a gap; else STEP screens further, but never past the strip's last screen, so the last page ends at the strip's end,
 * over the bottom bar where it shows. And never under the last row in sight with the bars as they show `now`, less the
 * room the top bar takes `after` the turn, so no row is only ever under them. Undefined on the last page, the one showing
 * the strip's end: the chapter's end comes after it.
 */
export const nextStart = (edges: readonly number[], at: number, screen: number, mode: PageMode, cut?: number, now: Room = NONE, after: Room = NONE): number | undefined => {
  const length = edges.at(-1)!
  if (mode === 'image') return at + screen >= length - EDGE ? undefined : edges.find(edge => edge > at + EDGE)
  const seen = at + screen - now[1]
  if (seen >= length - EDGE) return undefined
  const start = mode === 'gaps' && cut !== undefined && cut > at + EDGE
    ? Math.min(cut, seen) - after[0]
    : Math.min(Math.min(at + screen * STEP, seen) - after[0], length - screen + after[1])
  return start > at + EDGE ? start : undefined
}

/**
 * Where the last page starts: the last picture's box in `image`, else where the strip's end shows over the bottom bar as
 * it shows `now`, or `first` for a strip a page holds. `first` is where the first page starts, the window's top: above
 * the strip's top by the room over it.
 */
export const lastStart = (edges: readonly number[], screen: number, mode: PageMode, first: number, now: Room = NONE): number =>
  mode === 'image' ? edges.at(-2)! : Math.max(first, edges.at(-1)! - screen + now[1])

/**
 * Where a turn back from the page starting `at` goes where no turn forward came to it: the last page from the chapter's
 * end, the picture's box before in `image`, else STEP screens back, but never so far that its last row in sight, with
 * the bars as they show `now`, is over the first in sight here; never above `first`. Undefined on the first page.
 */
export const previousStart = (edges: readonly number[], at: number, screen: number, mode: PageMode, first: number, now: Room = NONE): number | undefined => {
  if (at <= first + EDGE) return undefined
  if (at >= edges.at(-1)! - EDGE) return lastStart(edges, screen, mode, first, now)
  if (mode === 'image') return edges.findLast(edge => edge < at - EDGE) ?? first
  return Math.max(first, at - Math.min(screen * STEP, screen - now[0] - now[1]))
}

/**
 * Where the page starting `at`, `screen` tall, looks for a gap, from and to: its last third, over the room the bottom bar
 * takes as the bars show `now`, so a page never ends under it; and no higher than `floor`, the first row in sight on the
 * page a turn back came from, so this page never ends above that one.
 */
export const gapBand = (at: number, screen: number, now: Room = NONE, floor = -Infinity): readonly [number, number] =>
  [Math.max(at + screen * GAP_FROM, floor), at + screen - now[1]]

/**
 * A place down the strip as the turns keep it, which a picture's height learned above it does not move: a place by
 * picture (`placeOf`) on the strip, the pixels themselves above its top, where nothing is drawn.
 */
export const markOf = (edges: readonly number[], at: number): number => at <= 0 ? at : placeOf(edges, at, 0)

/** Where a place `markOf` gave is down the strip laid out at `edges`. */
export const atMark = (edges: readonly number[], mark: number): number => mark <= 0 ? mark : atOf(edges, mark, 0)

/**
 * The pages turned in one visit to a strip, so a turn lands on the page a turn the other way came from, whatever start
 * the rules would give there now: the last page, which ends at the strip's end, a page that ended at a gap, and a page
 * kept by picture while the heights of the pictures above it were learned. Places are `markOf`'s. A turn from anywhere
 * a turn did not bring the reader, a page sought, a jump, a resize, forgets them all, as does `clear`.
 */
export const createTurns = () => {
  let behind: number[] = []
  let ahead: number[] = []
  let to: number | undefined
  const same = (edges: readonly number[], one: number, other: number) => Math.abs(atMark(edges, one) - atMark(edges, other)) <= 1
  const kept = (edges: readonly number[], start: number) => {
    if (to !== undefined && same(edges, to, start)) return true
    behind = []
    ahead = []
    to = undefined
    return false
  }
  return {
    /** Where a turn forward from the page at `start` lands: the page a turn back left, else `next`. */
    forward: (edges: readonly number[], start: number, next: number): number => {
      const known = kept(edges, start) ? ahead.pop() : undefined
      if (known === undefined) ahead = []
      behind.push(start)
      return to = known ?? next
    },
    /**
     * Where a turn back from the page at `start` lands: the page a turn forward left, else `previous`, or undefined
     * where it is none, before the first page. Never above `lowest`, the highest start whose last row in sight reaches
     * the first in sight at `start`: a page a turn forward made with the bars gone starts too high for that once they
     * show.
     */
    back: (edges: readonly number[], start: number, previous?: number, lowest = -Infinity): number | undefined => {
      const known = kept(edges, start) ? behind.pop() : undefined
      if (known === undefined && previous === undefined) return undefined
      ahead.push(start)
      return to = Math.max(known ?? previous!, lowest)
    },
    clear: () => {
      behind = []
      ahead = []
      to = undefined
    },
  }
}

// a pixel near white or near black in each channel, as a gutter's white and its black are drawn, JPEG's noise included
const LIGHT = 235
const DARK = 24

/**
 * Where a page can end between two panels, in the pixels of its last third, `data` (RGBA, `width` by `height`, as
 * `getImageData` gives them): the middle row of the lowest band of at least `minimum` rows each near white, or each near
 * black, across the whole width, as a gutter between panels runs. A row with anything drawn in it, a line of a speech
 * bubble's text, an edge of a bubble whose white does not cross the picture, a sky's colour, breaks a band, and a band
 * under `minimum` rows, as the room between two lines of text, is none. Undefined where there is none, and where the
 * whole of it is blank, which tells nothing of where a panel ends.
 */
export const findGap = (data: Uint8ClampedArray, width: number, height: number, minimum: number): number | undefined => {
  const toneOf = (row: number) => {
    let light = true
    let dark = true
    for (let index = row * width * 4, end = index + width * 4; index < end && (light || dark); index += 4) {
      const low = Math.min(data[index]!, data[index + 1]!, data[index + 2]!)
      const high = Math.max(data[index]!, data[index + 1]!, data[index + 2]!)
      light &&= low >= LIGHT
      dark &&= high <= DARK
    }
    return light ? 1 : dark ? -1 : 0
  }
  let found: number | undefined
  let drawn = false
  for (let row = 0; row < height;) {
    const tone = toneOf(row)
    const start = row++
    if (!tone) {
      drawn = true
      continue
    }
    while (row < height && toneOf(row) === tone) row++
    if (row - start >= minimum) found = start + Math.floor((row - start) / 2)
  }
  return drawn ? found : undefined
}

/** What a page turn does: the page after, the one before, the first or the last. */
export type Turn = 'next' | 'previous' | 'first' | 'last'

// each key's turn, left to right and right to left, so an arrow points the way the chevrons do
const KEYS: Partial<Record<string, readonly [Turn, Turn]>> = {
  ArrowRight: ['next', 'previous'],
  ArrowLeft: ['previous', 'next'],
  PageDown: ['next', 'next'],
  PageUp: ['previous', 'previous'],
  Home: ['first', 'first'],
  End: ['last', 'last'],
}

// what Space presses, rather than turning a page
const PRESSED = 'button, summary, [role="button"]'

/**
 * The page a key turns: the right arrow, Page Down and Space the next, the left arrow, Page Up and Shift with Space the
 * one before, the arrows swapped on a page read right to left (`rtl`); Home and End the first and the last. None with
 * Alt, Ctrl or Meta held, Shift with any other key, a key held down, one handled already, one pressed where the focus is
 * on what the strip's arrows leave alone (`stepOf`), nor Space on a button.
 */
export const turnOf = (
  event: Pick<KeyboardEvent, 'key' | 'altKey' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'repeat' | 'defaultPrevented' | 'target'>,
  rtl: boolean,
): Turn | undefined => {
  const target = event.target as Element | null
  if (event.altKey || event.ctrlKey || event.metaKey || event.repeat || event.defaultPrevented || target?.closest?.(TAKEN)) return
  if (event.key === ' ') return target?.closest?.(PRESSED) ? undefined : event.shiftKey ? 'previous' : 'next'
  return event.shiftKey ? undefined : KEYS[event.key]?.[rtl ? 1 : 0]
}

/**
 * The page a click or a tap at `x` turns in a window `width` wide: the third at the end side, the right or the left on a
 * page read right to left (`rtl`), the next; the third at the start side the one before; the middle none, which shows or
 * hides the bars.
 */
export const sideOf = (x: number, width: number, rtl: boolean): 'next' | 'previous' | 'middle' =>
  x < width / 3 ? (rtl ? 'next' : 'previous') : x >= width * 2 / 3 ? (rtl ? 'previous' : 'next') : 'middle'
