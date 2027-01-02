import type { Resolvers as WorkerResolvers } from './worker/yoga'

import { expose }  from 'osra'
import { relayWorker } from '@fkn/lib'

// @ts-expect-error
import Worker from './worker/index?worker'
import { fetch } from './utils/fetch'
import { forgetOfflineBrowse } from './router/offline/store'
import { sessionResolvers } from './tracking/site-sessions'
import { readDisabledSources, watchDisabledSources } from './sources/disabled-sources'
import { readPickedCountry, watchPickedCountry } from './sources/country'
import { readMergeOrder, watchMergeOrder } from './sources/merge-order'
import { viewerLanguages, watchViewerLanguages } from './viewer-languages'

const worker = new Worker()

// FKN in the worker, for the stub tracker's list: its storage calls and the account change it listens
// to are then one realm's, which is what keeps a check's calls in one account (tracking/account-link.ts)
relayWorker(worker).catch(error => console.warn('tracking: FKN relay', error))

const resolvers = { fetch }

export type Resolvers = typeof resolvers

void expose<typeof resolvers>(
  resolvers,
  {
    transport: worker,
    key: 'fetch'
  }
)

// the trackers' way to a site's page holding the viewer's own session (src/worker/site-sessions.ts)
void expose<typeof sessionResolvers>(
  sessionResolvers,
  {
    transport: worker,
    key: 'sessions'
  }
)

const { handleRequest, registerRemoteSource, unregisterRemoteSource, configureRemoteSource, openRemoteSettings, closeRemoteSettings, remoteAccount, remoteCheck, remotePicker, remotePlayer, fetchRemoteChapters, finishSourceCheck, selectRemoteRelease, fetchRemoteCatalogItems, runRemoteCatalogAction, findRemoteSubtitles, loadRemoteSubtitle, selectRemoteSubtitle, exportAnswers, exportAsks, graphCounts, traceGraph, traceAnswer, startGraph, setDisabledSources, setPickedCountry, setMergeOrder, setViewerLanguages, trackerCheck, trackerFocused, trackingDevice, exportList, openOfflineList, watchOfflineOwner, openRewind, clearTrackingHistory, importTrackingHistory, importTrackerList, searchScene, fetchPerson, fetchPersonCreditsPage, fetchImdbTitleCredits, readChapter } = await expose<WorkerResolvers>(
  {},
  {
    transport: worker,
    key: 'yoga'
  }
)

// Before the engine boots, so its first pass merges in the viewer's order and none re-merges for it.
await Promise.all([setMergeOrder(readMergeOrder()), watchOfflineOwner(async () => forgetOfflineBrowse())])
watchMergeOrder(() => { void setMergeOrder(readMergeOrder()) })

// Every subscription needs a seeded catalogue and a running scheduler on its first read.
await startGraph()

// Awaited for the same reason: the page's first question must not reach a source turned off in Settings.
await setDisabledSources(readDisabledSources())
watchDisabledSources(() => { void setDisabledSources(readDisabledSources()) })
await setPickedCountry(readPickedCountry())
watchPickedCountry(() => { void setPickedCountry(readPickedCountry()) })
await setViewerLanguages(viewerLanguages())
watchViewerLanguages(() => { void setViewerLanguages(viewerLanguages()) })

export {
  handleRequest,
  registerRemoteSource,
  unregisterRemoteSource,
  configureRemoteSource,
  openRemoteSettings,
  closeRemoteSettings,
  remoteAccount,
  remoteCheck,
  remotePicker,
  remotePlayer,
  fetchRemoteChapters,
  finishSourceCheck,
  selectRemoteRelease,
  fetchRemoteCatalogItems,
  runRemoteCatalogAction,
  findRemoteSubtitles,
  loadRemoteSubtitle,
  selectRemoteSubtitle,
  exportAnswers,
  exportAsks,
  graphCounts,
  // Section 7.5, for the `/debug/trace` page (`?trace=1` on a media view puts the link to it on
  // screen).
  traceGraph,
  traceAnswer,
  // what only the page sees, for the stub tracker's list
  trackerCheck,
  trackerFocused,
  trackingDevice,
  exportList,
  openOfflineList,
  openRewind,
  clearTrackingHistory,
  importTrackingHistory,
  importTrackerList,
  searchScene,
  fetchPerson,
  fetchPersonCreditsPage,
  fetchImdbTitleCredits,
  readChapter
}
