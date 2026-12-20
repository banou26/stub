import { expect, test, vi } from 'vite-plus/test'
import { regionalReleases, resolveOffer } from '../../../../src/sources/streaming/offers'
import { destination, services, originOf } from '../../../../src/sources/streaming/services'
import { playerUrl } from '../../../../src/sources/playable'

const offer = (code: string, link: string, monetizationType = 'ADS') => ({
  package: { shortName: code }, monetizationType, deeplinkURL: link,
})
const title = (offers: ReturnType<typeof offer>[]) => ({
  id: 'tm244584', objectId: 244584, content: { title: 'Anthropoid', externalIds: { tmdbId: '351339', imdbId: 'tt4190530' } }, offers,
})
const answer = (node: unknown) => Response.json({ data: { node } })
const film = 'https://tubitv.com/movies/524430'
const link = 'https://watch.plex.tv/movie/anthropoid-2016'

test('one free film per service, no season or rental mistaken for a movie, and no playback once it disappears', async () => {
  const movie = title([offer('tbv', film), offer('plx', link + '?utm_medium=referral'), offer('hop', 'https://www.hoopladigital.com/title/20', 'RENT')])
  expect(regionalReleases('244584', movie)).toMatchObject([
    { origin: 'plex', url: link, id: '244584.tm244584' }, { origin: 'tubi', url: film, id: '244584.tm244584' },
  ])
  expect(regionalReleases('99', movie)).toEqual([])
  expect(regionalReleases('244584', title([offer('tbv', film), offer('tbv', film + '1')]))).toEqual([])
  const fetch = vi.fn(async (_url: string, _init?: RequestInit) => answer(movie))
  const service = services.find(s => s.code === 'plx')!
  const play = () => resolveOffer(service, '244584.tm244584', link, 'CA', fetch)
  expect((await play())?.url).toBe(link)
  expect(JSON.parse(fetch.mock.calls[0]?.[1]?.body as string).variables).toEqual({ country: 'CA', nodeId: 'tm244584' })
  fetch.mockResolvedValueOnce(answer(title([])))
  expect(await play()).toBeUndefined()
  expect(await resolveOffer(service, '244584.tm244584', link + '2', 'CA', fetch)).toBeUndefined()
})

test('a season must belong to the requested show and each episode to that season, with distinct destinations', async () => {
  const episode = (number: number, path: string, seasonNumber = 2) => ({
    id: 'tse' + (100 + number), objectId: 100 + number, content: { episodeNumber: number, seasonNumber },
    offers: [offer('tbv', 'https://tubitv.com' + path)],
  })
  const show = {
    id: 'tss678', objectId: 678, show: { objectId: 432 }, content: { seasonNumber: 2 },
    episodes: [episode(1, '/tv-shows/53'), episode(2, '/tv-shows/54'), episode(3, '/tv-shows/54'),
      episode(4, '/tv-shows/58', 3), episode(5, '/series/7'), episode(6, '/tv-shows/55'),
      episode(7, '/tv-shows/56'), { ...episode(8, '/tv-shows/57'), id: 'tse107', objectId: 107 }],
  }
  expect(regionalReleases('433-678', show)).toEqual([])
  expect(regionalReleases('432-678', show)).toMatchObject([
    { episodeNumber: 1, seasonNumber: 2, id: '432-678.tse101' },
    { episodeNumber: 6, seasonNumber: 2, id: '432-678.tse106' },
  ])
})

test('every supported page shape is scoped to the right service and kind of offer', () => {
  const samples: Record<string, [string?, string?]> = {
    plx: ['/movie/zulu-1964', '/show/tears-of-a-hustler/season/1/episode/1'],
    ptv: ['/on-demand/movies/donnie-darko-2002-1-1', '/on-demand/series/south-park/season/1/episode/first-1997-1'],
    tbv: ['/movies/652007', '/tv-shows/200456443'],
    rkc: ['/details/959039c29a055e22ab8d7077f070831a/after-yang', '/details/def8a3e712335be2869926e34d19d314/birth-of-the-cinema'],
    xum: ['/free-movies/after-yang/XM0LQBOKL7Z1TB'],
    faw: ['/movies/10794100/its-a-wonderful-life', '/tv-shows/10610079/s01-e01-one-cool-sweeper-xyz-is-a-dangerous-cocktail-city-hunter'],
    fuj: [undefined, '/title/5422/5422140001/'],
    tog: [undefined, '/naruto-pty606/folge/boruto-uzumaki-vep21593'],
    lin: [undefined, '/drama/14720/eps/1'],
    vdo: [undefined, '/watch/8407514-ep-01-selamat-datang'],
    rtc: [undefined, '/watch/DMR00000443/one-cool-sweeper-xyz-is-a-dangerous-cocktail'],
    tgl: [undefined, '/shows/yu-gi-oh/season/1/episode/1'],
    tf1: [undefined, '/tf1/naruto/videos/naruto-episode-1-et-voici-naruto-uzumaki-77150290.html'],
    fmz: ['/content/the-guest-2014'],
    hop: ['/title/20031179'], knp: ['/product/justwatch-13615080'],
    byu: [undefined, '/413b4c41-0bc2-405e-a10b-7fd147d3c607/chosen%2C-the-i-have-called-you-by-name'],
    teq: ['/contenu/inspire'], itv: ['/watch/elf/2a5914', '/watch/yellowjackets/10a7201/10a7201a0001'],
    al4: ['/programmes/home-alone/on-demand/36127-001', '/programmes/parks-and-recreation/on-demand/79995-001'],
    ukt: [undefined, '/shows/parks-and-recreation/watch-online/6377027362112'],
    wki: ['/de/movies/viel-larm-um-nichts'], ntz: ['/details/rossini'], jyn: ['/filme/gefaehrliche-schoenheit-die-kurtisane-von-venedig-bpmbq0lejvm3'],
    ffr: ['/movies/a27b5d29-f439-4f79-82a7-de2797190ecb'],
    zdf: [undefined, '/video/serien/der-herr-der-ringe-die-ringe-der-macht-100/schatten-der-vergangenheit-138'],
    rtv: ['/play/videos/cine-internacional/ocho-montanas/16751992/'],
    sbs: ['/ondemand/movie/imperium/1318806595753', '/ondemand/tv-series/the-dropout/season-1/the-dropout-s1-ep1/2511920707776'],
    ivw: ['/show/planes-trains-and-automobiles/video/ZW4893A001S00'],
    spl: [undefined, '/chicago-fire?episode-id=CHIF-001'],
    tpl: [undefined, '/nathan-for-you/episodes/season-1/episode-1/tpv260817wuehs'],
    mxp: [undefined, '/show/watch-campus-diaries/season-1/episode-1-online-c7c453176a1e80e235ad7eb5ca1a3a1b'],
    jhs: ['/in/movies/ramayana/1271730918', '/in/1271721071'],
  }
  expect(services).toHaveLength(Object.keys(samples).length)
  for (const service of services) {
    const [film, episode] = samples[service.code]!
    for (const [kind, path] of [[true, film], [false, episode]] as const) {
      expect(!!(kind ? service.film : service.episode)).toBe(!!path)
      if (!path) continue
      const url = 'https://' + service.host + path
      expect(destination(service, url, kind), service.code).toBe(url)
      expect(playerUrl(originOf(service), url)).toBe(true)
      for (const replace of ['http://' + service.host, 'https://user@' + service.host, 'https://' + service.host + '.example']) {
        expect(destination(service, replace + path, kind)).toBeUndefined()
      }
      expect(destination(service, 'https://' + service.host + '/', kind)).toBeUndefined()
    }
  }
})

test('inconsistent season or episode numbers in a deep link cannot play another episode', async () => {
  const episodes = ([[1, '1/episode/1'], [2, '2/episode/4'], [3, '2/episode/3']] as const).map(([number, path]) => ({
    id: 'tse' + number, objectId: number, content: { episodeNumber: number, seasonNumber: 2 },
    offers: [offer('plx', 'https://watch.plex.tv/show/example/season/' + path)],
  }))
  const node = { id: 'tss678', objectId: 678, show: { objectId: 432 }, content: { seasonNumber: 2 }, episodes }
  expect(regionalReleases('432-678', node).map(row => row.episodeNumber)).toEqual([3])
})

test.each([
  ['lin', '/drama/14720/eps/1', '/drama/14720/eps/2'],
  ['vdo', '/watch/8407514-ep-01-selamat-datang', '/watch/7622004-episode-02'],
  ['mxp', '/show/watch-campus-diaries/season-1/episode-1-online-c7c453176a1e80e235ad7eb5ca1a3a1b',
    '/show/watch-campus-diaries/season-1/episode-2-online-e5a899b3457c2907e0d39f3f4794b35f'],
  ['faw', '/tv-shows/10610079/s01-e01-one-cool-sweeper', '/tv-shows/10610080/s01-e02-next'],
  ['tgl', '/shows/yu-gi-oh/season/1/episode/1', '/shows/yu-gi-oh/season/1/episode/2'],
])('%s checks the number written in the provider link before listing and again before opening it', async (code, first, second) => {
  const origin = 'https://' + services.find(service => service.code === code)!.host
  const node = (paths: string[]) => ({
    id: 'tss678', objectId: 678, show: { objectId: 432 }, content: { seasonNumber: 1 },
    episodes: paths.map((path, i) => ({
      id: 'tse' + (i + 1), objectId: i + 1, content: { episodeNumber: i + 1, seasonNumber: 1 },
      offers: [offer(code, origin + path)],
    })),
  })
  const fetch = vi.fn(async () => answer(node([first, second])))
  const service = services.find(s => s.code === code)!
  const releases = regionalReleases('432-678', node([first, second]))
  expect(releases.map(row => row.episodeNumber)).toEqual([1, 2])
  fetch.mockResolvedValueOnce(answer(node([second, first])))
  expect(await resolveOffer(service, releases[0]!.id, releases[0]!.url, 'CA', fetch)).toBeUndefined()
  expect(regionalReleases('432-678', node([first, first])).map(row => row.episodeNumber)).toEqual([1])
})

test('verified title slugs and mixed-case service ids stay intact, while a home or season page cannot stand in for an episode', () => {
  const byCode = (code: string) => services.find(service => service.code === code)!
  const movie = 'https://www.itv.com/watch/its-a-wonderful-life/10a5352a0001B'
  const episode = 'https://www.mxplayer.in/show/watch-campus-beats/season-1/the-battle-online-3fce279f487f65b429e060dd7102790a'
  expect(destination(byCode('itv'), movie, true)).toBe(movie)
  expect(destination(byCode('mxp'), episode, false, { season: 1, number: 2 })).toBe(episode)
  expect(destination(byCode('mxp'), episode, false, { season: 2, number: 2 })).toBeUndefined()
  expect(destination(byCode('mxp'), 'https://www.mxplayer.in/', false)).toBeUndefined()
  expect(destination(byCode('ptv'), 'https://pluto.tv/us/search/details/series/65ce4e5003fa740013793127/season/3', false)).toBeUndefined()
})
