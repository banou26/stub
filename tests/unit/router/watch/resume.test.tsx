// FIRST: ../../components/dom installs the document @emotion/react reads at module scope.
import { mount, unmount } from '../../components/dom'

import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'
import { render } from 'preact'
import { act } from 'preact/test-utils'

import type { PlaybackLink, ProgressLink } from '../../../../src/party/bridge'
import type { PlaybackSource } from '../../../../src/party/plugin-link'
import type { PlaybackState } from '../../../../src/party/protocol'

import { linkMedia } from '../../../../src/party/bridge'
import { pluginPlaybackLink } from '../../../../src/party/plugin-link'
import { startOf, useResume, watchFrom } from '../../../../src/router/watch/resume'
import { READER_POSITIONS_KEY, WATCH_POSITIONS_KEY } from '../../../../src/utils/watch-positions'

const stored = new Map<string, string>()
beforeEach(() => {
  stored.clear()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => { stored.set(key, value) },
  })
})
const hosts: HTMLElement[] = []
afterEach(() => {
  while (hosts.length) unmount(hosts.pop()!)
  vi.unstubAllGlobals()
})

type Report = { paused?: boolean, time: number, ended?: boolean, duration?: number }
// a player as the watch page hears it, as in components/media-tracking-watched.test.tsx; `duration` only where the player says how long it is
const fakeLink = (duration?: number) => {
  const listeners = new Set<(state: PlaybackState) => void>()
  let ended = false
  let length = duration
  return {
    apply: vi.fn<PlaybackLink['apply']>(),
    seek: vi.fn<PlaybackLink['seek']>(),
    onReport: (listener: (state: PlaybackState) => void) => { listeners.add(listener); return () => { listeners.delete(listener) } },
    ended: () => ended,
    ...duration === undefined ? {} : { duration: () => length! },
    dispose: () => listeners.clear(),
    report: (...states: Report[]) => act(() => {
      for (const { paused = false, time, ended: atEnd = false, duration: said = length } of states) {
        ended = atEnd
        length = said
        for (const listener of listeners) listener({ paused, time, rate: 1, at: Date.now() })
      }
    }),
  }
}

// a source plugin's player, through the link the watch page makes of it; `duration` only where the package says it.
// Its package moves the player as stub-plugin's does: `exact` as told, else to the state beside it, as an older one does.
const pluginLink = ({ exact = true } = {}) => {
  let ear: Parameters<NonNullable<PlaybackSource['onPlayback']>>[0] = () => {}
  const applied: number[] = []
  const told: Parameters<NonNullable<PlaybackSource['applyPlayback']>>[0][] = []
  const player = { paused: true, time: 0 }
  const link = pluginPlaybackLink({
    onPlayback: async listener => { ear = listener },
    applyPlayback: async state => {
      applied.push(state.time)
      told.push(state)
      const command = exact ? state.exact : undefined
      if (!command) Object.assign(player, { paused: state.paused, time: state.time })
      if (command?.seek !== undefined) player.time = command.seek
      if (command?.pause) player.paused = true
      if (command?.play) player.paused = false
    },
  })!
  const report = (...states: Omit<Report, 'ended'>[]) => act(() => {
    for (const { paused = false, time, duration } of states) ear({ paused, time, rate: 1, at: Date.now(), ...duration === undefined ? {} : { duration } })
  })
  return { link, applied, told, player, report }
}

const Resume = ({ link, uri, uris, guest, start }: { link: PlaybackLink, uri: string, uris: string[], guest: boolean, start?: number }) => {
  useResume(link, uri, uris, guest, start)
  return null
}
const page = ({ link = fakeLink(1400), uri = 'nf:1', uris = ['nf:1', 'cr:1'], guest = false, start = undefined as number | undefined } = {}) => {
  hosts.push(mount(<Resume link={link} uri={uri} uris={uris} guest={guest} start={start}/>))
  return link
}
const keep = (...points: [string, number, number][]) => stored.set(WATCH_POSITIONS_KEY, JSON.stringify(points))
const kept = () => JSON.parse(stored.get(WATCH_POSITIONS_KEY) ?? 'null')
const seeks = (link: ReturnType<typeof fakeLink>) => link.seek.mock.calls.flat()

test('an outgoing player cannot restore a cleared point after the watch page leaves', async () => {
  const previous = page()
  await previous.report({ time: 360 })
  expect(kept()[0][1]).toBe(360)
  await act(async () => {
    render(null, hosts[0]!)
    stored.delete(WATCH_POSITIONS_KEY)
    // A last message from a frame before the next paint.
    await previous.report({ time: 361 })
  })
  expect(kept()).toBeNull()
})

test('a report during a player switch cannot give the next episode the old episode’s position', async () => {
  keep(['anilist:55-2', 140, 1400])
  const previous = page()
  const next = fakeLink(1400)
  await act(async () => {
    render(<Resume uri="nf:2" uris={['nf:2', 'anilist:55-2']} link={next} guest={false}/>, hosts[0]!)
    await previous.report({ time: 420 })
  })
  await next.report({ time: 0 })
  expect(seeks(next)).toEqual([140])
  expect(kept()).toEqual([['anilist:55-2', 140, 1400]])
})

test('the first report with a length, 2 s in, seeks once to the point kept', async () => {
  keep(['nf:1', 600, 1400])
  const link = page()
  await link.report({ time: 2 })
  expect(seeks(link)).toEqual([600])
  expect(link.apply, 'the time alone').not.toHaveBeenCalled()
  await link.report({ time: 600 }, { time: 3 })
  expect(seeks(link), 'once per player').toEqual([600])
})

test('a player that says its length only at its first heartbeat, 5.5 s in, still resumes', async () => {
  keep(['nf:1', 600, 1400])
  const link = page({ link: fakeLink(0) })
  await link.report({ paused: true, time: 0 }, { time: 0 })
  expect(link.seek, 'no length yet').not.toHaveBeenCalled()
  await link.report({ time: 5.5, duration: 1400 })
  expect(seeks(link)).toEqual([600])
})

test('a player already 300 s in resumed by itself, and is left there', async () => {
  keep(['nf:1', 600, 1400])
  const link = page()
  await link.report({ time: 300 }, { time: 2 })
  expect(link.seek).not.toHaveBeenCalled()
})

test('a party guest follows the host and never seeks on its own', async () => {
  keep(['nf:1', 600, 1400])
  const link = page({ guest: true })
  await link.report({ time: 2 })
  expect(link.seek).not.toHaveBeenCalled()
})

test('a point kept on another source of the episode resumes this one; one past this length does not', async () => {
  keep(['cr:1', 600, 1450])
  const link = page()
  await link.report({ time: 2 })
  expect(seeks(link)).toEqual([600])

  keep(['cr:1', 1420, 1450])
  const shorter = page()
  await shorter.report({ time: 2 })
  expect(shorter.seek).not.toHaveBeenCalled()
})

test('a player that never says its length resumes on its first report', async () => {
  keep(['extsrc:a', 600, 0])
  const link = page({ link: fakeLink(), uri: 'extsrc:a', uris: ['extsrc:a'] })
  await link.report({ paused: true, time: 0 })
  expect(seeks(link)).toEqual([600])
})

test('every report keeps where the player is, and 86% marks the source finished', async () => {
  const link = page()
  await link.report({ time: 700 })
  expect(kept()).toEqual([['nf:1', 700, 1400, expect.any(Number)]])
  await link.report({ time: 1204 })
  expect(kept()).toEqual([['nf:1', expect.any(Number)]])
})

test('a player that never says its length, paused at its end and then ended there, marks the source finished', async () => {
  const link = page({ link: fakeLink(), uri: 'extsrc:a', uris: ['extsrc:a'] })
  await link.report({ time: 1390 }, { paused: true, time: 1400 })
  expect(kept(), 'the control: kept as a point').toEqual([['extsrc:a', 1400, 0, expect.any(Number)]])
  await link.report({ paused: true, time: 1400, ended: true })
  expect(kept()).toEqual([['extsrc:a', expect.any(Number)]])
})

test('a report under 30 s after the seek leaves the point kept, so a seek that lands late loses nothing', async () => {
  keep(['nf:1', 600, 1400])
  const link = page()
  await link.report({ time: 2 }, { time: 10 })
  expect(seeks(link)).toEqual([600])
  expect(kept()).toEqual([['nf:1', 600, 1400]])
})

test('a source plugin\'s player that says its length resumes once it says it, and keeps its point with it', async () => {
  keep(['cr:1', 600, 1420])
  const { link, applied, report } = pluginLink()
  hosts.push(mount(<Resume link={link} uri="extsrc:a" uris={['extsrc:a', 'cr:1']} guest={false}/>))
  await report({ paused: true, time: 0, duration: 0 })
  expect(applied, 'no length yet').toEqual([])
  await report({ time: 1, duration: 1420 })
  expect(applied).toEqual([600])
  await report({ time: 700, duration: 1420 })
  expect(kept()).toEqual([['cr:1', 600, 1420, 0], ['extsrc:a', 700, 1420, expect.any(Number)]])
  await report({ time: 1210, duration: 1420 })
  expect(kept(), '85% marks it finished').toEqual([['cr:1', 600, 1420, 0], ['extsrc:a', expect.any(Number)]])
})

test('a source plugin\'s live media, whose length is Infinity, resumes on its first report, and is kept with none', async () => {
  keep(['extsrc:a', 600, 0])
  const { link, applied, report } = pluginLink()
  hosts.push(mount(<Resume link={link} uri="extsrc:a" uris={['extsrc:a']} guest={false}/>))
  await report({ paused: true, time: 0, duration: Infinity })
  expect(applied).toEqual([600])
  await report({ time: 700, duration: Infinity })
  expect(kept()).toEqual([['extsrc:a', 700, 0, expect.any(Number)]])
})

test('a source plugin\'s player that never says its length resumes on its first report, and is kept with none', async () => {
  keep(['extsrc:a', 600, 0])
  const { link, applied, report } = pluginLink()
  hosts.push(mount(<Resume link={link} uri="extsrc:a" uris={['extsrc:a']} guest={false}/>))
  await report({ paused: true, time: 0 })
  expect(applied).toEqual([600])
  await report({ time: 700 })
  expect(kept()).toEqual([['extsrc:a', 700, 0, expect.any(Number)]])
})

// the report a player makes as it loads says paused, and can reach the page after the viewer's Play started it
test('a source plugin\'s player started since the report that said it was paused plays on from the point kept', async () => {
  keep(['extsrc:a', 600, 0])
  const { link, player, report } = pluginLink()
  hosts.push(mount(<Resume link={link} uri="extsrc:a" uris={['extsrc:a']} guest={false}/>))
  player.paused = false
  await report({ paused: true, time: 0 })
  expect(player).toEqual({ paused: false, time: 600 })
})

test('a source plugin\'s paused player is put at the point kept and left paused, by a package from before exact too', async () => {
  keep(['extsrc:a', 600, 0])
  const { link, player, report } = pluginLink()
  hosts.push(mount(<Resume link={link} uri="extsrc:a" uris={['extsrc:a']} guest={false}/>))
  await report({ paused: true, time: 0 })
  expect(player).toEqual({ paused: true, time: 600 })

  const older = pluginLink({ exact: false })
  hosts.push(mount(<Resume link={older.link} uri="extsrc:a" uris={['extsrc:a']} guest={false}/>))
  await older.report({ paused: true, time: 0 })
  expect(older.told, 'the state it was always told').toEqual([expect.objectContaining({ paused: true, time: 600, rate: 1 })])
  expect(older.player).toEqual({ paused: true, time: 600 })
})

// a scene search's link opens the episode at the scene
test('a start the address names seeks there in place of the point kept, even past where the site resumed', async () => {
  keep(['nf:1', 600, 1400])
  const link = page({ start: 272 })
  await link.report({ time: 2 })
  expect(seeks(link)).toEqual([272])

  const resumed = page({ start: 272 })
  await resumed.report({ time: 300 })
  expect(seeks(resumed)).toEqual([272])
})

test('a start is not for a party guest, nor past the episode\'s end', async () => {
  const guest = page({ start: 272, guest: true })
  await guest.report({ time: 2 })
  expect(guest.seek).not.toHaveBeenCalled()
  const past = page({ start: 1500 })
  await past.report({ time: 2 })
  expect(past.seek).not.toHaveBeenCalled()
})

test('the start rides in the address as whole seconds, and anything else is no start', () => {
  expect(watchFrom('/watch/ag:(anilist:1)/ag:(anilist:1-1)', 272.19)).toBe('/watch/ag:(anilist:1)/ag:(anilist:1-1)?t=272')
  expect(startOf('t=272')).toBe(272)
  expect(startOf('t=0')).toBe(0)
  for (const search of ['', 't=', 't=-5', 't=4:32', 't=1e3']) expect(startOf(search), search).toBeUndefined()
})

// the watch page drawn again as another source of the episode answers, which grows `uris` under the same player
const growing = ({ link = fakeLink(1400), uri = 'cr:1', guest = false } = {}) => {
  const host = mount(<Resume link={link} uri={uri} uris={[uri]} guest={guest}/>)
  hosts.push(host)
  return { link, grow: (uris: string[]) => act(() => { render(<Resume link={link} uri={uri} uris={uris} guest={guest}/>, host) }) }
}

// Mutation: look once, at the first report, and the point under a source that answered later is never used.
test('a point under a source that joins the episode after the first report resumes at its next report', async () => {
  keep(['extsrc:7-3', 600, 1400])
  const { link, grow } = growing()
  await link.report({ time: 2 })
  expect(link.seek, 'no source of the episode kept a point yet').not.toHaveBeenCalled()
  grow(['cr:1', 'extsrc:7-3'])
  await link.report({ time: 7 })
  expect(seeks(link)).toEqual([600])
  await link.report({ time: 600 }, { time: 605 })
  expect(seeks(link), 'once per player').toEqual([600])
})

test('looking stops once the player is 30 s in, so a source answering later never moves the viewer', async () => {
  keep(['extsrc:7-3', 600, 1400])
  const { link, grow } = growing()
  await link.report({ time: 2 }, { time: 31 })
  grow(['cr:1', 'extsrc:7-3'])
  await link.report({ time: 36 })
  expect(link.seek).not.toHaveBeenCalled()
})

test('a party guest never seeks, even for a source that answered later', async () => {
  keep(['extsrc:7-3', 600, 1400])
  const { link, grow } = growing({ guest: true })
  await link.report({ time: 2 })
  grow(['cr:1', 'extsrc:7-3'])
  await link.report({ time: 7 })
  expect(link.seek).not.toHaveBeenCalled()
})

// Mutation: save under the source alone, and a device that does not list it finds no point.
test('every save keeps the point under the episode\'s catalogue ids too', async () => {
  const link = page({ uri: 'cr:1', uris: ['cr:1', 'kitsu:52', 'extsrc:7-3', 'anizip:17617-3'] })
  await link.report({ time: 650 })
  expect(kept()).toEqual([
    ['cr:1', 650, 1400, expect.any(Number)],
    ['anizip:17617-3', 650, 1400, expect.any(Number)],
    ['kitsu:52', 650, 1400, expect.any(Number)],
  ])
})

// Mutation: report on no length event (party/bridge.ts EVENTS), and this player sits at 0 until someone presses play.
test('a built-in player opened paused, whose length comes after its first report, is resumed as the length comes', async () => {
  keep(['cr:1', 600, 1400])
  const target = new EventTarget()
  // an unknown length as @banou/media-player's remote mirror says it, 0
  const media = Object.assign(target, { paused: true, ended: false, currentTime: 0, duration: 0, play: async () => {}, pause: () => {} })
  const link = linkMedia(media)
  hosts.push(mount(<Resume link={link} uri="cr:1" uris={['cr:1']} guest={false}/>))
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })
  expect(media.currentTime, 'its first report said no length').toBe(0)
  media.duration = 1400
  await act(() => { media.dispatchEvent(new Event('durationchange')) })
  expect(media.currentTime).toBe(600)
  expect(media.paused, 'left paused').toBe(true)
  link.dispose()
})

// Mutation: give up only at 30 s, and a viewer who went back to the start is pulled to a point found later.
test('a viewer who moves back before any point is found is left where they went', async () => {
  keep(['extsrc:7-3', 600, 1400])
  const { link, grow } = growing()
  await link.report({ time: 2 }, { time: 25 }, { time: 3 })
  grow(['cr:1', 'extsrc:7-3'])
  await link.report({ time: 8 })
  expect(link.seek).not.toHaveBeenCalled()
})

// Mutation: read and save the episodes' points whatever key is given, and the chapter opens at the episodes' point.
test("a link of the four members the rules read, handed the reader's key, resumes from its points and keeps its own there", async () => {
  const chapter = 'webtoon:en.2154-315'
  stored.set(READER_POSITIONS_KEY, JSON.stringify([[chapter, 420, 1000, 1]]))
  stored.set(WATCH_POSITIONS_KEY, JSON.stringify([[chapter, 600, 1000, 2]]))
  const listeners = new Set<(state: PlaybackState) => void>()
  const link: ProgressLink = {
    onReport: listener => { listeners.add(listener); return () => { listeners.delete(listener) } },
    duration: () => 1000,
    ended: () => false,
    seek: vi.fn<ProgressLink['seek']>(),
  }
  const Reading = () => { useResume(link, chapter, [chapter], false, undefined, READER_POSITIONS_KEY); return null }
  hosts.push(mount(<Reading/>))
  const report = (paused: boolean, time: number) => act(() => { for (const listener of listeners) listener({ paused, time, rate: 1, at: Date.now() }) })
  await report(true, 0)
  expect(vi.mocked(link.seek).mock.calls).toEqual([[420]])
  await report(true, 500)
  expect(JSON.parse(stored.get(READER_POSITIONS_KEY)!)).toEqual([[chapter, 500, 1000, expect.any(Number)]])
  expect(kept(), "the episodes' points as they were").toEqual([[chapter, 600, 1000, 2]])
})

const twoCopies = async (scrolled?: number) => {
  const tapas = 'tapas:en.book-100'
  const other = 'webtoon:en.101-2'
  stored.set(READER_POSITIONS_KEY, JSON.stringify([[other, 430, 1000, 3]]))
  const link = { ...fakeLink(1000), scrolled: () => scrolled }
  const Reading = ({ uris }: { uris: string[] }) => {
    useResume(link, tapas, uris, false, undefined, READER_POSITIONS_KEY, true)
    return null
  }
  const host = mount(<Reading uris={[tapas]}/>)
  hosts.push(host)
  await link.report({ paused: true, time: 0 })
  expect(seeks(link)).toEqual([])
  await act(() => { render(<Reading uris={[tapas, other]}/>, host) })
  return link
}

test('a chapter already on screen resumes when its second address arrives, once, with no need to scroll', async () => {
  const link = await twoCopies()
  expect(seeks(link)).toEqual([430])
  await link.report({ paused: true, time: 0 })
  expect(seeks(link)).toEqual([430])
})

test('a chapter list answering during a scroll cannot pull the reader back, even before the first settled report', async () => {
  const link = await twoCopies(0)
  await link.report({ time: 8 })
  expect(seeks(link)).toEqual([])
})

test('a playing video gets a card with the same time as its position and a finish leaves only a mark', async () => {
  const { readWatchCards } = await import('../../../../src/utils/watch-cards')
  const link = fakeLink(1000)
  const video = { source: 'nf:1', title: 'One', categories: ['MOVIE'], episode: 1, episodeUri: 'ag:(nf:1)' }
  const Playing = () => {
    useResume(link, video.source, [video.source], false, undefined, { uri: 'ag:(jw:1)', video })
    return null
  }
  hosts.push(mount(<Playing/>))
  await link.report({ time: 29 })
  expect(readWatchCards()).toEqual([])
  await link.report({ time: 530 })
  expect(readWatchCards()).toEqual([{ uri: 'ag:(jw:1)', at: kept()[0][3], video }])
  await link.report({ time: 899 })
  expect(readWatchCards()).toEqual([{ uri: 'ag:(jw:1)', at: kept()[0][1] }])
})
