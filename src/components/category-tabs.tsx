import type { MessageDescriptor } from 'react-intl'

import { css } from '@emotion/react'
import { defineMessages, useIntl } from 'react-intl'

import { MediaCategory } from '../generated/graphql'

const LABELS = defineMessages({
  all: { id: 'All#category', defaultMessage: 'All', description: 'category' },
  anime: { id: 'Anime#category', defaultMessage: 'Anime', description: 'category' },
  series: { id: 'Series#category', defaultMessage: 'Series', description: 'category' },
  movies: { id: 'Movies#category', defaultMessage: 'Movies', description: 'category' },
  books: { id: 'Reads#category', defaultMessage: 'Reads', description: 'category' },
})

/** What a tab picks: a category, every book listed (a manga, a webtoon or a one-shot), or everything (`null`). */
export type HomeTab = MediaCategory | 'BOOKS' | null

const TABS: readonly { label: MessageDescriptor, value: HomeTab }[] = [
  { label: LABELS.all, value: null },
  { label: LABELS.anime, value: MediaCategory.Anime },
  { label: LABELS.series, value: MediaCategory.Series },
  { label: LABELS.movies, value: MediaCategory.Movie },
  { label: LABELS.books, value: 'BOOKS' },
]

const style = css`
  display: flex;
  flex-wrap: wrap;
  gap: 0.6rem;

  .tab {
    padding: 0.5rem 1.3rem;
    border-radius: 2rem;
    border: 1px solid rgba(255, 255, 255, 0.15);
    background: rgba(0, 0, 0, 0.76);
    color: rgba(255, 255, 255, 0.6);
    font-size: 1.4rem;
    cursor: pointer;
    transition: color 0.15s, background-color 0.15s, border-color 0.15s;
  }

  .tab:hover { color: rgba(255, 255, 255, 0.9); }

  .tab.active {
    background: #fff;
    color: #000;
    border-color: #fff;
  }
`

type Props = {
  value: HomeTab
  onChange: (value: HomeTab) => void
}

const CategoryTabs = ({ value, onChange }: Props) => {
  const intl = useIntl()
  return (
    <div css={style}>
      {TABS.map(tab => (
        <button
          key={tab.label.id}
          className={value === tab.value ? 'tab active' : 'tab'}
          aria-pressed={value === tab.value}
          onClick={() => onChange(tab.value)}
        >
          {intl.formatMessage(tab.label)}
        </button>
      ))}
    </div>
  )
}

export default CategoryTabs
