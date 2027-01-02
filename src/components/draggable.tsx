import type { ComponentChildren } from 'preact'

import { css } from '@emotion/react'
import { useLayoutEffect, useRef } from 'preact/hooks'

const style = css`
  &, & * { user-select: none; -webkit-user-drag: none; }
  & :where(.card, .category-item) { cursor: pointer; }
  &[data-dragging], &[data-dragging] * { cursor: grabbing; }
`

/** Keep a drag with the original shelf even if its starting card collapses or scrolls out of the grid. */
export function bindDrag(root: HTMLElement, start?: (rail: HTMLElement) => void) {
  const scope = new AbortController()
  let press: AbortController | undefined
  let dragged = false

  root.addEventListener('pointerdown', event => {
    dragged = false
    if (event.pointerType !== 'mouse' || !event.isPrimary || event.button !== 0
      || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey
      || !(event.target instanceof Element) || event.target.closest('button,input,select,textarea,[role=button]')) return
    const rail = root.firstElementChild
    if (!(rail instanceof HTMLElement) || !rail.contains(event.target)) return
    if (event.target === rail && event.offsetY >= rail.clientHeight) return

    press?.abort()
    const { pointerId, clientX, clientY } = event
    const { scrollLeft } = rail
    const controller = new AbortController()
    press = controller
    const { signal } = controller
    const finish = () => controller.abort()
    signal.addEventListener('abort', () => {
      delete root.dataset.dragging
      if (rail.hasPointerCapture(pointerId)) rail.releasePointerCapture(pointerId)
      press = undefined
    }, { once: true })

    // Don't capture before the threshold: a normal release still belongs to the original link.
    window.addEventListener('pointermove', move => {
      if (move.pointerId !== pointerId) return
      if (!(move.buttons & 1)) return finish()
      const dx = move.clientX - clientX
      if (!dragged) {
        if (Math.abs(dx) < 5 || Math.abs(dx) < Math.abs(move.clientY - clientY)) return
        dragged = true
        root.dataset.dragging = ''
        rail.setPointerCapture(pointerId)
        start?.(rail)
      }
      rail.scrollLeft = scrollLeft - dx
    }, { capture: true, signal })
    const end = (e: PointerEvent) => { if (e.pointerId === pointerId) finish() }
    window.addEventListener('pointerup', end, { capture: true, signal })
    window.addEventListener('pointercancel', end, { capture: true, signal })
    window.addEventListener('lostpointercapture', end, { capture: true, signal })
    window.addEventListener('blur', finish, { signal })
    root.addEventListener('dragstart', e => e.preventDefault(), { signal })
  }, { signal: scope.signal })
  root.addEventListener('click', event => {
    if (!dragged || !event.detail) return
    dragged = false
    event.preventDefault()
    event.stopPropagation()
  }, { capture: true, signal: scope.signal })
  return () => { press?.abort(); scope.abort() }
}

const Draggable = ({ children, onDrag }: { children: ComponentChildren, onDrag?: (rail: HTMLElement) => void }) => {
  const root = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => bindDrag(root.current!, onDrag), [onDrag])
  return <div className="draggable" ref={root} css={style}>{children}</div>
}

export default Draggable
