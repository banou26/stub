// FIRST: ../../components/dom installs the document @emotion/react reads at module scope.
import { mount, unmount } from '../../components/dom'

import type { PlaybackLink } from '../../../../src/party/bridge'
import type { PlaybackState } from '../../../../src/party/protocol'
import type { PostedTitle } from '../../../../src/social/choices'
import type { WatchingMeta } from '../../../../src/social/live-activity'

import { render } from 'preact'
import { act } from 'preact/test-utils'
import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'

import { setNeverPosted, SOCIAL_CATEGORIES_KEY, SOCIAL_NEVER_KEY } from '../../../../src/social/choices'
import { ALLOWED, live as fake } from '../../social/fake-live'

// Social as the watch page reaches it (../../social/fake-live): each set as it reaches Social, and the access
vi.mock('../../../../src/social', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../../src/social')>()
  const { live } = await import('../../social/fake-live')
  return { ...actual, social: { ...actual.social, ...live.calls } }
})

const { useWatchLiveActivity } = await import('../../../../src/router/watch/live-activity')

// the settings that follow the account, where the Post to Social choices are kept
const stored = new Map<string, string>()
const hosts: HTMLElement[] = []
beforeEach(() => {
  fake.reset()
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
  vi.useRealTimers()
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

test('sets on play once Social allows it, the pause once, and ends the session on unmount', async () => {
  fake.reset({ ready: true, posts: [], activity: false, asked: ['activity'] })
  const link = fakeLink(1440)
  const host = mount(<Probe link={link} sourceUri="cr:1" meta={META}/>)
  hosts.push(host)

  await link.emit(false, 10)
  expect([fake.listens, fake.sets], 'nothing leaves while Social has not allowed it').toEqual([1, []])

  // allowed on Social: the library tells it when the page shows again
  await act(() => { fake.tell(ALLOWED) })
  expect(fake.sets.map(activity => [activity?.title, activity?.detail, activity?.playback?.duration])).toEqual([['One Piece', 'E1015 - Straw Hat Luffy', 1440]])

  await link.emit(true, 12)
  expect(fake.sets).toHaveLength(2)
  expect([fake.sets[1]!.detail, fake.sets[1]!.playback]).toEqual(['E1015 - Straw Hat Luffy', { position: 12, duration: 1440, rate: 1, paused: 'Paused' }])

  await act(async () => {
    render(<Probe link={link} sourceUri="cr:1" meta={{ ...META, pausedLabel: 'En pause' }}/>, host)
    await Promise.resolve()
    await Promise.resolve()
  })
  expect(fake.sets, 'the pause goes out once').toHaveLength(2)
  await link.emit(false, 12)
  expect(fake.sets).toHaveLength(3)
  expect(fake.sets[2]!.playback?.paused).toBeUndefined()

  unmount(hosts.pop()!)
  expect([fake.sessions, fake.ended, fake.sets.at(-1)]).toEqual([1, 1, null])
})

test('one session for each player: a source switched ends the one before', async () => {
  // Social answers in a microtask. Keep elapsed time out of this check of the order of the two players.
  vi.useFakeTimers({ toFake: ['Date'] })
  const link = fakeLink()
  const host = mount(<Probe link={link} sourceUri="cr:1" meta={META}/>)
  hosts.push(host)
  await link.emit(false, 10)
  await act(() => { render(<Probe link={link} sourceUri="cr:2" meta={META}/>, host) })
  await link.emit(false, 12)
  expect([fake.sessions, fake.ended]).toEqual([2, 1])
  expect(fake.sets.map(activity => activity?.playback?.position ?? null)).toEqual([10, null, 12])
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
    expect([fake.listens, fake.sets], name).toEqual([0, []])
  }

  stored.clear()
  stored.set(SOCIAL_NEVER_KEY, '["Romance"]')
  const link = fakeLink()
  hosts.push(mount(<Probe link={link} sourceUri="cr:1" meta={META}/>))
  await link.emit(false, 10)
  expect(fake.sets.map(activity => activity?.title), 'the control: a pick the title does not carry').toEqual(['One Piece'])
})

test('a choice that keeps the title out while it plays clears it at once, and one put back shares it again', async () => {
  const link = fakeLink()
  hosts.push(mount(<Probe link={link} sourceUri="cr:1" meta={META}/>))
  await link.emit(false, 10)
  expect(fake.sets).toHaveLength(1)

  await act(() => { setNeverPosted(['Adventure']) })
  await flush()
  expect(fake.sets.at(-1), 'cleared without waiting for a report').toBeNull()
  await link.emit(false, 15)
  expect(fake.sets, 'and nothing sent while it is kept out').toHaveLength(2)

  await act(() => { setNeverPosted([]) })
  await flush()
  expect(fake.sets.map(activity => activity?.title ?? null)).toEqual(['One Piece', null, 'One Piece'])
})
