// Dune: Part Two and Chernobyl as JustWatch answered stub's own NODE_DETAILS_QUERY on 2026-10-12, the
// form only the title page asks. The modal's and the listing's bodies are pinned beside them, since
// the relay caches on the whole body.
import { createHash } from 'node:crypto'
import { expect, test } from 'vite-plus/test'

import { parseCredits, resolvers } from '../../../../src/sources/justwatch/extractor'
import { NATIVE_ID_SPACES } from '../../../../src/worker/graph/plugins/origins'
import { aggregateFields } from '../../../../src/worker/graph/plugins/fields'
import { closeGraph } from '../../../../src/worker/graph/engine'
import { askAddressOf, resolveMedia, similarRows } from '../../../../src/worker/graph/read'
import { joinInGraph, land } from '../../worker/land'
import { originsOfUri } from '../../../../src/utils/uri'
import DUNE from '../../../fixtures/justwatch/dune-part-two.json'
import CHERNOBYL from '../../../fixtures/justwatch/chernobyl.json'
import DUNE_CREDITS from '../../../fixtures/credits/jw-dune.json'
import { viewerIn } from './viewer'

const open = async (answer: unknown, uri: string, details?: boolean, language?: string) => {
  const bodies: string[] = []
  const context = {
    language,
    // read only on an aggregated uri, to tell a film's `tm` node from a show's `ts`
    findAggregatedMedia: async () => ({ categories: ['MOVIE'] }),
    listenForMediaChanges: async function* () {},
    fetch: async (url: string, init: { body: string }) => {
      if (url !== 'https://apis.justwatch.com/graphql') throw new Error(`fixture has no route for ${url}`)
      bodies.push(init.body)
      return { json: async () => answer }
    },
  }
  const subscribe = (resolvers.Subscription as any).media.subscribe
  const { value } = await subscribe(undefined, { input: { uri, ...details === undefined ? {} : { details } } }, context).next()
  return { media: value.media, bodies }
}

const sha256 = (body: string) => createHash('sha256').update(body).digest('hex')

test('a film\'s scores, backdrops and runtime come from the title page\'s answer', async () => {
  const { media, bodies } = await open(DUNE, 'ag:(jw:1133934)', true)
  expect(JSON.parse(bodies[0]!).variables.nodeId).toBe('tm1133934')
  expect(media.ratings).toEqual([
    { source: 'IMDb', value: 8.4, scale: 10 },
    { source: 'TMDB', value: 8.1, scale: 10 },
    { source: 'Rotten Tomatoes', value: 92, scale: 100 },
    { source: 'JustWatch', value: 95, scale: 100 },
  ])
  expect(media.duration).toBe(167)
  expect(media.banners.map(({ url }: { url: string }) => url)).toEqual([
    'https://images.justwatch.com/backdrop/310569186/s1920/dune-part-two-2023.jpg',
    'https://images.justwatch.com/backdrop/312420524/s1920/dune-part-two-2023.jpg',
    'https://images.justwatch.com/backdrop/312420522/s1920/dune-part-two-2023.jpg',
    'https://images.justwatch.com/backdrop/312156510/s1920/dune-part-two-2023.jpg',
    'https://images.justwatch.com/backdrop/312379440/s1920/dune-part-two-2023.jpg',
  ])
})

test('a show\'s runtime is not the season\'s length, and its ratings still come through', async () => {
  const { media } = await open(CHERNOBYL, 'jw:88632-104891', true)
  expect(media.duration).toBeUndefined()
  expect(media.ratings.map(({ source }: { source: string }) => source)).toEqual(['IMDb', 'TMDB', 'Rotten Tomatoes', 'JustWatch'])
})

// TMDB numbers films and shows in separate sequences, so a film's id is kept apart from a show's
test('a film\'s TMDB id links its /movie/ page and a show\'s its /tv/ page, both PART_OF', async () => {
  const tmdbLinks = (media: { handles: { relation: string, node: { origin: string, uri: string, url: string } }[] }) =>
    media.handles.filter(({ node }) => node.origin === 'tmdb').map(({ relation, node }) => `${relation} ${node.uri} ${node.url}`)
  const dune = await open(DUNE, 'jw:1133934', true)
  expect(JSON.parse(dune.bodies[0]!).query, 'the page asks for it').toMatch(/externalIds \{\s+tmdbId\s+\}/)
  expect(tmdbLinks(dune.media)).toEqual(['PART_OF tmdb:movie-693134 https://www.themoviedb.org/movie/693134'])
  expect(tmdbLinks((await open(CHERNOBYL, 'jw:88632-104891', true)).media)).toEqual(['PART_OF tmdb:87108 https://www.themoviedb.org/tv/87108'])
  expect(NATIVE_ID_SPACES.jw!.has('tmdb'), 'a TMDB id is JustWatch\'s own, not an echo of the address').toBe(true)
})

// STUB-391: a film page JustWatch reached never asked IMDb, the source of its cast's photos
test('a film\'s IMDb id is the IMDb source\'s row of it, so its page\'s address names IMDb, and a show\'s is not', async () => {
  const imdbHandles = (media: { handles: { relation: string, node: { origin: string, uri: string, url: string } }[] }) =>
    media.handles.filter(({ node }) => ['omdb', 'imdb'].includes(node.origin)).map(({ relation, node }) => `${relation} ${node.uri} ${node.url}`)
  const { media } = await open(DUNE, 'ag:(jw:1133934)', true)
  expect(imdbHandles(media)).toEqual(['SAME_AS omdb:tt15239678 https://www.imdb.com/title/tt15239678'])
  expect(imdbHandles((await open(CHERNOBYL, 'jw:88632-104891', true)).media)).toEqual(['PART_OF imdb:tt7366338 https://www.imdb.com/title/tt7366338'])

  // The SAME_AS claim reaches the consumer immediately. The title page asks about the IMDb
  // placeholder even before that source has answered. Drop the film handle and both checks fail.
  try {
    await land(media)
    const uri = 'ag:(jw:1133934)'
    expect((await similarRows(uri)).rows.map(row => row.origin).sort()).toEqual(['hbo', 'jw', 'omdb'])
    await joinInGraph()
    const film = await resolveMedia(uri)
    expect(film).toBeDefined()
    expect(originsOfUri(await askAddressOf(String(film!._id), String(film!.uri)))).toContain('omdb')
  } finally {
    await closeGraph()
  }
})

// the credits of the same answer, trimmed to the first eight actors
test('a film\'s actors stand under their parts with no language, and its director is staff', async () => {
  const { characters, staff } = parseCredits(DUNE_CREDITS)
  expect(characters).toHaveLength(8)
  expect(characters[0]).toEqual({ names: ['Paul Atreides'], voiceActors: [{ language: null, person: { id: 'jw:1696', name: 'Timothée Chalamet' } }] })
  expect(staff).toEqual([{ person: { id: 'jw:3669', name: 'Denis Villeneuve' }, roles: ['Director'] }])

  const answer = { data: { node: { ...DUNE.data.node, content: { ...DUNE.data.node.content, credits: DUNE_CREDITS } } } }
  const { media, bodies } = await open(answer, 'jw:1133934', true)
  expect(bodies[0]).toContain('credits {')
  expect(media.credits).toEqual({ characters, staff })
})

test('only an actor stands under a part: a director JustWatch gives a part is staff alone', () => {
  expect(parseCredits([{ role: 'DIRECTOR', name: 'Denis Villeneuve', characterName: 'Cameo', personId: 3669 }])).toEqual({
    characters: [],
    staff: [{ person: { id: 'jw:3669', name: 'Denis Villeneuve' }, roles: ['Director'] }],
  })
})

// Taken for a viewer in the US once offers were asked in the viewer's country. Every change here sends
// each JustWatch request past the relay's cache once, and each country is its own body.
test('the details form goes out only when asked, and the modal and listing bodies are pinned', async () => {
  viewerIn('America/New_York')
  const modal = await open(DUNE, 'jw:1133934')
  const page = await open(DUNE, 'jw:1133934', true)
  // Modal form includes `scoring` alongside base node fields so rating badges show immediately without details gating.
  // A larger episode window rejected both movies and shows at the API's complexity limit.
  // Include regional packages on the primary country only, retaining the 50 episode window.
  expect(JSON.parse(modal.bodies[0]!).query).toContain('episodes(limit: 50)')
  expect(sha256(modal.bodies[0]!), 'the modal body').toBe('e5f3aa6384e58666ca4d4e3c2a43d8a1b018c1345c340164d7c9b607de747c09')
  expect(modal.media.ratings).toHaveLength(4)
  expect(page.bodies[0], 'the page body').toContain('scoring {')
  // STUB-374: `scoring` moved from `DETAILS` into `nodeQuery` so both modal and page ask it consistently.
  expect(sha256(page.bodies[0]!), 'the page body').toBe('1a9499d8f76f33df954ff9e4e952990e0c0a941f692db29caeff7931a4aa77a4')
  for (const language of ['en-US', 'en-GB', 'ja-JP', 'zh-Hans', 'zh-TW']) {
    expect((await open(DUNE, 'jw:1133934', undefined, language)).bodies, language).toEqual(modal.bodies)
    expect((await open(DUNE, 'jw:1133934', true, language)).bodies, language).toEqual(page.bodies)
  }

  const listing = await listed({ search: 'Dune' })
  expect(sha256(listing[0]!), 'the listing body').toBe('abf65c5ce7c4cc911ff38e7f091bd83796130445a26078221ebd8751c532da6b')
})

const listed = async (input: object, language?: string) => {
  const bodies: string[] = []
  const context = { language, fetch: async (_: string, init: { body: string }) => (bodies.push(init.body), { json: async () => ({ data: { popularTitles: { edges: [] } } }) }) }
  await (resolvers.Subscription as any).mediaPage.subscribe(undefined, { input }, context).next()
  return bodies
}

test('listings leave seasons to the title request so one broken season cannot empty the catalogue', async () => {
  viewerIn('Asia/Tokyo')
  for (const input of [{ categories: ['SERIES'] }, { genres: ['Drama'] }, { seasonYear: 2022 }, { search: 'The Gilded Age' }]) {
    const requests = await listed(input)
    expect(requests).toHaveLength(1)
    const { query } = JSON.parse(requests[0]!)
    expect(query).toContain('popularTitles(')
    expect(query).not.toMatch(/\bseasons\b/)
  }
  const { bodies } = await open(CHERNOBYL, 'jw:88632-104891', true)
  expect(JSON.parse(bodies[0]!).query).toMatch(/\bseasons\b/)
})

test('English, Japanese and Chinese viewers share the same search and home row bodies per country', async () => {
  const pinned = { US: ['abf65c5ce7c4cc911ff38e7f091bd83796130445a26078221ebd8751c532da6b', '8aa2ed1cdaa831e0ce50e2bb77a3a1c5e16426d25c4ab09e40762752218e1ffa'], FR: ['997fbbd312e271c503b9c59716dd2c31c542b2f91821a8de25880ccd2066931e', '35ff49806aa4d69d9ff5f80ac2c12a68765ef6ebc38f3fcf0dc68b4cf5e21417'] }
  for (const [country, zone] of [['US', 'America/New_York'], ['FR', 'Europe/Paris']] as const) {
    viewerIn(zone)
    for (const language of [undefined, 'en-US', 'en-GB', 'ja-JP', 'zh-Hans', 'zh-TW']) {
      const bodies = [...await listed({ search: 'Dune' }, language), ...await listed({ categories: ['MOVIE'] }, language)]
      expect(bodies.map(sha256), `${country} ${language}`).toEqual(pinned[country])
    }
    expect((await listed({ search: 'Dune' }, 'fr-FR')).map(sha256), 'the control, a French viewer\'s').not.toEqual(pinned[country].slice(0, 1))
  }
})

test('a title the page found by search asks the details form too', async () => {
  const bodies: string[] = []
  const context = {
    findAggregatedMedia: async () => ({ titles: [{ title: 'Dune: Part Two' }], startDate: '2024-02-27', categories: ['MOVIE'] }),
    listenForMediaChanges: async function* () {},
    fetch: async (_: string, init: { body: string }) => {
      bodies.push(init.body)
      return { json: async () => init.body.includes('GetSearchTitles') ? { data: { popularTitles: { edges: [{ node: DUNE.data.node }] } } } : DUNE }
    },
  }
  const subscribe = (resolvers.Subscription as any).media.subscribe
  const { value } = await subscribe(undefined, { input: { uri: 'ag:(omdb:tt15239678)', details: true } }, context).next()
  expect(bodies.filter(body => body.includes('GetTitleNode')).every(body => body.includes('scoring {'))).toBe(true)
  expect(value.media.ratings).toHaveLength(4)
})

test('the modal and the page opening one title at once each send their own form', async () => {
  const [modal, page] = await Promise.all([open(DUNE, 'jw:1133934'), open(DUNE, 'jw:1133934', true)])
  expect(modal.bodies).toHaveLength(1)
  expect(page.bodies[0]).toContain('scoring {')
})

// 0.2 is the lowest score any other source but AniList gives a banner (unogs, Apple TV, offline), and on a tie
// `jw:` sorted first, so Netflix's own art lost to a backdrop
test('a backdrop comes after any other source\'s banner', async () => {
  const { media } = await open(DUNE, 'jw:1133934', true)
  const member = (uri: string, raw: Record<string, unknown>) => ({
    uri, origin: uri.slice(0, uri.indexOf(':')), id: uri.slice(uri.indexOf(':') + 1), owned: true, score: 0.2, raw, fieldSeq: {},
  })
  const row = aggregateFields({
    cluster: {
      id: 'cl:jw:1133934', aggUri: 'ag:(jw:1133934,nf:81546151)', scope: 'RUN', runLength: null, runLengthTier: null,
      runLengthWitnesses: 0, runLengthFrom: [], anomalies: [],
    },
    members: [member('jw:1133934', media), member('nf:81546151', { banners: [{ url: 'netflix-banner', score: 0.2 }] })],
    related: [],
    relations: [],
    locationOrigin: '',
  })
  expect((row.banners as { url: string }[])[0]!.url).toBe('netflix-banner')
  expect(row.banners).toHaveLength(6)
})

test('regional film and episode players come from the existing viewer-country request alone', async () => {
  const offer = (code: string, link: string) => ({
    monetizationType: 'ADS', package: { shortName: code }, standardWebURL: link, deeplinkURL: link,
  })
  const film = 'https://watch.plex.tv/movie/dune-part-two-2024'
  const movie = { data: { node: { ...DUNE.data.node, offers: [offer('plx', film)],
    extraOffers: [offer('tbv', 'https://tubitv.com/movies/1354')] } } }
  const found = await open(movie, 'jw:1133934', true)
  expect(found.bodies).toHaveLength(1)
  expect(found.media.episodes.filter((ep: { origin: string }) => ['plex', 'tubi'].includes(ep.origin))).toMatchObject([
    { uri: 'plex:1133934.tm1133934', episodeNumber: 1, url: film },
  ])
  const base = CHERNOBYL.data.node.seasons[0]!
  const row = 'https://www.linetv.tw/drama/14720/eps/'
  const episodes = base.episodes.map((episode, i) => ({
    ...episode, offers: [offer('lin', row + (i + 1))], extraOffers: [],
  }))
  const show = { data: { node: { ...CHERNOBYL.data.node, seasons: [{ ...base, episodes }] } } }
  const seen = await open(show, 'jw:88632-104891', true)
  expect(seen.bodies).toHaveLength(1)
  const streams = seen.media.episodes.filter((ep: { origin: string }) => ep.origin === 'stream-lin')
  expect(streams).toHaveLength(episodes.length)
  expect(streams[0]).toMatchObject({ uri: 'stream-lin:88632-104891.tse1736576', url: row + '1', mediaUri: 'jw:88632-104891' })
})
