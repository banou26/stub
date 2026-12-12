// A Naver Webtoon chapter's page read into its pictures, on the pages recorded signed out on 2026-12-11 UTC and trimmed
// (tests/fixtures/naver/pages/README.md), and on answers made by hand from them where Naver was never seen to send one:
// no test reaches the site.
import { readFileSync } from 'node:fs'
import { expect, test, vi } from 'vite-plus/test'

import { chapterOf } from '../../../../src/sources/naver/address'
import { pages } from '../../../../src/sources/naver/pages'

const fixture = (name: string) => readFileSync(new URL(`../../../fixtures/naver/pages/${name}`, import.meta.url), 'utf-8')

const RECORDED: Record<string, { status: number, page?: string, location?: string }> = JSON.parse(fixture('answers.json'))

const at = (title: number, no: number) => `https://comic.naver.com/webtoon/detail?titleId=${title}&no=${no}`
const OR_316 = at(747269, 316)

const redirect = (location: string) => () => new Response(null, { status: 301, headers: { location } })
const page = (body: string, status = 200) => () => new Response(body, { status })

/**
 * Reads `id` with `handMade` answers by address over the recorded ones, either answered as the address without its
 * throwaway `_`, as Naver answered `_=r1` (the README); records each request.
 */
const read = async (id: string, handMade: Record<string, () => Response> = {}, retry = false) => {
  const asked: unknown[][] = []
  const fetch = async (...args: [RequestInfo | URL, RequestInit?]) => {
    asked.push(args)
    const url = new URL(args[0] instanceof Request ? args[0].url : String(args[0]))
    url.searchParams.delete('_')
    const made = handMade[url.href]
    if (made) return made()
    const recorded = RECORDED[url.href]
    if (!recorded) throw new TypeError(`no recorded answer for ${url.href}`)
    return new Response(recorded.page ? fixture(recorded.page) : null, { status: recorded.status, headers: recorded.location ? { location: recorded.location } : {} })
  }
  const chapter = await pages(id, fetch, retry)
  return { asked: asked.map(([url]) => String(url)), init: asked.map(args => args.slice(1)), chapter }
}

const picturesOf = async (id: string, handMade?: Record<string, () => Response>) => {
  const { chapter } = await read(id, handMade)
  if (chapter.kind !== 'pictures') throw new Error(`${id}: ${chapter.kind}`)
  return chapter
}

const OR_316_PAGE = fixture('omniscient-reader-316.html')
const FIRST_SRC = 'src="https://image-comic.pstatic.net/webtoon/747269/316/'

// each recorded chapter: its id, its count, and what its page names beside its pictures
const CHAPTERS = [
  ['ko.747269-316', 100, { previous: 'naver:ko.747269-315', next: 'naver:ko.747269-317', nextLocked: true, title: '314. Ep.51 거대 설화 (3)' }],
  ['ko.747269-314', 99, { previous: 'naver:ko.747269-313', next: 'naver:ko.747269-315', nextLocked: false, title: '312. Ep.51 거대 설화 (1)' }],
  ['ko.183559-654', 110, { previous: 'naver:ko.183559-653', next: undefined, nextLocked: false, title: '3부 235화' }],
  ['ko.777767-1', 106, { previous: undefined, next: 'naver:ko.777767-2', nextLocked: false, title: '1화' }],
  ['ko.703846-19', 61, { previous: 'naver:ko.703846-18', next: 'naver:ko.703846-20', nextLocked: true, title: '18화' }],
  ['ko.183559-100', 29, { previous: 'naver:ko.183559-99', next: 'naver:ko.183559-101', nextLocked: false, title: '2부 19화' }],
  ['ko.183559-2', 5, { previous: 'naver:ko.183559-1', next: 'naver:ko.183559-3', nextLocked: false, title: '1화' }],
] as const

test('each recorded chapter: every picture in order, moved to shared-comic.pstatic.net/thumb/ with its path, 690 by 1600 and not exact', async () => {
  for (const [id, count] of CHAPTERS) {
    const [, title, no] = /^ko\.(\d+)-(\d+)$/.exec(id)!
    const { pictures } = await picturesOf(id)
    expect(pictures.length, id).toBe(count)
    pictures.forEach(({ url, ...size }, index) => {
      expect(url, `${id} picture ${index + 1}`).toMatch(new RegExp(`^https://shared-comic\\.pstatic\\.net/thumb/webtoon/${title}/${no}/\\d{14}_[\\da-f]{32}_IMAG01_${index + 1}\\.jpg$`, 'i'))
      expect(size, `${id} picture ${index + 1}`).toEqual({ width: 690, height: 1600, exact: false })
    })
  }
})

test('the addresses measured loading there with no Referer, or another site\'s, are the ones read', async () => {
  const pictureAt = async (id: string, number: number) => (await picturesOf(id)).pictures[number - 1]!.url
  const THUMB = 'https://shared-comic.pstatic.net/thumb/webtoon'
  expect(await Promise.all([
    pictureAt('ko.747269-316', 1), pictureAt('ko.747269-316', 100), pictureAt('ko.777767-1', 50), pictureAt('ko.183559-2', 1),
    pictureAt('ko.183559-2', 2), pictureAt('ko.183559-2', 5), pictureAt('ko.183559-654', 50), pictureAt('ko.703846-19', 30),
    pictureAt('ko.183559-100', 1), pictureAt('ko.183559-100', 2), pictureAt('ko.183559-100', 29),
  ])).toEqual([
    `${THUMB}/747269/316/20261022122322_f2bc653f9a9bd2ada793a931a15f7ba1_IMAG01_1.jpg`,
    `${THUMB}/747269/316/20261022122322_f2bc653f9a9bd2ada793a931a15f7ba1_IMAG01_100.jpg`,
    `${THUMB}/777767/1/20210805211250_1631b44ebf8ee578f2d54ebe87e7d2be_IMAG01_50.jpg`,
    `${THUMB}/183559/2/20200224160711_5741f8c43bbf7235a1e0af70357fd9c7_IMAG01_1.jpg`,
    `${THUMB}/183559/2/20200224160711_c46a02d9db2843c960be80a9d1c06156_IMAG01_2.jpg`,
    `${THUMB}/183559/2/20200224160712_7bd463325852a38f00e80a1a47d25371_IMAG01_5.jpg`,
    `${THUMB}/183559/654/20241206201352_61f0d31577a0f65b03e38649f4328446_IMAG01_50.jpg`,
    `${THUMB}/703846/19/20190211162230_6b216bce422392698a7d8edea543434b_IMAG01_30.jpg`,
    `${THUMB}/183559/100/20200224161555_3ffaf6ac027edb13b47875592c4f3f0a_IMAG01_1.jpg`,
    `${THUMB}/183559/100/20200224161556_618f7ac80bf502110a9401abc49d95f6_IMAG01_2.jpg`,
    `${THUMB}/183559/100/20200224161605_c67ba7aada42aa8d6ae52753900880ee_IMAG01_29.jpg`,
  ])
})

test('each page\'s own title and neighbours in Naver\'s order, as uris, `no: \'\'` naming none, and whether the next is charged', async () => {
  for (const [id, , named] of CHAPTERS) {
    const { kind, pictures, list, ...rest } = await picturesOf(id)
    expect(rest, id).toEqual(named)
  }
})

test('the music and the age rating beside the pictures are not read, and nothing is ever on image-comic.pstatic.net', async () => {
  const OR_314_PAGE = fixture('omniscient-reader-314.html')
  expect(OR_314_PAGE).toMatch(/<audio id="bgmPlayer">\s*<source src="https:\/\/image-comic\.pstatic\.net\/bgsound\/[^"]+\.mp3" \/>/)
  expect(fixture('the-greatest-estate-developer-1.html')).toContain('src="https://image-comic.pstatic.net/static/agerate/age_all_white.jpg"')
  for (const [id] of CHAPTERS) {
    const { pictures } = await picturesOf(id)
    expect(pictures.filter(({ url }) => !url.startsWith('https://shared-comic.pstatic.net/thumb/webtoon/')), id).toEqual([])
  }
})

test('the address is built from the id alone, one request with no header of stub\'s own, and an id naming no chapter asks nothing', async () => {
  expect(chapterOf('ko.747269-316')).toEqual({ language: 'ko', title: '747269', no: '316', address: OR_316 })
  for (const [id] of CHAPTERS) {
    const [, title, no] = /^ko\.(\d+)-(\d+)$/.exec(id)!
    expect(await read(id), id).toMatchObject({ asked: [at(Number(title), Number(no))], init: [[]] })
  }
  for (const id of ['', 'ko.747269', 'ko.747269-', 'ko.x-316', 'ko.747269-316-1', 'korean.747269-316', 'ko.747269-316:extra']) {
    expect(await read(id), id).toEqual({ asked: [], init: [], chapter: { kind: 'gone' } })
  }
})

test('a retry carries one throwaway parameter, a first read none, and two retries a minute apart never share it', async () => {
  expect((await read('ko.747269-316')).asked).toEqual([OR_316])
  vi.useFakeTimers({ now: new Date('2026-12-12T00:00:00Z') })
  try {
    const first = await read('ko.747269-316', {}, true)
    vi.setSystemTime(new Date('2026-12-12T00:01:00Z'))
    const second = await read('ko.747269-316', {}, true)
    const [one, two] = [first, second].map(({ asked }) => new URL(asked[0]!).searchParams.get('_'))
    expect(one).toMatch(/^\w+$/)
    expect(two).not.toBe(one)
    expect([first.asked, first.init, first.chapter.kind]).toEqual([[`${OR_316}&_=${one}`], [[]], 'pictures'])
  } finally {
    vi.useRealTimers()
  }
})

test('every redirect is not opened and never followed: a paid early chapter, a charged one, one that never existed, a work for adults', async () => {
  for (const [id, address] of [
    ['ko.747269-321', at(747269, 321)], ['ko.777767-8', at(777767, 8)], ['ko.747269-99999', at(747269, 99999)], ['ko.846109-1', at(846109, 1)],
  ]) {
    expect(RECORDED[address!]?.status, id).toBe(302)
    expect(await read(id!), id).toEqual({ asked: [address], init: [[]], chapter: { kind: 'not-opened' } })
  }
  // to the chapter's own address too
  expect(await read('ko.747269-316', { [OR_316]: redirect(OR_316) })).toMatchObject({ asked: [OR_316], chapter: { kind: 'not-opened' } })
  expect((await read('ko.747269-316')).chapter.kind, 'the control').toBe('pictures')
})

test('a page naming another chapter or another title, naming none, the phone page, or one with no picture is not opened', async () => {
  const withoutArticle = OR_316_PAGE.replace(/^\s*article: .*\n/m, '')
  const anotherTitle = OR_316_PAGE.replace('titleId: 747269,', 'titleId: 747270,')
  const noPicture = OR_316_PAGE.replace(/<img\b[^>]*>\n?/g, '')
  for (const [why, body] of [
    ['another chapter of the title', fixture('omniscient-reader-314.html')],
    ['another title', fixture('true-beauty-19.html')],
    ['another titleId', anotherTitle],
    ['no article', withoutArticle],
    ['the phone page', fixture('omniscient-reader-316-phone.html')],
    ['no picture', noPicture],
  ]) {
    expect(body, why).not.toBe(OR_316_PAGE)
    expect((await read('ko.747269-316', { [OR_316]: page(body!) })).chapter, why).toEqual({ kind: 'not-opened' })
  }
  expect((await read('ko.747269-316', { [OR_316]: page(OR_316_PAGE) })).chapter.kind, 'the control: its own page').toBe('pictures')
})

test('a picture with no address, off image-comic.pstatic.net/webtoon/ or not over https, is not opened', async () => {
  expect(OR_316_PAGE).toContain(FIRST_SRC)
  for (const [why, body] of [
    ['no address', OR_316_PAGE.replace(/\ssrc="[^"]*"/, '')],
    ['not https', OR_316_PAGE.replace(FIRST_SRC, 'src="http://image-comic.pstatic.net/webtoon/747269/316/')],
    ['another host', OR_316_PAGE.replace(FIRST_SRC, 'src="https://shared-comic.pstatic.net/webtoon/747269/316/')],
    ['a host that starts the same', OR_316_PAGE.replace(FIRST_SRC, 'src="https://image-comic.pstatic.net.example/webtoon/747269/316/')],
    ['a name before the host', OR_316_PAGE.replace(FIRST_SRC, 'src="https://someone@image-comic.pstatic.net/webtoon/747269/316/')],
    ['another path', OR_316_PAGE.replace(FIRST_SRC, 'src="https://image-comic.pstatic.net/mobilewebimg/747269/316/')],
  ]) {
    expect(body, why).not.toBe(OR_316_PAGE)
    expect((await read('ko.747269-316', { [OR_316]: page(body!) })).chapter, why).toEqual({ kind: 'not-opened' })
  }
  expect((await read('ko.747269-316', { [OR_316]: page(OR_316_PAGE) })).chapter.kind, 'the control: as recorded').toBe('pictures')
})

test('a 404 is gone, though Naver answered none for a chapter', async () => {
  expect((await read('ko.747269-316', { [OR_316]: page('', 404) })).chapter).toEqual({ kind: 'gone' })
  expect((await read('ko.747269-316')).chapter.kind, 'the control').toBe('pictures')
})

test('any other answer throws, as a fetch that fails does', async () => {
  await expect(read('ko.747269-316', { [OR_316]: page('', 500) })).rejects.toThrow('HTTP 500')
  await expect(read('ko.747269-316', { [OR_316]: page('', 503) })).rejects.toThrow('HTTP 503')
  await expect(read('ko.747269-316', { [OR_316]: () => { throw new TypeError('Failed to fetch') } })).rejects.toThrow('Failed to fetch')
  expect((await read('ko.747269-316', { [OR_316]: page(OR_316_PAGE) })).chapter.kind, 'the control: a 200').toBe('pictures')
})

test('the chapter index uses the printed number, keeping the prologue, specials and the first paid chapter distinct', async () => {
  const { list } = await picturesOf('ko.747269-316')
  expect(list?.find(item => item.uri.endsWith('-1'))?.number).toBe(0)
  expect(list?.find(item => item.uri.endsWith('-21'))?.number).toBe(20)
  expect(list?.find(item => item.uri.endsWith('-313'))?.number).toBeUndefined()
  expect(list?.at(-2)).toEqual({ uri: 'naver:ko.747269-316', title: '314. Ep.51 거대 설화 (3)', number: 314, locked: false })
  expect(list?.at(-1)).toMatchObject({ uri: 'naver:ko.747269-317', number: 315, locked: true })
})

test('a broken or unrelated chapter list leaves the current chapter readable and provides no chapter numbers', async () => {
  const current = { no: 316, charge: false, subtitle: '314. Ep.51' }
  for (const data of ['[', '{}', 'null', '[]', '[null]', JSON.stringify([current, current]), JSON.stringify([{ ...current, no: 1 }]), JSON.stringify([current, { ...current, no: 315 }])]) {
    const body = OR_316_PAGE.replace(/^\s*articleList: .*$/m, '    articleList: ' + data + ',')
    expect((await picturesOf('ko.747269-316', { [OR_316]: page(body) })).list, data).toBeUndefined()
  }
})
