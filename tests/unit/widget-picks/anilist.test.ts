import { afterEach, beforeEach, describe, expect, test, vi } from 'vite-plus/test'

import { Refused, searchAnime } from '../../../src/widget-picks/anilist'

// The holder's search: one POST to AniList's public API, with no cookie and no referrer, for anime alone.

const FOUND = [{ id: 154587, title: { romaji: 'Sousou no Frieren', english: 'Frieren: Beyond Journey’s End', native: '葬送のフリーレン' }, coverImage: { extraLarge: null }, format: 'TV', seasonYear: 2023 }]

const answer = (body: unknown, status = 200) => vi.fn(async (_url: string, _init: RequestInit) => new Response(JSON.stringify(body), { status }))

// the search listens for the page's report of a refused request on its document, which node has none of
const page = new EventTarget()

beforeEach(() => { vi.stubGlobal('document', page) })
afterEach(() => { vi.unstubAllGlobals() })

describe('a search', () => {
  test('asks AniList\'s public API for anime, with no cookie and no referrer, and answers what it found', async () => {
    const fetch = answer({ data: { Page: { media: FOUND } } })
    vi.stubGlobal('fetch', fetch)
    expect(await searchAnime('frieren')).toEqual(FOUND)
    expect(fetch).toHaveBeenCalledTimes(1)
    const [url, init] = fetch.mock.calls[0]!
    expect(url).toBe('https://graphql.anilist.co/')
    expect(init).toMatchObject({ method: 'POST', credentials: 'omit', referrerPolicy: 'no-referrer' })
    const { query, variables } = JSON.parse(init.body as string) as { query: string, variables: unknown }
    expect(variables).toEqual({ search: 'frieren' })
    expect(query).toContain('type:ANIME')
    expect(query).toContain('perPage:8')
  })

  test('rejects when AniList answers an error, which is no refusal', async () => {
    vi.stubGlobal('fetch', answer({ data: null, errors: [{ message: 'Too Many Requests', status: 429 }] }))
    await expect(searchAnime('frieren')).rejects.not.toBeInstanceOf(Refused)
    vi.stubGlobal('fetch', answer({ error: 'down' }, 500))
    await expect(searchAnime('frieren')).rejects.toThrow('anilist: 500')
  })

  test('is Refused when the page\'s rules kept the request from leaving, and a lost request is not', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => {
      page.dispatchEvent(Object.assign(new Event('securitypolicyviolation'), { blockedURI: 'https://graphql.anilist.co/' }))
      throw new TypeError('Failed to fetch')
    }))
    await expect(searchAnime('frieren')).rejects.toBeInstanceOf(Refused)
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch') }))
    await expect(searchAnime('frieren')).rejects.toBeInstanceOf(TypeError)
  })
})
