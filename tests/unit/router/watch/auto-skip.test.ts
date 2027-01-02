import { mount, unmount } from '../../components/dom'

import type { MediaChapter } from '@banou/media-player'
import type { PlaybackLink } from '../../../../src/party/bridge'
import type { PlaybackState } from '../../../../src/party/protocol'

import { h, render } from 'preact'
import { act } from 'preact/test-utils'
import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'

import { useAutoSkip } from '../../../../src/router/watch/auto-skip'
import { skipMarkers } from '../../../../src/router/watch/skip-markers'
import { repeatedThemes } from '../../../../src/sources/animethemes/episode-ranges'
import { browserFetch } from '../../../../src/worker/browser-fetch'

vi.mock('../../../../src/worker/browser-fetch', () => ({ browserFetch: vi.fn() }))

const themes = [
  { type: 'OP', entries: [{ episodes: '1-16' }] },
  { type: 'OP', entries: [{ episodes: '17-28' }] },
  { type: 'ED', entries: [{ episodes: '1-14, 16' }, { episodes: '17-27' }, { episodes: '28' }] },
]
const response = () => Response.json({ data: { filterAnimeByExternalSite: [{ themes }] } })
const recap = { start: 0, end: 30, title: 'Recap' }
const opening = { start: 40, end: 130, title: 'Opening' }
const ending = { start: 1335, end: 1425, title: 'Ending' }
const hosts: HTMLElement[] = []

beforeEach(() => {
  vi.mocked(browserFetch).mockReset().mockImplementation(async () => response())
})

afterEach(() => {
  while (hosts.length) unmount(hosts.pop()!)
  vi.useRealTimers()
})

type Props = Parameters<typeof useAutoSkip>[0]

const Hook = (props: Props) => {
  useAutoSkip(props)
  return null
}

const player = ({ fallback = [], ...options }: Partial<Omit<Props, 'fallback'>> & { fallback?: MediaChapter[] } = {}, native?: MediaChapter[]) => {
  const listeners = new Set<(state: PlaybackState) => void>()
  const seek = vi.fn()
  const link: PlaybackLink = {
    apply: () => {},
    seek,
    onReport: listener => {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    chapters: () => native,
    duration: () => 1440,
    dispose: () => {},
  }
  const report = (time: number, paused = false, rate = 1) => {
    for (const listener of listeners) listener({ time, paused, rate, at: Date.now() })
  }
  const props = { link, number: 3, episode: 'e:3', mediaUri: 'ag:(mal:52991,anilist:154587)', enabled: true, fallback: { duration: 1440, chapters: fallback }, ...options }
  const host = mount(h(Hook, props))
  hosts.push(host)
  const change = (value: Partial<Props>) => act(() => { render(h(Hook, { ...props, ...value }), host) })
  return { link, report, seek, change, listeners }
}

const settle = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })

test('each theme version keeps its debut, including a single-episode version and overlapping listings', () => {
  expect([...repeatedThemes(themes, 15)]).toEqual(['opening'])
  expect([...repeatedThemes(themes, 16)]).toEqual(['opening', 'ending'])
  expect([...repeatedThemes(themes, 17)]).toEqual([])
  expect([...repeatedThemes(themes, 18)]).toEqual(['opening', 'ending'])
  expect([...repeatedThemes(themes, 28)]).toEqual(['opening'])
  expect([...repeatedThemes([...themes, { type: 'OP', entries: [{ episodes: '3-8' }] }], 3)]).toEqual(['ending'])
  for (const episodes of ['3-', '1-3, ?', null]) {
    expect([...repeatedThemes([...themes, { type: 'OP', entries: [{ episodes }] }], 3)]).toEqual(['ending'])
  }
  for (const episodes of ['3-2', '1, x, 3', '1-2', null]) {
    expect([...repeatedThemes([{ type: 'OP', entries: [{ episodes }] }], 3)]).toEqual([])
  }
})

test('off, first episode, specials and uncertain episode numbers make no requests and never seek', () => {
  for (const options of [{ enabled: false }, { number: 1 }, { number: 0 }, { number: 2.5 }, { number: null }]) {
    const { report, seek } = player({ ...options, fallback: [recap, opening, ending] })
    report(5)
    report(45)
    report(1340)
    expect(seek).not.toHaveBeenCalled()
  }
  expect(browserFetch).not.toHaveBeenCalled()
})

test('use the active file over alternative markers, only while playing, and let viewers rewind', async () => {
  const { report, seek, change } = player({ fallback: [recap, { ...opening, end: 144 }, ending] }, [opening])
  await settle()
  expect(browserFetch).toHaveBeenCalledTimes(1)
  const [url, options] = vi.mocked(browserFetch).mock.calls[0]!
  expect(url).toBe('https://graphql.animethemes.moe/')
  expect(options?.credentials).toBe('omit')
  const body = JSON.parse(options?.body as string)
  expect(body.variables).toEqual({ site: 'MAL', id: 52991 })
  expect(body.query).toContain('filterAnimeByExternalSite')
  expect(body.query).toContain('themes { type entries { episodes } }')
  report(4, true)
  report(4, false, 0)
  report(30)
  expect(seek).not.toHaveBeenCalled()
  report(4)
  report(40)
  report(41)
  report(138)
  report(1342)
  report(45)
  expect(seek.mock.calls).toEqual([[30], [130], [1425]])
  change({ episode: 'e:4', number: 4 })
  report(50)
  expect(seek.mock.calls.at(-1)).toEqual([130])
  expect(browserFetch).toHaveBeenCalledTimes(1)
})

test('a debut blocks a conflicting fallback recap but a separate known recap still skips', async () => {
  const { report, seek } = player({ number: 17, chapters: [opening, ending], fallback: [{ ...recap, start: 40, end: 70 }] })
  await settle()
  report(50)
  report(1350)
  expect(seek).not.toHaveBeenCalled()
  const broad = player({ number: 17, chapters: [{ ...recap, end: 150 }], fallback: [opening] })
  await settle()
  broad.report(5)
  expect(broad.seek).not.toHaveBeenCalled()
  const other = player({ number: 17, fallback: [recap, opening, ending] })
  await settle()
  other.report(2)
  expect(other.seek.mock.calls).toEqual([[30]])
})

test('unavailable ranges never authorize a theme skip and a late response cannot follow a switch', async () => {
  const held = Promise.withResolvers<Response>()
  vi.mocked(browserFetch).mockReturnValueOnce(held.promise).mockRejectedValueOnce(new Error('offline'))
  const { change, report, seek } = player({ chapters: [recap, opening, ending] })
  report(45)
  change({ mediaUri: 'anilist:9', episode: 'e:other' })
  held.resolve(response())
  await settle()
  expect(vi.mocked(browserFetch).mock.calls[0]![1]?.signal?.aborted).toBe(true)
  expect(JSON.parse(vi.mocked(browserFetch).mock.calls[1]![1]?.body as string).variables).toEqual({ site: 'ANILIST', id: 9 })
  report(45)
  report(1350)
  report(8)
  expect(seek.mock.calls).toEqual([[30]])
})

test('a queued greeting from the previous subscription cannot seek after auto-skip is disabled', () => {
  const { change, listeners, seek } = player({ chapters: [recap] })
  const [greeting] = listeners
  change({ enabled: false })
  expect(listeners.size).toBe(0)
  greeting!({ time: 5, paused: false, rate: 1, at: Date.now() })
  expect(seek).not.toHaveBeenCalled()
})

test('a pending boundary checks actual playback, and disabling auto-skip cancels an in-flight check', async () => {
  const { link, change, report, seek } = player({ chapters: [opening] })
  await settle()
  vi.useFakeTimers()
  const held = Promise.withResolvers<{ time: number, readyState: number, ranges: [] }>()
  const buffer = vi.fn<NonNullable<PlaybackLink['buffer']>>()
    .mockResolvedValueOnce({ time: 39, readyState: 1, ranges: [] })
    .mockReturnValueOnce(held.promise)
    .mockResolvedValueOnce({ time: 40, readyState: 4, ranges: [] })
  link.buffer = buffer
  report(38, false, 2)
  await vi.advanceTimersByTimeAsync(1000)
  expect(buffer).toHaveBeenCalledTimes(1)
  expect(seek).not.toHaveBeenCalled()
  report(39)
  await vi.advanceTimersByTimeAsync(1000)
  change({ enabled: false })
  held.resolve({ time: 40, readyState: 4, ranges: [] })
  await vi.advanceTimersByTimeAsync(1)
  report(45)
  expect(seek).not.toHaveBeenCalled()
  change({ enabled: true })
  report(39)
  await vi.advanceTimersByTimeAsync(1000)
  expect(seek.mock.calls).toEqual([[130]])
})

test('unnamed 90 second chapters and misplaced or invalid markers are never auto-skipped', () => {
  const unnamed = [{ ...opening, title: 'Chapter 01' }, { ...ending, title: '00:22:15' }]
  expect(skipMarkers(unnamed, 1440).size).toBe(0)
  expect(skipMarkers([
    { ...opening, title: 'ED' },
    { ...ending, title: 'OP' },
    { ...recap, start: -1 },
    { ...ending, end: 1500 },
    { ...opening, title: 'Mixed-OP' },
    { ...ending, title: 'Mixed ED' },
  ], 1440).size).toBe(0)
})

test('the player can offer a cold open or a combined chapter manually but neither can drive an automatic seek', async () => {
  const unclear = [{ ...opening, title: 'Intro', start: 0, end: 240 }, { ...ending, title: 'Outro' }]
  const combined = [{ ...opening, title: 'Opening / Part A' }, { ...ending, title: 'Scene - ED' }]
  expect(skipMarkers(unclear, 1440).size).toBe(0)
  expect(skipMarkers(combined, 1440).size).toBe(0)
  const { report, seek } = player({ fallback: [opening] }, unclear)
  await settle()
  report(5)
  expect(seek).not.toHaveBeenCalled()
  report(45)
  expect(seek.mock.calls).toEqual([[130]])
})

test('a corrected runtime invalidates a loaded fallback immediately, including while waiting for the player clock', async () => {
  const { link, report, seek } = player({ fallback: [opening] })
  await settle()
  vi.useFakeTimers()
  const held = Promise.withResolvers<{ time: number, readyState: number, ranges: [] }>()
  link.buffer = vi.fn(() => held.promise)
  report(39)
  await vi.advanceTimersByTimeAsync(1000)
  expect(link.buffer).toHaveBeenCalledTimes(1)
  link.duration = () => 1530
  held.resolve({ time: 40, readyState: 4, ranges: [] })
  await vi.advanceTimersByTimeAsync(1)
  report(41)
  expect(seek).not.toHaveBeenCalled()
  link.duration = () => 1440.5
  report(41)
  expect(seek.mock.calls).toEqual([[130]])
})

test('a pending resume takes priority over reports and delayed marker checks', async () => {
  const resuming = { current: true }
  const { link, report, seek } = player({ chapters: [opening], resuming })
  await settle()
  vi.useFakeTimers()
  link.buffer = async () => ({ time: 40, readyState: 4, ranges: [] })
  report(42)
  expect(seek).not.toHaveBeenCalled()
  resuming.current = false
  report(39)
  resuming.current = true
  await vi.advanceTimersByTimeAsync(1000)
  expect(seek).not.toHaveBeenCalled()
  resuming.current = false
  report(41)
  expect(seek.mock.calls).toEqual([[130]])
})

test('overlong markers and ambiguous timing cannot replace precise fallback intervals', async () => {
  const unreliable = [
    { ...opening, start: 0, end: 240 },
    { ...ending, start: 1060 },
    { ...recap, end: 500 },
  ]
  expect(skipMarkers(unreliable, 1440).size).toBe(0)
  expect(skipMarkers([opening, { ...opening, start: 300, end: 390 }], 1440).size).toBe(0)
  const { report, seek } = player({ fallback: [opening, ending] }, unreliable)
  await settle()
  report(5)
  report(42)
  report(1100)
  report(1340)
  expect(seek.mock.calls).toEqual([[130], [1425]])
})
