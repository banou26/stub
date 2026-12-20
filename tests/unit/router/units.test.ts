// A book's chapter list as its page draws it, and the chapter its Read button opens, on slots in the shape the list's
// query answers: Omniscient Reader on WEBTOON in English and French (tests/fixtures/webtoon), Chainsaw Man on Shonen
// Jump+ (tests/fixtures/gigaviewer), Solo Leveling and Villains Are Destined to Die on Tapas (tests/fixtures/tapas), and
// Omniscient Reader on Naver Webtoon in Korean (tests/fixtures/naver).
import { readFileSync } from 'node:fs'
import { expect, test } from 'vite-plus/test'

import { chapterAt, chapterRows, editionOf, newestFirst, onceEach, type ChapterPlatform, type ChapterRow, type UnitNode, type UnitSlot } from '../../../src/router/home/units'
import { readTarget } from '../../../src/router/title/facts'
import { sources as gigaviewer } from '../../../src/sources/gigaviewer/extractor'
import { resolvers as naver } from '../../../src/sources/naver/extractor'
import { resolvers as tapas } from '../../../src/sources/tapas/extractor'
import { READING_SITES } from '../../../src/sources/reading/sites'
import { resolvers as webtoon } from '../../../src/sources/webtoon/extractor'

const node = (origin: string, language: string, id: string, title: string, releaseDate: string, fields: Partial<UnitNode> = {}): UnitNode => ({
  origin, language, url: `https://${origin}.example/${language}/${id}`, releaseDate, titles: [{ title }],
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

test('added readers join by chapter number and keep specials separate without supplying a publisher URL', () => {
  const reader = { pluginUri: 'npm:read', bookUri: 'ag:(anilist:10)', name: 'Spec Reader', origin: 'spec' }
  const rows = chapterRows([slot(0, node('webtoon', 'fr', 'zero', 'Zéro', '2024-02-12'))], ['en-US'], 1, [
    { reader, chapters: [
      { uri: 'spec:0', number: 0, language: 'en', title: 'Zero' },
      { uri: 'spec:bonus1', title: 'Bonus' }, { uri: 'spec:bonus2', title: 'Bonus' },
      { uri: 'spec:4', number: 4, access: 'paid' }, { uri: 'spec:1.5', number: 1.5, language: 'en', access: 'account' },
    ] },
  ])
  expect(labels(rows)).toEqual([4, 1.5, 0, 'Bonus', 'Bonus'])
  expect(rows.map(row => row.key)).toEqual(['spec:4', 'spec:1.5', 'slot:0', 'spec:bonus1', 'spec:bonus2'])
  expect(rows[0]!.platforms[0]!.access).toBe('PAID')
  expect(rows[1]!.platforms[0]!.access).toBe('ACCOUNT')
  expect(rows[2]!.platforms.map(platform => platform.origin)).toEqual(['spec', 'webtoon'])
  expect(rows[2]!.platforms[0]!.url).toBeUndefined()
  expect(rows[2]!.platforms[0]!.reader).toBe(reader)
  expect(readTarget(rows, { progress: 1 }).chapter?.key).toBe('spec:1.5')
})

test('a publisher sequence and a source with the same displayed chapter number stay separate', () => {
  const reader = { pluginUri: 'npm:read', bookUri: 'ag:(anilist:10)', name: 'Spec Reader', origin: 'spec' }
  const sequence = { ...slot(1, node('naver', 'ko', 'first', 'A', '2024-02-12')), unitSequence: true }
  const rows = chapterRows([sequence], ['en-US'], 0, [{ reader, chapters: [{ uri: 'spec:1', number: 1, language: 'en' }] }])
  expect(rows.map(row => row.platforms.map(platform => platform.origin))).toEqual([['naver'], ['spec']])
})

test('newest first, a special just above the newest chapter dated on or before it', () => {
  expect(labels(chapterRows(OMNISCIENT, ['en']))).toEqual([313, 312, 'Season 1 Afterword', 311, 1, 0])
})

test('a special dated before every chapter, or not dated, goes last, the newest of them first; a list with no number is its rows by date', () => {
  const old = slot(null, node('webtoon', 'en', '9', 'Teaser', '2019-01-01T00:00:00.000Z'))
  const older = slot(null, node('webtoon', 'en', '8', 'Notice', '2018-01-01T00:00:00.000Z'))
  const undated = slot(null, node('webtoon', 'en', '7', 'Undated', '', { releaseDate: null }))
  expect(labels(chapterRows([undated, older, ...OMNISCIENT, old], ['en'])).slice(-4)).toEqual([0, 'Teaser', 'Notice', 'Undated'])
  expect(labels(chapterRows([older, undated, old], ['en']))).toEqual(['Teaser', 'Notice', 'Undated'])
})

test('the editions of one chapter, joined by number, are one row: the viewer\'s language first, then the others', () => {
  const [newest] = chapterRows(OMNISCIENT, ['en-US'])
  expect(newest!.platforms.map(({ language, own }) => [language, own])).toEqual([['en', true], ['fr', false]])
  expect(newest!.title).toBe('(S2) Ep. 313 - Chapter 51, Colossal Story (2)')
  expect(newest!.date, 'its date, the first platform\'s').toBe('2026-11-29T12:00:37.000Z')
  const [french] = chapterRows(OMNISCIENT, ['fr'])
  expect(french!.platforms.map(({ language, own }) => [language, own])).toEqual([['fr', true], ['en', false]])
  expect(french!.title, 'in the viewer\'s language when a platform has it').toBe('Ep.313')
  expect(french!.pictures, 'the pictures in the same order').toEqual(['https://pictures.example/webtoon/fr/315.png', 'https://pictures.example/webtoon/en/315.png'])
})

test('a row opens an edition in the viewer\'s languages when one has it, else English', () => {
  // Chainsaw Man's chapter 232 on Shonen Jump+, beside a reader in English
  const chapter = slot(232,
    node('jumpplus', 'ja', '232', '第232話 ありがとうチェンソーマン', '2026-03-24T15:00:00Z'),
    node('webtoon', 'en', '232', 'Chapter 232', '2026-03-25T00:00:00Z'),
  )
  expect(chapterRows([chapter], ['ja'])[0]!.platforms.map(platform => platform.origin)).toEqual(['jumpplus', 'webtoon'])
  expect(chapterRows([chapter], ['en'])[0]!.platforms.map(platform => platform.origin)).toEqual(['webtoon', 'jumpplus'])
  expect(chapterRows([chapter], ['de'])[0]!.platforms[0]!.url, 'in no platform\'s language: English').toBe('https://webtoon.example/en/232')
})

test('a row\'s editions: the viewer\'s languages in their order, then English, then the others in the engine\'s order', () => {
  const chapter = slot(4,
    node('webtoon', 'de', '4', 'Ep.4', '2019-05-05T15:00:00Z'),
    node('jumpplus', 'ja', '4', '第4話', '2019-05-05T15:00:00Z'),
    node('webtoon', 'fr', '4', 'Ep.4', '2019-05-05T15:00:00Z'),
    node('webtoon', 'en', '4', 'Episode 4', '2019-05-05T15:00:00Z'),
    node('comicdays', 'ja', '4', '第四話', '2019-05-05T15:00:00Z'),
    node('webtoon', 'es', '4', 'EP 4', '2019-05-05T15:00:00Z'),
  )
  const order = (languages: string[]) => chapterRows([chapter], languages)[0]!.platforms.map(({ origin, language, own }) => `${origin} ${language}${own ? ' own' : ''}`)
  expect(order(['fr-CA', 'ja', 'fr'])).toEqual(['webtoon fr own', 'jumpplus ja own', 'comicdays ja own', 'webtoon en', 'webtoon de', 'webtoon es'])
  expect(order(['ko'])).toEqual(['webtoon en', 'webtoon de', 'jumpplus ja', 'webtoon fr', 'comicdays ja', 'webtoon es'])
  expect(order(['es', 'en-GB'])).toEqual(['webtoon es own', 'webtoon en own', 'webtoon de', 'jumpplus ja', 'webtoon fr', 'comicdays ja'])
  expect(chapterRows([chapter], ['ja'])[0]!.title, 'its title, the first edition\'s').toBe('第4話')
})

test('among the platforms of one language, the one anyone reads comes first, then an account\'s, then a paid one, in the editions\' order', () => {
  const chapter = slot(4,
    node('webtoon', 'de', '4', 'Ep.4', '2019-05-05T15:00:00Z', { access: 'PAID' }),
    node('jumpplus', 'ja', '4', '第4話', '2019-05-05T15:00:00Z', { access: 'PAID' }),
    node('webtoon', 'fr', '4', 'Ep.4', '2019-05-05T15:00:00Z', { access: 'NONE' }),
    node('webtoon', 'en', '4', 'Episode 4', '2019-05-05T15:00:00Z', { access: 'PAID' }),
    node('comicdays', 'ja', '4', '第四話', '2019-05-05T15:00:00Z', { access: 'ACCOUNT' }),
    node('sundaywebry', 'ja', '4', '第4話', '2019-05-05T15:00:00Z', { access: 'NONE' }),
    node('comicdays', 'en', '4', 'Episode 4', '2019-05-05T15:00:00Z', { access: 'NONE' }),
  )
  const order = (languages: string[]) => chapterRows([chapter], languages)[0]!.platforms.map(({ origin, language, access }) => `${origin} ${language} ${access}`)
  expect(order(['ja'])).toEqual(['sundaywebry ja NONE', 'comicdays ja ACCOUNT', 'jumpplus ja PAID', 'comicdays en NONE', 'webtoon en PAID', 'webtoon de PAID', 'webtoon fr NONE'])
  expect(order(['fr', 'ja']), 'a free edition in a later language stays after a paid one in an earlier one').toEqual([
    'webtoon fr NONE', 'sundaywebry ja NONE', 'comicdays ja ACCOUNT', 'jumpplus ja PAID', 'comicdays en NONE', 'webtoon en PAID', 'webtoon de PAID',
  ])
  expect(order(['ko']), 'in the languages the viewer does not read, each takes its own language\'s places').toEqual([
    'comicdays en NONE', 'webtoon en PAID', 'webtoon de PAID', 'sundaywebry ja NONE', 'webtoon fr NONE', 'comicdays ja ACCOUNT', 'jumpplus ja PAID',
  ])
  const [row] = chapterRows([chapter], ['ja'])
  expect([row!.title, row!.pictures[0]], 'its title and picture, the free one\'s').toEqual(['第4話', 'https://pictures.example/sundaywebry/ja/4.png'])
  expect(readTarget([row!], undefined).chapter!.platforms[0]!.url, 'Read opens it there too').toBe('https://sundaywebry.example/ja/4')
})

test('an access the list does not know, or none given, reads as one anyone reads, keeping the editions\' order', () => {
  const chapter = slot(4,
    node('jumpplus', 'ja', '4', '第4話', '2019-05-05T15:00:00Z', { access: 'PAID' }),
    node('comicdays', 'ja', '4', '第四話', '2019-05-05T15:00:00Z', { access: null }),
    node('sundaywebry', 'ja', '4', '第4話', '2019-05-05T15:00:00Z', { access: 'RENTED' }),
    node('magcomi', 'ja', '4', '第4話', '2019-05-05T15:00:00Z'),
    node('feelweb', 'ja', '4', '第4話', '2019-05-05T15:00:00Z', { access: 'NONE' }),
  )
  expect(chapterRows([chapter], ['ja'])[0]!.platforms.map(({ origin, access }) => `${origin} ${access}`)).toEqual([
    'comicdays NONE', 'sundaywebry NONE', 'magcomi NONE', 'feelweb NONE', 'jumpplus PAID',
  ])
})

test('a slot with no number is a special, and a handle of another relation or with no address lists no platform', () => {
  const special = slot(null, node('sundaywebry', 'ja', '1', 'おまけ', '2026-01-01T00:00:00Z'))
  const [row] = chapterRows([special], ['ja'])
  expect(row!.number).toBeUndefined()
  expect(row!.title).toBe('おまけ')
  const partOf = { ...slot(5, node('jumpplus', 'ja', '5', 'five', '2019-05-05T15:00:00Z')), handles: [{ relation: 'PART_OF', node: node('jumpplus', 'ja', '5', 'five', '') }] }
  const noAddress = slot(6, node('jumpplus', 'ja', '6', 'six', '2019-05-05T15:00:00Z', { url: null }))
  expect(chapterRows([partOf, noAddress], ['ja'])).toEqual([])
})

test('the rows at or under the progress are read, a special under the newest of them too', () => {
  const read = (progress?: number) => chapterRows(OMNISCIENT, ['en'], progress).map(row => [row.number ?? row.title, row.read])
  expect(read(311)).toEqual([[313, false], [312, false], ['Season 1 Afterword', false], [311, true], [1, true], [0, true]])
  expect(read(312)).toEqual([[313, false], [312, true], ['Season 1 Afterword', true], [311, true], [1, true], [0, true]])
  expect(read(0).every(([, isRead]) => !isRead), 'nothing read').toBe(true)
  expect(read().every(([, isRead]) => !isRead), 'no progress tracked').toBe(true)
  expect(read(2), 'a progress between two listed chapters reads from the one under it').toEqual([[313, false], [312, false], ['Season 1 Afterword', false], [311, false], [1, true], [0, true]])
})

test('newestFirst keeps every row once, specials included', () => {
  const rows = chapterRows(OMNISCIENT, ['en'])
  expect(newestFirst([...rows].reverse()).map(row => row.key)).toEqual(rows.map(row => row.key))
})

test('a number typed finds its chapter, or the newest under it, else the oldest row', () => {
  const rows = chapterRows(OMNISCIENT, ['en'])
  const shown = (number: number) => labels([rows[chapterAt(rows, number)]!])[0]
  expect(shown(312)).toBe(312)
  expect(shown(100), 'a number the list skips').toBe(1)
  expect(shown(9999)).toBe(313)
  expect(shown(-1), 'under every chapter').toBe(0)
})

const recorded = (path: string) => readFileSync(new URL(`../../fixtures/${path}`, import.meta.url), 'utf-8')

/** A reading source's answer for `uri`, from recorded answers by url, any other url answering 404. */
const answerOf = async (resolvers: any, uri: string, answers: Record<string, string>) => {
  const fetch = async (url: unknown) => answers[String(url)] === undefined ? new Response(null, { status: 404 }) : new Response(answers[String(url)])
  const { value } = await resolvers.Subscription.media.subscribe(undefined, { input: { uri, units: true } }, { fetch, language: 'en' }).next()
  return value.media
}

/**
 * The slots the engine joins answers' units into (src/worker/graph/plugins/aggregate.ts `unitKeyOf`): a numbered unit by
 * its number, a unit numbered by its platform's own count by its list and that count, and a unit with no number alone.
 */
const slotsOf = (...answers: any[]): UnitSlot[] => {
  type Slot = UnitSlot & { handles: { relation: string, node: UnitNode }[] }
  const slots = new Map<string, Slot>()
  const editions = answers.flatMap(media => [media, ...media.handles.map((handle: any) => handle.node)])
  for (const unit of editions.flatMap(edition => edition.episodes)) {
    const key = unit.unitNumber === undefined ? unit.uri : unit.unitSequence ? `${unit.mediaUri}:${unit.unitNumber}` : String(unit.unitNumber)
    const slot: Slot = slots.get(key) ?? { uri: key, unitNumber: unit.unitNumber ?? null, unitSequence: unit.unitSequence ?? null, handles: [] }
    slot.handles.push({ relation: 'SAME_AS', node: { uri: unit.uri, origin: unit.origin, url: unit.url, language: unit.language, access: unit.access, releaseDate: unit.releaseDate, titles: unit.titles, thumbnails: unit.thumbnails } })
    slots.set(key, slot)
  }
  return [...slots.values()]
}

const EDITIONS: Record<string, number> = { de: 2582, en: 2154, es: 2208, fr: 2175, id: 2109, th: 2106, zh: 2089 }
const LISTS = Object.fromEntries(Object.entries(EDITIONS).map(([language, id]) =>
  [`https://m.webtoons.com/api/v1/webtoon/${id}/episodes?pageSize=500`, recorded(`webtoon/omniscient-reader-${language}.json`)]))
/** Omniscient Reader as AniList names it, in the editions `languages` (every recorded one by default). */
const omniscientReader = async (languages = Object.keys(EDITIONS)) =>
  slotsOf(await answerOf(webtoon, `ag:(anilist:119257,${languages.map(language => `webtoon:${language}.${EDITIONS[language]}`).join()})`, LISTS))
const shown = (rows: { number?: number, title?: string }[]) => rows.map(row => row.number ?? `Special: ${row.title}`)

// Omniscient Reader's seven editions as recorded (tests/fixtures/webtoon): every special is a season's afterword, and
// every other chapter is numbered as in English
test('a numbered chapter carries every edition that has it, the viewer\'s first, and a special only the viewer\'s language lists', async () => {
  const slots = await omniscientReader()
  const english = chapterRows(slots, ['en-US'])
  expect(shown(english)).toEqual([313, 312, 'Special: Season 1 Afterword', 311, 308, 307, 11, 3, 2, 1, 0])
  expect(english[0]!.platforms.map(platform => platform.language), 'the newest chapter, English first').toEqual(['en', 'es', 'fr', 'id', 'th', 'zh'])
  expect(english.at(-1)!.platforms.map(platform => platform.language), 'one prologue, numbered 0 in all seven editions').toEqual(['en', 'de', 'es', 'fr', 'id', 'th', 'zh'])
  const french = chapterRows(slots, ['fr'])
  expect(shown(french), 'French\'s one special; its prologue, which shows no number, is the others\' chapter 0').toEqual([
    313, 312, 'Special: Fin de la saison 1 - Épisode spécial', 311, 308, 307, 11, 3, 2, 1, 0,
  ])
  expect([french.at(-1)!.title, french.at(-1)!.platforms[0]!.language], 'its chapter 0 opens French').toEqual(['Prologue', 'fr'])
  expect(shown(chapterRows(slots, ['th'])), 'Thai\'s afterword shows 311.5, and is a special all the same').toEqual([
    313, 312, 'Special: 311.5 บทส่งท้าย ซีซัน 1', 311, 308, 307, 11, 3, 2, 1, 0,
  ])
  expect(shown(chapterRows(slots, ['de'])), 'German lists no special').toEqual([313, 312, 311, 308, 307, 11, 3, 2, 1, 0])
})

const JUMP_PLUS = 'https://shonenjumpplus.com'
/** Chainsaw Man as AniList names it, Shonen Jump+'s two parts, each its newest and first windows as recorded. */
const recordedChainsawMan = async () => {
  const parts = [['10834108156650024834', '10834108156650024830'], ['3270375685341574016', '3270375685341574005']]
  return slotsOf(await answerOf(gigaviewer.find(source => source.origin === 'jumpplus')!.resolvers, `ag:(anilist:105778,${parts.map(([episode]) => `jumpplus:ja.e${episode}`).join()})`, Object.fromEntries(parts.flatMap(([episode, series]) => [
    [`${JUMP_PLUS}/episode/${episode}`, recorded(`gigaviewer/jumpplus-episode-${episode}.html`)],
    ...['desc', 'asc'].map(order => [
      `${JUMP_PLUS}/api/viewer/pagination_readable_products?type=episode&aggregate_id=${series}&sort_order=${order}&offset=0`,
      recorded(`gigaviewer/jumpplus-list-${series}-${order}.json`),
    ]),
  ]))))
}

// the engine lists a slot's rows by address, German's first, but English comes before any other language a viewer does
// not read. Comic Days' recorded windows are one Japanese edition, whose chapters' later parts are specials
test('where no edition is in the viewer\'s languages, every row English has opens it, with its title, and the specials are English\'s', async () => {
  const slots = await omniscientReader()
  for (const language of ['hu', 'ja']) {
    const rows = chapterRows(slots, [language])
    expect(shown(rows), language).toEqual([313, 312, 'Special: Season 1 Afterword', 311, 308, 307, 11, 3, 2, 1, 0])
    const english = rows.filter(row => row.platforms.some(platform => platform.language === 'en'))
    expect(english.map(row => row.number ?? row.title), `${language}: the rows English has`).toEqual([313, 312, 'Season 1 Afterword', 311, 3, 2, 1, 0])
    expect(english.map(row => [row.platforms[0]!.language, row.platforms[0]!.own, row.title]), `${language}: each opens English, with its title`).toEqual(
      chapterRows(slots, ['en']).filter(row => english.some(shownRow => shownRow.key === row.key)).map(row => ['en', false, row.title]))
  }
  expect(shown(chapterRows(await omniscientReader(['th', 'zh']), ['ja'])), 'no English: the engine\'s first edition').toEqual([313, 312, 'Special: 311.5 บทส่งท้าย ซีซัน 1', 311, 11, 3, 2, 1, 0])

  const chainsawMan = await recordedChainsawMan()
  for (const language of ['en', 'hu', 'ja']) {
    const rows = chapterRows(chainsawMan, [language])
    expect(rows.length, `Chainsaw Man, ${language}`).toBe(16)
    expect(rows.every(row => row.platforms.map(platform => `${platform.origin} ${platform.language}`).join() === 'jumpplus ja'), `Chainsaw Man, ${language}: Shonen Jump+'s Japanese`).toBe(true)
  }

  const COMIC_DAYS = 'https://comic-days.com'
  const series = '13933686331689337750'
  const media = await answerOf(gigaviewer.find(source => source.origin === 'comicdays')!.resolvers, 'ag:(anilist:1,comicdays:ja.e13933686331689344668)', {
    [`${COMIC_DAYS}/episode/13933686331689344668`]: recorded('gigaviewer/comicdays-episode-13933686331689344668.html'),
    ...Object.fromEntries(['desc', 'asc'].map(order => [
      `${COMIC_DAYS}/api/viewer/pagination_readable_products?type=episode&aggregate_id=${series}&sort_order=${order}&offset=0`,
      recorded(`gigaviewer/comicdays-list-${series}-${order}.json`),
    ])),
  })
  const specials = (language: string) => chapterRows(slotsOf(media), [language]).filter(row => row.number === undefined).map(row => row.title)
  expect(specials('en'), 'a book\'s one edition keeps all its specials').toEqual(['【第六十二話(2)】', '【第六十二話(3)】', '【第五十九話(2)】', '【第五十九話(3)】', '【第十六話(2)】', '【第十六話(3)】'])
  expect(specials('ja'), 'as in its own language').toEqual(specials('en'))
})

// Shonen Jump+ lets anyone read Chainsaw Man's first three chapters and the 98th and 99th, and rents the others for
// points (tests/fixtures/gigaviewer)
test('each platform of a row carries what reading that chapter there needs, as the platform answered it', async () => {
  const rows = chapterRows(await recordedChainsawMan(), ['ja'])
  expect(rows.map(row => [row.number, row.platforms.map(platform => platform.access).join()])).toEqual([
    [232, 'PAID'], [231, 'PAID'], [183, 'PAID'], [147, 'PAID'], [100, 'PAID'], [99, 'NONE'], [98, 'NONE'], [97, 'PAID'], [96, 'PAID'],
    [50, 'PAID'], [49, 'PAID'], [48, 'PAID'], [4, 'PAID'], [3, 'NONE'], [2, 'NONE'], [1, 'NONE'],
  ])
  const webtoon = chapterRows(await omniscientReader(['en', 'fr']), ['en'])
  expect(new Set(webtoon.flatMap(row => row.platforms.map(platform => platform.access))), 'WEBTOON\'s signed-out lists, which anyone reads').toEqual(new Set(['NONE']))
})

// hand-made: Tower of God's recorded English list answered for a second edition, in French, as no French list was
// recorded: once as recorded, restarting, and once titled `Ep.N` straight through, which alone would join by number
test('where an edition numbers its list by its platform\'s own count, the book is listed from its first edition alone', async () => {
  const pages = ['tower-of-god-1', 'tower-of-god-2'].map(name => recorded(`webtoon/${name}.json`))
  const straight = pages.map(page => {
    const { result } = JSON.parse(page)
    return JSON.stringify({ result: { ...result, episodeList: result.episodeList.map((row: { episodeNo: number }) => ({ ...row, episodeTitle: `Ep.${row.episodeNo - 1}` })) } })
  })
  const lists = (id: number, [first, second]: string[]) => ({
    [`https://m.webtoons.com/api/v1/webtoon/${id}/episodes?pageSize=500`]: first!,
    [`https://m.webtoons.com/api/v1/webtoon/${id}/episodes?pageSize=500&cursor=501`]: second!,
  })
  const english = [653, 502, 501, 81, 80, 79, 2, 1]
  for (const [french, frenchNumbers, name] of [[pages, english, 'restarting'], [straight, [652, 501, 500, 80, 79, 78, 1, 0], 'numbered straight through']] as const) {
    const slots = slotsOf(await answerOf(webtoon, 'ag:(anilist:85143,webtoon:en.95,webtoon:fr.96)', { ...lists(95, pages), ...lists(96, [...french]) }))
    const listed = (language: string) => chapterRows(slots, [language]).map(row => [row.number, row.platforms.map(platform => platform.language).join()])
    expect(listed('en'), `French ${name}: an English reader`).toEqual(english.map(number => [number, 'en']))
    expect(listed('fr'), `French ${name}: a French reader`).toEqual(frenchNumbers.map(number => [number, 'fr']))
    expect(listed('ja'), `French ${name}: a reader of neither, English`).toEqual(english.map(number => [number, 'en']))
  }
})

// Chainsaw Man as the rig lists it (tests/fake-fetch.ts): Shonen Jump+'s two windows of each of its two parts
const CHAINSAW = [1, 2, 3, 4, 48, 49, 50, 96, 97, 98, 99, 100, 147, 183, 231, 232].map(number =>
  slot(number, node('jumpplus', 'ja', String(number), `第${number}話`, new Date(Date.UTC(2019, 0, number)).toISOString())))
/** What the big button says and the chapter it opens, by its number, else its title, and the platform it opens it on. */
const target = (rows: ChapterRow[], summary: Parameters<typeof readTarget>[1]) => {
  const { label, chapter } = readTarget(rows, summary)
  return [label, chapter && (chapter.number ?? chapter.title), chapter?.platforms[0]?.url]
}

test('Read and Reread open the first chapter, Continue the one after the progress, on its row\'s first platform', () => {
  const rows = chapterRows(CHAINSAW, ['en', 'ja'])
  expect(target(rows, undefined), 'nothing tracked').toEqual(['Read', 1, 'https://jumpplus.example/ja/1'])
  expect(target(rows, { status: 'PLANNING', progress: 0 })).toEqual(['Read', 1, 'https://jumpplus.example/ja/1'])
  expect(target(rows, { status: 'WATCHING', progress: 97 })).toEqual(['Continue', 98, 'https://jumpplus.example/ja/98'])
  expect(target(rows, { status: 'COMPLETED', progress: 232 }), 'completed').toEqual(['Reread', 1, 'https://jumpplus.example/ja/1'])
  expect(target(rows, { status: 'COMPLETED', progress: 0 }), 'completed with no count').toEqual(['Reread', 1, 'https://jumpplus.example/ja/1'])
  expect(target(chapterRows(OMNISCIENT, ['en']), { status: 'WATCHING', progress: 311 }), 'a special is passed over').toEqual(['Continue', 312, 'https://webtoon.example/en/314'])
  expect(target(chapterRows(OMNISCIENT, ['en']), undefined), 'a prologue numbered 0 is the first').toEqual(['Read', 0, 'https://webtoon.example/en/1'])
})

test('Continue opens a decimal chapter after its whole one, and the next whole one after it', () => {
  const rows = chapterRows([10, 10.5, 11, 12].map(number => slot(number, node('webtoon', 'en', String(number), `Episode ${number}`, '2024-01-01T00:00:00Z'))), ['en'])
  expect(target(rows, { status: 'WATCHING', progress: 10 })).toEqual(['Continue', 10.5, 'https://webtoon.example/en/10.5'])
  expect(target(rows, { status: 'WATCHING', progress: 11 })).toEqual(['Continue', 12, 'https://webtoon.example/en/12'])
  const whole = rows.filter(row => row.number !== 10.5)
  expect(target(whole, { status: 'WATCHING', progress: 10 }), '11 after 10').toEqual(['Continue', 11, 'https://webtoon.example/en/11'])
})

test('Continue names no chapter where the list skips the next one, ends before it, or has not answered', () => {
  const rows = chapterRows(CHAINSAW, ['en', 'ja'])
  expect(target(rows, { status: 'WATCHING', progress: 50 }), 'the pages leave 51 to 95 out').toEqual(['Continue', undefined, undefined])
  expect(target(rows, { status: 'WATCHING', progress: 60 }), 'inside the gap').toEqual(['Continue', undefined, undefined])
  expect(target(rows, { status: 'WATCHING', progress: 232 }), 'caught up').toEqual(['Continue', undefined, undefined])
  expect(target(rows, { status: 'WATCHING', progress: 240 }), 'past the newest').toEqual(['Continue', undefined, undefined])
  // The Greatest Estate Developer on WEBTOON in English, whose free list ends at Episode 7 of 222
  const free = chapterRows([1, 2, 3, 4, 5, 6, 7].map(number => slot(number, node('webtoon', 'en', String(number), `Episode ${number}`, '2021-01-01T00:00:00Z'))), ['en'])
  expect(target(free, { status: 'WATCHING', progress: 3 }), 'a short free list').toEqual(['Continue', 4, 'https://webtoon.example/en/4'])
  expect(target(free, { status: 'WATCHING', progress: 7 }), 'at its end').toEqual(['Continue', undefined, undefined])
  expect(target(free, { status: 'WATCHING', progress: 120 }), 'far past it').toEqual(['Continue', undefined, undefined])
  for (const summary of [undefined, { status: 'WATCHING', progress: 3 }, { status: 'COMPLETED', progress: 7 }]) {
    expect(readTarget([], summary).chapter, 'a book no platform lists, or a list not answered yet').toBeUndefined()
  }
})

test('a list of specials alone, a one-shot\'s, opens its last row to read and names none to continue', () => {
  const rows = chapterRows([slot(null, node('jumpplus', 'ja', '1', 'ルックバック', '2021-07-18T15:00:00Z'))], ['en', 'ja'])
  expect(target(rows, undefined)).toEqual(['Read', 'ルックバック', 'https://jumpplus.example/ja/1'])
  expect(target(rows, { status: 'WATCHING', progress: 1 })).toEqual(['Continue', undefined, undefined])
})

test('the chapter opens where its row does, only in one of the viewer\'s languages, its label the tracking\'s either way', () => {
  const both = [slot(1, node('jumpplus', 'ja', '1', '第1話', '2019-01-01T00:00:00Z'), node('webtoon', 'en', '1', 'Episode 1', '2019-01-02T00:00:00Z'))]
  expect(readTarget(chapterRows(both, ['ja']), undefined).chapter!.platforms[0], 'a reader of Japanese').toMatchObject({ origin: 'jumpplus', own: true })
  const rows = chapterRows(both, ['en'])
  expect(readTarget(rows, undefined).chapter, 'the row the list draws, so the two open one page').toBe(rows.at(-1))
  expect(readTarget(chapterRows(both, ['de']), undefined), 'a reader of neither, whose row opens English').toEqual({ label: 'Read', chapter: undefined })
  const english = chapterRows(CHAINSAW, ['en'])
  for (const [summary, label] of [[undefined, 'Read'], [{ status: 'WATCHING', progress: 97 }, 'Continue'], [{ status: 'COMPLETED', progress: 232 }, 'Reread']] as const) {
    expect(readTarget(english, summary), `${label}: Shonen Jump+'s Japanese, for a reader of English alone`).toEqual({ label, chapter: undefined })
  }
})

test('a chapter at an address that opens no web page is not named, so the button opens the book\'s reader', () => {
  const at = (url: string) => readTarget(chapterRows([slot(1, node('webtoon', 'en', '1', 'Episode 1', '2019-01-02T00:00:00Z', { url }))], ['en']), undefined)
  expect(at('https://www.webtoons.com/en/viewer?title_no=1&episode_no=1').chapter, 'the control: a web page').toBeDefined()
  expect(at('javascript:alert(1)')).toEqual({ label: 'Read', chapter: undefined })
})

// Tower of God's recorded English windows, whose shown numbers restart, numbered by WEBTOON's own count
test('in a list numbered by its platform\'s own count, the button reads that count', async () => {
  const pages = ['tower-of-god-1', 'tower-of-god-2'].map(name => recorded(`webtoon/${name}.json`))
  const rows = chapterRows(slotsOf(await answerOf(webtoon, 'ag:(anilist:85143,webtoon:en.95)', {
    'https://m.webtoons.com/api/v1/webtoon/95/episodes?pageSize=500': pages[0]!,
    'https://m.webtoons.com/api/v1/webtoon/95/episodes?pageSize=500&cursor=501': pages[1]!,
  })), ['en'])
  expect(rows.map(row => row.number)).toEqual([653, 502, 501, 81, 80, 79, 2, 1])
  expect(readTarget(rows, undefined).chapter!.number).toBe(1)
  expect(readTarget(rows, { status: 'WATCHING', progress: 80 }).chapter!.number).toBe(81)
  expect(readTarget(rows, { status: 'WATCHING', progress: 501 }).chapter!.number).toBe(502)
  expect(readTarget(rows, { status: 'WATCHING', progress: 81 }).chapter, 'the windows skip 82').toBeUndefined()
})

// Tapas's recorded windows, its newest and first 20 rows of each series, as one English edition
test('a Tapas list draws its chapters newest first, the specials of its newest window above them, and Read opens its first', async () => {
  const windows = (slug: string, series: number) => ({
    [`https://tapas.io/series/${slug}`]: recorded(`tapas/series-${slug}.html`),
    ...Object.fromEntries(['NEWEST', 'OLDEST'].map(sort => [
      `https://tapas.io/series/${series}/episodes?page=1&sort=${sort}&max_limit=20`, recorded(`tapas/episodes-${series}-${sort.toLowerCase()}.json`),
    ])),
  })
  const soloLeveling = chapterRows(slotsOf(await answerOf(tapas, 'ag:(anilist:105398,tapas:en.solo_leveling_comic)', windows('solo-leveling-comic', 202473))), ['en'])
  expect(shown(soloLeveling)).toEqual([
    'Special: Special Episode 21 (Series Finale)', 'Special: Special Episode 20', 'Special: Special Episode 6', 'Special: Special Episode 5',
    'Special: Special Episode 2', 19, 4, 3, 2, 1, 0,
  ])
  expect(soloLeveling.every(row => row.platforms.map(platform => `${platform.origin} ${platform.language} ${platform.own}`).join() === 'tapas en true')).toBe(true)
  expect(target(soloLeveling, undefined), 'its Episode 0').toEqual(['Read', 0, 'https://tapas.io/episode/2095753'])
  expect(target(soloLeveling, { status: 'WATCHING', progress: 3 })).toEqual(['Continue', 4, 'https://tapas.io/episode/2099909'])
  expect(target(soloLeveling, { status: 'WATCHING', progress: 4 }), 'the windows skip Episode 5').toEqual(['Continue', undefined, undefined])

  const villains = chapterRows(slotsOf(await answerOf(tapas, 'tapas:en.villains_are_destined_to_die', windows('villains-are-destined-to-die', 186414))), ['ja'])
  expect(shown(villains), 'for a reader of another language too').toEqual([214, 213, 195, 19, 3, 2, 1, 0])
  expect(villains.at(-1)!.title, 'its prologue, chapter 0').toBe('Prologue')
})

// Omniscient Reader's two recorded lists, WEBTOON's in English and Naver's two windows in Korean, as AniList names them
test('Naver\'s Korean rows join WEBTOON\'s English ones by number, each list\'s afterword a special of its own, a row opening the reader\'s language', async () => {
  const english = await answerOf(webtoon, 'ag:(anilist:119257,webtoon:en.2154)', LISTS)
  const korean = await answerOf(naver, 'ag:(anilist:119257,naver:ko.747269)', Object.fromEntries(['DESC', 'ASC'].map(sort => [
    `https://comic.naver.com/api/article/list?titleId=747269&page=1&sort=${sort}`, recorded(`naver/list-747269-${sort.toLowerCase()}.json`),
  ])))
  const slots = slotsOf(english, korean)
  const editions = (rows: ChapterRow[]) => rows.map(row => [row.number ?? `Special: ${row.title}`, row.platforms.map(platform => `${platform.origin} ${platform.language}`).join()])
  const both = 'webtoon en,naver ko'

  expect(editions(chapterRows(slots, ['en'])), 'an English reader').toEqual([
    ...[319, 318, 317, 316, 315, 314].map(number => [number, 'naver ko']), [313, both], [312, both], ['Special: Season 1 Afterword', 'webtoon en'],
    [311, both], ...[308, 307, 11].map(number => [number, 'naver ko']), ...[3, 2, 1, 0].map(number => [number, both]),
  ])
  expect(editions(chapterRows(slots, ['ko'])), 'a Korean reader').toEqual([
    ...[319, 318, 317, 316, 315, 314].map(number => [number, 'naver ko']), [313, 'naver ko,webtoon en'], [312, 'naver ko,webtoon en'],
    ['Special: 시즌1 후기 만화', 'naver ko'], [311, 'naver ko,webtoon en'], ...[308, 307, 11].map(number => [number, 'naver ko']),
    ...[3, 2, 1, 0].map(number => [number, 'naver ko,webtoon en']),
  ])
  expect(slots.filter(slot => slot.unitNumber === null).map(slot => slot.handles!.map(({ node }) => `${node.origin} ${node.titles![0]!.title}`)), 'the two afterwords, joined to nothing').toEqual([
    ['webtoon Season 1 Afterword'], ['naver 시즌1 후기 만화'],
  ])

  const opens = (languages: string[], number: number) => chapterRows(slots, languages).find(row => row.number === number)!.platforms[0]!.url
  expect(opens(['en'], 313)).toBe('https://www.webtoons.com/en/action/omniscient-reader/s2-ep-313-chapter-51-colossal-story-2/viewer?title_no=2154&episode_no=315')
  expect(opens(['ko'], 313)).toBe('https://comic.naver.com/webtoon/detail?titleId=747269&no=315')
  expect(opens(['ko'], 0), 'its prologue').toBe('https://comic.naver.com/webtoon/detail?titleId=747269&no=1')
  expect(target(chapterRows(slots, ['en']), undefined), 'an English reader\'s Read').toEqual(['Read', 0, 'https://www.webtoons.com/en/action/omniscient-reader/episode-0-prologue/viewer?title_no=2154&episode_no=1'])
  expect(target(chapterRows(slots, ['ko']), { status: 'WATCHING', progress: 313 }), 'a Korean reader\'s Continue').toEqual(['Continue', 314, 'https://comic.naver.com/webtoon/detail?titleId=747269&no=316'])
  expect(target(chapterRows(slots, ['en']), { status: 'WATCHING', progress: 313 }), 'an English reader\'s, past WEBTOON\'s newest').toEqual(['Continue', undefined, undefined])
})

// Omniscient Reader's seven WEBTOON editions and its Naver Webtoon one, as recorded, for a reader of English: the
// reader opens WEBTOON's chapters alone, which its sites' table says (`reads`)
test('previous and next stay in the edition being read, never another\'s, and at its newest the others the reader opens come next', async () => {
  const korean = await answerOf(naver, 'ag:(anilist:119257,naver:ko.747269)', Object.fromEntries(['DESC', 'ASC'].map(sort => [
    `https://comic.naver.com/api/article/list?titleId=747269&page=1&sort=${sort}`, recorded(`naver/list-747269-${sort.toLowerCase()}.json`),
  ])))
  const editions = await answerOf(webtoon, `ag:(anilist:119257,${Object.entries(EDITIONS).map(([language, id]) => `webtoon:${language}.${id}`).join()})`, LISTS)
  const rows = chapterRows(slotsOf(editions, korean), ['en'])
  const opens = (platform: ChapterPlatform) => Boolean(READING_SITES.find(site => site.origin === platform.origin)?.reads)
  const named = (found?: { row: ChapterRow, platform: ChapterPlatform }) => found && [found.row.number ?? 'Special', found.platform.uri, found.platform.title]
  expect(rows.slice(0, 6).map(row => row.platforms.map(platform => platform.origin).join()), 'the control: Naver Webtoon\'s newer rows come first').toEqual(Array(6).fill('naver'))
  const newest = editionOf(rows, 'webtoon:en.2154-315', opens)!
  expect(named(newest), 'English 313').toEqual([313, 'webtoon:en.2154-315', '(S2) Ep. 313 - Chapter 51, Colossal Story (2)'])
  expect([named(newest.previous), named(newest.next), newest.others.map(named)], 'its end: no Next, Korean 314 offered separately').toEqual([
    [312, 'webtoon:en.2154-314', '(S2) Ep. 312 - Chapter 51, Colossal Story (1) (Season 2 Premiere)'], undefined, [
      [314, 'naver:ko.747269-316', '314. Ep.51 거대 설화 (3)'],
    ],
  ])
  const premiere = editionOf(rows, 'webtoon:en.2154-314', opens)!
  expect([named(premiere.previous), named(premiere.next)], 'English 312: the afterword before it, 313 after').toEqual([
    ['Special', 'webtoon:en.2154-313', 'Season 1 Afterword'], [313, 'webtoon:en.2154-315', '(S2) Ep. 313 - Chapter 51, Colossal Story (2)'],
  ])
  const german = editionOf(rows, 'webtoon:de.2582-309', opens)!
  expect(named(german), 'German 309, its own title on a row Naver\'s opens').toEqual([308, 'webtoon:de.2582-309', 'Ep.308'])
  expect([named(german.previous), named(german.next)], 'its newest: 307 before it and nothing after').toEqual([[307, 'webtoon:de.2582-308', 'Ep.307'], undefined])
  expect(german.others.map(found => [found.platform.language, found.row.number, found.platform.uri]), 'the next chapter in each other edition, French\'s its 312').toEqual([
    ['ko', 311, 'naver:ko.747269-312'], ['en', 311, 'webtoon:en.2154-312'], ['es', 311, 'webtoon:es.2208-312'], ['fr', 312, 'webtoon:fr.2175-314'],
    ['id', 311, 'webtoon:id.2109-312'], ['th', 311, 'webtoon:th.2106-312'], ['zh', 311, 'webtoon:zh.2089-312'],
  ])
  const prologue = editionOf(rows, 'webtoon:fr.2175-1', opens)!
  expect([named(prologue.previous), named(prologue.next)?.slice(0, 2)], 'French 0: none before it, its 1 after').toEqual([undefined, [1, 'webtoon:fr.2175-2']])
  expect(editionOf(rows, 'webtoon:en.2154-316', opens), 'a chapter no row holds').toBeUndefined()
})

// the language menu of the reader: the same chapter in each edition the reader opens, for a reader of English
test('the reader\'s language menu lists the editions of the chapter\'s row the reader opens, including Naver Webtoon\'s Korean, and one where no other edition has it', async () => {
  const korean = await answerOf(naver, 'ag:(anilist:119257,naver:ko.747269)', Object.fromEntries(['DESC', 'ASC'].map(sort => [
    `https://comic.naver.com/api/article/list?titleId=747269&page=1&sort=${sort}`, recorded(`naver/list-747269-${sort.toLowerCase()}.json`),
  ])))
  const editions = await answerOf(webtoon, `ag:(anilist:119257,${Object.entries(EDITIONS).map(([language, id]) => `webtoon:${language}.${id}`).join()})`, LISTS)
  const rows = chapterRows(slotsOf(editions, korean), ['en'])
  const opens = (platform: ChapterPlatform) => Boolean(READING_SITES.find(site => site.origin === platform.origin)?.reads)
  const menu = (uri: string) => editionOf(rows, uri, opens)!.editions.map(platform => `${platform.language} ${platform.uri}`)
  const chapter313 = ['en webtoon:en.2154-315', 'es webtoon:es.2208-315', 'fr webtoon:fr.2175-315', 'id webtoon:id.2109-315', 'th webtoon:th.2106-315', 'zh webtoon:zh.2089-315', 'ko naver:ko.747269-315']
  expect(rows.find(row => row.number === 313)!.platforms.map(platform => platform.origin), 'the control: Naver Webtoon\'s Korean is on the row').toContain('naver')
  expect(menu('webtoon:en.2154-315'), 'English 313: all seven, in the row\'s order').toEqual(chapter313)
  expect(menu('webtoon:fr.2175-315'), 'from French 313, the same seven').toEqual(chapter313)
  expect(menu('webtoon:en.2154-313'), 'the afterword, a special English alone lists').toEqual(['en webtoon:en.2154-313'])
  expect(menu('webtoon:de.2582-309'), 'German 309, which only Naver Webtoon numbers as well').toEqual(['de webtoon:de.2582-309', 'ko naver:ko.747269-309'])
})

// each platform once on a row, the owner's word of 2026-12-11: "webtoon should only show once, not once per language"
test('a row draws each platform once, the edition of it the row\'s order puts first, for a reader of English, French, Korean and Japanese', async () => {
  const korean = await answerOf(naver, 'ag:(anilist:119257,naver:ko.747269)', Object.fromEntries(['DESC', 'ASC'].map(sort => [
    `https://comic.naver.com/api/article/list?titleId=747269&page=1&sort=${sort}`, recorded(`naver/list-747269-${sort.toLowerCase()}.json`),
  ])))
  const slots = slotsOf(await answerOf(webtoon, `ag:(anilist:119257,${Object.entries(EDITIONS).map(([language, id]) => `webtoon:${language}.${id}`).join()})`, LISTS), korean)
  const icons = (languages: string[], number: number) => {
    const row = chapterRows(slots, languages).find(row => row.number === number)!
    return { all: row.platforms.length, once: onceEach(row.platforms).map(({ origin, language, own }) => `${origin} ${language}${own ? '' : ' marked'}`) }
  }
  expect(icons(['en'], 313), 'English').toEqual({ all: 7, once: ['webtoon en', 'naver ko marked'] })
  expect(icons(['fr'], 313), 'French').toEqual({ all: 7, once: ['webtoon fr', 'naver ko marked'] })
  expect(icons(['ko'], 313), 'Korean: Naver Webtoon first, then WEBTOON in English, marked').toEqual({ all: 7, once: ['naver ko', 'webtoon en marked'] })
  expect(icons(['ja'], 313), 'Japanese, in none of them: English first').toEqual({ all: 7, once: ['webtoon en marked', 'naver ko marked'] })
  expect(icons(['en'], 0), 'the prologue, in all eight editions').toEqual({ all: 8, once: ['webtoon en', 'naver ko marked'] })
  expect(icons(['de'], 308), 'German 308, beside Naver Webtoon\'s').toEqual({ all: 2, once: ['webtoon de', 'naver ko marked'] })
  const chapter313 = chapterRows(slots, ['en']).find(row => row.number === 313)!
  expect(onceEach(chapter313.platforms)[0], 'the row opens the icon it draws first').toBe(chapter313.platforms[0])
})
