// The chapter a book's own reader address opens (src/router/read/resolve.ts), on made rows in the shape the list's query
// answers: a webtoon on WEBTOON in English and French, and on Naver Webtoon in Korean ahead of them, each opened by
// stub's reader here, as the design has it once Naver Webtoon is.
import type { KeptPosition } from '../../../src/utils/watch-positions'

import { expect, test } from 'vite-plus/test'

import { chapterRows, type UnitNode, type UnitSlot } from '../../../src/router/home/units'
import { resolveBook, type Counted } from '../../../src/router/read/resolve'

const node = (origin: string, language: string, number: number): UnitNode =>
  ({ origin, language, uri: `${origin}:${language}.1-${number}`, url: `https://${origin}.example/${language}/${number}`, releaseDate: '2026-01-01T00:00:00Z', titles: [{ title: `Episode ${number}` }] })
const slot = (number: number, ...languages: [origin: string, language: string][]): UnitSlot =>
  ({ uri: `slot:${number}`, unitNumber: number, handles: languages.map(([origin, language]) => ({ relation: 'SAME_AS', node: node(origin, language, number) })) })
const EN: [string, string] = ['webtoon', 'en']
const FR: [string, string] = ['webtoon', 'fr']
const KO: [string, string] = ['naver', 'ko']
const uri = ([origin, language]: [string, string], number: number) => `${origin}:${language}.1-${number}`

// Korean ahead at 51 and 52, English to 50, French to 49
const BOOK = [slot(52, KO), slot(51, KO), slot(50, KO, EN), slot(49, KO, EN, FR), slot(1, KO, EN, FR)]
const rowsFor = (languages: string[], slots = BOOK) => chapterRows(slots, languages)

const answered = (progress: number | undefined, ...states: string[]): Counted =>
  ({ summary: progress === undefined ? null : { status: 'WATCHING', progress }, answers: states.map(state => ({ state })) })
const resolve = (given: Partial<Parameters<typeof resolveBook>[0]> = {}) =>
  resolveBook({ rows: rowsFor(['en']), settled: true, links: undefined, tracking: answered(undefined, 'NOT_LISTED'), kept: [], languages: ['en'], late: false, opens: () => true, ...given })

// the book's links as its details answer them, each to an edition of the made rows
const WEBTOON_EN = { url: 'https://www.webtoons.com/en/action/omniscient-reader/list?title_no=1' }
const WEBTOON_FR = { url: 'https://www.webtoons.com/fr/fantasy/omniscient-reader/list?title_no=1' }
const NAVER = { url: 'https://comic.naver.com/webtoon/list?titleId=1' }

test('a tracker still loading resolves nothing, whatever the summary says, nor rows not settled; once it answers at 50 it opens 51', () => {
  // Mutation: resolve on the summary alone, or on the trackers alone.
  expect(resolve({ tracking: answered(0, 'LOADING', 'NOT_LISTED') }), 'AniList still loading, the count 0 so far').toBeUndefined()
  expect(resolve({ tracking: undefined }), 'not answered for this book').toBeUndefined()
  expect(resolve({ settled: false, tracking: answered(50, 'LISTED') }), 'the rows still coming').toBeUndefined()
  expect(resolve({ rows: rowsFor(['ko']), languages: ['ko'], tracking: answered(50, 'LISTED', 'NOT_LISTED') }), 'settled at 50').toEqual({ uri: uri(KO, 51), end: false })
})

test('the control: every answer settled and none tracking the book, it opens the first chapter', () => {
  expect(resolve({ tracking: answered(undefined, 'NOT_LISTED', 'SIGNED_OUT') })).toEqual({ uri: uri(EN, 1), end: false })
  expect(resolve({ tracking: { summary: { status: 'COMPLETED', progress: 52 }, answers: [{ state: 'LISTED' }] } }), 'Reread, from the first too').toEqual({ uri: uri(EN, 1), end: false })
})

test('a place kept under the Korean address of row 51 opens Korean for a reader of English alone, and with none kept the English edition', () => {
  // Mutation: look for a kept place only in the viewer's languages.
  const rows = chapterRows([slot(51, KO, EN), slot(50, KO, EN)], ['en'])
  const tracking = answered(50, 'LISTED')
  expect(resolve({ rows, tracking, kept: [[uri(KO, 51), 400, 1000, 2]] })).toEqual({ uri: uri(KO, 51), end: false })
  expect(resolve({ rows, tracking }), 'the control: none kept').toEqual({ uri: uri(EN, 51), end: false })
  expect(resolve({ rows, tracking, kept: [[uri(EN, 51), 300, 1000, 1], [uri(KO, 51), 1]] }), 'the newest finished: none to land on').toEqual({ uri: uri(EN, 51), end: false })
})

test('caught up in English with Korean ahead, the count\'s English row opens at its end', () => {
  // Mutation: open the next row in any language, or the count's row at its top.
  expect(resolve({ tracking: answered(50, 'LISTED') })).toEqual({ uri: uri(EN, 50), end: true })
  expect(resolve({ tracking: answered(51, 'LISTED') }), 'past English\'s newest, its newest').toEqual({ uri: uri(EN, 50), end: true })
  expect(resolve({ rows: rowsFor(['fr', 'en']), languages: ['fr', 'en'], tracking: answered(49, 'LISTED') }), 'a reader of French first, in French').toEqual({ uri: uri(FR, 49), end: true })
})

test('the language of the place kept last on the count\'s own row is the one read on', () => {
  // Mutation: read the viewer's languages before the place kept.
  const tracking = answered(50, 'LISTED')
  expect(resolve({ tracking, kept: [[uri(EN, 49), 1], [uri(KO, 50), 2]] }), 'read in Korean last').toEqual({ uri: uri(KO, 51), end: false })
  expect(resolve({ tracking, kept: [[uri(KO, 50), 1], [uri(EN, 50), 2]] }), 'the control: in English last').toEqual({ uri: uri(EN, 50), end: true })
})

test('a book with no row in the viewer\'s languages and no place kept opens its first edition, Korean', () => {
  const rows = chapterRows([slot(2, KO), slot(1, KO)], ['en'])
  expect(resolve({ rows })).toEqual({ uri: uri(KO, 1), end: false })
  expect(resolve({ rows, tracking: answered(1, 'LISTED') })).toEqual({ uri: uri(KO, 2), end: false })
})

test('the row is named among those the reader opens, so a chapter on another platform alone, listed later, moves neither the first edition nor the place kept', () => {
  // Mutation: name the row among every platform's rows.
  const ZH: [string, string] = ['webtoon', 'zh']
  const DE: [string, string] = ['webtoon', 'de']
  const opens = (platform: { origin: string }) => platform.origin === 'webtoon'
  const slots = [slot(22, ZH), slot(15, FR, ZH), slot(1, FR, ZH)]
  const ja = { languages: ['ja'], opens }
  expect(resolve({ ...ja, rows: chapterRows(slots, ['ja']) }), 'no language of the viewer\'s: the first edition, French').toEqual({ uri: uri(FR, 1), end: false })
  expect(resolve({ ...ja, rows: chapterRows([...slots, slot(0, KO)], ['ja']) }), 'Naver Webtoon\'s chapter 0 in').toEqual({ uri: uri(FR, 1), end: false })
  const kept = { languages: ['fr'], opens, kept: [[uri(DE, 1), 400, 1000, 1]] as KeptPosition[] }
  const german = [slot(2, FR, DE), slot(1, FR, DE)]
  expect(resolve({ ...kept, rows: chapterRows(german, ['fr']) }), 'a place kept in German').toEqual({ uri: uri(DE, 1), end: false })
  expect(resolve({ ...kept, rows: chapterRows([...german, slot(0, KO)], ['fr']) }), 'a place kept in German, Naver Webtoon\'s chapter 0 in').toEqual({ uri: uri(DE, 1), end: false })
})

test('no row on a platform the reader opens: nothing to open, once the rows settled', () => {
  // Mutation: answer null before the rows settled.
  expect(resolve({ rows: [] })).toBeNull()
  expect(resolve({ opens: platform => platform.origin === 'jumpplus' }), 'only platforms it does not open').toBeNull()
  expect(resolve({ rows: [], settled: false, late: true }), 'late, the rows not settled').toBeUndefined()
})

test('past the wait, it opens with the count it has once that names a chapter, and waits on for rows that name none', () => {
  // Mutation: keep waiting past the deadline, or resolve with no row at all before the rows settle.
  const loading = answered(0, 'LOADING', 'NOT_LISTED')
  expect(resolve({ tracking: loading, late: true }), 'a tracker that never answers').toEqual({ uri: uri(EN, 1), end: false })
  expect(resolve({ tracking: undefined, late: true }), 'no tracking at all').toEqual({ uri: uri(EN, 1), end: false })
  expect(resolve({ tracking: loading, settled: false, late: true }), 'rows in, not settled').toEqual({ uri: uri(EN, 1), end: false })
  expect(resolve({ rows: [], tracking: loading, settled: false, late: true }), 'no row yet').toBeUndefined()
  expect(resolve({ rows: [], tracking: loading, settled: true, late: true }), 'no row, settled').toBeNull()
})

test('once the count is known, rows holding a chapter of every edition the book\'s links name open before they settle', () => {
  // Mutations: wait for the rows to settle whatever they hold; open on the rows before the count is known.
  const links = [NAVER, WEBTOON_EN, WEBTOON_FR, { url: 'https://mangaplus.shueisha.co.jp/titles/1' }]
  expect(resolve({ settled: false, links }), 'a link to no edition the reader shows, waited for by none').toEqual({ uri: uri(EN, 1), end: false })
  expect(resolve({ settled: false, links, tracking: answered(50, 'LISTED') }), 'caught up in English').toEqual({ uri: uri(EN, 50), end: true })
  expect(resolve({ settled: false, links, tracking: answered(0, 'LOADING', 'NOT_LISTED') }), 'AniList still loading').toBeUndefined()
  expect(resolve({ settled: false, links, tracking: undefined }), 'the count not answered').toBeUndefined()
})

test('rows with no chapter of an edition the book\'s links name wait for the rows to settle, or the deadline', () => {
  // Mutations: count the links as named before they are known; ask a chapter of one edition, not of each; match an
  // edition on its language alone, or its platform alone.
  const rows = rowsFor(['en'], [slot(2, KO, EN), slot(1, KO, EN)])
  expect(resolve({ rows, settled: false, links: [WEBTOON_EN, WEBTOON_FR] }), 'French still to come').toBeUndefined()
  expect(resolve({ rows, settled: false, links: [WEBTOON_FR, WEBTOON_EN] }), 'whichever comes first').toBeUndefined()
  expect(resolve({ rows, settled: false, links: undefined }), 'the links not known yet').toBeUndefined()
  expect(resolve({ rows: rowsFor(['en'], [slot(2, ['tapas', 'en']), slot(1, ['tapas', 'en'])]), settled: false, links: [WEBTOON_EN] }), 'English on another platform alone').toBeUndefined()
  expect(resolve({ rows, settled: false, links: [WEBTOON_EN] }), 'the control: English alone linked').toEqual({ uri: uri(EN, 1), end: false })
  expect(resolve({ rows, settled: true, links: [WEBTOON_EN, WEBTOON_FR] }), 'settled with no French chapter').toEqual({ uri: uri(EN, 1), end: false })
  expect(resolve({ rows, settled: false, links: [WEBTOON_EN, WEBTOON_FR], late: true }), 'late').toEqual({ uri: uri(EN, 1), end: false })
})

test('Naver Webtoon\'s rows answering first never open Korean for a reader of English while WEBTOON\'s are still to come', () => {
  // Mutation: open on any row once the count is known.
  const links = [NAVER, WEBTOON_EN]
  const korean = rowsFor(['en'], [slot(2, KO), slot(1, KO)])
  expect(resolve({ rows: korean, settled: false, links }), 'Naver Webtoon alone so far').toBeUndefined()
  expect(resolve({ rows: korean, settled: false, links, tracking: answered(1, 'LISTED') }), 'nor Continue').toBeUndefined()
  const both = rowsFor(['en'], [slot(2, KO, EN), slot(1, KO, EN)])
  expect(resolve({ rows: both, settled: false, links }), 'then WEBTOON\'s').toEqual({ uri: uri(EN, 1), end: false })
  expect(resolve({ rows: korean, settled: true, links }), 'the control: settled with Korean alone, its first edition').toEqual({ uri: uri(KO, 1), end: false })
})

test('Continue inside a gap in the Korean list asks for the newest free chapter index, keeping the old fallback', () => {
  const rows = rowsFor(['ko'], [slot(52, KO), slot(51, KO), slot(50, KO), slot(20, KO), slot(1, KO)])
  rows[0]!.platforms[0]!.access = 'PAID'
  const tracked = (number: number) => resolve({ rows, languages: ['ko-KR'], tracking: answered(number, 'LISTED') })
  expect(tracked(19), 'the first window').toEqual({ uri: uri(KO, 20), end: false })
  expect(tracked(20), 'the first gap').toEqual({ uri: uri(KO, 20), end: true, lookup: { uri: uri(KO, 51), after: 20 } })
  expect(tracked(37), 'the middle').toEqual({ uri: uri(KO, 20), end: true, lookup: { uri: uri(KO, 51), after: 37 } })
  expect(tracked(49), 'the newer window').toEqual({ uri: uri(KO, 50), end: false })
  expect(tracked(52), 'caught up').toEqual({ uri: uri(KO, 52), end: true })
  expect(resolve({ rows, languages: ['es'], tracking: answered(37, 'LISTED') }), 'no Korean requested').toEqual({ uri: uri(KO, 20), end: true })
  expect(resolve({ rows, languages: ['ko'], tracking: answered(37, 'LISTED'), opens: () => false }), 'turned off').toBeNull()
})
