import { expect, test } from 'vite-plus/test'

import { searchFits } from '../../../src/components/header-fit'

const start = { left: 30, right: 400 }
const field = { left: 420, right: 720 }
const actions = { left: 740, right: 1250 }

test('the search needs its 300 px floor or its full placeholder, whichever is wider', () => {
  expect(searchFits(start, field, actions, 1280, 290)).toBe(true)
  expect(searchFits(start, { left: 420, right: 719 }, actions, 1280, 290)).toBe(false)
  expect(searchFits(start, field, actions, 1280, 301)).toBe(false)
  expect(searchFits(start, { left: 420, right: 721 }, actions, 1280, 301)).toBe(true)
})

test('the row must fit inside the window with neither end over the search, in either direction', () => {
  for (const rtl of [false, true]) {
    const fits = (left: typeof start, right: typeof actions) =>
      searchFits(rtl ? right : left, field, rtl ? left : right, 1280, 300)
    expect(fits(start, actions)).toBe(true)
    expect(fits({ ...start, left: -1 }, actions)).toBe(false)
    expect(fits(start, { ...actions, right: 1281 })).toBe(false)
    expect(fits({ ...start, right: 421 }, actions)).toBe(false)
    expect(fits(start, { ...actions, left: 719 })).toBe(false)
  }
})
