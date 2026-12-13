import type { WidgetHost } from '@banou/social'

import { useLayoutEffect } from 'preact/hooks'

// What Social's frame may take of the height it gives: its border, 2 px today. A larger gap is an answer read before
// the frame took its new height
const MOST_EXTRA = 8

/**
 * Asks Social for `element`'s height each time it changes, plus what Social's frame takes of its own height. Social
 * answers the height it gave, and an older Social draws the frame's border inside it (asked 167, the document is 165),
 * so the difference is learned from the document's height once the frame has taken the answer, and kept in
 * `--frame-extra` for whatever fills the whole frame. A newer Social sizes the document to the height asked: 0.
 */
export const useFit = (host: Pick<WidgetHost, 'resize'>, element: { current: HTMLElement | null }) => {
  useLayoutEffect(() => {
    const target = element.current
    if (!target) return
    const root = document.documentElement
    let extra = Number.parseFloat(root.style.getPropertyValue('--frame-extra')) || 0
    let asked = 0
    let took = 0
    const fit = () => {
      const next = Math.ceil(target.getBoundingClientRect().height) + extra
      if (next === asked) return
      asked = next
      host.resize(next).then((height) => {
        took = height
        // the frame takes the new height at its next frame, and its resize event may come before the answer
        requestAnimationFrame(() => requestAnimationFrame(learn))
      }, () => {})
    }
    const learn = () => {
      const gap = took - innerHeight
      if (took === 0 || gap < 0 || gap > MOST_EXTRA || gap === extra) return
      extra = gap
      root.style.setProperty('--frame-extra', `${extra}px`)
      fit()
    }
    const observer = new ResizeObserver(() => fit())
    observer.observe(target)
    addEventListener('resize', learn)
    return () => {
      observer.disconnect()
      removeEventListener('resize', learn)
    }
  }, [host])
}
