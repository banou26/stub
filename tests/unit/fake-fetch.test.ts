import { expect, test, vi } from 'vite-plus/test'

import { seasonQuery } from '../../src/sources/kitsu/season-paging'
import { answer, fetch as relay } from '../fake-fetch'

const cloud = vi.hoisted(() => vi.fn(async () => new Response(null, { status: 503 })))
vi.mock('@fkn/lib', () => ({ cloud: { fetch: cloud } }))

test('the offline catalogue answers Kitsu season and mapping queries without replacing an individual title', async () => {
  const url = 'https://kitsu.io/api/edge/mappings?filter%5BexternalSite%5D=anilist%2Fanime&filter%5BexternalId%5D=900002&include=item'
  expect(await (await answer(url))?.json()).toEqual({ data: [] })
  const season = seasonQuery({ season: 'summer', year: 2026, page: 1 })
  expect(await (await answer('https://kitsu.io/api/edge' + season))?.json()).toEqual({ data: [] })
  expect(await answer('https://kitsu.io/api/edge/anime/50013')).toBeUndefined()
})

test('the offline Apple TV search has no matches and leaves detail pages to the browser', async () => {
  const base = 'https://uts-api.itunes.apple.com/uts/v3'
  expect(await (await answer(base + '/search?searchTerm=Spec%20Third&caller=web'))?.json()).toEqual({ data: { canvas: { shelves: [] } } })
  expect(await answer(base + '/shows/1')).toBeUndefined()
})

test('missing relay fixtures finish locally, and only a requested loading state holds them', async () => {
  const missing = 'https://missing.example.test/title'
  const requests: string[] = []
  vi.stubGlobal('specRelayed', requests)
  try {
    expect((await relay(missing)).status).toBe(404)
    const wait = Promise.withResolvers<void>()
    vi.stubGlobal('specMissingSources', wait)
    const received = vi.fn()
    const pending = relay(missing).then(received)
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(received).not.toHaveBeenCalled()
    expect(requests).toEqual([missing, missing])
    wait.resolve()
    await pending
    expect(received).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ status: 404 }))
    expect(cloud).not.toHaveBeenCalled()
  } finally {
    vi.unstubAllGlobals()
  }
})

const READER = 'https://www.webtoons.com'
const built = (path: string, title: number, episode: number) => `${READER}/${path}/x/x/x/viewer?title_no=${title}&episode_no=${episode}`

/** The status, location and pictures listed of the answer to `address`, and of the address its redirect names. */
const follow = async (address: string) => {
  const first = (await answer(address))!
  const location = first.headers.get('location')
  const page = location ? (await answer(new URL(location, address).href))! : first
  return [first.status, page.status, (await page.text()).match(/class="_images"/g)?.length]
}

test('each recorded chapter\'s built address answers its redirect, and the address it names the chapter\'s page', async () => {
  const chapters = await Promise.all(([
    ['en', 2154, 315], ['en', 2154, 316], ['fr', 2175, 315], ['zh-hant', 2089, 315], ['th', 2106, 315], ['de', 2582, 309],
    ['es', 2208, 315], ['id', 2109, 315], ['en', 95, 653], ['en', 485, 1],
  ] as const).map(([path, title, episode]) => follow(built(path, title, episode))))
  expect(chapters).toEqual([146, 145, 146, 239, 187, 105, 147, 165, 140, 46].map(pictures => [301, 200, pictures]))
})

test('a Fast Pass chapter\'s built address answers WEBTOON\'s 404 page, the one a chapter that never existed gets', async () => {
  for (const address of [built('en', 2154, 317), `${READER}/en/action/omniscient-reader/x/viewer?title_no=2154&episode_no=99999`]) {
    const response = (await answer(address))!
    expect([response.status, await response.text()], address).toEqual([404, expect.stringContaining('This series is currently unavailable.')])
  }
})

test('a retry\'s throwaway parameter is answered as the address without it, at both steps', async () => {
  expect(await follow(`${built('en', 2154, 315)}&_=r1`)).toEqual([301, 200, 146])
  const page = (await answer(`${READER}/en/action/omniscient-reader/s2-ep-313-chapter-51-colossal-story-2/viewer?title_no=2154&episode_no=315&_=r1`))!
  expect(page.status).toBe(200)
})

test('any other address on www.webtoons.com is refused, and WEBTOON\'s lists still answer', async () => {
  for (const address of [built('en', 2154, 318), built('ko', 2154, 315), `${READER}/en/action/omniscient-reader/list?title_no=2154`, `${READER}/`]) {
    await expect(answer(address), address).rejects.toThrow(TypeError)
  }
  expect((await answer('https://m.webtoons.com/api/v1/webtoon/2154/episodes?pageSize=500'))!.status, 'the control').toBe(200)
})

// Real service, 2026-12-14: AniList's Chainsaw Man manga returned [], Frieren returned id 4136.
// A fabricated video match can reach the title page before AniList has classified a relation as a book.
test('the AnimeThemes fixture has no anime for a book, without excluding the same number on another site', async () => {
  const themes = async (site: string, id: number) => {
    const response = await answer('https://graphql.animethemes.moe/', { method: 'POST', body: JSON.stringify({ variables: { site, id } }) })
    const { data } = await response!.json()
    return data.findAnimeByExternalSite.map((anime: { id: number }) => anime.id)
  }
  expect(await themes('ANILIST', 154587)).toEqual([4136])
  expect(await themes('ANILIST', 105778)).toEqual([])
  expect(await themes('ANILIST', 900160)).toEqual([])
  expect(await themes('MAL', 105778)).toEqual([4136])
})
