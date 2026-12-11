// A WEBTOON chapter's page read into its pictures, on the pages recorded signed out on 2026-12-11 and trimmed
// (tests/fixtures/webtoon/pages/README.md), answered as the browser rig answers them (tests/fake-fetch.ts), and on answers
// made by hand from them where WEBTOON was never seen to send one: no test reaches the site.
import { readFileSync } from 'node:fs'
import { expect, test, vi } from 'vite-plus/test'

import { pages } from '../../../../src/sources/webtoon/pages'
import { answer } from '../../../fake-fetch'

const fixture = (name: string) => readFileSync(new URL(`../../../fixtures/webtoon/pages/${name}.html`, import.meta.url), 'utf-8')

const READER = 'https://www.webtoons.com'
const built = (path: string, title: number, episode: number) => `${READER}/${path}/x/x/x/viewer?title_no=${title}&episode_no=${episode}`
const EN_315 = `${READER}/en/action/omniscient-reader/s2-ep-313-chapter-51-colossal-story-2/viewer?title_no=2154&episode_no=315`
const ZH_315 = `${READER}/zh-hant/fantasy/duzhe/313-ep51-%E6%B5%A9%E7%80%9A%E7%A5%9E%E8%A9%B12/viewer?title_no=2089&episode_no=315`

const redirect = (location: string) => () => new Response(null, { status: 301, headers: { location } })
const page = (body: string, status = 200) => () => new Response(body, { status })

/** Reads `id` with `handMade` answers by address over the recorded ones; records each request. */
const read = async (id: string, handMade: Record<string, () => Response> = {}, retry = false) => {
  const asked: unknown[][] = []
  const fetch = async (...args: [RequestInfo | URL, RequestInit?]) => {
    asked.push(args)
    const url = args[0] instanceof Request ? args[0].url : String(args[0])
    return handMade[url]?.() ?? (await answer(url))!
  }
  const chapter = await pages(id, fetch, retry)
  return { asked: asked.map(([url]) => url), init: asked.map(args => args.slice(1)), chapter }
}

const picturesOf = async (id: string) => {
  const { chapter } = await read(id)
  if (chapter.kind !== 'pictures') throw new Error(`${id}: ${chapter.kind}`)
  return chapter.pictures
}

// each recorded chapter: its id, its count, its widths in runs, its first and last picture, and the strip's length with
// every picture drawn 800 wide
const CHAPTERS = [
  ['en.2154-315', 146, [[800, 146]], [800, 1280], [800, 902], 186_502],
  ['en.2154-316', 145, [[800, 145]], [800, 1280], [800, 99], 184_419],
  ['fr.2175-315', 146, [[800, 146]], [800, 1280], [800, 902], 186_502],
  ['zh.2089-315', 239, [[690, 1], [800, 238]], [690, 690], [800, 840], 187_305],
  ['th.2106-315', 187, [[800, 187]], [800, 1000], [800, 502], 186_502],
  ['de.2582-309', 105, [[800, 105]], [800, 1240], [800, 758], 129_718],
  ['es.2208-315', 147, [[800, 147]], [800, 744], [800, 902], 187_246],
  ['id.2109-315', 165, [[800, 1], [700, 164]], [800, 880], [700, 169], 187_359],
  ['en.95-653', 140, [[700, 140]], [700, 1280], [700, 560], 203_977],
  ['en.485-1', 46, [[700, 46]], [700, 1197], [700, 771], 58_834],
] as const

const widthRuns = (pictures: { width: number }[]) => pictures.reduce<[number, number][]>((runs, { width }) => {
  const last = runs.at(-1)
  if (last?.[0] === width) last[1]++
  else runs.push([width, 1])
  return runs
}, [])

test('each recorded chapter: every picture in order with its size, the widths that differ inside one chapter included', async () => {
  for (const [id, count, widths, first, last, strip] of CHAPTERS) {
    const pictures = await picturesOf(id)
    expect([pictures.length, widthRuns(pictures)], id).toEqual([count, widths])
    expect([pictures[0], pictures.at(-1)].map(picture => [picture!.width, picture!.height]), id).toEqual([first, last])
    expect(Math.round(pictures.reduce((length, { width, height }) => length + height * 800 / width, 0)), id).toBe(strip)
  }
  // the size WEBTOON draws it at: this PNG is 900 by 895, drawn 800 wide (measured 2026-12-11)
  expect((await picturesOf('zh.2089-315'))[1]).toMatchObject({ width: 800, height: 795.5555555555555 })
})

test('the Spanish, Indonesian and Chinese editions open with WEBTOON\'s notice, one more picture of the strip', async () => {
  expect((await picturesOf('es.2208-315'))[0]!.url).toMatch(/\/5es_warning\.png\?type=opti$/)
  expect((await picturesOf('id.2109-315'))[0]!.url).toMatch(/\/6id_warning\.png\?type=opti$/)
  expect((await picturesOf('zh.2089-315'))[0]!.url).toMatch(/\/1tw_warning_v2\.png\?type=opti$/)
})

test('every picture is moved to WEBTOON\'s second picture host with its path and query: the addresses measured loading there', async () => {
  const PICTURE = /^https:\/\/swebtoon-phinf\.pstatic\.net\/\d{8}_\d+\/\w+_(?:JPEG|PNG)\/[^/?]+\?(type=q90|type=opti)$/
  const queries: Record<string, Record<string, number>> = {}
  for (const [id] of CHAPTERS) {
    for (const { url } of await picturesOf(id)) {
      const query = PICTURE.exec(url)?.[1] ?? url
      queries[id] = { ...queries[id], [query]: (queries[id]?.[query] ?? 0) + 1 }
    }
  }
  expect(queries).toEqual({
    'en.2154-315': { 'type=q90': 146 }, 'en.2154-316': { 'type=q90': 145 }, 'fr.2175-315': { 'type=q90': 146 }, 'zh.2089-315': { 'type=opti': 239 },
    'th.2106-315': { 'type=q90': 187 }, 'de.2582-309': { 'type=q90': 105 }, 'es.2208-315': { 'type=opti': 1, 'type=q90': 146 },
    'id.2109-315': { 'type=opti': 1, 'type=q90': 164 }, 'en.95-653': { 'type=q90': 140 }, 'en.485-1': { 'type=q90': 46 },
  })
  // each answered on that host with no Referer, or another site's (2026-12-11)
  const at = async (id: string, number: number) => (await picturesOf(id))[number - 1]!.url
  expect(await Promise.all([at('en.2154-315', 1), at('en.2154-315', 73), at('en.2154-315', 146), at('zh.2089-315', 2), at('th.2106-315', 1), at('en.95-653', 140), at('id.2109-315', 2)])).toEqual([
    'https://swebtoon-phinf.pstatic.net/20261114_27/1794611635453yh35E_JPEG/17946116354088005_Omniscient_Reader_Episode_313_0001.jpg?type=q90',
    'https://swebtoon-phinf.pstatic.net/20261114_195/1794611635503lA3uL_JPEG/17946116354834908_Omniscient_Reader_Episode_313_0073.jpg?type=q90',
    'https://swebtoon-phinf.pstatic.net/20261114_81/1794611633928vDn0Q_JPEG/17946116339084414_Omniscient_Reader_Episode_313_0146.jpg?type=q90',
    'https://swebtoon-phinf.pstatic.net/20261113_6/1794558427585kwhEe_PNG/17945584275407015_ORVP_313_001_01.png?type=opti',
    'https://swebtoon-phinf.pstatic.net/20261123_119/1795409856667JHXJW_JPEG/17954098566365205_0001.jpg?type=q90',
    'https://swebtoon-phinf.pstatic.net/20250120_218/17373457934477g826_JPEG/17373457934404134_Tower_of_God_Season3_-_235_The_Growing_Rift_2__final__0140.jpg?type=q90',
    'https://swebtoon-phinf.pstatic.net/20261125_181/17955980758244bXt5_JPEG/17955980757972522_Omniscient_Reader__Episode_313__Final__0001.jpg?type=q90',
  ])
})

test('the address is built from the id alone, the Chinese edition\'s path `zh-hant`, then the one its redirect names, with no header of stub\'s own', async () => {
  const PATHS: Record<string, string> = { en: 'en', fr: 'fr', zh: 'zh-hant', th: 'th', de: 'de', es: 'es', id: 'id' }
  for (const [id] of CHAPTERS) {
    const [, language, title, episode] = /^(\w+)\.(\d+)-(\d+)$/.exec(id)!
    const { asked, init } = await read(id)
    expect([asked[0], asked.length], id).toEqual([built(PATHS[language!]!, Number(title), Number(episode)), 2])
    expect(init, `${id}: every viewer's requests are the same`).toEqual([[], []])
  }
  expect((await read('en.2154-315')).asked).toEqual([built('en', 2154, 315), EN_315])
  expect((await read('zh.2089-315')).asked).toEqual([built('zh-hant', 2089, 315), ZH_315])
})

test('a recorded redirect is followed once, and a second is not: Bastard\'s old address redirects again, to its real one', async () => {
  const OLD = `${READER}/en/thriller/bastard/episode-1/viewer?title_no=485&episode_no=1`
  expect(await read('en.485-1', { [built('en', 485, 1)]: redirect(OLD) })).toMatchObject({ asked: [built('en', 485, 1), OLD], chapter: { kind: 'not-opened' } })
  expect((await read('en.485-1')).chapter.kind, 'the control: the built address, redirected once').toBe('pictures')
})

test('a redirect off www.webtoons.com, or naming no address, is not followed; an absolute one on it is', async () => {
  const path = EN_315.slice(READER.length)
  for (const location of [
    `https://m.webtoons.com${path}`, `http://www.webtoons.com${path}`, `https://www.webtoons.com.example${path}`,
    `blob:https://www.webtoons.com${path}`, `https://someone@www.webtoons.com${path}`, `https://www.webtoons.com:8443${path}`,
  ]) {
    expect(await read('en.2154-315', { [built('en', 2154, 315)]: redirect(location) }), location).toMatchObject({ asked: [built('en', 2154, 315)], chapter: { kind: 'not-opened' } })
  }
  const bare = () => new Response(null, { status: 302 })
  expect(await read('en.2154-315', { [built('en', 2154, 315)]: bare })).toMatchObject({ asked: [built('en', 2154, 315)], chapter: { kind: 'not-opened' } })
  // how WEBTOON writes it from its phone host (2026-12-11)
  expect(await read('en.2154-315', { [built('en', 2154, 315)]: redirect(EN_315) })).toMatchObject({ asked: [built('en', 2154, 315), EN_315], chapter: { kind: 'pictures' } })
})

test('a page naming another episode, or another title, is not opened', async () => {
  for (const other of ['omniscient-reader-en-316', 'omniscient-reader-fr-315']) {
    expect((await read('en.2154-315', { [EN_315]: page(fixture(other)) })).chapter, other).toEqual({ kind: 'not-opened' })
  }
})

test('WEBTOON\'s 404 is gone, for a Fast Pass chapter and one that never existed alike, and an id naming no chapter asks nothing', async () => {
  expect(await read('en.2154-317')).toEqual({ asked: [built('en', 2154, 317)], init: [[]], chapter: { kind: 'gone' } })
  // the built address of 99999 was not asked: its 404 was asked under the slug `x`
  const NEVER = `${READER}/en/action/omniscient-reader/x/viewer?title_no=2154&episode_no=99999`
  expect(await read('en.2154-99999', { [built('en', 2154, 99999)]: redirect(NEVER) })).toMatchObject({ asked: [built('en', 2154, 99999), NEVER], chapter: { kind: 'gone' } })
  for (const id of ['', 'en.2154', 'en.2154-', 'en.x-315', 'en.2154-315-1', 'english.2154-315']) {
    expect(await read(id), id).toEqual({ asked: [], init: [], chapter: { kind: 'gone' } })
  }
})

test('a page with no picture, or a picture with no size, is not opened', async () => {
  const listed = fixture('omniscient-reader-en-315')
  for (const [why, body] of [
    ['no picture list', listed.replace(/<div[^>]*id="_imageList">[\s\S]*?<\/div>/, '')],
    ['an empty one', listed.replace(/(id="_imageList">)[\s\S]*?(<\/div>)/, '$1$2')],
    ['WEBTOON\'s 404 page with a 200', fixture('not-found')],
    ['a picture with no height', listed.replace(' height="1280.0"', '')],
    ['a picture with no address', listed.replace(/ data-url="[^"]*"/, '')],
    ['a picture whose address is not an https one', listed.replace(/ data-url="[^"]*"/, ' data-url="x:@pictures.example/a.jpg"')],
  ]) {
    expect((await read('en.2154-315', { [EN_315]: page(body!) })).chapter, why).toEqual({ kind: 'not-opened' })
  }
})

test('a retry carries one throwaway parameter on both requests, and a first read none', async () => {
  const first = await read('en.2154-315')
  expect(first.asked.some(url => String(url).includes('_=')), 'a first read').toBe(false)
  const { asked, init, chapter } = await read('en.2154-315', {}, true)
  const token = new URL(String(asked[0])).searchParams.get('_')
  expect(token).toMatch(/^\w+$/)
  expect(asked).toEqual([`${built('en', 2154, 315)}&_=${token}`, `${EN_315}&_=${token}`])
  expect([init, chapter.kind]).toEqual([[[], []], 'pictures'])
})

test('two retries a minute apart never share their throwaway parameter, so the second is no cached failure', async () => {
  vi.useFakeTimers({ now: new Date('2026-12-11T00:00:00Z') })
  try {
    const tokenOf = async () => new URL(String((await read('en.2154-315', {}, true)).asked[0])).searchParams.get('_')
    const first = await tokenOf()
    vi.setSystemTime(new Date('2026-12-11T00:01:00Z'))
    expect(await tokenOf()).not.toBe(first)
  } finally {
    vi.useRealTimers()
  }
})

test('any other answer throws, at either step, as a fetch that fails does', async () => {
  const fail = (status: number) => page('', status)
  await expect(read('en.2154-315', { [built('en', 2154, 315)]: fail(500) })).rejects.toThrow('HTTP 500')
  await expect(read('en.2154-315', { [EN_315]: fail(503) })).rejects.toThrow('HTTP 503')
  await expect(read('en.2154-315', { [EN_315]: () => { throw new TypeError('Failed to fetch') } })).rejects.toThrow('Failed to fetch')
})
