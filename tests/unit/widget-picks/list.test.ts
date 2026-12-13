import { describe, expect, test } from 'vite-plus/test'

import type { AnimePick } from '../../../src/widget-picks/data'

import { added, focusAfterRemove, holds, moved, offerOf, removed } from '../../../src/widget-picks/list'

// What the picker does to the holder's list at each press, before it saves the result.

const picks = (count: number): AnimePick[] => Array.from({ length: count }, (_, index) => [`bx${index + 1}-abcdefghijkl.jpg`, `Work ${index + 1}`])
const FRIEREN: AnimePick = ['bx154587-qQTzQnEJJ3oB.jpg', 'Frieren: Beyond Journey’s End']

describe('Add', () => {
  test('adds a work last', () => {
    expect(added(picks(2), FRIEREN)).toEqual([...picks(2), FRIEREN])
    expect(offerOf(picks(2), FRIEREN)).toBe('add')
  })

  test('a work picked already is Added, by its id whatever its cover or title', () => {
    const list = [...picks(2), [154587, 'Sousou no Frieren'] as AnimePick]
    expect(holds(list, FRIEREN)).toBe(true)
    expect(offerOf(list, FRIEREN)).toBe('added')
    expect(added(list, FRIEREN)).toBe(list)
  })

  test('at 12 picks the 13th is Full and the list stays as it is', () => {
    const twelve = picks(12)
    expect(offerOf(twelve, FRIEREN)).toBe('full')
    expect(added(twelve, FRIEREN)).toBe(twelve)
    expect(offerOf(picks(11), FRIEREN)).toBe('add')
    expect(offerOf(twelve, twelve[3]!)).toBe('added')
  })
})

describe('Move up and Move down', () => {
  test('swap a pick with its neighbour', () => {
    expect(moved(picks(3), 1, -1).map(pick => pick[1])).toEqual(['Work 2', 'Work 1', 'Work 3'])
    expect(moved(picks(3), 1, 1).map(pick => pick[1])).toEqual(['Work 1', 'Work 3', 'Work 2'])
  })

  test('leave the list as it is past either end, or for a pick it does not hold', () => {
    const list = picks(3)
    expect(moved(list, 0, -1)).toBe(list)
    expect(moved(list, 2, 1)).toBe(list)
    expect(moved(list, 5, -1)).toBe(list)
    expect(moved(list, -1, 1)).toBe(list)
  })
})

describe('Remove', () => {
  test('takes the pick out and keeps the others in order', () => {
    expect(removed(picks(3), 1).map(pick => pick[1])).toEqual(['Work 1', 'Work 3'])
  })

  test('hands the focus to the next pick\'s Remove, else the one before, else the search field', () => {
    expect(focusAfterRemove(1, 2)).toBe(1)
    expect(focusAfterRemove(2, 2)).toBe(1)
    expect(focusAfterRemove(0, 0)).toBe(-1)
  })
})
