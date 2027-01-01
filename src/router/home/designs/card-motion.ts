export const motions = { expand: 'Expand', split: 'Split', lift: 'Lift' } as const
export type Motion = keyof typeof motions
export type Timing = { motion: Motion, delay: number, slow: boolean }
export type Face = { motion: Motion, cover: string }

export function timingOf(query: string): Timing {
  const params = new URLSearchParams(query)
  const name = params.get('motion')
  const delay = params.get('delay')
  return {
    motion: name && Object.hasOwn(motions, name) ? name as Motion : 'expand',
    delay: delay === '0' || delay === '160' ? Number(delay) : 80,
    slow: params.get('slow') === '1',
  }
}

type Box = Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>
const clamp = (n: number, lower: number, upper: number) => Math.max(lower, Math.min(n, upper))

/** Keep the enlarged poster over its slot and inside the usable window, including at either end of a shelf. */
export function bounds(box: Box, requested: Motion, width: number, height: number, ceiling: number) {
  const pad = Math.max(8, Math.min(width * 0.025, 24))
  const room = width - 2 * pad
  const tall = Math.max(1, height - ceiling - pad)
  const midX = box.left + box.width / 2
  const midY = box.top + box.height / 2
  const side = midX <= width / 2 ? 'right' : 'left'
  const motion = requested
  const spine = Math.min(box.width, Math.round(room * .34))
  const split = motion === 'split'
  const lift = motion === 'lift'
  const w = Math.min(room, split ? spine + Math.max(300, (box.height - 104) * 16 / 9)
    : lift ? 566 : Math.max(340, Math.min(700, (tall - 114) * 16 / 9)))
  const h = Math.min(tall, split ? Math.max(244, box.height) : lift ? Math.max(box.height, w * .69) : w * 9 / 16 + 114)
  const x = split ? (side === 'right' ? box.left : box.left + box.width - w) : midX - w / 2
  const y = lift ? box.top + box.height - h - 10 : midY - h / 2
  return {
    left: clamp(x, pad, width - w - pad), top: clamp(y, ceiling, height - h - pad),
    width: w, height: h, side, motion, spine,
  }
}

const eligible = (pointer: PointerEvent) => pointer.isPrimary && pointer.pointerType === 'mouse'
const threshold = 5
const mix = (a: number, b: number, p: number) => a + (b - a) * p

/** The poster stays in the grid's DOM. The top layer lets it grow past its scroller's clip. */
function expandCard(card: HTMLElement, timing: Timing, face: (value: Face | null) => void) {
  const original = card.getBoundingClientRect()
  const header = document.querySelector('header')?.getBoundingClientRect().bottom ?? 0
  const end = bounds(original, timing.motion, innerWidth, innerHeight, Math.max(10, header + 8))
  const cover = getComputedStyle(card).backgroundImage
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
  const duration = reduced ? 0 : (timing.slow ? 3 : 1) * (end.motion === 'split' ? 260 : end.motion === 'lift' ? 245 : 290)
  let frame = 0, progress = 0, closed = false, folding = false
  const style = card.style
  const variable = (key: string, val: number) => style.setProperty('--mc-' + key, val + 'px')
  const draw = (p: number) => {
    progress = p
    // Lift clears the row vertically first, then opens out into its wide still.
    const horizontal = end.motion === 'lift' ? p * p : p
    const vertical = end.motion === 'lift' ? 1 - (1 - p) ** 3 : p
    variable('left', mix(original.left, end.left, horizontal))
    variable('top', mix(original.top, end.top, vertical))
    variable('width', mix(original.width, end.width, horizontal))
    variable('height', mix(original.height, end.height, vertical))
    if (end.motion === 'split') variable('spine', mix(original.width, end.spine, p))
    style.setProperty('--mc-front', String(clamp((p - .18) / .72, 0, 1)))
    style.setProperty('--mc-copy', String(clamp((p - .45) / .55, 0, 1)))
  }
  const finish = () => {
    if (closed) return
    closed = true
    cancelAnimationFrame(frame)
    if (card.matches(':popover-open')) card.hidePopover()
    card.removeAttribute('popover')
    delete card.dataset.expanded
    delete card.dataset.edge
    delete card.dataset.folding
    for (const key of ['left', 'top', 'width', 'height', 'front', 'copy', 'spine', 'panel']) style.removeProperty('--mc-' + key)
    face(null)
  }
  const animate = (to: 0 | 1) => {
    cancelAnimationFrame(frame)
    folding = !to
    card.toggleAttribute('data-folding', folding)
    const from = progress
    const start = performance.now()
    const ms = duration * Math.abs(to - from) * (to ? 1 : .72)
    const step = (now: number) => {
      if (!card.isConnected) return finish()
      const t = ms ? clamp((now - start) / ms, 0, 1) : 1
      draw(mix(from, to, 1 - (1 - t) ** 3))
      if (t < 1) frame = requestAnimationFrame(step)
      else if (!to) finish()
    }
    step(start)
  }
  card.dataset.expanded = end.motion
  card.dataset.edge = end.side
  variable('panel', end.width - (end.motion === 'split' ? end.spine : 0))
  draw(0)
  card.setAttribute('popover', 'manual')
  card.showPopover()
  face({ motion: end.motion, cover })
  animate(1)
  return {
    card, finish, get closed() { return closed },
    fold: () => { if (!closed && !folding) animate(0) },
    reopen: () => { if (!closed && folding) animate(1) },
  }
}

type Press = { id: number, x: number, y: number, left: number, rail: HTMLElement, dragging: boolean }

/** The row, not a virtualized poster, owns a mouse press until release or cancellation. */
export function attachMotion(root: HTMLElement, timing: Timing, paint: (card: HTMLElement, value: Face | null) => void) {
  const scope = new AbortController()
  const { signal } = scope
  const capture = { capture: true, signal }
  let active: ReturnType<typeof expandCard> | undefined
  let pressed: Press | undefined
  let pending: HTMLElement | undefined
  let pendingX = 0, pendingY = 0
  let cancelClick = false
  let timer = 0
  let demo = 0
  let rest: { x: number, y: number } | undefined
  const cancel = () => {
    clearTimeout(timer)
    pending = undefined
  }
  const close = () => {
    cancel()
    clearTimeout(demo)
    active?.finish()
    active = undefined
  }
  const release = () => {
    const down = pressed
    pressed = undefined
    if (!down) return
    if (down.rail.hasPointerCapture(down.id)) down.rail.releasePointerCapture(down.id)
    delete down.rail.dataset.dragging
    if (down.dragging) cancelClick = true
  }
  const reset = () => { release(); close(); rest = undefined }
  const itemAt = (target: EventTarget | null) =>
    target instanceof Element && root.contains(target) ? target.closest<HTMLElement>('[data-motion-card]') : null
  const show = (card: HTMLElement) => {
    close()
    if (card.isConnected && typeof card.showPopover === 'function') active = expandCard(card, timing, value => paint(card, value))
  }
  const move = (e: PointerEvent) => {
    if (!eligible(e)) return
    const down = pressed
    if (down) {
      if (e.pointerId !== down.id) return
      if (!(e.buttons & 1)) return reset()
      const dx = e.clientX - down.x
      if (!down.dragging) {
        if (Math.abs(dx) < threshold || Math.abs(dx) < Math.abs(e.clientY - down.y)) return
        down.dragging = true
        down.rail.setPointerCapture(down.id)
        down.rail.dataset.dragging = ''
        close()
      }
      down.rail.scrollLeft = down.left - dx
      return
    }
    if (e.buttons) return
    const card = itemAt(e.target)
    if (active?.closed) active = undefined
    if (active && card === active.card) {
      cancel()
      active.reopen()
      return
    }
    active?.fold()
    if (!card || innerHeight < 300 || !card.showPopover) return cancel()
    if (rest && Math.hypot(e.clientX - rest.x, e.clientY - rest.y) < 4) return
    rest = undefined
    if (pending === card && Math.hypot(e.clientX - pendingX, e.clientY - pendingY) < 4) return
    cancel()
    pending = card
    pendingX = e.clientX
    pendingY = e.clientY
    const ready = () => {
      pending = undefined
      if (!pressed && card.matches(':hover')) show(card)
    }
    if (timing.delay) timer = window.setTimeout(ready, timing.delay)
    else ready()
  }
  window.addEventListener('pointermove', move, capture)
  window.addEventListener('pointerdown', e => {
    cancelClick = false
    cancel()
    if (!eligible(e) || e.button !== 0 || e.altKey || e.metaKey || e.ctrlKey || e.shiftKey || !(e.target instanceof Element)) return
    if (!root.contains(e.target) || e.target.closest('button, input, select, [role="button"]')) {
      if (!active?.card.contains(e.target)) close()
      return
    }
    const rail = e.target.closest('.list-container')?.querySelector<HTMLElement>('.virtual-list')
    if (!rail || !rail.contains(e.target)) return
    pressed = { id: e.pointerId, x: e.clientX, y: e.clientY, left: rail.scrollLeft, rail, dragging: false }
  }, capture)
  window.addEventListener('pointerup', e => {
    if (e.pointerId !== pressed?.id) return
    rest = { x: e.clientX, y: e.clientY }
    release()
  }, capture)
  window.addEventListener('click', e => {
    if (cancelClick && e.detail) {
      cancelClick = false
      e.preventDefault()
      e.stopImmediatePropagation()
    }
  }, capture)
  root.addEventListener('dragstart', e => {
    if (pressed) e.preventDefault()
  }, capture)
  window.addEventListener('pointercancel', e => { if (e.pointerId === pressed?.id) reset() }, capture)
  window.addEventListener('lostpointercapture', e => { if (e.pointerId === pressed?.id) reset() }, capture)
  window.addEventListener('pointerout', e => {
    if (e.relatedTarget == null && !pressed) { cancel(); active?.fold() }
  }, capture)
  window.addEventListener('keydown', e => {
    if (e.key === 'Escape' || e.key === 'Tab') reset()
  }, capture)
  window.addEventListener('blur', reset, { signal })
  window.addEventListener('resize', reset, { signal })
  window.addEventListener('scroll', e => {
    if (!(e.target instanceof Node) || !active?.card.contains(e.target)) close()
  }, capture)
  window.addEventListener('click', e => {
    if (e.target instanceof Element && e.target.closest('[data-show-motion]')) {
      const row = root.querySelector('[data-motion-card]')?.closest('.list-container')
      if (!row) return
      const distance = (card: HTMLElement) => {
        const box = card.getBoundingClientRect()
        return Math.abs(box.left + box.width / 2 - innerWidth / 2)
      }
      const center = [...row.querySelectorAll<HTMLElement>('[data-motion-card]')].sort((a, b) => distance(a) - distance(b))[0]
      if (!center) return
      show(center)
      demo = window.setTimeout(() => active?.fold(), timing.slow ? 2400 : 1500)
      return
    }
    if (itemAt(e.target) && !(e.target as Element).closest('button')) close()
  }, { signal })
  return () => { scope.abort(); reset() }
}
