import type { Exchange } from 'urql'

import { render } from 'preact'
import { RawIntlProvider } from 'react-intl'
import { Client, Provider } from 'urql'
import { filter, fromPromise, fromValue, mergeMap, never, pipe } from 'wonka'
import { Route, Router } from 'wouter'

import { intl } from '../src/i18n'
import Watch from '../src/router/watch'
import Party from '../src/router/party'
import PartySync from '../src/components/party-sync'
import { getRouterRoutePath, Route as Routes } from '../src/router/path'
import { CHAPTERLESS_ON_CRUNCHYROLL, CHAPTERLESS_PLUGIN, STAGE_MEDIA, PLUGIN_SOURCE_MEDIA, PLUGIN_SOURCE_ORIGIN, stageEpisode, pluginEpisode } from './watch-stage-media'

// The watch page tests/watch-stage.spec.ts drives: the real page over a GraphQL client that answers a show of two
// Crunchyroll episodes and a show of three plugin releases, all out, and nothing else; the second plugin episode is on
// Crunchyroll too. The embed it frames for the first is ./watch-stage-player.tsx, the package it mounts for the second
// ./watch-stage-plugin.ts. With `stageHoldMedia` on the window, the shows are answered once `releaseMedia` is called.

const show = (uri: string, count: number, episodeUri: (number: number) => string, handle: (number: number) => object[]) => ({
  uri,
  titles: [{ title: 'Spec Stage' }],
  type: 'ANIME',
  categories: uri === PLUGIN_SOURCE_MEDIA ? ['ANIME', 'SERIES'] : [],
  episodeCount: count,
  status: 'FINISHED',
  settled: true,
  seasons: [],
  relations: [],
  handles: [],
  episodes: Array.from({ length: count }, (_, index) => index + 1).map(number => ({
    uri: episodeUri(number),
    episodeNumber: number,
    releaseDate: '2020-01-01T00:00:00.000Z',
    titles: [{ title: `Stage ${number}` }],
    thumbnails: [],
    handles: handle(number).map(node => ({ relation: 'SAME_AS', node })),
  })),
})
const shows: Record<string, object> = {
  [STAGE_MEDIA]: show(STAGE_MEDIA, 2, stageEpisode, number => [{ uri: `cr:GSTAGE${number}`, origin: 'cr', id: `GSTAGE${number}`, url: `https://www.crunchyroll.com/watch/GSTAGE${number}` }]),
  [PLUGIN_SOURCE_MEDIA]: show(PLUGIN_SOURCE_MEDIA, 3, pluginEpisode, number => [
    { uri: `${PLUGIN_SOURCE_ORIGIN}:${number}`, origin: PLUGIN_SOURCE_ORIGIN, id: String(number), url: `plugin-stream://stage${number}` },
    ...number === CHAPTERLESS_PLUGIN ? [{ uri: 'cr:GPLUGIN2', origin: 'cr', id: 'GPLUGIN2', url: CHAPTERLESS_ON_CRUNCHYROLL }] : [],
  ]),
}
const origins = {
  originPage: {
    nodes: [
      { id: 'cr', url: 'https://www.crunchyroll.com', name: 'Crunchyroll', icon: null, color: null, isApiOnly: false },
      { id: PLUGIN_SOURCE_ORIGIN, url: 'https://sources.spec.test', name: 'Spec Source', icon: null, color: null, isApiOnly: false },
    ],
  },
}

const held = 'stageHoldMedia' in window ? new Promise(resolve => Object.assign(window, { releaseMedia: resolve })) : undefined

const answers: Exchange = () => operations => pipe(
  operations,
  filter(operation => operation.kind !== 'teardown'),
  mergeMap(operation => {
    const definition = operation.query.definitions.find(node => node.kind === 'OperationDefinition')
    const name = definition && 'name' in definition ? definition.name?.value : undefined
    const media = name === 'GetWatchMedia' ? shows[operation.variables?.input?.uri] : undefined
    const data = media ? { media }
      : name === 'GetWatchOrigins' ? origins
      : undefined
    const result = { operation, data, stale: false, hasNext: false }
    return !data ? never : media && held ? fromPromise(held.then(() => result)) : fromValue(result)
  }),
)

const client = new Client({ url: 'https://stage.test/graphql', exchanges: [answers] })

render(
  <RawIntlProvider value={intl}>
    <Provider value={client}>
      <Router>
        <PartySync/>
        <Route path={getRouterRoutePath(Routes.PARTY)} component={Party}/>
        <Route path={getRouterRoutePath(Routes.WATCH)} component={Watch}/>
      </Router>
    </Provider>
  </RawIntlProvider>,
  document.getElementById('root')!,
)
