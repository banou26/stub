// The worker call a page makes for a chapter's pictures (src/worker/yoga.ts `readChapter`): refused before any request
// for a platform the viewer turned off, a platform stub's own reader does not read, and on a site that asks no reading
// platform; otherwise read once a try through the plain fetch, with no backoff of its own, as the page asks a failed read
// again itself, here answered as the browser rig answers WEBTOON, Naver Webtoon and Tapas (tests/fake-fetch.ts). A chapter the viewer
// opened that its platform did not open is read again on their own session, faked here.
import { afterEach, expect, test, vi } from 'vite-plus/test'

const { asked, session } = vi.hoisted(() => ({ asked: [] as string[], session: { asked: [] as string[], answer: undefined as unknown } }))

vi.mock('urql', () => ({ Client: class {}, fetchExchange: {}, mapExchange: () => ({}), getOperationName: () => undefined }))
// the reads on the viewer's own session (src/worker/reading-sessions.ts), each kept and answered with `session.answer`
vi.mock('../../../src/worker/reading-sessions', () => ({
  READING_SESSIONS: { tapas: async (id: string) => { session.asked.push(id); return session.answer } },
}))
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
  session.asked.length = 0
  session.answer = undefined
  setSite('stub')
  osraResolvers.setDisabledSources([])
})

const read = async (uri: string, retry?: boolean, opened?: boolean) => {
  const chapter = await osraResolvers.readChapter(uri, retry, opened)
  return { kind: chapter.kind, pictures: chapter.kind === 'pictures' ? chapter.pictures.length : undefined, asked: asked.splice(0) }
}

const EPISODE_4 = 'tapas:en.solo_leveling_comic-2099909'
const LOGGED_IN = { kind: 'not-opened', previous: 'tapas:en.solo_leveling_comic-2099907', next: 'tapas:en.solo_leveling_comic-2099910', signedIn: true }

test('a Tapas episode the viewer opened that its signed out read did not open is read again on their session, whose answer stands', async () => {
  session.answer = LOGGED_IN
  expect(await osraResolvers.readChapter(EPISODE_4, false, true)).toEqual(LOGGED_IN)
  expect(session.asked, 'by its id, once').toEqual(['en.solo_leveling_comic-2099909'])
  expect(asked, 'after the signed out read').toEqual([expect.stringMatching(/^without backoff https:\/\/tapas\.io\/episode\/2099909\?_=\w+$/)])
})

test('read ahead, a chapter the viewer did not open, is never read on their session', async () => {
  session.answer = LOGGED_IN
  expect(await read(EPISODE_4)).toEqual({ kind: 'not-opened', pictures: undefined, asked: [expect.stringMatching(/2099909/)] })
  expect(await read(EPISODE_4, true)).toMatchObject({ kind: 'not-opened' })
  expect(session.asked, 'not once').toEqual([])
  await read(EPISODE_4, false, true)
  expect(session.asked, 'the control: opened, it is').toHaveLength(1)
})

test('a chapter the signed out read opens, one Tapas has not, or Tapas turned off, is never read on the session', async () => {
  session.answer = LOGGED_IN
  expect((await read('tapas:en.solo_leveling_comic-2095753', false, true)).kind).toBe('pictures')
  expect((await read('tapas:en.solo_leveling_comic-999999999', false, true)).kind, 'a 404').toBe('gone')
  expect((await read('webtoon:en.2154-315', false, true)).kind, 'WEBTOON').toBe('pictures')
  osraResolvers.setDisabledSources(['tapas'])
  expect(await read(EPISODE_4, false, true)).toEqual({ kind: 'refused', pictures: undefined, asked: [] })
  expect(session.asked).toEqual([])
})

test('where the session sent nothing, as before the viewer connected Tapas here, the signed out answer stands', async () => {
  expect(await osraResolvers.readChapter(EPISODE_4, false, true)).toEqual({ kind: 'not-opened', previous: LOGGED_IN.previous, next: LOGGED_IN.next })
  expect(session.asked, 'asked all the same').toHaveLength(1)
})

test('a session page naming no episode before or after, as a redirect, keeps those the signed out page named', async () => {
  session.answer = { kind: 'not-opened' }
  expect(await osraResolvers.readChapter(EPISODE_4, false, true)).toEqual({ kind: 'not-opened', previous: LOGGED_IN.previous, next: LOGGED_IN.next })
  session.answer = { kind: 'not-opened', previous: 'tapas:en.solo_leveling_comic-1', signedIn: false }
  expect(await osraResolvers.readChapter(EPISODE_4, false, true), 'its own where it names them').toEqual({ kind: 'not-opened', previous: 'tapas:en.solo_leveling_comic-1', next: LOGGED_IN.next, signedIn: false })
  session.answer = { kind: 'pictures', pictures: [{ url: 'https://us-a.tapas.io/pc/a.jpg', width: 940, height: 1881 }] }
  expect(await osraResolvers.readChapter(EPISODE_4, false, true), 'its pictures as they are').toEqual(session.answer)
})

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

test('a free Naver chapter opens, a redirect stays closed, and disabling the source makes no request', async () => {
  const uri = 'naver:ko.747269-316'
  const url = 'without backoff https://comic.naver.com/webtoon/detail?titleId=747269&no='
  expect(await read(uri)).toEqual({ kind: 'pictures', pictures: 100, asked: [url + '316'] })
  expect(await read('naver:ko.747269-321')).toEqual({ kind: 'not-opened', pictures: undefined, asked: [url + '321'] })
  const { asked: again } = await read(uri, true)
  expect(again).toEqual([expect.stringMatching(/&_=\w+$/)])
  osraResolvers.setDisabledSources(['naver'])
  expect(await read(uri)).toEqual({ kind: 'refused', pictures: undefined, asked: [] })
})

test('WEBTOON turned off is refused with no request, and read again once it is back on', async () => {
  osraResolvers.setDisabledSources(['tapas', 'webtoon'])
  expect(await read(CHAPTER)).toEqual({ kind: 'refused', pictures: undefined, asked: [] })
  osraResolvers.setDisabledSources(['tapas'])
  expect((await read(CHAPTER)).kind).toBe('pictures')
})

test('a platform stub\'s own reader does not read, or no reading platform at all, is refused with no request', async () => {
  for (const uri of ['jumpplus:ja.e10834108156650024834-1', 'anilist:en.2154-315', 'en.2154-315', '']) {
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
