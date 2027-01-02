import { afterAll, describe, expect, test } from 'vite-plus/test'

import { MediaCategory, MediaSeason, MediaStatus, MediaType } from '../../../src/generated/graphql'
import { startLanguage } from '../../../src/i18n'
import {
  BOOK_FORMAT_OPTIONS, EMPTY_SEARCH_FILTERS, SITE_GENRES, YEAR_MIN,
  choiceLabel, formatLabel, formatOptions, genreLabel, hasSearchFilters, legacySearchTerm, namesAQuery, parseSearchFilters, pickFormats,
  readsBooks, sceneOf, scenePath, searchFiltersQuery, searchHeading, searchInput, searchPath, seasonLabel, seasonValue, statusLabel, statusOptions,
  workStatusLabel, yearMax,
} from '../../../src/router/search/params'
import type { SearchFilters } from '../../../src/router/search/params'
import { writePluginUris } from '../../../src/utils/plugin-links'

// The url IS the search page's state: the controls render from it, the header's box rewrites one key
// of it, and the home page links into it. A key silently dropped here is a filter that looks applied
// and is not, which is the one failure a user cannot tell from a broken source.

const AT = new Date('2026-09-06T00:00:00Z')

describe('parseSearchFilters', () => {
  test('an empty query string names nothing', () => {
    expect(parseSearchFilters('')).toEqual(EMPTY_SEARCH_FILTERS)
  })

  // HOR-1081 (stub.fkn.app's genre picker offered Sport and Sports, Sci-Fi and Science-Fiction, as two options each)
  test('a genre reads as the site spells it, so an old stub.fkn.app link to Sport is its Sports', () => {
    expect(parseSearchFilters('genre=Sport&genre=Science-Fiction', AT, 'stub').genres).toEqual(['Sports', 'Sci-Fi'])
    expect(parseSearchFilters('genre=Sport&genre=Sports', AT, 'stub').genres).toEqual(['Sports'])
    expect(parseSearchFilters('genre=Sport&genre=Science-Fiction', AT, 'movie').genres).toEqual(['Sport', 'Science-Fiction'])
    expect(parseSearchFilters('genre=Sports', AT, 'series').genres).toEqual(['Sport'])
    expect(parseSearchFilters('genre=Award+Winning', AT, 'stub').genres).toEqual(['Award Winning'])
  })

  test('every axis round-trips through the query string', () => {
    const filters = {
      query: 'mushoku tensei',
      category: MediaCategory.Anime,
      trending: false,
      status: MediaStatus.Releasing,
      season: MediaSeason.Summer,
      year: 2026,
      formats: [MediaType.Tv, MediaType.TvShort],
      genres: ['Action', 'Slice of Life'],
      tags: ['Isekai'],
    }
    expect(parseSearchFilters(searchFiltersQuery(filters), AT)).toEqual(filters)
  })

  test('a value carrying a separator survives, which is why the multi-valued keys repeat', () => {
    const filters = parseSearchFilters(searchFiltersQuery({ tags: ['Rock & Roll', 'Male, Female'], query: 'a=b&c' }), AT)
    expect(filters.tags).toEqual(['Rock & Roll', 'Male, Female'])
    expect(filters.query).toBe('a=b&c')
  })

  test('an enum value this build does not know is dropped rather than sent to the sources', () => {
    const filters = parseSearchFilters('season=AUTUMN&status=PENDING&category=BOOK&format=WEBTOON&format=TV', AT)
    expect(filters.season).toBeNull()
    expect(filters.status).toBeNull()
    expect(filters.category).toBeNull()
    expect(filters.formats).toEqual(['TV'])
  })

  test('a year outside the range a run could carry is dropped', () => {
    expect(parseSearchFilters('year=2026', AT).year).toBe(2026)
    expect(parseSearchFilters(`year=${YEAR_MIN}`, AT).year).toBe(YEAR_MIN)
    expect(parseSearchFilters(`year=${YEAR_MIN - 1}`, AT).year).toBeNull()
    expect(parseSearchFilters(`year=${yearMax(AT) + 1}`, AT).year).toBeNull()
    expect(parseSearchFilters('year=twenty', AT).year).toBeNull()
    expect(parseSearchFilters('year=99', AT).year).toBeNull()
  })

  test('a repeated label is kept once, so a chip cannot need two clicks to clear', () => {
    expect(parseSearchFilters('genre=Action&genre=action&tag=Isekai&tag=ISEKAI', AT))
      .toMatchObject({ genres: ['Action'], tags: ['Isekai'] })
  })

  test('a blank or whitespace value is absence, not a filter matching nothing', () => {
    expect(parseSearchFilters('q=%20%20&genre=&tag=%20', AT)).toEqual(EMPTY_SEARCH_FILTERS)
  })
})

// wouter's useSearch is NOT location.search.slice(1): it is decodeURI(stripQm(...)), so one extra
// decode happens between what is written to the address bar and what the page parses back. Everything
// the codec writes survives it except a literal percent followed by two hex digits, which that decode
// consumes. Pinned rather than fixed: making the writer double-encode would produce a query string
// that is only correct after wouter's decode, which is a worse trap than a mangled "%41".
const throughAddressBar = (query: string) => decodeURI(query)

// The owner's answer of 2026-12-07: stub.fkn.app's Format gains Manga and One Shot, and one AniList browse asks for one
// type, so a book format and a video format are never picked together. Light Novel left it on 2026-12-09, when the owner
// took novels out of stub for now
describe('books in the search', () => {
  const values = (site: 'anime' | 'movie' | 'series' | 'stub') => formatOptions(site).map(option => option.value)

  test('the two reading categories browse on Stub alone, even without a search term', () => {
    for (const category of [MediaCategory.Manga, 'WEBTOONS'] as const) {
      const query = `category=${category}`
      const filters = parseSearchFilters(query, AT, 'stub')
      expect(searchPath(filters)).toBe(`/search?${query}`)
      expect(namesAQuery(filters)).toBe(true)
      for (const host of ['anime', 'movie', 'series'] as const) {
        expect(parseSearchFilters(query, AT, host)).toEqual(EMPTY_SEARCH_FILTERS)
      }
    }
    expect(parseSearchFilters('category=WEBTOONS&format=ONE_SHOT&season=FALL', AT, 'stub')).toMatchObject({ formats: [], season: null })
    expect(parseSearchFilters('category=MANGA&format=ONE_SHOT', AT, 'stub').formats).toEqual(['ONE_SHOT'])
  })

  test('stub.fkn.app offers Manga and One Shot after the video formats, no site offers Light Novel, and no other site a book', () => {
    expect(values('stub')).toEqual(['TV', 'MOVIE', 'TV_SHORT', 'SPECIAL', 'OVA', 'ONA', 'MANGA', 'ONE_SHOT'])
    for (const site of ['anime', 'movie', 'series'] as const) expect(values(site), site).toEqual(['TV', 'MOVIE', 'TV_SHORT', 'SPECIAL', 'OVA', 'ONA'])
  })

  // the picker hides a novel by the site's listing rule, but home's Popular reads row asks AniList for these as they are,
  // and a novel asked for there takes a place of the page that the listing then drops
  test('the book formats stub lists, which home\'s Popular reads row asks AniList for, are Manga and One Shot', () => {
    expect(BOOK_FORMAT_OPTIONS.map(option => option.value)).toEqual(['MANGA', 'ONE_SHOT'])
  })

  test('a book format reads on stub.fkn.app and is dropped on anime.fkn.app, and a novel on both', () => {
    expect(parseSearchFilters('format=MANGA&format=ONE_SHOT', AT, 'stub').formats).toEqual(['MANGA', 'ONE_SHOT'])
    expect(parseSearchFilters('format=MANGA&format=ONE_SHOT', AT, 'anime').formats).toEqual([])
    expect(parseSearchFilters('format=MANGA&format=NOVEL', AT, 'stub').formats).toEqual(['MANGA'])
  })

  // a stub.fkn.app address shared to anime.fkn.app listed airing anime under Airing
  test('a status beside a book format a site lists no book of is dropped with it', () => {
    expect(parseSearchFilters('format=NOVEL&status=RELEASING', AT, 'anime')).toMatchObject({ formats: [], status: null })
    // a video format that stays keeps the status that came with it, on either site and in either order
    expect(parseSearchFilters('format=TV&format=MANGA&status=RELEASING', AT, 'stub')).toMatchObject({ formats: ['TV'], status: 'RELEASING' })
    expect(parseSearchFilters('format=MANGA&format=TV&status=RELEASING', AT, 'anime')).toMatchObject({ formats: ['TV'], status: 'RELEASING' })
    expect(parseSearchFilters('format=TV&format=MANGA&status=RELEASING', AT, 'anime')).toMatchObject({ formats: ['TV'], status: 'RELEASING' })
    expect(parseSearchFilters('format=NOVEL&status=RELEASING', AT, 'stub'), 'a novel, which no site lists').toMatchObject({ formats: [], status: null })
    expect(parseSearchFilters('format=MANGA&status=RELEASING', AT, 'stub'), 'the control: where books list').toMatchObject({ formats: ['MANGA'], status: 'RELEASING' })
    expect(parseSearchFilters('format=TV&status=RELEASING', AT, 'anime'), 'the control: beside a video format').toMatchObject({ formats: ['TV'], status: 'RELEASING' })
  })

  test('an address naming both media reads as its first format\'s', () => {
    expect(parseSearchFilters('format=TV&format=MANGA&format=MOVIE', AT, 'stub').formats).toEqual(['TV', 'MOVIE'])
    expect(parseSearchFilters('format=ONE_SHOT&format=TV&format=MANGA', AT, 'stub').formats).toEqual(['ONE_SHOT', 'MANGA'])
  })

  test('a season beside a book format is dropped, since a book is published in none, and its year and status stay', () => {
    const filters = parseSearchFilters('format=MANGA&season=SUMMER&year=2019&status=RELEASING', AT, 'stub')
    expect([filters.season, filters.year, filters.status]).toEqual([null, 2019, 'RELEASING'])
    expect(parseSearchFilters('format=TV&season=SUMMER', AT, 'stub').season).toBe('SUMMER')
  })

  test('a format just picked takes the place of every one of the other medium, and the rest stay as picked', () => {
    expect(pickFormats([MediaType.Tv, MediaType.Movie], [MediaType.Tv, MediaType.Movie, MediaType.Manga])).toEqual(['MANGA'])
    expect(pickFormats([MediaType.Manga, MediaType.Novel], [MediaType.Manga, MediaType.Novel, MediaType.Ova])).toEqual(['OVA'])
    expect(pickFormats([MediaType.Manga], [MediaType.Manga, MediaType.OneShot])).toEqual(['MANGA', 'ONE_SHOT'])
    expect(pickFormats([MediaType.Tv], [MediaType.Tv, MediaType.Ona])).toEqual(['TV', 'ONA'])
    expect(pickFormats([MediaType.Manga, MediaType.Novel], [MediaType.Novel]), 'one taken off').toEqual(['NOVEL'])
    expect(readsBooks(['MANGA']) && readsBooks(['NOVEL']) && readsBooks(['ONE_SHOT']) && !readsBooks(['TV', 'MOVIE']) && !readsBooks([])).toBe(true)
  })

  test('the statuses read in publishing words while a book format is picked', () => {
    const labels = (formats: string[]) => statusOptions(formats).map(option => choiceLabel(statusOptions(formats), option.value))
    expect(labels(['MANGA'])).toEqual(['Publishing', 'Finished', 'Not yet published', 'Cancelled', 'Hiatus'])
    expect(labels(['TV'])).toEqual(['Airing', 'Finished', 'Not yet aired', 'Cancelled', 'Hiatus'])
    expect(labels([])).toEqual(['Airing', 'Finished', 'Not yet aired', 'Cancelled', 'Hiatus'])
  })

  test('a work\'s status reads in its kind\'s words', () => {
    expect([workStatusLabel(MediaStatus.Releasing, 'MANGA'), workStatusLabel(MediaStatus.Releasing, 'NOVEL'), workStatusLabel(MediaStatus.Releasing, 'TV'), workStatusLabel(MediaStatus.Releasing, null)])
      .toEqual(['Publishing', 'Publishing', 'Airing', 'Airing'])
  })
})

describe('the round trip through wouter, which decodes once more than URLSearchParams', () => {
  test('ordinary text, separators and non-ASCII all survive', () => {
    for (const query of ['naruto', 'a=b&c', 're:zero', '100%', 'リゼロ', 'a b + c', 'Fate/Zero']) {
      const parsed = parseSearchFilters(throughAddressBar(searchFiltersQuery({ query })), AT)
      expect(parsed.query, query).toBe(query)
    }
  })

  test('a literal percent followed by two hex digits is the one thing that does not', () => {
    const parsed = parseSearchFilters(throughAddressBar(searchFiltersQuery({ query: '%41' })), AT)
    expect(parsed.query).toBe('A')
  })
})

describe('Trending links', () => {
  test('each home opens its catalogue ranking without a second popularity sort', () => {
    for (const [category, current, input] of [
      [MediaCategory.Anime, 'anime', { animeShelf: 'TRENDING', categories: ['ANIME'] }],
      [MediaCategory.Anime, 'stub', { animeShelf: 'TRENDING', categories: ['ANIME'] }],
      [MediaCategory.Manga, 'stub', { bookShelf: 'TRENDING', categories: ['MANGA'], formats: ['MANGA', 'ONE_SHOT'] }],
      ['WEBTOONS', 'stub', { bookShelf: 'TRENDING', formats: ['MANGA'] }],
      [MediaCategory.Movie, 'movie', { categories: ['MOVIE'] }],
      [MediaCategory.Series, 'series', { categories: ['SERIES'] }],
    ] as const) {
      const path = searchPath({ category, trending: true })
      expect(path).toBe(`/search?category=${category}&sort=TRENDING`)
      const filters = parseSearchFilters(path.split('?')[1]!, AT, current)
      expect(filters.trending).toBe(true)
      expect(namesAQuery(filters)).toBe(true)
      expect(searchInput(filters)).toEqual(input)
      expect(searchPath(filters)).toBe(path)
      expect(searchHeading(filters)).toContain('Trending')
    }
  })

  test.each([
    'category=ANIME&status=RELEASING', 'category=ANIME&season=WINTER', 'category=ANIME&year=2026',
    'category=ANIME&format=TV', 'category=ANIME&tag=Isekai', 'category=MOVIE&year=2026',
    'category=MOVIE&genre=Comedy', 'category=SERIES&genre=Comedy', 'category=SERIES&year=2026',
  ])('a refinement outside the ranking drops Trending when opening and writing %s', query => {
    const plain = parseSearchFilters(query, AT, 'stub')
    const selected = { ...plain, trending: true }
    expect(parseSearchFilters(query + '&sort=TRENDING', AT, 'stub')).toEqual(plain)
    expect(searchPath(selected)).toBe('/search?' + query)
    expect(searchInput(selected)).toEqual(searchInput(plain))
  })

  test('book rankings support year, status, format, genres and tags', () => {
    for (const category of ['MANGA', 'WEBTOONS']) {
      const query = `category=${category}&sort=TRENDING&status=RELEASING&year=2026&format=MANGA&genre=Action&tag=Isekai`
      const filters = parseSearchFilters(query, AT, 'stub')
      expect(searchFiltersQuery(filters)).toBe(query)
      expect(searchInput(filters)).toMatchObject({
        bookShelf: 'TRENDING', status: 'RELEASING', seasonYear: 2026, formats: ['MANGA'], genres: ['Action'], tags: ['Isekai'],
      })
    }
  })

  test('a title takes priority over the ranking in the header, page and quick search', () => {
    const typed = { ...parseSearchFilters('category=ANIME&sort=TRENDING'), query: 'frieren' }
    expect(searchInput(typed)).toEqual({ categories: ['ANIME'], search: 'frieren' })
    expect(searchPath(typed)).toBe('/search?q=frieren&category=ANIME')
    expect(parseSearchFilters('category=ANIME&sort=TRENDING&q=Frieren').trending).toBe(false)
    expect(searchInput(parseSearchFilters('q=Trending'))).toEqual({ search: 'Trending' })
  })

  test('an unknown sort or missing category cannot start a ranking', () => {
    expect(parseSearchFilters('sort=TRENDING')).toEqual(EMPTY_SEARCH_FILTERS)
    expect(parseSearchFilters('sort=TRENDING&category=WEBTOONS', AT, 'movie')).toEqual(EMPTY_SEARCH_FILTERS)
    expect(searchPath({ category: null, trending: true })).toBe('/search')
    expect(namesAQuery(parseSearchFilters('sort=UNKNOWN&category=ANIME'))).toBe(false)
  })
})

describe('searchPath', () => {
  test('nothing set is the bare route, so a cleared page has a clean address', () => {
    expect(searchPath()).toBe('/search')
    expect(searchPath(EMPTY_SEARCH_FILTERS)).toBe('/search')
  })

  test('the home page link names one season', () => {
    expect(searchPath({ season: seasonValue('SUMMER'), year: 2026 })).toBe('/search?season=SUMMER&year=2026')
  })

  test('the plugin rewrite that runs on EVERY navigation leaves every filter intact', () => {
    // src/plugin-url.ts patches history.pushState, so this runs on the way to the search page whether
    // the navigation came from a <Link>, the header box or a filter control.
    const path = searchPath({
      query: 're zero', season: seasonValue('WINTER'), year: 2024,
      formats: [MediaType.Tv, MediaType.Movie], genres: ['Sci-Fi'], tags: ['Time Manipulation'], status: MediaStatus.Finished,
    })
    const written = writePluginUris(path, ['npm:@example/catalogue'], 'https://stub.moe/')
    expect(parseSearchFilters(new URL(written).search.slice(1), AT)).toEqual({
      query: 're zero',
      category: null,
      trending: false,
      status: 'FINISHED',
      season: 'WINTER',
      year: 2024,
      formats: ['TV', 'MOVIE'],
      genres: ['Sci-Fi'],
      tags: ['Time Manipulation'],
    })
  })
})

describe('hasSearchFilters', () => {
  test('nothing set asks no question, so the page subscribes to nothing', () => {
    expect(hasSearchFilters(EMPTY_SEARCH_FILTERS)).toBe(false)
  })

  test('any single axis a source can answer is enough to browse, not just the text', () => {
    for (const filters of [
      { query: 'a' }, { status: MediaStatus.Releasing }, { season: MediaSeason.Summer },
      { year: 2026 }, { formats: [MediaType.Tv] }, { genres: ['Action'] }, { tags: ['Isekai'] },
    ] satisfies Partial<SearchFilters>[]) {
      expect(hasSearchFilters({ ...EMPTY_SEARCH_FILTERS, ...filters })).toBe(true)
    }
  })

  test('a category counts, so clearing the last other chip does not empty the page under it', () => {
    expect(hasSearchFilters({ ...EMPTY_SEARCH_FILTERS, category: MediaCategory.Anime })).toBe(true)
  })
})

describe('namesAQuery', () => {
  test('a category on its own asks nobody anything: no source reads it', () => {
    // The split exists so the page can tell "this filter found nothing" from "this filter never sent
    // a request". Category is applied locally over what the other axes fetched, so alone it fetches
    // nothing, and reporting "No results found" would blame it for a query that was never made.
    expect(namesAQuery({ ...EMPTY_SEARCH_FILTERS, category: MediaCategory.Anime })).toBe(false)
    expect(namesAQuery({ ...EMPTY_SEARCH_FILTERS, category: MediaCategory.Anime, year: 2026 })).toBe(true)
    expect(namesAQuery(EMPTY_SEARCH_FILTERS)).toBe(false)
  })

  test('every other axis is a question a source can be asked', () => {
    for (const filters of [
      { query: 'a' }, { status: MediaStatus.Releasing }, { season: MediaSeason.Summer },
      { year: 2026 }, { formats: [MediaType.Tv] }, { genres: ['Action'] }, { tags: ['Isekai'] },
    ] satisfies Partial<SearchFilters>[]) {
      expect(namesAQuery({ ...EMPTY_SEARCH_FILTERS, ...filters })).toBe(true)
    }
  })
})

describe('SITE_GENRES', () => {
  test('each site offers the genres its sources list by: AniList\'s on anime, JustWatch\'s on movies and series, both on stub', () => {
    expect(SITE_GENRES.anime).toContain('Mecha')
    expect(SITE_GENRES.anime).not.toContain('Science-Fiction')
    expect(SITE_GENRES.anime).not.toContain('Isekai')
    for (const site of ['movie', 'series'] as const) {
      expect(SITE_GENRES[site]).toEqual(expect.arrayContaining(['Science-Fiction', 'Kids & Family']))
      expect(SITE_GENRES[site]).not.toContain('Mecha')
      expect(SITE_GENRES[site]).not.toContain('Made in Europe')
    }
    expect(SITE_GENRES.stub).toEqual(expect.arrayContaining(['Mecha', 'Kids & Family']))
  })

  // HOR-1081 (stub.fkn.app's genre picker offered Sport and Sports, Sci-Fi and Science-Fiction, as two options each)
  test('each site offers a genre its sources spell two ways once, stub.fkn.app by AniList\'s name', () => {
    for (const [site, genres] of Object.entries(SITE_GENRES)) {
      for (const pair of [['Sports', 'Sport'], ['Sci-Fi', 'Science-Fiction']]) {
        expect(pair.filter(genre => genres.includes(genre)), `${site}: ${pair.join(', ')}`).toHaveLength(1)
      }
    }
    expect(SITE_GENRES.stub).toEqual(expect.arrayContaining(['Sports', 'Sci-Fi']))
  })
})

describe('seasonValue', () => {
  test('bridges the two spellings of the four seasons without inventing a third', () => {
    expect(seasonValue('SUMMER')).toBe('SUMMER')
    expect(seasonValue('summer')).toBeNull()
    expect(seasonValue('AUTUMN')).toBeNull()
    expect(seasonValue(null)).toBeNull()
  })
})

describe('searchHeading', () => {
  const of = (filters: Partial<SearchFilters>) => searchHeading({ ...EMPTY_SEARCH_FILTERS, ...filters })

  test('names the browse, so the page does not read Search above a control labelled Search', () => {
    expect(of({})).toBe('Search')
    expect(of({ season: MediaSeason.Summer, year: 2026 })).toBe('Summer 2026')
    expect(of({ year: 2026 })).toBe('2026')
    expect(of({ season: MediaSeason.Summer })).toBe('Summer seasons')
    expect(of({ season: MediaSeason.Winter })).toBe('Winter seasons')
    expect(of({ genres: ['Action'] })).toBe('Browsing')
    expect(of({ season: MediaSeason.Fall, year: 2026, genres: ['Action'] })).toBe('Fall 2026')
  })

  test('free text wins, because it is what the reader typed', () => {
    expect(of({ query: 'frieren', season: MediaSeason.Summer, year: 2026 })).toBe('Results for \u201Cfrieren\u201D')
  })
})

describe('legacySearchTerm', () => {
  test('an ordinary term decodes', () => {
    expect(legacySearchTerm('mushoku%20tensei')).toBe('mushoku tensei')
    expect(legacySearchTerm(undefined)).toBe('')
  })

  test('a term wouter already decoded does not crash the app', () => {
    // /search/100%25 reaches useParams as '100%', and decodeURIComponent throws URIError on that. The
    // router has no error boundary, so an old bookmark rendered a blank page rather than a search.
    for (const raw of ['100%', '%', 'a%zz', '%E0%A4%A']) {
      expect(() => legacySearchTerm(raw), raw).not.toThrow()
      expect(legacySearchTerm(raw), raw).toBe(raw)
    }
  })
})

// The card and list modes render a format, a status and a broadcast window as words. They read the
// same option lists the pickers do, so a label can only ever be written once.
describe('formatLabel, statusLabel and seasonLabel', () => {
  test('an enum value becomes the label its own picker shows', () => {
    expect(formatLabel(MediaType.Tv)).toBe('TV Show')
    expect(formatLabel(MediaType.Ova)).toBe('OVA')
    expect(statusLabel(MediaStatus.Releasing)).toBe('Airing')
    expect(statusLabel(MediaStatus.NotYetReleased)).toBe('Not yet aired')
  })

  test('a media no source typed answers nothing rather than a placeholder', () => {
    expect(formatLabel(null)).toBeUndefined()
    expect(formatLabel(undefined)).toBeUndefined()
    expect(statusLabel(null)).toBeUndefined()
  })

  // HOR-1026 (stub in the viewer's language): each label's English, pinned before the labels move into messages
  test('every format, status and season reads as its picker has always written it', () => {
    expect([MediaType.Tv, MediaType.Movie, MediaType.TvShort, MediaType.Special, MediaType.Ova, MediaType.Ona].map(formatLabel))
      .toEqual(['TV Show', 'Movie', 'TV Short', 'Special', 'OVA', 'ONA'])
    expect([MediaStatus.Releasing, MediaStatus.Finished, MediaStatus.NotYetReleased, MediaStatus.Cancelled, MediaStatus.Hiatus].map(statusLabel))
      .toEqual(['Airing', 'Finished', 'Not yet aired', 'Cancelled', 'Hiatus'])
    expect([MediaSeason.Winter, MediaSeason.Spring, MediaSeason.Summer, MediaSeason.Fall].map(season => seasonLabel(season, 2026)))
      .toEqual(['Winter 2026', 'Spring 2026', 'Summer 2026', 'Fall 2026'])
    expect(formatLabel(MediaType.LiveAction), 'a format the picker does not offer').toBeUndefined()
  })

  test('a season needs its year, a year does not need its season', () => {
    expect(seasonLabel(MediaSeason.Fall, 2026)).toBe('Fall 2026')
    expect(seasonLabel(null, 2026)).toBe('2026')
    // "Fall" alone names a window in every year at once, which says less than nothing.
    expect(seasonLabel(MediaSeason.Fall, null)).toBeUndefined()
    expect(seasonLabel(null, null)).toBeUndefined()
  })
})

describe('genreLabel', () => {
  afterAll(() => startLanguage({ language: 'en', languages: ['en-US'] }))

  test('every genre a site offers is a message, and any other stays as its source writes it', async () => {
    const genres = [...new Set(Object.values(SITE_GENRES).flat())]
    expect(genres.map(genreLabel), 'English, as the sources write them').toEqual(genres)
    const catalogue = Object.fromEntries(genres.map(genre => [`${genre}#genre`, `[${genre}]`]))
    await startLanguage({ language: 'de', languages: ['de-DE'], catalogues: { '../locales/de.json': async () => catalogue } })
    expect(genres.map(genreLabel)).toEqual(genres.map(genre => `[${genre}]`))
    expect(['Award Winning', 'constructor', 'toString'].map(genreLabel)).toEqual(['Award Winning', 'constructor', 'toString'])
  })
})

describe('the labels and headings from their catalogues', () => {
  afterAll(() => startLanguage({ language: 'en', languages: ['en-US'] }))
  const of = (filters: Partial<SearchFilters>) => searchHeading({ ...EMPTY_SEARCH_FILTERS, ...filters })

  test('German', async () => {
    await startLanguage({ language: 'de', languages: ['de-DE'] })
    expect([formatLabel(MediaType.Tv), statusLabel(MediaStatus.Releasing), seasonLabel(MediaSeason.Fall, 2026), genreLabel('Adventure')])
      .toEqual(['TV-Serie', 'Läuft', 'Herbst 2026', 'Abenteuer'])
    expect([of({ query: 'frieren' }), of({ season: MediaSeason.Spring }), of({ year: 2026 }), of({ category: MediaCategory.Anime }), of({})])
      .toEqual(['Ergebnisse für \u201Efrieren\u201C', 'Frühlingssaisons', '2026', 'Stöbern', 'Suche'])
  })

  // a season's year goes first, and a year is never grouped
  test('Japanese', async () => {
    await startLanguage({ language: 'ja', languages: ['ja-JP'] })
    expect([seasonLabel(MediaSeason.Fall, 2026), of({ season: MediaSeason.Winter, year: 2026 }), of({ query: 'フリーレン' })])
      .toEqual(['2026年秋', '2026年冬', '「フリーレン」の検索結果'])
  })
})

// a scene search's address holds the picture's color code alone, so Back, a reload and a party all reopen it
describe('the scene address', () => {
  test('round-trips a color code, and reads nothing else as one', () => {
    const code = 'gwebWzth7oPe2UIubOJmozi1NDFp'
    expect(scenePath(code)).toBe(`/search?scene=${code}`)
    expect(sceneOf(scenePath(code).slice('/search?'.length))).toBe(code)
    expect(sceneOf('q=mushoku')).toBeUndefined()
    expect(sceneOf('scene=too-short')).toBeUndefined()
  })

  test('is not a filter, so a filter change leaves the scene search', () => {
    expect(parseSearchFilters('scene=gwebWzth7oPe2UIubOJmozi1NDFp')).toEqual(EMPTY_SEARCH_FILTERS)
  })
})
