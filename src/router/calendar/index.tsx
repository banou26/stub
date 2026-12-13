import type { ComponentChildren } from 'preact'
import type { MessageDescriptor } from 'react-intl'
import type { Filter } from './model'

import { css } from '@emotion/react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { defineMessages, useIntl } from 'react-intl'
import { Redirect, useLocation, useSearch } from 'wouter'

import { statusTabs } from '../../components/status-tabs'
import { offersCalendar } from '../../site'
import { TERMS } from '../../tracking/terms'
import { useSetting } from '../../utils/use-setting'
import { getRoutePath, Route } from '../path'
import { readCalendarFilter, setCalendarFilter, watchCalendarFilter } from './filter'
import { FILTERS, spanStart, weekOf, weekSearch } from './model'
import { useCalendar } from './releases'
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

const style = css`
  /* the days' headings hold under the header, and under FKN's docked bar above it */
  --calendar-sticky-top: calc(var(--fkn-inset-top, 0px) + var(--stub-header-height));
  padding: calc(var(--stub-header-height) + 3rem) 3rem 4rem;
  min-height: 100vh;
  color: #fff;

  .head {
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
    color: rgba(255, 255, 255, 0.85);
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
    border: 1px solid rgba(255, 255, 255, 0.3);
    border-radius: 0.6rem;
    background: rgba(255, 255, 255, 0.06);
    color: #fff;
    font: inherit;
    font-size: 1.4rem;
    font-weight: 600;
    cursor: pointer;

    &:hover { background: rgba(255, 255, 255, 0.14); }
    &[aria-disabled='true'] {
      background: transparent;
      border-color: rgba(255, 255, 255, 0.15);
      color: rgba(255, 255, 255, 0.5);
      cursor: default;
    }
    &.icon { padding: 0; }
    /* an arrow points the way the days run, right to left too */
    & > svg:dir(rtl) { scale: -1 1; }
  }

  .step,
  .tab {
    &:focus-visible {
      outline: 2px solid rgba(255, 255, 255, 0.8);
      outline-offset: 2px;
    }
  }

  /* My list's pills, as tall as a finger needs */
  .tab {
    align-items: center;
    min-height: 4.4rem;
  }

  .zone {
    margin: 1.2rem 0 2.4rem;
    font-size: 1.3rem;
    color: rgba(255, 255, 255, 0.65);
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

const Page = () => {
  const intl = useIntl()
  const search = useSearch()
  const [path, navigate] = useLocation()
  const offset = weekOf(search)
  const setOffset = (to: number) => navigate(`${path}${weekSearch(search, to)}`, { replace: true })
  const filter = useSetting(readCalendarFilter, watchCalendarFilter)
  const { now, days, steps, listed, settled, asks } = useCalendar({ offset, filter })
  return (
    <div css={style}>
      {asks}
      <div className="head">
        <h1 className="heading">{intl.formatMessage({ id: 'Calendar', defaultMessage: 'Calendar' })}</h1>
        <span className="span">{intl.formatDate(spanStart(now, offset), { month: 'long', year: 'numeric' })}</span>
        <div className="steps">
          <Step label={intl.formatMessage({ id: 'Previous week', defaultMessage: 'Previous week' })} on={steps.previous} onStep={() => setOffset(offset - 1)}>
            <ChevronLeft size={20} aria-hidden="true"/>
          </Step>
          <Step on={steps.today} onStep={() => setOffset(0)}>{intl.formatMessage({ id: 'Today', defaultMessage: 'Today' })}</Step>
          <Step label={intl.formatMessage({ id: 'Next week', defaultMessage: 'Next week' })} on={steps.next} onStep={() => setOffset(offset + 1)}>
            <ChevronRight size={20} aria-hidden="true"/>
          </Step>
        </div>
      </div>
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
      <View days={days} now={now} settled={settled}/>
    </div>
  )
}

/**
 * What comes out when: the next episode of each work of the current season and of the viewer's lists, by day in the
 * viewer's own zone, seven days from today and a week on with the arrows. On the sites that list anime (`offersCalendar`),
 * the one kind whose next episodes stub knows; anywhere else the address goes home.
 */
const Calendar = () => offersCalendar() ? <Page/> : <Redirect to={getRoutePath(Route.HOME)} replace/>

export default Calendar
