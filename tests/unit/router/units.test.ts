// A book's chapter list as its page draws it, on slots in the shape the list's query answers: Omniscient Reader on
// WEBTOON in English and French (tests/fixtures/webtoon), Chainsaw Man on Shonen Jump+ (tests/fixtures/gigaviewer).
import { expect, test } from 'vite-plus/test'

import { chapterAt, chapterRows, newestFirst, type UnitNode, type UnitSlot } from '../../../src/router/home/units'

const node = (origin: string, language: string, id: string, title: string, releaseDate: string, fields: Partial<UnitNode> = {}): UnitNode => ({
  origin, language, url: `https://${origin}.example/${language}/${id}`, access: 'NONE', releaseDate, titles: [{ title }],
  thumbnails: [{ url: `https://pictures.example/${origin}/${language}/${id}.png` }], ...fields,
})
const slot = (unitNumber: number | null, ...nodes: UnitNode[]): UnitSlot =>
  ({ uri: `slot:${unitNumber ?? nodes[0]!.titles![0]!.title}`, unitNumber, handles: nodes.map(node => ({ relation: 'SAME_AS', node })) })

// Omniscient Reader's English rows, the French ones joined to them by number as the engine joins them
const OMNISCIENT = [
  slot(0, node('webtoon', 'en', '1', 'Episode 0 - Prologue', '2020-08-19T00:00:21.000Z')),
  slot(1, node('webtoon', 'en', '2', 'Episode 1', '2020-08-19T00:00:21.000Z'), node('webtoon', 'fr', '2', 'Ep.1', '2020-08-27T00:00:00.000Z')),
  slot(311, node('webtoon', 'en', '312', 'Episode 311 (Season 1 Finale)', '2026-11-15T12:00:00.000Z')),
  slot(null, node('webtoon', 'en', '313', 'Season 1 Afterword', '2026-11-15T12:00:01.000Z')),
  slot(312, node('webtoon', 'en', '314', '(S2) Ep. 312 - Chapter 51, Colossal Story (1)', '2026-11-22T12:00:00.000Z'), node('webtoon', 'fr', '314', 'Ep.312', '2026-11-25T00:00:00.000Z')),
  slot(313, node('webtoon', 'en', '315', '(S2) Ep. 313 - Chapter 51, Colossal Story (2)', '2026-11-29T12:00:37.000Z'), node('webtoon', 'fr', '315', 'Ep.313', '2026-12-02T00:00:00.000Z')),
]
const labels = (rows: { number?: number, title?: string }[]) => rows.map(row => row.number ?? row.title)

test('newest first, a special just above the newest chapter dated on or before it', () => {
  expect(labels(chapterRows(OMNISCIENT, 'en'))).toEqual([313, 312, 'Season 1 Afterword', 311, 1, 0])
})

test('a special dated before every chapter, or not dated, goes last, the newest of them first; a list with no number is its rows by date', () => {
  const old = slot(null, node('webtoon', 'en', '9', 'Teaser', '2019-01-01T00:00:00.000Z'))
  const older = slot(null, node('webtoon', 'en', '8', 'Notice', '2018-01-01T00:00:00.000Z'))
  const undated = slot(null, node('webtoon', 'en', '7', 'Undated', '', { releaseDate: null }))
  expect(labels(chapterRows([undated, older, ...OMNISCIENT, old], 'en')).slice(-4)).toEqual([0, 'Teaser', 'Notice', 'Undated'])
  expect(labels(chapterRows([older, undated, old], 'en'))).toEqual(['Teaser', 'Notice', 'Undated'])
})

test('the editions of one chapter, joined by number, are one row: the viewer\'s language first, then the others', () => {
  const [newest] = chapterRows(OMNISCIENT, 'en-US')
  expect(newest!.platforms.map(({ language, own }) => [language, own])).toEqual([['en', true], ['fr', false]])
  expect(newest!.title).toBe('(S2) Ep. 313 - Chapter 51, Colossal Story (2)')
  expect(newest!.date, 'its date, the first platform\'s').toBe('2026-11-29T12:00:37.000Z')
  const [french] = chapterRows(OMNISCIENT, 'fr')
  expect(french!.platforms.map(({ language, own }) => [language, own])).toEqual([['fr', true], ['en', false]])
  expect(french!.title, 'in the viewer\'s language when a platform has it').toBe('Ep.313')
  expect(french!.pictures, 'the pictures in the same order').toEqual(['https://pictures.example/webtoon/fr/315.png', 'https://pictures.example/webtoon/en/315.png'])
})

test('a row opens the viewer\'s language\'s platform when one has it, else the first, whatever it costs', () => {
  // Chainsaw Man's chapter 232 rented on Shonen Jump+, beside a free reader in English
  const chapter = slot(232,
    node('jumpplus', 'ja', '232', '第232話 ありがとうチェンソーマン', '2026-03-24T15:00:00Z', { access: 'PAID' }),
    node('webtoon', 'en', '232', 'Chapter 232', '2026-03-25T00:00:00Z'),
  )
  expect(chapterRows([chapter], 'ja')[0]!.platforms.map(platform => platform.origin)).toEqual(['jumpplus', 'webtoon'])
  expect(chapterRows([chapter], 'en')[0]!.platforms.map(platform => platform.origin)).toEqual(['webtoon', 'jumpplus'])
  expect(chapterRows([chapter], 'de')[0]!.platforms[0]!.url, 'in no platform\'s language: free first').toBe('https://webtoon.example/en/232')
})

test('within one language, free before an account before paid, else the engine\'s order', () => {
  const chapter = slot(4,
    node('jumpplus', 'ja', 'a', 'paid', '2019-05-05T15:00:00Z', { access: 'PAID' }),
    node('comicdays', 'ja', 'b', 'account', '2019-05-05T15:00:00Z', { access: 'ACCOUNT' }),
    node('tonarinoyj', 'ja', 'c', 'free', '2019-05-05T15:00:00Z', { access: 'NONE' }),
    node('magcomi', 'ja', 'd', 'free too', '2019-05-05T15:00:00Z', { access: null }),
  )
  expect(chapterRows([chapter], 'ja')[0]!.platforms.map(platform => platform.origin)).toEqual(['tonarinoyj', 'magcomi', 'comicdays', 'jumpplus'])
})

test('a slot with no number is a special, and a handle of another relation or with no address lists no platform', () => {
  const special = slot(null, node('sundaywebry', 'ja', '1', 'おまけ', '2026-01-01T00:00:00Z'))
  const [row] = chapterRows([special], 'ja')
  expect(row!.number).toBeUndefined()
  expect(row!.title).toBe('おまけ')
  const partOf = { ...slot(5, node('jumpplus', 'ja', '5', 'five', '2019-05-05T15:00:00Z')), handles: [{ relation: 'PART_OF', node: node('jumpplus', 'ja', '5', 'five', '') }] }
  const noAddress = slot(6, node('jumpplus', 'ja', '6', 'six', '2019-05-05T15:00:00Z', { url: null }))
  expect(chapterRows([partOf, noAddress], 'ja')).toEqual([])
})

test('the rows at or under the progress are read, a special under the newest of them too', () => {
  const read = (progress?: number) => chapterRows(OMNISCIENT, 'en', progress).map(row => [row.number ?? row.title, row.read])
  expect(read(311)).toEqual([[313, false], [312, false], ['Season 1 Afterword', false], [311, true], [1, true], [0, true]])
  expect(read(312)).toEqual([[313, false], [312, true], ['Season 1 Afterword', true], [311, true], [1, true], [0, true]])
  expect(read(0).every(([, isRead]) => !isRead), 'nothing read').toBe(true)
  expect(read().every(([, isRead]) => !isRead), 'no progress tracked').toBe(true)
  expect(read(2), 'a progress between two listed chapters reads from the one under it').toEqual([[313, false], [312, false], ['Season 1 Afterword', false], [311, false], [1, true], [0, true]])
})

test('newestFirst keeps every row once, specials included', () => {
  const rows = chapterRows(OMNISCIENT, 'en')
  expect(newestFirst([...rows].reverse()).map(row => row.key)).toEqual(rows.map(row => row.key))
})

test('a number typed finds its chapter, or the newest under it, else the oldest row', () => {
  const rows = chapterRows(OMNISCIENT, 'en')
  const shown = (number: number) => labels([rows[chapterAt(rows, number)]!])[0]
  expect(shown(312)).toBe(312)
  expect(shown(100), 'a number the list skips').toBe(1)
  expect(shown(9999)).toBe(313)
  expect(shown(-1), 'under every chapter').toBe(0)
})
