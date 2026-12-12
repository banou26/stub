import type { ListedChapter } from '../../../src/sources/reading/pages'
import type { ChapterRow } from '../../../src/router/home/units'

import { expect, test } from 'vite-plus/test'
import { chapterFromIndex, continueFromIndex, shareList } from '../../../src/router/read/naver-index'

const item = (no: number, number?: number): ListedChapter =>
  ({ uri: `naver:ko.747269-${no}`, title: `Chapter ${no}`, number, locked: false })
const row = (no: number, number: number): ChapterRow => ({
  key: String(number), number, pictures: [], read: false,
  platforms: [{ origin: 'naver', uri: item(no).uri, url: '', language: 'ko', own: true, access: 'NONE' }],
})
const rows = [row(316, 314), row(20, 19)]
const list = [item(20, 19), item(21, 20), item(22), item(23, 21), item(316, 314), { ...item(317, 315), locked: true }]

test('Continue opens the next chapter by printed number across a special, with no guess past the last one', () => {
  expect(continueFromIndex(rows, list, 19)).toBe(item(21).uri)
  expect(continueFromIndex(rows, list, 20)).toBe(item(23).uri)
  expect(continueFromIndex(rows, list, 21)).toBeUndefined()
  expect(continueFromIndex(rows, list, 314)).toBeUndefined()
  expect(continueFromIndex(rows, [], 19)).toBeUndefined()
})

test('a chapter between windows has its own title, number and Naver page, and a special still has no number', () => {
  const at = chapterFromIndex(rows, list, item(23).uri)
  expect(at?.row.number).toBe(21)
  expect(at?.platform).toEqual({
    origin: 'naver', language: 'ko', title: 'Chapter 23', uri: item(23).uri,
    url: 'https://comic.naver.com/webtoon/detail?titleId=747269&no=23', own: true, access: 'NONE',
  })
  expect(chapterFromIndex(rows, list, item(22).uri)?.row.number).toBeUndefined()
  expect(chapterFromIndex(rows, list, 'naver:ko.999999-23')).toBeUndefined()
  expect(chapterFromIndex(rows, list, 'webtoon:ko.747269-23')).toBeUndefined()
})

test('a restart found only on the full list leaves navigation intact but never moves the count', () => {
  const restart = [item(20, 20), item(21, 21), item(22, 22), item(316, 316)]
  expect(continueFromIndex(rows, restart, 20)).toBeUndefined()
  const middle = chapterFromIndex(rows, restart, item(21).uri)
  expect(middle?.platform.title).toBe('Chapter 21')
  expect(middle?.row.number).toBeUndefined()
  expect(continueFromIndex([], restart, 20)).toBeUndefined()
  expect(continueFromIndex([row(20, 20), row(316, 316)], restart, 20)).toBe(item(21).uri)
})

test('the chapters of a book keep one copy of the index, and keep changes to names, numbers, addresses and access', () => {
  const indexes = new Map<string, ListedChapter[]>()
  const first = shareList(indexes, list)
  expect(shareList(indexes, structuredClone(list))).toBe(first)
  for (const edit of [{ title: 'Corrected' }, { number: 23 }, { uri: 'naver:ko.747269-24' }, { locked: true }]) {
    const copy = structuredClone(list)
    Object.assign(copy[3]!, edit)
    expect(shareList(indexes, copy)).toBe(copy)
    expect(shareList(indexes, list)).toBe(first)
  }
  const longer = [...list, item(318, 316)]
  expect(shareList(indexes, longer)).toBe(longer)
  expect(indexes.size).toBe(1)
})
