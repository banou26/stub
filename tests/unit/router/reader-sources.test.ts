import { expect, test } from 'vite-plus/test'
import { chapterRows, editionOf, type ChapterPlatform, type UnitNode, type UnitSlot } from '../../../src/router/home/units'
import { resolveBook } from '../../../src/router/read/resolve'

// Two English editions of one book. Their platforms use different ids for the same printed number.
const chapter = (origin: string, language: string, number: number, access = 'NONE') => {
  const id = number + (origin === 'webtoon' ? 2 : 2000)
  return { origin, language, access, uri: `${origin}:${language}.book-${id}`, url: `https://${origin}.example/${language}/${id}` }
}
const tapas = (number: number, access?: string) => chapter('tapas', 'en', number, access)
const webtoon = (number: number, access?: string) => chapter('webtoon', 'en', number, access)
const french = (number: number) => chapter('webtoon', 'fr', number)
const slot = (number: number, ...sources: UnitNode[]): UnitSlot => ({
  unitNumber: number, handles: sources.map(node => ({ relation: 'SAME_AS', node })),
})
const rows = chapterRows([
  slot(7, french(7)),
  slot(6, tapas(6), webtoon(6)),
  slot(5, webtoon(5), french(5)),
  slot(4, tapas(4, 'PAID'), webtoon(4), french(4)),
  slot(3, tapas(3), webtoon(3), french(3)),
  slot(2, tapas(2), webtoon(2)),
  slot(1, tapas(1, 'ACCOUNT'), webtoon(1, 'PAID'), french(1)),
], ['en'])
const reads = (source: ChapterPlatform) => source.origin === 'tapas' || source.origin === 'webtoon'
const at = (source: ReturnType<typeof chapter>, refused: string[] = []) => editionOf(rows, source.uri, reads, new Set(refused))!

test('from Tapas a free English copy wins over a paid copy, and the reader stays there while it opens', () => {
  expect(at(tapas(3)).previous?.platform.uri).toBe(tapas(2).uri)
  expect(at(tapas(3)).next?.platform.uri).toBe(webtoon(4).uri)
  expect(at(webtoon(4)).previous?.platform.uri).toBe(webtoon(3).uri)
  expect(at(webtoon(5)).next?.platform.uri).toBe(webtoon(6).uri)
  expect(at(tapas(6)).previous?.platform.uri, 'only WEBTOON has five').toBe(webtoon(5).uri)
  expect(at(tapas(6)).next).toBeUndefined()
  expect(at(tapas(6)).others.map(item => item.platform.uri)).toEqual([french(7).uri])
})

test('on arrival prefer a free copy in this language, never a second login or another language', () => {
  expect(at(tapas(4)).preferred.uri).toBe(webtoon(4).uri)
  expect(at(webtoon(3)).preferred.uri).toBe(webtoon(3).uri)
  expect(at(tapas(1)).preferred.uri).toBe(tapas(1).uri)
  expect(at(webtoon(1)).preferred.uri).toBe(webtoon(1).uri)
  expect(at(tapas(1), [tapas(1).uri]).preferred.uri).toBe(tapas(1).uri)
  expect(at(tapas(4), [webtoon(4).uri]).preferred.uri).toBe(tapas(4).uri)
})

test('a source that refused this chapter is passed over for this visit, without a loop', () => {
  const denied = [webtoon(3).uri]
  expect(at(webtoon(3), denied).preferred.uri).toBe(tapas(3).uri)
  expect(at(webtoon(4), denied).previous?.platform.uri).toBe(tapas(3).uri)
  denied.push(tapas(3).uri)
  expect(at(tapas(3), denied).preferred.uri).toBe(tapas(3).uri)
  expect(at(webtoon(3), denied).preferred.uri).toBe(webtoon(3).uri)
  expect(at(webtoon(3)).preferred.uri, 'the next visit').toBe(webtoon(3).uri)
})

test('a disabled or unsupported site cannot replace the open one, appear on the menu or supply a place', () => {
  const available = editionOf(rows, tapas(4).uri, item => item.origin === 'tapas')!
  expect(available.preferred.uri).toBe(tapas(4).uri)
  expect(available.editions.map(item => item.uri)).toEqual([tapas(4).uri])
  expect(available.addresses).toEqual([tapas(4).uri])
  expect(available.others).toEqual([])
})

test('one menu item per language with the current one selected, and only that language shares a place', () => {
  const english = at(webtoon(3))
  expect(english.editions.map(item => item.uri)).toEqual([webtoon(3).uri, french(3).uri])
  expect(english.editions[0]).toBe(english.platform)
  expect(english.addresses).toEqual([tapas(3).uri, webtoon(3).uri])
  expect(at(french(3)).addresses).toEqual([french(3).uri])
  expect(at(french(4)).editions.map(item => item.uri)).toEqual([webtoon(4).uri, french(4).uri])
  expect(at(french(4)).others.map(item => item.platform.uri)).toEqual([webtoon(5).uri])
})

// Without either language we cannot tell whether a free copy is the translation being read.
const unlabelled = (node: UnitNode) => ({ ...node, language: null })
const unknown = chapterRows([
  slot(2, unlabelled(tapas(2, 'ACCOUNT')), unlabelled(webtoon(2))),
  slot(1, unlabelled(tapas(1))),
], ['en'])

test('a missing language keeps the row and the open chapter on their original site', () => {
  const current = editionOf(unknown, tapas(2).uri, reads)!
  expect(current.addresses).toEqual([tapas(2).uri])
  expect(current.preferred.uri).toBe(tapas(2).uri)
  expect(unknown[0]!.platforms.map(item => item.origin)).toEqual(['tapas', 'webtoon'])
})

test('Continue agrees with Next when neither platform specifies a language', () => {
  expect(editionOf(unknown, tapas(1).uri, reads)!.next?.platform.uri).toBe(tapas(2).uri)
  expect(resolveBook({
    rows: unknown, links: [], tracking: { summary: { progress: 1 }, answers: [] }, settled: true,
    kept: [[tapas(1).uri, 1000]], languages: ['en'], opens: reads, late: false,
  })).toEqual({ uri: tapas(2).uri, end: false })
})

test('Continue prefers the last platform read when both are free and takes the other when only it opens', () => {
  const from = (n: number, source: ReturnType<typeof chapter>) => resolveBook({
    rows, links: [], tracking: { summary: { progress: n }, answers: [] }, settled: true,
    kept: [[source.uri, 1000]], languages: ['en'], opens: reads, late: false,
  })?.uri
  expect(from(2, webtoon(2))).toBe(webtoon(3).uri)
  expect(from(3, tapas(3))).toBe(webtoon(4).uri)
  expect(from(5, webtoon(5))).toBe(webtoon(6).uri)
  expect(from(3, french(3))).toBe(french(4).uri)
})
