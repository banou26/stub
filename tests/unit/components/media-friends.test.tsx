import { mount, unmount, withIntl } from './dom'
import type { Access } from '@banou/social'

import { act } from 'preact/test-utils'
import { afterEach, expect, test, vi } from 'vite-plus/test'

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
vi.mock('lucide-react', () => Object.fromEntries(['Users', 'Check', 'ChevronDown', 'Search', 'X'].map(name => [name, () => null])))

const { MediaFriends } = await import('../../../src/components/media-friends')
const { TrackingSection } = await import('../../../src/router/settings/tracking')
const { FRIEND_TRACKER_HOSTS } = await import('../../../src/social/friend-access')

afterEach(() => {
  vi.unstubAllGlobals()
  service.set([])
  vi.clearAllMocks()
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
