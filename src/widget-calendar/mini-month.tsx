import type { Release } from '../router/calendar/model'

import { css } from '@emotion/react'
import { useState } from 'preact/hooks'
import { useIntl } from 'react-intl'

import { dayOf } from '../router/calendar/model'
import { moveDay, weeksOf } from './month'
import { monthTitle, MonthGrid } from './month-grid'

const style = css`
  flex: none;
  width: 30.8rem;
  display: flex;
  flex-direction: column;
  margin-block-start: 0.4rem;

  h2 { margin: 0 0 0.8rem; font-size: 1.8rem; font-weight: 700; line-height: 2.4rem; overflow-wrap: anywhere; }
`

/**
 * The range's weeks as a small month of 44 px days beside the list, under its month's name: one Tab stop, arrow keys,
 * Home and End between the days of the range (moveDay), and pressing a day, or Enter on it, chooses it and brings the
 * list to it (`pick`). Days outside the range are not drawn.
 */
export const MiniMonth = ({ start, end, releases, now, pick, first, weekend }: {
  start: number, end: number, releases: readonly Release[], now: number, pick: (day: number) => void,
  first: number, weekend: readonly number[],
}) => {
  const intl = useIntl()
  const today = dayOf(now)
  const held = (day: number) => day >= start && day < end
  const [chosen, choose] = useState(() => held(today) ? today : start)
  const [focus, setFocus] = useState(chosen)
  const current = held(chosen) ? chosen : start
  return (
    <div className="mini" css={style}>
      <h2 id="month-title">{monthTitle(intl, start, end, now)}</h2>
      <MonthGrid
        weeks={weeksOf(start, end, first)} start={start} end={end} releases={releases} now={now} chosen={current}
        focus={held(focus) ? focus : current} density="mini" weekend={weekend} row={4.4} labelledBy="month-title"
        choose={day => { choose(day); setFocus(day); pick(day) }}
        step={(key, day, rightToLeft) => moveDay(key, day, { start, end, rightToLeft, first })} focusOn={setFocus}
      />
    </div>
  )
}
