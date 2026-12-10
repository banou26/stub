// Naver Webtoon's units, on episode lists recorded signed out on 2026-12-11 and trimmed
// (tests/fixtures/naver/README.md), through a fake `ctx.fetch`: no test reaches the site.
import { readFileSync } from 'node:fs'
import { beforeEach, expect, test, vi } from 'vite-plus/test'

import { resolvers } from '../../../../src/sources/naver/extractor'

const fixture = (name: string) => readFileSync(new URL(`../../../fixtures/naver/${name}`, import.meta.url), 'utf-8')

const NAVER = 'https://comic.naver.com'
const OMNISCIENT_READER = 'ag:(anilist:119257,naver:ko.747269,webtoon:en.2154)'
const ESTATE_DEVELOPER = 'naver:ko.777767'
const TRUE_BEAUTY = 'naver:ko.703846'

const windowOf = (titleId: number, sort: 'DESC' | 'ASC') => `${NAVER}/api/article/list?titleId=${titleId}&page=1&sort=${sort}`
const windowsOf = (titleId: number) => Object.fromEntries((['DESC', 'ASC'] as const).map(sort => [windowOf(titleId, sort), fixture(`list-${titleId}-${sort.toLowerCase()}.json`)]))

/** Every recorded answer, by its url: a number is a bare answer of that status, as 744081's newest window's. */
const RECORDED: Record<string, string | number> = { ...windowsOf(747269), ...windowsOf(777767), ...windowsOf(703846), [windowOf(744081, 'DESC')]: 404 }

/** Asks the source with `answers` by url, a number standing for a bare answer of that status, 404 for any other url. */
const ask = async (input: { uri: string, units?: boolean }, answers: Record<string, string | number> = RECORDED, language = 'en') => {
  const asked: unknown[][] = []
  const fetch = async (...args: unknown[]) => {
    asked.push(args)
    const answer = answers[String(args[0])] ?? 404
    return typeof answer === 'number' ? new Response(null, { status: answer }) : new Response(answer)
  }
  const { value } = await (resolvers.Subscription as any).media.subscribe(undefined, { input }, { fetch, language }).next()
  return { asked: asked.map(([url]) => String(url)), init: asked.map(args => args.slice(1)), media: value.media }
}

beforeEach(() => {
  vi.restoreAllMocks()
})

const rowsOf = (media: any) => media.episodes.map((unit: any) => [unit.unitNumber, unit.access, unit.titles[0].title])

test('nothing is asked without `units`, nor for an address with no Naver id', async () => {
  expect(await ask({ uri: OMNISCIENT_READER })).toMatchObject({ asked: [], media: null })
  expect(await ask({ uri: 'ag:(anilist:119257,webtoon:en.2154)', units: true })).toMatchObject({ asked: [], media: null })
  expect((await ask({ uri: OMNISCIENT_READER, units: true })).asked, 'the control').toHaveLength(2)
})

test('Omniscient Reader: its newest and first 20 rows, the free ones numbered as shown, the paid early ones above them, its afterword a special', async () => {
  for (const language of ['en', 'ko', 'ja']) {
    const { asked, init } = await ask({ uri: OMNISCIENT_READER, units: true }, RECORDED, language)
    expect(asked, language).toEqual([windowOf(747269, 'DESC'), windowOf(747269, 'ASC')])
    expect(init, `${language}: no header of the viewer's own, so every viewer shares one cached answer`).toEqual(asked.map(() => []))
  }
  const { media } = await ask({ uri: OMNISCIENT_READER, units: true })
  expect(media).toMatchObject({ uri: 'naver:ko.747269', scope: 'RUN', titles: [], covers: [], handles: [] })
  expect(media.episodeCount).toBeUndefined()
  // oldest first: the first window's rows, then the newest window's, its paid early rows last
  expect(rowsOf(media)).toEqual([
    [0, 'NONE', '000. 프롤로그'], [1, 'NONE', '001. Prologue 멸망한 세계에서 살아남는 세 가지 방법'], [2, 'NONE', '002. Ep.01 유료 서비스 시작 (1)'],
    [3, 'NONE', '003. Ep.01 유료 서비스 시작 (2)'], [11, 'NONE', '011. Ep.02 주인공 (5)'],
    [307, 'NONE', '307. Ep.50 독자의 설화 (9)'], [308, 'NONE', '308. Ep.50 독자의 설화 (10)'], [311, 'NONE', '311. Ep.50 독자의 설화 (13) (시즌1 마지막화)'],
    [undefined, 'NONE', '시즌1 후기 만화'], [312, 'NONE', '312. Ep.51 거대 설화 (1)'], [313, 'NONE', '313. Ep.51 거대 설화 (2)'], [314, 'NONE', '314. Ep.51 거대 설화 (3)'],
    [315, 'PAID', '315. Ep.51 거대 설화 (4)'], [316, 'PAID', '316. Ep.52 ■■ (1)'], [317, 'PAID', '317. Ep.52 ■■ (2)'], [318, 'PAID', '318. Ep.52 ■■ (3)'],
    [319, 'PAID', '319. Ep.53 구원의 마왕 (1)'],
  ])
  expect(media.episodes.some((unit: any) => unit.unitSequence || unit.episodeNumber !== undefined)).toBe(false)
  expect(media.episodes[0]).toMatchObject({
    uri: 'naver:ko.747269-1', mediaUri: 'naver:ko.747269', unit: 'CHAPTER', language: 'ko',
    url: `${NAVER}/webtoon/detail?titleId=747269&no=1`, releaseDate: '2020-05-26',
    thumbnails: [{ url: 'https://shared-comic.pstatic.net/thumb/webtoon/747269/1/thumbnail_202x120_6481fb1c-8d96-4d3a-9cd4-ddbaaab1c271.jpg' }],
  })
  expect(media.episodes.find((unit: any) => unit.unitNumber === 314)).toMatchObject({ url: `${NAVER}/webtoon/detail?titleId=747269&no=316`, releaseDate: '2026-12-08' })
  // a paid early row shows the days until it is free (`32일 후 무료`), which is no date
  const newest = media.episodes.at(-1)
  expect(newest).toMatchObject({ url: `${NAVER}/webtoon/detail?titleId=747269&no=321` })
  expect(newest.releaseDate).toBeUndefined()
  expect(media.episodes.filter((unit: any) => !unit.releaseDate).map((unit: any) => unit.unitNumber), 'only they').toEqual([315, 316, 317, 318, 319])
})

test('The Greatest Estate Developer: its `N화` titles, its first seven free, the rest read free by an account once a day, its afterword a special', async () => {
  const { asked, media } = await ask({ uri: ESTATE_DEVELOPER, units: true })
  expect(asked).toEqual([windowOf(777767, 'DESC'), windowOf(777767, 'ASC')])
  expect(media.uri).toBe(ESTATE_DEVELOPER)
  expect(rowsOf(media)).toEqual([
    [1, 'NONE', '1화'], [7, 'NONE', '7화'], [8, 'ACCOUNT', '8화'], [20, 'ACCOUNT', '20화'],
    [204, 'ACCOUNT', '204화'], [210, 'ACCOUNT', '210화 - 최종화'], [221, 'ACCOUNT', '221화 - 하비엘과 로이드上'],
    [222, 'ACCOUNT', '222화 - 하비엘과 로이드下 - 완'], [undefined, 'ACCOUNT', '후기'],
  ])
  expect(media.episodes.find((unit: any) => unit.unitNumber === 222)).toMatchObject({ url: `${NAVER}/webtoon/detail?titleId=777767&no=227`, releaseDate: '2026-03-05' })
})

// its newest window all side stories, 외전, counted on their own past the first window's 19화
test('True Beauty: its prologue is chapter 0, its `N화` titles chapters N, every side story a special, and from 19화 on read free by an account once a day', async () => {
  const { asked, media } = await ask({ uri: TRUE_BEAUTY, units: true })
  expect(asked).toEqual([windowOf(703846, 'DESC'), windowOf(703846, 'ASC')])
  expect(rowsOf(media)).toEqual([
    [0, 'NONE', '프롤로그'], [1, 'NONE', '1화'], [2, 'NONE', '2화'], [9, 'NONE', '9화'], [10, 'NONE', '10화'], [18, 'NONE', '18화'], [19, 'ACCOUNT', '19화'],
    [undefined, 'ACCOUNT', '외전-14화 [주영ep]'], [undefined, 'ACCOUNT', '외전-17화 [서준ep]'], [undefined, 'ACCOUNT', '외전-19화[희연ep]'],
    [undefined, 'ACCOUNT', '외전-20화[희연ep]'], [undefined, 'ACCOUNT', '외전-29화[희경ep]'], [undefined, 'ACCOUNT', '외전-31화[서준수호ep]'],
    [undefined, 'ACCOUNT', '외전-32화[서준수호ep]'], [undefined, 'ACCOUNT', '외전 마지막화+후기'],
  ])
})

// hand-made: Omniscient Reader's charged rows answered with no daily pass, and The Greatest Estate Developer's with one
test('a charged row is bought where its title has no daily pass, and a paid early row is bought where it has one', async () => {
  const flip = (titleId: number, change: (list: any) => void) => Object.fromEntries((['DESC', 'ASC'] as const).map(sort => {
    const list = JSON.parse(fixture(`list-${titleId}-${sort.toLowerCase()}.json`))
    change(list)
    return [windowOf(titleId, sort), JSON.stringify(list)]
  }))
  const estate = await ask({ uri: ESTATE_DEVELOPER, units: true }, flip(777767, list => { list.dailyPass = false }))
  expect(estate.media.episodes.map((unit: any) => unit.access)).toEqual(['NONE', 'NONE', ...Array.from({ length: 7 }, () => 'PAID')])
  const omniscient = await ask({ uri: OMNISCIENT_READER, units: true }, flip(747269, list => { list.dailyPass = true }))
  expect(omniscient.media.episodes.filter((unit: any) => unit.access !== 'NONE').map((unit: any) => [unit.unitNumber, unit.access])).toEqual(
    [315, 316, 317, 318, 319].map(number => [number, 'PAID']))
})

// hand-made: no recorded row lacks a picture
test('a row with an empty or no `thumbnailUrl` has no picture, and its title still lists every row', async () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {})
  const list = JSON.parse(fixture('list-747269-asc.json'))
  list.articleList[0].thumbnailUrl = ''
  delete list.articleList[1].thumbnailUrl
  const { media } = await ask({ uri: OMNISCIENT_READER, units: true }, { ...RECORDED, [windowOf(747269, 'ASC')]: JSON.stringify(list) })
  expect(media.episodes).toHaveLength(17)
  expect(media.episodes.slice(0, 3).map((unit: any) => [unit.titles[0].title, unit.thumbnails])).toEqual([
    ['000. 프롤로그', []], ['001. Prologue 멸망한 세계에서 살아남는 세 가지 방법', []],
    ['002. Ep.01 유료 서비스 시작 (1)', [{ url: expect.stringMatching(/^https:\/\/shared-comic\.pstatic\.net\/thumb\/webtoon\/747269\/3\//) }]],
  ])
  expect(error).not.toHaveBeenCalled()
})

// hand-made: an address naming both recorded titles
test('each title an address names answers once, the others as SAME_AS handles with their own units', async () => {
  const { asked, media } = await ask({ uri: `ag:(anilist:1,${ESTATE_DEVELOPER},naver:ko.747269)`, units: true })
  expect(asked).toHaveLength(4)
  expect(media.uri).toBe('naver:ko.747269')
  expect(media.episodes).toHaveLength(17)
  expect(media.handles.map((handle: any) => [handle.relation, handle.node.uri, handle.node.episodes.length])).toEqual([['SAME_AS', ESTATE_DEVELOPER, 9]])
})

// recorded: title 744081, whose newest window answered 404 with an empty body; its first, never asked, answers 404 here
test('a rotted link settles with no unit and no error, and the other title still answers', async () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {})
  const { asked, media } = await ask({ uri: 'naver:ko.744081', units: true })
  expect(asked).toEqual([windowOf(744081, 'DESC'), windowOf(744081, 'ASC')])
  expect(media).toMatchObject({ uri: 'naver:ko.744081', episodes: [] })
  const both = await ask({ uri: 'ag:(naver:ko.744081,naver:ko.747269)', units: true })
  expect([both.media.uri, both.media.episodes.length, both.media.handles[0].node.uri, both.media.handles[0].node.episodes.length]).toEqual(['naver:ko.744081', 0, 'naver:ko.747269', 17])
  expect(error).not.toHaveBeenCalled()
})

// hand-made: a 404 on each window in turn, and a 500 on the first, which no recording answered
test('a title one of whose windows is gone lists no unit, and a failed window answers nothing, not even the other title', async () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {})
  for (const sort of ['DESC', 'ASC'] as const) {
    const { media } = await ask({ uri: OMNISCIENT_READER, units: true }, { ...RECORDED, [windowOf(747269, sort)]: 404 })
    expect(media.episodes, sort).toEqual([])
  }
  expect(error).not.toHaveBeenCalled()
  const { media } = await ask({ uri: `ag:(${ESTATE_DEVELOPER},naver:ko.747269)`, units: true }, { ...RECORDED, [windowOf(747269, 'ASC')]: 500 })
  expect(media).toBeNull()
  expect(error).toHaveBeenCalledOnce()
})
