import type { RouteParams } from './path'

import { css } from '@emotion/react'
import { Redirect, Router, Switch, Route as WRoute, useParams, useRoute } from 'wouter'
import { useLocationProperty } from 'wouter/use-browser-location'
import { lazy, Suspense } from 'preact/compat'
import { useEffect, useLayoutEffect } from 'preact/hooks'
import { useIntl } from 'react-intl'

import { getRouterRoutePath, Route } from './path'
import { goBack, observeHistory } from './history'
import { startGamepadNavigation } from '../utils/gamepad'
import { gamepad } from '../utils/navigation-preferences'
import { useSetting } from '../utils/use-setting'
import { useAppLocation, usePageLocation, usePageSearch, usePageUnder } from './page-under'
import { legacySearchTerm, READING_CATEGORIES, searchPath } from './search/params'
import { pluginHref } from '../plugin-url'
import { useInterfaceEntry } from '../interfaces/navigation'
import { InterfaceBrowser } from '../interfaces/browser'
import Header from '../components/header'
import OfflineBanner from './offline/banner'
import BuiltinAppearance from '../components/builtin-appearance'
import Footer from '../components/footer'
import PluginNotice from '../components/plugin-notice'
import Home, { ReadingHome } from './home'
import { EpisodeNotifications } from './home/episode-notifications'
import { listsBooks } from '../site'
import { setTrackerView } from '../tracking/site-sessions'
import MediaModal from './home/media-modal'
import Title from './title'
import Person from './person'
import Search from './search'
import Legal from './legal'
import Privacy from './privacy'
import Settings from './settings'
import List from './list'
import RewindPage from './rewind'
import Continue from './continue'
import Calendar from './calendar'
import { useWatchViewport } from './watch/viewport'
import ReadBook from './read/book'
import Party from './party'
import NotFound from './not-found'
import AutoPause from '../components/auto-pause'
import PartySync from '../components/party-sync'
import PartyCursor from '../components/party-cursor'
import PartyChat from '../components/party-chat'
import ScrollReset from '../components/scroll-reset'
import Loading from '../components/loading'

// The trace inspector shares the relation graph renderer. Neither is needed for browsing.
const Debug = lazy(() => import('./debug'))

/**
 * `/search/<term>`, the search route until the filters moved into the query string.
 *
 * Kept because links to it exist outside the app, and because the header itself pointed there until
 * this change, so a tab left open on an older bundle still lands somewhere.
 */
const LegacySearch = () => {
  const { query } = useParams<RouteParams['SEARCH_LEGACY']>()
  return <Redirect to={searchPath({ query: legacySearchTerm(query) })} replace/>
}

const LoginCallback = () => {
  const intl = useIntl()
  useEffect(() => { globalThis.close() }, [])
  return <div>{intl.formatMessage({ id: 'Logging in...', defaultMessage: 'Logging in...' })}</div>
}

// Search, Calendar and My list stay mounted under their previews. Home draws every other preview.
const Pages = () => {
  const under = usePageUnder()
  return (
    <>
      <Router hook={usePageLocation} searchHook={usePageSearch} hrefs={pluginHref}>
        <Switch>
          <WRoute path={getRouterRoutePath(Route.HOME)} component={Home}/>
          {READING_CATEGORIES.map(section => (
            <WRoute key={section.value} path={section.path}>
              {listsBooks() ? <ReadingHome key={section.value} section={section}/> : <Redirect to="/" replace/>}
            </WRoute>
          ))}
          <WRoute path={getRouterRoutePath(Route.MEDIA)} component={Home}/>
          <WRoute path={getRouterRoutePath(Route.TITLE)} component={Title}/>
          <WRoute path={getRouterRoutePath(Route.PERSON)} component={Person}/>
          <WRoute path={getRouterRoutePath(Route.SEARCH)}><Search covered={under !== undefined}/></WRoute>
          <WRoute path={getRouterRoutePath(Route.SEARCH_LEGACY)} component={LegacySearch}/>
          <WRoute path={getRouterRoutePath(Route.LEGAL)} component={Legal}/>
          <WRoute path={getRouterRoutePath(Route.PRIVACY)} component={Privacy}/>
          <WRoute path={getRouterRoutePath(Route.SETTINGS)} component={Settings}/>
          <WRoute path={getRouterRoutePath(Route.LIST)} component={List}/>
          <WRoute path={getRouterRoutePath(Route.REWIND)} component={RewindPage}/>
          <WRoute path={getRouterRoutePath(Route.CONTINUE)} component={Continue}/>
          <WRoute path={getRouterRoutePath(Route.CALENDAR)} component={Calendar}/>
          <WRoute path={getRouterRoutePath(Route.WATCH)}>{null}</WRoute>
          <WRoute path={getRouterRoutePath(Route.READ)} component={ReadBook}/>
          <WRoute path={getRouterRoutePath(Route.READ_BOOK)} component={ReadBook}/>
          <WRoute path={getRouterRoutePath(Route.PARTY)} component={Party}/>
          <WRoute path={getRouterRoutePath(Route.DEBUG_TRACE)}>
            <Suspense fallback={<Loading/>}><Debug/></Suspense>
          </WRoute>
          <WRoute path={getRouterRoutePath(Route.LOGIN_CALLBACK)} component={LoginCallback}/>
          <WRoute component={NotFound}/>
        </Switch>
      </Router>
      {under ? <WRoute path={getRouterRoutePath(Route.MEDIA)}><MediaModal mediaNodes={[]} closeTo={under}/></WRoute> : null}
    </>
  )
}

const shellStyle = css`
  display: flex;
  flex-direction: column;
  min-height: 100vh;

  & > .content {
    flex: 1;
  }
`

const showsTrackers = () => /^\/(list|calendar|continue|media|title|read|watch)(\/|$)/i.test(location.pathname)
  || (location.pathname === '/search' && new URLSearchParams(location.search).get('view') === 'for-you')

const Browsing = () => {
  const entry = useInterfaceEntry()
  useLayoutEffect(observeHistory, [])
  const { docked, player } = useWatchViewport(Boolean(entry))
  const tracking = useLocationProperty(showsTrackers) || docked
  const controller = useSetting(gamepad.read, gamepad.watch) && !entry
  useEffect(() => controller ? startGamepadNavigation(goBack) : undefined, [controller])
  useLayoutEffect(() => setTrackerView(!entry && tracking), [entry, tracking])
  return entry ? <InterfaceBrowser key={entry.visit.id} entry={entry}/> : (
    <>
      <BuiltinAppearance/>
      <Header/>
      <OfflineBanner docked={docked}/>
      <main className="content">
        {player}
        <Pages/>
      </main>
      <Footer/>
      <AutoPause/>
    </>
  )
}

// A room stays on the previous page while the host looks at personal history.
// Keep both the address and interactions with the chart out of party messages.
const PartyNavigation = () => {
  const [privateYear] = useRoute(getRouterRoutePath(Route.REWIND))
  return privateYear ? null : <><PartySync/><PartyCursor/></>
}

const RouterRoot = () => (
  <Router hook={useAppLocation} hrefs={pluginHref}>
    <div css={shellStyle}>
      {/* first in stub's page, so Tab reaches it before the header: it stays until answered, and paints where it is fixed */}
      <PluginNotice/>
      <EpisodeNotifications><Browsing/></EpisodeNotifications>
      <PartyNavigation/>
      <PartyChat/>
      <ScrollReset/>
    </div>
  </Router>
)
export default RouterRoot
