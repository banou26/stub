// The shared reader's units, on episode pages and lists recorded signed out on 2026-12-08 and trimmed
// (tests/fixtures/gigaviewer/README.md), through a fake `ctx.fetch`: no test reaches a site.
import { readFileSync } from 'node:fs'
import { beforeEach, expect, test, vi } from 'vite-plus/test'

const fixture = (name: string) => readFileSync(new URL(`../../../fixtures/gigaviewer/${name}`, import.meta.url), 'utf-8')

const JUMPPLUS = 'https://shonenjumpplus.com'
const PART_1 = '10834108156650024834'
const PART_2 = '3270375685341574016'
const CHAINSAW_MAN = `ag:(anilist:105778,jumpplus:ja.e${PART_1},jumpplus:ja.e${PART_2},mal:116778)`
const LOOK_BACK = '3269754496401369355'

const windowsOf = (host: string, site: string, series: string) => Object.fromEntries(['desc', 'asc'].map(order => [
  `${host}/api/viewer/pagination_readable_products?type=episode&aggregate_id=${series}&sort_order=${order}&offset=0`,
  fixture(`${site}-list-${series}-${order}.json`),
]))

/** Every recorded answer, by the url it answers. */
const RECORDED: Record<string, string> = {
  [`${JUMPPLUS}/episode/${PART_1}`]: fixture(`jumpplus-episode-${PART_1}.html`),
  [`${JUMPPLUS}/episode/${PART_2}`]: fixture(`jumpplus-episode-${PART_2}.html`),
  ...windowsOf(JUMPPLUS, 'jumpplus', '10834108156650024830'),
  ...windowsOf(JUMPPLUS, 'jumpplus', '3270375685341574005'),
  'https://comic-days.com/episode/13933686331689344668': fixture('comicdays-episode-13933686331689344668.html'),
  ...windowsOf('https://comic-days.com', 'comicdays', '13933686331689337750'),
  'https://www.sunday-webry.com/episode/12207421983745504350': fixture('sundaywebry-episode-12207421983745504350.html'),
  ...windowsOf('https://www.sunday-webry.com', 'sundaywebry', '12207421983745469823'),
  [`${JUMPPLUS}/episode/${LOOK_BACK}`]: fixture(`jumpplus-episode-${LOOK_BACK}.html`),
  ...windowsOf(JUMPPLUS, 'jumpplus', '3269754496401369347'),
}

let sources: typeof import('../../../../src/sources/gigaviewer/extractor').sources

beforeEach(async () => {
  // each test starts from a new tab, with no series read yet
  vi.resetModules()
  vi.restoreAllMocks()
  ;({ sources } = await import('../../../../src/sources/gigaviewer/extractor'))
})

/** Asks the `origin` site's source with `answers` by url, a number standing for a bare answer of that status, 404 for any other url. */
const ask = async (origin: string, input: { uri: string, units?: boolean }, answers: Record<string, string | number> = RECORDED) => {
  const asked: unknown[][] = []
  const fetch = async (...args: unknown[]) => {
    asked.push(args)
    const answer = answers[String(args[0])] ?? 404
    return typeof answer === 'number' ? new Response(null, { status: answer }) : new Response(answer)
  }
  const source = sources.find(source => source.origin === origin)!
  const { value } = await (source.resolvers.Subscription as any).media.subscribe(undefined, { input }, { fetch, language: 'en' }).next()
  return { asked: asked.map(([url]) => String(url)).sort(), init: asked.map(args => args.slice(1)), media: value.media }
}

const rowsOf = (media: any) => media.episodes.map((unit: any) => [unit.unitNumber, unit.access, unit.titles[0].title])

test('one source per site of the shared reader, each under its own origin, name and host', () => {
  expect(sources.map(source => [source.origin, source.name, source.originUrl, source.isApiOnly])).toEqual([
    ['jumpplus', 'Shonen Jump+', 'https://shonenjumpplus.com', false],
    ['comicdays', 'Comic Days', 'https://comic-days.com', false],
    ['sundaywebry', 'Sunday Webry', 'https://www.sunday-webry.com', false],
    ['tonarinoyj', 'Tonari no Young Jump', 'https://tonarinoyj.jp', false],
    ['comicaction', 'Comic Action', 'https://comic-action.com', false],
    ['kuragebunch', 'Kurage Bunch', 'https://kuragebunch.com', false],
    ['comiczenon', 'Comic Zenon', 'https://comic-zenon.com', false],
    ['magcomi', 'MAGCOMI', 'https://magcomi.com', false],
    ['comictrail', 'Comic Trail', 'https://comic-trail.com', false],
    ['feelweb', 'FEEL web', 'https://feelweb.jp', false],
    ['ichicomi', 'Ichijin Plus', 'https://ichicomi.com', false],
  ])
})

test('nothing is asked without `units`, nor of a site the address names no id of', async () => {
  expect(await ask('jumpplus', { uri: CHAINSAW_MAN })).toMatchObject({ asked: [], media: null })
  expect(await ask('comicdays', { uri: CHAINSAW_MAN, units: true })).toMatchObject({ asked: [], media: null })
  expect((await ask('jumpplus', { uri: CHAINSAW_MAN, units: true })).asked, 'the control').toHaveLength(6)
})

test('Chainsaw Man\'s two parts arrive as one answer: each episode page gives its series, then its newest and first 50', async () => {
  const { asked, init, media } = await ask('jumpplus', { uri: CHAINSAW_MAN, units: true })
  expect(asked).toEqual(Object.keys(RECORDED).filter(url => url.startsWith(JUMPPLUS) && !url.includes(LOOK_BACK) && !url.includes('3269754496401369347')).sort())
  expect(init, 'no header of the viewer\'s own, so every viewer shares one cached answer').toEqual(asked.map(() => []))
  expect(media).toMatchObject({ uri: `jumpplus:ja.e${PART_1}`, scope: 'RUN', titles: [], covers: [] })
  expect(media.episodeCount).toBeUndefined()
  // part 1: the first three free, the rest rented for points; the two windows overlap on 48 to 50, each listed once
  expect(rowsOf(media)).toEqual([
    [1, 'NONE', '第1話 犬とチェンソー'], [2, 'NONE', '第2話 ポチタの行方'], [3, 'NONE', '第3話 東京到着'], [4, 'PAID', '第4話 力'],
    [48, 'PAID', '第48話 ボンボンボン'], [49, 'PAID', '第49話 サメハリケーン'], [50, 'PAID', '第50話 シャークネード'],
    [96, 'PAID', '第96話 こんな味'], [97, 'PAID', '第97話 愛・ラブ・チェンソー'],
  ])
  expect(media.episodes[0]).toMatchObject({
    uri: `jumpplus:ja.e${PART_1}-${PART_1}`, mediaUri: `jumpplus:ja.e${PART_1}`, unit: 'CHAPTER', language: 'ja',
    url: `${JUMPPLUS}/episode/${PART_1}`, releaseDate: '2019-04-08T03:00:00Z',
    thumbnails: [{ url: JSON.parse(RECORDED[`${JUMPPLUS}/api/viewer/pagination_readable_products?type=episode&aggregate_id=10834108156650024830&sort_order=asc&offset=0`]!)[0].thumbnail_uri }],
  })
  expect(media.episodes[0].thumbnails[0].url, 'the shared reader\'s picture host').toMatch(/^https:\/\/cdn-scissors\.gigaviewer\.com\//)
  // part 2, the other series, as a SAME_AS handle with its own units
  expect(media.handles.map((handle: any) => [handle.relation, handle.node.uri])).toEqual([['SAME_AS', `jumpplus:ja.e${PART_2}`]])
  expect(rowsOf(media.handles[0].node).map(([number, access]: unknown[]) => [number, access])).toEqual([
    [98, 'NONE'], [99, 'NONE'], [100, 'PAID'], [147, 'PAID'], [183, 'PAID'], [231, 'PAID'], [232, 'PAID'],
  ])
  expect(media.handles[0].node.episodes[0].mediaUri).toBe(`jumpplus:ja.e${PART_2}`)
})

// hand-made: AniList linking two episodes of one part, the second answered with the first's recorded page
test('two links into one series answer it once', async () => {
  const second = `${JUMPPLUS}/episode/10834108156650038712`
  const { asked, media } = await ask('jumpplus', { uri: `ag:(jumpplus:ja.e${PART_1},jumpplus:ja.e10834108156650038712)`, units: true }, {
    ...RECORDED, [second]: RECORDED[`${JUMPPLUS}/episode/${PART_1}`]!,
  })
  expect(asked.filter(url => url.includes('pagination'))).toHaveLength(2)
  expect(media.uri).toBe(`jumpplus:ja.e${PART_1}`)
  expect(media.episodes).toHaveLength(9)
  expect(media.handles).toEqual([])
})

test('Comic Days: kanji numerals, and a chapter in three parts numbered on its first', async () => {
  const { media } = await ask('comicdays', { uri: 'ag:(comicdays:ja.e13933686331689344668)', units: true })
  expect(rowsOf(media)).toEqual([
    [1, 'NONE', '第一話'], [2, 'NONE', '第二話'], [15, 'NONE', '第十五話'],
    [16, 'NONE', '【第十六話(1)】'], [undefined, 'NONE', '【第十六話(2)】'], [undefined, 'NONE', '【第十六話(3)】'], [17, 'NONE', '【第十七話(1)】'],
    [59, 'NONE', '【第五十九話(1)】'], [undefined, 'NONE', '【第五十九話(2)】'], [undefined, 'NONE', '【第五十九話(3)】'],
    [62, 'PAID', '【第六十二話(1)】'], [undefined, 'PAID', '【第六十二話(2)】'], [undefined, 'PAID', '【第六十二話(3)】'],
  ])
})

test('Sunday Webry: the chapters it no longer offers are left out, and its bonus is a special', async () => {
  const { media } = await ask('sundaywebry', { uri: 'sundaywebry:ja.e12207421983745504350', units: true })
  expect(rowsOf(media)).toEqual([[1, 'NONE', '第1話 もう一度'], [2, 'NONE', '第2話 ほころび'], [3, 'NONE', '第3話 負けず嫌い'], [undefined, 'NONE', 'おまけ']])
})

// recorded 2026-12-10: Look Back's page names its series, whose windows list its one chapter, which shows no number
test('a one-shot lists its one chapter, a special', async () => {
  const { media } = await ask('jumpplus', { uri: `ag:(anilist:136807,jumpplus:ja.e${LOOK_BACK})`, units: true })
  expect(rowsOf(media)).toEqual([[undefined, 'NONE', 'ルックバック']])
})

// hand-made: the page of an episode in no series, which no recorded page is
test('an episode page naming no series settles with no unit and no error, and is not read again', async () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {})
  const page = RECORDED[`${JUMPPLUS}/episode/${LOOK_BACK}`]!.replace(/&quot;series&quot;:\{[^}]*\}/, '&quot;series&quot;:null')
  const answers = { ...RECORDED, [`${JUMPPLUS}/episode/${LOOK_BACK}`]: page }
  expect(page, 'the control: the series is gone').not.toContain('3269754496401369347')
  expect(await ask('jumpplus', { uri: `jumpplus:ja.e${LOOK_BACK}`, units: true }, answers)).toMatchObject({ asked: [`${JUMPPLUS}/episode/${LOOK_BACK}`], media: null })
  expect(await ask('jumpplus', { uri: `jumpplus:ja.e${LOOK_BACK}`, units: true }, answers)).toMatchObject({ asked: [], media: null })
  expect(error).not.toHaveBeenCalled()
})

// hand-made: no recorded row is rentable for a free ticket
test('a chapter rentable for a ticket needs an account', async () => {
  const listed = JSON.parse(RECORDED[`${JUMPPLUS}/api/viewer/pagination_readable_products?type=episode&aggregate_id=3270375685341574005&sort_order=asc&offset=0`]!)
  listed[2].purchase_info.rentable_via_ticket = true
  const { media } = await ask('jumpplus', { uri: `jumpplus:ja.e${PART_2}`, units: true }, {
    ...RECORDED, [`${JUMPPLUS}/api/viewer/pagination_readable_products?type=episode&aggregate_id=3270375685341574005&sort_order=asc&offset=0`]: JSON.stringify(listed),
  })
  expect(rowsOf(media).slice(0, 4).map(([number, access]: unknown[]) => [number, access])).toEqual([[98, 'NONE'], [99, 'NONE'], [100, 'ACCOUNT'], [147, 'PAID']])
})

test('an episode\'s series is read once a tab', async () => {
  await ask('jumpplus', { uri: CHAINSAW_MAN, units: true })
  const { asked, media } = await ask('jumpplus', { uri: CHAINSAW_MAN, units: true })
  expect(asked.filter(url => url.includes('/episode/'))).toEqual([])
  expect(media.handles).toHaveLength(1)
})

// hand-made: a 500 on an episode page
test('an episode page that failed is read again on the next ask', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  expect((await ask('jumpplus', { uri: `jumpplus:ja.e${PART_2}`, units: true }, { ...RECORDED, [`${JUMPPLUS}/episode/${PART_2}`]: 500 })).media).toBeNull()
  const { asked, media } = await ask('jumpplus', { uri: `jumpplus:ja.e${PART_2}`, units: true })
  expect(asked).toContain(`${JUMPPLUS}/episode/${PART_2}`)
  expect(media.episodes).toHaveLength(7)
})

// recorded: Shonen Jump+ answers an unknown episode 404; the test answers a bare 404
test('a rotted link settles with no unit and no error, and leaves the other part answered', async () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {})
  expect(await ask('jumpplus', { uri: 'jumpplus:ja.e1', units: true })).toEqual({ asked: [`${JUMPPLUS}/episode/1`], init: [[]], media: null })
  const { media } = await ask('jumpplus', { uri: `ag:(jumpplus:ja.e1,jumpplus:ja.e${PART_2})`, units: true })
  expect(media.uri).toBe(`jumpplus:ja.e${PART_2}`)
  expect(media.episodes).toHaveLength(7)
  expect(error).not.toHaveBeenCalled()
})

// hand-made: a 404 on part 2's newest window, then on its first
test('a part one of whose windows is gone lists no unit, rather than the other window alone', async () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {})
  for (const order of ['desc', 'asc']) {
    const { media } = await ask('jumpplus', { uri: CHAINSAW_MAN, units: true }, {
      ...RECORDED, [`${JUMPPLUS}/api/viewer/pagination_readable_products?type=episode&aggregate_id=3270375685341574005&sort_order=${order}&offset=0`]: 404,
    })
    expect(media.episodes, order).toHaveLength(9)
    expect(media.handles[0].node.episodes, order).toEqual([])
  }
  expect(error).not.toHaveBeenCalled()
})

// hand-made: a 500 on part 2's first window, which the recordings never answered
test('a failed window answers nothing, not even the other part', async () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {})
  const { media } = await ask('jumpplus', { uri: CHAINSAW_MAN, units: true }, {
    ...RECORDED, [`${JUMPPLUS}/api/viewer/pagination_readable_products?type=episode&aggregate_id=3270375685341574005&sort_order=asc&offset=0`]: 500,
  })
  expect(media).toBeNull()
  expect(error).toHaveBeenCalledOnce()
})
