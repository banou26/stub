import { button, mount, unmount, withIntl } from '../components/dom'
import { act } from 'preact/test-utils'
import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'
import type { ExportResult, ExportSelection } from '../../../src/tracking/list-export'

const testData = vi.hoisted(() => ({
  account: (_change: { switched: boolean }) => {},
  connected: true,
  device: 'device-a',
  read: vi.fn(async (_sessions: object, _signal: AbortSignal): Promise<unknown[]> => []),
  save: vi.fn(async () => 1),
  clear: vi.fn(async () => {}),
  subscription: vi.fn(),
  mutation: vi.fn(),
  download: vi.fn((_name: string, _file: Blob) => {}),
  exportList: vi.fn(async (_choice: ExportSelection, _signal: AbortSignal): Promise<ExportResult> => ({ state: 'ready', json: '{"version":1}' })),
}))
vi.mock('urql', () => ({ useClient: () => testData }))
vi.mock('../../../src/worker', () => ({
  exportList: testData.exportList,
  trackingDevice: async () => testData.device,
  importTrackingHistory: testData.save,
  clearTrackingHistory: testData.clear,
}))
vi.mock('../../../src/utils/download-file', () => ({ downloadFile: testData.download }))
vi.mock('../../../src/tracking/import-history', () => ({ readAniListHistory: testData.read }))
vi.mock('../../../src/tracking/site-sessions', () => ({ sessionResolvers: {} }))
vi.mock('../../../src/tracking/fkn-cloud-live', () => ({
  onTrackerAccountChange: async (listener: typeof testData.account) => {
    testData.account = listener
    return () => {}
  },
}))

const { saidError } = await import('../../../src/i18n/said')
const { STORAGE_UNAVAILABLE } = await import('../../../src/sources/stub/storage-resolvers')
const { setSourceEnabled } = await import('../../../src/sources/disabled-sources')
const { readAutoPause, autoPauseAccountChanged, setAutoPause } = await import('../../../src/tracking/auto-pause-setting')
const { ActivitySettings } = await import('../../../src/router/settings/activity')
const sites = {
  isConnected: () => testData.connected,
  requestLists: vi.fn(),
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
  testData.subscription.mockReset()
  testData.mutation.mockReset()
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

const option = (word: string) => [...host.querySelectorAll('fieldset label')]
  .find(label => label.textContent?.trim() === word)?.querySelector('input')
const checked = (word: string) => {
  const input = option(word)!
  return (input.checked as boolean | undefined) ?? input.hasAttribute('checked')
}
const choose = (word: string, on = true) => act(() => {
  const input = option(word)!
  input.checked = on
  input.dispatchEvent(new Event('change', { bubbles: true }))
})

test('exports only the requested lists and keeps history off until chosen', async () => {
  await open()
  await press('Export My list')
  expect(testData.exportList).not.toHaveBeenCalled()
  expect(testData.download).not.toHaveBeenCalled()
  expect(checked('Stub')).toBe(true)
  expect(checked('Include Stub history')).toBe(false)
  for (const service of ['AniList', 'MyAnimeList', 'Simkl', 'Trakt']) expect(option(service)).toBeTruthy()
  choose('Include Stub history')
  choose('Simkl')
  expect(sites.requestLists).not.toHaveBeenCalled()
  await press('Download JSON')
  await vi.waitFor(() => expect(testData.download).toHaveBeenCalledOnce())
  expect(sites.requestLists).toHaveBeenCalledExactlyOnceWith(['stub', 'simkl'])
  expect(testData.exportList.mock.calls[0]![0]).toEqual({ trackers: ['stub', 'simkl'], history: true })
  const [name, file] = testData.download.mock.calls[0]!
  expect([name, file.type, await file.text()]).toEqual(['stub-list.json', 'application/json', '{"version":1}'])
  await press('Export My list')
  choose('Stub', false)
  expect(option('Include Stub history')).toBeFalsy()
  expect(button(host, 'Download JSON')!.disabled).toBe(true)
  choose('MyAnimeList')
  await press('Download JSON')
  await vi.waitFor(() => expect(testData.download).toHaveBeenCalledTimes(2))
  expect(testData.exportList.mock.calls[1]![0]).toEqual({ trackers: ['mal'], history: false })
  expect(testData.clear).not.toHaveBeenCalled()
  expect(testData.save).not.toHaveBeenCalled()
})

test.each(['cancel', 'account', 'disable', 'leave'])('a pending file never downloads after %s', async action => {
  const answer = Promise.withResolvers<ExportResult>()
  testData.exportList.mockReturnValueOnce(answer.promise)
  await open()
  await press('Export My list')
  choose('AniList')
  await press('Download JSON')
  await vi.waitFor(() => expect(testData.exportList).toHaveBeenCalledOnce())
  if (action === 'cancel') await press('Cancel')
  if (action === 'account') await act(async () => { testData.account({ switched: true }) })
  if (action === 'disable') await act(async () => { setSourceEnabled('anilist', false) })
  if (action === 'leave') await act(async () => { window.dispatchEvent(new Event('pagehide')) })
  expect(testData.exportList.mock.calls[0]![1].aborted).toBe(true)
  await act(async () => { answer.resolve({ state: 'ready', json: 'previous' }) })
  expect(testData.download).not.toHaveBeenCalled()
})

test('locked storage and a missing tracker do not create a misleading download', async () => {
  testData.exportList.mockResolvedValueOnce({ state: 'locked' }).mockResolvedValueOnce({ state: 'missing', tracker: 'trakt' })
  await open()
  await press('Export My list')
  await press('Download JSON')
  await vi.waitFor(() => expect(host.textContent).toContain('locked on this device'))
  choose('Trakt')
  await press('Download JSON')
  await vi.waitFor(() => expect(host.textContent).toContain('Could not read the list on Trakt'))
  expect(testData.download).not.toHaveBeenCalled()
})

// Safari gives a private window no storage for the list, which only a regular tab helps
test('a private window is told to use a regular tab, and another failure keeps its own words', async () => {
  await open()
  await press('Export My list')
  for (const label of ['Download JSON', 'View JSON']) {
    testData.exportList.mockRejectedValueOnce(saidError(STORAGE_UNAVAILABLE)).mockRejectedValueOnce(new Error('Failed to fetch'))
    await press(label)
    await vi.waitFor(() => expect(host.querySelector('[role="alert"]')?.textContent).toBe('Storage unavailable. Try a regular tab.'))
    await press(label)
    await vi.waitFor(() => expect(host.querySelector('[role="alert"]')?.textContent).toBe('Could not download file.'))
  }
  await press('Cancel')
  testData.clear.mockRejectedValueOnce(saidError(STORAGE_UNAVAILABLE)).mockRejectedValueOnce(new Error('Failed to fetch'))
  for (const words of ['Storage unavailable. Try a regular tab.', 'Not saved.']) {
    await press('Clear history')
    await press('Clear history')
    await vi.waitFor(() => expect(host.querySelector('[role="status"]')?.textContent).toBe(words))
  }
})

test('viewing JSON keeps it local until Copy, and switching accounts closes the text', async () => {
  const writeText = vi.fn(async (_value: string) => {})
  vi.stubGlobal('navigator', { clipboard: { writeText } })
  await open()
  await press('Export My list')
  choose('Simkl')
  await press('View JSON')
  const preview = () => host.querySelector('textarea')
  await vi.waitFor(() => expect(preview()?.value).toBe('{"version":1}'))
  expect(testData.exportList.mock.calls[0]![0]).toEqual({ trackers: ['stub', 'simkl'], history: false })
  expect(testData.download).not.toHaveBeenCalled()
  expect(writeText).not.toHaveBeenCalled()
  await press('Copy')
  expect(writeText).toHaveBeenCalledExactlyOnceWith('{"version":1}')
  await act(async () => { testData.account({ switched: true }) })
  expect(preview()).toBeNull()
  expect(button(host, 'Export My list')).toBeTruthy()
})

test('an unavailable clipboard leaves the JSON available for manual selection until Close', async () => {
  vi.stubGlobal('navigator', { clipboard: { writeText: async () => { throw Error('unavailable') } } })
  await open()
  await press('Export My list')
  await press('View JSON')
  await vi.waitFor(() => expect(button(host, 'Copy')).toBeTruthy())
  await press('Copy')
  expect(host.textContent).toContain('Could not copy text.')
  expect(host.querySelector('textarea')?.value).toBe('{"version":1}')
  await press('Close')
  expect(host.querySelector('textarea')).toBeNull()
  expect(testData.download).not.toHaveBeenCalled()
})

const inactive = (uri: string, title: string, trackers: string[]) => ({
  uri, summary: { title }, type: 'TV',
  answers: trackers.map(id => ({
    tracker: { id, name: id === 'mal' ? 'MyAnimeList' : id === 'anilist' ? 'AniList' : 'Stub', canWrite: true },
    state: 'LISTED', entry: { _id: id + uri, updatedAt: '2020-01-01T00:00:00Z', status: 'WATCHING', progress: 2 },
  })),
})
const respond = (...answers: unknown[]) => ({
  subscribe: (next: (answer: unknown) => void) => {
    for (const result of answers) next(result)
    return { unsubscribe: vi.fn() }
  },
})
const lists = (rows: unknown[]) => respond({ data: { viewerLists: { rows, lists: [] } } })
const media = (uri: string, changes = {}) => respond(
  { data: { media: { uri, settled: false } } },
  { data: { media: { uri, settled: true, status: 'FINISHED', categories: ['ANIME'], type: 'TV', episodes: [], ...changes } } },
)

test('Check now previews only eligible titles and trackers before a separate explicit pause', async () => {
  const first = inactive('anilist:1', 'Frieren', ['stub', 'anilist', 'mal', 'simkl'])
  const caughtUp = inactive('anilist:2', 'Waiting for episode 3', ['stub'])
  const reading = inactive('anilist:3', 'Witch Hat Atelier', ['anilist'])
  setSourceEnabled('mal', false)
  testData.subscription.mockImplementation((_document, { medium, input }) => {
    if (!input) return medium === 'BOOK' ? lists([reading]) : lists([first, caughtUp])
    if (input.uri === caughtUp.uri) return media(input.uri, { status: 'RELEASING' })
    if (input.uri === reading.uri) return media(input.uri, { type: 'MANGA', categories: ['MANGA'] })
    return media(input.uri)
  })
  testData.mutation.mockImplementation((_document, { input }) => ({
    toPromise: async () => ({ data: { saveListEntry: [{ tracker: input.trackers[0], outcome: 'SAVED' }] } }),
  }))
  await open()
  expect(testData.subscription).not.toHaveBeenCalled()
  expect(sites.requestLists).not.toHaveBeenCalled()
  await press('Check now')
  expect(sites.requestLists).toHaveBeenCalledExactlyOnceWith(['stub', 'anilist', 'mal'])
  await vi.waitFor(() => expect(button(host, 'Pause listed titles')).toBeTruthy())
  const rows = [...host.querySelectorAll('li')].map(item => item.textContent)
  expect(rows).toHaveLength(2)
  expect(rows[0]).toMatch(/Frieren.*Watching.*Paused.*Stub.*AniList/)
  expect(rows[0]).not.toMatch(/MyAnimeList|simkl/)
  expect(rows[1]).toMatch(/Witch Hat Atelier.*Reading.*Paused.*AniList/)
  expect(host.textContent).not.toContain('Waiting for episode 3')
  expect(testData.mutation).not.toHaveBeenCalled()
  expect(readAutoPause()).toBe(false)
  await press('Pause listed titles')
  await vi.waitFor(() => expect(testData.mutation).toHaveBeenCalledTimes(3))
  expect(host.querySelector('[data-pause-review] [role=status]')?.textContent).toBe('Saved')
  expect(testData.mutation.mock.calls.map(([, { input }]) => input)).toMatchObject([
    { uri: first.uri, medium: 'VIDEO', trackers: ['stub'], entry: { status: 'PAUSED' }, autoPause: { id: 'stubanilist:1', progress: 2 } },
    { uri: first.uri, trackers: ['anilist'] },
    { uri: reading.uri, medium: 'BOOK', trackers: ['anilist'] },
  ])
  expect(readAutoPause()).toBe(false)
})

test('an empty check, a failed check and a canceled check are distinct and never edit a list', async () => {
  testData.subscription.mockImplementation(() => lists([]))
  await open()
  await press('Check now')
  await vi.waitFor(() => expect(host.textContent).toContain('No titles to pause'))
  await press('Close')
  testData.subscription.mockImplementation(() => respond({ error: new Error('offline') }))
  await press('Check now')
  await vi.waitFor(() => expect(host.textContent).toContain('Check incomplete'))
  expect(host.textContent).not.toContain('No titles to pause')
  await press('Close')
  const unsubscribe = vi.fn()
  testData.subscription.mockImplementation(() => ({ subscribe: () => ({ unsubscribe }) }))
  await press('Check now')
  await press('Cancel')
  expect(unsubscribe).toHaveBeenCalled()
  expect(button(host, 'Check now')).toBeTruthy()
  expect(testData.mutation).not.toHaveBeenCalled()
})

test('a catalogue fallback without the requested ID is incomplete, not an empty list', async () => {
  testData.subscription.mockImplementation((_query, { medium, input }) => input
    ? media('ag:(offline:mal-1)', { status: null })
    : lists(medium === 'BOOK' ? [] : [inactive('anilist:1', 'Cowboy Bebop', ['stub'])]))
  await open()
  await press('Check now')
  await vi.waitFor(() => expect(host.textContent).toContain('Check incomplete'))
  expect(button(host, 'Pause listed titles')).toBeFalsy()
  expect(testData.mutation).not.toHaveBeenCalled()
})

test('a tracker or account switch invalidates the preview and a new playback protects the title at confirmation', async () => {
  const uri = 'anilist:1'
  testData.subscription.mockImplementation((_query, { medium, input }) => input
    ? media(uri)
    : lists(medium === 'BOOK' ? [] : [inactive(uri, 'Cowboy Bebop', ['stub', 'mal'])]))
  await open()
  await press('Check now')
  await vi.waitFor(() => expect(button(host, 'Pause listed titles')).toBeTruthy())
  await act(async () => testData.account({ switched: true }))
  expect(button(host, 'Pause listed titles')).toBeFalsy()
  await press('Check now')
  await act(async () => setSourceEnabled('mal', false))
  expect(button(host, 'Check now')).toBeTruthy()
  await press('Check now')
  await vi.waitFor(() => expect(button(host, 'Pause listed titles')).toBeTruthy())
  store.set('stub.player.continue', JSON.stringify([{ uri, at: Date.now() }]))
  await press('Pause listed titles')
  await vi.waitFor(() => expect(host.textContent).toContain('Not saved.'))
  expect(testData.mutation).not.toHaveBeenCalled()
})

test('an unavailable tracker after a successful pause preserves the first result', async () => {
  const uri = 'anilist:1'
  testData.subscription.mockImplementation((_query, { medium, input }) => input
    ? media(uri)
    : lists(medium === 'BOOK' ? [] : [inactive(uri, 'Cowboy Bebop', ['stub', 'mal'])]))
  testData.mutation.mockReturnValueOnce({ toPromise: async () => ({ data: { saveListEntry: [{ tracker: 'stub', outcome: 'SAVED' }] } }) })
    .mockReturnValueOnce({ toPromise: async () => { throw new Error('unavailable') } })
  await open()
  await press('Check now')
  await vi.waitFor(() => expect(button(host, 'Pause listed titles')).toBeTruthy())
  await press('Pause listed titles')
  await vi.waitFor(() => expect(host.querySelector('li')?.textContent).toMatch(/Stub · Paused.*MyAnimeList · Not saved/))
  expect(host.querySelector('[data-pause-review] [role=status]')?.textContent).toBe('Status')
})

test('the preview holds the automatic writer lock through review and releases it on close', async () => {
  let held = false
  const request = vi.fn(async (_name: string, _options: object, run: (lock: object) => Promise<void>) => {
    held = true
    try { await run({}) } finally { held = false }
  })
  vi.stubGlobal('navigator', { locks: { request } })
  const uri = 'anilist:1'
  testData.subscription.mockImplementation((_query, { medium, input }) => input
    ? media(uri)
    : lists(medium === 'BOOK' ? [] : [inactive(uri, 'Cowboy Bebop', ['stub'])]))
  await open()
  await act(async () => { await setAutoPause(true) })
  await press('Check now')
  await vi.waitFor(() => expect(button(host, 'Pause listed titles')).toBeTruthy())
  expect(request.mock.calls[0]?.[0]).toBe('stub:auto-pause')
  expect(held).toBe(true)
  await press('Close')
  expect(held).toBe(false)
  expect(testData.mutation).not.toHaveBeenCalled()
  expect(readAutoPause()).toBe(true)
  await act(async () => { await setAutoPause(false) })
})

test('an unfinished scan shows matches as they arrive but cannot apply a partial scan', async () => {
  const uri = 'anilist:1'
  const rows = [inactive(uri, 'Cowboy Bebop', ['stub']), inactive('anilist:2', 'Later', ['stub'])]
  const unsubscribe = vi.fn()
  testData.subscription.mockImplementation((_query, { medium, input }) => {
    if (!input) return lists(medium === 'BOOK' ? [] : rows)
    return input.uri === uri ? media(uri) : { subscribe: () => ({ unsubscribe }) }
  })
  await open()
  await press('Check now')
  await vi.waitFor(() => expect(host.textContent).toContain('Cowboy Bebop'))
  expect(host.textContent).toContain('2 / 2')
  expect(button(host, 'Pause listed titles')).toBeFalsy()
  await press('Cancel')
  expect(unsubscribe).toHaveBeenCalledOnce()
  expect(host.textContent).not.toContain('Cowboy Bebop')
  expect(testData.mutation).not.toHaveBeenCalled()
})

test('a tracker change during confirmation stops the remaining writes, even on the same title', async () => {
  const uri = 'anilist:1'
  testData.subscription.mockImplementation((_query, { medium, input }) => input
    ? media(uri)
    : lists(medium === 'BOOK' ? [] : [inactive(uri, 'Cowboy Bebop', ['stub', 'mal'])]))
  const pending = Promise.withResolvers<object>()
  testData.mutation.mockReturnValue({ toPromise: () => pending.promise })
  await open()
  await press('Check now')
  await vi.waitFor(() => expect(button(host, 'Pause listed titles')).toBeTruthy())
  await press('Pause listed titles')
  await vi.waitFor(() => expect(testData.mutation).toHaveBeenCalledOnce())
  await act(async () => testData.account({ switched: true }))
  await act(async () => pending.resolve({ data: { saveListEntry: [{ tracker: 'stub', outcome: 'SAVED' }] } }))
  expect(testData.mutation).toHaveBeenCalledOnce()
  expect(button(host, 'Check now')).toBeTruthy()
})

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
  expect(sites.requestLists).toHaveBeenCalledExactlyOnceWith(['anilist'])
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
