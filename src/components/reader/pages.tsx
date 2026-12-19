import type { ChapterPicture } from '../../sources/reading/pages'
import type { PageMode } from '../../utils/reader-view'
import type { Room, Turn } from './pagination'

import { css } from '@emotion/react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { useIntl } from 'react-intl'

import { layer } from '../../layers'
import { atMark, createTurns, findGap, gapBand, lastStart, markOf, nextStart, previousStart, sideOf, turnOf } from './pagination'
import { stripLayout } from './strip'

/** The shortest band that ends a page at a gap, as a share of the strip's width: taller than the room between two lines of a bubble's text. */
const GAP_MIN = 0.03

/** The widest a page's last third is read at, in pixels, and its most rows: a picture's own pixels, where it is no wider. */
const READ_WIDTH = 1024
const READ_ROWS = 1024

/** How long a wheel has to rest before its next move is a new gesture, in milliseconds: a trackpad's flick goes on moving the wheel for a second or more. */
const WHEEL_REST_MS = 200

/** How far a gesture moves the wheel before it turns a page, in pixels, so a trackpad's touch alone turns none. */
const WHEEL_TURNS = 20

/** How far a press may move before the click that ends it is a drag's, which turns nothing, in pixels: a finger's tap moves a few. */
const DRAG = 12

/** How far a finger goes up or down the screen in a swipe, which turns a page, in pixels. */
const SWIPE = 40

/** What the page's clicks and swipes leave alone: a control, the bars, the sidebar, a panel and a menu. */
const CONTROLS = 'a, button, input, select, textarea, label, summary, [data-discussion], .bar, .side, .scrim, [role="dialog"], [role="menu"]'

/** A field, which a click away from it leaves rather than turning a page. */
const FIELDS = 'input, select, textarea, [contenteditable]'

/**
 * What a wheel over it turns no page from: a panel and a menu. Over the bars and the sidebar it turns one, as it scrolls
 * the strip there in Scroll.
 */
const HELD = '.scrim, [role="dialog"], [role="menu"]'

/** Whether a box from `target` up scrolls on its own, `down` or up, as the wheel there scrolls it and not the window. */
const scrolls = (target: Element, down: boolean) => {
  for (let box: Element | null = target; box && box !== document.body && box !== document.documentElement; box = box.parentElement) {
    if (/auto|scroll/.test(getComputedStyle(box).overflowY) && (down ? box.scrollTop + box.clientHeight < box.scrollHeight - 1 : box.scrollTop > 0)) return true
  }
  return false
}

const style = css`
  /* the reader turns the pages, and the window moves only as they turn, but on the end's page, which scrolls on its own
     where it is taller than the window, as far as it goes; the scroll bar's room is kept, so the strip is as wide as when
     it scrolls */
  html:has(&) {
    scrollbar-gutter: stable;
    /* A sideways swipe on a page must not trigger Chromium's history navigation. */
    overscroll-behavior-x: contain;
  }
  html:has(&:not(.at-end)) {
    overflow: hidden;
  }

  /* with no bounce past the end's last row: a scroll up over its top, which is taken back while that bounce still springs
     back, would leave the window rows into the end, not at its top (measured in Chrome on macOS, 2026-12-13) */
  html:has(&.at-end) {
    overscroll-behavior-y: none;
  }

  & > .page-cover {
    position: fixed;
    bottom: 0;
    z-index: ${layer.readerPage};
    background: #0f0f0f;
  }

  & > .turn {
    position: fixed;
    top: 50%;
    z-index: ${layer.readerPage};
    display: inline-flex;
    align-items: center;
    gap: 0.6rem;
    height: 4.4rem;
    padding: 0 1.4rem;
    border: 1px solid rgba(255, 255, 255, 0.15);
    border-radius: 0.6rem;
    background: rgb(28, 28, 30);
    color: #fff;
    font: inherit;
    font-size: 1.4rem;
    font-weight: 600;
    translate: 0 -50%;
    cursor: pointer;

    &:focus-visible {
      outline: 2px solid rgba(255, 255, 255, 0.8);
      outline-offset: 2px;
    }

    &:not(:focus-visible) {
      width: 1px;
      height: 1px;
      padding: 0;
      border: none;
      overflow: hidden;
      clip-path: inset(50%);
    }

    &[aria-disabled='true'] {
      opacity: 0.6;
      cursor: default;
    }

    & > svg:dir(rtl) {
      scale: -1 1;
    }
  }

  & > .previous {
    inset-inline-start: 1.6rem;
  }

  & > .next {
    inset-inline-end: 1.6rem;
  }
`

/**
 * Where a page started down the strip, as a key of the cuts kept: the place `markOf` gives, to a ten millionth of a
 * picture, a fraction of a pixel on any strip.
 */
const keyOf = (mark: number) => Math.round(mark * 1e7)

/**
 * Where a page ends at a gap between `from` and `to` down the strip laid out at `edges` (`element`, its boxes `wide`),
 * the band `gapBand` gives: read from the pictures drawn there, each from the bytes the page holds (./picture-bytes.ts)
 * and so readable, for `findGap`. `pending` while a picture of it has not arrived or its bytes are still read; null where
 * it has no gap or a picture of it cannot be read, drawn from its own address or given up on.
 */
const cutOf = (element: HTMLOListElement, edges: readonly number[], from: number, to: number, wide: number): number | null | 'pending' => {
  if (to - from < 1) return null
  const drawn: [number, HTMLImageElement][] = []
  for (let index = Math.max(0, edges.findIndex(edge => edge > from) - 1); index < edges.length - 1 && edges[index]! < to; index++) {
    const box = element.children[index] as HTMLElement | undefined
    if (!box || box.classList.contains('failed')) return null
    // a picture drawn from its own address while its bytes are read is read once they are drawn
    const img = box.querySelector('img')
    if (!img || !img.complete || box.dataset.bytes === 'reading') return 'pending'
    if (!img.currentSrc.startsWith('blob:') || !img.naturalWidth) return null
    drawn.push([index, img])
  }
  if (!drawn.length) return null
  const columns = Math.min(READ_WIDTH, Math.max(...drawn.map(([, img]) => img.naturalWidth)))
  const rows = Math.max(1, Math.min(READ_ROWS, Math.round(to - from)))
  const scale = rows / (to - from)
  try {
    const canvas = document.createElement('canvas')
    canvas.width = columns
    canvas.height = rows
    const context = canvas.getContext('2d', { willReadFrequently: true })
    if (!context) return null
    // where no picture is drawn, as the box behind a picture is: neither a gutter's white nor its black
    context.fillStyle = 'rgb(38, 38, 40)'
    context.fillRect(0, 0, columns, rows)
    for (const [index, img] of drawn) {
      const [top, bottom] = [edges[index]!, edges[index + 1]!]
      const [start, end] = [Math.max(from, top), Math.min(to, bottom)]
      const own = img.naturalHeight / (bottom - top)
      context.drawImage(img, 0, (start - top) * own, img.naturalWidth, (end - start) * own, 0, (start - from) * scale, columns, (end - start) * scale)
    }
    const row = findGap(context.getImageData(0, 0, columns, rows).data, columns, rows, Math.max(2, Math.ceil(wide * GAP_MIN * scale)))
    return row === undefined ? null : from + (row + 0.5) / scale
  } catch {
    return null
  }
}

/**
 * The reader's pages, over its strip (./index.tsx) in a page mode: the window shows one page, the strip from where the
 * page starts, at the window's top under `inset`, a screen down or to its `cut`, and the rest covered in the page's
 * background; the reader turns the pages, and every place, percent and count reads the window as when it scrolls.
 *
 * - `overlap`: each page a screen of the strip, the next starting STEP screens further, the last at the strip's end.
 * - `gaps`: as `overlap`, but a page whose last third shows a gap between panels (`findGap`) ends there, and the next
 *   starts there. That third stays covered until its pictures have arrived; then it is uncovered down to the cut, or
 *   wholly where there is none or a picture cannot be read. A page's cut, once found, is kept for the visit, but where
 *   a turn back comes to the page from one whose first row in sight is under it: the page then looks again under that.
 * - `image`: each picture a page, whole (the strip drawn in boxes, `page` tall).
 *
 * `room` tells what of a page the bars hide where they show, now and after a turn forward or back, by a key or not, so
 * a turn either way leaves no row of the strip only ever under them (`nextStart`, `createTurns`), also back to a page a
 * turn forward made with the bars gone. After the last page comes the chapter's end, the strip's end at the page's top,
 * for which `area`, the reader's own element, is kept at least a screen taller than the strip's end while the pages
 * show; the last page covers it under the strip's end, but where it is the first, the whole of a strip shorter than a
 * screen.
 * The end's page scrolls on its own where it is taller than the window, down to its last row, and a swipe down from
 * inside it scrolls back up and turns nothing; at its top a wheel up or a swipe down turns back and scrolls nothing. A
 * click or a tap on the window's end third turns to the next page, on its start third to the one before, mirrored right
 * to left; on the middle third it calls `onTap`; a drag, a click with a key held, and one that closes an open menu or
 * leaves a field turn nothing. The keys `turnOf` names turn them, and so do the wheel, over the bars and the sidebar
 * too, and a swipe up or down, one page a gesture and none on a page a pinch zoomed, and two buttons a keyboard
 * reaches, hidden until focused. A turn past either end turns nothing, so the arrows open the chapter beside
 * (`stepOf`). `onTurned` is told each turn, by a key or not, not a jump to the first or last page. Nothing is turned
 * while `paused`, and the keys that would turn a page open no chapter then.
 */
export const Pages = ({ mode, pictures, heights, page, inset, paused, strip, area, room, onTurned, onTap }: {
  mode: PageMode
  pictures: readonly ChapterPicture[]
  heights: ReadonlyMap<number, number>
  page?: number
  inset: number
  paused: boolean
  strip: () => HTMLOListElement | null | undefined
  area: () => HTMLElement | null
  room: (turn?: 'next' | 'previous', key?: boolean) => Room
  onTurned: (turn: 'next' | 'previous', key: boolean) => void
  onTap: () => void
}) => {
  const intl = useIntl()
  const cover = useRef<HTMLDivElement>(null)
  const [ends, setEnds] = useState<readonly [boolean, boolean]>([true, false])
  const turns = useRef(createTurns())
  // each page's cut once found (`markOf`), by where it starts, at the strip's width and page's height they were found at
  const cuts = useRef(new Map<number, number | null>())
  // the highest a page a turn back came to may end, by where it starts: the first row in sight on the page it came from
  const floors = useRef(new Map<number, number>())
  const shape = useRef('')
  // whether the page last drawn was the end's
  const atEnd = useRef(false)
  const props = useRef({ mode, pictures, heights, page, inset, paused, room, onTurned, onTap })
  props.current = { mode, pictures, heights, page, inset, paused, room, onTurned, onTap }

  // The room under the strip for the chapter's end to be a page of its own at the window's top: the reader made at least
  // a screen taller than where the strip ends, so the end's page scrolls no further than what it shows, and all of that
  // page is the reader's, where a click or a tap turns a page and a mouse resting still is on the page
  const roomUnder = (bottom: number, screen: number) => {
    const root = area()
    if (!root) return
    const tall = `${Math.ceil(bottom - root.getBoundingClientRect().top + screen)}px`
    if (root.style.minBlockSize !== tall) root.style.minBlockSize = tall
  }

  const read = () => {
    const element = strip()
    if (!element) return
    const { mode, pictures, heights, page, inset, room } = props.current
    const { top, bottom, left, right, width } = element.getBoundingClientRect()
    const screen = innerHeight - inset
    roomUnder(bottom, screen)
    const { edges } = stripLayout(pictures, width, heights, page)
    const at = inset - top
    const now = room()
    const shaped = `${mode} ${width} ${screen} ${inset}`
    if (shape.current !== shaped) {
      shape.current = shaped
      cuts.current.clear()
      floors.current.clear()
      turns.current.clear()
    }
    // where the page stops showing the strip, the rest of the screen covered: its cut, or the line its band still read
    // starts at. On the last page the strip's end, as the chapter's end under it is a page of its own, but on the
    // first, which shows the whole of a strip shorter than a screen with the chapter's end under it
    let end: number | undefined
    const [first, length] = [at - scrollY, edges.at(-1)!]
    if (nextStart(edges, at, screen, mode, undefined, now) === undefined) {
      if (at > first + 0.5 && at < length - 0.5) end = length
    } else if (mode === 'gaps') {
      const key = keyOf(markOf(edges, at))
      const floor = floors.current.get(key)
      const lowest = floor === undefined ? undefined : atMark(edges, floor)
      let cut = cuts.current.get(key)
      // a cut found before, over the first row in sight on the page a turn back came from, would leave the rows between
      // unseen: the page looks again, under that row
      if (typeof cut === 'number' && lowest !== undefined && atMark(edges, cut) < lowest - 1) cut = undefined
      if (cut === undefined) {
        const [from, to] = gapBand(at, screen, now, lowest)
        const found = cutOf(element, edges, from, to, width)
        if (found === 'pending') end = from
        // by picture, so a height learned above the page moves the cut with it
        else cuts.current.set(key, cut = found === null ? null : markOf(edges, found))
      }
      if (cut !== undefined && cut !== null) end = atMark(edges, cut)
    }
    return { edges, screen, at, first, end, now, left, right, width }
  }

  // the cover and the buttons, for the page now shown: drawn at once after a turn (`own`), before the browser paints
  const paint = (own = false) => {
    const now = read()
    if (!now || !cover.current) return
    const { edges, screen, at, first, end, left, right, width } = now
    const length = edges.at(-1)!
    // the end's page scrolls on its own, never up into the strip: a scroll over its top is taken back
    if (atEnd.current && !own && at < length - 0.5) return go(at, length)
    atEnd.current = at >= length - 0.5
    const { inset } = props.current
    const shown = end !== undefined && end < at + screen
    cover.current.hidden = !shown
    // The cover is confined to the strip, so clip the light in both margins at the same row.
    const root = area()
    if (shown) {
      root?.style.setProperty('--ambient-cut', `${Math.max(0, end)}px`)
      cover.current.style.top = `${inset + Math.max(0, end - at)}px`
      cover.current.style.insetInlineStart = `${document.documentElement.dir === 'rtl' ? document.documentElement.clientWidth - right : left}px`
      cover.current.style.inlineSize = `${width}px`
    } else root?.style.removeProperty('--ambient-cut')
    setEnds(ends => ends[0] === at <= first + 0.5 && ends[1] === atEnd.current ? ends : [at <= first + 0.5, atEnd.current])
  }

  const go = (from: number, to: number) => {
    scrollTo({ top: scrollY + to - from, behavior: 'instant' })
    paint(true)
  }

  // the end's page scrolled down, which a wheel scrolls back up rather than turning
  const intoEnd = () => {
    const now = read()
    return Boolean(now && now.at > now.edges.at(-1)! + 0.5)
  }

  /** Turns the page as `turn` says, by a key or not, and whether it did: none past either end. */
  const turn = (turn: Turn, key = false): boolean => {
    const now = read()
    if (!now) return false
    const { edges, screen, at, first, end, now: here } = now
    const { mode, room, onTurned } = props.current
    const length = edges.at(-1)!
    if (turn === 'next') {
      if (at >= length - 0.5) return false
      const next = nextStart(edges, at, screen, mode, end, here, room('next', key)) ?? length
      go(at, atMark(edges, turns.current.forward(edges, markOf(edges, at), markOf(edges, next))))
      onTurned('next', key)
      return true
    }
    if (turn === 'previous') {
      const previous = previousStart(edges, at, screen, mode, first, here)
      // the first row of the strip in sight here, which the page reached shows over the bottom bar as the bars show now
      const seen = Math.min(at + here[0], length)
      const lowest = mode === 'image' ? undefined : markOf(edges, seen - screen + here[1])
      const to = turns.current.back(edges, markOf(edges, at), previous === undefined ? undefined : markOf(edges, previous), lowest)
      if (to === undefined) return false
      scrollTo({ top: scrollY + atMark(edges, to) - at, behavior: 'instant' })
      // the page reached ends no higher than that row either, kept by where the window landed, which a scroll rounds to a
      // whole pixel, as `read` finds the page
      const landed = strip()?.getBoundingClientRect().top
      if (landed !== undefined) floors.current.set(keyOf(markOf(edges, props.current.inset - landed)), markOf(edges, seen))
      paint(true)
      onTurned('previous', key)
      return true
    }
    turns.current.clear()
    const to = turn === 'first' ? first : lastStart(edges, screen, mode, first, here)
    if (Math.abs(to - at) >= 0.5) go(at, to)
    return true
  }
  const turning = useRef(turn)
  turning.current = turn

  useLayoutEffect(() => {
    atEnd.current = false
    paint()
    let frame = 0
    const later = () => {
      frame ||= requestAnimationFrame(() => {
        frame = 0
        paint()
      })
    }
    const element = strip()
    const changed = new MutationObserver(later)
    if (element) changed.observe(element, { childList: true, subtree: true, attributes: true, attributeFilter: ['src', 'class', 'data-bytes'] })
    element?.addEventListener('load', later, true)
    element?.addEventListener('error', later, true)
    addEventListener('scroll', later, { passive: true })
    addEventListener('resize', later)
    return () => {
      cancelAnimationFrame(frame)
      area()?.style.removeProperty('min-block-size')
      area()?.style.removeProperty('--ambient-cut')
      changed.disconnect()
      element?.removeEventListener('load', later, true)
      element?.removeEventListener('error', later, true)
      removeEventListener('scroll', later)
      removeEventListener('resize', later)
    }
  }, [mode, page, inset])

  useEffect(() => {
    const rtl = () => document.documentElement.dir === 'rtl'
    // before the reader's arrows, which open the chapter beside where no page is turned (`stepOf` reads it handled)
    const keyed = (event: KeyboardEvent) => {
      const turn = turnOf(event, rtl())
      if (!turn) return
      // a panel open over the page takes the keys wherever the focus is: no page turns behind it, nor does the chapter
      // beside open
      if (props.current.paused) return event.preventDefault()
      if (turning.current(turn, true)) event.preventDefault()
    }
    const inPage = (event: Event) => {
      const target = event.target as Element
      return !props.current.paused && target instanceof Element && Boolean(area()?.contains(target)) && !target.closest(CONTROLS)
    }
    // where a press starts, and whether a menu was open or a field had the focus then, before the press takes either away
    let pressed: readonly [number, number, boolean] | undefined
    const down = (event: PointerEvent) => {
      if (event.isPrimary) pressed = [event.clientX, event.clientY, Boolean(document.querySelector('[role="menu"]') || document.activeElement?.closest(FIELDS))]
    }
    const clicked = (event: MouseEvent) => {
      const from = pressed
      pressed = undefined
      // a click with a key held is the system's (Ctrl on macOS opens a menu), and one that ends a drag is no tap
      if (event.button || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || !inPage(event)) return
      if (!from || Math.hypot(event.clientX - from[0], event.clientY - from[1]) > DRAG) return
      const side = sideOf(event.clientX, innerWidth, rtl())
      if (side === 'middle') props.current.onTap()
      // one that closes a menu or leaves a field does only that, as in Scroll it moves nothing
      else if (!from[2]) turning.current(side)
    }
    let rested = -Infinity
    let moved = 0
    let turned = false
    let flipped = false
    let held = false
    const wheeled = (event: WheelEvent) => {
      const target = event.target
      // a pinch comes as a wheel with Ctrl; on a page a pinch zoomed the wheel pans the view and turns nothing, as a
      // finger there does
      if (event.ctrlKey || (visualViewport?.scale ?? 1) >= 1.01 || Math.abs(event.deltaY) <= Math.abs(event.deltaX) || !(target instanceof Element)) return
      if (event.timeStamp - rested > WHEEL_REST_MS) {
        moved = 0
        turned = false
        flipped = false
        held = false
      }
      rested = event.timeStamp
      // a gesture over a panel, a menu or a box that scrolls on its own turns nothing to its end, as the browser keeps a
      // gesture's scroll on the box it started on
      held ||= props.current.paused || Boolean(target.closest(HELD)) || scrolls(target, event.deltaY > 0)
      if (held) return
      // at the end's page's top a wheel up turns back and scrolls nothing: a passive listener's event comes after the
      // browser has scrolled the window up into the strip, and a turn from there lands rows short of the last page
      // (measured in Chrome, 2026-12-14). Off the end's page every event that reaches here is cancelled, as Chromium
      // sends the rest of a phased gesture as not cancelable when its first event was not cancelled: a flick forward from
      // the last page then scrolled 232 to 272 px into the end's page after the turn (a window 720 by 450, Chromium's
      // synthesized gesture, measured 2026-12-19). That also keeps the rest of a turn back from the end's page from
      // scrolling the window off the page turned to before a render marks it no longer the end's (150 px, Linux
      // Chromium, measured 2026-12-18)
      if (!atEnd.current || (event.deltaY < 0 && !intoEnd())) event.preventDefault()
      // and the rest of a gesture that turned to the end's page scrolls none of it: the window scrolls from the render
      // that marks the page the end's, and the rest went on into it 264 to 269 px (the same window and gesture, measured
      // 2026-12-19) where only the line above cancelled. Nothing in a wheel event tells a mouse from a trackpad, so
      // every notch less than WHEEL_REST_MS after the event before it, from the turn on, is taken as that gesture's:
      // a wheel kept spinning scrolls nothing until it has rested that long (ten notches 150 ms apart: one turn and
      // 0 px, measured 2026-12-19)
      if (turned) {
        if (flipped) event.preventDefault()
        return
      }
      moved += event.deltaY * (event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 : event.deltaMode === WheelEvent.DOM_DELTA_PAGE ? innerHeight : 1)
      if (Math.abs(moved) < WHEEL_TURNS) return
      turned = true
      if (moved > 0 || !intoEnd()) flipped = turning.current(moved > 0 ? 'next' : 'previous')
    }
    // one finger at the page's own scale: a pinch, and a finger on a zoomed page, which pans it, turn nothing. And
    // whether it starts inside the end's page scrolled down, where a finger down the screen scrolls it back up and turns
    // nothing, even once it is back at the top
    let touched: readonly [number, number, boolean] | undefined
    const started = (event: TouchEvent) => {
      const touch = event.touches[0]
      touched = event.touches.length === 1 && touch && inPage(event) && (visualViewport?.scale ?? 1) < 1.01 ? [touch.clientX, touch.clientY, intoEnd()] : undefined
    }
    const swiping = (event: TouchEvent) => {
      if (!touched) return
      if (event.touches.length > 1) return void (touched = undefined)
      // at the end's page's top a finger down the screen turns back, rather than scrolling the strip into the window
      if (event.cancelable && event.touches[0]!.clientY > touched[1] && atEnd.current && !intoEnd()) event.preventDefault()
    }
    const swiped = (event: TouchEvent) => {
      const [from, touch] = [touched, event.changedTouches[0]]
      touched = undefined
      if (!from || !touch || event.touches.length) return
      const [x, y] = [touch.clientX - from[0], touch.clientY - from[1]]
      if (Math.abs(y) < SWIPE || Math.abs(y) < Math.abs(x) * 1.5 || (y > 0 && (from[2] || intoEnd()))) return
      turning.current(y < 0 ? 'next' : 'previous')
    }
    addEventListener('keydown', keyed, { capture: true })
    addEventListener('pointerdown', down, { capture: true, passive: true })
    addEventListener('click', clicked)
    addEventListener('wheel', wheeled, { passive: false })
    addEventListener('touchstart', started, { passive: true })
    addEventListener('touchmove', swiping, { passive: false })
    addEventListener('touchend', swiped, { passive: true })
    return () => {
      removeEventListener('keydown', keyed, { capture: true })
      removeEventListener('pointerdown', down, { capture: true })
      removeEventListener('click', clicked)
      removeEventListener('wheel', wheeled)
      removeEventListener('touchstart', started)
      removeEventListener('touchmove', swiping)
      removeEventListener('touchend', swiped)
    }
  }, [])

  return (
    <div css={style} className={ends[1] ? 'pages at-end' : 'pages'}>
      <div ref={cover} className="page-cover" hidden/>
      <button type="button" className="turn previous" aria-disabled={ends[0] || undefined} onClick={() => turn('previous')}>
        <ChevronLeft size={20} aria-hidden="true"/>{intl.formatMessage({ id: 'Previous page', defaultMessage: 'Previous page' })}
      </button>
      <button type="button" className="turn next" aria-disabled={ends[1] || undefined} onClick={() => turn('next')}>
        {intl.formatMessage({ id: 'Next page', defaultMessage: 'Next page' })}<ChevronRight size={20} aria-hidden="true"/>
      </button>
    </div>
  )
}
