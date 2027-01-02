import type { ComponentChildren } from 'preact'
import type { MessageDescriptor } from 'react-intl'
import type { Filter } from './model'
import type { CalendarView } from './navigation'

import { css } from '@emotion/react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { defineMessages, useIntl } from 'react-intl'
import { Redirect, useLocation, useSearch } from 'wouter'

import { statusTabs } from '../../components/status-tabs'
import { offersCalendar } from '../../site'
import { TERMS } from '../../tracking/terms'
import { useNow } from '../../utils/use-now'
import { useSetting } from '../../utils/use-setting'
import { getRoutePath, Route } from '../path'
import { readCalendarFilter, setCalendarFilter, watchCalendarFilter } from './filter'
import { dateOf, dayOf, FILTERS, spanStart, weekOf, weekSearch } from './model'
import Month from './month'
import { canSelect, periodOf, selectedDay, viewOf, viewSearch, VIEWS } from './navigation'
import { useCalendar, useCalendarWindow } from './releases'
import View from './view'

// My list's own words: Watching holds Rewatching, as its tab does
const FILTER_LABELS: Record<Filter, MessageDescriptor> = {
  ...defineMessages({
    ALL: { id: 'All#list status', defaultMessage: 'All', description: 'list status' },
    LISTED: { id: 'My list', defaultMessage: 'My list' },
  }),
  WATCHING: TERMS.VIDEO.statuses.WATCHING!,
  PLANNING: TERMS.VIDEO.statuses.PLANNING!,
}

const VIEW_LABELS = defineMessages({
  days: { id: '7 days', defaultMessage: '7 days' },
  week: { id: 'Week', defaultMessage: 'Week' },
  month: { id: 'Month', defaultMessage: 'Month' },
})

const style = css`
  /* the days' headings hold under the header, and under FKN's docked bar above it */
  --calendar-sticky-top: calc(var(--fkn-inset-top, 0px) + var(--stub-header-height));
  padding: calc(var(--stub-header-height) + 3rem) 3rem 4rem;
  min-height: 100vh;
  color: var(--stub-text, #fff);

  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  column-gap: 2.4rem;
  align-content: start;

  & > * {
    min-width: 0;
    grid-column: 1 / -1;
  }

  .head, .range {
    grid-column: auto;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 1.2rem 2.4rem;
    margin-block-end: 1.6rem;
  }

  .heading {
    margin: 0;
    font-size: 2.4rem;
    font-weight: 600;
    color: var(--stub-text, rgba(255, 255, 255, 0.85));
  }

  .span {
    font-size: 1.8rem;
    font-weight: 600;
  }

  .steps {
    display: flex;
    gap: 0.8rem;
    margin-inline-start: auto;
  }

  .step {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 4.4rem;
    min-height: 4.4rem;
    padding: 0 1.4rem;
    border: 1px solid var(--stub-edge, rgba(255, 255, 255, 0.3));
    border-radius: 0.6rem;
    background: var(--stub-control, rgba(255, 255, 255, 0.06));
    color: var(--stub-text, #fff);
    font: inherit;
    font-size: 1.4rem;
    font-weight: 600;
    cursor: pointer;

    &:hover { background: var(--stub-hover, rgba(255, 255, 255, 0.14)); }
    &[aria-disabled='true'] {
      background: transparent;
      border-color: var(--stub-line, rgba(255, 255, 255, 0.15));
      color: var(--stub-muted, rgba(255, 255, 255, 0.5));
      cursor: default;
    }
    &.icon { padding: 0; }
    /* an arrow points the way the days run, right to left too */
    & > svg:dir(rtl) { scale: -1 1; }
  }

  .step,
  .tab {
    &:focus-visible {
      outline: 2px solid var(--stub-text, rgba(255, 255, 255, 0.8));
      outline-offset: 2px;
    }
  }

  /* My list's pills, as tall as a finger needs */
  .tab {
    align-items: center;
    min-height: 4.4rem;
  }

  [data-calendar-dates] {
    display: grid;
    grid-template-columns: repeat(7, minmax(0, 1fr));
    max-width: 58rem;
    border-block-end: 1px solid #ffffff26;
    padding-bottom: 1rem;
    margin-bottom: 1.6rem;

    button {
      display: grid;
      justify-items: center;
      gap: 0.6rem;
      background: none;
      border: 0;
      color: var(--stub-muted, #bbb);
      cursor: pointer;
      padding: 0.4rem 0;
      font: inherit;
      font-size: 1.3rem;
      min-width: 0;
      &:focus-visible { outline: 2px solid var(--stub-text, #fff); border-radius: 0.6rem; }
      span { overflow: hidden; text-overflow: ellipsis; max-width: 100%; white-space: nowrap; }
      b {
        display: grid;
        place-items: center;
        border-radius: 50%;
        width: min(3.6rem, 100%);
        aspect-ratio: 1;
        color: var(--stub-text, #fff);
        font-size: 1.6rem;
        font-weight: 600;
      }
      &:hover b { background: var(--stub-hover, #ffffff1f); }
      &[aria-current=date] b { box-shadow: inset 0 0 0 1px #ff7658; }
      &[aria-pressed=true] b { background: #ff6949; color: #111; font-weight: 750; }
    }
  }

  .zone, .incomplete {
    margin: 1.2rem 0 2.4rem;
    font-size: 1.3rem;
    color: var(--stub-muted, rgba(255, 255, 255, 0.65));
  }

  .incomplete {
    margin-block-start: 0;
    color: var(--stub-accent, #f8c471);
  }

  @media (max-width: 1024px) {
    grid-template-columns: minmax(0, 1fr);
  }

  @media (max-width: 768px) {
    padding: calc(var(--stub-header-height) + 1rem) 1.5rem 3rem;

    .heading { font-size: 2rem; }

    .steps { margin-inline-start: 0; }
  }
`

/** The zone the times are in, as the viewer's language names it, with its offset: "Central European Standard Time (GMT+1)". */
const zoneOf = (locale: string, at: number) => {
  const part = (timeZoneName: 'long' | 'shortOffset') =>
    new Intl.DateTimeFormat(locale, { timeZoneName }).formatToParts(at).find(({ type }) => type === 'timeZoneName')?.value
  return `${part('long')} (${part('shortOffset')})`
}

/** A step's button: one that would only show nothing stays in its place, named and focusable, and does nothing. */
const Step = ({ label, on, onStep, children }: { label?: string, on: boolean, onStep: () => void, children: ComponentChildren }) => (
  <button type="button" className={label ? 'step icon' : 'step'} aria-label={label} aria-disabled={on ? undefined : 'true'} onClick={() => on && onStep()}>
    {children}
  </button>
)

type ControlsProps = {
  children?: ComponentChildren
  now: number
  heading: number
  month?: boolean
  filter: Filter
  listed: boolean
  steps: { previous: boolean, today: boolean, next: boolean }
  step: (direction: -1 | 0 | 1) => void
}

const Controls = ({ now, heading, month, filter, listed, steps, step, children }: ControlsProps) => {
  const intl = useIntl()
  const previous = month
    ? intl.formatMessage({ id: 'Previous month', defaultMessage: 'Previous month' })
    : intl.formatMessage({ id: 'Previous week', defaultMessage: 'Previous week' })
  const next = month
    ? intl.formatMessage({ id: 'Next month', defaultMessage: 'Next month' })
    : intl.formatMessage({ id: 'Next week', defaultMessage: 'Next week' })
  return (
    <>
      <div className="range">
        <span className="span" aria-live="polite">{intl.formatDate(heading, { month: 'long', year: 'numeric' })}</span>
        <div className="steps">
          <Step label={previous} on={steps.previous} onStep={() => step(-1)}><ChevronLeft size={20} aria-hidden="true"/></Step>
          <Step on={steps.today} onStep={() => step(0)}>{intl.formatMessage({ id: 'Today', defaultMessage: 'Today' })}</Step>
          <Step label={next} on={steps.next} onStep={() => step(1)}><ChevronRight size={20} aria-hidden="true"/></Step>
        </div>
      </div>
      {children}
      {listed && (
        <div css={statusTabs} className="tabs">
          {FILTERS.map(value => (
            <button key={value} type="button" className="tab" aria-pressed={filter === value} onClick={() => setCalendarFilter(value)}>
              {intl.formatMessage(FILTER_LABELS[value])}
            </button>
          ))}
        </div>
      )}
      <p className="zone">{intl.formatMessage({ id: 'Times in {zone}', defaultMessage: 'Times in {zone}' }, { zone: zoneOf(intl.locale, now) })}</p>
    </>
  )
}

const Rolling = ({ offset, filter, search, change }: {
  offset: number, filter: Filter, search: string, change: (query: string) => void
}) => {
  const intl = useIntl()
  const { now, days, steps, listed, settled, asks } = useCalendar({ offset, filter })
  // A focused day belongs to this rolling span only. Selecting it again restores the whole span.
  const params = new URLSearchParams(search)
  const date = params.get('date')
  const selected = days.find(day => dateOf(day.day) === date)
  const move = (week: number, day?: number) => {
    const next = new URLSearchParams(search)
    if (day === undefined) next.delete('date')
    else next.set('date', dateOf(day))
    change(weekSearch(next.toString(), week))
  }
  return (
    <>
      {asks}
      <Controls now={now} heading={selected?.day ?? spanStart(now, offset)} filter={filter} listed={listed}
        steps={{ ...steps, today: steps.today || Boolean(selected) }} step={direction => move(direction ? offset + direction : 0)}>
        <div data-calendar-dates>
          {days.map(({ day }) => (
            <button key={day} type="button" aria-label={intl.formatDate(day, { dateStyle: 'full' })}
              aria-pressed={selected?.day === day} aria-current={day === dayOf(now) ? 'date' : undefined}
              onClick={() => move(offset, day === selected?.day ? undefined : day)}>
              <span>{intl.formatDate(day, { weekday: 'short' })}</span>
              <b>{intl.formatDate(day, { day: 'numeric' })}</b>
            </button>
          ))}
        </div>
      </Controls>
      <View days={selected ? [selected] : days} now={now} settled={settled} layout={selected ? 'agenda' : undefined}/>
    </>
  )
}

type ScheduledProps = {
  view: 'week' | 'month'
  selected: number
  filter: Filter
  select: (day: number) => void
}

const Scheduled = ({ view, selected, filter, select }: ScheduledProps) => {
  const intl = useIntl()
  const { start, end, heading, previous, next } = periodOf(view, selected)
  const { now, days, listed, settled, incomplete } = useCalendarWindow({ start, end, filter })
  const today = dayOf(now)
  const month = view === 'month'
  const steps = { previous: canSelect(previous), today: month ? selected !== today : today < start || today >= end, next: canSelect(next) }
  const step = (direction: -1 | 0 | 1) => {
    const target = direction < 0 ? previous : direction > 0 ? next : today
    select(month && target === periodOf('month', today).heading ? today : target)
  }
  const data = { now, days, settled, incomplete }
  return (
    <>
      <Controls now={now} heading={heading} month={month} filter={filter} listed={listed} steps={steps} step={step}/>
      {incomplete && <p className="incomplete" role="status">{intl.formatMessage({ id: 'Some releases may be missing.', defaultMessage: 'Some releases may be missing.' })}</p>}
      {month ? <Month {...data} selected={selected} select={select}/> : <View {...data} layout="week"/>}
    </>
  )
}

const Page = () => {
  const intl = useIntl()
  const search = useSearch()
  const [path, navigate] = useLocation()
  const change = (query: string) => navigate(`${path}${query}`, { replace: true })
  const filter = useSetting(readCalendarFilter, watchCalendarFilter)
  const now = useNow()
  const view = viewOf(search)
  const offset = weekOf(search)
  // Week and Month should open on the date the viewer picked, including on a later rolling span.
  const date = selectedDay(search, now)
  const selected = view === 'days' && (date < spanStart(now, offset) || date >= spanStart(now, offset + 1))
    ? spanStart(now, offset)
    : date
  const show = (mode: CalendarView, day: number) => change(viewSearch(search, mode, day === dayOf(now) ? undefined : day))
  return (
    <div css={style}>
      <div className="head">
        <h1 className="heading">{intl.formatMessage({ id: 'Calendar', defaultMessage: 'Calendar' })}</h1>
        <div css={statusTabs} className="views" role="group" aria-label={intl.formatMessage({ id: 'View', defaultMessage: 'View' })}>
          {VIEWS.map(mode => (
            <button key={mode} type="button" className="tab" aria-pressed={mode === view} onClick={() => {
              if (mode !== view) show(mode, selected)
              else if (mode === 'days') change(weekSearch(viewSearch(search, 'days'), offset))
            }}>
              {intl.formatMessage(VIEW_LABELS[mode])}
            </button>
          ))}
        </div>
      </div>
      {view === 'days'
        ? <Rolling filter={filter} offset={offset} search={search} change={change}/>
        : <Scheduled filter={filter} view={view} selected={selected} select={day => show(view, day)}/>}
    </div>
  )
}

/**
 * The anime release calendar in the viewer's zone. Only the week and month views ask for the airing schedule.
 * The date and view travel with the address, so closing a preview returns to the same selection after a reload.
 */
const Calendar = () => offersCalendar() ? <Page/> : <Redirect to={getRoutePath(Route.HOME)} replace/>

export default Calendar
