import { describe, expect, test } from 'vite-plus/test'

import { CHAPTERS, EITHER, EPISODES, ROW_COUNT, TERMS, VOLUMES, countingOf } from '../../../src/tracking/terms'
import { catalogues } from '../../languages'

const words = (counts: readonly { word?: { defaultMessage?: unknown } }[]) => counts.map(count => count.word?.defaultMessage)

describe('what a tracking row counts', () => {
  test('a video its episodes, in the row and in every card, a film with its Watched toggle', () => {
    expect(countingOf(undefined)).toEqual({ terms: TERMS.VIDEO, row: EPISODES, card: [EPISODES], single: false })
    expect(countingOf(undefined, true).single).toBe(true)
    expect(TERMS.VIDEO.single.defaultMessage).toBe('Watched')
  })

  // the owner's answer of 2026-12-07 picked the row of one count; which count is one table entry
  test('a manga, a webtoon and a one-shot their chapters in the row, a light novel its volumes', () => {
    expect(Object.fromEntries(Object.entries(ROW_COUNT).map(([type, count]) => [type, count.field]))).toEqual({ MANGA: 'progress', ONE_SHOT: 'progress', NOVEL: 'progressVolumes' })
    expect(['MANGA', 'ONE_SHOT', 'NOVEL'].map(type => countingOf({ type, volumeCount: 3 }).row)).toEqual([CHAPTERS, CHAPTERS, VOLUMES])
    expect(countingOf({ type: 'MANGA' }).terms, 'a reader\'s words').toBe(TERMS.BOOK)
    expect(countingOf({ type: null }).row.reserve).toBe(CHAPTERS.word)
    expect(countingOf({ type: 'NOVEL' }).row.reserve).toBeUndefined()
    expect(words([countingOf({ type: null }).row]), 'no word before its details tell its format').toEqual([undefined])
  })

  test('each card edits a book\'s chapters, then its volumes where it counts some', () => {
    expect(words(countingOf({ type: 'MANGA', volumeCount: 24 }).card)).toEqual(['Chapters', 'Volumes'])
    expect(words(countingOf({ type: 'MANGA', volumeCount: null }).card), 'a webtoon still publishing').toEqual(['Chapters'])
    expect(words(countingOf({ type: 'MANGA', volumeCount: 0 }).card)).toEqual(['Chapters'])
    expect(words(countingOf({ type: 'NOVEL', volumeCount: null }).card), 'the count its row carries').toEqual(['Chapters', 'Volumes'])
  })

  test('a one-shot is read in one part, with a Read toggle in place of its counts, and nothing else is', () => {
    expect(countingOf({ type: 'ONE_SHOT', volumeCount: 1 }).single).toBe(true)
    expect(['MANGA', 'NOVEL'].map(type => countingOf({ type, volumeCount: 1 }).single)).toEqual([false, false])
    expect(TERMS.BOOK.single.defaultMessage).toBe('Read')
  })

  // Russian reads a finished book Прочитано and a finished show Просмотрено, Japanese drops a book 読書中止
  test('a book reads its statuses as a reader\'s, each a message of its own but Paused, which every language shares', () => {
    const named = (terms: typeof TERMS.BOOK) => Object.values(terms.statuses).map(status => status.defaultMessage)
    expect(named(TERMS.BOOK)).toEqual(['Reading', 'Rereading', 'Plan to read', 'Completed', 'Paused', 'Dropped'])
    expect(named(TERMS.VIDEO)).toEqual(['Watching', 'Rewatching', 'Plan to watch', 'Completed', 'Paused', 'Dropped'])
    expect(Object.keys(TERMS.BOOK.statuses)).toEqual(Object.keys(TERMS.VIDEO.statuses))
    const shared = Object.entries(TERMS.BOOK.statuses).filter(([status, words]) => words.id === TERMS.VIDEO.statuses[status]?.id)
    expect(shared.map(([status]) => status)).toEqual(['PAUSED'])
  })

  // My list B of the owner's answer of 2026-12-07: under All, In progress and Planned, and the rest in words fitting both
  test('a list of shows and books names its tabs in words fitting either, a message of their own but Paused', () => {
    expect(Object.values(EITHER).map(words => words.defaultMessage)).toEqual(['In progress', 'Planned', 'Completed', 'Paused', 'Dropped'])
    const own = Object.entries(EITHER).filter(([status, words]) => words.id !== TERMS.VIDEO.statuses[status]!.id && words.id !== TERMS.BOOK.statuses[status]!.id)
    expect(own.map(([status]) => status)).toEqual(['WATCHING', 'PLANNING', 'COMPLETED', 'DROPPED'])
    // where a language words a finished show apart from a finished book, its Completed under All is neither
    const apart = Object.entries(catalogues()).filter(([, words]) => words[TERMS.VIDEO.statuses.COMPLETED!.id!] !== words[TERMS.BOOK.statuses.COMPLETED!.id!])
    expect(apart.map(([language]) => language).sort()).toEqual(['ja', 'pl', 'ru', 'th', 'uk', 'vi', 'zh-Hans', 'zh-Hant'])
    for (const [language, words] of apart) {
      expect([TERMS.VIDEO, TERMS.BOOK].map(terms => words[terms.statuses.COMPLETED!.id!]), language).not.toContain(words[EITHER.COMPLETED!.id!])
    }
  })
})
