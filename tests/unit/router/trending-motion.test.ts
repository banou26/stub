import { expect, test } from 'vite-plus/test'
import { panel } from '../../../src/router/home/trending-motion'

test.each([320, 390, 650, 651, 728, 1280, 1920])('all diagonal cuts share a boundary at %i px', width => {
  const sides = width > 650 ? 2 : 1
  const gap = Math.max(2, Math.min(7, width * .0029))
  const first = panel(width, sides, -sides)
  const center = panel(width, sides, 0)
  const last = panel(width, sides, sides)
  expect(first.left + first.lean).toBeLessThanOrEqual(0)
  expect(last.right - last.lean).toBeGreaterThanOrEqual(width)
  expect((center.left + center.right) / 2).toBeCloseTo(width / 2)
  expect(center.right - center.left).toBeGreaterThan(width / 2)
  for (let peek = -sides; peek <= sides; peek++) {
    for (let i = -sides - 1; i <= sides; i++) {
      const before = panel(width, sides, i, peek)
      const after = panel(width, sides, i + 1, peek)
      expect(after.left - before.right).toBeCloseTo(gap)
      expect(after.lean).toBe(before.lean)
    }
  }
  // A jump can bring panels back in from beyond either edge during a reversal.
  expect(panel(width, sides, sides + 3)).toEqual(panel(width, sides, sides + 1))
  expect(panel(width, sides, -sides - 3)).toEqual(panel(width, sides, -sides - 1))
})
