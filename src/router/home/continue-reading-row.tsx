import type { RowCellProps } from './card-row'

import { useMemo } from 'preact/hooks'
import { useIntl } from 'react-intl'
import { useSubscription } from 'urql'

import { Medium } from '../../generated/graphql'
import { VIEWER_LISTS } from '../../components/viewer-lists-query'
import RowTitle from './row-title'
import CardRow from './card-row'
import { ListedCard, cellStyle, rowStyle } from './new-episodes-row'
import { booksRead } from './new-episodes'
import { inReadingCategory, type ReadingCategory } from '../search/params'

type Book = ReturnType<typeof useBooks>[number]

const useBooks = (section?: ReadingCategory) => {
  const [{ data }] = useSubscription({ query: VIEWER_LISTS, variables: { medium: Medium.Book } })
  return useMemo(() => {
    const books = booksRead(data?.viewerLists?.rows ?? [])
    return section ? books.filter(({ work }) => inReadingCategory(section, work)) : books
  }, [data, section])
}

const Cell = ({ style, columnIndex, card, books }: RowCellProps<{ books: Book[] }>) => {
  const intl = useIntl()
  const book = books[columnIndex]
  return book
    ? (
      <ListedCard work={book.work} style={cellStyle(style, card)}>
        <span>{intl.formatMessage({ id: 'Chapter {number}', defaultMessage: 'Chapter {number}' }, { number: book.next })}</span>
      </ListedCard>
    )
    : null
}

/**
 * Home's row of every book the viewer is reading (./new-episodes.ts `booksRead`), each card naming its next chapter and
 * opening its preview. Read off the reading lists alone, so nothing is asked of a reading platform and a card can name a
 * chapter not out yet. Nothing at all while none. Its heading opens nothing: no page lists them all.
 */
const ContinueReading = ({ section }: { section?: ReadingCategory }) => {
  const intl = useIntl()
  const books = useBooks(section)
  return books.length
    ? (
      <section css={rowStyle} className='home-row'>
        <RowTitle title={intl.formatMessage({ id: 'Continue reading', defaultMessage: 'Continue reading' })}/>
        <CardRow name='continue-reading' count={books.length} cell={Cell} cellProps={{ books }}/>
      </section>
    )
    : null
}

export default ContinueReading
