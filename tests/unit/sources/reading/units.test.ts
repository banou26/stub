// The number a reading platform's unit shows, read off titles recorded signed out on 2026-12-08: Shonen Jump+, Comic
// Days, Tonari no Young Jump and Sunday Webry lists, and WEBTOON's English and French Omniscient Reader and Tower of God;
// on 2026-12-10 WEBTOON's German, Spanish, Indonesian, Thai and Traditional Chinese Omniscient Reader; and on 2026-12-11
// Tapas's Solo Leveling and Villains Are Destined to Die, and Naver's Omniscient Reader, The Greatest Estate Developer
// and True Beauty.
import { readFileSync } from 'node:fs'
import { expect, test } from 'vite-plus/test'

import { idsOf, makeReadingMedia, makeUnit, numberUnits, unitNumberOf } from '../../../../src/sources/reading/units'

test('each recorded title shape gives the number it shows', () => {
  const read = (titles: string[]) => titles.map(unitNumberOf)
  // Shonen Jump+, Chainsaw Man's two parts: a 9.12 in a chapter's name is not its number
  expect(read(['第1話 犬とチェンソー', '第75話 9.12', '第98話 鳥と戦争', '第232話 ありがとうチェンソーマン'])).toEqual([1, 75, 98, 232])
  // Comic Days: kanji numerals in brackets, a chapter in parts, full-width digits and the final chapter
  expect(read(['第十五話', '【第十六話(1)】', '【第六十二話(3)】', '第１３８話　長い夢', '最終話　あの丘の木に向かって'])).toEqual([15, 16, 62, 138, undefined])
  // Tonari no Young Jump, One Punch-Man, and its New Year illustration
  expect(read(['[第290話] ワンパンマン ', '[年賀イラスト] ワンパンマン'])).toEqual([290, undefined])
  // Sunday Webry: a chapter in halves, and a bonus
  expect(read(['第10話 期待 (前編)', 'おまけ'])).toEqual([10, undefined])
  // WEBTOON English: the prologue is 0, a season's afterword is a special, a bonus beside a number is not
  expect(read([
    'Episode 0 - Prologue', ' Episode 150', 'Episode 311 (Season 1 Finale)', 'Season 1 Afterword',
    '(S2) Ep. 313 - Chapter 51, Colossal Story (2)', '[Season 1] Ep. 0', '[Season 3] Ep. 55 + Bonus',
  ])).toEqual([0, 150, 311, undefined, 313, 0, 55])
  // WEBTOON French
  expect(read(['Prologue', 'Ep.313', 'Fin de la saison 1 - Épisode spécial'])).toEqual([undefined, 313, undefined])
  // WEBTOON German and Spanish
  expect(read(['Ep.0', 'Ep.308', 'EP 0 - Prólogo', 'EP 313', 'Epílogo de T1'])).toEqual([0, 308, 0, 313, undefined])
  // WEBTOON Indonesian, Thai and Traditional Chinese: the leading count is the chapter, the `Ep.` after it the story's
  // arc; a count with no dot, one after a space, and Thai's season afterword, which shows 311.5
  expect(read([
    '000. PROLOG', '003. Ep.01 Layanan Berbayar Dimulai (2)', "312. Ep. 51 'Dongeng Raksasa' (1)", 'Penutup Season 1',
    '001. Prologue: สามวิธีเอาตัวรอดจากหายนะโลก', '313 Ep.51 มหาเรื่องเล่า (2) ', '311.5 บทส่งท้าย ซีซัน 1',
    '000. 序幕', ' 011. Ep.02 主角 (5)', '311. Ep.50 讀者的傳說(13)(第一季完結)', '第一季後記',
  ])).toEqual([0, 3, 312, undefined, 1, 313, undefined, 0, 11, 311, undefined])
  // Tapas: Solo Leveling's episodes and its specials, which name a number of their own, and Villains Are Destined to
  // Die's leading count after its prologue
  expect(read([
    'Episode 0', 'Episode 19', 'Special Episode 2', 'Special Episode 21 (Series Finale)',
    'Prologue', '1. Normal Mode Cleared!', '197. You’re My Little Sister Too!', '214. The Ending',
  ])).toEqual([0, 19, undefined, undefined, undefined, 1, 197, 214])
  // Naver: Omniscient Reader's leading count, its season's last chapter and its afterword; The Greatest Estate
  // Developer's count before 화, its chapter named the last before its last ones, and its afterword; True Beauty's side
  // story, 외전, which counts on its own
  expect(read([
    '000. 프롤로그', '001. Prologue 멸망한 세계에서 살아남는 세 가지 방법', '311. Ep.50 독자의 설화 (13) (시즌1 마지막화)', '시즌1 후기 만화',
    '319. Ep.53 구원의 마왕 (1)', '1화', '210화 - 최종화', '222화 - 하비엘과 로이드下 - 완', '후기', '외전-20화[희연ep]',
  ])).toEqual([0, 1, 311, undefined, 319, 1, 210, 222, undefined, undefined])
})

// Tapas's Solo Leveling, read in its two windows: its first twenty episodes, then its newest twenty rows, every one a
// special numbered past the episodes before it
test('a special naming a number past the list\'s chapters is still a special', () => {
  const titles = [...Array.from({ length: 20 }, (_, number) => `Episode ${number}`), ...Array.from({ length: 20 }, (_, index) => `Special Episode ${index + 2}`)]
  const numbers = numberUnits(titles.map(title => ({ title }))).map(number => number.unitNumber)
  expect(numbers.slice(0, 20)).toEqual(Array.from({ length: 20 }, (_, number) => number))
  expect(numbers.slice(20)).toEqual(Array.from({ length: 20 }, () => undefined))
})

test('kanji numerals past ten, and a decimal chapter', () => {
  expect(['第十話', '第二十七話', '第百話', '第百十五話', '第二百三十二話', '第千二話'].map(unitNumberOf)).toEqual([10, 27, 100, 115, 232, 1002])
  // hand-made: no recorded list shows a decimal
  expect(unitNumberOf('第115.5話 前夜')).toBe(115.5)
  expect(unitNumberOf('Ep. 10.5 - Interlude')).toBe(10.5)
  expect(unitNumberOf('10.5화')).toBe(10.5)
})

// hand-made: 예고 alone, a notice, is a word a chapter's own title may hold, where 예고편 is the trailer
test('a Korean chapter whose title speaks of a notice keeps its number', () => {
  expect(unitNumberOf('23화 - 예고된 결말')).toBe(23)
  expect(unitNumberOf('예고편')).toBeUndefined()
})

// hand-made: no recorded special shows a number beside its word
test('a special\'s word wins over a number beside it', () => {
  expect(unitNumberOf('Episode 12 Afterword')).toBeUndefined()
  expect(unitNumberOf('第3話おまけ')).toBeUndefined()
})

test('once per list: a chapter\'s later parts and a re-post are specials, and only they', () => {
  const numbers = numberUnits([
    '【第十六話(1)】', '【第十六話(2)】', '【第十六話(3)】', '【第十七話(1)】', '第10話 期待 (前編)', '第10話 期待 (後編)', 'おまけ', '第18話',
  ].map(title => ({ title })))
  expect(numbers.map(number => number.unitNumber)).toEqual([16, undefined, undefined, 17, undefined, undefined, undefined, 18])
  expect(numbers.some(number => number.unitSequence)).toBe(false)
})

// WEBTOON French Omniscient Reader: its first row, `Prologue`, shows no number, where every other edition's shows 0
test('a list\'s first row showing no number, just before its 1, is chapter 0', () => {
  const numbers = (titles: string[]) => numberUnits(titles.map(title => ({ title }))).map(number => number.unitNumber)
  expect(numbers(['Prologue', 'Ep.1', 'Ep.2', 'Fin de la saison 1 - Épisode spécial', 'Ep.312'])).toEqual([0, 1, 2, undefined, 312])
  expect(numbers(['Prologue', 'Ep.2', 'Ep.3']), 'the control: not before a 1').toEqual([undefined, 2, 3])
  expect(numbers(['Ep.1', 'Prologue', 'Ep.2']), 'the control: not the first row').toEqual([1, undefined, 2])
  expect(numbers(['Teaser', 'Episode 0', 'Episode 1']), 'the control: a list with its own 0').toEqual([undefined, 0, 1])
})

// Naver's Tower of God, its first window as recorded (tests/fixtures/naver/list-183559-asc.json): a trailer, 예고편, before
// its 1화
test('a special is never chapter 0, even as a list\'s first row just before its 1', () => {
  const { articleList } = JSON.parse(readFileSync(new URL('../../../fixtures/naver/list-183559-asc.json', import.meta.url), 'utf-8')) as { articleList: { no: number, subtitle: string }[] }
  expect(numberUnits(articleList.map(row => ({ title: row.subtitle, sequence: row.no }))).map(number => number.unitNumber)).toEqual([undefined, 1, 2, 19])
  expect(articleList[0]!.subtitle, 'the control: the trailer first').toBe('예고편')
})

// Tower of God on WEBTOON English: season 2 starts again at Ep. 0, on the list's 80th row of 652
test('a list whose shown numbers restart is numbered by the platform\'s own count, every row of it', () => {
  const rows = [[1, '[Season 1] Ep. 0'], [2, '[Season 1] Ep. 1 - 1F.Headon\'s Floor'], [79, '[Season 1] Ep. 78'], [80, '[Season 2] Ep. 0'], [81, '[Season 2] Ep. 1']] as const
  expect(numberUnits(rows.map(([sequence, title]) => ({ title, sequence })))).toEqual(rows.map(([sequence]) => ({ unitNumber: sequence, unitSequence: true })))
  expect(numberUnits(rows.map(([, title]) => ({ title }))), 'a platform that keeps no count of its own').toEqual(rows.map(() => ({})))
  expect(numberUnits(rows.slice(0, 3).map(([sequence, title]) => ({ title, sequence }))).map(number => number.unitNumber), 'the control: before the restart').toEqual([0, 1, 78])
  // Tower of God's season 3 starts again at Ep. 1, with no Ep. 0 before it
  const fromOne = [[1, 'Ep. 1'], [2, 'Ep. 2'], [3, '[Season 2] Ep. 1'], [4, '[Season 2] Ep. 2']] as const
  expect(numberUnits(fromOne.map(([sequence, title]) => ({ title, sequence })))).toEqual(fromOne.map(([sequence]) => ({ unitNumber: sequence, unitSequence: true })))
})

test('a unit is a chapter row with no episode number, and a reading media has no titles, covers or count', () => {
  const unit = makeUnit({ origin: 'webtoon', id: 'en.2154-1', mediaUri: 'webtoon:en.2154', unit: 'CHAPTER', unitNumber: 0, access: 'NONE', language: 'en' })
  expect(unit).toMatchObject({ uri: 'webtoon:en.2154-1', unit: 'CHAPTER', unitNumber: 0, access: 'NONE', language: 'en' })
  expect(unit.episodeNumber).toBeUndefined()
  // @ts-expect-error a unit cannot carry an episode number
  makeUnit({ origin: 'webtoon', id: 'en.2154-2', mediaUri: 'webtoon:en.2154', unit: 'CHAPTER', episodeNumber: 1 })

  const media = makeReadingMedia({ origin: 'webtoon', id: 'en.2154', episodes: [unit] })
  expect(media).toMatchObject({ uri: 'webtoon:en.2154', scope: 'RUN', titles: [], covers: [], episodes: [unit] })
  expect(media.episodeCount).toBeUndefined()
})

test('every id of one origin an address names, and none of another', () => {
  expect(idsOf('ag:(anilist:105778,jumpplus:ja.e3270375685341574016,mal:116778,jumpplus:ja.e10834108156650024834)', 'jumpplus'))
    .toEqual(['ja.e10834108156650024834', 'ja.e3270375685341574016'])
  expect(idsOf('webtoon:en.2154', 'webtoon')).toEqual(['en.2154'])
  expect(idsOf('ag:(anilist:105778)', 'jumpplus')).toEqual([])
})
