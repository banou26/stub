// The rules of stub's reader, its strip's geometry, its retries and its keys, with no imports but a type, so each is
// tested alone.

import type { ChapterPicture } from '../../sources/reading/pages'
import type { ReaderWidth } from '../../utils/reader-view'

/**
 * How often a failed read is asked again by itself before its failure shows, and how long it waits before each new try,
 * in milliseconds: a chapter's page afresh (`readChapter`'s `retry`, which no cache answers), a picture by loading it
 * again. It is the one schedule: the worker reads a chapter's page once a try, with no backoff of its own.
 */
export const RETRIES = {
  chapter: [1_000, 3_000, 6_000],
  picture: [1_000, 2_000, 4_000],
} as const

/** How many screens of the strip above the screen and below it keep their pictures on the page. */
const ABOVE = 1
const BELOW = 3

/**
 * The width a chapter is drawn at where the screen has room: the picture width covering the most of its length at one
 * width, so a notice of another width before a chapter's own pictures never sets it. Every picture is drawn at it.
 */
export const columnWidth = (pictures: readonly ChapterPicture[]): number => {
  const covered = new Map<number, number>()
  for (const { width, height } of pictures) covered.set(width, (covered.get(width) ?? 0) + height / width)
  return [...covered].reduce((best, entry) => entry[1] > best[1] ? entry : best, [0, 0])[0]
}

/** The widest window drawn with a phone's layout, as the reader's CSS has it. */
export const PHONE = 768

const WIDTHS: Record<ReaderWidth, (chapter: number, window: number) => number> = {
  narrow: chapter => Math.round(chapter * 3 / 4),
  chapter: chapter => chapter,
  full: (_, window) => window,
}

/**
 * How wide the strip is drawn at the width `step` in a window `window` wide, for a chapter `chapter` wide (`columnWidth`):
 * narrow is three quarters of the chapter's own width, so a picture shows more of its height on a laptop's screen, and
 * full is the window's. On a phone the strip is the window's width whatever the step.
 */
export const stripWidth = (step: ReaderWidth, chapter: number, window: number): number =>
  window > PHONE ? WIDTHS[step](chapter, window) : window

/** The room the reader's sidebar takes beside the strip, in rem: its own 21, and 2.4 to the strip and to the window's edge. */
export const SIDEBAR = 25.8

/**
 * The window height the reader's sidebar needs, in rem: stub's header (7), 2.4 over and under its column, and the whole
 * column at its tallest, 58.2: 56.1 measured with a title of three lines, both chapters' steps, every control and Read on
 * {name}, and a fourth line of title. Reading takes no row of its own: its icon sits beside Width.
 */
const SIDEBAR_HEIGHT = 70

/**
 * Whether the reader's sidebar fits a window `width` by `height`, at `rem` px a rem, beside a strip `strip` wide centred
 * in it: never on a phone, nor beside a strip as wide as the window, nor in a window too short for its whole column.
 */
export const sidebarFits = (width: number, height: number, strip: number, rem: number): boolean =>
  width > PHONE && (width - strip) / 2 >= SIDEBAR * rem && height >= SIDEBAR_HEIGHT * rem

/**
 * Whether `pictures` and `others` are the same pictures for the strip: as many, each of the same width and height, so
 * one list's addresses take the other's place with nothing moved, whatever the addresses.
 */
export const sameSizes = (pictures: readonly ChapterPicture[], others: readonly ChapterPicture[]): boolean =>
  pictures.length === others.length && pictures.every(({ width, height }, index) => others[index]!.width === width && others[index]!.height === height)

/** Where each picture starts down a strip `width` wide, every picture at that width, then where the last one ends. */
export const edgesOf = (pictures: readonly ChapterPicture[], width: number, heights?: ReadonlyMap<number, number>): number[] => {
  let top = 0
  return [...pictures.map(({ width: own, height }, index) => {
    const at = top
    top += width * (heights?.get(index) ?? height) / own
    return at
  }), top]
}

/**
 * The first and last pictures kept on the page, those whose boxes lie within ABOVE screens over the screen or BELOW under
 * it, when the screen, `screen` tall, starts `at` down the strip laid out at `edges` (`edgesOf`). The first is past the
 * last when none is.
 */
export const near = (edges: readonly number[], at: number, screen: number): readonly [number, number] => {
  const [from, to] = [at - ABOVE * screen, at + (1 + BELOW) * screen]
  const after = edges.findIndex(edge => edge > from)
  const end = edges.findIndex(edge => edge >= to)
  return [after < 0 ? edges.length - 1 : Math.max(0, after - 1), Math.min(end < 0 ? edges.length - 1 : end - 1, edges.length - 2)]
}

/**
 * Where the reader is, by picture, when the screen, `screen` tall, starts `at` down the strip laid out at `edges`
 * (`edgesOf`): the picture at the screen's top and how far into it, over the chapter's picture count, so a place names
 * the same picture and share at any width and whatever the heights of the pictures above it. 0 with the strip's top at
 * the screen's top or under it, 1 with its end at the screen's bottom or over it, and 1 for a strip the screen holds. It
 * never goes down as `at` goes down the strip.
 */
export const placeOf = (edges: readonly number[], at: number, screen: number): number => {
  const length = edges.at(-1)!
  if (length <= screen || at >= length - screen) return 1
  if (at <= 0) return 0
  const index = edges.findIndex(edge => edge > at) - 1
  return (index + (at - edges[index]!) / (edges[index + 1]! - edges[index]!)) / (edges.length - 1)
}

/**
 * How far down the strip laid out at `edges` the screen, `screen` tall, starts at `place` (`placeOf`): at the top of the
 * picture it names and as far into it, so `placeOf` reads `place` there again, but past the strip's last screen, where
 * it reads 1. For 1 the strip's end is at the screen's bottom, and a strip the screen holds is at its top.
 */
export const atOf = (edges: readonly number[], place: number, screen: number): number => {
  const length = edges.at(-1)!
  if (place >= 1 || length <= screen) return Math.max(0, length - screen)
  const count = edges.length - 1
  const index = Math.floor(place * count)
  return edges[index]! + (place * count - index) * (edges[index + 1]! - edges[index]!)
}

/** The same picture and fraction at the top after learning a height. A zero-height screen keeps
 * the last visible picture distinct from the end. Above and below the strip, hold the gap in pixels. */
export const holdAt = (before: readonly number[], after: readonly number[], at: number): number => {
  if (at <= 0) return at
  if (at >= before.at(-1)!) return after.at(-1)! + (at - before.at(-1)!)
  return atOf(after, placeOf(before, at, 0), 0)
}

/**
 * Where each picture's box starts down the strip in "Pages, one picture each", where every picture is a box `page` tall,
 * the picture whole inside it, then where the last one ends.
 */
export const boxesOf = (count: number, page: number): number[] => Array.from({ length: count + 1 }, (_, index) => index * page)

/**
 * The box of `count` (`boxesOf`) a place kept in thousandths names, rounded as the reading link keeps it (`time`): the
 * last whose own start, so kept, is not past it. A start can round down, 7 of 30 to 233, so a box reopens on itself and
 * not on the one before.
 */
export const boxOf = (time: number, count: number): number => Math.max(0, Math.min(count - 1, Math.floor((time + 0.5) / 1000 * count - 1e-9)))

/**
 * The strip as laid out now. Each height is kept at its picture's listed width. While any box on or
 * below the screen is still a stand-in, its end can move down. Report the picture and fraction then,
 * even on a screen that looks like the last, so a taller picture never takes a finished chapter back.
 * With `page`, every picture is a box that tall (`boxesOf`), whatever its own height.
 */
export const stripLayout = (pictures: readonly ChapterPicture[], width: number, heights: ReadonlyMap<number, number>, page?: number) => {
  if (page !== undefined) {
    const edges = boxesOf(pictures.length, page)
    return { edges, progress: (at: number, screen: number) => placeOf(edges, at, screen) }
  }
  const edges = edgesOf(pictures, width, heights)
  const last = pictures.findLastIndex((picture, index) => picture.exact === false && !heights.has(index))
  const progress = (at: number, screen: number) => last >= 0 && at < edges[last + 1]!
    ? Math.min(0.999, placeOf(edges, at, 0))
    : placeOf(edges, at, screen)
  return { edges, progress }
}

// each arrow's chapter, left to right and right to left, so the arrow points where the chevron does
const ARROWS: Partial<Record<string, readonly ['previous' | 'next', 'previous' | 'next']>> = {
  ArrowLeft: ['previous', 'next'],
  ArrowRight: ['next', 'previous'],
}

/**
 * What the reader keeps its keys away from: a field, a select, a menu, a panel, a discussion and the bar's search with its buttons,
 * whose query a chapter opened by an arrow would drop.
 */
export const TAKEN = 'input, select, textarea, [contenteditable], [role="menu"], [role="dialog"], [role="search"], [data-discussion]'

/**
 * The chapter a key opens: the left and right arrows the previous and the next, swapped on a page read right to left
 * (`rtl`). None with a modifier held, held down, handled already, or pressed where the focus is on what TAKEN names.
 */
export const stepOf = (
  event: Pick<KeyboardEvent, 'key' | 'altKey' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'repeat' | 'defaultPrevented' | 'target'>,
  rtl: boolean,
): 'previous' | 'next' | undefined =>
  event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.repeat || event.defaultPrevented || (event.target as Element | null)?.closest?.(TAKEN)
    ? undefined
    : ARROWS[event.key]?.[rtl ? 1 : 0]
