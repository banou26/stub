import type { ChapterPicture } from '../../sources/reading/pages'

import { css } from '@emotion/react'
import { RotateCw } from 'lucide-react'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks'
import { useIntl } from 'react-intl'

import { copyLight, lightStyle } from './ambient'
import { READ_THROUGH_FKN, usePictureBytes } from './picture-bytes'
import { atOf, boxesOf, edgesOf, holdAt, near, placeOf, RETRIES, stripLayout } from './strip'

/**
 * Where the reader is: `top`, the share of the strip above the screen's top, which every width keeps, as each picture's
 * height follows the width; `progress`, where it is by picture, from 0 to 1 (`placeOf`); `moved`, how far the viewer
 * just scrolled the window, down positive, 0 for a scroll of the reader's own and for the browser's, which holds the
 * window at the page's end as the page under the strip gets shorter: a move up that leaves the window at the page's end,
 * or that comes FELT_MS after the viewer's last wheel, key, press, touch move or scroll; and `by`, how far the window
 * just moved whoever moved it, 0 for a scroll of the reader's own alone. A scroll bar dragged up tells the page of no
 * press, so it is no reading (`moved` 0), and still a move of the window (`by`), which is what the page's bars follow.
 */
export type Place = { top: number, progress: number, moved: number, by: number }

/** How long after the viewer's last input or scroll a move of the window up is still theirs. */
const FELT_MS = 500

const INPUTS = ['wheel', 'keydown', 'pointerdown', 'touchmove']

type Tried = { failed: number, waiting: boolean }

const style = css`
  width: min(var(--column, 100%), 100%);
  margin: 0 auto;
  padding: 0;
  list-style: none;

  & > li {
    display: flex;
    align-items: center;
    justify-content: center;
    background: rgb(38, 38, 40);
  }

  & > li > img, & > li > span {
    display: block;
    width: 100%;
    height: 100%;
  }

  & > li.failed {
    background: rgb(28, 28, 30);
  }

  &.boxes > li > img {
    object-fit: contain;
  }

  &.boxes > li:has(> img) {
    background: none;
  }

  & > li > button {
    display: inline-flex;
    align-items: center;
    gap: 0.8rem;
    height: 4.4rem;
    padding: 0 1.4rem;
    border: 1px solid rgba(255, 255, 255, 0.15);
    border-radius: 0.6rem;
    background: rgba(255, 255, 255, 0.06);
    color: #fff;
    font: inherit;
    font-size: 1.4rem;
    font-weight: 600;
    cursor: pointer;

    &:hover { background: rgba(255, 255, 255, 0.14); }
    &:focus-visible {
      outline: 2px solid rgba(255, 255, 255, 0.8);
      outline-offset: 2px;
    }
  }
`

/**
 * Stub's reader: a chapter's `pictures` as one strip the window scrolls, each at the strip's full width in a box of its
 * size drawn before it loads, and only those near the screen on the page, the others empty boxes. It opens at `start`
 * (`Place.top`), or at the window's top when not given, puts the same place back after any change of its width, and tells
 * `onPlace` each move. A picture that fails is loaded again as RETRIES says, then its box offers Retry; three in a row
 * failing so calls `onBroken`. A click on the strip that is on none of its controls calls `onTap`.
 *
 * With `page`, as "Pages, one picture each" draws it, every picture is a box that tall (`boxesOf`), the picture whole
 * and centred in it, and the place goes from one layout to the other by picture, the picture at the top of the screen
 * the box shown. `inset` is the room over a page that stub's header takes, under which the place is read. With
 * `readable`, as "Pages, cut at gaps" draws them, each picture is drawn from its bytes read through FKN
 * (./picture-bytes.ts), so the page can read it, a box waiting for them empty; where they cannot be read or drawn, the
 * picture is drawn from its own address. Each box then says where its picture's bytes are in `data-bytes`: `reading`,
 * `read` or `own`.
 *
 * A picture that fails calls `onFailed`, once, and again only once a picture that failed loads or a box's Retry is
 * pressed, so a strip whose addresses keep failing asks for new ones once, however it is scrolled. What it returns
 * settles once the new addresses are given, or there are none; until then boxes that give up do not call `onBroken`,
 * and once it settled with none, three in a row that gave up call it. New `pictures`, given only as many and of the same
 * sizes (`sameSizes`), are new addresses for the same pictures: each box not drawn yet takes its new one, a box that
 * gave up loads again, and nothing moves; a box drawn keeps the address it loaded from, so it is not asked again.
 */
const Reader = ({ pictures, heights, sidebar, ambient = false, start, page, inset = 0, readable = false, onPlace, onBroken, onFailed, onTap }: {
  pictures: readonly ChapterPicture[]
  sidebar: boolean
  /** Whether to light the margins from the pictures already drawn in the strip. */
  ambient?: boolean
  /** Heights learned at each picture's listed width, kept for Back and shared with seeks. */
  heights: Map<number, number>
  start?: number
  page?: number
  inset?: number
  readable?: boolean
  onPlace?: (place: Place) => void
  onBroken?: () => void
  onFailed?: () => Promise<void>
  onTap?: () => void
}) => {
  const intl = useIntl()
  const strip = useRef<HTMLOListElement>(null)
  const light = useRef<HTMLDivElement>(null)
  const learn = useRef<(index: number, img: HTMLImageElement) => void>(undefined)
  const place = useRef(start ?? 0)
  const told = useRef({ onPlace, onBroken, onFailed })
  told.current = { onPlace, onBroken, onFailed }
  const [shown, setShown] = useState<readonly [number, number]>([0, -1])
  const tries = useRef(new Map<number, Tried>())
  const loaded = useRef(new Map<number, string>())
  // the boxes that failed and have not loaded since, which alone tell that new addresses helped
  const failing = useRef(new Set<number>())
  const armed = useRef(true)
  const asking = useRef(0)
  const settled = useRef(false)
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>())
  const [, setDrawn] = useState(0)
  const redraw = () => setDrawn(count => count + 1)
  const lead = useMemo(() => {
    const edges = page === undefined ? edgesOf(pictures, 1, heights) : boxesOf(pictures.length, 1)
    return Math.max(0, edges.findIndex(edge => edge > place.current * edges.at(-1)!) - 1)
  }, [])
  const boxed = page !== undefined
  const reading = readable && READ_THROUGH_FKN
  const bytes = usePictureBytes(pictures, shown[0], shown[1], reading)
  // the layout the place was last read in, so a change to or from boxes carries it over by picture
  const laid = useRef(boxed)

  // Enabling the light while reading keeps the same image elements. Their load events have already fired.
  useLayoutEffect(() => {
    if (!ambient || !strip.current) return
    for (let index = shown[0]; index <= shown[1]; index++) {
      const image = strip.current.children[index]?.querySelector('img')
      if (image?.complete) copyLight(light.current, index, image)
    }
  }, [ambient])

  // The sidebar swaps the top bar for the site header. The strip can move without resizing,
  // so restore its place before paint on that change too.
  useLayoutEffect(() => {
    const element = strip.current!
    if (laid.current !== boxed) {
      laid.current = boxed
      const edges = edgesOf(pictures, 1, heights)
      const length = edges.at(-1)!
      // a box is a whole page: the picture at the screen's top is the one shown
      place.current = boxed
        ? Math.min(pictures.length - 1, Math.floor(placeOf(edges, place.current * length, 0) * pictures.length + 1e-9)) / pictures.length
        : atOf(edges, place.current, 0) / length
    }
    let width = 0
    let last = scrollY
    let frame = 0
    let felt = -Infinity
    const feel = () => { felt = performance.now() }
    const update = (own: boolean) => {
      const { top, height, width: wide } = element.getBoundingClientRect()
      // a scroll heard after the strip's width changed and before the observer is told is the browser's: the place
      // goes back first
      if (wide !== width) return jump()
      const at = inset - top
      // A scroll event from our own correction can arrive a frame later, rounded to a whole pixel.
      // Keep the exact fraction until the viewer moves, or the next tall picture magnifies that rounding.
      if (!own && scrollY !== last) place.current = Math.max(0, at / height)
      const { edges, progress } = stripLayout(pictures, wide, heights, page)
      const next = near(edges, at, innerHeight)
      setShown(shown => shown[0] === next[0] && shown[1] === next[1] ? shown : next)
      const { scrollHeight, clientHeight } = document.documentElement
      // the browser holds the window at the end of a page that got shorter, and what is under the strip can grow back
      // before this frame, so the window's being at the page's end is not enough to tell its move from the viewer's
      const theirs = !own && (scrollY > last || (scrollY < last && performance.now() - felt < FELT_MS && scrollY + clientHeight < scrollHeight - 1))
      if (theirs) feel()
      const by = own ? 0 : scrollY - last
      told.current.onPlace?.({ top: place.current, progress: progress(at, innerHeight - inset), moved: theirs ? by : 0, by })
      last = scrollY
    }
    const jump = () => {
      const { top, height, width: wide } = element.getBoundingClientRect()
      width = wide
      scrollTo({ top: place.current > 0 ? scrollY + top - inset + place.current * height : 0, behavior: 'instant' })
      update(true)
    }
    learn.current = (index, img) => {
      const picture = pictures[index]!
      if (picture.exact !== false || heights.has(index) || !img.naturalWidth || !img.naturalHeight) return
      // a box's height is the page's, whatever its picture's
      if (boxed) return void heights.set(index, picture.width * img.naturalHeight / img.naturalWidth)
      // A scroll awaiting its frame still belongs to the viewer. Count it before moving the window ourselves.
      if (scrollY !== last) update(false)
      if (element.getBoundingClientRect().width !== width) jump()
      const { top, height: length } = element.getBoundingClientRect()
      const before = edgesOf(pictures, width, heights)
      const height = picture.width * img.naturalHeight / img.naturalWidth
      heights.set(index, height)
      const offset = top < inset ? place.current * length : inset - top
      const at = holdAt(before, edgesOf(pictures, width, heights), offset)
      // Change the box and restore the same part of the picture in one turn, before the browser paints.
      img.parentElement!.style.aspectRatio = `${picture.width} / ${height}`
      if (at !== inset - top) scrollTo({ top: scrollY + top - inset + at, behavior: 'instant' })
      const box = element.getBoundingClientRect()
      const reached = Math.abs(at + box.top - inset) <= 1 ? at : inset - box.top
      place.current = Math.max(0, reached / box.height)
      update(true)
    }
    const scrolled = () => {
      frame ||= requestAnimationFrame(() => {
        frame = 0
        update(false)
      })
    }
    // boxes a page tall change with the window's height, which moves every picture under the place
    const resized = new ResizeObserver(() => boxed ? jump() : update(true))
    jump()
    resized.observe(element)
    addEventListener('scroll', scrolled, { passive: true })
    for (const input of INPUTS) addEventListener(input, feel, { capture: true, passive: true })
    return () => {
      learn.current = undefined
      cancelAnimationFrame(frame)
      resized.disconnect()
      removeEventListener('scroll', scrolled)
      for (const input of INPUTS) removeEventListener(input, feel, { capture: true })
    }
  }, [sidebar, boxed, inset])
  useEffect(() => () => { for (const timer of timers.current) clearTimeout(timer) }, [])

  const gaveUp = (index: number) => (tries.current.get(index)?.failed ?? 0) > RETRIES.picture.length
  const broke = (index: number) => [index - 2, index - 1, index].some(first => [0, 1, 2].every(step => gaveUp(first + step)))
  const listed = useRef(pictures)
  if (listed.current !== pictures) {
    listed.current = pictures
    for (const index of tries.current.keys()) if (gaveUp(index)) tries.current.delete(index)
  }
  // in the draw after an ask settled, which has the new pictures it gave and so the boxes that gave up cleared
  useEffect(() => {
    if (!settled.current) return
    settled.current = false
    if (!asking.current && [...tries.current.keys()].some(broke)) told.current.onBroken?.()
  })
  const fail = (index: number) => {
    loaded.current.delete(index)
    failing.current.add(index)
    const { onFailed } = told.current
    if (armed.current && onFailed) {
      armed.current = false
      asking.current++
      const done = () => {
        asking.current--
        settled.current = true
        redraw()
      }
      void onFailed().then(done, done)
    }
    const failed = (tries.current.get(index)?.failed ?? 0) + 1
    const wait = RETRIES.picture[failed - 1]
    tries.current.set(index, { failed, waiting: wait !== undefined })
    if (wait !== undefined) {
      timers.current.add(setTimeout(() => {
        tries.current.set(index, { failed, waiting: false })
        redraw()
      }, wait))
    } else if (!asking.current && broke(index)) told.current.onBroken?.()
    redraw()
  }
  const retry = (index: number) => {
    tries.current.delete(index)
    armed.current = true
    redraw()
  }

  const retryLabel = intl.formatMessage({ id: 'Retry', defaultMessage: 'Retry' })
  const boxes = pictures.map((picture, index) => {
    const tried = tries.current.get(index)
    const own = loaded.current.get(index) ?? picture.url
    const read = bytes.of(index)
    // a box drawn from its own address keeps it while its bytes are read, and one not drawn yet waits for them
    const url = !reading || read?.kind === 'own' ? own : read?.kind === 'read' ? read.url : loaded.current.has(index) ? own : undefined
    return {
      size: boxed ? { height: `${page}px` } : { aspectRatio: `${picture.width} / ${heights.get(index) ?? picture.height}` },
      url: index >= shown[0] && index <= shown[1] && !tried?.waiting && !gaveUp(index) ? url : undefined,
      tried, read,
    }
  })
  const column = (
    <ol
      ref={strip}
      css={style}
      className={boxed ? 'strip boxes' : 'strip'}
      onClick={event => { if (!(event.target as Element).closest('a, button')) onTap?.() }}
    >
      {boxes.map(({ size, url, tried, read }, index) => {
        const name = intl.formatMessage({ id: 'Page {page} of {pages}', defaultMessage: 'Page {page} of {pages}' }, { page: index + 1, pages: pictures.length })
        return (
          <li
            key={index}
            className={gaveUp(index) ? 'failed' : undefined}
            style={size}
            data-bytes={reading ? read?.kind ?? 'reading' : undefined}
          >
            {
              gaveUp(index)
                ? <button type="button" onClick={() => retry(index)}><RotateCw size={18} aria-hidden="true"/>{retryLabel}</button>
                : url
                  ? (
                    <img
                      key={tried?.failed ?? 0}
                      referrerPolicy="no-referrer"
                      src={url}
                      alt={name}
                      decoding="async"
                      fetchPriority={index === 0 || index === lead ? 'high' : undefined}
                      onLoad={event => {
                        // an object URL goes with its bytes (./picture-bytes.ts), so it is never the address a box keeps
                        if (!url.startsWith('blob:')) loaded.current.set(index, url)
                        learn.current?.(index, event.currentTarget)
                        if (ambient) copyLight(light.current, index, event.currentTarget)
                        if (failing.current.delete(index)) armed.current = true
                      }}
                      onError={() => url.startsWith('blob:') ? bytes.fail(index) : fail(index)}
                    />
                  )
                  : <span role="img" aria-label={name}/>
            }
          </li>
        )
      })}
    </ol>
  )
  return (
    <div className="reader-strip" css={lightStyle}>
      {ambient && (
        <div className="ambient" aria-hidden="true">
          <div>
            <div ref={light} className={boxed ? 'boxes' : undefined}>
              {boxes.map(({ size, url }, index) => (
                <div key={index} style={size}>{url ? <canvas key={url}/> : undefined}</div>
              ))}
            </div>
          </div>
        </div>
      )}
      {column}
    </div>
  )
}

export default Reader
