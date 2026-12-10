// WEBTOON's units, on lists recorded signed out on 2026-12-08 and 2026-12-10 and trimmed (tests/fixtures/webtoon/README.md),
// through a fake `ctx.fetch`: no test reaches the site.
import { readFileSync } from 'node:fs'
import { afterEach, expect, test, vi } from 'vite-plus/test'

import { resolvers } from '../../../../src/sources/webtoon/extractor'

const fixture = (name: string) => readFileSync(new URL(`../../../fixtures/webtoon/${name}.json`, import.meta.url), 'utf-8')

const LIST = 'https://m.webtoons.com/api/v1/webtoon'
const OMNISCIENT_READER = 'ag:(anilist:119257,webtoon:de.2582,webtoon:en.2154,webtoon:es.2208,webtoon:fr.2175,webtoon:id.2109,webtoon:th.2106,webtoon:zh.2089)'
const EDITIONS: Record<string, number> = { de: 2582, en: 2154, es: 2208, fr: 2175, id: 2109, th: 2106, zh: 2089 }
/** Omniscient Reader's seven recorded lists, by the request each answers. */
const RECORDED = Object.fromEntries(Object.entries(EDITIONS).map(([language, id]) => [`${LIST}/${id}/episodes?pageSize=500`, fixture(`omniscient-reader-${language}`)]))

/** Asks the source with `answers` by url, a number standing for a bare answer of that status; records each request. */
const ask = async (input: { uri: string, units?: boolean }, answers: Record<string, string | number>, language = 'en') => {
  const asked: unknown[][] = []
  const fetch = async (...args: unknown[]) => {
    asked.push(args)
    const answer = answers[String(args[0])] ?? 404
    return typeof answer === 'number' ? new Response(null, { status: answer }) : new Response(answer)
  }
  const { value } = await (resolvers.Subscription as any).media.subscribe(undefined, { input }, { fetch, language }).next()
  return { asked: asked.map(([url]) => url), init: asked.map(args => args.slice(1)), media: value.media }
}

afterEach(() => {
  vi.restoreAllMocks()
})

test('nothing is asked without `units`, nor for an address with no WEBTOON id', async () => {
  const answers = { [`${LIST}/2154/episodes?pageSize=500`]: fixture('omniscient-reader-en') }
  expect(await ask({ uri: OMNISCIENT_READER }, answers)).toMatchObject({ asked: [], media: null })
  expect(await ask({ uri: 'ag:(anilist:119257)', units: true }, answers)).toMatchObject({ asked: [], media: null })
  expect((await ask({ uri: 'webtoon:en.2154', units: true }, answers)).asked, 'the control').toHaveLength(1)
})

test('an edition answers whole in one request: every row free, the prologue 0 and the afterword a special', async () => {
  const { asked, init, media } = await ask({ uri: 'webtoon:en.2154', units: true }, { [`${LIST}/2154/episodes?pageSize=500`]: fixture('omniscient-reader-en') })
  expect(asked).toEqual([`${LIST}/2154/episodes?pageSize=500`])
  expect(init, 'no header of the viewer\'s own, so every viewer shares one cached answer').toEqual([[]])
  expect(media).toMatchObject({ uri: 'webtoon:en.2154', scope: 'RUN', titles: [], covers: [], handles: [] })
  expect(media.episodeCount).toBeUndefined()
  expect(media.episodes.map((unit: any) => [unit.uri, unit.unitNumber, unit.titles[0].title])).toEqual([
    ['webtoon:en.2154-1', 0, 'Episode 0 - Prologue'],
    ['webtoon:en.2154-2', 1, 'Episode 1'],
    ['webtoon:en.2154-3', 2, 'Episode 2'],
    ['webtoon:en.2154-4', 3, 'Episode 3'],
    ['webtoon:en.2154-312', 311, 'Episode 311 (Season 1 Finale)'],
    ['webtoon:en.2154-313', undefined, 'Season 1 Afterword'],
    ['webtoon:en.2154-314', 312, '(S2) Ep. 312 - Chapter 51, Colossal Story (1) (Season 2 Premiere)'],
    ['webtoon:en.2154-315', 313, '(S2) Ep. 313 - Chapter 51, Colossal Story (2)'],
  ])
  expect(media.episodes[0]).toMatchObject({
    mediaUri: 'webtoon:en.2154', unit: 'CHAPTER', access: 'NONE', language: 'en',
    url: 'https://www.webtoons.com/en/action/omniscient-reader/episode-0-prologue/viewer?title_no=2154&episode_no=1',
    releaseDate: '2020-08-19T00:00:21.000Z',
    thumbnails: [{ url: 'https://swebtoon-phinf.pstatic.net/20200806_96/1596690136926gY6OI_PNG/thumb_1596689731242215419.png' }],
  })
  expect(media.episodes.every((unit: any) => unit.access === 'NONE' && unit.episodeNumber === undefined && !unit.unitSequence)).toBe(true)
})

test('every edition the address names answers, each in its own language, whatever the viewer\'s', async () => {
  for (const language of ['ja', 'fr-FR']) {
    const { asked, init, media } = await ask({ uri: OMNISCIENT_READER, units: true }, RECORDED, language)
    expect(asked, language).toEqual(Object.values(EDITIONS).map(id => `${LIST}/${id}/episodes?pageSize=500`))
    expect(init, `${language}: the same requests for every viewer`).toEqual(asked.map(() => []))
    expect(media.uri, `${language}: the first edition that lists anything`).toBe('webtoon:de.2582')
    expect(media.handles.map((handle: any) => [handle.relation, handle.node.uri]), language).toEqual(
      ['en', 'es', 'fr', 'id', 'th', 'zh'].map(edition => ['SAME_AS', `webtoon:${edition}.${EDITIONS[edition]}`]))
    expect(media.handles[2].node.episodes.map((unit: any) => [unit.unitNumber, unit.language]), language).toEqual([[undefined, 'fr'], [1, 'fr'], [undefined, 'fr'], [312, 'fr'], [313, 'fr']])
  }
})

// recorded 2026-12-10: German and Spanish show `Ep.N` and `EP N`, and Indonesian, Thai and Chinese a leading count before
// the story's own `Ep.`, Thai's afterword as 311.5
test('every recorded edition numbers its chapters as the English one does, a season\'s afterword a special', async () => {
  const { media } = await ask({ uri: OMNISCIENT_READER, units: true }, RECORDED)
  const numbers = Object.fromEntries([media, ...media.handles.map((handle: any) => handle.node)].map(edition =>
    [edition.uri.slice(8, 10), edition.episodes.map((unit: any) => unit.unitNumber ?? unit.titles[0].title)]))
  const english = [0, 1, 2, 3, 311, 'Season 1 Afterword', 312, 313]
  expect(numbers).toEqual({
    de: [0, 1, 2, 3, 307, 308],
    en: english,
    es: [0, 1, 2, 3, 311, 'Epílogo de T1', 312, 313],
    fr: ['Prologue', 1, 'Fin de la saison 1 - Épisode spécial', 312, 313],
    id: [0, 1, 2, 3, 311, 'Penutup Season 1', 312, 313],
    th: [0, 1, 2, 3, 311, '311.5 บทส่งท้าย ซีซัน 1', 312, 313],
    zh: [0, 1, 2, 3, 11, 311, '第一季後記', 312, 313],
  })
  expect([media, ...media.handles.map((handle: any) => handle.node)].flatMap(edition => edition.episodes).some((unit: any) => unit.unitSequence), 'none by WEBTOON\'s own count').toBe(false)
})

// hand-made: a 500 and a 429, which no recording answered
test('an edition whose list fails is left out, as an unknown one is, and the others still answer', async () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {})
  const uri = 'ag:(anilist:119257,webtoon:en.2154,webtoon:th.2106)'
  for (const status of [500, 429]) {
    const thai = await ask({ uri, units: true }, { ...RECORDED, [`${LIST}/2106/episodes?pageSize=500`]: status })
    expect([thai.media.uri, thai.media.handles], `${status} on the Thai list`).toEqual(['webtoon:en.2154', []])
    const english = await ask({ uri, units: true }, { ...RECORDED, [`${LIST}/2154/episodes?pageSize=500`]: status })
    expect([english.media.uri, english.media.handles], `${status} on the English list`).toEqual(['webtoon:th.2106', []])
  }
  expect(error).toHaveBeenCalledTimes(4)
})

test('Tower of God reads its second page, and its restarting seasons are numbered by WEBTOON\'s own count', async () => {
  const { asked, media } = await ask({ uri: 'ag:(anilist:85143,webtoon:en.95)', units: true }, {
    [`${LIST}/95/episodes?pageSize=500`]: fixture('tower-of-god-1'),
    [`${LIST}/95/episodes?pageSize=500&cursor=501`]: fixture('tower-of-god-2'),
  })
  expect(asked).toEqual([`${LIST}/95/episodes?pageSize=500`, `${LIST}/95/episodes?pageSize=500&cursor=501`])
  expect(media.episodes.map((unit: any) => [unit.unitNumber, unit.unitSequence, unit.titles[0].title])).toEqual([
    [1, true, '[Season 1] Ep. 0'], [2, true, '[Season 1] Ep. 1 - 1F.Headon\'s Floor'], [79, true, '[Season 1] Ep. 78'],
    [80, true, '[Season 2] Ep. 0'], [81, true, '[Season 2] Ep. 1'], [501, true, '[Season 3] Ep. 83'],
    [502, true, '[Season 3] Ep. 84'], [653, true, '[Season 3] Ep. 235 (Season 3 Finale)'],
  ])
})

test('a list that never ends is read four pages and no more', async () => {
  const page = fixture('tower-of-god-1')
  const { asked, media } = await ask({ uri: 'webtoon:en.95', units: true }, {
    [`${LIST}/95/episodes?pageSize=500`]: page, [`${LIST}/95/episodes?pageSize=500&cursor=501`]: page,
  })
  expect(asked).toHaveLength(4)
  expect(media.episodes).toHaveLength(24)
})

// hand-made: a 500 on the second page, which the recordings never answered
test('a failed page answers nothing, rather than the pages before it', async () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {})
  const { asked, media } = await ask({ uri: 'webtoon:en.95', units: true }, {
    [`${LIST}/95/episodes?pageSize=500`]: fixture('tower-of-god-1'), [`${LIST}/95/episodes?pageSize=500&cursor=501`]: 500,
  })
  expect(asked).toHaveLength(2)
  expect(media).toBeNull()
  expect(error).toHaveBeenCalledOnce()
})

test('an unknown title and a 404 settle with no unit and no error', async () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {})
  // recorded: WEBTOON answers an unknown title 200 with no result
  expect((await ask({ uri: 'webtoon:en.999999999', units: true }, { [`${LIST}/999999999/episodes?pageSize=500`]: fixture('unknown-title') })).media).toBeNull()
  // hand-made: a 404, as a relay could answer
  const { asked, media } = await ask({ uri: 'webtoon:en.1', units: true }, {})
  expect(asked).toEqual([`${LIST}/1/episodes?pageSize=500`])
  expect(media).toBeNull()
  expect(error).not.toHaveBeenCalled()
})
