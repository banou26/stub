import { afterEach, expect, test, vi } from 'vite-plus/test'

import { monthAfter } from '../../../src/utils/month-after'
import { KEPT_WATCH_CARDS, mergeWatchCards, parseWatchCards, videoKeys } from '../../../src/utils/watch-card-data'
import { hideOnRemoval, lastPlayedAt, readWatchCards } from '../../../src/utils/watch-cards'
import { newestPosition, savePosition, WATCH_POSITIONS_KEY } from '../../../src/utils/watch-positions'

const video = {
  source: 'nf:700', title: 'Spec', episode: 2, episodeUri: 'ag:(nf:700,kitsu:277)',
  categories: ['ANIME', 'SERIES'], cover: 'https://image.test/cover.jpg',
}
const card = { uri: 'ag:(anilist:19,mal:123)', at: 1250, video }
const merged = (a: unknown[], b: unknown[]) => JSON.parse(mergeWatchCards(JSON.stringify(a), JSON.stringify(b)))

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

test('one month after a playback timestamp clamps to February and preserves the UTC time of day', () => {
  for (const [before, after] of [
    ['2026-01-31', '2026-02-28'], ['2024-01-31', '2024-02-29'], ['2025-12-31', '2026-01-31'], ['2026-03-29', '2026-04-29'],
  ]) expect(new Date(monthAfter(Date.parse(before + 'T23:58:47.301Z'))).toISOString()).toBe(after + 'T23:58:47.301Z')
})

test('a finish wins across catalogue addresses, never across seasons sharing a show', () => {
  const done = { uri: 'mal:123', at: 1350 }
  expect(merged([done], [card])).toEqual([done])
  expect(merged([done], [{ ...card, at: 1400 }])).toEqual([{ ...card, at: 1400 }])
  expect(lastPlayedAt('mal:123', [card])).toBe(1250)
  expect(lastPlayedAt('mal:9', [card])).toBeUndefined()
  const first = { ...card, uri: 'ag:(jw:1,jw:1-1)' }
  const second = { ...done, uri: 'ag:(jw:1,jw:1-2)' }
  expect(videoKeys(first.uri)).toEqual(['jw:1-1'])
  expect(merged([first], [second])).toEqual([first, second])
})

test('association merge is bounded and refuses malformed addresses, book cards and unsafe covers', () => {
  const many = Array.from({ length: KEPT_WATCH_CARDS + 5 }, (_, i) => ({ uri: 'spec:' + i, at: i }))
  expect(merged(many, [])).toEqual(many.slice(5))
  expect(parseWatchCards('not JSON')).toEqual([])
  for (const entry of [null, { ...card, uri: 'spec:1/other' }, { ...card, at: -1 }, { ...card, video: { ...video, categories: ['MANGA'] } },
    { ...card, video: { ...video, source: 'foo:1,mal:7' } }, { ...card, video: { ...video, episodeUri: 'https://other.test' } }]) {
    expect(merged([entry], [card])).toEqual([card])
  }
  const [stripped] = merged([{ ...card, video: { ...video, cover: 'data:text/html,no', other: 'drop' } }], [])
  expect(stripped.video.cover).toBeUndefined()
  expect(stripped.video.other).toBeUndefined()
})

test('a confirmed removal hides the card without losing its point, while a newer play beats a pending removal', () => {
  const storage = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
  })
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(1000)
  const play = (time: number) => savePosition(video.source, { time, duration: 1400 }, [], WATCH_POSITIONS_KEY, card)
  play(432)
  const later = hideOnRemoval('mal:123')
  expect(readWatchCards()[0]?.video).toEqual(video)
  vi.setSystemTime(2000)
  play(567)
  later()
  expect(readWatchCards()[0]?.video).toEqual(video)
  vi.setSystemTime(3000)
  hideOnRemoval('mal:123')()
  expect(readWatchCards()).toEqual([{ uri: card.uri, at: 3000 }])
  expect(newestPosition([video.source])).toEqual([video.source, 567, 1400, 2000])
})
