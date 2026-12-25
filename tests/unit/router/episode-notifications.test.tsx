import { mount, unmount, withIntl } from '../components/dom'

import type { NotificationState } from '@fkn/lib/contract'
import { useContext } from 'preact/hooks'
import { act } from 'preact/test-utils'
import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'

const broker = vi.hoisted(() => ({
  allowed: vi.fn<(category: string) => Promise<NotificationState>>(),
  request: vi.fn<() => Promise<NotificationState>>(),
  notify: vi.fn(async () => 'shown'),
  changed: (_event: { switched: boolean }) => {},
  stop: vi.fn(),
  list: vi.fn(),
}))
vi.mock('@fkn/lib', () => ({ notifications: broker }))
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
  broker.list.mockReturnValue({ rows: [], stored: {}, now: 5, listsReady: true, asks: null })
})

afterEach(() => {
  if (host) unmount(host)
  host = undefined
  Object.assign(window, { parent: window })
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

test('the website never contacts notifications or starts a second list reader', async () => {
  Object.assign(window, { parent: window })
  await show()
  await focus()
  expect(broker.allowed).not.toHaveBeenCalled()
  expect(broker.request).not.toHaveBeenCalled()
  expect(broker.list).not.toHaveBeenCalled()
  expect(button()).toBeNull()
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
