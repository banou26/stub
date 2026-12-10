// FIRST: ../../components/dom installs the document @emotion/react reads at module scope.
import { mount, unmount } from '../../components/dom'

import type { LiveActivity } from '@banou/social'
import type { PlaybackLink } from '../../../../src/party/bridge'
import type { PlaybackState } from '../../../../src/party/protocol'
import type { PostedTitle } from '../../../../src/social/choices'
import type { WatchingMeta } from '../../../../src/social/live-activity'

import { render } from 'preact'
import { act } from 'preact/test-utils'
import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'

import { setNeverPosted, SOCIAL_CATEGORIES_KEY, SOCIAL_NEVER_KEY } from '../../../../src/social/choices'

// Social as the watch page reaches it: every call is kept, a set included whatever Social answers it
const fake = vi.hoisted(() => ({
  state: { state: 'allowed' as 'allowed' | 'off' | 'asked' },
  asks: 0,
  sent: [] as LiveActivity[],
  clears: 0,
}))

vi.mock('../../../../src/social', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../../src/social')>()
  return {
    ...actual,
    social: {
      ...actual.social,
      liveActivity: async () => {
        fake.asks++
        return fake.state
      },
      setActivity: async (activity: LiveActivity) => {
        fake.sent.push(activity)
        return fake.state.state === 'allowed' ? { ok: true as const } : { ok: false as const, reason: 'not-allowed' as const }
      },
      clearActivity: async () => {
        fake.clears++
        return { ok: true as const }
      },
    },
  }
})

const { useWatchLiveActivity } = await import('../../../../src/router/watch/live-activity')

// the settings that follow the account, where the Post to Social choices are kept
const stored = new Map<string, string>()
const hosts: HTMLElement[] = []
beforeEach(() => {
  Object.assign(fake, { state: { state: 'allowed' }, asks: 0, sent: [], clears: 0 })
  stored.clear()
  vi.stubGlobal('location', { origin: 'https://stub.fkn.app', hostname: 'stub.fkn.app' })
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => { stored.set(key, value) },
    removeItem: (key: string) => { stored.delete(key) },
  })
})
afterEach(() => {
  while (hosts.length) unmount(hosts.pop()!)
  vi.unstubAllGlobals()
})

const flush = () => act(async () => {
  await Promise.resolve()
  await Promise.resolve()
})

const fakeLink = (duration = 1440) => {
  const listeners = new Set<(state: PlaybackState) => void>()
  let ended = false
  return {
    apply: vi.fn<PlaybackLink['apply']>(),
    seek: vi.fn<PlaybackLink['seek']>(),
    onReport: (listener: (state: PlaybackState) => void) => {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    ended: () => ended,
    duration: () => duration,
    dispose: () => listeners.clear(),
    emit: async (paused: boolean, time: number, atEnd = false) => {
      ended = atEnd
      await act(async () => {
        for (const listener of listeners) listener({ paused, time, rate: 1, at: Date.now() })
        await Promise.resolve()
        await Promise.resolve()
      })
    },
  }
}

const META: WatchingMeta & PostedTitle = {
  uri: 'ag:(anilist:21)',
  title: 'One Piece',
  episodeName: 'E1015 - Straw Hat Luffy',
  singleFilm: false,
  cover: 'https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/one-piece.jpg',
  thumbnail: 'https://cdn.example.com/thumb.jpg',
  pausedLabel: 'Paused',
  buttonLabel: 'Watch on Stub',
  categories: ['ANIME'],
  type: 'ANIME',
  labels: { genres: ['Action', 'Adventure'], tags: ['Pirates'], adult: false },
}

const Probe = ({ link, sourceUri, meta }: { link: PlaybackLink | undefined, sourceUri: string | undefined, meta: WatchingMeta & PostedTitle }) => {
  useWatchLiveActivity(link, sourceUri, meta)
  return null
}

test('publishes on play, pauses cleanly, handles visibility grant, and clears on unmount', async () => {
  fake.state = { state: 'off' }
  const link = fakeLink(1440)
  const host = mount(<Probe link={link} sourceUri="cr:1" meta={META}/>)
  hosts.push(host)

  await link.emit(false, 10)
  expect([fake.asks, fake.sent], 'nothing leaves while Social has not allowed it').toEqual([1, []])

  fake.state = { state: 'allowed' }
  await act(async () => {
    document.dispatchEvent(new Event('visibilitychange'))
    await Promise.resolve()
    await Promise.resolve()
  })
  expect(fake.sent).toHaveLength(1)
  expect(fake.sent[0]!.title).toBe('One Piece')
  expect(fake.sent[0]!.detail).toBe('E1015 - Straw Hat Luffy')
  expect(fake.sent[0]!.timestamps).toBeDefined()

  await link.emit(true, 12)
  expect(fake.sent).toHaveLength(2)
  expect(fake.sent[1]!.detail).toBe('E1015 - Straw Hat Luffy (Paused)')
  expect(fake.sent[1]!.timestamps).toBeUndefined()

  await act(async () => {
    render(<Probe link={link} sourceUri="cr:1" meta={{ ...META, pausedLabel: 'En pause' }}/>, host)
    await Promise.resolve()
    await Promise.resolve()
  })
  expect(fake.sent, 'the paused status goes out once').toHaveLength(2)
  await link.emit(false, 12)
  expect(fake.sent).toHaveLength(3)
  expect(fake.sent[2]!.detail).toBe('E1015 - Straw Hat Luffy')

  unmount(hosts.pop()!)
  expect(fake.clears).toBe(1)
})

test('a title the Post to Social choices keep out is never shared, and Social is not asked about it', async () => {
  const cases: [string, Record<string, string>, (WatchingMeta & PostedTitle)][] = [
    ['its category switched off', { [SOCIAL_CATEGORIES_KEY]: JSON.stringify({ anime: false }) }, META],
    ['a genre kept out, in another letter case', { [SOCIAL_NEVER_KEY]: '["action"]' }, META],
    ['a tag kept out', { [SOCIAL_NEVER_KEY]: '["Pirates"]' }, META],
    ['18+', { [SOCIAL_NEVER_KEY]: '["18+"]' }, { ...META, labels: { genres: [], tags: [], adult: true } }],
    ['its details not known yet while anything is kept out', { [SOCIAL_NEVER_KEY]: '["Romance"]' }, { ...META, labels: undefined }],
    ['no category known yet', {}, { ...META, categories: undefined }],
  ]
  for (const [name, choices, meta] of cases) {
    stored.clear()
    for (const [key, value] of Object.entries(choices)) stored.set(key, value)
    const link = fakeLink()
    hosts.push(mount(<Probe link={link} sourceUri="cr:1" meta={meta}/>))
    await link.emit(false, 10)
    await link.emit(true, 15)
    unmount(hosts.pop()!)
    expect([fake.asks, fake.sent, fake.clears], name).toEqual([0, [], 0])
  }

  stored.clear()
  stored.set(SOCIAL_NEVER_KEY, '["Romance"]')
  const link = fakeLink()
  hosts.push(mount(<Probe link={link} sourceUri="cr:1" meta={META}/>))
  await link.emit(false, 10)
  expect(fake.sent.map(({ title }) => title), 'the control: a pick the title does not carry').toEqual(['One Piece'])
})

test('a choice that keeps the title out while it plays clears it at once, and one put back shares it again', async () => {
  const link = fakeLink()
  hosts.push(mount(<Probe link={link} sourceUri="cr:1" meta={META}/>))
  await link.emit(false, 10)
  expect([fake.sent.length, fake.clears]).toEqual([1, 0])

  await act(() => { setNeverPosted(['Adventure']) })
  await flush()
  expect([fake.sent.length, fake.clears], 'cleared without waiting for a report').toEqual([1, 1])
  await link.emit(false, 15)
  expect(fake.sent, 'and nothing sent while it is kept out').toHaveLength(1)

  await act(() => { setNeverPosted([]) })
  await flush()
  expect(fake.sent.map(({ title }) => title)).toEqual(['One Piece', 'One Piece'])
})
