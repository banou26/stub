import { describe, expect, test } from 'vite-plus/test'
import { parseHTML } from 'linkedom'

import { simklTarget } from '../../../../src/sources/simkl/identity'
import { listEntryOf, readSimklRow } from '../../../../src/sources/simkl/list-api'
import first from './__fixtures__/anime-1990194.json'
import second from './__fixtures__/anime-2595284.json'
import third from './__fixtures__/anime-3063278.json'

// The recorded public records share IMDb and TMDB IDs, even the slug.
const runs = [first, second, third].map(({ ids }) => ({ type: 'anime' as const, ids }))
const picked = (id: string, type = 'anime') => ({ kind: 'title', title: { id, type } })
const catalog = {
  lookup: () => ({ anilist: 154587, mal: 52991, kitsu: 46474, anidb: 17617 }),
}

describe('a Simkl tracker target', () => {
  test('finds the exact run, regardless of which sequel answered first', () => {
    for (const rows of [runs, [...runs].reverse()]) {
      expect(simklTarget('ag:(anilist:154587,imdb:tt22248376)', rows)).toEqual(picked('1990194'))
      expect(simklTarget('ag:(mal:59978,tmdb:209867-s2)', rows)).toEqual(picked('2595284'))
      expect(simklTarget('kitsu:49240', rows)).toEqual(picked('2595284'))
      expect(simklTarget('anidb:19977', rows)).toEqual(picked('3063278'))
      expect(simklTarget('simkl:3063278', rows)).toEqual(picked('3063278'))
      expect(simklTarget('imdb:tt22248376', rows)).toEqual({ kind: 'none' })
      expect(simklTarget('tmdb:209867', rows)).toEqual({ kind: 'none' })
    }
  })

  test('can widen an anime through the catalogue, never a book', () => {
    const partial = [{ type: 'anime' as const, ids: { mal: '52991', simkl: 1990194 } }]
    expect(simklTarget('anilist:154587', partial, catalog)).toEqual(picked('1990194'))
    expect(simklTarget('anilist:154587', partial, catalog, 'BOOK')).toEqual({ kind: 'none' })
    expect(simklTarget('simkl:1990194', runs, catalog, 'BOOK')).toEqual({ kind: 'none' })
  })

  test('a secondary ID alone cannot confirm a named anime run', () => {
    expect(simklTarget('ag:(anilist:154587,simkl:1990194)', [
      { type: 'anime', ids: { simkl: 1990194, imdb: 'tt22248376' } },
    ])).toEqual({ kind: 'none' })
  })

  test('a second season opens its own progress even when the first row has the same slug', () => {
    const target = simklTarget('ag:(mal:59978,imdb:tt22248376)', runs)
    if (target.kind !== 'title') throw new Error('the second season was not resolved')
    const html = [first, second].map(({ ids }, i) =>
      `<a class="SimklItem list-watching rating-empty" href="/anime/${ids.simkl}/${ids.slug}" data-id="${ids.simkl}"
          style="--episodes-watched-count:'${i === 0 ? 28 : 3}'"></a>`).join('')
    const row = readSimklRow(parseHTML('<html></html>').document, html, target.title)
    if (!row) throw new Error('the second season has no list entry')
    expect(listEntryOf('viewer', row)).toMatchObject({ progress: 3, mediaUri: 'simkl:2595284', score: null })
  })

  test('refuses conflicting identities, including when Stub has a single catalogue key', () => {
    for (const uri of [
      'ag:(simkl:1990194,simkl:2595284,mal:52991)',
      'ag:(anilist:154587,mal:59978)',
      'ag:(anilist:154587,simkl:2595284)',
      'ag:(anilist:154587,anilist:182255)',
    ]) expect(simklTarget(uri, runs).kind, uri).toBe('ambiguous')
    expect(simklTarget('ag:(anilist:154587,mal:59978)', runs, catalog).kind).toBe('ambiguous')
    expect(simklTarget('ag:(anilist:154587,mal:59978)', [runs[0]!]).kind).toBe('ambiguous')
    expect(simklTarget('simkl:1990194', [{ type: 'anime' }, { type: 'anime', ids: { simkl: -1 } }])).toEqual({ kind: 'none' })
  })

  test('distinguishes a film and a series with the same TMDB number and protects season counts', () => {
    const details = [
      { type: 'movies' as const, ids: { simkl: 60002, tmdb: '550', imdb: 'tt0137523' } },
      { type: 'tv' as const, ids: { simkl: 10002, tmdb: '550', imdb: 'tt0000001' } },
    ]
    expect(simklTarget('tmdb:movie-550', details)).toEqual(picked('60002', 'movies'))
    expect(simklTarget('omdb:tt0137523', details)).toEqual(picked('60002', 'movies'))
    expect(simklTarget('ag:(tmdb:movie-550,imdb:tt0000001)', details).kind).toBe('ambiguous')
    expect(simklTarget('ag:(omdb:tt0137523,imdb:tt0000001)', details).kind).toBe('ambiguous')
    expect(simklTarget('tmdb:550', details)).toEqual(picked('10002', 'tv'))
    expect(simklTarget('ag:(tmdb:550-s2,imdb:tt0000001,simkl:10002)', details)).toEqual({ kind: 'none' })
    expect(simklTarget('tmdb:movie-550', [{ type: 'anime', ids: { tmdbm: '550', simkl: 1 } }]))
      .toEqual({ kind: 'title', title: { id: '1', type: 'anime', film: true } })
  })
})
