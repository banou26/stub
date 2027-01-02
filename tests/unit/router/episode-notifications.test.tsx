import { mount, unmount, withIntl } from '../components/dom'

import type { NotificationState, PlannedNotification } from '@fkn/lib/contract'
import { useContext } from 'preact/hooks'
import { act } from 'preact/test-utils'
import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'

import { setSite } from '../../../src/site'
import { askedOfStore } from '../../../src/router/home/new-episodes'

const broker = vi.hoisted(() => ({
  allowed: vi.fn<(category: string) => Promise<NotificationState>>(),
  request: vi.fn<() => Promise<NotificationState>>(),
  notify: vi.fn(async () => 'shown'),
  schedule: vi.fn<(category: string, list: PlannedNotification[]) => Promise<NotificationState>>(),
  device: vi.fn<() => Promise<string>>(),
  availability: vi.fn<() => Promise<string>>(),
  unlocked: vi.fn<() => Promise<boolean>>(),
  files: vi.fn(),
  changed: (_event: { switched: boolean }) => {},
  stop: vi.fn(),
  list: vi.fn(),
}))
const extension = vi.hoisted(() => ({
  readExtensionHandshake: vi.fn(),
  getBackgroundRun: vi.fn(async () => false),
  requestBackgroundRun: vi.fn(async () => 'granted'),
  stopBackgroundRun: vi.fn(async () => {}),
}))
vi.mock('@fkn/lib/extension', () => extension)
vi.mock('@fkn/lib', () => ({ notifications: broker }))
vi.mock('../../../src/worker', () => ({ trackingDevice: broker.device }))
vi.mock('../../../src/tracking/fkn-cloud-live', () => ({
  trackerCloud: { availability: broker.availability, unlocked: broker.unlocked, list: broker.files },
}))
vi.mock('@fkn/lib/account', () => ({
  onChange: async (changed: typeof broker.changed) => { broker.changed = changed; return broker.stop },
}))
vi.mock('lucide-react', () => ({ Bell: () => null, ChevronRight: () => null }))
vi.mock('../../../src/router/home/listed-store', () => ({ useListedStore: broker.list }))

const { EpisodeNotifications, EpisodeHeading, EpisodeOffer } = await import('../../../src/router/home/episode-notifications')
const Controls = () => <EpisodeHeading offer={useContext(EpisodeOffer)}/>
const settle = () => act(async () => { await Promise.resolve() })
let host: HTMLElement | undefined
const button = () => host?.querySelector('button')
const show = async () => {
  host = mount(withIntl(<EpisodeNotifications><Controls/></EpisodeNotifications>))
  await settle()
}
const focus = () => act(async () => { window.dispatchEvent(new Event('focus')) })

beforeEach(() => {
  Object.assign(window, { parent: {} })
  broker.allowed.mockReset().mockResolvedValue('ask')
  broker.request.mockReset().mockResolvedValue('off')
  broker.schedule.mockReset().mockResolvedValue('on')
  broker.device.mockReset().mockResolvedValue('stub-device')
  broker.availability.mockReset().mockResolvedValue('disconnected')
  broker.unlocked.mockReset().mockResolvedValue(true)
  broker.files.mockReset().mockResolvedValue({ ok: [{ path: 'tracking/v1/joined/stub-device' }] })
  broker.list.mockReturnValue({ rows: [], stored: {}, now: 5, listsReady: true, asks: null })
  extension.readExtensionHandshake.mockReturnValue({ status: 'ok', operations: ['backgroundRun'] })
  extension.getBackgroundRun.mockResolvedValue(false)
})

afterEach(() => {
  if (host) unmount(host)
  host = undefined
  Object.assign(window, { parent: window })
  vi.unstubAllGlobals()
  setSite('stub')
  vi.clearAllMocks()
})

test('the website without support never contacts notifications or starts a second list reader', async () => {
  Object.assign(window, { parent: window })
  await show()
  await focus()
  expect(broker.allowed).not.toHaveBeenCalled()
  expect(broker.request).not.toHaveBeenCalled()
  expect(broker.list).not.toHaveBeenCalled()
  expect(button()).toBeNull()
})

const website = (permission: NotificationPermission = 'default') => {
  Object.assign(window, { parent: window, top: window })
  const request = vi.fn(async (): Promise<NotificationPermission> => {
    Object.assign(Notification, { permission: 'granted' })
    return 'granted'
  })
  const values = new Map<string, string>()
  const storage = {
    getItem: (name: string) => values.get(name) ?? null,
    setItem: (name: string, value: string) => values.set(name, value),
    removeItem: (name: string) => values.delete(name),
  }
  vi.stubGlobal('localStorage', storage)
  vi.stubGlobal('location', new URL('https://stub.fkn.app/'))
  vi.stubGlobal('Notification', { permission, requestPermission: request })
  const register = vi.fn(async () => ({ active: { state: 'activated' } }))
  vi.stubGlobal('navigator', {
    locks: { request: (_: string, run: () => unknown) => run() },
    serviceWorker: { register },
  })
  return { request, register, values }
}

const press = async (label: string, during?: () => void) => {
  const target = [...host!.querySelectorAll('button')].find(item => item.textContent === label)
  expect(target, label).toBeTruthy()
  await act(async () => {
    target!.click()
    during?.()
    await new Promise(resolve => setTimeout(resolve, 0))
  })
  await settle()
}

test('website permission, background scheduling and Stop each take a separate press', async () => {
  const { request } = website()
  await show()
  expect(request).not.toHaveBeenCalled()
  expect(broker.list).not.toHaveBeenCalled()
  await press('Notify me', () => expect(request).toHaveBeenCalledOnce())
  expect(extension.requestBackgroundRun).not.toHaveBeenCalled()
  expect(broker.list).toHaveBeenCalled()
  extension.getBackgroundRun.mockResolvedValue(true)
  await press('Notify when Stub is closed', () => expect(extension.requestBackgroundRun).toHaveBeenCalledOnce())
  expect(host!.textContent).not.toContain('Notify when Stub is closed')
  extension.getBackgroundRun.mockResolvedValue(false)
  await press('Stop notifications')
  expect(extension.stopBackgroundRun).toHaveBeenCalledOnce()
  expect(button()?.textContent).toBe('Notify me')
  expect(broker.allowed).not.toHaveBeenCalled()
  expect(broker.notify).not.toHaveBeenCalled()
})

const phone = (host = 'stub.fkn.app') => {
  website()
  vi.stubGlobal('location', new URL('https://' + host + '/'))
  vi.stubGlobal('Notification', undefined)
}

const trackers = ['stub', 'anilist', 'mal', 'trakt', 'simkl'].map(id => ({
  tracker: { id, signedIn: id === 'stub' }, state: id === 'stub' ? 'LISTED' : 'SIGNED_OUT',
  stubDevice: id === 'stub' ? 'stub-device' : undefined,
}))
const full = { lists: trackers, rows: [], listsReady: true, now: 5, asking: false, stored: {}, asks: null }

test('a phone asks once in the click, then clears a complete, empty list through FKN alone', async () => {
  phone()
  broker.list.mockReturnValue(full)
  await show()
  expect(button()?.textContent).toBe('Notify me')
  expect(broker.list).not.toHaveBeenCalled()
  expect(broker.schedule).not.toHaveBeenCalled()
  broker.allowed.mockResolvedValue('on')
  await press('Notify me', () => expect(broker.request).toHaveBeenCalledOnce())
  await vi.waitFor(() => expect(broker.schedule).toHaveBeenCalledExactlyOnceWith('new-episodes', []))
  expect(broker.device).toHaveBeenCalledWith({ deviceOnly: true })
  expect(button()).toBeNull()
  expect(broker.notify).not.toHaveBeenCalled()
  expect(extension.readExtensionHandshake).not.toHaveBeenCalled()
})

const timed = (uri: string) => ({
  uri, type: 'TV', summary: { title: 'Watching', progress: 0, status: 'WATCHING' },
  nextAiringEpisode: { episodeNumber: 1, airingAt: new Date(Date.now() + 600_000).toISOString() },
})

test('a phone checks the page account when the old worker and list still name the same device', async () => {
  phone()
  broker.allowed.mockResolvedValue('on')
  broker.availability.mockResolvedValue('connected')
  broker.files.mockResolvedValue({ ok: [{ path: 'tracking/v1/joined/other-device' }] })
  broker.list.mockReturnValue({ ...full, rows: [timed('tvmaze:1')] })
  await show()
  await vi.waitFor(() => expect(broker.device).toHaveBeenCalledOnce())
  await settle()
  expect(broker.schedule).not.toHaveBeenCalled()
  expect(broker.device).toHaveBeenCalledWith({ accountOnly: true })
  expect(broker.files).toHaveBeenCalledOnce()
})

test('a connected phone can submit a list its own account recognizes', async () => {
  phone()
  broker.allowed.mockResolvedValue('on')
  broker.availability.mockResolvedValue('connected')
  broker.list.mockReturnValue({ ...full, rows: [timed('tvmaze:1')] })
  await show()
  await vi.waitFor(() => expect(broker.schedule).toHaveBeenCalledOnce())
  expect(broker.device).toHaveBeenCalledWith({ accountOnly: true })
  expect(broker.files).toHaveBeenCalledOnce()
})

test.each(['unknown', 'locked', 'failed', 'signed in during a guest check'])('no phone replacement while identity is uncertain (%s)', async cause => {
  phone()
  broker.allowed.mockResolvedValue('on')
  broker.availability.mockResolvedValue(cause === 'unknown' ? 'unknown' : 'connected')
  if (cause === 'locked') broker.unlocked.mockResolvedValue(false)
  if (cause === 'failed') broker.files.mockResolvedValue({ error: 'offline' })
  if (cause === 'signed in during a guest check') broker.availability.mockResolvedValueOnce('disconnected')
  broker.list.mockReturnValue(full)
  await show()
  await vi.waitFor(() => expect(broker.availability).toHaveBeenCalled())
  await settle()
  expect(broker.schedule).not.toHaveBeenCalled()
})

test.each([
  ['series', 'tvmaze:1', 'mal:30', null],
  ['anime', 'kitsu:30', 'tvmaze:1', 'TV'],
  ['anime', 'kitsu:30', 'tvmaze:1', null],
  ['anime', 'kitsu:30', 'jw:12', null],
] as const)('a null result outside %s does not hold back this site’s episode', async (site, here, elsewhere, type) => {
  setSite(site)
  phone(site + '.fkn.app')
  broker.allowed.mockResolvedValue('on')
  const other = { ...timed(elsewhere), type, nextAiringEpisode: null, mediaStatus: 'RELEASING' }
  broker.list.mockImplementation((_pause, include) => {
    const rows = [timed(here), other].filter(include)
    return { ...full, rows, asking: askedOfStore(rows, new Date()).length > 0 }
  })
  await show()
  await vi.waitFor(() => expect(broker.schedule).toHaveBeenCalledOnce())
  expect(broker.schedule.mock.calls[0]![1].map(notice => notice.path)).toEqual(['/title/' + here])
})

test.each(['movies.fkn.app', 'stub.localhost', 'stub.fkn.app:8080', 'elsewhere.example'])('a phone never asks on %s', async name => {
  phone(name)
  await show()
  expect(broker.allowed).not.toHaveBeenCalled()
  expect(button()).toBeNull()
})

test.each([
  { lists: undefined }, { lists: trackers.slice(0, -1) }, { listsReady: false }, { asking: true }, { error: Error('offline') },
  ...['LOADING', 'ERROR', 'PAUSED'].map(state => ({ lists: [...trackers.slice(0, -1), { ...trackers.at(-1), state }] })),
])('an incomplete phone snapshot leaves earlier alarms in place (%#)', async partial => {
  phone()
  broker.allowed.mockResolvedValue('on')
  broker.list.mockReturnValue({ ...full, ...partial })
  await show()
  await settle()
  expect(broker.list).toHaveBeenCalled()
  expect(broker.schedule).not.toHaveBeenCalled()
})

test.each(['account', 'permission', 'unmount'])('a late device check cannot submit after a change of %s', async event => {
  phone()
  const pending = Promise.withResolvers<string>()
  broker.device.mockReturnValueOnce(pending.promise)
  broker.allowed.mockResolvedValue('on')
  broker.list.mockReturnValue(full)
  await show()
  await vi.waitFor(() => expect(broker.device).toHaveBeenCalledOnce())
  broker.allowed.mockResolvedValue('off')
  if (event === 'account') await act(async () => { broker.changed({ switched: true }) })
  if (event === 'permission') await focus()
  if (event === 'unmount') { unmount(host!); host = undefined }
  pending.resolve('stub-device')
  await settle()
  expect(broker.schedule).not.toHaveBeenCalled()
})

test('permission in the browser by itself does not sign the viewer up, even if a background grant exists', async () => {
  const { request } = website('granted')
  extension.getBackgroundRun.mockResolvedValue(true)
  await show()
  expect(broker.list).not.toHaveBeenCalled()
  expect(button()?.textContent).toBe('Notify me')
  await press('Notify me')
  expect(request).not.toHaveBeenCalled()
  expect(button()?.textContent).toBe('Stop notifications')
  expect(extension.requestBackgroundRun).not.toHaveBeenCalled()
})

test('a refusal leaves the service worker and background permission alone', async () => {
  const { request, register } = website()
  request.mockImplementationOnce(async () => {
    Object.assign(Notification, { permission: 'denied' })
    return 'denied'
  })
  await show()
  await press('Notify me')
  await focus()
  expect(button()).toBeNull()
  expect(register).not.toHaveBeenCalled()
  expect(broker.list).not.toHaveBeenCalled()
  expect(extension.requestBackgroundRun).not.toHaveBeenCalled()
})

test('Firefox needs a second approval before its hidden tab starts, and an external Stop is picked up on return', async () => {
  website()
  await show()
  await press('Notify me')
  await press('Notify when Stub is closed')
  expect(button()?.textContent).toBe('Notify when Stub is closed')
  extension.getBackgroundRun.mockResolvedValue(true)
  await focus()
  await settle()
  expect(button()?.textContent).toBe('Stop notifications')
  extension.getBackgroundRun.mockResolvedValue(false)
  await focus()
  await settle()
  expect(button()?.textContent).toBe('Notify when Stub is closed')
  expect(extension.requestBackgroundRun).toHaveBeenCalledOnce()
})

test.each(['account', 'browser'])('a change of %s ends the previous schedule', async cause => {
  const { values } = website()
  await show()
  await press('Notify me')
  expect(values.size).toBeGreaterThan(0)
  if (cause === 'account') await act(async () => { broker.changed({ switched: true }) })
  else {
    Object.assign(Notification, { permission: 'denied' })
    await focus()
  }
  expect(values.size).toBe(0)
  expect(extension.stopBackgroundRun).toHaveBeenCalledOnce()
  expect(host!.textContent).not.toContain('Stop notifications')
})

test('a broken background declaration is retryable and leaves foreground alerts enabled', async () => {
  website()
  await show()
  await press('Notify me')
  extension.requestBackgroundRun.mockResolvedValueOnce('not-declared')
  await press('Notify when Stub is closed')
  expect(host?.querySelector('[role=alert]')?.textContent).toContain('Try again')
  expect(host?.textContent).toContain('Stop notifications')
  extension.requestBackgroundRun.mockResolvedValueOnce('denied')
  await press('Notify when Stub is closed')
  expect(host?.querySelector('[role=alert]')).toBeNull()
  expect(button()?.textContent).toBe('Notify when Stub is closed')
})

test.each(['https://preview.pages.dev/', 'https://stub.fkn.app:8888/', 'http://stub.localhost/'])('no offer on %s', async url => {
  website()
  vi.stubGlobal('location', new URL(url))
  await show()
  expect(button()).toBeNull()
  expect(extension.getBackgroundRun).not.toHaveBeenCalled()
})

test.each([[undefined], [[]], [['attachWindow']]])('no website offer without explicit operation support (%j)', async operations => {
  const { request } = website('granted')
  extension.readExtensionHandshake.mockReturnValue({ status: 'ok', operations })
  await show()
  expect(button()).toBeNull()
  expect(extension.getBackgroundRun).not.toHaveBeenCalled()
  expect(request).not.toHaveBeenCalled()
  expect(broker.list).not.toHaveBeenCalled()
})

test.each(['denied', 'unsupported', 'off'] as const)('no button or extra reading for %s', async state => {
  broker.allowed.mockResolvedValue(state)
  await show()
  expect(broker.allowed).toHaveBeenCalledExactlyOnceWith('new-episodes')
  expect(button()).toBeNull()
  expect(broker.request).not.toHaveBeenCalled()
  expect(broker.list).not.toHaveBeenCalled()
})

test('the question opens inside the click, once, and a refusal removes the offer', async () => {
  const answer = Promise.withResolvers<NotificationState>()
  broker.request.mockReturnValue(answer.promise)
  await show()
  expect(button()?.textContent).toBe('Notify me')
  expect(broker.request).not.toHaveBeenCalled()
  act(() => {
    button()!.click()
    expect(broker.request).toHaveBeenCalledOnce()
    button()!.click()
  })
  expect(button()?.disabled).toBe(true)
  await focus()
  expect(broker.request).toHaveBeenCalledOnce()
  broker.allowed.mockResolvedValue('off')
  answer.resolve('off')
  await settle()
  await focus()
  expect(button()).toBeNull()
  expect(broker.list).not.toHaveBeenCalled()
  expect(broker.request).toHaveBeenCalledOnce()
})

test('allow starts the schedule, turning the category off drops it and a stale reply cannot resume it', async () => {
  await show()
  broker.request.mockResolvedValue('on')
  broker.allowed.mockResolvedValue('on')
  await act(async () => { button()!.click() })
  await settle()
  expect(button()).toBeNull()
  expect(broker.list).toHaveBeenCalled()
  const stale = Promise.withResolvers<NotificationState>()
  broker.allowed.mockReturnValueOnce(stale.promise).mockResolvedValue('off')
  await focus()
  await focus()
  broker.list.mockClear()
  stale.resolve('on')
  await settle()
  expect(broker.list).not.toHaveBeenCalled()
  expect(broker.notify).not.toHaveBeenCalled()
})

test('coming back after a grant in Permissions checks again and account switches retire the old offer', async () => {
  broker.allowed.mockRejectedValueOnce(Error('offline')).mockResolvedValueOnce('on')
  await show()
  expect(button()).toBeNull()
  await focus()
  expect(broker.list).toHaveBeenCalled()
  await act(async () => { broker.changed({ switched: true }) })
  await settle()
  expect(button()?.textContent).toBe('Notify me')
  unmount(host!)
  host = undefined
  await settle()
  expect(broker.stop).toHaveBeenCalledOnce()
  const reads = broker.allowed.mock.calls.length
  await focus()
  expect(broker.allowed).toHaveBeenCalledTimes(reads)
})
