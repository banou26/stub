// A book's chapter list as its page draws it, on slots in the shape the list's query answers: Omniscient Reader on
// WEBTOON in English and French (tests/fixtures/webtoon), Chainsaw Man on Shonen Jump+ (tests/fixtures/gigaviewer).
import { readFileSync } from 'node:fs'
import { expect, test } from 'vite-plus/test'

import { chapterAt, chapterRows, newestFirst, type UnitNode, type UnitSlot } from '../../../src/router/home/units'
import { sources as gigaviewer } from '../../../src/sources/gigaviewer/extractor'
import { resolvers as webtoon } from '../../../src/sources/webtoon/extractor'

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

const recorded = (path: string) => readFileSync(new URL(`../../fixtures/${path}`, import.meta.url), 'utf-8')

/** A reading source's answer for `uri`, from recorded answers by url, any other url answering 404. */
const answerOf = async (resolvers: any, uri: string, answers: Record<string, string>) => {
  const fetch = async (url: unknown) => answers[String(url)] === undefined ? new Response(null, { status: 404 }) : new Response(answers[String(url)])
  const { value } = await resolvers.Subscription.media.subscribe(undefined, { input: { uri, units: true } }, { fetch, language: 'en' }).next()
  return value.media
}

/**
 * The slots the engine joins an answer's units into (src/worker/graph/plugins/aggregate.ts `unitKeyOf`): a numbered unit
 * by its number, a unit numbered by its platform's own count by its list and that count, and a unit with no number alone.
 */
const slotsOf = (media: any): UnitSlot[] => {
  type Slot = UnitSlot & { handles: { relation: string, node: UnitNode }[] }
  const slots = new Map<string, Slot>()
  for (const unit of [media, ...media.handles.map((handle: any) => handle.node)].flatMap(edition => edition.episodes)) {
    const key = unit.unitNumber === undefined ? unit.uri : unit.unitSequence ? `${unit.mediaUri}:${unit.unitNumber}` : String(unit.unitNumber)
    const slot: Slot = slots.get(key) ?? { uri: key, unitNumber: unit.unitNumber ?? null, unitSequence: unit.unitSequence ?? null, handles: [] }
    slot.handles.push({ relation: 'SAME_AS', node: { origin: unit.origin, url: unit.url, language: unit.language, access: unit.access, releaseDate: unit.releaseDate, titles: unit.titles, thumbnails: unit.thumbnails } })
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
  const english = chapterRows(slots, 'en-US')
  expect(shown(english)).toEqual([313, 312, 'Special: Season 1 Afterword', 311, 308, 307, 11, 3, 2, 1, 0])
  expect(english[0]!.platforms.map(platform => platform.language), 'the newest chapter, English first').toEqual(['en', 'es', 'fr', 'id', 'th', 'zh'])
  expect(english.at(-1)!.platforms.map(platform => platform.language), 'one prologue, numbered 0 in all seven editions').toEqual(['en', 'de', 'es', 'fr', 'id', 'th', 'zh'])
  const french = chapterRows(slots, 'fr')
  expect(shown(french), 'French\'s one special; its prologue, which shows no number, is the others\' chapter 0').toEqual([
    313, 312, 'Special: Fin de la saison 1 - Épisode spécial', 311, 308, 307, 11, 3, 2, 1, 0,
  ])
  expect([french.at(-1)!.title, french.at(-1)!.platforms[0]!.language], 'its chapter 0 opens French').toEqual(['Prologue', 'fr'])
  expect(shown(chapterRows(slots, 'th')), 'Thai\'s afterword shows 311.5, and is a special all the same').toEqual([
    313, 312, 'Special: 311.5 บทส่งท้าย ซีซัน 1', 311, 308, 307, 11, 3, 2, 1, 0,
  ])
  expect(shown(chapterRows(slots, 'de')), 'German lists no special').toEqual([313, 312, 311, 308, 307, 11, 3, 2, 1, 0])
})

// the engine lists a slot's rows by address, German's first, but German has no chapter 313 yet and no afterword. Comic
// Days' recorded windows are one Japanese edition, whose chapters' later parts are specials
test('where no edition is in the viewer\'s language, the specials are listed from the edition the newest row opens alone', async () => {
  const hungarian = chapterRows(await omniscientReader(), 'hu')
  expect(shown(hungarian)).toEqual([313, 312, 'Special: Season 1 Afterword', 311, 308, 307, 11, 3, 2, 1, 0])
  expect(hungarian[0]!.platforms[0], 'the newest row opens English').toMatchObject({ language: 'en', own: false })
  expect(shown(chapterRows(await omniscientReader(['th', 'zh']), 'ja')), 'another edition first').toEqual([313, 312, 'Special: 311.5 บทส่งท้าย ซีซัน 1', 311, 11, 3, 2, 1, 0])

  const COMIC_DAYS = 'https://comic-days.com'
  const series = '13933686331689337750'
  const media = await answerOf(gigaviewer.find(source => source.origin === 'comicdays')!.resolvers, 'ag:(anilist:1,comicdays:ja.e13933686331689344668)', {
    [`${COMIC_DAYS}/episode/13933686331689344668`]: recorded('gigaviewer/comicdays-episode-13933686331689344668.html'),
    ...Object.fromEntries(['desc', 'asc'].map(order => [
      `${COMIC_DAYS}/api/viewer/pagination_readable_products?type=episode&aggregate_id=${series}&sort_order=${order}&offset=0`,
      recorded(`gigaviewer/comicdays-list-${series}-${order}.json`),
    ])),
  })
  const specials = (language: string) => chapterRows(slotsOf(media), language).filter(row => row.number === undefined).map(row => row.title)
  expect(specials('en'), 'a book\'s one edition keeps all its specials').toEqual(['【第六十二話(2)】', '【第六十二話(3)】', '【第五十九話(2)】', '【第五十九話(3)】', '【第十六話(2)】', '【第十六話(3)】'])
  expect(specials('ja'), 'as in its own language').toEqual(specials('en'))
})

// hand-made: Tower of God's recorded English list answered for a second edition, in French, as no French list was
// recorded. Both restart, so both are numbered by WEBTOON's own count, which joins no other edition
test('a list numbered by its platform\'s own count is listed from the viewer\'s language alone, else from the first edition', async () => {
  const [first, second] = [recorded('webtoon/tower-of-god-1.json'), recorded('webtoon/tower-of-god-2.json')]
  const answers = Object.fromEntries([95, 96].flatMap(id => [
    [`https://m.webtoons.com/api/v1/webtoon/${id}/episodes?pageSize=500`, first],
    [`https://m.webtoons.com/api/v1/webtoon/${id}/episodes?pageSize=500&cursor=501`, second],
  ]))
  const slots = slotsOf(await answerOf(webtoon, 'ag:(anilist:85143,webtoon:en.95,webtoon:fr.96)', answers))
  const english = [653, 502, 501, 81, 80, 79, 2, 1]
  expect(chapterRows(slots, 'en').map(row => [row.number, row.platforms.map(platform => platform.language).join()])).toEqual(english.map(number => [number, 'en']))
  expect(chapterRows(slots, 'fr').map(row => [row.number, row.platforms.map(platform => platform.language).join()])).toEqual(english.map(number => [number, 'fr']))
  expect(chapterRows(slots, 'ja').map(row => [row.number, row.platforms.map(platform => platform.language).join()]), 'the first edition').toEqual(english.map(number => [number, 'en']))
})
