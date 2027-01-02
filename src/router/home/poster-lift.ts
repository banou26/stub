import { useLayoutEffect, useRef, useState } from 'preact/hooks'

const REST_MS = 80
const OPEN_MS = 245
const CLOSE_MS = 176
const DRAG_MS = 100
const mix = (from: number, to: number, t: number) => from + (to - from) * t

/** Center on the original card, shifting only enough to clear the window edges and fixed header. */
export function liftBox(slot: Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>, width: number, height: number, ceiling: number) {
  const pad = Math.max(8, Math.min(width * .025, 24))
  const w = Math.min(width - 2 * pad, 566)
  const h = Math.min(height - ceiling - pad, Math.max(slot.height, w * .69))
  const left = Math.max(pad, Math.min(width - w - pad, slot.left + (slot.width - w) / 2))
  const top = Math.max(ceiling, Math.min(height - h - pad, slot.top + (slot.height - h) / 2))
  return { left, top, width: w, height: h }
}

type Lift = ReturnType<typeof lift>
type Phase = 'closed' | 'opening' | 'open'
let active: Lift | undefined

/** One poster at a time can be above the scroller. The scroller itself keeps its full virtual size. */
function lift(card: HTMLElement, display: (phase: Phase) => void) {
  const slot = card.getBoundingClientRect()
  const header = document.querySelector('header')?.getBoundingClientRect().bottom ?? 0
  const box = liftBox(slot, innerWidth, innerHeight, Math.max(10, header + 8))
  const motion = !matchMedia('(prefers-reduced-motion: reduce)').matches
  const { style } = card
  const scope = new AbortController()
  const { signal } = scope
  let progress = 0, frame = 0, closing = false
  let drag: { rail: HTMLElement, left: number } | undefined
  const set = (key: string, n: number) => style.setProperty('--lift-' + key, n + 'px')

  const finish = () => {
    if (signal.aborted) return
    scope.abort()
    cancelAnimationFrame(frame)
    if (active?.card === card) active = undefined
    if (card.matches(':popover-open')) card.hidePopover()
    card.removeAttribute('popover')
    delete card.dataset.expanded
    delete card.dataset.folding
    for (const key of ['x', 'y', 'width', 'height', 'panel', 'art', 'copy']) style.removeProperty('--lift-' + key)
    display('closed')
  }
  const animate = (to: 0 | 1) => {
    cancelAnimationFrame(frame)
    closing = !to
    card.toggleAttribute('data-folding', closing)
    const from = progress
    const began = performance.now()
    const duration = motion ? (drag ? DRAG_MS : to ? OPEN_MS : CLOSE_MS) * Math.abs(to - from) : 0
    const draw = (now: number) => {
      if (!card.isConnected) return finish()
      const t = duration ? Math.min(1, Math.max(0, now - began) / duration) : 1
      progress = mix(from, to, drag ? t * t * (3 - 2 * t) : 1 - (1 - t) ** 3)
      // Expand vertically first. While dragging, the fixed card follows its moving slot
      // by the distance the row actually scrolled, even at an edge or in RTL.
      const dx = drag ? drag.left - drag.rail.scrollLeft : 0
      const x = progress ** 2
      const y = 1 - (1 - progress) ** 3
      set('x', mix(slot.left, box.left, x) + dx)
      set('y', mix(slot.top, box.top, y))
      set('width', mix(slot.width, box.width, x))
      set('height', mix(slot.height, box.height, y))
      style.setProperty('--lift-art', String(Math.max(0, Math.min(1, (progress - .18) / .72))))
      style.setProperty('--lift-copy', String(Math.max(0, (progress - .45) / .55)))
      if (t < 1) frame = requestAnimationFrame(draw)
      else if (!to) finish()
      else display('open')
    }
    draw(began)
  }

  set('panel', box.width)
  card.dataset.expanded = ''
  card.setAttribute('popover', 'manual')
  card.showPopover()
  display('opening')
  animate(1)
  const inside = (event: Event) => event.target instanceof Node && card.contains(event.target)
  window.addEventListener('pointerdown', e => { if (!inside(e)) finish() }, { signal, capture: true })
  window.addEventListener('click', e => { if (!(e.target instanceof Element && e.target.closest('.share'))) finish() }, { signal })
  window.addEventListener('keydown', e => { if (e.key === 'Escape' || e.key === 'Tab') finish() }, { signal, capture: true })
  window.addEventListener('resize', finish, { signal })
  window.addEventListener('blur', finish, { signal })
  window.addEventListener('scroll', e => {
    if (drag?.rail === e.target || inside(e)) return
    if (e.target === document || (e.target instanceof Element && e.target.contains(card))) finish()
  }, { signal, capture: true })
  window.addEventListener('popstate', finish, { signal })
  return {
    card, finish,
    enter() { if (closing && !drag) animate(1) },
    leave() { if (!closing) animate(0) },
    drag(rail: HTMLElement) {
      if (!rail.contains(card)) return finish()
      drag = { rail, left: rail.scrollLeft }
      animate(0)
    },
  }
}

export const dismissOnDrag = (rail: HTMLElement) => active?.drag(rail)

export function usePosterLift(key: string) {
  const ref = useRef<HTMLDivElement>(null)
  const dismissed = useRef(false)
  const [phase, display] = useState<Phase>('closed')
  useLayoutEffect(() => {
    dismissed.current = false
    const card = ref.current
    if (!card || typeof card.showPopover !== 'function') return
    const scope = new AbortController()
    const { signal } = scope
    let pending = 0, x = 0, y = 0
    const cancel = () => { clearTimeout(pending); pending = 0 }
    const move = (event: PointerEvent) => {
      if (dismissed.current || event.pointerType !== 'mouse' || event.buttons || !event.isPrimary) return
      if (active?.card === card) return active.enter()
      if (pending && Math.hypot(x - event.clientX, y - event.clientY) < 4) return
      cancel()
      x = event.clientX
      y = event.clientY
      pending = window.setTimeout(() => {
        pending = 0
        if (!card.isConnected || !card.matches(':hover') || innerHeight < 300 || card.closest('[inert]')) return
        active?.finish()
        active = lift(card, display)
      }, REST_MS)
    }
    card.addEventListener('pointermove', move, { signal })
    card.addEventListener('pointerdown', cancel, { signal })
    card.addEventListener('pointerleave', () => {
      dismissed.current = false
      cancel()
      if (active?.card === card) active.leave()
    }, { signal })
    return () => {
      cancel()
      scope.abort()
      if (active?.card === card) active.finish()
    }
  }, [key])
  const dismiss = () => {
    dismissed.current = true
    if (active && active.card === ref.current) active.finish()
  }
  return { ref, open: phase !== 'closed', ready: phase === 'open', dismiss }
}
