import type { IntlShape } from 'react-intl'
import type { Release } from '../router/calendar/model'

import { css } from '@emotion/react'
import { useLayoutEffect, useMemo, useRef } from 'preact/hooks'
import { useIntl } from 'react-intl'

import { NAME_LIST } from '../i18n'
import { dateOf, dayOf } from '../router/calendar/model'
import { monthOf } from './month'
import { hueOf } from './palette'

/** The names of the months [start, end) touches, as a heading writes them: the year only when it is not the present one. */
export const monthTitle = (intl: IntlShape, start: number, end: number, now: number) => {
  const names: string[] = []
  for (let month = monthOf(start).start; month < end; month = monthOf(month).end) {
    const name = intl.formatDate(month, { month: 'long', year: new Date(month).getFullYear() === new Date(now).getFullYear() ? undefined : 'numeric' })
    names.push(name.charAt(0).toLocaleUpperCase(intl.locale) + name.slice(1))
  }
  return intl.formatList(names, NAME_LIST)
}

/** How much a day shows: mini beside the list, compact with marks under its number, roomy with titles. */
export type Density = 'mini' | 'compact' | 'roomy'

/** The marks a compact or mini day draws at most, one a release. */
const MARKS = 4

const style = css`
  display: flex;
  flex-direction: column;
  min-width: 0;

  .weekdays, .week {
    display: grid;
    grid-template-columns: repeat(var(--days), minmax(0, 1fr));
  }

  .weekdays { flex: none; height: 2.4rem; align-items: start; }

  .weekday {
    min-width: 0;
    overflow: hidden;
    font-size: 1.1rem;
    font-weight: 600;
    line-height: 1.6rem;
    color: var(--cal-dim);
    text-align: center;
    white-space: nowrap;
  }

  .week { flex: none; height: var(--row); }

  /* each day is drawn under its own hairline, so a week's line is as long as its days in the month */
  .day {
    box-sizing: border-box;
    min-width: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.3rem;
    padding-block-start: 0.4rem;
    border-block-start: 1px solid var(--cal-line);
    overflow: hidden;
    cursor: pointer;
    outline-offset: -2px;
    border-radius: 0;

    &:focus-visible { border-radius: 0.8rem; }
  }

  .absent { border: 0; cursor: default; }

  .number {
    flex: none;
    display: grid;
    place-items: center;
    width: 2.8rem;
    height: 2.8rem;
    border-radius: 50%;
    font-size: 1.6rem;
    font-weight: 500;
    line-height: 1;
    font-variant-numeric: tabular-nums;
  }

  .weekend .number { color: var(--cal-dim); }
  .today, .today .number { color: var(--cal-today); }
  .today .number { font-weight: 700; }
  .day:hover .number { background: var(--cal-hover); }
  .chosen .number, .chosen:hover .number { background: var(--cal-ink); color: var(--cal-ground); font-weight: 700; }
  .chosen.today .number, .chosen.today:hover .number { background: var(--cal-today); }

  /* touching pills read as one capsule of the day's colours, and a single one is a dot */
  .pills { flex: none; display: flex; height: 0.5rem; border-radius: 0.25rem; overflow: hidden; }
  .pill { width: 0.7rem; background: var(--mark); }
  .pill:only-child { width: 0.5rem; }

  /* a chip is clipped at its day's edge with no ellipsis: the day's name counts its releases and the list names them */
  .chips { align-self: stretch; min-width: 0; display: flex; flex-direction: column; gap: 0.2rem; padding-inline: 0.4rem; }

  .chip, .more {
    flex: none;
    height: 1.8rem;
    font-size: 1.15rem;
    font-weight: 600;
    line-height: 1.8rem;
    white-space: nowrap;
    overflow: hidden;
  }

  .chip { padding-inline: 0.5rem; border-radius: 0.4rem; background: var(--tint); color: var(--chip); }
  .last { display: flex; gap: 0.4rem; min-width: 0; }
  .last .chip { flex: 1 1 auto; min-width: 0; }
  .more { color: var(--cal-dim); font-variant-numeric: tabular-nums; }

  &[data-density='roomy'] {
    .day { gap: 0.3rem; padding-block-start: 0.3rem; }
    .number { width: 3rem; height: 3rem; font-size: 1.7rem; }
  }

  &[data-density='mini'] {
    .weekdays { height: 2rem; }
    .day { justify-content: center; gap: 0.2rem; padding: 0; }
    .number { width: 2.6rem; height: 2.6rem; font-size: 1.3rem; }
    .pills { height: 0.4rem; border-radius: 0.2rem; }
    .pill { width: 0.6rem; }
    .pill:only-child { width: 0.4rem; }
  }
`

/**
 * A month, or the weeks of a range, as a grid a keyboard walks with one Tab stop, in the manner of a phone's calendar:
 * the weekday names over the dates, one hairline over each week, each day's number centred at the top of its
 * cell, and the days of `weeks` outside [start, end) not drawn. A weekend day's number is dim, today's in stub's
 * orange-red, and the chosen day's in a filled circle, the orange-red one when it is today. Under its number a day shows
 * one coloured mark a release (`compact` and `mini`), or a title in its colour on each of up to `lines` lines, the count
 * of the rest at the end of the last line when they do not all fit (`roomy`). Each day is named by its date and the number of its releases, today
 * is the current date and the chosen day is selected.
 *
 * `focus` is the Tab stop. A key `step` maps to a day moves `focus` there through `focusOn`, which may draw another
 * month first; Enter, Space and a press choose a day.
 */
export const MonthGrid = ({ weeks, start, end, releases, now, chosen, focus, density, lines = 0, weekend, weekday = 'narrow', row, labelledBy, busy, choose, step, focusOn }: {
  weeks: readonly (readonly number[])[], start: number, end: number, releases: readonly Release[], now: number,
  chosen: number, focus: number, density: Density, lines?: number, weekend: readonly number[], weekday?: 'long' | 'short' | 'narrow', row: number,
  labelledBy: string, busy?: boolean, choose: (day: number) => void,
  step: (key: string, day: number, rightToLeft: boolean) => number | undefined, focusOn: (day: number) => void,
}) => {
  const intl = useIntl()
  const today = dayOf(now)
  const thisYear = new Date(now).getFullYear()
  const byDay = useMemo(() => {
    const days = new Map<string, Release[]>()
    for (const release of releases) {
      if (release.at < start || release.at >= end) continue
      const date = dateOf(dayOf(release.at))
      days.set(date, [...days.get(date) ?? [], release])
    }
    return days
  }, [releases, start, end])
  const grid = useRef<HTMLDivElement>(null)
  const moving = useRef(false)
  useLayoutEffect(() => {
    if (moving.current) grid.current?.querySelector<HTMLElement>(`[data-day="${dateOf(focus)}"]`)?.focus()
    moving.current = false
  }, [focus, start])
  const keys = (event: KeyboardEvent) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      choose(focus)
      return
    }
    const target = step(event.key, focus, getComputedStyle(grid.current!).direction === 'rtl')
    if (target === undefined) return
    event.preventDefault()
    moving.current = true
    focusOn(target)
  }
  return (
    <div
      className="month-grid" css={style} ref={grid} role="grid" aria-labelledby={labelledBy} aria-busy={busy ? 'true' : undefined}
      data-density={density} style={{ '--row': `${row}rem`, '--days': weeks[0]!.length }} onKeyDown={keys}
    >
      <div className="weekdays" aria-hidden="true">
        {weeks[0]!.map(day => <span key={day} className="weekday">{intl.formatDate(day, { weekday })}</span>)}
      </div>
      {weeks.map(week => (
        <div key={week[0]} className="week" role="row">
          {week.map(day => {
            if (day < start || day >= end) return <div key={day} className="day absent" role="gridcell"/>
            const held = byDay.get(dateOf(day)) ?? []
            const count = held.length
            const date = intl.formatDate(day, { weekday: 'long', month: 'long', day: 'numeric', year: new Date(day).getFullYear() === thisYear ? undefined : 'numeric' })
            const shown = held.slice(0, lines)
            const dayNumber = new Date(day).getDay() || 7
            return (
              <div
                key={day} role="gridcell" data-day={dateOf(day)} tabIndex={day === focus ? 0 : -1}
                className={['day', weekend.includes(dayNumber) && 'weekend', day === today && 'today', day === chosen && 'chosen'].filter(Boolean).join(' ')}
                aria-selected={day === chosen} aria-current={day === today ? 'date' : undefined}
                aria-label={count ? intl.formatMessage({
                  id: '{count, plural, one {{count} release, {date}} other {{count} releases, {date}}}',
                  defaultMessage: '{count, plural, one {{count} release, {date}} other {{count} releases, {date}}}',
                }, { count, date }) : intl.formatDate(day, { dateStyle: 'full' })}
                onFocus={() => { if (day !== focus) focusOn(day) }}
                onClick={() => choose(day)}
              >
                <span className="number" aria-hidden="true">{intl.formatNumber(new Date(day).getDate())}</span>
                {count > 0 && (density === 'roomy'
                  ? (
                    <span className="chips" aria-hidden="true">
                      {shown.map((release, index) => {
                        const key = release.key ?? `${release.uri} ${release.episode}`
                        const chip = <span key={key} className={`chip hue-${hueOf(release.uri)}`}>{release.title}</span>
                        return index < shown.length - 1 || count === shown.length ? chip : (
                          <span key={key} className="last">
                            {chip}<span className="more">{intl.formatNumber(count - shown.length, { signDisplay: 'always' })}</span>
                          </span>
                        )
                      })}
                    </span>
                  )
                  : (
                    <span className="pills" aria-hidden="true">
                      {held.slice(0, MARKS).map(release => <span key={release.key ?? `${release.uri} ${release.episode}`} className={`pill hue-${hueOf(release.uri)}`}/>)}
                    </span>
                  ))}
              </div>
            )
          })}
        </div>
      ))}
    </div>
  )
}
