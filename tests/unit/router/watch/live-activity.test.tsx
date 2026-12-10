// FIRST: ../../components/dom installs the document @emotion/react reads at module scope.
import { mount, unmount } from '../../components/dom'

import type { LiveActivity } from '@banou/social'
import type { PlaybackLink } from '../../../../src/party/bridge'
import type { PlaybackState } from '../../../../src/party/protocol'
import type { WatchingMeta } from '../../../../src/social'

import { render } from 'preact'
import { act } from 'preact/test-utils'
import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'

const fake = vi.hoisted(() => ({
  state: { state: 'allowed' as 'allowed' | 'off' | 'asked' },
  sent: [] as LiveActivity[],
  clears: 0,
}))

vi.mock('../../../../src/social', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../../src/social')>()
  return {
    ...actual,
    social: {
      ...actual.social,
      liveActivity: async () => fake.state,
      setActivity: async (activity: LiveActivity) => {
        if (fake.state.state !== 'allowed') return { ok: false as const, reason: 'not-allowed' as const }
        fake.sent.push(activity)
        return { ok: true as const }
      },
      clearActivity: async () => {
        fake.clears++
        return { ok: true as const }
      },
    },
  }
})

const { useWatchLiveActivity } = await import('../../../../src/router/watch/live-activity')

const hosts: HTMLElement[] = []
beforeEach(() => {
  fake.state = { state: 'allowed' }
  fake.sent = []
  fake.clears = 0
})
afterEach(() => {
  while (hosts.length) unmount(hosts.pop()!)
  vi.unstubAllGlobals()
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

const META: WatchingMeta = {
  uri: 'ag:(anilist:21)',
  title: 'One Piece',
  episodeName: 'E1015 - Straw Hat Luffy',
  singleFilm: false,
  cover: 'https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/one-piece.jpg',
  thumbnail: 'https://cdn.example.com/thumb.jpg',
  pausedLabel: 'Paused',
  buttonLabel: 'Watch on Stub',
}

const Probe = ({ link, sourceUri, meta }: { link: PlaybackLink | undefined, sourceUri: string | undefined, meta: WatchingMeta }) => {
  useWatchLiveActivity(link, sourceUri, meta)
  return null
}

test('publishes on play, pauses cleanly, handles visibility grant, and clears on unmount', async () => {
  vi.stubGlobal('location', { origin: 'https://stub.fkn.app', hostname: 'stub.fkn.app' })
  fake.state = { state: 'off' }
  const link = fakeLink(1440)
  const host = mount(<Probe link={link} sourceUri="cr:1" meta={META}/>)
  hosts.push(host)

  // plays while off -> nothing sent
  await link.emit(false, 10)
  expect(fake.sent).toHaveLength(0)

  // viewer allows on Social and switches back to Watch tab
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

  // pause updates detail and omits timestamps
  await link.emit(true, 12)
  expect(fake.sent).toHaveLength(2)
  expect(fake.sent[1]!.detail).toBe('E1015 - Straw Hat Luffy (Paused)')
  expect(fake.sent[1]!.timestamps).toBeUndefined()

  // metadata update propagates into next render
  await act(async () => {
    render(<Probe link={link} sourceUri="cr:1" meta={{ ...META, singleFilm: true }}/>, host)
    await Promise.resolve()
    await Promise.resolve()
  })
  expect(fake.sent).toHaveLength(3)
  expect(fake.sent[2]!.detail).toBe('Paused')

  unmount(hosts.pop()!)
  expect(fake.clears).toBe(1)
})
