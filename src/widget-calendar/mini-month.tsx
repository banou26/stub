import type { Release } from '../router/calendar/model'

import { css } from '@emotion/react'
import { useLayoutEffect, useRef, useState } from 'preact/hooks'
import { useIntl } from 'react-intl'

import { addDays, dateOf, dayOf } from '../router/calendar/model'
import { moveDay, weeksOf } from './agenda'

const style = css`
  flex: none;
  display: grid;
  grid-template-columns: repeat(7, 4.4rem);
  grid-template-rows: 2rem;
  grid-auto-rows: 4.4rem;
  gap: 0.2rem;
  align-content: start;
  margin-block-start: 0.4rem;

  .weekday {
    font-size: 1.1rem;
    font-weight: 600;
    line-height: 2rem;
    color: var(--cal-dim);
    text-align: center;
  }

  .day {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 0.2rem;
    padding: 0;
    border: 0;
    border-radius: 2.2rem;
    background: transparent;
    color: inherit;
    font: inherit;
    font-size: 1.3rem;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    cursor: pointer;

    &:hover:not(:disabled) { background: var(--cal-hover); }
    &:disabled { cursor: default; color: var(--cal-dim); font-weight: 500; }
    &.today { color: var(--cal-today); box-shadow: inset 0 0 0 1.5px var(--cal-today); font-weight: 700; }
  }

  .dot { width: 0.5rem; height: 0.5rem; border-radius: 50%; background: currentColor; }
  .day:not(.held) .dot { visibility: hidden; }
`

/**
 * The range's whole Monday weeks as a small calendar of 44 px days beside the list, a group named Calendar with one
 * Tab stop: arrow keys, Home and End move between the days of the range (moveDay), and pressing a day brings the list
 * to it (`pick`). A day holding releases has a dot under its date and says how many before its date; today is
 * outlined. Days outside the range are dim and cannot be pressed.
 */
export const MiniMonth = ({ start, end, releases, now, pick }: {
  start: number, end: number, releases: readonly Release[], now: number, pick: (day: number) => void,
}) => {
  const intl = useIntl()
  const today = dayOf(now)
  const [chosen, choose] = useState(() => today >= start && today < end ? today : start)
  const current = chosen >= start && chosen < end ? chosen : start
  const box = useRef<HTMLDivElement>(null)
  const moving = useRef(false)
  useLayoutEffect(() => {
    if (moving.current) box.current?.querySelector<HTMLButtonElement>(`[data-day="${dateOf(current)}"]`)?.focus()
    moving.current = false
  }, [current])
  const move = (event: KeyboardEvent) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    const target = moveDay(event.key, current, start, end, getComputedStyle(box.current!).direction === 'rtl')
    if (target === undefined) return
    event.preventDefault()
    moving.current = true
    choose(target)
  }
  const weeks = weeksOf(start, end)
  const thisYear = new Date(now).getFullYear()
  return (
    <div className="mini" css={style} ref={box} onKeyDown={move} role="group" aria-label={intl.formatMessage({ id: 'Calendar', defaultMessage: 'Calendar' })}>
      {weeks[0]!.map(day => <span key={day} className="weekday" aria-hidden="true">{intl.formatDate(day, { weekday: 'narrow' })}</span>)}
      {weeks.flat().map(day => {
        const out = day < start || day >= end
        const next = addDays(day, 1)
        const count = out ? 0 : releases.filter(release => release.at >= day && release.at < next).length
        const date = intl.formatDate(day, { weekday: 'long', month: 'long', day: 'numeric', year: new Date(day).getFullYear() === thisYear ? undefined : 'numeric' })
        return (
          <button
            key={day} type="button" data-day={dateOf(day)} className={['day', day === today && 'today', count && 'held'].filter(Boolean).join(' ')}
            aria-current={day === today ? 'date' : undefined} disabled={out} tabIndex={day === current ? 0 : -1}
            aria-label={count ? intl.formatMessage({
              id: '{count, plural, one {{count} release, {date}} other {{count} releases, {date}}}',
              defaultMessage: '{count, plural, one {{count} release, {date}} other {{count} releases, {date}}}',
            }, { count, date }) : intl.formatDate(day, { dateStyle: 'full' })}
            onClick={() => { choose(day); pick(day) }}
          >
            <span aria-hidden="true">{intl.formatNumber(new Date(day).getDate())}</span>
            <span className="dot" aria-hidden="true"/>
          </button>
        )
      })}
    </div>
  )
}
