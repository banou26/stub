// FIRST: ../components/dom installs the document @emotion/react reads at module scope.
import { mount, unmount, withIntl } from '../components/dom'

import { createPartyStore, type PartyStore } from '../../../src/party/store'

import { afterEach, describe, expect, test, vi } from 'vite-plus/test'
import { act } from 'preact/test-utils'
import { Router } from 'wouter'
import { memoryLocation } from 'wouter/memory-location'

import { encodePartyMessage } from '../../../src/party/protocol'
import { inviteFromHash } from '../../../src/party/invite'
import { fakePresence } from '../party/fake-presence'
import { api, fakeRoom, INVITE, memoryStorage } from '../party/fake-room'

const access = vi.hoisted(() => ({
  onAccess: vi.fn((_listener: (value: unknown) => void) => () => {}),
  ask: vi.fn(),
  setup: vi.fn(),
}))
vi.mock('../../../src/social', () => ({ social: access }))

// the REAL store, over a fake room each test builds, behind the module the page imports
const current = vi.hoisted(() => ({ store: undefined as unknown as PartyStore }))
// lucide-react is CommonJS and requires react under node; no behaviour here
vi.mock('lucide-react', () => ({ Ban: () => null, Check: () => null, Copy: () => null, LogOut: () => null, UserX: () => null }))
vi.mock('../../../src/party', async () => ({
  party: new Proxy({}, { get: (_, key) => current.store[key as keyof PartyStore] }),
  partyLink: (await import('../../../src/party/invite')).partyLink,
}))

// the sources this page's address names, those FKN holds for this tab alone among them, which no list stub keeps names
const added = { sources: [] as string[] }
const query = () => added.sources.length ? `?${added.sources.map(uri => `plugins=${uri}`).join('&')}` : ''

const { default: Party } = await import('../../../src/router/party')

const hosts: HTMLElement[] = []
afterEach(() => { while (hosts.length) unmount(hosts.pop()!); added.sources = [] })

const settle = () => act(() => new Promise(resolve => setTimeout(resolve, 0)))

/** The party page at `hash`, over a store `start` moved. */
const page = async (hash: string, start: (store: PartyStore) => Promise<unknown> | void = () => {}) => {
  Object.assign(globalThis, { location: { origin: 'https://stub.test', href: `https://stub.test/party${query()}${hash}`, hash } })
  await start(current.store)
  const location = memoryLocation({ path: '/party' })
  const host = mount(withIntl(<Router hook={location.hook} searchHook={location.searchHook}><Party/></Router>))
  hosts.push(host)
  await settle()
  return host
}
const room = (self: string, members: string[], joinError?: Parameters<typeof api>[1]) => {
  const fake = fakeRoom({ self, owner: 'host', members })
  current.store = createPartyStore(api(fake.room, joinError), memoryStorage())
  return fake
}
const status = (host: HTMLElement) => host.querySelector('.status')!.textContent

describe('the party page\'s English', () => {
  test('out of a party, its heading, and why it is not in one', async () => {
    room('me', ['host', 'me'])
    const host = await page('')
    expect(host.querySelector('h1.heading')?.textContent).toBe('Watch party')
    expect(status(host)).toBe('You are not in a party. Start one from the header.')
    unmount(hosts.pop()!)
    expect(status(await page('#not-an-invite'))).toBe('This invite link is broken. Ask the host for a new one.')
  })

  test.each(['short', 'scoped'])('a truncated %s invite shows the broken-link message without joining', async form => {
    const { room } = fakeRoom({ self: 'me', owner: 'host' })
    const rooms = api(room)
    current.store = createPartyStore(rooms, memoryStorage())
    const prefix = form === 'short' ? '' : 'https://anime.fkn.app/'
    const hash = `#${room.key}.${prefix}${room.name.slice(0, 23)}`
    const host = await page(hash)
    expect(rooms.join).not.toHaveBeenCalled()
    expect(status(host)).toBe('This invite link is broken. Ask the host for a new one.')
  })

  test('joining, and why a join failed or a party ended', async () => {
    current.store = createPartyStore({ available: async () => true, create: () => new Promise(() => {}), join: () => new Promise(() => {}) } as unknown as Parameters<typeof createPartyStore>[0], memoryStorage())
    expect(status(await page('', store => { void store.join(INVITE) }))).toBe('Joining the party…')
    unmount(hosts.pop()!)
    expect(status(await page(`#${INVITE}`))).toBe('Joining the party…')
    unmount(hosts.pop()!)

    const failed = [
      ['not-found', 'That party has ended.'], ['bad-key', 'The invite link is not valid.'], ['invalid', 'The invite link is broken.'],
      ['full', 'The party is full.'], ['blocked', 'You cannot join this party.'], ['unavailable', 'Parties are not available right now. Is FKN connected?'],
      ['rate-limited', 'Something went wrong.'],
    ] as const
    for (const [code, reason] of failed) {
      room('me', ['host', 'me'], code)
      expect(status(await page('', store => store.join(INVITE))), code).toBe(`Could not join. ${reason} OK`)
      unmount(hosts.pop()!)
      room('me', ['host', 'me'], code)
      expect(status(await page(`#${INVITE}`)), code).toBe(`Could not join. ${reason}`)
      unmount(hosts.pop()!)
    }

    const fake = room('me', ['host', 'me'])
    expect(status(await page('', async store => { await store.join(INVITE); fake.end('ended') }))).toBe('The party ended. OK')
  })

  test('a follower, with and without the invite it came by', async () => {
    room('me', ['host', 'me'])
    expect(status(await page(`#${INVITE}`))).toBe('You are in. Waiting for the host…')
    unmount(hosts.pop()!)
    room('me', ['host', 'me'])
    const host = await page('', store => store.join(INVITE))
    expect(status(host)).toBe('You are following the host. Go home')
    expect(host.querySelector('.status a')?.textContent).toBe('Go home')
    expect(host.querySelector('.section:last-child button')?.textContent).toBe(' Leave party')
  })

  test('the host\'s page: a name, the invite, who is in, and the door', async () => {
    const fake = room('host', ['host', 'ann'])
    const host = await page('', async store => {
      await store.create()
      fake.emit({ type: 'message', message: { envelope: null, seq: 1, from: 'ann', at: 1, text: encodePartyMessage({ t: 'name', name: 'Ann' }) }, replayed: false })
    })
    expect(status(host)).toBe('You are hosting.')
    expect([...host.querySelectorAll('.section > .label')].map(label => label.textContent)).toEqual(['Your name', 'Invite link', 'In the party (2)'])
    const [name, link] = [...host.querySelectorAll('.field input')]
    expect([name!.getAttribute('placeholder'), name!.getAttribute('aria-label'), link!.getAttribute('aria-label')]).toEqual(['What the party should call you', 'Your name', 'Invite link'])
    expect([...host.querySelectorAll('.field button')].map(button => button.textContent)).toEqual([' Save', ' Copy'])
    expect([...host.querySelectorAll('.row .badge')].map(badge => badge.textContent)).toEqual(['host', 'you'])
    expect([...host.querySelectorAll('.row')].at(-1)?.textContent).toBe('AnnannMake leader Kick Ban')
    expect(host.querySelector('.section:last-child button')?.textContent).toBe(' End party')
  })

  test('the owner can pass and reclaim playback without giving up moderation', async () => {
    const fake = room('host', ['host', 'ann'])
    const host = await page('', store => store.create())
    const row = (id: string) => host.querySelector<HTMLElement>(`[data-member="${id}"]`)!
    const control = (id: string) => row(id).querySelector<HTMLButtonElement>('button.lead')
    const deliver = (seq: number) => {
      const text = fake.sent.findLast(value => JSON.parse(value).t === 'leader')!
      act(() => fake.emit({ type: 'message', message: { envelope: null, seq, from: 'host', at: seq, text }, replayed: false }))
    }
    expect(control('ann')?.textContent).toBe('Make leader')
    await act(async () => { control('ann')!.click() })
    expect(status(host)).toBe('You are hosting.')
    deliver(1)
    expect(status(host)).toBe('Following ann')
    expect(row('ann').textContent).toContain('Leading')
    expect(row('ann').querySelectorAll('button.danger')).toHaveLength(2)
    expect(control('host')?.textContent).toBe('Take back control')
    expect(host.querySelector('.section:last-child button')?.textContent).toContain('End party')
    await act(async () => { control('host')!.click() })
    deliver(2)
    expect(status(host)).toBe('You are hosting.')
    expect(control('host')).toBeNull()
  })

  test('a guest leading playback can pass the lead but cannot remove anyone or end the party', async () => {
    const fake = room('ann', ['host', 'ann', 'eve'])
    const host = await page('', store => store.join(INVITE))
    expect(host.querySelector('button.lead')).toBeNull()
    const text = JSON.stringify({ wt: 1, t: 'leader', to: 'ann' })
    act(() => fake.emit({ type: 'message', message: { envelope: null, seq: 1, from: 'host', at: 1, text }, replayed: false }))
    expect(status(host)).toBe('Leading')
    expect(host.querySelector('[data-member="eve"] button.lead')?.textContent).toBe('Make leader')
    expect(host.querySelector('button.danger')).toBeNull()
    expect(host.querySelector('.section:last-child button')?.textContent).toContain('Leave party')
  })

  // Mutation: read the friend mark from anything but Social's own word, and a friend under a new key shows as one.
  test('renders the picture, the name and the @name Social proves, and the friend mark Social gives, with no other', async () => {
    const social = fakePresence()
    social.prove('host', { name: 'alice', displayName: 'Ali', friend: true, picture: 'data:image/png;base64,AAAA' })
    social.prove('bob', { name: 'bob', displayName: 'bob', picture: 'data:image/svg+xml,bob' })
    // a friend under a new key, whom Social shows by name and no longer as a friend
    social.prove('eve', { name: 'eve', displayName: 'Eve' })
    const fake = fakeRoom({ self: 'host', owner: 'host', members: ['host', 'bob', 'eve'] })
    current.store = createPartyStore(api(fake.room), memoryStorage(), social.social)
    const host = await page('', store => store.create())

    const hostRow = host.querySelector('[data-member="host"]')!
    expect(hostRow.querySelector('.party-avatar img')?.getAttribute('src')).toBe('data:image/png;base64,AAAA')
    expect(hostRow.querySelector('.name')?.textContent).toBe('Ali')
    expect(hostRow.querySelector('.handle')?.textContent).toBe('@alice')
    expect([...hostRow.querySelectorAll('.badge')].map(b => b.textContent)).toEqual(['friend', 'host', 'you'])

    const bobRow = host.querySelector('[data-member="bob"]')!
    expect(bobRow.querySelector('.party-avatar img')?.getAttribute('src')).toBe('data:image/svg+xml,bob')
    expect(bobRow.querySelector('.name.grow')?.textContent).toBe('@bob')

    const eveRow = host.querySelector('[data-member="eve"]')!
    expect([eveRow.querySelector('.name')?.textContent, eveRow.querySelector('.handle')?.textContent]).toEqual(['Eve', '@eve'])
    expect([...eveRow.querySelectorAll('.badge')].map(b => b.textContent)).toEqual([])
  })

  test('reads each picture at each draw: a change of Social draws the new one', async () => {
    const social = fakePresence()
    social.prove('host', { picture: 'blob:https://stub.test/first' })
    const fake = fakeRoom({ self: 'host', owner: 'host', members: ['host'] })
    current.store = createPartyStore(api(fake.room), memoryStorage(), social.social)
    const host = await page('', store => store.create())
    const picture = () => host.querySelector('[data-member="host"] .party-avatar img')?.getAttribute('src')
    expect(picture()).toBe('blob:https://stub.test/first')
    await act(() => { social.prove('host', { picture: 'blob:https://stub.test/second' }) })
    await settle()
    expect(picture()).toBe('blob:https://stub.test/second')
  })

  test('ignores an empty or unsafe picture and draws the initial of the name Social gives, a nickname included', async () => {
    const social = fakePresence()
    social.prove('host', { name: 'alice', displayName: 'Zed', friend: true, picture: '' })
    social.prove('bob', { name: 'bob', displayName: 'Bob', picture: 'javascript:alert(1)' })
    social.prove('carol', { name: 'carol', displayName: 'Mina', friend: true, picture: 'https://evil.example/carol.png' })
    const fake = fakeRoom({ self: 'host', owner: 'host', members: ['host', 'bob', 'carol'] })
    current.store = createPartyStore(api(fake.room), memoryStorage(), social.social)
    const host = await page('', store => store.create())

    for (const [member, initial] of [['host', 'Z'], ['bob', 'B'], ['carol', 'M']]) {
      expect(host.querySelector(`[data-member="${member}"] .party-avatar img`), member).toBeNull()
      expect(host.querySelector(`[data-member="${member}"] .party-avatar`)?.textContent, member).toBe(initial)
    }
  })
})

// HOR-845: a follower without one of the host's sources had no player and was never offered it
describe('the party page\'s invite link', () => {
  const link = async () => {
    room('host', ['host'])
    const host = await page('', store => store.create())
    return host.querySelectorAll<HTMLInputElement>('.field input')[1]!.value
  }

  test('offers every source the host added, and keeps the invite in the fragment', async () => {
    added.sources = ['npm:@banou/stub-plugin', 'https:stub.plugins.banou.dev']
    const value = await link()
    expect(value).toBe(`https://stub.test/party?plugins=https:stub.plugins.banou.dev,npm:@banou/stub-plugin#${INVITE}`)
    expect(inviteFromHash(new URL(value).hash, 'https://stub.test')).toBe(INVITE)
  })

  test('carries no query when the host added none', async () => {
    expect(await link()).toBe(`https://stub.test/party#${INVITE}`)
  })

  test('a guest\'s copy offers none of the guest\'s own sources', async () => {
    added.sources = ['npm:guest-only']
    room('me', ['host', 'me'])
    const host = await page('', store => store.join(INVITE))
    expect(host.querySelectorAll<HTMLInputElement>('.field input')[1]!.value).toBe(`https://stub.test/party#${INVITE}`)
  })
})

test('friends are requested only on a click, and the open roster follows grants and removal', async () => {
  const sent = { ready: true, posts: [], activity: false, asked: [], friends: false }
  const reply = Promise.withResolvers<void>()
  const off = vi.fn()
  let update: (answer: unknown) => void = () => {}
  access.onAccess.mockImplementationOnce(listener => { update = listener; listener(sent); return off })
  access.ask.mockReturnValueOnce(reply.promise)
  const room = fakeRoom({ self: 'host', owner: 'host', members: ['host', 'guest'] })
  const presence = fakePresence()
  current.store = createPartyStore(api(room.room), memoryStorage(), presence.social)
  const host = await page('', store => store.create())
  const button = () => host.querySelector<HTMLButtonElement>('[data-party-friends]')
  const row = () => host.querySelector('[data-member="guest"]')!
  expect(button()?.textContent).toBe('Show friends from Social')
  expect(access.ask).not.toHaveBeenCalled()
  act(() => { button()!.click() })
  expect(access.ask).toHaveBeenCalledWith({ friends: true })
  expect(button()?.disabled).toBe(true)
  expect(row().querySelector('.friend')).toBeNull()
  await act(async () => {
    update({ ...sent, friends: true })
    presence.prove('guest', { displayName: 'Kai', friend: true, picture: 'data:image/png;base64,AAAA' })
    reply.resolve()
  })
  await settle()
  expect(button()).toBeNull()
  expect(row().querySelector('.friend')?.textContent).toBe('friend')
  expect(row().querySelector('.name')?.textContent).toBe('Kai')
  expect(row().querySelector('img')?.getAttribute('src')).toBe('data:image/png;base64,AAAA')
  await act(async () => { update(sent); presence.prove('guest', null) })
  await settle()
  expect(button()?.disabled).toBe(false)
  expect(row().querySelector('.friend, img')).toBeNull()
  expect(row().textContent).not.toContain('Kai')
  act(() => { update({ ready: false, reason: 'signed-out' }) })
  expect(button()?.textContent).toBe('Show friends from Social')
  expect(access.ask).toHaveBeenCalledTimes(1)
  unmount(hosts.pop()!)
  expect(off).toHaveBeenCalledTimes(1)
})

test.each(['signed-out', 'locked', 'setup'])('an open party offers Social setup on a click when access says %s', async reason => {
  const before = { ready: false, reason }
  let update: (answer: unknown) => void = () => {}
  access.onAccess.mockImplementationOnce(listener => { update = listener; listener(before); return () => {} })
  const grant = Promise.withResolvers<void>()
  access.ask.mockReturnValueOnce(grant.promise)
  access.ask.mockClear()
  room('host', ['host'])
  const host = await page('', store => store.create())
  const prompt = () => host.querySelector<HTMLButtonElement>('[data-party-friends]')
  expect(prompt()?.textContent).toBe('Show friends from Social')
  expect(access.ask).not.toHaveBeenCalled()
  act(() => { prompt()!.click() })
  expect(access.ask).toHaveBeenCalledExactlyOnceWith({ friends: true })
  expect(prompt()?.disabled).toBe(true)
  await act(async () => { grant.resolve() })
  await settle()
  expect(prompt()?.disabled).toBe(false)
  act(() => { update({ ready: true, posts: [], activity: false, asked: [], friends: true }) })
  expect(prompt()).toBeNull()
})

test('a missing Social service has no setup button', async () => {
  access.onAccess.mockImplementationOnce(listener => { listener({ ready: false, reason: 'unavailable' }); return () => {} })
  access.ask.mockClear()
  room('host', ['host'])
  const host = await page('', store => store.create())
  expect(host.querySelector('[data-party-friends]')).toBeNull()
  expect(access.ask).not.toHaveBeenCalled()
})
