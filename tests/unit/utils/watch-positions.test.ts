// Where the viewer stopped in each episode, kept per source until the episode is watched. Signed out,
// as here, in this browser alone; ../positions-sync.test.ts has them on the FKN account.
import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'

import { episodeKeys, KEPT_POSITIONS, mergePositions, newestKept, newestPosition, playedShare, READER_POSITIONS_KEY, readPositions, savePosition, WATCH_POSITIONS_KEY } from '../../../src/utils/watch-positions'

const stored = new Map<string, string>()
beforeEach(() => {
  stored.clear()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => { stored.set(key, value) },
  })
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(1_000)
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

const kept = () => JSON.parse(stored.get(WATCH_POSITIONS_KEY) ?? 'null')
const later = () => vi.setSystemTime(Date.now() + 1_000)

test('a point between 30 s and 85% is kept as [source, time, length, when], moved to the newest place', () => {
  savePosition('nf:1', { time: 700, duration: 1400 })
  later()
  savePosition('cr:2', { time: 300, duration: 1200 })
  expect(kept()).toEqual([['nf:1', 700, 1400, 1_000], ['cr:2', 300, 1200, 2_000]])
  later()
  savePosition('nf:1', { time: 800, duration: 1400 })
  expect(kept()).toEqual([['cr:2', 300, 1200, 2_000], ['nf:1', 800, 1400, 3_000]])
  expect(readPositions()).toEqual(kept())
})

test('85% played marks the source finished, and so does the end; through the credits it stays finished when it first was', () => {
  savePosition('nf:1', { time: 700, duration: 1400 })
  savePosition('nf:1', { time: 1189, duration: 1400 })
  expect(kept(), 'the control: just under 85%').toEqual([['nf:1', 1189, 1400, 1_000]])
  later()
  savePosition('nf:1', { time: 1190, duration: 1400 })
  expect(kept()).toEqual([['nf:1', 2_000]])
  later()
  savePosition('nf:1', { time: 1300, duration: 1400 })
  expect(kept()).toEqual([['nf:1', 2_000]])
  savePosition('extsrc:a', { time: 700 })
  savePosition('extsrc:a', { time: 1400, ended: true })
  expect(kept()).toEqual([['nf:1', 2_000], ['extsrc:a', 3_000]])
})

test('under 30 s, or before a player with a length has said it, nothing is written and an older point stays where it is', () => {
  savePosition('nf:1', { time: 700, duration: 1400 })
  savePosition('cr:2', { time: 300, duration: 1200 })
  later()
  savePosition('nf:1', { time: 10, duration: 1400 })
  savePosition('nf:1', { time: 900, duration: 0 })
  savePosition('nf:3', { time: 29, duration: 1400 })
  expect(kept()).toEqual([['nf:1', 700, 1400, 1_000], ['cr:2', 300, 1200, 1_000]])
})

test('a player that never says its length is kept with a length of 0, and only its end marks it finished', () => {
  savePosition('extsrc:a', { time: 1300 })
  expect(kept()).toEqual([['extsrc:a', 1300, 0, 1_000]])
})

test(`the ${KEPT_POSITIONS} newest are kept, and as many finished sources beside them`, () => {
  for (let index = 0; index <= KEPT_POSITIONS; index++) {
    later()
    savePosition(`nf:${index}`, { time: 100, duration: 1400 })
  }
  expect(kept()).toHaveLength(KEPT_POSITIONS)
  expect(kept()[0]).toEqual(['nf:1', 100, 1400, 3_000])
  expect(kept()[KEPT_POSITIONS - 1]).toEqual([`nf:${KEPT_POSITIONS}`, 100, 1400, (KEPT_POSITIONS + 2) * 1_000])
  for (let index = 0; index <= KEPT_POSITIONS; index++) {
    later()
    savePosition(`cr:${index}`, { time: 1400, ended: true })
  }
  expect(readPositions().filter(entry => entry.length === 4), 'the points stay').toHaveLength(KEPT_POSITIONS)
  expect(readPositions().filter(entry => entry.length === 2).map(([uri]) => uri)).toEqual(Array.from({ length: KEPT_POSITIONS }, (_, index) => `cr:${index + 1}`))
})

test('each save reads what is stored, so another tab\'s point is never undone', () => {
  savePosition('nf:1', { time: 700, duration: 1400 })
  stored.set(WATCH_POSITIONS_KEY, JSON.stringify([['nf:1', 700, 1400, 1_000], ['cr:2', 300, 1200, 1_000]]))
  later()
  savePosition('nf:3', { time: 400, duration: 1400 })
  expect(kept()).toEqual([['nf:1', 700, 1400, 1_000], ['cr:2', 300, 1200, 1_000], ['nf:3', 400, 1400, 2_000]])
})

test('the newest point among a row\'s sources, and none once the newest of them is finished', () => {
  stored.set(WATCH_POSITIONS_KEY, JSON.stringify([['cr:4', 300, 1200, 1], ['nf:4', 600, 1200, 2], ['nf:5', 900, 1200, 3], ['cr:5', 4]]))
  expect(newestPosition(['cr:4', 'nf:4'])).toEqual(['nf:4', 600, 1200, 2])
  expect(newestPosition(['cr:4'])).toEqual(['cr:4', 300, 1200, 1])
  expect(newestPosition(['nf:6'])).toBeUndefined()
  expect(newestPosition(['nf:5']), 'the control: its own point').toEqual(['nf:5', 900, 1200, 3])
  expect(newestPosition(['nf:5', 'cr:5'])).toBeUndefined()
})

test('a point kept before points had a time reads as the oldest', () => {
  stored.set(WATCH_POSITIONS_KEY, JSON.stringify([['nf:1', 700, 1400], ['cr:2', 300, 1200]]))
  expect(readPositions()).toEqual([['nf:1', 700, 1400, 0], ['cr:2', 300, 1200, 0]])
  savePosition('nf:3', { time: 400, duration: 1400 })
  expect(kept()).toEqual([['nf:1', 700, 1400, 0], ['cr:2', 300, 1200, 0], ['nf:3', 400, 1400, 1_000]])
})

test('storage that holds something else, or throws, reads as empty, and a save to it throws nothing', () => {
  stored.set(WATCH_POSITIONS_KEY, '{oops')
  expect(readPositions()).toEqual([])
  stored.set(WATCH_POSITIONS_KEY, JSON.stringify([['nf:1', 700, 1400, 5], ['nf:2', '700', 1400, 5], null, 'nf:3', ['nf:4'], ['nf:5', 1, 2, 3, 4]]))
  expect(readPositions()).toEqual([['nf:1', 700, 1400, 5]])
  const blocked = () => { throw new Error('blocked') }
  vi.stubGlobal('localStorage', { getItem: blocked, setItem: blocked })
  expect(readPositions()).toEqual([])
  expect(newestPosition(['nf:1'])).toBeUndefined()
  expect(() => savePosition('nf:1', { time: 700, duration: 1400 })).not.toThrow()
})

// an episode's SAME_AS handles as a row lists them: the sources that play it and the catalogues that name it
const EPISODE = ['cr:G1', 'extsrc:7-3', 'kitsu:52', 'anilist:154587-3', 'anizip:17617-3', 'tmdb:9-1-3']

test('an episode is keyed by up to two catalogue ids that name it, the key free ones first, never by its source', () => {
  expect(episodeKeys(EPISODE, 'extsrc:7-3')).toEqual(['anizip:17617-3', 'kitsu:52'])
  expect(episodeKeys(['cr:G1', 'tmdb:9-1-3', 'tvmaze:4'], 'cr:G1')).toEqual(['tvmaze:4', 'tmdb:9-1-3'])
  expect(episodeKeys(['cr:G1', 'nf:2'], 'cr:G1'), 'an episode only its sources name').toEqual([])
  expect(episodeKeys(['cr:G1', 'jw:222366-3', 'trakt:5'], 'cr:G1'), "JustWatch's origin is jw").toEqual(['jw:222366-3', 'trakt:5'])
  expect(episodeKeys(['kitsu:52', 'kitsu:52', 'tvmaze:4'], 'cr:G1'), 'a handle listed twice is one key').toEqual(['kitsu:52', 'tvmaze:4'])
  expect(episodeKeys(['anizip:17617-3', 'kitsu:52'], 'anizip:17617-3'), 'a catalogue playing it is its source, not a key').toEqual(['kitsu:52'])
})

// Mutation: keep the point under its source alone, and another device without that source finds nothing.
test('a point is kept under its episode keys too, and found where its source is not listed', () => {
  savePosition('extsrc:7-3', { time: 300, duration: 1400 }, episodeKeys(EPISODE, 'extsrc:7-3'))
  expect(kept()).toEqual([['extsrc:7-3', 300, 1400, 1_000], ['anizip:17617-3', 300, 1400, 1_000], ['kitsu:52', 300, 1400, 1_000]])
  const elsewhere = ['cr:G1', 'kitsu:52', 'anilist:154587-3']
  expect(newestPosition(elsewhere), 'a device that does not list that source').toEqual(['kitsu:52', 300, 1400, 1_000])
  expect(newestPosition(['cr:G1']), 'the control: nothing names the episode').toBeUndefined()
})

test('finished is kept under the episode keys too, and a key already finished stays as it was', () => {
  savePosition('cr:G1', { time: 1300, duration: 1400 }, ['kitsu:52'])
  later()
  savePosition('extsrc:7-3', { time: 1350, duration: 1400 }, ['kitsu:52', 'anizip:17617-3'])
  expect(kept()).toEqual([['cr:G1', 1_000], ['kitsu:52', 1_000], ['extsrc:7-3', 2_000], ['anizip:17617-3', 2_000]])
  expect(newestPosition(['kitsu:52']), 'no resume once finished').toBeUndefined()
})

// what an older version reads: a source and numbers only, as [uri, time, length, when] or [uri, when]
test('every entry keeps the shape older versions read, so their merge keeps it', () => {
  savePosition('extsrc:7-3', { time: 300, duration: 1400 }, ['kitsu:52'])
  later()
  savePosition('cr:G1', { time: 1400, ended: true }, ['anizip:17617-3'])
  for (const entry of kept()) {
    expect(typeof entry[0]).toBe('string')
    expect([2, 4]).toContain(entry.length)
    expect(entry.slice(1).every((value: unknown) => typeof value === 'number')).toBe(true)
  }
  expect(JSON.parse(mergePositions(stored.get(WATCH_POSITIONS_KEY)!, null)), 'a merge with nothing keeps all four').toHaveLength(4)
})

test('the newest kept entry, a point or finished, for a row', () => {
  stored.set(WATCH_POSITIONS_KEY, JSON.stringify([['cr:4', 300, 1200, 1], ['kitsu:4', 2], ['nf:9', 600, 0, 3]]))
  expect(newestKept(['cr:4', 'kitsu:4'])).toEqual(['kitsu:4', 2])
  expect(newestKept(['cr:4'])).toEqual(['cr:4', 300, 1200, 1])
  expect(newestKept(['nf:1'])).toBeUndefined()
})

// Mutations: draw no bar once finished, or none for a player that never said its length.
test('a row draws all of a finished episode, a point out of its length, and out of the runtime where no length was said', () => {
  expect(playedShare(['kitsu:4', 2])).toBe(1)
  expect(playedShare(['cr:4', 300, 1200, 1])).toBe(0.25)
  expect(playedShare(['nf:9', 600, 0, 3], 24)).toBe(600 / 1440)
  expect(playedShare(['nf:9', 600, 0, 3]), 'no length and no runtime: no bar').toBeUndefined()
  expect(playedShare(['nf:9', 2000, 0, 3], 24), 'past the runtime: a full bar, no more').toBe(1)
  expect(playedShare(undefined, 24)).toBeUndefined()
})

// a chapter of stub's reader, its time the place by picture in thousandths, over 1000
const CHAPTER = 'webtoon:en.2154-315'

test("a chapter is kept under the reader's key as [uri, thousandths, 1000, when], finished as [uri, when], never under the episodes'", () => {
  savePosition(CHAPTER, { time: 420, duration: 1000 }, [], READER_POSITIONS_KEY)
  expect(stored.get(READER_POSITIONS_KEY)).toBe(`[["${CHAPTER}",420,1000,1000]]`)
  expect(newestPosition([CHAPTER], readPositions(READER_POSITIONS_KEY))).toEqual([CHAPTER, 420, 1000, 1_000])
  later()
  savePosition(CHAPTER, { time: 850, duration: 1000 }, [], READER_POSITIONS_KEY)
  expect(stored.get(READER_POSITIONS_KEY)).toBe(`[["${CHAPTER}",2000]]`)
  later()
  savePosition(CHAPTER, { time: 1000, duration: 1000, ended: true }, [], READER_POSITIONS_KEY)
  expect(stored.get(READER_POSITIONS_KEY), 'read to its end, it stays finished when it first was').toBe(`[["${CHAPTER}",2000]]`)
  expect(newestPosition([CHAPTER], readPositions(READER_POSITIONS_KEY)), 'no resume once finished').toBeUndefined()
  expect(stored.has(WATCH_POSITIONS_KEY), "the episodes' key").toBe(false)
})

// Mutation: keep chapters under the episodes' key, and reading a long webtoon pushes every episode's mark out.
test(`${KEPT_POSITIONS} chapters finished leave every episode's point and mark in place, and as many episodes every chapter's`, () => {
  savePosition('nf:1', { time: 700, duration: 1400 })
  savePosition('cr:2', { time: 1400, ended: true })
  savePosition(CHAPTER, { time: 420, duration: 1000 }, [], READER_POSITIONS_KEY)
  savePosition('webtoon:en.2154-314', { time: 1000, duration: 1000 }, [], READER_POSITIONS_KEY)
  const episodes = readPositions()
  for (let index = 0; index < KEPT_POSITIONS; index++) {
    later()
    savePosition(`webtoon:en.95-${index}`, { time: 1000, duration: 1000 }, [], READER_POSITIONS_KEY)
  }
  expect(readPositions()).toEqual(episodes)
  const chapters = readPositions(READER_POSITIONS_KEY)
  expect(chapters.map(([uri]) => uri).slice(0, 2), 'the control: the oldest chapter mark went, its point stayed').toEqual([CHAPTER, 'webtoon:en.95-0'])
  for (let index = 0; index < KEPT_POSITIONS; index++) {
    later()
    savePosition(`cr:${100 + index}`, { time: 1400, ended: true })
  }
  expect(readPositions(READER_POSITIONS_KEY)).toEqual(chapters)
  expect(newestPosition(['nf:1']), "an episode's point beside them").toEqual(['nf:1', 700, 1400, 1_000])
})
