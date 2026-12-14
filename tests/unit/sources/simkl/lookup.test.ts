import { describe, expect, test } from 'vite-plus/test'

import type { CatalogLookup } from '../../../../src/tracking/identity'
import { lookupSimklTitle, type SimklLookupContext } from '../../../../src/sources/simkl/lookup'
import first from './__fixtures__/anime-1990194.json'
import second from './__fixtures__/anime-2595284.json'
import third from './__fixtures__/anime-3063278.json'

// Reduced public redirects and details checked signed out on 2026-12-14.
const redirect = (path: string) => new Response(null, { status: 301, headers: { location: 'https://simkl.com' + path } })
const replies = (answers: Response[], catalog: CatalogLookup = { lookup: () => undefined }) => {
  const controller = new AbortController()
  const calls: string[] = []
  const ctx: SimklLookupContext = {
    request: { signal: controller.signal },
    catalog: async () => catalog,
    fetch: async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : input)
      expect(url.origin).toBe('https://api.simkl.com')
      expect(init).toEqual({ signal: controller.signal, credentials: 'omit', redirect: 'manual' })
      calls.push(url.pathname + url.search)
      const next = answers.shift()
      if (!next) throw new Error('unexpected public lookup')
      return next
    },
  }
  return { ctx, calls, controller }
}

describe('public Simkl title lookup', () => {
  test('reuses the offline catalogue and checks the run ID in the actual detail', async () => {
    const { ctx, calls } = replies([redirect('/anime/2595284/sousou-no-frieren'), Response.json(second)], {
      lookup: () => ({ anilist: 182255, mal: 59978, kitsu: 49240, anidb: 18886 }),
    })
    expect(await lookupSimklTitle('ag:(offline:mal-59978,imdb:tt22248376,tmdb:209867-s2)', ctx))
      .toEqual({ kind: 'title', title: { type: 'anime', id: '2595284' } })
    expect(calls).toEqual(['/redirect?to=simkl&anilist=182255', '/anime/2595284?extended=full'])
  })

  test('the run redirect alone cannot identify a season or contradict the record', async () => {
    const query = 'ag:(mal:59978,imdb:tt22248376)'
    expect(await lookupSimklTitle(query, replies([redirect('/anime/1990194'), Response.json(first)]).ctx)).toEqual({ kind: 'none' })
    expect(await lookupSimklTitle(query, replies([redirect('/anime/1990194'), Response.json(second)]).ctx)).toEqual({ kind: 'none' })
    expect(await lookupSimklTitle('ag:(mal:59978,simkl:1990194)', replies([redirect('/anime/2595284')]).ctx))
      .toEqual({ kind: 'ambiguous', candidates: ['simkl:1990194', 'simkl:2595284'] })
  })

  test('falls back to another run ID on a miss, never to a show ID', async () => {
    const { ctx, calls } = replies([redirect('/'), redirect('/anime/3063278/sousou-no-frieren'), Response.json(third)])
    expect(await lookupSimklTitle('ag:(anilist:2147483647,mal:63816,imdb:tt22248376)', ctx))
      .toEqual({ kind: 'title', title: { type: 'anime', id: '3063278' } })
    expect(calls).toEqual(['/redirect?to=simkl&anilist=2147483647', '/redirect?to=simkl&mal=63816', '/anime/3063278?extended=full'])
  })

  test('uses direct Simkl IDs and recognises films filed as anime', async () => {
    const { ctx, calls } = replies([redirect('/anime/543146/kimi-no-na-wa'), Response.json({
      anime_type: 'movie', ids: { simkl: 543146, mal: '32281', anilist: '21519', imdb: 'tt5311514', tmdb: '372058' },
    })])
    expect(await lookupSimklTitle('simkl:543146', ctx)).toEqual({ kind: 'title', title: { type: 'anime', id: '543146', film: true } })
    expect(calls[0]).toBe('/redirect?to=simkl&simkl=543146')
  })

  test('keeps movie and show number spaces apart, including a public detail cache miss', async () => {
    const movie = replies([redirect('/movies/53894/fight-club'), Response.json({ ids: { simkl: 53894, tmdb: '550', imdb: 'tt0137523' } })])
    const tv = replies([redirect('/tv/6405/till-death-us-do-part'), new Response(null, { status: 412 })])
    expect(await lookupSimklTitle('tmdb:movie-550', movie.ctx)).toEqual({ kind: 'title', title: { type: 'movies', id: '53894' } })
    expect(await lookupSimklTitle('tmdb:550', tv.ctx)).toEqual({ kind: 'title', title: { type: 'tv', id: '6405' } })
    expect(movie.calls[0]).toBe('/redirect?to=simkl&type=movie&tmdb=550')
    expect(tv.calls[0]).toBe('/redirect?to=simkl&type=tv&tmdb=550')
  })

  test('an IMDb show redirect to the first anime season is insufficient', async () => {
    const { ctx, calls } = replies([redirect('/anime/1990194/sousou-no-frieren')])
    expect(await lookupSimklTitle('omdb:tt22248376', ctx)).toEqual({ kind: 'none' })
    expect(calls).toEqual(['/redirect?to=simkl&imdb=tt22248376'])
  })

  test('a detail cache miss cannot excuse a conflicting type or a second unconfirmed ID', async () => {
    const wrongType = replies([redirect('/tv/6405')])
    expect(await lookupSimklTitle('tmdb:movie-550', wrongType.ctx)).toEqual({ kind: 'none' })
    expect(wrongType.calls).toHaveLength(1)
    const two = replies([redirect('/tv/6405'), new Response(null, { status: 412 })])
    await expect(lookupSimklTitle('ag:(tmdb:550,imdb:tt0137523)', two.ctx)).rejects.toThrow('412')
  })

  test('asks nothing for books, unknown IDs, a season with a TV parent or an ambiguous address', async () => {
    const { ctx, calls } = replies([])
    ctx.catalog = async () => { throw new Error('unexpected catalogue read') }
    expect(await lookupSimklTitle('anilist:154587', ctx, 'BOOK')).toEqual({ kind: 'none' })
    for (const uri of ['ag:(tmdb:1399-s2,simkl:17465,imdb:tt0944947)', 'simkl:123-s1e1', 'tvmaze:1']) {
      expect(await lookupSimklTitle(uri, ctx)).toEqual({ kind: 'none' })
    }
    expect(await lookupSimklTitle('ag:(simkl:1,simkl:2)', ctx)).toMatchObject({ kind: 'ambiguous' })
    expect(calls).toEqual([])
  })

  test.each(['tvmaze:82-s2', 'appletv:umc.cmc.123-s2', 'jw:222366-490814', 'cr:G24H1N3MP-GS00374452'])(
    'a season named only by %s must not take the IMDb show count', async season => {
      const { ctx, calls } = replies([redirect('/tv/17465'), Response.json({ ids: { simkl: 17465, imdb: 'tt0944947' } })])
      expect(await lookupSimklTitle(`ag:(${season},imdb:tt0944947)`, ctx)).toEqual({ kind: 'none' })
      expect(calls).toEqual([])
    },
  )

  test('rejects unrelated destinations without following redirects', async () => {
    for (const location of ['https://simkl.com/', 'https://elsewhere.invalid/anime/1990194', 'https://simkl.com/tv/123/details/1']) {
      const { ctx, calls } = replies([new Response(null, { status: 301, headers: { location } })])
      expect(await lookupSimklTitle('mal:52991', ctx)).toEqual({ kind: 'none' })
      expect(calls).toHaveLength(1)
    }
  })

  test('a failed public read is not an unknown ID, and cancellation stops work', async () => {
    await expect(lookupSimklTitle('mal:52991', replies([new Response(null, { status: 429 })]).ctx)).rejects.toThrow('429')
    for (const status of [412, 503]) {
      await expect(lookupSimklTitle('mal:52991', replies([redirect('/anime/1990194'), new Response(null, { status })]).ctx))
        .rejects.toThrow(String(status))
    }
    const { ctx, calls, controller } = replies([])
    controller.abort()
    await expect(lookupSimklTitle('mal:52991', ctx)).rejects.toMatchObject({ name: 'AbortError' })
    expect(calls).toEqual([])
  })

  test('cancelling while a redirect is in flight prevents the detail request', async () => {
    const { ctx, calls, controller } = replies([redirect('/anime/1990194')])
    const send = ctx.fetch
    ctx.fetch = async (input, init) => {
      const response = await send(input, init)
      controller.abort()
      return response
    }
    await expect(lookupSimklTitle('mal:52991', ctx)).rejects.toMatchObject({ name: 'AbortError' })
    expect(calls).toEqual(['/redirect?to=simkl&mal=52991'])
  })
})
