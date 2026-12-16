import { css, Global } from '@emotion/react'
import { render } from 'preact'
import { useState } from 'preact/hooks'
import { RawIntlProvider } from 'react-intl'
import { Provider } from 'urql'

import { baseText } from '../base-text'
import { startLanguage } from '../i18n'
import { layer } from '../layers'
import { daysFrom, releasesOf } from '../router/calendar/model'
import { useAirings } from '../router/calendar/releases'
import { useListedStore } from '../router/home/new-episodes-row'
import { tabOf } from '../router/list/model'
import View from '../router/calendar/view'
import { checkSettings } from '../settings-account'
import { REFRESH_MS } from '../tracking/account-link'
import { watchTrackerAccount } from '../tracking/account-watch'
import client from '../urql'
import { useNow } from '../utils/use-now'
import { useSetting } from '../utils/use-setting'
import { trackerCheck, trackerFocused } from '../worker'
import { Controls } from './controls'
import { useListedReleases } from './listed'
import { isAnime } from './listed-data'
import { readPreferences, watchPreferences, windowOf } from './preferences'

const style = css`
  html {
    color-scheme: dark;
    background: #0f0f0f;
    font-size: 62.5%;
  }

  body {
    margin: 0;
    font-size: 1.6rem;
  }

  main {
    box-sizing: border-box;
    height: 100vh;
    overflow: auto;
    padding: 0 0.8rem 0.8rem;
    --calendar-sticky-top: 5.9rem;

    &:focus-visible { outline: 2px solid #fff; outline-offset: -2px; }
  }

  .tools { position: sticky; top: 0; z-index: ${layer.header}; }
  .message {
    margin: 0;
    padding: 0.8rem;
    color: #bbb;
    font-size: 1.4rem;
  }

  .more {
    background: #242426;
    color: inherit;
    padding: 0.8rem 1.2rem;
    margin-block-end: 0.8rem;
    font: inherit;
    font-size: 1.4rem;
    border: 0;
    border-radius: 0.8rem;
    cursor: pointer;
  }

  .title:dir(rtl) {
    unicode-bidi: plaintext;
    text-align: -webkit-match-parent;
    text-align: match-parent;
  }
`

const animeRow = (row: { uri: string, type?: string | null }) => isAnime(row.uri, row.type)

// Home supplies Open app. The widget's controls stay in its frame and release cards never navigate.
const Calendar = () => {
  const value = useSetting(readPreferences, watchPreferences)
  const [editing, edit] = useState(false)
  const now = useNow()
  const { start, end } = windowOf(value.range, now)
  const { categories, statuses, layout } = value
  const anime = categories.includes('ANIME')
  const airings = useAirings(start, end, anime)
  const { rows, stored, asks, reading } = useListedStore(!anime, animeRow)
  const listed = useListedReleases({ start, end, categories, statuses })
  const broadcasts = anime ? releasesOf(airings.works, rows, stored, airings.schedule?.entries)
    .filter(release => {
      const status = tabOf(release.status)
      return statuses.includes('ALL') || (release.listed && (statuses.includes('LISTED') || (status && statuses.includes(status))))
    }) : []
  const releases = [...broadcasts, ...listed.releases].sort((a, b) => a.at - b.at || a.title.localeCompare(b.title))
  const days = daysFrom(start, releases, end)
  const shown = layout === 'rows' ? days.filter(day => day.releases.length) : days
  const settled = listed.settled && (!anime || (airings.settled && (!reading || airings.graceElapsed)))
  const incomplete = listed.incomplete || (anime && (airings.incomplete || (reading && airings.graceElapsed)))
  return (
    <>
      {asks}
      {listed.asks}
      <Controls value={value} now={now} editing={editing} edit={edit}/>
      {!editing && <>
        {incomplete && <p className="message" role="status">{intl.formatMessage({ id: 'Some releases may be missing.', defaultMessage: 'Some releases may be missing.' })}</p>}
        {listed.more && <button className="more" type="button" onClick={listed.more}>{intl.formatMessage({ id: 'Show more', defaultMessage: 'Show more' })}</button>}
        {shown.length > 0
          ? <View days={shown} now={now} settled={settled} incomplete={incomplete} layout={layout === 'rows' ? 'rows' : 'columns'} readOnly/>
          : !settled ? <p className="message" role="status">{intl.formatMessage({ id: 'Loading', defaultMessage: 'Loading' })}</p>
            : !incomplete && !listed.more && <p className="message" role="status">{intl.formatMessage({ id: 'No releases', defaultMessage: 'No releases' })}</p>}
      </>}
    </>
  )
}

watchTrackerAccount({ check: trackerCheck, focused: trackerFocused })
watchTrackerAccount({ check: checkSettings, focused: checkSettings, intervalMs: REFRESH_MS })

const intl = await startLanguage()
const root = document.body.appendChild(document.createElement('main'))
root.setAttribute('aria-label', intl.formatMessage({ id: 'Calendar', defaultMessage: 'Calendar' }))
root.tabIndex = 0

// A Home tab can stay open for days. Stop the season and list subscriptions and the clock while it is away.
const draw = () => render(
  <RawIntlProvider value={intl}>
    <Global styles={[baseText, style]}/>
    <Provider value={client}>
      {document.visibilityState === 'hidden' ? null : <Calendar/>}
    </Provider>
  </RawIntlProvider>,
  root,
)
document.addEventListener('visibilitychange', draw)
draw()
