import { render } from 'preact'
import { RawIntlProvider } from 'react-intl'
import { Route, Router } from 'wouter'
import { memoryLocation } from 'wouter/memory-location'

import { intl } from '../src/i18n'
import MediaModal from '../src/router/home/media-modal'
import { getRouterRoutePath, Route as AppRoute } from '../src/router/path'

// The page tests/trailer-fullscreen.spec.ts drives: the real MediaModal, ModalBackdrop,
// YoutubeMinimalPlayer, and VolumeControl against a stubbed FTube embed and fixture media.
const query = new URLSearchParams(location.search)
if (query.has('rtl')) {
  document.documentElement.dir = 'rtl'
  document.documentElement.style.setProperty('--inline-end', 'left')
}

const { hook, searchHook } = memoryLocation({ path: '/media/ag:(anilist:1)/frieren', record: true })

render(
  <RawIntlProvider value={intl}>
    <Router hook={hook} searchHook={searchHook}>
      <Route path={getRouterRoutePath(AppRoute.MEDIA)}>
        <MediaModal mediaNodes={[]} closeTo="/" />
      </Route>
    </Router>
  </RawIntlProvider>,
  document.body,
)
