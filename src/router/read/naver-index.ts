import type { ListedChapter } from '../../sources/reading/pages'
import type { ChapterPlatform, ChapterRow } from '../home/units'

import { chapterOf } from '../../sources/naver/address'
import { editionOf } from '../home/units'

// A season can restart numbering between the book's two windows. Only use the full list's
// numbers if its overlap with the book confirms that both counted the chapters the same way.
const agrees = (rows: readonly ChapterRow[], list: ListedChapter[]) => {
  const numbers = new Map(list.map(item => [item.uri, item.number]))
  let matched = false
  for (const row of rows) {
    if (row.number === undefined) continue
    for (const { uri } of row.platforms) {
      if (!uri || !numbers.has(uri)) continue
      if (numbers.get(uri) !== row.number) return false
      matched = true
    }
  }
  return matched
}

/** Continue across a gap in Naver's book list, by printed chapter number. */
export const continueFromIndex = (rows: readonly ChapterRow[], list: ListedChapter[], after: number) =>
  agrees(rows, list) ? list.find(item => !item.locked && item.number !== undefined && item.number > after && item.number <= after + 1)?.uri : undefined

/** A chapter named by Naver's page outside the two list windows. The panel keeps the book's rows. */
export const chapterFromIndex = (rows: readonly ChapterRow[], list: ListedChapter[], uri: string) => {
  const item = list.find(item => item.uri === uri)
  const chapter = item && uri.startsWith('naver:') && chapterOf(uri.slice('naver:'.length))
  if (!chapter || !item) return
  const platform: ChapterPlatform = {
    origin: 'naver', uri, title: item.title, url: chapter.address, language: chapter.language, own: true,
    access: item.locked ? 'PAID' : 'NONE',
  }
  const row: ChapterRow = {
    key: uri, number: agrees(rows, list) ? item.number : undefined, title: item.title,
    platforms: [platform], pictures: [], read: false,
  }
  return editionOf([row], uri, () => true)
}

/**
 * Each page can bring the whole book, hundreds of entries. Share an unchanged index between
 * the answers kept for Back, without putting a later correction into an earlier answer.
 */
export const shareList = (indexes: Map<string, ListedChapter[]>, list: ListedChapter[]) => {
  const key = list[0]?.uri
  if (!key) return list
  const held = indexes.get(key)
  if (held?.length === list.length && held.every(({ uri, number, title, locked }, at) => {
    const item = list[at]!
    return item.uri === uri && item.number === number && item.title === title && item.locked === locked
  })) return held
  indexes.set(key, list)
  return list
}
