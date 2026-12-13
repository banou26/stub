import { expect, test } from 'vite-plus/test'

import { franchiseDate, publishedDate } from '../../../../src/sources/anilist/franchise'

// ONE PIECE FILM: GOD VALLEY is dated by its year alone, and Frieren's third season by its year and month (2026-12-13)
test('a graph node keeps its date as far as AniList publishes it', () => {
  expect(publishedDate({ year: 2027, month: null, day: null })).toBe('2027')
  expect(publishedDate({ year: 2027, month: 10, day: null })).toBe('2027-10')
  expect(publishedDate({ year: 2027, month: 4, day: 6 })).toBe('2027-04-06')
  expect(publishedDate({ year: 2027, month: null, day: 6 }), 'a day of no month is no day').toBe('2027')
  expect(publishedDate({ year: null, month: null, day: null })).toBeUndefined()
  expect(publishedDate(null)).toBeUndefined()
})

// the control: a card's date and a recommended franchise's earliest pick still read a full day
test('a card keeps a full day, a missing month or day read as the first', () => {
  expect(franchiseDate({ year: 2027, month: null, day: null })).toBe('2027-01-01')
  expect(franchiseDate({ year: 2027, month: 10, day: null })).toBe('2027-10-01')
  expect(franchiseDate({ year: 2027, month: 4, day: 6 })).toBe('2027-04-06')
  expect(franchiseDate(undefined)).toBeUndefined()
})
