import type { RefObject } from 'preact'

import { shell } from '@fkn/lib'
import { createContext } from 'preact'
import { useEffect, useLayoutEffect, useState } from 'preact/hooks'

export const OpensLinks = createContext(false)

let opens: Promise<boolean> | undefined

/** Older versions of Home do not open links. A slow broker must not delay the calendar. */
export const useLinkSupport = () => {
  const [enabled, setEnabled] = useState(false)
  useEffect(() => {
    let live = true
    opens ??= shell.widget().then(info => Boolean(info?.opens?.includes('link')), () => false)
    void opens.then(value => { if (live) setEnabled(value) })
    return () => { live = false }
  }, [])
  return enabled
}

/**
 * A box's size in rem, which follows a person's text size: every room rule of the widget is in rem. `measured` is false
 * until the box was read once, when both are 0.
 */
export type RemSize = { width: number, height: number, measured: boolean }

const remPx = () => parseFloat(getComputedStyle(document.documentElement).fontSize) || 10

// A tenth of a rem: a change below it leaves every rule's answer as it was, so a drag redraws only what moves.
const same = (a: RemSize, b: RemSize) => a.measured && Math.abs(a.width - b.width) < 0.1 && Math.abs(a.height - b.height) < 0.1

/**
 * The inner size of `box` in rem, or of the frame's viewport without one (the root's client size is the viewport's),
 * followed as Home resizes the tile. Read in a ResizeObserver's callback, never while drawing.
 */
export const useRemSize = (box?: RefObject<HTMLElement | null>): RemSize => {
  const [size, setSize] = useState<RemSize>({ width: 0, height: 0, measured: false })
  useLayoutEffect(() => {
    const element = box ? box.current : document.documentElement
    if (!element) return
    const read = () => {
      const rem = remPx()
      const next = { width: (element.clientWidth || 0) / rem, height: (element.clientHeight || 0) / rem, measured: true }
      setSize(held => same(held, next) ? held : next)
    }
    // Home can apply the root font after the first measurement without resizing the tile.
    // Observe one rem as well as the pixel box so late styles and text zoom update the layout.
    const unit = document.createElement('div')
    unit.style.cssText = 'position:fixed;inset:0 auto auto 0;width:1rem;height:1px;visibility:hidden;pointer-events:none'
    document.body.appendChild(unit)
    const observer = new ResizeObserver(read)
    observer.observe(element)
    observer.observe(unit)
    read()
    return () => {
      observer.disconnect()
      unit.remove()
    }
  }, [box])
  return size
}

/**
 * Whether `box` scrolls, followed as it or its children resize; `children` names what it holds, so that children drawn
 * anew are followed too. A box that scrolls is a Tab stop, as Safari scrolls by keys only a focused box.
 */
export const useOverflows = (box: RefObject<HTMLElement | null>, children: string) => {
  const [overflows, setOverflows] = useState(false)
  useLayoutEffect(() => {
    const element = box.current
    if (!element) return
    const read = () => setOverflows(element.scrollHeight > element.clientHeight)
    const observer = new ResizeObserver(read)
    observer.observe(element)
    for (const child of element.children) observer.observe(child)
    read()
    return () => observer.disconnect()
  }, [children])
  return overflows
}
