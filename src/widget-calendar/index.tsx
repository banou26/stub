import type { Airings } from './data'
import type { Preferences } from './preferences'

import { css, Global } from '@emotion/react'
import { render } from 'preact'
import { useLayoutEffect, useRef, useState } from 'preact/hooks'
import { RawIntlProvider } from 'react-intl'
import { Provider } from 'urql'

import { baseText } from '../base-text'
import { startLanguage } from '../i18n'
import { checkSettings } from '../settings-account'
import { REFRESH_MS } from '../tracking/account-link'
import { watchTrackerAccount } from '../tracking/account-watch'
import client from '../urql'
import { useNow } from '../utils/use-now'
import { useSetting } from '../utils/use-setting'
import { trackerCheck, trackerFocused } from '../worker'
import { roomForMonth, weeksOf } from './agenda'
import { Bar, Editor } from './controls'
import { useRangeAirings, useReleases } from './data'
import { useRemSize } from './frame'
import { bringTo, List } from './list'
import { MiniMonth } from './mini-month'
import { readPreferences, watchPreferences } from './preferences'
import { widgetScheme } from './scheme'
import { surface } from './surface'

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
  }
`

// Home supplies Open app. The widget's controls stay in its frame and its releases never navigate.
const Calendar = ({ value, now, airings, readLists }: { value: Preferences, now: number, airings: Airings, readLists: () => void }) => {
  const [editing, edit] = useState(false)
  const { asks, start, end, releases, settled, incomplete, waiting, unread, more, again, listsFailed } = useReleases(value, now, airings)
  const retry = () => {
    again()
    if (listsFailed) readLists()
  }
  const frame = useRemSize()
  // Rows or Calendar is offered only where the small month fits: elsewhere it would change nothing drawn
  const views = roomForMonth(frame.width, frame.height, weeksOf(start, end).length)
  const month = views && value.layout === 'calendar' && releases.some(release => release.at >= start && release.at < end)
  const list = useRef<HTMLDivElement>(null)
  // keyboard focus stays in the widget as the settings open and close: on their first button, then back on Settings
  const box = useRef<HTMLDivElement>(null)
  const opened = useRef(false)
  useLayoutEffect(() => {
    if (opened.current) box.current?.querySelector('button')?.focus({ preventScroll: true })
    opened.current = true
  }, [editing])
  return (
    <>
      {asks}
      <div className="calendar" ref={box} css={style}>
        {editing
          ? <Editor value={value} now={now} edit={edit} views={views}/>
          : (
            <>
              <Bar value={value} now={now} edit={edit} views={views}/>
              <div className="body">
                {month && <MiniMonth start={start} end={end} releases={releases} now={now} pick={day => { if (list.current) bringTo(list.current, day) }}/>}
                <List box={list} start={start} end={end} releases={releases} now={now} settled={settled} incomplete={incomplete} waiting={waiting} unread={unread} more={more} retry={retry}/>
              </div>
            </>
          )}
      </div>
    </>
  )
}

/**
 * Retry asks again only what did not answer. AniList's season and schedule are read here, above the calendar, and ask
 * again by themselves; the lists and listed titles are asked again by drawing the calendar afresh, only when one of
 * them failed. Every subscriber of a list's operation must leave for urql to send it again.
 */
const Widget = () => {
  const value = useSetting(readPreferences, watchPreferences)
  const now = useNow()
  const airings = useRangeAirings(value, now)
  const [lists, setLists] = useState(0)
  return <Calendar key={lists} value={value} now={now} airings={airings} readLists={() => setLists(count => count + 1)}/>
}

watchTrackerAccount({ check: trackerCheck, focused: trackerFocused })
watchTrackerAccount({ check: checkSettings, focused: checkSettings, intervalMs: REFRESH_MS })

document.documentElement.style.colorScheme = widgetScheme()
const intl = await startLanguage()
const root = document.body.appendChild(document.createElement('main'))
root.setAttribute('aria-label', intl.formatMessage({ id: 'Calendar', defaultMessage: 'Calendar' }))

// A Home tab can stay open for days. Stop the season and list subscriptions and the clock while it is away.
const draw = () => render(
  <RawIntlProvider value={intl}>
    <Global styles={[baseText, surface]}/>
    <Provider value={client}>
      {document.visibilityState === 'hidden' ? null : <Widget/>}
    </Provider>
  </RawIntlProvider>,
  root,
)
document.addEventListener('visibilitychange', draw)
draw()
