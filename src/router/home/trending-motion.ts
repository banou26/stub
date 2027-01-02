type Point = { left: number, right: number, width: number, lean: number }

export const GLIDE_MS = 720
export const glide = 'cubic-bezier(.3, .1, .1, 1)'

// With only two titles, a wing on either side would show the same neighbour twice.
export const panelSides = (width: number, count: number) =>
  count < 3 ? 0 : width > 650 && count >= 5 ? 2 : 1

/** Every pair of neighbours shares an edge. All positions beyond the last visible
 * one collapse onto the same outside edge, including during rapid reversals. */
export const panel = (width: number, sides: number, position: number, peek = 0): Point => {
  if (!sides) return { left: position > 0 ? width : 0, right: position < 0 ? 0 : width, lean: 0, width }
  const lean = width * (sides === 1 ? .0375 : .0275)
  const gap = Math.max(2, Math.min(7, width * .0029))
  const wing = width * (sides === 1 ? .168 : .23)
  const outer = width * .104
  const start = -lean - gap
  const edges = sides === 1 ? [start, wing, width - wing, width - start]
    : [start, outer, wing, width - wing, width - outer, width - start]
  const edge = (n: number) => {
    const i = Math.max(0, Math.min(edges.length - 1, n + sides))
    return edges[i]! - (peek && n === (peek < 0 ? peek + 1 : peek) ? Math.sign(peek) * width * .02 : 0)
  }
  return { left: edge(position) + gap / 2, right: edge(position + 1) - gap / 2, lean, width: width - 2 * wing + 2 * lean - gap }
}

const mix = (x: number, y: number, t: number) => x + (y - x) * t
const px = (x: number) => x.toFixed(3) + 'px'

type Layout = { width: number, sides: number, direction: number }

const frame = ({ width, sides, direction }: Layout, offset: number, drag = 0, peek = 0) => {
  const position = direction * offset
  const other = position - Math.sign(drag)
  const a = panel(width, sides, position, peek), b = panel(width, sides, other)
  const t = Math.abs(drag)
  const left = mix(a.left, b.left, t), right = mix(a.right, b.right, t)
  const middle = (left + right) / 2
  const focus = mix(Number(position === 0), Number(other === 0), t)
  const top = a.lean
  // Keep a still at a constant scale. Reveal it with the cut and bring its
  // subject from the centre of a sliver to the open area beside the words.
  const x = middle - a.width * .5
  const markStart = Math.max(0, left - top * .68)
  const markEnd = Math.min(width, right - top * .68)
  const markWidth = Math.min(width * .105, Math.max(0, markEnd - markStart) * .74)
  const mark = (markEnd + markStart) / 2
  return {
    clipPath: `polygon(${px(left + top)} 0,${px(right + top)} 0,${px(right - top)} 100%,${px(left - top)} 100%)`,
    picture: `translateX(${px(x)})`,
    mark: `translateX(calc(${px(mark)} - 50%)) scale(${markWidth / (width * .105)})`,
    dim: String((1 - focus) * (position === peek ? .2 : Math.abs(position) > 1 ? 1 : .78)),
    logo: String(position === 0 ? Math.max(0, 1 - focus * 2) : Math.max(0, 1 - focus * 2.5)),
    width: px(a.width),
  }
}

type Move = { from: number, to: number, duration: number, drag?: number, peek?: number }

/** Explicitly synchronise the cuts. CSS transitions shorten a reversed move
 * independently for each element, briefly opening gaps between the pictures. */
export const positionPanels = (track: HTMLElement, layout: Layout, { from, to, duration, drag, peek }: Move) => {
  if (!layout.width) return
  const moves: (() => void)[] = []
  const time = document.timeline?.currentTime
  for (const plane of track.querySelectorAll<HTMLElement>('[data-plane]')) {
    const index = Number(plane.dataset.plane)
    const before = frame(layout, index - from)
    const next = frame(layout, index - to, drag, peek)
    const picture = plane.querySelector<HTMLElement>('.picture')!
    const mark = plane.querySelector<HTMLElement>('.mark')!
    const shade = plane.querySelector<HTMLElement>('.shade')!
    const change = (el: HTMLElement, prop: 'clipPath' | 'transform' | 'opacity', start: string, end: string, delay = 0) => {
      const old = duration && el.style[prop] ? getComputedStyle(el)[prop] : start
      moves.push(() => {
        el.style[prop] = end
        if (!duration || old === end) return
        const animation = el.animate([{ [prop]: old }, { [prop]: end }], {
          duration: prop === 'opacity' ? Math.min(duration, el === mark ? 200 : 440) : duration,
          easing: glide, delay, fill: 'backwards',
        })
        if (time != null) animation.startTime = time
      })
    }
    change(plane, 'clipPath', before.clipPath, next.clipPath)
    change(picture, 'transform', before.picture, next.picture)
    change(mark, 'transform', before.mark, next.mark)
    change(shade, 'opacity', before.dim, next.dim)
    change(mark, 'opacity', before.logo, next.logo, index === from && from !== to ? 220 : 0)
    moves.push(() => { picture.style.width = next.width })
  }
  for (const animation of track.getAnimations({ subtree: true })) animation.cancel()
  for (const run of moves) run()
}
