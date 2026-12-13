import { css, Global } from '@emotion/react'
import { render } from 'preact'
import { RawIntlProvider } from 'react-intl'
import { Provider } from 'urql'

import { baseText } from '../base-text'
import { startLanguage } from '../i18n'
import { readCalendarFilter, watchCalendarFilter } from '../router/calendar/filter'
import { useCalendar } from '../router/calendar/releases'
import View from '../router/calendar/view'
import { checkSettings } from '../settings-account'
import { REFRESH_MS } from '../tracking/account-link'
import { watchTrackerAccount } from '../tracking/account-watch'
import client from '../urql'
import { useSetting } from '../utils/use-setting'
import { trackerCheck, trackerFocused } from '../worker'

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
    padding: 0.8rem;

    &:focus-visible { outline: 2px solid #fff; outline-offset: -2px; }
  }

  .title:dir(rtl) {
    unicode-bidi: plaintext;
    text-align: -webkit-match-parent;
    text-align: match-parent;
  }
`

// Home supplies the title and Open app. Its frame cannot navigate the shell or open another tab.
const Calendar = () => {
  const filter = useSetting(readCalendarFilter, watchCalendarFilter)
  const { days, now, settled, asks } = useCalendar({ offset: 0, filter })
  return (
    <>
      {asks}
      <View days={days} now={now} settled={settled} readOnly/>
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
