import { describe, expect, test } from 'vite-plus/test'

import { MAX_PICKS } from '../../../src/widget-picks/data'
import { PADDING, shelfLayout } from '../../../src/widget-picks/layout'

// The shelf's arithmetic at the panel widths a Social page gives (the design record's measures): 648 px beside the
// Links rail and 910 without it on a computer, 1,108 in the holder's preview, 312 on a 390 px phone and 242 on a
// 320 px one, 300 in the holder's phone preview. An older Social draws its frame's 1 px border inside that width, so
// each is read as the document is too, 2 px narrower.
const COMPUTERS = [648, 910, 1_108]
const PHONES = [312, 300, 242]
const both = (widths: number[]) => widths.flatMap(width => [width, width - 2])

const rows = (count: number, columns: number) => Math.ceil(count / columns)

describe('1 to 3 picks', () => {
  test('are cards, the cover with the whole title beside it, on a computer', () => {
    for (const width of both(COMPUTERS)) {
      for (const count of [1, 2, 3]) {
        expect(shelfLayout(width, count), `${count} at ${width}`).toEqual({ kind: 'cards', columns: count, cover: 112, gap: 12 })
      }
    }
  })

  test('are one card with a 96 px cover on a phone, and tiles from 2', () => {
    for (const width of both(PHONES)) {
      expect(shelfLayout(width, 1)).toEqual({ kind: 'cards', columns: 1, cover: 96, gap: 12 })
      expect(shelfLayout(width, 2).kind).toBe('tiles')
      expect(shelfLayout(width, 3)).toMatchObject({ kind: 'tiles', columns: 3 })
    }
  })
})

describe('from 4 picks, tiles', () => {
  test('12 picks are 6 and 6 at every computer width, 4, 4 and 4 on a phone, and 3 a row on a 242 px panel', () => {
    for (const width of both(COMPUTERS)) expect(shelfLayout(width, 12), `${width}`).toMatchObject({ kind: 'tiles', columns: 6 })
    for (const width of both([312, 300])) expect(shelfLayout(width, 12), `${width}`).toMatchObject({ kind: 'tiles', columns: 4 })
    for (const width of both([242])) expect(shelfLayout(width, 12), `${width}`).toMatchObject({ kind: 'tiles', columns: 3 })
  })

  test('6 picks are one row of 6 on a computer, and two of 3 on a phone', () => {
    for (const width of both(COMPUTERS)) expect(shelfLayout(width, 6)).toMatchObject({ columns: 6 })
    for (const width of both(PHONES)) expect(shelfLayout(width, 6)).toMatchObject({ columns: 3 })
  })

  test('take as few rows as the tiles allow, as even as they can be', () => {
    for (const width of [...both(COMPUTERS), ...both(PHONES), 420, 560, 800]) {
      for (let count = 4; count <= MAX_PICKS; count++) {
        const { kind, columns } = shelfLayout(width, count)
        if (kind !== 'tiles') continue
        const most = shelfLayout(width, 60).columns
        expect(rows(count, columns), `${count} at ${width}`).toBe(Math.ceil(count / Math.max(most, columns)))
        // the fewest columns that keep those rows, so the last row is as full as it can be: 7 picks are 4 and 3, not 6 and 1
        expect(columns === 1 || Math.ceil(count / (columns - 1)) > rows(count, columns), `${count} at ${width}`).toBe(true)
      }
    }
  })

  test('fit the frame\'s width, a computer\'s from 96 to 115 px, a phone\'s at least 60', () => {
    for (const width of [...both(COMPUTERS), ...both(PHONES)]) {
      for (let count = 4; count <= MAX_PICKS; count++) {
        const { columns, cover, gap } = shelfLayout(width, count)
        expect(columns * cover + (columns - 1) * gap, `${count} at ${width}`).toBeLessThanOrEqual(width - 2 * PADDING)
        if (width >= 420) {
          expect(cover, `${count} at ${width}`).toBeGreaterThanOrEqual(96)
          expect(cover, `${count} at ${width}`).toBeLessThanOrEqual(115)
        } else {
          expect(cover, `${count} at ${width}`).toBeGreaterThanOrEqual(60)
        }
      }
    }
  })

  test('a computer\'s 12 tiles are 96 px beside the Links rail and 115 without it', () => {
    expect(shelfLayout(648, 12).cover).toBeCloseTo(96.33, 1)
    expect(shelfLayout(910, 12).cover).toBe(115)
    expect(shelfLayout(312, 12).cover).toBeCloseTo(67, 0)
    expect(shelfLayout(242, 12).cover).toBeCloseTo(68.67, 1)
  })
})
