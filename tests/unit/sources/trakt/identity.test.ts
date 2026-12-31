// Which Trakt show, season, episodes, or movie a media is, over saved public answers (__fixtures__/tracker).
import { readFileSync, readdirSync } from 'node:fs'
import { describe, expect, test } from 'vite-plus/test'

import type { AnimeSeries } from '../../../../src/sources/anizip/extractor'
import type { CatalogLookup } from '../../../../src/tracking/identity'

import { forPage } from '../../../../src/i18n/said'
import {
  resolveTraktTarget, targetOfKey, traktKeyOf, traktKeysOf,
  type IdentityReads, type JustWatchSeasonInfo, type TraktKey, type TraktTargetResult, type TvmazeExternals,
} from '../../../../src/sources/trakt/identity'
import { inEnglish } from '../../in-english'

const DIR = `${__dirname}/__fixtures__/tracker`
const saved = (name: string) => JSON.parse(readFileSync(`${DIR}/${name}`, 'utf8'))

const RUNS: AnimeSeries[] = readdirSync(DIR).filter(name => name.startsWith('anizip-')).map(saved)

const DUNE = { trakt: 486228, slug: 'dune-2021', title: 'Dune' }
const YOUR_NAME = { trakt: 247228, slug: 'your-name-2016', title: 'Your Name.' }

const ROUTES: Record<string, unknown> = {
  '/search/tvdb/424536?type=show': 'search-tvdb-424536.json',
  '/search/tvdb/267440?type=show': 'search-tvdb-267440.json',
  '/search/tvdb/405920?type=show': 'search-tvdb-405920.json',
  '/search/tmdb/120089?type=show': 'search-tmdb-120089.json',
  '/search/imdb/tt22248376?type=movie,show': 'search-imdb-tt22248376.json',
  '/search/imdb/tt13706018?type=movie,show': 'search-imdb-tt13706018.json',
  '/search/tmdb/438631?type=movie': [{ type: 'movie', movie: { title: 'Dune', ids: { trakt: 486228, slug: 'dune-2021' } } }],
  '/search/imdb/tt1160419?type=movie,show': [{ type: 'movie', movie: { title: 'Dune', ids: { trakt: 486228, slug: 'dune-2021' } } }],
  '/search/imdb/tt5311514?type=movie': [{ type: 'movie', movie: { title: 'Your Name.', ids: { trakt: 247228, slug: 'your-name-2016' } } }],
  '/shows/198225/seasons?extended=episodes': 'seasons-198225.json',
  '/shows/1420/seasons?extended=episodes': 'seasons-1420.json',
  '/shows/190742/seasons?extended=episodes': 'seasons-190742.json',
  '/shows/frieren-beyond-journey-s-end': '../show-frieren.json',
}

/** The saved answers by path, `runs` in place of ani.zip's own, and every read recorded. */
const fake = ({
  runs = RUNS,
  routes = ROUTES,
  tvmaze = {},
  justwatch = {},
}: {
  runs?: AnimeSeries[]
  routes?: Record<string, unknown>
  tvmaze?: Record<string, TvmazeExternals | undefined | Error>
  justwatch?: Record<string, JustWatchSeasonInfo | undefined | Error>
} = {}) => {
  const asked: string[] = []
  const reads: IdentityReads = {
    trakt: async <T>(path: string) => {
      asked.push(path)
      const route = routes[path]
      return (typeof route === 'string' ? saved(route) : route) as T | undefined
    },
    anizip: async (by, id) => {
      asked.push(`ani.zip ${by} ${id}`)
      return runs.find(run => String(run.mappings[`${by}_id`]) === id) ?? 'Not Found' as never
    },
    tvmaze: async id => {
      asked.push(`tvmaze ${id}`)
      const entry = tvmaze[id]
      if (entry instanceof Error) throw entry
      return entry
    },
    justwatch: async (showId, seasonObjectId) => {
      asked.push(`jw ${showId}-${seasonObjectId}`)
      const entry = justwatch[`${showId}-${seasonObjectId}`]
      if (entry instanceof Error) throw entry
      return entry
    },
  }
  return { reads, asked }
}

const FRIEREN = { trakt: 198225, slug: 'frieren-beyond-journey-s-end', title: "Frieren: Beyond Journey's End" }
const TITAN = { trakt: 1420, slug: 'attack-on-titan', title: 'Attack on Titan' }
const SPY = { trakt: 190742, slug: 'spy-x-family', title: 'SPY x FAMILY' }

const run = (id: string): TraktKey => ({ kind: 'run', by: 'anilist', id })

describe('what a media is asked by', () => {
  const ROWS = [
    { mal: 52991, anilist: 154587, kitsu: 46474, anidb: 17617 },
    { mal: 59978, anilist: 182255, kitsu: 49240, anidb: 18886 },
  ]
  const catalog: CatalogLookup = { lookup: (origin, id) => ROWS.find(row => row[origin] === id) }

  test('a run by its AniList id, found through the catalogue when the media names only its MyAnimeList one', () => {
    expect(traktKeyOf('ag:(anilist:182255)', catalog)).toEqual({ kind: 'key', key: run('182255') })
    expect(traktKeyOf('ag:(mal:59978)', catalog)).toEqual({ kind: 'key', key: run('182255') })
    expect(traktKeyOf('ag:(mal:59978)')).toEqual({ kind: 'key', key: { kind: 'run', by: 'mal', id: '59978' } })
  })

  test('the run before the TMDB season of the same cluster', () => {
    expect(traktKeyOf('ag:(anilist:154587,tmdb:209867-s1)', catalog)).toEqual({ kind: 'key', key: run('154587') })
  })

  test('AMBIGUOUS where stub\'s own tracker is: a cluster that welded two runs', () => {
    expect(traktKeyOf('ag:(anilist:154587,mal:59978)', catalog)).toEqual({ kind: 'ambiguous', candidates: ['anilist:154587', 'mal:59978'] })
  })

  test('TMDB movie before season/show, then Trakt slug, IMDb, and OMDb tt id', () => {
    expect(traktKeyOf('ag:(tmdb:movie-438631,omdb:tt1160419)')).toEqual({ kind: 'key', key: { kind: 'movie', by: 'tmdb', id: '438631' } })
    expect(traktKeyOf('ag:(tmdb:120089-s2,imdb:tt13706018)')).toEqual({ kind: 'key', key: { kind: 'season', tmdb: '120089', season: 2 } })
    expect(traktKeyOf('ag:(trakt:frieren-beyond-journey-s-end,imdb:tt22248376)')).toEqual({ kind: 'key', key: { kind: 'show', by: 'trakt', id: 'frieren-beyond-journey-s-end' } })
    expect(traktKeyOf('ag:(imdb:tt22248376)')).toEqual({ kind: 'key', key: { kind: 'show', by: 'imdb', id: 'tt22248376' } })
    expect(traktKeyOf('omdb:tt1160419')).toEqual({ kind: 'key', key: { kind: 'show', by: 'imdb', id: 'tt1160419' } })
  })

  test('nothing to ask by: a bare TMDB/TVmaze/JustWatch id, season 0, or no id Trakt knows', () => {
    expect(traktKeyOf('ag:(tmdb:209867)')).toEqual({ kind: 'none' })
    expect(traktKeyOf('ag:(tvmaze:60458)')).toEqual({ kind: 'none' })
    expect(traktKeyOf('ag:(tvmaze:60458-s0)')).toEqual({ kind: 'none' })
    expect(traktKeyOf('ag:(jw:330947)')).toEqual({ kind: 'none' })
    expect(traktKeyOf('ag:(jw:0-1)')).toEqual({ kind: 'none' })
    expect(traktKeyOf('ag:(jw:1-0)')).toEqual({ kind: 'none' })
    expect(traktKeyOf('ag:(cr:GG5H5XQX4)')).toEqual({ kind: 'none' })
  })

  test('recognizes TVmaze and JustWatch season keys in priority order without falling through to whole-show keys', () => {
    expect(traktKeysOf('ag:(jw:330947-376680,tvmaze:60458-s1)')).toEqual({
      kind: 'keys',
      keys: [
        { kind: 'tvmaze-season', tvmaze: '60458', season: 1 },
        { kind: 'jw-season', show: '330947', seasonObjectId: 376680 },
      ],
    })
    expect(traktKeyOf('ag:(jw:330947-376680,tvmaze:60458-s1)')).toEqual({
      kind: 'key',
      key: { kind: 'tvmaze-season', tvmaze: '60458', season: 1 },
    })
    expect(traktKeyOf('ag:(jw:287292-297253,nf:81446288-1)')).toEqual({
      kind: 'key',
      key: { kind: 'jw-season', show: '287292', seasonObjectId: 297253 },
    })
    expect(traktKeyOf('ag:(jw:287292-395239)')).toEqual({
      kind: 'key',
      key: { kind: 'jw-season', show: '287292', seasonObjectId: 395239 },
    })
    expect(traktKeyOf('ag:(tvmaze:60458-s1)')).toEqual({
      kind: 'key',
      key: { kind: 'tvmaze-season', tvmaze: '60458', season: 1 },
    })
    expect(traktKeysOf('ag:(tmdb:171802-s1,tvmaze:60458-s1,jw:330947-376680,imdb:tt18224594,trakt:blade-runner-2099)')).toEqual({
      kind: 'keys',
      keys: [
        { kind: 'season', tmdb: '171802', season: 1 },
        { kind: 'tvmaze-season', tvmaze: '60458', season: 1 },
        { kind: 'jw-season', show: '330947', seasonObjectId: 376680 },
      ],
    })
    expect(traktKeysOf('ag:(anilist:154587,tvmaze:52279-s1,jw:222366-230388)', catalog)).toEqual({
      kind: 'keys',
      keys: [run('154587')],
    })
    expect(traktKeysOf('ag:(tmdb:movie-438631,jw:12345-67890)')).toEqual({
      kind: 'keys',
      keys: [{ kind: 'movie', by: 'tmdb', id: '438631' }],
    })
    expect(traktKeyOf('ag:(tvmaze:60458-s1,tvmaze:60458-s2)')).toEqual({
      kind: 'ambiguous',
      candidates: ['tvmaze:60458-s1', 'tvmaze:60458-s2'],
    })
    expect(traktKeyOf('ag:(jw:287292-297253,jw:287292-395239)')).toEqual({
      kind: 'ambiguous',
      candidates: ['jw:287292-297253', 'jw:287292-395239'],
    })
  })
})

describe('the range or movie a target resolves to', () => {
  test.each([
    ['154587', 'Frieren, its first run', FRIEREN, 1, 1, 28],
    ['182255', 'Frieren, its second run inside the same Trakt season', FRIEREN, 1, 29, 38],
    ['110277', 'Attack on Titan, The Final Season', TITAN, 4, 1, 16],
    ['131681', 'Attack on Titan, The Final Season Part 2', TITAN, 4, 17, 28],
    ['140960', 'SPY x FAMILY, its first cour', SPY, 1, 1, 12],
    ['142838', 'SPY x FAMILY, its second cour', SPY, 1, 13, 25],
  ])('AniList %s, %s', async (id, _name, show, season, from, to) => {
    expect(await targetOfKey(run(id), fake().reads)).toEqual({ kind: 'target', target: { kind: 'show', range: { show, season, from, to } } })
  })

  test("asks ani.zip, then Trakt's lookup by the TVDB show, then the show's season listing", async () => {
    const { reads, asked } = fake()
    await targetOfKey(run('182255'), reads)
    expect(asked).toEqual(['ani.zip anilist 182255', '/search/tvdb/424536?type=show', '/shows/198225/seasons?extended=episodes'])
  })

  test("a run Trakt splits over two seasons has no target", async () => {
    const seasons = saved('seasons-1420.json') as { number: number, episodes: { ids: { tvdb: number } }[] }[]
    const finalSeason = structuredClone(RUNS.find(each => each.mappings.anilist_id === 110277)!)
    finalSeason.episodes['16']!.tvdbId = seasons.find(each => each.number === 3)!.episodes[0]!.ids.tvdb
    expect(await targetOfKey(run('110277'), fake({ runs: [finalSeason] }).reads)).toMatchObject({ kind: 'none', why: inEnglish('Trakt splits this run over seasons 3 and 4') })
  })

  test("ani.zip's specials do not place a run", async () => {
    const seasons = saved('seasons-198225.json') as { number: number, episodes: { number: number, ids: { tvdb: number } }[] }[]
    const secondRun = structuredClone(RUNS.find(each => each.mappings.anilist_id === 182255)!)
    secondRun.episodes['S7']!.tvdbId = seasons.find(each => each.number === 1)!.episodes.find(each => each.number === 5)!.ids.tvdb
    expect(await targetOfKey(run('182255'), fake({ runs: [secondRun] }).reads)).toEqual({ kind: 'target', target: { kind: 'show', range: { show: FRIEREN, season: 1, from: 29, to: 38 } } })
  })

  test("a run with no matching episodes or no TVDB id has none, while an ani.zip MOVIE resolves via movie search", async () => {
    const unlisted = structuredClone(RUNS.find(each => each.mappings.anilist_id === 182255)!)
    for (const episode of Object.values(unlisted.episodes)) episode.tvdbId += 1_000_000_000
    expect(await targetOfKey(run('182255'), fake({ runs: [unlisted] }).reads)).toMatchObject({ kind: 'none' })

    const noTvdb = structuredClone(unlisted)
    noTvdb.mappings.thetvdb_id = null
    const { reads, asked } = fake({ runs: [noTvdb] })
    expect(await targetOfKey(run('182255'), reads)).toMatchObject({ kind: 'none' })
    expect(asked).toEqual(['ani.zip anilist 182255'])

    const animeMovie = structuredClone(RUNS[0]!)
    animeMovie.mappings = { anilist_id: 21519, type: 'MOVIE', imdb_id: 'tt5311514', themoviedb_id: 372058, thetvdb_id: null } as never
    expect(await targetOfKey(run('21519'), fake({ runs: [animeMovie] }).reads)).toEqual({ kind: 'target', target: { kind: 'movie', movie: YOUR_NAME } })
  })

  test('resolves TMDB movies and IMDb movies directly', async () => {
    expect(await targetOfKey({ kind: 'movie', by: 'tmdb', id: '438631' }, fake().reads)).toEqual({ kind: 'target', target: { kind: 'movie', movie: DUNE } })
    expect(await targetOfKey({ kind: 'show', by: 'imdb', id: 'tt1160419' }, fake().reads)).toEqual({ kind: 'target', target: { kind: 'movie', movie: DUNE } })
  })
})

describe('a season or whole show', () => {
  test("a TMDB season is Trakt's season of the same number, whole", async () => {
    expect(await targetOfKey({ kind: 'season', tmdb: '120089', season: 2 }, fake().reads)).toEqual({ kind: 'target', target: { kind: 'show', range: { show: SPY, season: 2, from: 1, to: 12 } } })
    expect(await targetOfKey({ kind: 'season', tmdb: '120089', season: 9 }, fake().reads)).toMatchObject({ kind: 'none', why: inEnglish('Trakt has no season 9 of this show') })
  })

  test('a whole show is its one regular season, by Trakt slug or IMDb id', async () => {
    const whole = { kind: 'target', target: { kind: 'show', range: { show: FRIEREN, season: 1, from: 1, to: 38 } } }
    expect(await targetOfKey({ kind: 'show', by: 'trakt', id: 'frieren-beyond-journey-s-end' }, fake().reads)).toEqual(whole)
    expect(await targetOfKey({ kind: 'show', by: 'imdb', id: 'tt22248376' }, fake().reads)).toEqual(whole)
  })

  test('a season Trakt lists with no episodes yet does not count', async () => {
    const routes = { ...ROUTES, '/shows/198225/seasons?extended=episodes': [...saved('seasons-198225.json'), { number: 2, episodes: [] }] }
    expect(await targetOfKey({ kind: 'show', by: 'trakt', id: 'frieren-beyond-journey-s-end' }, fake({ routes }).reads)).toEqual({ kind: 'target', target: { kind: 'show', range: { show: FRIEREN, season: 1, from: 1, to: 38 } } })
  })

  test('a show Trakt keeps in several seasons has none', async () => {
    expect(await targetOfKey({ kind: 'show', by: 'imdb', id: 'tt13706018' }, fake().reads)).toMatchObject({ kind: 'none', why: inEnglish('Trakt keeps this show in seasons: open one of them') })
  })

  test('no show for the id has none, and a read that failed rejects so it is asked again', async () => {
    expect(await targetOfKey({ kind: 'season', tmdb: '120089', season: 1 }, fake({ routes: { '/search/tmdb/120089?type=show': [] } }).reads)).toMatchObject({ kind: 'none', why: inEnglish('Trakt has no show for this media') })
    await expect(targetOfKey({ kind: 'season', tmdb: '120089', season: 1 }, fake({ routes: {} }).reads)).rejects.toThrow('Trakt did not answer /search/tmdb/120089')
  })

  test('resolves TVmaze seasons via IMDb first, then TVDB, and handles missing data and failures', async () => {
    const BLADE_RUNNER = { trakt: 193839, slug: 'blade-runner-2099', title: 'Blade Runner 2099' }
    const brSeasons = [{ number: 1, episodes: Array.from({ length: 8 }, (_, idx) => ({ number: idx + 1 })) }]
    const routes = {
      '/search/imdb/tt18224594?type=show': [{ type: 'show', show: { title: 'Blade Runner 2099', ids: { trakt: 193839, slug: 'blade-runner-2099' } } }],
      '/search/tvdb/424855?type=show': [{ type: 'show', show: { title: 'Blade Runner 2099', ids: { trakt: 193839, slug: 'blade-runner-2099' } } }],
      '/shows/193839/seasons?extended=episodes': brSeasons,
    }
    const byImdb = fake({ routes, tvmaze: { '60458': { imdb: 'tt18224594', thetvdb: 424855 } } })
    expect(await targetOfKey({ kind: 'tvmaze-season', tvmaze: '60458', season: 1 }, byImdb.reads)).toEqual({
      kind: 'target',
      target: { kind: 'show', range: { show: BLADE_RUNNER, season: 1, from: 1, to: 8 } },
    })
    expect(byImdb.asked).toEqual(['tvmaze 60458', '/search/imdb/tt18224594?type=show', '/shows/193839/seasons?extended=episodes'])

    const byTvdb = fake({ routes: { ...routes, '/search/imdb/tt18224594?type=show': [] }, tvmaze: { '60458': { imdb: 'tt18224594', thetvdb: 424855 } } })
    expect(await targetOfKey({ kind: 'tvmaze-season', tvmaze: '60458', season: 1 }, byTvdb.reads)).toEqual({
      kind: 'target',
      target: { kind: 'show', range: { show: BLADE_RUNNER, season: 1, from: 1, to: 8 } },
    })
    expect(byTvdb.asked).toEqual(['tvmaze 60458', '/search/imdb/tt18224594?type=show', '/search/tvdb/424855?type=show', '/shows/193839/seasons?extended=episodes'])

    expect(await targetOfKey({ kind: 'tvmaze-season', tvmaze: '60458', season: 2 }, byImdb.reads)).toMatchObject({ kind: 'none', why: inEnglish('Trakt has no season 2 of this show') })
    expect(await targetOfKey({ kind: 'tvmaze-season', tvmaze: '60458', season: 1 }, fake({ routes, tvmaze: { '60458': { imdb: null, thetvdb: null } } }).reads)).toMatchObject({ kind: 'none', why: inEnglish('Trakt has no show for this media') })
    expect(await targetOfKey({ kind: 'tvmaze-season', tvmaze: '60458', season: 1 }, fake({ routes, tvmaze: {} }).reads)).toMatchObject({ kind: 'none', why: inEnglish('Trakt has no show for this media') })
    await expect(targetOfKey({ kind: 'tvmaze-season', tvmaze: '60458', season: 1 }, fake({ routes, tvmaze: { '60458': new Error('TVmaze answered 503') } }).reads)).rejects.toThrow('TVmaze answered 503')
  })

  test('resolves JustWatch seasons via TMDB first, then IMDb, and handles missing data and failures', async () => {
    const FROM = { trakt: 188205, slug: 'from', title: 'FROM' }
    const fromSeasons = [1, 2].map(number => ({ number, episodes: Array.from({ length: 10 }, (_, idx) => ({ number: idx + 1 })) }))
    const routes = {
      '/search/tmdb/124364?type=show': [{ type: 'show', show: { title: 'FROM', ids: { trakt: 188205, slug: 'from' } } }],
      '/search/imdb/tt9813792?type=show': [{ type: 'show', show: { title: 'FROM', ids: { trakt: 188205, slug: 'from' } } }],
      '/shows/188205/seasons?extended=episodes': fromSeasons,
    }
    const byTmdb = fake({ routes, justwatch: { '287292-395239': { tmdb: '124364', imdb: 'tt9813792', seasonNumber: 2 } } })
    expect(await targetOfKey({ kind: 'jw-season', show: '287292', seasonObjectId: 395239 }, byTmdb.reads)).toEqual({
      kind: 'target',
      target: { kind: 'show', range: { show: FROM, season: 2, from: 1, to: 10 } },
    })
    expect(byTmdb.asked).toEqual(['jw 287292-395239', '/search/tmdb/124364?type=show', '/shows/188205/seasons?extended=episodes'])

    const byImdb = fake({ routes: { ...routes, '/search/tmdb/124364?type=show': [] }, justwatch: { '287292-297253': { tmdb: '124364', imdb: 'tt9813792', seasonNumber: 1 } } })
    expect(await targetOfKey({ kind: 'jw-season', show: '287292', seasonObjectId: 297253 }, byImdb.reads)).toEqual({
      kind: 'target',
      target: { kind: 'show', range: { show: FROM, season: 1, from: 1, to: 10 } },
    })

    expect(await targetOfKey({ kind: 'jw-season', show: '287292', seasonObjectId: 999 }, fake({ routes, justwatch: {} }).reads)).toMatchObject({ kind: 'none', why: inEnglish('Trakt has no show for this media') })
    expect(await targetOfKey({ kind: 'jw-season', show: '287292', seasonObjectId: 999 }, fake({ routes, justwatch: { '287292-999': { tmdb: '124364', imdb: 'tt9813792', seasonNumber: null } } }).reads)).toMatchObject({ kind: 'none', why: inEnglish('Trakt has no show for this media') })
    await expect(targetOfKey({ kind: 'jw-season', show: '287292', seasonObjectId: 297253 }, fake({ routes, justwatch: { '287292-297253': new Error('JustWatch answered 502') } }).reads)).rejects.toThrow('JustWatch answered 502')
  })

  test('resolveTraktTarget falls back across season keys and rethrows the first error when none resolves', async () => {
    const BLADE_RUNNER = { trakt: 193839, slug: 'blade-runner-2099', title: 'Blade Runner 2099' }
    const keys: TraktKey[] = [
      { kind: 'season', tmdb: '171802', season: 1 },
      { kind: 'tvmaze-season', tvmaze: '60458', season: 1 },
      { kind: 'jw-season', show: '330947', seasonObjectId: 376680 },
    ]
    const target = { kind: 'target' as const, target: { kind: 'show' as const, range: { show: BLADE_RUNNER, season: 1, from: 1, to: 8 } } }
    const none: TraktTargetResult = {
      kind: 'none',
      why: forPage.formatMessage({ id: 'Trakt has no show for this media', defaultMessage: 'Trakt has no show for this media' }),
    }

    expect(await resolveTraktTarget(keys.slice(1), async key => key.kind === 'jw-season' ? target : none)).toEqual(target)
    expect(await resolveTraktTarget(keys.slice(0, 2), async key => key.kind === 'tvmaze-season' ? target : none)).toEqual(target)
    expect(await resolveTraktTarget(keys.slice(1), async key => {
      if (key.kind === 'tvmaze-season') throw new Error('TVmaze down')
      return target
    })).toEqual(target)
    await expect(resolveTraktTarget(keys.slice(1), async key => {
      if (key.kind === 'tvmaze-season') throw new Error('TVmaze down')
      return none
    })).rejects.toThrow('TVmaze down')
  })
})
