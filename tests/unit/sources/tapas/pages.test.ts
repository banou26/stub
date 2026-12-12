// A Tapas episode's page read into its pictures, signed out and on the viewer's own session, on the pages recorded signed
// out on 2026-12-11 UTC and trimmed (tests/fixtures/tapas/pages/README.md), and on answers made by hand from them where
// Tapas was never seen to send one, logged in pages included (./made-pages.ts): no test reaches the site.
import { readFileSync } from 'node:fs'
import { expect, test, vi } from 'vite-plus/test'

import type { ChapterAnswer } from '../../../../src/sources/reading/pages'
import type { EpisodeAnswer, EpisodeRequest } from '../../../../src/sources/tapas/session-page'

import { chapterOf } from '../../../../src/sources/tapas/address'
import { pages, sessionPages } from '../../../../src/sources/tapas/pages'
import { readEpisode } from '../../../../src/sources/tapas/session-page'
import { EPISODE_4_PAGE, loggedIn, silent } from './made-pages'

const fixture = (name: string) => readFileSync(new URL(`../../../fixtures/tapas/pages/${name}`, import.meta.url), 'utf-8')

const RECORDED: Record<string, { status: number, page: string }> = JSON.parse(fixture('answers.json'))

const EPISODE_0 = 'en.solo_leveling_comic-2095753'
const PROLOGUE = 'en.villains_are_destined_to_die-1901076'
const at = (episode: number | string) => `https://tapas.io/episode/${episode}`

const redirect = (location?: string) => () => new Response(null, { status: 302, headers: location ? { location } : {} })
const page = (body: string, status = 200) => () => new Response(body, { status })

/**
 * Reads `id` with `handMade` answers by address over the recorded ones, either answered as the address without its
 * throwaway `_`, as Tapas answered `_=r1` (the README); records each request.
 */
const read = async (id: string, handMade: Record<string, () => Response> = {}) => {
  const asked: unknown[][] = []
  const fetch = async (...args: [RequestInfo | URL, RequestInit?]) => {
    asked.push(args)
    const url = new URL(args[0] instanceof Request ? args[0].url : String(args[0]))
    url.searchParams.delete('_')
    const made = handMade[url.href]
    if (made) return made()
    const recorded = RECORDED[url.href]
    if (!recorded) throw new TypeError(`no recorded answer for ${url.href}`)
    return new Response(fixture(recorded.page), { status: recorded.status })
  }
  const chapter = await pages(id, fetch)
  return { asked: asked.map(([url]) => String(url)), init: asked.map(args => args.slice(1)), chapter }
}

const picturesOf = async (id: string, handMade?: Record<string, () => Response>) => {
  const { chapter } = await read(id, handMade)
  if (chapter.kind !== 'pictures') throw new Error(`${id}: ${chapter.kind}`)
  return chapter
}

const EPISODE_0_PAGE = fixture('solo-leveling-2095753.html')
const FIRST_SRC = 'data-src="https://us-a.tapas.io/pc/5a/'

test('Episode 0: its 31 pictures in order, each at the address and size the page gives, its title and next episode', async () => {
  const { pictures, ...rest } = await picturesOf(EPISODE_0)
  expect(rest).toEqual({ kind: 'pictures', previous: undefined, next: 'tapas:en.solo_leveling_comic-2099900', title: 'Episode 0' })
  expect(pictures).toHaveLength(31)
  expect(new Set(pictures.map(({ width }) => width))).toEqual(new Set([940]))
  expect([Math.min(...pictures.map(({ height }) => height)), Math.max(...pictures.map(({ height }) => height))]).toEqual([920, 1971])
  expect([pictures[0], pictures[1], pictures[30]].map(picture => [picture!.width, picture!.height])).toEqual([[940, 1372], [940, 1874], [940, 920]])
  expect(pictures.some(picture => 'exact' in picture), 'every size is the page\'s own').toBe(false)
  // its pictures 1, 2 and 31, asked at these addresses, answered 200 with no Referer or another site's (2026-12-11)
  expect([pictures[0]!.url, pictures[1]!.url, pictures[30]!.url]).toEqual([
    'https://us-a.tapas.io/pc/5a/9e434306-ddfd-4d59-b772-2dde73767494.jpg?__token__=exp=1797007553~acl=/pc/5a/9e434306-ddfd-4d59-b772-2dde73767494.jpg*~hmac=644434cc9903527a6adce9fc57faf6cda3f122eb83cbcb94a8a57d68d29ad252&version=v4',
    'https://us-a.tapas.io/pc/b7/fd05bf74-1ab6-4b0c-ad5c-b7266b2682e0-0.jpg?__token__=exp=1797007553~acl=/pc/b7/fd05bf74-1ab6-4b0c-ad5c-b7266b2682e0-0.jpg*~hmac=5c8b9711a74829023db8d2ad2e40d19f0c92c5c3c2ff66719618a30b339fe38d&version=v4',
    'https://us-a.tapas.io/pc/16/65264fe0-e97f-4613-8143-0f60925292b5.jpg?__token__=exp=1797007553~acl=/pc/16/65264fe0-e97f-4613-8143-0f60925292b5.jpg*~hmac=57264aa21e817854e3fcded34b8782d11096971faf2f4bc1dd1d6b7317e5d721&version=v4',
  ])
})

test('the Villains\' Prologue: 62 pictures 940 wide, 19 of them GIFs drawn as Tapas lists them, picture 42 the one measured animated', async () => {
  const { pictures, ...rest } = await picturesOf(PROLOGUE)
  expect(rest).toEqual({ kind: 'pictures', previous: undefined, next: 'tapas:en.villains_are_destined_to_die-1937606', title: 'Prologue' })
  expect([pictures.length, new Set(pictures.map(({ width }) => width))]).toEqual([62, new Set([940])])
  const kinds = pictures.map(({ url }) => /\.(\w+)\?/.exec(url)?.[1])
  expect([kinds.filter(kind => kind === 'gif').length, kinds.filter(kind => kind === 'jpg').length]).toEqual([19, 43])
  expect(pictures[41]).toEqual({
    url: 'https://us-a.tapas.io/pc/fa/3ad7a17f-82f2-499e-8ee3-ac94e350cf1e.gif?__token__=exp=1797011805~acl=/pc/fa/3ad7a17f-82f2-499e-8ee3-ac94e350cf1e.gif*~hmac=11be03772bf841f3087b7dfb7b188f94eeec615ce12248725b5d527b3b4548ff&version=v4',
    width: 940,
    height: 2575,
  })
})

test('the address is built from the id alone, the episode id after its last `-`, and an id naming no episode asks nothing', async () => {
  expect(chapterOf(EPISODE_0)).toEqual({ series: 'en.solo_leveling_comic', episode: '2095753', address: at(2095753) })
  expect((await read(PROLOGUE)).asked.map(url => url.replace(/\?_=\w+$/, ''))).toEqual([at(1901076)])
  for (const id of ['', 'en.solo_leveling_comic', 'en.solo_leveling_comic-', 'en.solo-leveling-comic-2095753', 'en.solo_leveling_comic-x', 'english.solo_leveling_comic-2095753', `${EPISODE_0}:extra`]) {
    expect(await read(id), id).toEqual({ asked: [], init: [], chapter: { kind: 'gone' } })
  }
})

test('every read carries its own throwaway parameter and no header of stub\'s own, so no cache answers it', async () => {
  vi.useFakeTimers({ now: new Date('2026-12-12T00:00:00Z') })
  try {
    const first = await read(EPISODE_0)
    vi.setSystemTime(new Date('2026-12-12T00:01:00Z'))
    const second = await read(EPISODE_0)
    const [one, two] = [first, second].map(({ asked }) => new URL(asked[0]!).searchParams.get('_'))
    expect(one).toMatch(/^\w+$/)
    expect(two).not.toBe(one)
    expect([first.asked, second.asked]).toEqual([[`${at(2095753)}?_=${one}`], [`${at(2095753)}?_=${two}`]])
    expect([first.init, second.init]).toEqual([[[]], [[]]])
  } finally {
    vi.useRealTimers()
  }
})

test('a read again gives the same pictures at the same paths and sizes, each with a new signature: Episode 0 read with `_=r1`', async () => {
  const first = await picturesOf(EPISODE_0)
  const again = await picturesOf(EPISODE_0, { [at(2095753)]: page(fixture('solo-leveling-2095753-again.html')) })
  const shape = ({ url, width, height }: { url: string, width: number, height: number }) => [new URL(url).pathname, width, height]
  expect(again.pictures.map(shape)).toEqual(first.pictures.map(shape))
  expect(new Set(first.pictures.map(({ url }) => /exp=(\d+)/.exec(url)?.[1]))).toEqual(new Set(['1797007553']))
  expect(new Set(again.pictures.map(({ url }) => /exp=(\d+)/.exec(url)?.[1]))).toEqual(new Set(['1797008049']))
  expect(again.pictures.every(({ url }, index) => url !== first.pictures[index]!.url)).toBe(true)
})

// Episode 4's neighbours as its page names them
const EPISODE_4_NEIGHBOURS = { previous: 'tapas:en.solo_leveling_comic-2099907', next: 'tapas:en.solo_leveling_comic-2099910' }

test('a page Tapas filters is not opened: a wait or pay episode and a paid one, each naming itself and the episodes before and after it', async () => {
  expect((await read('en.solo_leveling_comic-2099909')).chapter).toStrictEqual({ kind: 'not-opened', ...EPISODE_4_NEIGHBOURS })
  expect((await read('en.solo_leveling_comic-2860622')).chapter, 'the newest, `-1` naming none after it')
    .toStrictEqual({ kind: 'not-opened', previous: 'tapas:en.solo_leveling_comic-2854597', next: undefined })
  const filtered = EPISODE_0_PAGE.replace('<div class="viewer">', '<div class="viewer viewer--filtered">')
  expect(filtered).not.toBe(EPISODE_0_PAGE)
  expect((await read(EPISODE_0, { [at(2095753)]: page(filtered) })).chapter, 'Episode 0 marked filtered, pictures and all')
    .toStrictEqual({ kind: 'not-opened', previous: undefined, next: 'tapas:en.solo_leveling_comic-2099900' })
  expect((await read(EPISODE_0, { [at(2095753)]: page(EPISODE_0_PAGE) })).chapter.kind, 'the control: as recorded').toBe('pictures')
})

test('a page naming another episode, or none, is not opened, naming no episode before or after it', async () => {
  const PROLOGUE_PAGE = fixture('villains-1901076.html')
  expect((await read(EPISODE_0, { [at(2095753)]: page(PROLOGUE_PAGE) })).chapter).toStrictEqual({ kind: 'not-opened' })
  expect((await read(PROLOGUE, { [at(1901076)]: page(EPISODE_0_PAGE) })).chapter).toStrictEqual({ kind: 'not-opened' })
  const unnamed = EPISODE_0_PAGE.replace(' data-ep-id="2095753"', '')
  expect(unnamed).not.toBe(EPISODE_0_PAGE)
  expect((await read(EPISODE_0, { [at(2095753)]: page(unnamed) })).chapter).toStrictEqual({ kind: 'not-opened' })
  const otherFiltered = EPISODE_4_PAGE.replace('data-ep-id="2099909"', 'data-ep-id="2099908"')
  expect(otherFiltered).not.toBe(EPISODE_4_PAGE)
  expect((await read('en.solo_leveling_comic-2099909', { [at(2099909)]: page(otherFiltered) })).chapter, 'a filtered page of another episode').toStrictEqual({ kind: 'not-opened' })
  // the controls: each page for its own episode
  expect((await read(PROLOGUE, { [at(1901076)]: page(PROLOGUE_PAGE) })).chapter.kind).toBe('pictures')
  expect((await read(EPISODE_0, { [at(2095753)]: page(EPISODE_0_PAGE) })).chapter.kind).toBe('pictures')
})

test('Tapas\'s 404 is gone, for an episode that never existed', async () => {
  expect(await read('en.solo_leveling_comic-999999999')).toMatchObject({ asked: [expect.stringMatching(/^https:\/\/tapas\.io\/episode\/999999999\?_=\w+$/)], chapter: { kind: 'gone' } })
  expect((await read(EPISODE_0, { [at(2095753)]: page(fixture('not-found.html'), 404) })).chapter).toEqual({ kind: 'gone' })
  expect((await read(EPISODE_0)).chapter.kind, 'the control').toBe('pictures')
})

test('a redirect is not opened and never followed, even to the episode\'s own address', async () => {
  for (const answer of [redirect(at(2095753)), redirect()]) {
    const { asked, chapter } = await read(EPISODE_0, { [at(2095753)]: answer })
    expect([asked.length, chapter]).toEqual([1, { kind: 'not-opened' }])
  }
  expect((await read(EPISODE_0)).chapter.kind, 'the control').toBe('pictures')
})

test('any other answer throws, as a fetch that fails does', async () => {
  await expect(read(EPISODE_0, { [at(2095753)]: page('', 500) })).rejects.toThrow('HTTP 500')
  await expect(read(EPISODE_0, { [at(2095753)]: page('', 503) })).rejects.toThrow('HTTP 503')
  await expect(read(EPISODE_0, { [at(2095753)]: () => { throw new TypeError('Failed to fetch') } })).rejects.toThrow('Failed to fetch')
  expect((await read(EPISODE_0, { [at(2095753)]: page(EPISODE_0_PAGE) })).chapter.kind, 'the control: a 200').toBe('pictures')
})

test('a picture with no address, off us-a.tapas.io or not over https, is not opened', async () => {
  expect(EPISODE_0_PAGE).toContain(FIRST_SRC)
  for (const [why, body] of [
    ['no address', EPISODE_0_PAGE.replace(/\sdata-src="[^"]*"/, '')],
    ['not https', EPISODE_0_PAGE.replace(FIRST_SRC, 'data-src="http://us-a.tapas.io/pc/5a/')],
    ['another Tapas host', EPISODE_0_PAGE.replace(FIRST_SRC, 'data-src="https://us-b.tapas.io/pc/5a/')],
    ['Tapas\'s own site', EPISODE_0_PAGE.replace(FIRST_SRC, 'data-src="https://tapas.io/pc/5a/')],
    ['a host that starts the same', EPISODE_0_PAGE.replace(FIRST_SRC, 'data-src="https://us-a.tapas.io.example/pc/5a/')],
    ['a name before the host', EPISODE_0_PAGE.replace(FIRST_SRC, 'data-src="https://someone@us-a.tapas.io/pc/5a/')],
    ['another port', EPISODE_0_PAGE.replace(FIRST_SRC, 'data-src="https://us-a.tapas.io:8443/pc/5a/')],
  ]) {
    expect(body, why).not.toBe(EPISODE_0_PAGE)
    expect((await read(EPISODE_0, { [at(2095753)]: page(body!) })).chapter, why).toEqual({ kind: 'not-opened' })
  }
  expect((await read(EPISODE_0, { [at(2095753)]: page(EPISODE_0_PAGE) })).chapter.kind, 'the control: as recorded').toBe('pictures')
})

test('a picture whose width or height is 0 or missing is not opened, its `data-width` and `data-height` notwithstanding', async () => {
  for (const [why, from, to] of [
    ['a width of 0', ' width="940"', ' width="0"'],
    ['no width', ' width="940"', ''],
    ['a height of 0', ' height="1372"', ' height="0"'],
    ['no height', ' height="1372"', ''],
  ]) {
    const body = EPISODE_0_PAGE.replace(from!, to!)
    expect(body, why).not.toBe(EPISODE_0_PAGE)
    expect(body, `${why}: picture 1's data-width and data-height stay`).toContain('data-height="1372"')
    expect((await read(EPISODE_0, { [at(2095753)]: page(body) })).chapter, why).toEqual({ kind: 'not-opened' })
  }
  expect((await read(EPISODE_0, { [at(2095753)]: page(EPISODE_0_PAGE) })).chapter.kind, 'the control: as recorded').toBe('pictures')
})

test('the episodes before and after are the page\'s own, as uris in the asked id\'s series, `-1` naming none; the title\'s entities are read', async () => {
  const neighbours = EPISODE_0_PAGE.replace('data-prev-id="-1"', 'data-prev-id="2095752"').replace('data-next-id="2099900"', 'data-next-id="-1"')
  expect(await picturesOf(EPISODE_0, { [at(2095753)]: page(neighbours) })).toMatchObject({ previous: 'tapas:en.solo_leveling_comic-2095752', next: undefined })
  const titled = EPISODE_0_PAGE.replace('data-ep-title="Episode 0"', 'data-ep-title="Jinwoo &amp; the Hunters&#39; Gate"')
  expect((await picturesOf(EPISODE_0, { [at(2095753)]: page(titled) })).title).toBe('Jinwoo & the Hunters\' Gate')
})

/** Reads `id` on the session, its page answering `body` with `status` through the session's own read; records each ask. */
const onSession = async (id: string, body: string, status = 200) => {
  const asked: EpisodeRequest[] = []
  const chapter = await sessionPages(id, request => {
    asked.push(request)
    return readEpisode(request, async () => ({ type: 'basic', status, text: async () => body }))
  })
  return { asked, chapter }
}

// the signed out answer has no `signedIn`; the session's gives it beside a page it did not open
const withoutSignedIn = (chapter: ChapterAnswer) => {
  if (chapter.kind !== 'not-opened') return chapter
  const { signedIn: _, ...rest } = chapter
  return rest
}

test('on the session, an episode the account unlocked: its 31 pictures, the same as a signed out read of the same page', async () => {
  const unlocked = loggedIn(EPISODE_0_PAGE, { rental: true })
  const { asked, chapter } = await onSession(EPISODE_0, unlocked)
  expect(asked).toEqual([{ episode: '2095753' }])
  if (chapter.kind !== 'pictures') throw new Error(chapter.kind)
  expect(chapter.pictures).toHaveLength(31)
  expect(chapter).toEqual(await picturesOf(EPISODE_0, { [at(2095753)]: page(unlocked) }))
  expect(chapter).toEqual(await picturesOf(EPISODE_0))
})

test('on the session, every page the signed out read is tested on answers the same, but for `signedIn`', async () => {
  const PROLOGUE_PAGE = fixture('villains-1901076.html')
  const pagesOf: [string, string, string][] = [
    ['Episode 0 as recorded', EPISODE_0, EPISODE_0_PAGE],
    ['the Prologue as recorded', PROLOGUE, PROLOGUE_PAGE],
    ['Episode 4, filtered', 'en.solo_leveling_comic-2099909', EPISODE_4_PAGE],
    ['Special Episode 21, filtered', 'en.solo_leveling_comic-2860622', fixture('solo-leveling-2860622.html')],
    ['Episode 0 marked filtered', EPISODE_0, EPISODE_0_PAGE.replace('<div class="viewer">', '<div class="viewer viewer--filtered">')],
    ['Episode 0 naming no episode', EPISODE_0, EPISODE_0_PAGE.replace(' data-ep-id="2095753"', '')],
    ['the Prologue\'s page for Episode 0', EPISODE_0, PROLOGUE_PAGE],
    ['another episode\'s element before Episode 0\'s', EPISODE_0, EPISODE_0_PAGE.replace('<div id="episode-2095753"', '<div class="recent" data-ep-id="5551234" data-ep-title="Elsewhere">\n<div id="episode-2095753"')],
    ['another episode before, none after', EPISODE_0, EPISODE_0_PAGE.replace('data-prev-id="-1"', 'data-prev-id="2095752"').replace('data-next-id="2099900"', 'data-next-id="-1"')],
    ['a title with entities', EPISODE_0, EPISODE_0_PAGE.replace('data-ep-title="Episode 0"', 'data-ep-title="Jinwoo &amp; the Hunters&#39; Gate"')],
    ['no title', EPISODE_0, EPISODE_0_PAGE.replace(' data-ep-title="Episode 0"', '')],
    ['a picture off us-a.tapas.io', EPISODE_0, EPISODE_0_PAGE.replace(FIRST_SRC, 'data-src="https://us-b.tapas.io/pc/5a/')],
    ['a picture with no address', EPISODE_0, EPISODE_0_PAGE.replace(/\sdata-src="[^"]*"/, '')],
    ['a picture 0 wide', EPISODE_0, EPISODE_0_PAGE.replace(' width="940"', ' width="0"')],
    ['a picture with no height', EPISODE_0, EPISODE_0_PAGE.replace(' height="1372"', '')],
  ]
  for (const [why, id, body] of pagesOf) {
    const { chapter } = await read(id, { [at(chapterOf(id)!.episode)]: page(body) })
    expect(withoutSignedIn((await onSession(id, body)).chapter), why).toEqual(chapter)
  }
  expect(new Set(pagesOf.map(([, id, body]) => `${id}\n${body}`)).size, 'each case is another').toBe(pagesOf.length)
})

test('on the session, a page not opened says whether the session is logged in: logged in and still filtered, signed out, or neither', async () => {
  const ID = 'en.solo_leveling_comic-2099909'
  expect((await onSession(ID, loggedIn(EPISODE_4_PAGE))).chapter, 'logged in, Episode 4 not unlocked').toStrictEqual({ kind: 'not-opened', ...EPISODE_4_NEIGHBOURS, signedIn: true })
  expect((await onSession(ID, EPISODE_4_PAGE)).chapter, 'as recorded, signed out').toStrictEqual({ kind: 'not-opened', ...EPISODE_4_NEIGHBOURS, signedIn: false })
  expect((await onSession(ID, silent(EPISODE_4_PAGE))).chapter, 'a page that says neither').toStrictEqual({ kind: 'not-opened', ...EPISODE_4_NEIGHBOURS })
  expect((await read(ID, { [at(2099909)]: page(loggedIn(EPISODE_4_PAGE)) })).chapter, 'the control: the signed out read never says').toStrictEqual({ kind: 'not-opened', ...EPISODE_4_NEIGHBOURS })
})

test('on the session, a redirect is not opened and says nothing of a log in, a 404 is gone, and any other status throws', async () => {
  const redirected = async (answer: () => Promise<EpisodeAnswer>) => sessionPages(EPISODE_0, answer)
  expect(await redirected(async () => ({ kind: 'redirect' }))).toStrictEqual({ kind: 'not-opened' })
  expect(await redirected(() => readEpisode({ episode: '2095753' }, async () => ({ type: 'opaqueredirect', status: 0, text: async () => EPISODE_0_PAGE }))))
    .toStrictEqual({ kind: 'not-opened' })
  expect((await onSession('en.solo_leveling_comic-999999999', fixture('not-found.html'), 404)).chapter).toEqual({ kind: 'gone' })
  await expect(onSession(EPISODE_0, '', 500)).rejects.toThrow('HTTP 500 for Tapas\'s episode en.solo_leveling_comic-2095753')
  await expect(onSession(EPISODE_0, '', 503)).rejects.toThrow('HTTP 503')
  expect((await onSession(EPISODE_0, EPISODE_0_PAGE)).chapter.kind, 'the control: a 200').toBe('pictures')
})

test('on the session, an id naming no episode is gone and asks nothing', async () => {
  for (const id of ['', 'en.solo_leveling_comic', 'en.solo-leveling-comic-2095753', `${EPISODE_0}:extra`]) {
    expect(await onSession(id, EPISODE_0_PAGE), id).toEqual({ asked: [], chapter: { kind: 'gone' } })
  }
  expect((await onSession(EPISODE_0, EPISODE_0_PAGE)).asked, 'the control').toEqual([{ episode: '2095753' }])
})
