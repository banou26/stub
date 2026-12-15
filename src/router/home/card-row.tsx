import type { CSSProperties } from 'react'
import type { GridProps } from 'react-window'

import { css } from '@emotion/react'
import { Grid, useGridCallbackRef } from 'react-window'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'preact/compat'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useIntl } from 'react-intl'

import Draggable from '../../components/draggable'
import { rowLeft, showRow } from '../scroll-reset'

/** A home row card's size in CSS px. */
export type RowCard = { width: number, height: number }
export const ROW_CARD: RowCard = { width: 250, height: 350 }
export const PHONE_ROW_CARD: RowCard = { width: 150, height: 210 }
const GAP = 10
const PHONE = '(max-width: 768px)'

const style = css`
  position: relative;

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
    scrollbar-color: rgb(134, 132, 141) rgb(15, 15, 15);
  }

  @media ${PHONE} {
    & > .scroll-button {
      display: none;
    }

    /* a 15rem card has room for less type than the 25rem one its title was sized for; .virtual-list outranks
       media-title.tsx's own rule, which has the same weight and lands later */
    .virtual-list .card .information {
      padding: 0.5rem 1rem 0;
    }

    .virtual-list .card .information .title {
      font-size: 1.6rem;
    }
  }
`

/** The card size for the viewport, following it as it crosses the phone width. */
export const useRowCard = (): RowCard => {
  const query = useMemo(() => globalThis.matchMedia?.(PHONE), [])
  const [phone, setPhone] = useState(() => query?.matches ?? false)
  useEffect(() => {
    if (!query) return
    const change = () => setPhone(query.matches)
    query.addEventListener('change', change)
    return () => query.removeEventListener('change', change)
  }, [query])
  return phone ? PHONE_ROW_CARD : ROW_CARD
}

const onResize = (change: () => void) => {
  globalThis.addEventListener?.('resize', change)
  return () => globalThis.removeEventListener?.('resize', change)
}
const noResize = () => () => {}

// The same gutters as rowStyle. Fit two cards on a phone and three on a wide screen,
// limiting the width so the thumbnail stays useful on large monitors.
const compactCard = (width: number): RowCard => {
  const space = width - (width <= 768 ? 30 : 200)
  return {
    width: Math.max(140, Math.min(420, Math.floor((space + GAP) / (space < 840 ? 2 : 3)) - GAP)),
    height: width <= 510 ? 100 : 88,
  }
}

/** What a row draws in each cell: `style` places the cell, `card` is its size. */
export type RowCellProps<P> = P & { style: CSSProperties, columnIndex: number, card: RowCard }

/**
 * A home row's cards in one line, dragged with the pointer to scroll and stepped with the arrows on either side,
 * drawing only the cells in view. Every home row scrolls through this one, so they all move alike. `name` tells the
 * rows apart, so that Back draws each one again where the viewer left it.
 */
export const CardRow = <P extends object>(
  { name, count, cell, cellProps, compact }: { name: string, count: number, cell: (props: RowCellProps<P>) => JSX.Element | null, cellProps: P, compact?: boolean }
) => {
  const intl = useIntl()
  const poster = useRowCard()
  const width = useSyncExternalStore(compact ? onResize : noResize, () => globalThis.innerWidth ?? 1024)
  const card = useMemo(() => compact ? compactCard(width) : poster, [compact, width, poster])
  const [visibleStartIndex, setVisibleStartIndex] = useState(0)
  const [visibleEndIndex, setVisibleEndIndex] = useState(0)
  const [isDragging, setIsDragging] = useState(false)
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
      <Draggable isDragging={isDragging} setIsDragging={setIsDragging}>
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
