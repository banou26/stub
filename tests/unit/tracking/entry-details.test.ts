import { expect, test } from 'vite-plus/test'

import { changedFields, draftOf, parseEntryDate } from '../../../src/tracking/entry-details'

test('dates keep the precision supplied, including clearing an existing date', () => {
  expect(parseEntryDate('2027')).toEqual({ year: 2027 })
  expect(parseEntryDate('2027-01')).toEqual({ year: 2027, month: 1 })
  expect(parseEntryDate('2028-02-29')).toEqual({ year: 2028, month: 2, day: 29 })
  expect(parseEntryDate('')).toBeNull()
  for (const date of ['0000', '2027-13', '2027-00', '2027-04-31', '2027-01-00', '2027-02-29', '1', '2027-01-']) {
    expect(parseEntryDate(date), date).toBeUndefined()
  }
})

test('a date edit never normalizes other personal fields or an incomplete date', () => {
  const before = draftOf({
    _id: 'anilist:100', tracker: 'anilist', rewatchCount: 1, startedAt: { year: 2010 }, completedAt: { year: 2011, month: 3 },
    notes: 'first line\nsecond line', isPrivate: true, customLists: ['B', 'A'], favorite: false,
  })
  expect(before.startedAt).toBe('2010')
  expect(before.completedAt).toBe('2011-03')
  expect(changedFields(before, { ...before, customLists: ['A', 'B'] })).toEqual({})
  expect(changedFields(before, { ...before, completedAt: '' })).toEqual({ completedAt: null })
  expect(changedFields(before, { ...before, rewatchCount: '0', isPrivate: false, notes: '', customLists: [], favorite: true }))
    .toEqual({ rewatchCount: 0, isPrivate: false, notes: '', customLists: [], favorite: true })
  for (const rewatchCount of ['-1', '1.4', '', '2147483648']) expect(changedFields(before, { ...before, rewatchCount })).toBeUndefined()
  expect(changedFields(before, { ...before, notes: 'valid', completedAt: '2027-02-29' })).toBeUndefined()
})

test('unavailable fields are omitted even when an edit proposes them', () => {
  const before = draftOf({ _id: 'stub:1', tracker: 'stub' })
  expect(changedFields(before, { ...before, customLists: [], isPrivate: false, favorite: true, notes: '', startedAt: '2026' }))
    .toEqual({ startedAt: { year: 2026 } })
})
