import type { Page } from './controls'
import type { Airings, Window } from './data'
import type { RemSize } from './frame'
import type { MonthState } from './month-view'
import type { Layout, Preferences } from './preferences'

import { css, Global } from '@emotion/react'
import { render } from 'preact'
import { useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks'
import { RawIntlProvider, useIntl } from 'react-intl'
import { Provider } from 'urql'

import { baseText } from '../base-text'
import { startLanguage } from '../i18n'
import { readSchedule } from '../router/calendar/releases'
import { checkSettings } from '../settings-account'
import { REFRESH_MS } from '../tracking/account-link'
import { watchTrackerAccount } from '../tracking/account-watch'
import { startCalendarPermissions } from '../tracking/site-sessions'
import client from '../urql'
import { useNow } from '../utils/use-now'
import { useSetting } from '../utils/use-setting'
import { trackerCheck, trackerFocused } from '../worker'
import { agendaOf, notesOf } from './agenda'
import { Bar, Editor } from './controls'
import { remembered, useRangeAirings, useReleases } from './data'
import { OpensLinks, useLinkSupport, useRemSize } from './frame'
import { bringTo, List } from './list'
import { MiniMonth } from './mini-month'
import { monthFits, monthOf, rangeGrid, switchFits, weekOf } from './month'
import { MonthView } from './month-view'
import { hueStyle } from './palette'
import { LAYOUTS, readPreferences, watchPreferences, windowOf } from './preferences'
import { surface } from './surface'
import { useConnected } from './trackers'
import { TRACKERS } from './trackers-data'

const style = css`
  flex: 1;
  min-height: 0;
  min-width: 0;
  display: flex;
  flex-direction: column;

  .body {
    flex: 1;
    min-height: 0;
    min-width: 0;
    display: flex;
    gap: 2.4rem;

    &[data-stacked] {
      flex-direction: column;
      gap: .8rem;
      .empty { justify-items: center; }
    }
  }

  /* The shortest Home pane can leave only 80 px below its heading. Keep
     Settings beside the list so the next title is visible before scrolling. */
  @container frame (max-height: 14rem) and (max-height: 216px) {
    &:has(> .bar) { flex-direction: row; gap: 0.4rem; }
    .bar { min-height: 0; }
    .bar .settings {
      min-width: 44px;
      min-height: 44px;
      padding: 0;
      justify-content: center;
    }
    .bar #selection { display: none; }
    .body .now { font-size: 0; padding-block: 2px; }
    .body .item { --cover-width: 3.2rem; padding-block: 2px; column-gap: .6rem; }
    .body .text { align-self: start; }
    .body .title { grid-row: 1; -webkit-line-clamp: 1; }
  }

  @container frame (max-height: 9rem) and (max-width: 25rem) {
    .body .item { --cover-width: 0px; column-gap: 0; }
    .body .cover { visibility: hidden; }
  }
`

/**
 * Rows always fits. Calendar needs room for its date range and the list. Month needs at least one week.
 */
const viewsIn = (frame: RemSize, grid: ReturnType<typeof rangeGrid>): Layout[] => LAYOUTS.filter(layout => layout === 'rows'
  || (layout === 'calendar' ? grid : monthFits(frame.width, frame.height)))

const Calendar = ({ value, now, frame, views, layout, window, month, show, first, weekend, airings, readLists, grid }: {
  value: Preferences, now: number, frame: RemSize, views: readonly Layout[], layout: Layout, window: Window,
  grid: ReturnType<typeof rangeGrid>,
  month: MonthState, show: (state: MonthState) => void, first: number, weekend: readonly number[], airings: Airings, readLists: () => void,
}) => {
  const [editing, edit] = useState<false | Page>(false)
  const { start, end } = window
  const { asks, releases, settled, incomplete, waiting, unread, more, again, listsFailed, listed } = useReleases(value, window, airings)
  // My list with no tracker connected and nothing in Stub's own list, all of it read: No releases leads to the trackers
  const connected = useConnected()
  const connect = value.statuses.includes('LISTED') && !listed && !listsFailed && !TRACKERS.some(connected) ? () => edit('trackers') : undefined
  const retry = () => {
    again()
    if (listsFailed) readLists()
  }
  const list = useRef<HTMLDivElement>(null)
  // keyboard focus stays in the widget as the settings open and close: on their first button, then back on Settings
  const box = useRef<HTMLDivElement>(null)
  const opened = useRef(false)
  useLayoutEffect(() => {
    if (opened.current) box.current?.querySelector('button')?.focus({ preventScroll: true })
    opened.current = true
  }, [editing])
  const notes = (from: number) => {
    const { earlier, ahead, next } = agendaOf(from, end, releases, now)
    return notesOf({ count: earlier.length + ahead.length, settled, incomplete, more: Boolean(more), next, waiting, unread })
  }
  return (
    <>
      {asks}
      <div className="calendar" ref={box} css={style}>
        {editing
          ? <Editor value={value} now={now} edit={edit} page={editing}/>
          : (
            <>
              <Bar value={value} now={now} edit={edit} views={switchFits(frame.width, views.length) ? views : []} drawn={layout}/>
              {layout === 'month'
                ? (
                  <MonthView
                    state={month} show={show} first={first} weekend={weekend} releases={releases} now={now} settled={settled}
                    notes={notes} more={more} retry={retry} connect={connect}
                  />
                )
                : (
                  <div className="body" data-stacked={layout === 'calendar' && grid?.stacked ? true : undefined}>
                    {layout === 'calendar' && grid && (
                      <MiniMonth start={start} end={end} releases={releases} now={now} grid={grid} weekend={weekend} pick={day => { if (list.current) bringTo(list.current, day) }}/>
                    )}
                    <List box={list} start={start} end={end} releases={releases} now={now} settled={settled} incomplete={incomplete} waiting={waiting} unread={unread} more={more} retry={retry} connect={connect}/>
                  </div>
                )}
            </>
          )}
      </div>
    </>
  )
}

/**
 * The view drawn is the one saved where the frame has room for it, else Rows; Month draws the month it travelled to and
 * the rest the saved range. Nothing is asked until the frame is measured, so the first read is of what is drawn. Retry
 * asks again only what did not answer. AniList's season and schedule are read here, above the calendar, and ask again
 * by themselves; the lists and listed titles are asked again by drawing the calendar afresh, only when one of them
 * failed. Every subscriber of a list's operation must leave for urql to send it again.
 */
const Widget = () => {
  const { locale } = useIntl()
  const value = useSetting(readPreferences, watchPreferences)
  const now = useNow()
  const frame = useRemSize()
  const links = useLinkSupport()
  const { first, weekend } = useMemo(() => weekOf(locale), [locale])
  const [month, show] = useState<MonthState>({})
  const range = windowOf(value.range, now)
  const grid = rangeGrid(frame.width, frame.height, range.start, range.end, first)
  const views = viewsIn(frame, grid)
  const layout = views.includes(value.layout) ? value.layout : 'rows'
  const window = layout === 'month' ? monthOf(month.anchor ?? now) : range
  const read = useMemo(() => remembered(readSchedule), [])
  const airings = useRangeAirings(window, value, frame.measured, read)
  const [lists, setLists] = useState(0)
  if (!frame.measured) return null
  return (
    <OpensLinks.Provider value={links}>
      <Calendar
        key={lists} grid={grid} value={value} now={now} frame={frame} views={views} layout={layout} window={window} month={month} show={show}
        first={first} weekend={weekend} airings={airings} readLists={() => setLists(count => count + 1)}
      />
    </OpensLinks.Provider>
  )
}

watchTrackerAccount({ check: trackerCheck, focused: trackerFocused })
watchTrackerAccount({ check: checkSettings, focused: checkSettings, intervalMs: REFRESH_MS })

const intl = await startLanguage()
const root = document.body.appendChild(document.createElement('main'))
root.setAttribute('aria-label', intl.formatMessage({ id: 'Calendar', defaultMessage: 'Calendar' }))

// A Home tab can stay open for days. Stop the season and list subscriptions and the clock while it is away.
const draw = () => {
  const visible = document.visibilityState !== 'hidden'
  if (visible) startCalendarPermissions()
  render(
    <RawIntlProvider value={intl}>
      <Global styles={[baseText, surface, hueStyle]}/>
      <Provider value={client}>
        {visible ? <Widget/> : null}
      </Provider>
    </RawIntlProvider>,
    root,
  )
}
document.addEventListener('visibilitychange', draw)
draw()
