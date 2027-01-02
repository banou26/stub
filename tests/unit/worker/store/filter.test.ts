// The browse filters are answered by 3 of 25 sources. Every other source ignores them and its rows
// arrive at the page unfiltered, so this predicate is the whole distance between what the user asked
// for and what the page lists. Each leniency pinned below is a row the user filtered out being shown
// anyway, and each is the kind of change a reviewer makes on purpose, believing it kinder.
import { describe, expect, test } from 'vite-plus/test'

import { applyMediaFilters, inAnswerOrder, isListing, pageRows, siteMedia, sortPage, type MediaPageFilters } from '../../../../src/worker/store/filter'

// an aggregated row as the page receives it, defaulting to the shape a source that says nothing
// produces: no type, no season, no labels
const media = (uri: string, fields: Record<string, unknown> = {}) =>
  ({ uri, categories: [], type: null, season: null, seasonYear: null, genres: [], tags: [], ...fields }) as any

const uris = (medias: { uri: string }[]) => medias.map(m => m.uri)

const pair = (season: string, seasonYear: number, popularity: number | null = null) => ({ season, seasonYear, popularity })

describe('applyMediaFilters', () => {
  test('an empty filter passes every row through, in the order it was given', () => {
    const page = [media('anilist:1'), media('kitsu:2'), media('tmdb:3')]
    expect(applyMediaFilters(page, {})).toEqual(page)
    expect(applyMediaFilters(page, {})[0], 'the rows themselves, not copies').toBe(page[0])
  })

  // the resolver hands through whatever graphql parsed, and an unset input field is null there
  test('a filter whose every field is null passes every row through', () => {
    const page = [media('anilist:1'), media('kitsu:2')]
    expect(applyMediaFilters(page, {
      categories: null, formats: null, season: null, seasonYear: null, genres: null, tags: null,
    })).toEqual(page)
  })

  test('categories are ANY-match: naming two lists rows in either', () => {
    const page = [
      media('anilist:1', { categories: ['ANIME', 'SERIES'] }),
      media('tmdb:2', { categories: ['MOVIE'] }),
      media('tvdb:3', { categories: ['SERIES'] }),
    ]
    expect(uris(applyMediaFilters(page, { categories: ['MOVIE'] }))).toEqual(['tmdb:2'])
    expect(uris(applyMediaFilters(page, { categories: ['MOVIE', 'ANIME'] }))).toEqual(['anilist:1', 'tmdb:2'])
  })

  test('formats are ANY-match: naming two lists rows of either', () => {
    const page = [
      media('anilist:1', { type: 'TV' }),
      media('tmdb:2', { type: 'MOVIE' }),
      media('kitsu:3', { type: 'TV_SHORT' }),
    ]
    expect(uris(applyMediaFilters(page, { formats: ['MOVIE'] }))).toEqual(['tmdb:2'])
    expect(uris(applyMediaFilters(page, { formats: ['TV', 'TV_SHORT' ] }))).toEqual(['anilist:1', 'kitsu:3'])
  })

  // ANY here and ALL below is not an inconsistency: a second format is another kind of thing to list,
  // a second genre is a narrowing of the same list, which is what every browse UI does with them
  test('genres are ALL-match: a second genre narrows the page rather than widening it', () => {
    const page = [
      media('anilist:1', { genres: ['Action', 'Comedy'] }),
      media('kitsu:2', { genres: ['Action'] }),
      media('tmdb:3', { genres: ['Comedy'] }),
    ]
    expect(uris(applyMediaFilters(page, { genres: ['Action'] }))).toEqual(['anilist:1', 'kitsu:2'])
    expect(uris(applyMediaFilters(page, { genres: ['Action', 'Comedy'] }))).toEqual(['anilist:1'])
  })

  test('tags are ALL-match too', () => {
    const page = [
      media('anilist:1', { tags: ['Time Skip', 'Male Protagonist'] }),
      media('kitsu:2', { tags: ['Time Skip'] }),
    ]
    expect(uris(applyMediaFilters(page, { tags: ['Time Skip'] }))).toEqual(['anilist:1', 'kitsu:2'])
    expect(uris(applyMediaFilters(page, { tags: ['Time Skip', 'Male Protagonist'] }))).toEqual(['anilist:1'])
  })

  // AniList publishes 'Sci-Fi', TMDB 'Science Fiction' and a share of the catalogues lower-case the
  // lot, so a case-sensitive compare drops a row for a spelling nobody chose
  test('genres and tags compare case-insensitively, whichever side carries which case', () => {
    const lower = media('kitsu:1', { genres: ['sci-fi'], tags: ['time skip'] })
    const upper = media('anilist:2', { genres: ['Sci-Fi'], tags: ['Time Skip'] })
    const page = [lower, upper]
    expect(uris(applyMediaFilters(page, { genres: ['Sci-Fi'] }))).toEqual(['kitsu:1', 'anilist:2'])
    expect(uris(applyMediaFilters(page, { genres: ['sci-fi'] }))).toEqual(['kitsu:1', 'anilist:2'])
    expect(uris(applyMediaFilters(page, { tags: ['TIME SKIP'] }))).toEqual(['kitsu:1', 'anilist:2'])
  })

  // HOR-1081 (stub.fkn.app's genre picker offered Sport and Sports, Sci-Fi and Science-Fiction, as two options each)
  test('AniList\'s Sports and Sci-Fi are JustWatch\'s Sport and Science-Fiction, whichever side carries which', () => {
    const page = [
      media('anilist:1', { genres: ['Sports', 'Sci-Fi'] }),
      media('justwatch:2', { genres: ['Sport', 'Science-Fiction'] }),
      media('tmdb:3', { genres: ['Drama'] }),
    ]
    for (const genres of [['Sports'], ['Sport'], ['sci-fi'], ['Science-Fiction'], ['Sports', 'Sci-Fi']]) {
      expect(uris(applyMediaFilters(page, { genres })), String(genres)).toEqual(['anilist:1', 'justwatch:2'])
    }
  })

  test('season and seasonYear filter independently, and together name one season', () => {
    const page = [
      media('anilist:1', { season: 'SUMMER', seasonYear: 2026 }),
      media('kitsu:2', { season: 'SUMMER', seasonYear: 2025 }),
      media('tmdb:3', { season: 'FALL', seasonYear: 2026 }),
    ]
    expect(uris(applyMediaFilters(page, { season: 'SUMMER' }))).toEqual(['anilist:1', 'kitsu:2'])
    expect(uris(applyMediaFilters(page, { seasonYear: 2026 }))).toEqual(['anilist:1', 'tmdb:3'])
    expect(uris(applyMediaFilters(page, { season: 'SUMMER', seasonYear: 2026 }))).toEqual(['anilist:1'])
  })

  // Mutation: test the season and the year each against any pair, and Fall 2026 lists `mal:2`, which no
  // source placed there.
  test('a row listed in two seasons matches either, each pair as one', () => {
    const page = [
      media('mal:1', { season: 'SUMMER', seasonYear: 2026, seasonPairs: [pair('FALL', 2026), pair('SUMMER', 2026)] }),
      media('mal:2', { season: 'SUMMER', seasonYear: 2026, seasonPairs: [pair('FALL', 2025), pair('SUMMER', 2026)] }),
    ]
    expect(uris(applyMediaFilters(page, { season: 'FALL', seasonYear: 2026 }))).toEqual(['mal:1'])
    expect(uris(applyMediaFilters(page, { season: 'SUMMER', seasonYear: 2026 }))).toEqual(['mal:1', 'mal:2'])
    expect(uris(applyMediaFilters(page, { season: 'FALL' }))).toEqual(['mal:1', 'mal:2'])
  })

  // STUB-380 (movies and series: picking a Year in search emptied the results): no live-action source names a seasonYear
  test('a year alone keeps a row naming no year by the year it started, and never one naming another year', () => {
    const page = [
      media('jw:1', { categories: ['MOVIE'], startDate: '2021-10-22T00:00:00.000Z' }),
      media('tmdb:2', { categories: ['MOVIE'], startDate: '2021' }),
      media('jw:3', { categories: ['MOVIE'], startDate: '1984-12-14' }),
      media('anilist:4', { categories: ['ANIME'], season: 'WINTER', seasonYear: 2022, startDate: '2021-12-30' }),
      media('mal:5', { categories: ['ANIME'], seasonPairs: [pair('WINTER', 2022)], startDate: '2021-12-30' }),
    ]
    expect(uris(applyMediaFilters(page, { seasonYear: 2021 }))).toEqual(['jw:1', 'tmdb:2'])
    expect(uris(applyMediaFilters(page, { seasonYear: 2022 }))).toEqual(['anilist:4', 'mal:5'])
    expect(uris(applyMediaFilters(page, { season: 'FALL', seasonYear: 2021 })), 'a start date names no season').toEqual([])
    expect(pageRows(page, { seasonYear: 2021 }, [], 'movie')[0], 'drawn as it is').toBe(page[0])
  })

  // anime.fkn.app's Year is a broadcast season's: Kitsu names a start date and no season, and a late December premiere
  // is in the next year's Winter
  test('a year alone keeps no anime naming no season by the year it started, but for a film on movies.fkn.app', () => {
    const page = [
      media('kitsu:1', { categories: ['ANIME', 'SERIES'], startDate: '2023-12-30' }),
      media('jw:2', { categories: ['ANIME', 'MOVIE'], startDate: '2023-07-14' }),
      media('jw:3', { categories: ['SERIES'], startDate: '2023-03-01' }),
    ]
    expect(uris(applyMediaFilters(page, { seasonYear: 2023 }, 'anime'))).toEqual([])
    expect(uris(applyMediaFilters(page, { seasonYear: 2023 }, 'stub'))).toEqual(['jw:3'])
    expect(uris(applyMediaFilters(page, { seasonYear: 2023 }, 'movie'))).toEqual(['jw:2'])
  })
})

// The four tests below are one rule seen from four sides, and it is the rule most likely to be
// "fixed" into leniency by someone reading a thin page: an absent field does NOT match. Letting one
// pass means a Movies filter lists every row no source typed, which is most of the store, and the
// user reads a filter that visibly did nothing.
describe('applyMediaFilters is STRICT, so an absent field never passes a filter', () => {
  test('a row with no type is not listed under a format filter', () => {
    const page = [media('offline:1'), media('tmdb:2', { type: 'MOVIE' })]
    expect(uris(applyMediaFilters(page, { formats: ['MOVIE'] }))).toEqual(['tmdb:2'])
  })

  test('a row naming no season is not listed under a season or seasonYear filter', () => {
    const page = [media('offline:1'), media('anilist:2', { season: 'SUMMER', seasonYear: 2026 })]
    expect(uris(applyMediaFilters(page, { season: 'SUMMER' }))).toEqual(['anilist:2'])
    expect(uris(applyMediaFilters(page, { seasonYear: 2026 }))).toEqual(['anilist:2'])
  })

  test('a row carrying no genres is not listed under a genre filter', () => {
    const page = [media('offline:1'), media('anilist:2', { genres: ['Action'] })]
    expect(uris(applyMediaFilters(page, { genres: ['Action'] }))).toEqual(['anilist:2'])
  })

  test('a row carrying no tags is not listed under a tag filter', () => {
    const page = [media('offline:1'), media('anilist:2', { tags: ['Time Skip'] })]
    expect(uris(applyMediaFilters(page, { tags: ['Time Skip'] }))).toEqual(['anilist:2'])
  })
})

// Status is enforced here, and it could not be until the home page stopped sending RELEASING to mean
// "the current season". Every seasonal source read it that way, and a season legitimately holds runs
// that have not aired yet, so enforcing it while the front page still meant that would have hidden a
// third of the row. Without this the control is nearly inert on a season page: measured live before
// the change, Airing gave 213 cards and Not yet aired 216, out of a season of 216, because jikan,
// kitsu and the bundled catalogue answer the whole season and nothing narrowed them.
test('status is enforced, which is what makes the airing filter mean anything on a season page', () => {
  const page = [
    media('anilist:1', { status: 'RELEASING' }),
    media('anilist:2', { status: 'FINISHED' }),
  ]
  expect(uris(applyMediaFilters(page, { status: 'RELEASING' }))).toEqual(['anilist:1'])
})

// The cost of that strictness, stated rather than discovered. The bundled catalogue publishes no
// status on purpose, because its own dump decays (192 of 219 SUMMER 2026 rows read UPCOMING in a dump
// cut six weeks before they aired), so a status filter drops every row only it describes. That is the
// honest answer to "which of these is airing", and it is why status is a filter and not a default.
test('and a row no live source described cannot answer an airing question', () => {
  const page = [media('offline:1', { status: null })]
  expect(uris(applyMediaFilters(page, { status: 'RELEASING' }))).toEqual([])
  expect(uris(applyMediaFilters(page, {})), 'and is untouched when nothing asks').toEqual(['offline:1'])
})

// The site comes before every filter a caller sets, so a page on movies.fkn.app that asks for anime, or
// for nothing at all, still gets films only.
describe('the site a page is served on', () => {
  const page = [
    media('anilist:1', { categories: ['ANIME', 'SERIES'] }),
    media('anilist:2', { categories: ['ANIME', 'MOVIE'] }),
    media('tmdb:3', { categories: ['MOVIE'] }),
    media('tvmaze:4', { categories: ['SERIES'] }),
  ]

  test('keeps only what the site holds, before the caller\'s own filters', () => {
    expect(uris(applyMediaFilters(page, {}, 'anime'))).toEqual(['anilist:1', 'anilist:2'])
    expect(uris(applyMediaFilters(page, {}, 'movie'))).toEqual(['anilist:2', 'tmdb:3'])
    expect(uris(applyMediaFilters(page, {}, 'series'))).toEqual(['tvmaze:4'])
    expect(uris(applyMediaFilters(page, {}, 'stub'))).toEqual(['anilist:1', 'anilist:2', 'tmdb:3', 'tvmaze:4'])
    expect(uris(applyMediaFilters(page, { categories: ['ANIME'] }, 'series')), 'a category filter cannot widen it').toEqual([])
  })

  // the owner's answer of 2026-12-09: no list draws a novel, whatever formats a page asks
  test('a novel is drawn by no page, the manga beside it on stub\'s alone', () => {
    const books = [media('anilist:105778', { categories: ['MANGA'], type: 'MANGA' }), media('anilist:85470', { categories: ['NOVEL'], type: 'NOVEL' })]
    expect(uris(applyMediaFilters(books, {}, 'stub'))).toEqual(['anilist:105778'])
    expect(uris(applyMediaFilters(books, { formats: ['MANGA', 'NOVEL'] }, 'stub'))).toEqual(['anilist:105778'])
    expect(uris(pageRows(books, { formats: ['MANGA', 'NOVEL'] }, ['anilist:85470', 'anilist:105778'], 'stub'))).toEqual(['anilist:105778'])
    for (const other of ['anime', 'movie', 'series'] as const) expect(uris(applyMediaFilters(books, {}, other)), other).toEqual([])
  })

  test('a title the site does not keep answers nothing, and a kept one is answered as it is', () => {
    const title = media('anilist:2', { categories: ['ANIME', 'MOVIE'] })
    expect(siteMedia(title, 'series')).toBeUndefined()
    expect(siteMedia(title, 'anime')).toBe(title)
    expect(siteMedia(title, 'movie')).toBe(title)
    expect(siteMedia(title, 'stub')).toBe(title)
  })
})

// A listing draws only what its sources answered, so it must know itself apart from a page that
// filters the store: a season, a search or any other filter makes it the latter.
describe('a listing', () => {
  test('an anime genre shelf preserves its catalogue rank instead of reordering by follower count', async () => {
    const page = { animeShelf: 'POPULAR', categories: ['ANIME'], genres: ['Drama'] }
    const rows = [1, 2, 3].map(id => media('anilist:' + id, {
      categories: ['ANIME'], genres: id === 1 ? ['Action'] : ['Drama'], followers: 4 - id,
    }))
    expect(isListing(page)).toBe(true)
    expect(isListing({ genres: ['Drama'], categories: ['ANIME'] })).toBe(false)
    expect(uris(await sortPage(rows, page, ['anilist:3', 'anilist:2', 'anilist:1'], 'stub'))).toEqual(['anilist:3', 'anilist:2'])
  })

  test('a reading shelf keeps the source ranking, even when previously seen books have more followers', () => {
    const page = { bookShelf: 'TRENDING', formats: ['MANGA'] }
    const rows = [1, 2].map(id => media('anilist:' + id, { type: 'MANGA', categories: ['MANGA'], followers: 3 - id }))
    expect(isListing(page)).toBe(true)
    expect(uris(pageRows(rows, page, ['anilist:2', 'anilist:1'], 'stub'))).toEqual(['anilist:2', 'anilist:1'])
    expect(isListing({ formats: ['MANGA'] })).toBe(false)
  })

  test('a video listing is one category and nothing else', () => {
    expect(isListing({ categories: ['MOVIE'] })).toBe(true)
    expect(isListing({ categories: ['SERIES'], formats: [], genres: [], tags: [] })).toBe(true)
    expect(isListing({})).toBe(false)
    expect(isListing({ categories: ['MOVIE', 'SERIES'] })).toBe(false)
    expect(isListing({ categories: ['MOVIE'], search: 'dune' })).toBe(false)
    expect(isListing({ categories: ['ANIME'], season: 'FALL', seasonYear: 2026 })).toBe(false)
    expect(isListing({ categories: ['MOVIE'], status: 'RELEASING' })).toBe(false)
    expect(isListing({ categories: ['MOVIE'], formats: ['MOVIE'] })).toBe(false)
    expect(isListing({ categories: ['MOVIE'], genres: ['Drama'] })).toBe(false)
    expect(isListing({ categories: ['MOVIE'], tags: ['Heist'] })).toBe(false)
  })

  test('is drawn in the order its uris were answered, a merged row placed by the first of its members', () => {
    const merged = media('ag:(jw:3,tmdb:9)', { handles: [{ relation: 'SAME_AS', node: { uri: 'jw:3' } }, { relation: 'SAME_AS', node: { uri: 'tmdb:9' } }] })
    const rows = [media('jw:1'), merged, media('jw:2'), media('offline:7')]
    expect(uris(inAnswerOrder(rows, ['jw:3', 'jw:2', 'jw:1']))).toEqual(['ag:(jw:3,tmdb:9)', 'jw:2', 'jw:1', 'offline:7'])
    expect(uris(inAnswerOrder(rows, [])), 'nothing answered keeps the order given').toEqual(['jw:1', 'ag:(jw:3,tmdb:9)', 'jw:2', 'offline:7'])
  })

  test('places a season card where the show it stands in for was answered', () => {
    const season = media('ag:(tmdb:2-s1)', { handles: [{ relation: 'SAME_AS', node: { uri: 'tmdb:2-s1' } }, { relation: 'PART_OF', node: { uri: 'jw:ts2' } }] })
    const rows = [media('jw:ts1'), media('jw:ts3'), season]
    expect(uris(inAnswerOrder(rows, ['jw:ts1', 'jw:ts2', 'jw:ts3']))).toEqual(['jw:ts1', 'ag:(tmdb:2-s1)', 'jw:ts3'])
  })

  test('orders a listing\'s rows by the answer, and leaves any other page\'s as given', () => {
    const rows = [media('jw:1', { categories: ['MOVIE'] }), media('jw:2', { categories: ['MOVIE'] })]
    expect(uris(pageRows(rows, { categories: ['MOVIE'] }, ['jw:2', 'jw:1'], 'stub'))).toEqual(['jw:2', 'jw:1'])
    expect(uris(pageRows(rows, { categories: ['MOVIE'], search: 'dune' }, ['jw:2', 'jw:1'], 'stub'))).toEqual(['jw:1', 'jw:2'])
    expect(uris(pageRows(rows, { categories: ['MOVIE'] }, ['jw:2', 'jw:1'], 'series')), 'and still keeps the site\'s rows only').toEqual([])
  })
})

// Mutation: draw a row with its own season and share rather than the pair it matched, and the Fall page labels it
// Summer and ranks it by Summer's share; take the first pair a year matches, and the year page relabels it Fall.
test('a season page draws a row two seasons list as listed in its own', () => {
  const row = media('ag:(mal:1)', { categories: ['ANIME'], season: 'SUMMER', seasonYear: 2026, popularity: 0.67, seasonPairs: [pair('FALL', 2026, 1), pair('SUMMER', 2026, 0.67)] })
  const drawn = (filters: MediaPageFilters) => pageRows([row], filters, [], 'anime')
    .map(({ season, seasonYear, popularity }) => ({ season, seasonYear, popularity }))
  expect(drawn({ season: 'FALL', seasonYear: 2026 })).toEqual([{ season: 'FALL', seasonYear: 2026, popularity: 1 }])
  expect(drawn({ season: 'SUMMER', seasonYear: 2026 })).toEqual([{ season: 'SUMMER', seasonYear: 2026, popularity: 0.67 }])
  expect(drawn({ seasonYear: 2026 }), 'a year page keeps its own of two').toEqual([{ season: 'SUMMER', seasonYear: 2026, popularity: 0.67 }])
  expect(pageRows([row], {}, [], 'anime')[0], 'and a page of no season draws the row itself').toBe(row)
  const legacy = media('anilist:1', { categories: ['ANIME'], season: 'FALL', seasonYear: 2026, popularity: 0.5 })
  expect(pageRows([legacy], { season: 'FALL', seasonYear: 2026 }, [], 'anime')[0], 'as it does a row with no pairs').toBe(legacy)
})

// Mutation: leave seasons off before the search's cut, and a search for a season's own name lists nothing, as its show
// is dropped too; drop the ANIME clause, and an anime show listed beside its runs takes their place; let a row's ids
// match its own, and a show holding one of its seasons drops itself.
test('a season is left off only beside a live-action show the page draws', async () => {
  const row = (members: string[], title: string, categories = ['SERIES']) => media(`ag:(${members.join(',')})`, {
    _id: `cl:${members[0]}`, members, categories, titles: [{ title }], startDate: '2011', covers: [], banners: [], handles: [],
  })
  const show = row(['nf:70177057', 'tmdb:1413'], 'American Horror Story')
  const season = row(['nf:70177057-3', 'tmdb:1413-s3'], 'Coven')
  const alone = row(['nf:70177057-1'], 'American Horror Story')
  expect(uris(await sortPage([show, season, alone], {}, [], 'series'))).toEqual([show.uri])
  expect(uris(await sortPage([show, season], { search: 'coven' }, [], 'series'))).toEqual([season.uri])
  const welded = row(['nf:70177057', 'nf:70177057-1', 'tmdb:1413'], 'American Horror Story')
  expect(uris(await sortPage([welded], {}, [], 'series')), 'a show holding its own season').toEqual([welded.uri])
  const anime = row(['cr:GG5H5XQX4', 'tvdb:1'], 'Frieren', ['ANIME', 'SERIES'])
  const run = row(['cr:GG5H5XQX4-GYE5CQMQ5'], 'Frieren Season 2', ['ANIME', 'SERIES'])
  expect(uris(await sortPage([anime, run], {}, [], 'anime'))).toEqual([anime.uri, run.uri])
})

describe('search relevance ranking on stub', () => {
  const hit = (uri: string, title: string, followers: number | null, categories: string[] = ['SERIES']) => media(uri, {
    categories,
    titles: [{ title }],
    followers,
    startDate: '2013',
    covers: [],
    banners: [],
    handles: [],
  })

  test('ranks a more followed live-action show above a containing anime spin-off', async () => {
    const anime = hit('ag:(anilist:176311)', 'Rick and Morty: The Anime', 40000, ['ANIME', 'SERIES'])
    const show = hit('ag:(jw:1,omdb:tt2861424)', 'Rick and Morty', 719207, ['SERIES'])
    expect(uris(await sortPage([anime, show], { search: 'Rick and Morty' }, [], 'stub'))).toEqual([show.uri, anime.uri])
  })

  test('breaks follower ties by exact normalized match and title similarity, preserving popular non-exact hits', async () => {
    const spinoff = hit('ag:(tmdb:1)', 'Rick and Morty: The Anime', null, ['ANIME', 'SERIES'])
    const show = hit('ag:(tmdb:2)', 'Rick and Morty', null, ['SERIES'])
    expect(uris(await sortPage([spinoff, show], { search: 'rick and morty' }, [], 'stub'))).toEqual([show.uri, spinoff.uri])

    const obscure = hit('ag:(mal:9)', 'Frieren', 100, ['ANIME', 'SERIES'])
    const flagship = hit('ag:(anilist:154587)', 'Sousou no Frieren', 300000, ['ANIME', 'SERIES'])
    expect(uris(await sortPage([obscure, flagship], { search: 'frieren' }, [], 'stub'))).toEqual([flagship.uri, obscure.uri])
  })

  test('keeps search order deterministic across input permutations and release dates when follower counts are absent', async () => {
    const dune2021 = { ...hit('ag:(jw:101)', 'Dune', null, ['MOVIE']), startDate: '2021-10-22' }
    const dune1984 = { ...hit('ag:(jw:102)', 'Dune', null, ['MOVIE']), startDate: '1984-12-14' }
    const partTwo = { ...hit('ag:(jw:103)', 'Dune: Part Two', null, ['MOVIE']), startDate: '2024-03-01' }
    const drifter = { ...hit('ag:(jw:104)', 'Dune Drifter', null, ['MOVIE']), startDate: '2020-12-01' }
    const planet = { ...hit('ag:(jw:105)', 'Planet Dune', null, ['MOVIE']), startDate: '2021-10-29' }
    const baseline = uris(await sortPage([dune2021, dune1984, partTwo, drifter, planet], { search: 'dune' }, [], 'movie'))
    expect(baseline.slice(0, 2)).toEqual([dune2021.uri, dune1984.uri])
    expect(uris(await sortPage([planet, drifter, partTwo, dune1984, dune2021], { search: 'dune' }, [], 'movie'))).toEqual(baseline)
    expect(uris(await sortPage([partTwo, planet, dune2021, drifter, dune1984], { search: 'dune' }, [], 'movie'))).toEqual(baseline)
  })
})
