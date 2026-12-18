import type { RefObject } from 'preact'

import { useLayoutEffect, useState } from 'preact/hooks'

/** A box's size in rem, which follows a person's text size: every room rule of the widget is in rem. */
export type RemSize = { width: number, height: number }

const remPx = () => parseFloat(getComputedStyle(document.documentElement).fontSize) || 10

// A tenth of a rem: a change below it leaves every rule's answer as it was, so a drag redraws only what moves.
const same = (a: RemSize, b: RemSize) => Math.abs(a.width - b.width) < 0.1 && Math.abs(a.height - b.height) < 0.1

/**
 * The inner size of `box` in rem, or of the frame's viewport without one (the root's client size is the viewport's),
 * followed as Home resizes the tile. Read in a ResizeObserver's callback, never while drawing.
 */
export const useRemSize = (box?: RefObject<HTMLElement | null>): RemSize => {
  const [size, setSize] = useState<RemSize>({ width: 0, height: 0 })
  useLayoutEffect(() => {
    const element = box ? box.current : document.documentElement
    if (!element) return
    const read = () => {
      const rem = remPx()
      const next = { width: (element.clientWidth || 0) / rem, height: (element.clientHeight || 0) / rem }
      setSize(held => same(held, next) ? held : next)
    }
    const observer = new ResizeObserver(read)
    observer.observe(element)
    read()
    return () => observer.disconnect()
  }, [box])
  return size
}
