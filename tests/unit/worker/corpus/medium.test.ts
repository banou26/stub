/**
 * The medium rule cannot move a video answer, because no video case holds a book.
 *
 * Every row of every labelled case is read through `mediumOf`, and every claim target through its
 * origin. The cases holding a BOOK row or a BOOK claim target must be exactly the book cases, so a
 * video case that starts reading BOOK, and a book case that stops, are both loud.
 */
import { expect, test } from 'vite-plus/test'

import { loadCases } from '../../../corpus/run'
import { originOf } from '../../../../src/worker/graph/plugins/ledger'
import { mediumOf } from '../../../../src/worker/graph/plugins/origins'

const BOOK_CASES = [
  'a-film-and-its-manga-share-every-title-and-stay-apart',
  'a-light-novel-and-its-manga-twelve-days-apart-stay-apart',
  'a-manga-from-another-catalogue-never-joins-the-film-by-title',
  'a-manga-id-claiming-to-be-the-film-is-refused',
  'suzume-the-film-and-its-manga-seventeen-days-apart',
]

test('the cases holding a book row or a book claim target are exactly the book cases', () => {
  const holding = loadCases()
    .filter(({ corpusCase }) =>
      corpusCase.rows.some(row => mediumOf(row.origin, row.type) === 'BOOK')
      || corpusCase.claims.some(claim => mediumOf(originOf(claim.handleUri)) === 'BOOK'))
    .map(({ file }) => file.replace(/\.json$/, ''))
  expect(holding).toEqual(BOOK_CASES)
})
