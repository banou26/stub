// The rules of stub's reader, its strip's geometry and its retries, with no imports but a type, so each is tested alone.

import type { ChapterPicture } from '../../sources/reading/pages'

/**
 * How often a failed read is asked again by itself before its failure shows, and how long it waits before each new try,
 * in milliseconds: a chapter's page afresh (`readChapter`'s `retry`, which no cache answers), a picture by loading it
 * again. A chapter's page read through the worker is already asked again inside one try for a dropped connection or a
 * gateway's 5xx (src/worker/backoff.ts).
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

/** Where each picture starts down a strip `width` wide, every picture at that width, then where the last one ends. */
export const edgesOf = (pictures: readonly ChapterPicture[], width: number): number[] => {
  let top = 0
  return [...pictures.map(({ width: own, height }) => {
    const at = top
    top += width * height / own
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
 * How far down a strip `length` long the reader is when the screen, `screen` tall, starts `at` down it: 0 with the strip's
 * top at the screen's top or under it, 1 with its end at the screen's bottom or over it, and 1 for a strip the screen holds.
 */
export const progressOf = (at: number, length: number, screen: number): number =>
  length <= screen ? 1 : Math.min(1, Math.max(0, at / (length - screen)))
