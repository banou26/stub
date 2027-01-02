import { mount, unmount, withIntl } from './dom'
import type { Access } from '@banou/social'
import type { DetailsMedia } from '../../../src/router/home/media-details'

import { render } from 'preact'
import { act } from 'preact/test-utils'
import { Client, Provider, subscriptionExchange } from 'urql'
import { afterEach, expect, test, vi } from 'vite-plus/test'
import { DOMParser } from 'linkedom'
import { Router } from 'wouter'
import { memoryLocation } from 'wouter/memory-location'

const service = vi.hoisted(() => {
  const access = (hosts: string[]) => ({ ready: true as const, activity: false, friends: true, posts: [], asked: [], friendLinks: hosts })
  let grant = access([])
  const listeners = new Set<(value: Access) => void>()
  const set = (hosts: string[]) => {
    grant = access(hosts)
    for (const listener of listeners) listener(grant)
    return grant
  }
  return {
    set, listeners,
    relay: vi.fn(),
    watchAccount: vi.fn(async (_listener: () => void) => () => {}),
    social: {
      onAccess: (callback: (value: Access) => void) => {
        listeners.add(callback)
        callback(grant)
        return () => { listeners.delete(callback) }
      },
      access: async () => grant,
      ask: vi.fn(async () => set(['anilist.co'])),
      stop: vi.fn(async () => set([])),
      friendLinks: vi.fn(async () => ({
        ok: true, friends: [{ name: 'mika', displayName: 'Mika', links: ['https://anilist.co/user/mika/'] }],
      })),
    },
  }
})
vi.mock('@banou/social', () => ({ social: service.social }))
vi.mock('@fkn/lib/account', () => ({ onChange: service.watchAccount }))
vi.mock('@fkn/lib/cloud/fetch', () => ({ fetch: service.relay }))
vi.mock('../../../src/worker', () => ({}))
vi.mock('lucide-react', () => Object.fromEntries(['Users', 'Check', 'ChevronDown', 'Search', 'X', 'Eye', 'EyeOff'].map(name => [name, () => null])))

const { Episodes } = await import('../../../src/router/home/media-details')
const { settings } = await import('../../../src/settings-store')
const { setSourceEnabled } = await import('../../../src/sources/disabled-sources')
const { MediaFriends } = await import('../../../src/components/media-friends')
const { default: MediaTitle } = await import('../../../src/components/media-title')
const { default: MediaCard } = await import('../../../src/components/media-card')
const { default: MediaRow } = await import('../../../src/components/media-row')
const { TrackingSection } = await import('../../../src/router/settings/tracking')
const { FRIEND_TRACKER_HOSTS } = await import('../../../src/social/friend-access')

afterEach(() => {
  vi.unstubAllGlobals()
  service.set([])
  service.social.friendLinks.mockReset()
  vi.clearAllMocks()
})

test('one shared read puts initials only at the reached episode, respecting spoilers, release, season and revocation', async () => {
  const store = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => store.set(key, value),
    removeItem: (key: string) => store.delete(key),
  })
  const people = ['Ada', 'Bert', 'Cam', 'Dara', 'Emi', 'Faiz'].map(displayName => ({
    displayName, name: displayName.toLowerCase(), links: ['https://anilist.co/user/' + displayName + '/animelist'],
  }))
  service.social.friendLinks.mockResolvedValueOnce({ ok: true, friends: people })
  const direct = vi.fn(async (_url: string, init: RequestInit) => {
    const { name } = JSON.parse(init.body as string).variables
    const progress = name === 'Emi' ? 3 : name === 'Faiz' ? 4 : 2
    const entries = [{ mediaId: 1, media: { episodes: 4 }, status: 'CURRENT', progress }]
    return Response.json({ data: { MediaListCollection: { lists: [{ entries }] } } })
  })
  vi.stubGlobal('fetch', direct)
  const client = new Client({
    url: 'http://test/graphql',
    exchanges: [subscriptionExchange({
      forwardSubscription: () => ({
        subscribe: sink => {
          sink.next({ data: { originPage: { nodes: [] } }, hasNext: true })
          return { unsubscribe: () => {} }
        },
      }),
    })],
  })
  const host = mount(null)
  const { hook } = memoryLocation()
  const media = {
    uri: 'anilist:1', episodeCount: 4,
    episodes: [1, 2, 3, 4].map(episodeNumber => ({
      episodeNumber, uri: 'ag:(nf:' + episodeNumber + ')', handles: [],
      titles: [{ title: 'Title ' + episodeNumber }], releaseDate: episodeNumber === 4 ? '2099-01-01' : '2024-01-01',
    })),
  } as unknown as DetailsMedia
  const update = (shown = media) => act(() => render(withIntl(
    <Provider value={client}><Router hook={hook}><Episodes media={shown} tracked={{ progress: 2, episodeCount: 4 }}/></Router></Provider>,
  ), host))
  const rows = () => [...host.querySelectorAll('.episode')]
  const marks = () => rows().map(row => row.querySelector('[data-friends="episode"]')?.getAttribute('aria-label'))
  const preference = 'stub.episodes.hide-spoilers'
  try {
    update()
    expect(direct).not.toHaveBeenCalled()
    await act(async () => { service.set(['anilist.co']) })
    await vi.waitFor(() => expect(marks()[1]).toContain('Watched by Ada'))
    const label = marks()[1]
    expect(label).toMatch(/Ada.*Bert.*Cam.*Dara/)
    expect(marks()).toEqual([undefined, label, 'Watched by Emi', undefined])
    const avatars = rows()[1]!.querySelector('[data-friends="episode"]')!
    expect(avatars.getAttribute('role')).toBe('img')
    expect(avatars.textContent).toBe('ABC+1')
    expect(avatars.querySelector('img')).toBeNull()
    act(() => settings.setItem(preference, 'on'))
    expect(marks()).toEqual([undefined, label, undefined, undefined])
    expect(host.innerHTML).not.toContain('Emi')
    act(() => rows()[2]!.querySelector<HTMLButtonElement>('button.episode-details')!.click())
    expect(marks()[2]).toBe('Watched by Emi')
    update({ ...media, episodeCount: 8 })
    expect(host.querySelector('[data-friends]')).toBeNull()
    update({ ...media, uri: 'anilist:2' })
    expect(host.querySelector('[data-friends]')).toBeNull()
    update({ ...media, episodes: [media.episodes[1]!, { ...media.episodes[1]!, uri: 'ag:(nf:22)' }] })
    expect(host.querySelector('[data-friends]')).toBeNull()
    update()
    expect(marks()[1]).toBe(label)
    await act(async () => { setSourceEnabled('cr', false) })
    expect(marks()[1], 'an unrelated source change must not reload the friend feed').toBe(label)
    expect(service.social.friendLinks).toHaveBeenCalledOnce()
    expect(direct).toHaveBeenCalledTimes(people.length)
    await act(async () => { setSourceEnabled('anilist', false) })
    expect(host.querySelector('[data-friends]')).toBeNull()
    expect(direct).toHaveBeenCalledTimes(people.length)
    service.social.friendLinks.mockResolvedValueOnce({ ok: true, friends: people })
    await act(async () => { setSourceEnabled('anilist', true) })
    await vi.waitFor(() => expect(marks()[1]).toBe(label))
    await act(async () => { service.set([]) })
    expect(host.querySelector('[data-friends]')).toBeNull()
    expect(host.innerHTML).not.toContain('Ada')
  } finally {
    unmount(host)
    settings.removeItem(preference)
  }
})

test('poster, card and row count the same friend without naming them or fetching per layout', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ data: { MediaListCollection: {
    lists: [{ entries: [{ mediaId: 10, status: 'CURRENT' }] }],
  } } })))
  const media = { uri: 'anilist:10', type: 'TV', titles: [{ title: 'Example' }], covers: [] } as never
  const host = mount(withIntl(<Router hook={memoryLocation().hook}>
    <MediaTitle media={media} to="/title/anilist:10" ellipsis={false}/>
    <MediaCard media={media} to="/title/anilist:10"/>
    <MediaRow media={media} to="/title/anilist:10"/>
  </Router>))
  const counts = () => [...host.querySelectorAll('[data-friends]')].map(el => el.getAttribute('aria-label') ?? el.textContent)
  try {
    expect(counts()).toEqual([])
    await act(async () => { service.set(['anilist.co']) })
    await vi.waitFor(() => expect(counts()).toEqual(['1 friend', '1 friend', '1 friend']))
    expect(host.querySelector('.heading > .title')?.textContent).toBe('Example')
    expect(host.querySelector('.heading > [data-friends]')?.getAttribute('aria-label')).toBe('1 friend')
    expect(host.textContent).not.toContain('Mika')
    expect(service.social.friendLinks).toHaveBeenCalledOnce()
    expect(fetch).toHaveBeenCalledTimes(2)
    await act(async () => { service.set([]) })
    expect(counts()).toEqual([])
  } finally {
    unmount(host)
  }
})

test('a single public MyAnimeList update appears on all three views and leaves when access is removed', async () => {
  vi.stubGlobal('DOMParser', DOMParser)
  service.social.friendLinks.mockResolvedValueOnce({
    ok: true, friends: [{ name: 'jo', displayName: 'Jo', links: ['https://myanimelist.net/animelist/jo'] }],
  })
  service.relay.mockResolvedValueOnce(new Response(
    '<rss><channel><link>https://myanimelist.net/profile/Jo</link><item>' +
    '<link>https://myanimelist.net/anime/10/Example</link><description>Completed - 12 of 12 episodes</description>' +
    '</item></channel></rss>', { headers: { 'content-type': 'application/xml' } },
  ))
  const host = mount(withIntl(<>
    <MediaFriends view="card" uri="ag:(mal:10)" medium="VIDEO"/>
    <MediaFriends view="preview" uri="mal:10" medium="VIDEO"/>
    <MediaFriends view="title" uri="mal:10" medium="VIDEO"/>
    <MediaFriends view="title" uri="malmanga:10" medium="BOOK"/>
  </>))
  try {
    expect(service.relay).not.toHaveBeenCalled()
    await act(async () => { service.set(['myanimelist.net']) })
    await vi.waitFor(() => expect(host.querySelectorAll('[data-friends]')).toHaveLength(3))
    expect(host.querySelector('[data-friends="card"]')?.textContent).toContain('1')
    expect(host.querySelector('[data-friends="preview"]')?.textContent).toContain('Jo')
    expect(host.querySelector('[data-friends="title"]')?.textContent).toMatch(/Jo.*MyAnimeList.*Completed/)
    expect(service.relay).toHaveBeenCalledOnce()
    await act(async () => { service.set([]) })
    expect(host.querySelectorAll('[data-friends]')).toHaveLength(0)
  } finally {
    unmount(host)
  }
})

test('only the separate setting asks Social, then the card, preview and title update together', async () => {
  const fetch = vi.fn(async (_url: string, init: RequestInit) => {
    const { type } = JSON.parse(init.body as string).variables
    const entries = type === 'ANIME' ? [{ mediaId: 10, status: 'COMPLETED' }] : []
    return Response.json({ data: { MediaListCollection: { hasNextChunk: false, lists: [{ entries }] } } })
  })
  vi.stubGlobal('fetch', fetch)
  const host = mount(withIntl(<>
    <TrackingSection/>
    <MediaFriends view="card" uri="ag:(anilist:10)" medium="VIDEO"/>
    <MediaFriends view="preview" uri="ag:(anilist:10)" medium="VIDEO"/>
    <MediaFriends view="title" uri="ag:(anilist:10)" medium="VIDEO"/>
    <MediaFriends view="card" uri="ag:(anilist:10)" medium="BOOK"/>
  </>))
  try {
    expect(host.querySelectorAll('[data-friends]')).toHaveLength(0)
    expect(fetch).not.toHaveBeenCalled()
    expect(service.social.ask).not.toHaveBeenCalled()
    const control = host.querySelector<HTMLInputElement>('[data-setting="friend-lists"] input')!
    const turn = async (on: boolean) => act(async () => {
      control.checked = on
      control.dispatchEvent(new Event('change', { bubbles: true }))
    })
    await turn(true)
    expect(service.social.ask).toHaveBeenCalledExactlyOnceWith({ friendLinks: FRIEND_TRACKER_HOSTS })
    await vi.waitFor(() => expect(host.querySelectorAll('[data-friends]')).toHaveLength(3))
    expect(service.social.friendLinks).toHaveBeenCalledOnce()
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(host.querySelector('[data-friends="card"]')?.textContent).toContain('1')
    expect(host.querySelector('[data-friends="preview"]')?.textContent).toContain('Mika')
    expect(host.querySelector('[data-friends="title"]')?.textContent).toMatch(/Mika.*AniList.*Completed/)
    await turn(false)
    expect(service.social.stop).toHaveBeenCalledExactlyOnceWith('friendLinks')
    expect(host.querySelectorAll('[data-friends]')).toHaveLength(0)
    expect(host.textContent).not.toContain('Mika')
  } finally {
    unmount(host)
  }
  expect(service.listeners.size).toBe(0)
})
