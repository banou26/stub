import { button, mount, unmount, withIntl } from '../components/dom'
import { act } from 'preact/test-utils'
import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'

const testData = vi.hoisted(() => ({
  account: (_change: { switched: boolean }) => {},
  connected: true,
  device: 'device-a',
  read: vi.fn(async (_sessions: object, _signal: AbortSignal): Promise<unknown[]> => []),
  save: vi.fn(async () => 1),
  clear: vi.fn(async () => {}),
}))
vi.mock('../../../src/worker', () => ({
  trackingDevice: async () => testData.device,
  importTrackingHistory: testData.save,
  clearTrackingHistory: testData.clear,
}))
vi.mock('../../../src/tracking/import-history', () => ({ readAniListHistory: testData.read }))
vi.mock('../../../src/tracking/site-sessions', () => ({ sessionResolvers: {} }))
vi.mock('../../../src/tracking/fkn-cloud-live', () => ({
  onTrackerAccountChange: async (listener: typeof testData.account) => {
    testData.account = listener
    return () => {}
  },
}))

const { setSourceEnabled } = await import('../../../src/sources/disabled-sources')
const { readAutoPause, autoPauseAccountChanged, setAutoPause } = await import('../../../src/tracking/auto-pause-setting')
const { ActivitySettings } = await import('../../../src/router/settings/activity')
const sites = {
  isConnected: () => testData.connected,
  watch: () => () => {},
  signIn: async () => 'authed' as const,
  signOut: async () => {},
}

const store = new Map<string, string>()
let host: HTMLElement
beforeEach(() => {
  store.clear()
  testData.connected = true
  testData.device = 'device-a'
  vi.clearAllMocks()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => store.set(key, value),
    removeItem: (key: string) => store.delete(key),
  })
})
afterEach(() => {
  if (host) unmount(host)
  vi.unstubAllGlobals()
})
const open = async () => act(async () => { host = mount(withIntl(<ActivitySettings sites={sites}/>)) })
const press = async (label: string) => act(async () => { button(host, label)!.click() })

test('automatic changes require opt-in and stop when the tracker moves', async () => {
  await open()
  expect(readAutoPause()).toBe(false)
  await act(async () => { await setAutoPause(true) })
  expect(readAutoPause()).toBe(true)
  testData.device = 'device-b'
  await act(async () => { autoPauseAccountChanged() })
  expect(readAutoPause()).toBe(false)
  await act(async () => { await setAutoPause(false) })
  expect(store.size).toBe(0)
})

test('import is explicit and clear needs confirmation, with no write to a remote tracker', async () => {
  await open()
  expect(testData.read).not.toHaveBeenCalled()
  await press('Import AniList history')
  await vi.waitFor(() => expect(testData.save).toHaveBeenCalledWith('device-a', []))
  expect(host.textContent).toContain('1 change imported')
  await press('Clear history')
  expect(testData.clear).not.toHaveBeenCalled()
  await press('Cancel')
  expect(testData.clear).not.toHaveBeenCalled()
  await press('Clear history')
  await press('Clear history')
  await vi.waitFor(() => expect(testData.clear).toHaveBeenCalledWith('device-a'))
})

test('a delayed import never reaches a different account', async () => {
  const pending = Promise.withResolvers<unknown[]>()
  testData.read.mockImplementationOnce(() => pending.promise)
  await open()
  await press('Import AniList history')
  await vi.waitFor(() => expect(testData.read).toHaveBeenCalled())
  await act(async () => {
    testData.account({ switched: true })
    pending.resolve([])
  })
  expect(testData.save).not.toHaveBeenCalled()
})

test('disconnected AniList never offers an import', async () => {
  testData.connected = false
  await open()
  expect(button(host, 'Import AniList history')).toBeFalsy()
  expect(testData.read).not.toHaveBeenCalled()
})

test('disabling AniList cancels a pending import before another page or write, even if re-enabled', async () => {
  const pending = Promise.withResolvers<unknown[]>()
  testData.read.mockImplementationOnce(() => pending.promise)
  await open()
  await press('Import AniList history')
  await vi.waitFor(() => expect(testData.read).toHaveBeenCalled())
  const signal = testData.read.mock.calls[0]![1]
  await act(async () => { setSourceEnabled('anilist', false) })
  expect(button(host, 'Import AniList history')).toBeFalsy()
  expect(button(host, 'Clear history')).toBeTruthy()
  expect(signal.aborted).toBe(true)
  await act(async () => { setSourceEnabled('anilist', true); pending.resolve([]) })
  expect(testData.save).not.toHaveBeenCalled()
})

test('a confirmation opened on an old account cannot clear the next one', async () => {
  await open()
  await press('Clear history')
  await act(async () => { testData.account({ switched: true }) })
  expect(button(host, 'Cancel')).toBeFalsy()
  expect(testData.clear).not.toHaveBeenCalled()
})

test('an unrelated source change leaves a local clear confirmation intact while AniList is disabled', async () => {
  setSourceEnabled('anilist', false)
  await open()
  await press('Clear history')
  await act(async () => { setSourceEnabled('mal', false) })
  expect(button(host, 'Cancel')).toBeTruthy()
  await press('Clear history')
  await vi.waitFor(() => expect(testData.clear).toHaveBeenCalledWith('device-a'))
})
