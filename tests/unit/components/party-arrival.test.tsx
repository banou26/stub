// Install the DOM before Emotion reads it.
import { mount, unmount, withIntl } from './dom'

import type { PartyStore } from '../../../src/party/store'
import { act } from 'preact/test-utils'
import { expect, test, vi } from 'vite-plus/test'

import { createPartyStore } from '../../../src/party/store'
import { encodePartyMessage } from '../../../src/party/protocol'
import { api, fakeRoom, memoryStorage } from '../party/fake-room'
import { fakePresence } from '../party/fake-presence'

const current = vi.hoisted(() => ({ store: undefined as unknown as PartyStore }))
vi.mock('lucide-react', () => ({ Users: () => null }))
vi.mock('../../../src/party', () => ({ party: new Proxy({}, { get: (_, key) => current.store[key as keyof PartyStore] }) }))
const { default: PartyArrival } = await import('../../../src/components/party-arrival')
const { useParty } = await import('../../../src/party/use-party')

const Host = () => {
  const state = useParty()
  return state.status === 'active' && state.role === 'host' ? <PartyArrival id={state.arrival}/> : null
}

test('the host’s status uses a late guest name and Social identity without extending its lifetime', async () => {
  vi.useFakeTimers()
  const fake = fakeRoom({ self: 'host', owner: 'host' })
  const social = fakePresence()
  current.store = createPartyStore(api(fake.room), memoryStorage(), social.social)
  await current.store.create()
  const host = mount(withIntl(<Host/>))
  try {
    const status = host.querySelector('[role="status"]')!
    expect(status.textContent).toBe('')
    act(() => { fake.emit({ type: 'joined', member: { ...fake.room.self, id: 'guest' } }) })
    expect(status.textContent).toBe('Someone joined your watch party')
    await act(async () => { await vi.advanceTimersByTimeAsync(3200) })
    act(() => { fake.emit({ type: 'message', replayed: false, message: {
      envelope: null, seq: 1, from: 'guest', at: 1, text: encodePartyMessage({ t: 'name', name: 'Lee' }),
    } }) })
    expect(status.textContent).toBe('Lee joined your watch party')
    act(() => { social.prove('guest', { displayName: 'Sam' }) })
    expect(status.querySelector('bdi')?.textContent).toBe('Sam')
    await act(async () => { await vi.advanceTimersByTimeAsync(1800) })
    expect(status.textContent).toBe('')
    expect(current.store.chat()).toEqual([])
  } finally {
    unmount(host)
    await current.store.leave()
    vi.useRealTimers()
  }
})
