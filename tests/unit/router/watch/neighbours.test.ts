import type { Ways } from '../../../../src/router/watch/auto-pick'

import { expect, test } from 'vite-plus/test'

import { neighbours, sourceFor } from '../../../../src/router/watch/neighbours'

const rows = [1, 2, 3]

test('previous is the row before, next the row after only once it is out', () => {
  expect(neighbours(rows, 1, [false, false, true])).toEqual({ previous: 1, next: undefined })
  expect(neighbours(rows, 0, [false, false, true])).toEqual({ previous: undefined, next: 2 })
  expect(neighbours(rows, 2, [false, false, false]), 'the last row').toEqual({ previous: 2, next: undefined })
})

test('an episode missing from the list has neither', () => {
  expect(neighbours(rows, -1, [false, false, false])).toEqual({ previous: undefined, next: undefined })
})

const ways: Ways = {
  builtIn: origin => origin === 'cr',
  signedOut: () => false,
  selfPlaying: origin => origin === 'extsrc',
}
const third = [
  { uri: 'cr:GX3', origin: 'cr', url: 'https://www.crunchyroll.com/watch/GX3' },
  { uri: 'extsrc:b', origin: 'extsrc', url: 'plugin-stream://b' },
  { uri: 'extsrc:c', origin: 'extsrc', url: 'plugin-stream://c' },
]

test('the other episode opens on the origin playing now, a release on its first release', () => {
  expect(sourceFor(third, 'extsrc', ways)).toBe('extsrc:b')
  expect(sourceFor(third, 'cr', ways)).toBe('cr:GX3')
})

test('an origin the other episode lacks, or cannot play there, names no source', () => {
  expect(sourceFor(third, 'amazon', ways)).toBeUndefined()
  expect(sourceFor([{ uri: 'amazon:us', origin: 'amazon', url: 'https://watch.amazon.com/watch?gti=us' }], 'amazon', ways)).toBeUndefined()
  expect(sourceFor(third, undefined, ways)).toBeUndefined()
})
