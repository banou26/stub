// Which sources a title's page asks, driven the way the page drives the worker (src/worker/yoga.ts)
// against every built-in source, each request answered as the browser rig answers it (tests/fake-fetch.ts) and kept here
// by the site it went to. A source that knows only videos has nothing to say of a book: asked by the book's AniList id,
// or by its title once a source has named it, it can only spend a request or answer a show of the same name. It is
// still asked while nothing has said what the title is, since a title wrongly taken for a book would lose its video
// sources and its Play button.
import { afterAll, beforeAll, expect, test, vi } from 'vite-plus/test'

import { subscribe } from './yoga-client'
import CHAINSAW_MAN from '../sources/anilist/__fixtures__/anilist-manga-105778.json'

const { asked } = vi.hoisted(() => ({ asked: [] as string[] }))

// Chainsaw Man's anime, which has the manga's name: AniList's answer for it, as the manga's but filed as an anime
const ANIME = {
  data: {
    Media: {
      ...CHAINSAW_MAN.data.Media,
      id: 127230, idMal: 44511, type: 'ANIME', format: 'TV', episodes: 12, chapters: null, volumes: null,
      startDate: { year: 2022, month: 10, day: 12 }, siteUrl: 'https://anilist.co/anime/127230', externalLinks: [], relations: { edges: [] },
    },
  },
}

vi.mock('../../../src/worker/fetch', async () => {
  const { answer } = await import('../../fake-fetch')
  const recorded = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input)
    asked.push(url)
    if (url === 'https://graphql.anilist.co/' && typeof init?.body === 'string' && JSON.parse(init.body).variables?.id === ANIME.data.Media.id) return Response.json(ANIME)
    return await answer(url, init as never) ?? new Response('', { status: 404 })
  }
  return { fetch: recorded, fetchWithBackoff: recorded }
})
vi.stubGlobal('location', new URL('http://localhost/'))

const { osraResolvers, yoga } = await import('../../../src/worker/yoga')
const { closeGraph, enableGraph } = await import('../../../src/worker/graph')

const SITES: Record<string, string> = {
  'graphql.anilist.co': 'AniList',
  'kitsu.io': 'Kitsu',
  'graphql.animethemes.moe': 'AnimeThemes',
  'www.crunchyroll.com': 'Crunchyroll',
  'unogs.com': 'uNoGS',
  'apis.justwatch.com': 'JustWatch',
  'uts-api.itunes.apple.com': 'Apple TV',
  'shonenjumpplus.com': 'Shonen Jump+',
}

const QUERY = 'subscription ($input: MediaInput!) { media(input: $input) { uri categories settled } }'

/** The sources a page's media subscription with `input` asked until it settled, by name, each once. */
const sourcesAsked = async (input: Record<string, unknown>) => {
  asked.length = 0
  const stream = subscribe({ server: yoga, context: {} }, QUERY, { input })
  try {
    const { data, error } = await stream.until(result => result.error || result.data?.media?.settled)
    expect(error).toBeUndefined()
    const sources = new Set(asked.map(url => new URL(url).hostname).map(host => SITES[host] ?? host))
    return { categories: data.media.categories, sources: [...sources].sort() }
  } finally {
    stream.close()
  }
}

beforeAll(() => osraResolvers.setReadStore('graph'))

afterAll(async () => {
  await enableGraph(false)
  await closeGraph()
})

test('a book\'s page asks the video sources only while nothing has said it is a book', async () => {
  const input = { uri: 'ag:(anilist:105778)', slug: 'chainsaw-man', details: true }
  expect(await sourcesAsked(input)).toEqual({
    categories: ['MANGA'],
    // asked by the AniList id the address names, before AniList's answer files the title as a manga
    sources: ['AniList', 'AnimeThemes', 'Kitsu'],
  })
  expect(await sourcesAsked(input), 'the book is already in the graph').toEqual({
    categories: ['MANGA'],
    sources: ['AniList'],
  })
})

test('a book\'s chapter list, which only a page that knows it is a book asks for, asks no video source', async () => {
  expect(await sourcesAsked({ uri: 'ag:(anilist:105778)', slug: 'chainsaw-man', units: true })).toEqual({
    categories: ['MANGA'],
    sources: ['AniList', 'Shonen Jump+'],
  })
})

test('an anime with a manga of the same name asks every video source', async () => {
  const { categories, sources } = await sourcesAsked({ uri: 'ag:(anilist:127230)', slug: 'chainsaw-man', details: true })
  expect(categories).toEqual(['ANIME', 'SERIES'])
  expect(sources).toEqual(expect.arrayContaining(['AnimeThemes', 'Apple TV', 'Crunchyroll', 'JustWatch', 'Kitsu']))
})
