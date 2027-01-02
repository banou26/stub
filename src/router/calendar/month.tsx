import type { Day } from './model'

import { css } from '@emotion/react'
import { useLayoutEffect, useRef } from 'preact/hooks'
import { useIntl } from 'react-intl'

import { NAME_LIST } from '../../i18n'
import { addDays, dateOf, dayOf, SPAN } from './model'
import { canSelect } from './navigation'
import View from './view'

const COVERS = 3

const style = css`
  display: grid;
  grid-template-columns: minmax(0, 1fr) 46rem;
  gap: 2.4rem;
  align-items: start;

  .month {
    min-width: 0;
    display: grid;
    grid-template-columns: repeat(7, minmax(0, 1fr));
    gap: 0.6rem;
  }

  .weekday {
    overflow-wrap: anywhere;
    padding: 0 0.6rem 0.4rem;
    font-size: 1.3rem;
    font-weight: 600;
    color: var(--stub-muted, rgba(255, 255, 255, 0.65));
  }

  .cell {
    min-width: 0;
    scroll-margin-block-start: var(--calendar-sticky-top);
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 0.6rem;
    min-height: 11.6rem;
    padding: 0.8rem;
    border: 1px solid transparent;
    border-radius: 1rem;
    background: var(--stub-surface, rgb(22, 22, 24));
    color: var(--stub-text, #fff);
    font: inherit;
    text-align: start;
    cursor: pointer;

    &:hover { background: var(--stub-control, rgb(32, 32, 35)); }
    &:focus-visible {
      outline: 2px solid var(--stub-text, rgba(255, 255, 255, 0.8));
      outline-offset: 2px;
    }
    &[aria-pressed='true'] {
      border-color: var(--stub-muted, #fff);
    }
    &:disabled { cursor: default; }
    &.other {
      background: var(--stub-surface, rgb(17, 17, 18));
      color: var(--stub-muted, rgba(255, 255, 255, 0.65));
    }
  }

  .date {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 2.8rem;
    height: 2.8rem;
    border-radius: 1.4rem;
    font-size: 1.4rem;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }

  .today .date {
    background: #fff;
    color: #000;
  }

  .covers {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    width: 100%;
  }

  .thumb {
    min-width: 0;
    width: 2.8rem;
    aspect-ratio: 5 / 7;
    border-radius: 0.4rem;
    background: rgb(45, 45, 48) center / cover no-repeat;
  }

  .total {
    display: none;
  }

  .count {
    flex-shrink: 0;
    font-size: 1.3rem;
    font-weight: 700;
    color: var(--stub-text, rgba(255, 255, 255, 0.85));
  }

  .agenda {
    min-width: 0;
    max-width: 84rem;
    padding: 1.2rem;
    border-radius: 1.2rem;
    background: var(--stub-surface, rgb(22, 22, 24));
  }

  @media (max-width: 1400px) {
    grid-template-columns: minmax(0, 1fr);
  }

  @media (max-width: 768px) {
    .month { gap: 0.3rem; }
    .weekday { padding: 0 0 0.2rem; text-align: center; font-size: 1.2rem; }
    .cell {
      align-items: center;
      min-height: 6.4rem;
      padding: 0.4rem 0.2rem;
      gap: 0.2rem;
    }
    .covers { justify-content: center; }
    .thumb, .count { display: none; }
    .total {
      display: block;
      font-size: 1.2rem;
      font-weight: 700;
      color: var(--stub-text, rgba(255, 255, 255, 0.85));
    }
    .agenda { padding: 0.8rem 0.4rem; }
  }
`

type Props = {
  days: readonly Day[]
  selected: number
  select: (day: number) => void
  now: number
  settled: boolean
  incomplete: boolean
}

/** The selected date is the grid's single Tab stop. Arrow keys move by a day or a week, even across months. */
const Month = ({ days, selected, select, now, settled, incomplete }: Props) => {
  const intl = useIntl()
  const today = dayOf(now)
  const month = new Date(selected).getMonth()
  const chosen = days.find(({ day }) => day === selected)!
  const grid = useRef<HTMLDivElement>(null)
  const moving = useRef(false)
  useLayoutEffect(() => {
    if (moving.current) grid.current?.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus()
    moving.current = false
  }, [selected])

  const move = (event: KeyboardEvent) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    const right = getComputedStyle(grid.current!).direction === 'rtl' ? -1 : 1
    const distance = event.key === 'ArrowLeft' ? -right : event.key === 'ArrowRight' ? right
      : event.key === 'ArrowUp' ? -SPAN : event.key === 'ArrowDown' ? SPAN : 0
    if (!distance) return
    event.preventDefault()
    const target = addDays(selected, distance)
    if (!canSelect(target)) return
    moving.current = true
    select(target)
  }

  return (
    <div css={style}>
      <div className="month" ref={grid} onKeyDown={move} aria-busy={settled ? undefined : 'true'}>
        {days.slice(0, SPAN).map(({ day }) => <span key={day} className="weekday" aria-hidden="true">{intl.formatDate(day, { weekday: 'short' })}</span>)}
        {days.map(({ day, releases }) => {
          const other = month !== new Date(day).getMonth()
          const label = intl.formatDate(day, { dateStyle: 'full' })
          const count = releases.length || (settled && !incomplete)
            ? intl.formatMessage({ id: '{count, plural, one {{count} episode} other {{count} episodes}}', defaultMessage: '{count, plural, one {{count} episode} other {{count} episodes}}' }, { count: releases.length })
            : undefined
          return (
            <button
              type="button"
              key={day}
              className={['cell', day === today && 'today', other && 'other'].filter(Boolean).join(' ')}
              data-day={dateOf(day)}
              aria-pressed={day === selected}
              aria-current={day === today ? 'date' : undefined}
              aria-label={count ? intl.formatList([label, count], NAME_LIST) : label}
              tabIndex={day === selected ? 0 : -1}
              disabled={!canSelect(day)}
              onClick={() => select(day)}
            >
              <span className="date">{intl.formatNumber(new Date(day).getDate())}</span>
              {releases.length > 0 && (
                <span className="covers" aria-hidden="true">
                  {releases.slice(0, COVERS).map(({ cover, uri, episode }) => (
                    <span key={`${uri} ${episode}`} className="thumb" style={cover ? { backgroundImage: `url(${JSON.stringify(cover)})` } : undefined}/>
                  ))}
                  {releases.length > COVERS && <span className="count">{intl.formatNumber(releases.length - COVERS, { signDisplay: 'always' })}</span>}
                  <span className="total">{intl.formatNumber(releases.length)}</span>
                </span>
              )}
            </button>
          )
        })}
      </div>
      <div className="agenda" aria-live="polite">
        <View days={[chosen]} now={now} settled={settled} incomplete={incomplete} layout="day"/>
      </div>
    </div>
  )
}

export default Month
