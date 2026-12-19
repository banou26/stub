// FIRST: ./dom installs the document @emotion/react reads at module scope.
import { mount, unmount, withIntl } from './dom'

import type { PartyStore } from '../../../src/party/store'

import { act } from 'preact/test-utils'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vite-plus/test'

import { encodePartyMessage } from '../../../src/party/protocol'
import { createPartyStore, STATUS_HEARTBEAT_MS } from '../../../src/party/store'
import { api, fakeRoom, memoryStorage } from '../party/fake-room'

// The FKN extension's permission sheet keeps Allow not ready while any box of the page lies over the frame it opens
// in, an empty and transparent one too (measured 2026-12-19). So the positions rail of a party is out of the layout
// while it has no marker, as it is at every player mount: no duration yet.

const current = vi.hoisted(() => ({ store: undefined as unknown as PartyStore }))
vi.mock('../../../src/party', () => ({ party: new Proxy({}, { get: (_, key) => current.store[key as keyof PartyStore] }) }))
// lucide-react is CommonJS and requires react under node; the chat's icons, which the rail never draws
vi.mock('lucide-react', () => ({ MessageCircle: () => null, Send: () => null, X: () => null }))

const { PartyPositions } = await import('../../../src/components/party-positions')

const PATH = '/watch/a/b'

// linkedom lays nothing out, so a box here is as wide as a browser's: none while hidden
Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get (this: HTMLElement) { return this.hidden ? 0 : 1000 } })

/** Stub's own player, its control bar and seek bar in view, as align() reads them. */
const ownPlayer = () => {
  const page = document.createElement('div')
  page.innerHTML = '<div class="control-bar"><div class="progress-bar"><div class="padding"></div></div></div>'
  const at = (top: number) => ({ top, bottom: top + 20, left: 16, right: 1184, width: 1168, height: 20, x: 16, y: top, toJSON: () => ({}) })
  Object.defineProperty(page.querySelector('.progress-bar'), 'getBoundingClientRect', { value: () => at(300) })
  Object.defineProperty(page.querySelector('.padding'), 'getBoundingClientRect', { value: () => at(292) })
  return { contentDocument: page, getBoundingClientRect: () => at(0) } as unknown as HTMLIFrameElement
}

const hosts: HTMLElement[] = []
beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(1_788_700_000_000)
  Object.assign(globalThis, { location: { pathname: PATH, search: '' } })
})
afterEach(() => {
  while (hosts.length) unmount(hosts.pop()!)
  vi.useRealTimers()
})

let seq = 0
/** A host in a party of two whose follower has said nothing yet, over `embed`, with a player that knows no duration. */
const render = async (embed?: HTMLIFrameElement) => {
  const fake = fakeRoom({ self: 'host', owner: 'host', members: ['host', 'f1'] })
  current.store = createPartyStore(api(fake.room), memoryStorage())
  await current.store.create()
  const player = { duration: 0 }
  const host = mount(withIntl(<PartyPositions link={{ duration: () => player.duration }} embed={embed}/>))
  hosts.push(host)
  await act(async () => {})
  const rail = host.querySelector<HTMLElement>('[data-party-positions]')!
  const said = (time: number) => act(() => {
    fake.emit({ type: 'message', message: { envelope: null, seq: ++seq, from: 'f1', at: Date.now(), text: encodePartyMessage({ t: 'status', s: 'ready', path: PATH, time, rate: 0 }) }, replayed: false })
  })
  const wait = (ms: number) => act(() => { vi.advanceTimersByTime(ms) })
  return { rail, player, said, wait }
}

describe.each([{ player: 'Stub\'s own player', embed: ownPlayer }, { player: 'a source package\'s player', embed: () => undefined }])('the party\'s positions over $player', ({ embed }) => {
  test('are out of the layout with no marker, show the peer once a duration exists, and leave when it goes quiet', async () => {
    const { rail, player, said, wait } = await render(embed())
    expect(rail, 'the control: the rail is drawn in a party of two').toBeTruthy()
    expect(rail.hidden, 'no marker yet').toBe(true)

    said(600)
    await wait(1_000)
    expect(rail.hidden, 'a peer\'s position, and no duration yet').toBe(true)
    expect(rail.querySelectorAll('button')).toHaveLength(0)

    player.duration = 1_200
    await wait(1_000)
    expect(rail.hidden, 'a marker').toBe(false)
    expect([...rail.querySelectorAll('button')].map(button => button.style.left)).toEqual(['500px'])

    await wait(2 * STATUS_HEARTBEAT_MS)
    expect(rail.querySelectorAll('button'), 'the peer\'s position expired').toHaveLength(0)
    expect(rail.hidden).toBe(true)

    said(660)
    await wait(1_000)
    expect(rail.hidden, 'the peer speaks again').toBe(false)
    expect([...rail.querySelectorAll('button')].map(button => button.style.left)).toEqual(['550px'])
  })

  // the rail measures and aligns nothing in a tab out of view, so its render alone keeps it out
  test('are out of the layout from their first render, in a tab out of view too', async () => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: true })
    try {
      const { rail } = await render(embed())
      expect(rail.hidden).toBe(true)
    } finally {
      delete (document as { hidden?: boolean }).hidden
    }
  })
})
