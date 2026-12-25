import { STAGE_PLUGIN, PLUGIN_SOURCE_ORIGIN } from './watch-stage-media'

// What tests/watch-stage.spec.ts builds the watch page with in place of src/worker/index.ts: no source of a
// package picks anything, only the plugin source package plays, and no tracking provider is asked.
export const remoteAccount = async () => undefined
export const remotePicker = async () => null
export const remotePlayer = async (origin: string) => origin === PLUGIN_SOURCE_ORIGIN ? { pluginUri: STAGE_PLUGIN } : null
export const trackerCheck = async () => {}
export const selectRemoteRelease = async () => null
export const fetchRemoteCatalogItems = async () => []
export const runRemoteCatalogAction = async () => null
export const remoteCheck = async (origin: string) => origin === PLUGIN_SOURCE_ORIGIN && sessionStorage.getItem('stage.check')
  ? { url: 'https://sources.spec.test/check', passed: '#results', id: 7, backend: sessionStorage.getItem('stage.check') }
  : null
export const finishSourceCheck = async (origin: string, id: number, outcome: string, backend?: string) => {
  sessionStorage.setItem('stage.outcome', JSON.stringify([origin, id, outcome, backend]))
}
export const findRemoteSubtitles = async () => []
export const loadRemoteSubtitle = async () => ''
export const selectRemoteSubtitle = async () => []
