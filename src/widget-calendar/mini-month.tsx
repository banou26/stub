import type { Release } from '../router/calendar/model'

import { css } from '@emotion/react'
import { useState } from 'preact/hooks'
import { useIntl } from 'react-intl'

import { dayOf } from '../router/calendar/model'
import { moveDay, type rangeGrid } from './month'
import { monthTitle, MonthGrid } from './month-grid'

const style = css`
  flex: none;
  min-width: 0;
  display: flex;
  flex-direction: column;
  margin-block-start: 0.4rem;

  h2 {
    margin: 0 0 .8rem;
    font-size: 1.8rem;
    font-weight: 700;
    line-height: 2.4rem;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  @container frame (min-width: 112rem) {
    .month-grid[data-density="mini"] .number { width: 3rem; height: 3rem; font-size: 1.5rem; }
    .weekday { font-size: 1.2rem; }
  }
  &[data-strip] .month-grid {
    border-block-end: 1px solid var(--cal-line);
    .day { border-block-start: 0; }
    .weekday { font-size: 1.2rem; }
    .day .number { font-size: 1.6rem; width: 3rem; height: 3rem; }
  }
  @container frame (min-width: 72rem) {
    &[data-strip] .month-grid .day .number { font-size: 1.8rem; width: 3.4rem; height: 3.4rem; }
    &[data-strip] .weekday { font-size: 1.3rem; }
  }
  /* The range is already in the bar. Give its second heading's space to the next release. */
  @container frame (max-height: 28rem) {
    &[data-strip] h2 { display: none; }
  }
`

/**
 * The range's dates beside or above the list, with one Tab stop, arrow keys,
 * Home and End between the days of the range (moveDay), and pressing a day, or Enter on it, chooses it and brings the
 * list to it (`pick`). Days outside the range are not drawn.
 */
export const MiniMonth = ({ start, end, releases, now, pick, grid, weekend }: {
  start: number, end: number, releases: readonly Release[], now: number, pick: (day: number) => void,
  grid: NonNullable<ReturnType<typeof rangeGrid>>, weekend: readonly number[],
}) => {
  const intl = useIntl()
  const { weeks, stacked, width, row, first, weekday } = grid
  const title = monthTitle(intl, start, end, now)
  const today = dayOf(now)
  const held = (day: number) => day >= start && day < end
  const [chosen, choose] = useState(() => held(today) ? today : start)
  const [focus, setFocus] = useState(chosen)
  const current = held(chosen) ? chosen : start
  return (
    <div className="mini" css={style} data-strip={weeks.length === 1 || undefined} style={{ width: stacked ? '100%' : `${width}rem` }}>
      <h2 id="month-title" title={title}>{title}</h2>
      <MonthGrid
        weeks={weeks} weekday={weekday} start={start} end={end} releases={releases} now={now} chosen={current}
        focus={held(focus) ? focus : current} density="mini" weekend={weekend} row={row} labelledBy="month-title"
        choose={day => { choose(day); setFocus(day); pick(day) }}
        step={(key, day, rightToLeft) => moveDay(key, day, { start, end, rightToLeft, first })} focusOn={setFocus}
      />
    </div>
  )
}
