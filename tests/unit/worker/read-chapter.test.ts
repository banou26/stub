// The worker call a page makes for a chapter's pictures (src/worker/yoga.ts `readChapter`): refused before any request
// for a platform the viewer turned off, a platform stub's own reader does not read, and on a site that asks no reading
// platform; otherwise read once a try through the plain fetch, with no backoff of its own, as the page asks a failed read
// again itself, here answered as the browser rig answers WEBTOON and Tapas (tests/fake-fetch.ts).
import { afterEach, expect, test, vi } from 'vite-plus/test'

const { asked } = vi.hoisted(() => ({ asked: [] as string[] }))

vi.mock('urql', () => ({ Client: class {}, fetchExchange: {}, mapExchange: () => ({}), getOperationName: () => undefined }))
vi.mock('../../../src/worker/fetch', async () => {
  const { answer } = await import('../../fake-fetch')
  const recorded = (path: string) => async (input: string | URL) => {
    asked.push(`${path} ${String(input)}`)
    return (await answer(String(input)))!
  }
  return { fetch: recorded('without backoff'), fetchWithBackoff: recorded('with backoff') }
})
vi.stubGlobal('location', new URL('http://localhost/'))

const { osraResolvers } = await import('../../../src/worker/yoga')
const { setSite } = await import('../../../src/site')
const { READING_SITES } = await import('../../../src/sources/reading/sites')

const CHAPTER = 'webtoon:en.2154-315'
const REAL = 'https://www.webtoons.com/en/action/omniscient-reader/s2-ep-313-chapter-51-colossal-story-2/viewer?title_no=2154&episode_no=315'

afterEach(() => {
  asked.length = 0
  setSite('stub')
  osraResolvers.setDisabledSources([])
})

const read = async (uri: string, retry?: boolean) => {
  const chapter = await osraResolvers.readChapter(uri, retry)
  return { kind: chapter.kind, pictures: chapter.kind === 'pictures' ? chapter.pictures.length : undefined, asked: asked.splice(0) }
}

test('a WEBTOON chapter is read through the plain fetch, with no backoff, and a retry is passed on', async () => {
  expect(await read(CHAPTER)).toEqual({
    kind: 'pictures', pictures: 146,
    asked: ['without backoff https://www.webtoons.com/en/x/x/x/viewer?title_no=2154&episode_no=315', `without backoff ${REAL}`],
  })
  const { asked: retried } = await read(CHAPTER, true)
  expect(retried.map(line => /[?&]_=\w+$/.test(line))).toEqual([true, true])
})

test('a Tapas episode is read through the plain fetch, with no backoff, every read afresh', async () => {
  const first = await read('tapas:en.solo_leveling_comic-2095753')
  expect(first).toEqual({ kind: 'pictures', pictures: 31, asked: [expect.stringMatching(/^without backoff https:\/\/tapas\.io\/episode\/2095753\?_=\w+$/)] })
  const { asked: again } = await read('tapas:en.solo_leveling_comic-2099909', false)
  expect(again, 'a wait or pay episode, asked without a retry').toEqual([expect.stringMatching(/^without backoff https:\/\/tapas\.io\/episode\/2099909\?_=\w+$/)])
  osraResolvers.setDisabledSources(['tapas'])
  expect(await read('tapas:en.solo_leveling_comic-2095753'), 'turned off').toEqual({ kind: 'refused', pictures: undefined, asked: [] })
})

test('WEBTOON turned off is refused with no request, and read again once it is back on', async () => {
  osraResolvers.setDisabledSources(['tapas', 'webtoon'])
  expect(await read(CHAPTER)).toEqual({ kind: 'refused', pictures: undefined, asked: [] })
  osraResolvers.setDisabledSources(['tapas'])
  expect((await read(CHAPTER)).kind).toBe('pictures')
})

test('a platform stub\'s own reader does not read, or no reading platform at all, is refused with no request', async () => {
  for (const uri of ['naver:ko.747269-1', 'jumpplus:ja.e10834108156650024834-1', 'anilist:en.2154-315', 'en.2154-315', '']) {
    expect(await read(uri), uri).toEqual({ kind: 'refused', pictures: undefined, asked: [] })
  }
})

test('every reading site whose row says stub\'s reader reads it is read, and no other', async () => {
  // an id naming no chapter is answered without a request by a platform that is read
  for (const { origin, reads } of READING_SITES) {
    expect((await read(`${origin}:x`)).kind, origin).toBe(reads ? 'gone' : 'refused')
  }
})

test('a chapter\'s id is everything after its platform\'s name: one holding a colon names no chapter and asks nothing', async () => {
  expect(await read('webtoon:en.2154-315:extra')).toEqual({ kind: 'gone', pictures: undefined, asked: [] })
})

test('on anime.fkn.app, movies.fkn.app and series.fkn.app, which ask no reading platform, it is refused with no request', async () => {
  for (const site of ['anime', 'movie', 'series'] as const) {
    setSite(site)
    expect(await read(CHAPTER), site).toEqual({ kind: 'refused', pictures: undefined, asked: [] })
  }
  setSite('stub')
  expect((await read(CHAPTER)).kind, 'the control: stub.fkn.app').toBe('pictures')
})
