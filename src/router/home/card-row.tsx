import type { CSSProperties } from 'react'
import type { GridProps } from 'react-window'

import { css } from '@emotion/react'
import { Grid, useGridCallbackRef } from 'react-window'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'preact/compat'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useIntl } from 'react-intl'

import Draggable from '../../components/draggable'
import { LANDSCAPE_BOX } from '../../components/media-title'
import { readSize, watchSize } from '../../utils/appearance'
import { dismissOnDrag } from './poster-lift'
import { rowLeft, showRow } from '../scroll-reset'

/** A home row card's size in CSS px. */
export type RowCard = { width: number, height: number }
export const ROW_CARD: RowCard = { width: 250, height: 350 }
export const PHONE_ROW_CARD: RowCard = { width: 150, height: 210 }
export const LANDSCAPE_CARD: RowCard = LANDSCAPE_BOX
export const PHONE_LANDSCAPE_CARD: RowCard = { width: 260, height: 150 }
const GAP = 10
const PHONE = '(max-width: 768px)'

const style = css`
  position: relative;

  .card.category-item[data-expanded] {
    position: fixed !important;
    inset: var(--lift-y) auto auto var(--lift-x) !important;
    width: var(--lift-width) !important;
    height: var(--lift-height) !important;
    transform: none !important;
    translate: none;
    max-width: none;
    max-height: none;
    margin: 0 !important;
    padding: 0;
    border: 0;
    color: #fff;
    box-shadow: 0 14px 60px rgb(0 0 0 / calc(.5 * var(--lift-art))), 0 0 0 1px rgb(255 255 255 / calc(.13 * var(--lift-art)));

    &::backdrop { background: transparent; pointer-events: none; }
    &[data-folding], &[data-folding] * { pointer-events: none; }
    & > :is(.information, .kind-tag, .bar, [data-friends]) { opacity: calc(1 - var(--lift-art)); }
  }

  & > .scroll-button {
    position: absolute;
    top: 50%;
    transform: translateY(-50%);
    width: 60px;
    height: 60px;
    background: rgba(0, 0, 0, 0.7);
    border: none;
    border-radius: 2.5rem;
    color: white;
    font-size: 24px;
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
    transition: background 0.2s ease;
    &:hover {
      background: rgba(0, 0, 0, 0.9);
    }
    &:focus-visible {
      outline: 2px solid #fff;
      outline-offset: 2px;
    }
    &.previous {
      inset-inline-start: 20px;
    }
    &.next {
      inset-inline-end: 20px;
    }
  }

  & > div > .virtual-list {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(250px, 1fr));
    grid-gap: 1rem;
    padding-bottom: 0.5rem;
    scrollbar-width: thin;
    scrollbar-color: var(--stub-muted, rgb(134, 132, 141)) var(--stub-background, rgb(15, 15, 15));
  }

  @media ${PHONE} {
    & > .scroll-button {
      display: none;
    }
  }
`

/** The card size for the viewport, following it as it crosses the phone width. */
export const useRowCard = (landscape = false): RowCard => {
  const query = useMemo(() => globalThis.matchMedia?.(PHONE), [])
  const [phone, setPhone] = useState(() => query?.matches ?? false)
  useEffect(() => {
    if (!query) return
    const change = () => setPhone(query.matches)
    query.addEventListener('change', change)
    return () => query.removeEventListener('change', change)
  }, [query])
  const size = useSyncExternalStore(watchSize, readSize)
  const card = landscape ? (phone ? PHONE_LANDSCAPE_CARD : LANDSCAPE_CARD) : (phone ? PHONE_ROW_CARD : ROW_CARD)
  return useMemo(() => size === 100 ? card : {
    width: Math.round(card.width * size / 100),
    height: Math.round(card.height * size / 100),
  }, [card, size])
}

/** What a row draws in each cell: `style` places the cell, `card` is its size. */
export type RowCellProps<P> = P & { style: CSSProperties, columnIndex: number, card: RowCard }

/**
 * A home row's cards in one line, dragged with the pointer to scroll and stepped with the arrows on either side,
 * drawing only the cells in view. Every home row scrolls through this one, so they all move alike. `name` tells the
 * rows apart, so that Back draws each one again where the viewer left it.
 */
export const CardRow = <P extends object>(
  { name, count, cell, cellProps, landscape }: { name: string, landscape?: boolean, count: number, cell: (props: RowCellProps<P>) => JSX.Element | null, cellProps: P }
) => {
  const intl = useIntl()
  const card = useRowCard(landscape)
  const [visibleStartIndex, setVisibleStartIndex] = useState(0)
  const [visibleEndIndex, setVisibleEndIndex] = useState(0)
  const [grid, setGrid] = useGridCallbackRef(null)

  // Put back again each time cards are drawn, since a listing still arriving may not reach that far yet, until the
  // viewer moves the row. `applied` is where this row put itself, which tells its own scroll from theirs.
  const restore = useRef(rowLeft(name))
  const applied = useRef<number>(undefined)
  useLayoutEffect(() => {
    const element = grid?.element
    if (!element || restore.current === undefined) return
    element.scrollLeft = restore.current
    applied.current = element.scrollLeft
  }, [grid, count])
  useEffect(() => showRow(name, () => restore.current ?? grid?.element?.scrollLeft ?? 0), [name, grid])

  const scrollTo = useCallback((direction: 'previous' | 'next') => {
    grid?.scrollToColumn({
      // named, since react-window's automatic alignment reads a right to left row's negative scroll as before its start
      align: direction === 'previous' ? 'start' : 'end',
      index:
        direction === 'previous'
          ? Math.max(visibleStartIndex, 0)
          : visibleEndIndex + 1 >= count ? count - 1 : visibleEndIndex,
      behavior: 'smooth'
    })
  }, [visibleStartIndex, visibleEndIndex, count, grid])

  return (
    <div className='list-container' css={style}>
      <Draggable onDrag={dismissOnDrag}>
        <Grid<P & { card: RowCard }>
          gridRef={setGrid}
          className='virtual-list'
          onScroll={({ currentTarget: { scrollLeft } }) => {
            if (scrollLeft !== applied.current) restore.current = undefined
          }}
          cellComponent={cell}
          cellProps={{ ...cellProps, card } as GridProps<P & { card: RowCard }>['cellProps']}
          columnCount={count}
          columnWidth={card.width + GAP}
          rowCount={1}
          rowHeight={card.height}
          overscanCount={5}
          onCellsRendered={({ columnStartIndex, columnStopIndex }) => {
            setVisibleStartIndex(columnStartIndex)
            setVisibleEndIndex(columnStopIndex)
          }}
        />
      </Draggable>
      <button
        type='button'
        className='scroll-button previous'
        aria-label={intl.formatMessage({ id: 'Previous', defaultMessage: 'Previous' })}
        onClick={() => scrollTo('previous')}
      >
        <ChevronLeft aria-hidden='true' />
      </button>
      <button
        type='button'
        className='scroll-button next'
        aria-label={intl.formatMessage({ id: 'Next', defaultMessage: 'Next' })}
        onClick={() => scrollTo('next')}
      >
        <ChevronRight aria-hidden='true' />
      </button>
    </div>
  )
}

export default CardRow
