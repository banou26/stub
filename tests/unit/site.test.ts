// The four sites' rule, as decided by the owner on 2026-10-11 and 12: anime films show on anime and
// movie, Chinese and Korean animation is anime, and live-action adaptations never are.
import { expect, test } from 'vite-plus/test'

import { asksReading, isSiteHost, listsBooks, mediumOfCategories, setSite, site, siteAllows, siteAsks, siteLinksOf, siteLists, siteOf, type Site } from '../../src/site'
import { READING_ORIGINS } from '../../src/worker/graph/plugins/origins'

const SITES: Site[] = ['anime', 'movie', 'series', 'stub']

const TABLE: { title: string, categories: string[], sites: Site[] }[] = [
  { title: 'Frieren', categories: ['ANIME', 'SERIES'], sites: ['anime', 'stub'] },
  { title: 'Your Name', categories: ['ANIME', 'MOVIE'], sites: ['anime', 'movie', 'stub'] },
  { title: 'an OVA no source gives a format', categories: ['ANIME'], sites: ['anime', 'stub'] },
  { title: 'The Daily Life of the Immortal King', categories: ['ANIME', 'SERIES'], sites: ['anime', 'stub'] },
  { title: 'Arcane', categories: ['SERIES'], sites: ['series', 'stub'] },
  { title: 'Golden Axe (JP and US)', categories: ['SERIES'], sites: ['series', 'stub'] },
  { title: 'One Piece (2023)', categories: ['SERIES'], sites: ['series', 'stub'] },
  { title: 'Kamen Rider: The Movie', categories: ['MOVIE'], sites: ['movie', 'stub'] },
  { title: 'Spider-Man: Across the Spider-Verse', categories: ['MOVIE'], sites: ['movie', 'stub'] },
  { title: 'a row no source categorized', categories: [], sites: ['stub'] },
]

test.each(TABLE)('$title shows on $sites', ({ categories, sites }) => {
  expect(SITES.filter(site => siteAllows(categories, site))).toEqual(sites)
})

const VIDEO_SETS = [[], ['ANIME'], ['MOVIE'], ['SERIES'], ['ANIME', 'MOVIE'], ['ANIME', 'SERIES'], ['MOVIE', 'SERIES'], ['ANIME', 'MOVIE', 'SERIES']]

// The owner's answer of 2026-12-07: a book's page on stub.fkn.app and anime.fkn.app, and no book on movies or series
test.each(['MANGA', 'NOVEL'])('a %s title is kept on anime and stub alone, whatever else it is filed under', book => {
  for (const categories of VIDEO_SETS.map(set => [...set, book])) {
    expect(SITES.filter(current => siteAllows(categories, current)), categories.join()).toEqual(['anime', 'stub'])
  }
})

// the owner's answer of 2026-12-07: search and home list books on stub.fkn.app, and anime.fkn.app shows them as relations
test('a MANGA title is listed on stub alone', () => {
  for (const categories of VIDEO_SETS.map(set => [...set, 'MANGA'])) {
    expect(SITES.filter(current => siteLists(categories, current)), categories.join()).toEqual(['stub'])
  }
})

// the owner's answer of 2026-12-09: novels and light novels are out of stub for now, their pages kept
test('a NOVEL title is listed on no site, whatever else it is filed under', () => {
  for (const categories of VIDEO_SETS.map(set => [...set, 'NOVEL'])) {
    expect(SITES.filter(current => siteLists(categories, current)), categories.join()).toEqual([])
  }
})

// tracking a book: My list holds the reading lists on stub.fkn.app alone, and anime.fkn.app has no My list of books
test("only stub's My list asks the viewer's reading lists", () => {
  expect(SITES.filter(current => listsBooks(current))).toEqual(['stub'])
})

test('a video is listed wherever it is kept', () => {
  for (const categories of VIDEO_SETS) {
    expect(SITES.filter(current => siteLists(categories, current)), categories.join()).toEqual(SITES.filter(current => siteAllows(categories, current)))
  }
})

test('a title is a book once filed under a book category, a video under any other, and neither while unfiled', () => {
  expect(mediumOfCategories(['MANGA'])).toBe('BOOK')
  expect(mediumOfCategories(['NOVEL'])).toBe('BOOK')
  expect(mediumOfCategories(['ANIME', 'MANGA'])).toBe('BOOK')
  expect(mediumOfCategories(['ANIME', 'SERIES'])).toBe('VIDEO')
  expect(mediumOfCategories(['MOVIE'])).toBe('VIDEO')
  expect(mediumOfCategories([])).toBeUndefined()
  expect(mediumOfCategories(null)).toBeUndefined()
})

test('the site is the address\'s first label on fkn.app and localhost, and everything anywhere else', () => {
  expect(siteOf('anime.fkn.app')).toBe('anime')
  expect(siteOf('movies.fkn.app')).toBe('movie')
  expect(siteOf('series.fkn.app')).toBe('series')
  expect(siteOf('movies.localhost')).toBe('movie')
  expect(siteOf('stub.fkn.app')).toBe('stub')
  expect(siteOf('stub-ben.pages.dev')).toBe('stub')
  expect(siteOf('movie.stub-ben.pages.dev')).toBe('stub')
  expect(siteOf('bafkreihdwdcefgh4dqkjv67uzcmw7ojee6xedzdetojuzjevtenxquvyku.sdbx.app')).toBe('stub')
  expect(siteOf('localhost')).toBe('stub')
})

test('movie and series never ask the anime catalogues, and anime and stub ask every source', () => {
  for (const origin of ['anilist', 'mal', 'kitsu', 'livechart', 'anizip', 'offline', 'cr']) {
    expect([siteAsks(origin, 'movie'), siteAsks(origin, 'series')], origin).toEqual([false, false])
    expect([siteAsks(origin, 'anime'), siteAsks(origin, 'stub')], origin).toEqual([true, true])
  }
  expect(SITES.map(site => siteAsks('jw', site))).toEqual([true, true, true, true])
})

test('the reading platforms are asked only on the site that lists books, stub.fkn.app', () => {
  expect(READING_ORIGINS.size, 'the fourteen').toBe(14)
  for (const origin of READING_ORIGINS) expect(SITES.map(site => siteAsks(origin, site)), origin).toEqual([false, false, false, true])
  expect(SITES.map(site => siteAsks('anilist', site)), 'the control: AniList, asked by anime too').toEqual([true, false, false, true])
  expect(SITES.map(site => asksReading(site)), 'so only it lists a book\'s chapters').toEqual([false, false, false, true])
})

const links = (address: string) => siteLinksOf(new URL(address)).map(({ site, href }) => [site, href])

test('the four sites link to each other\'s homes on fkn.app, from each of them', () => {
  const fknApp = [
    ['movie', 'https://movies.fkn.app/'],
    ['series', 'https://series.fkn.app/'],
    ['anime', 'https://anime.fkn.app/'],
    ['stub', 'https://stub.fkn.app/'],
  ]
  for (const host of ['anime.fkn.app', 'movies.fkn.app', 'series.fkn.app', 'stub.fkn.app']) {
    expect(links(`https://${host}/watch/x?plugins=y`), host).toEqual(fknApp)
  }
})

test('on localhost the links keep the protocol and the port, stub.localhost standing for All', () => {
  const local = [
    ['movie', 'http://movies.localhost:4173/'],
    ['series', 'http://series.localhost:4173/'],
    ['anime', 'http://anime.localhost:4173/'],
    ['stub', 'http://stub.localhost:4173/'],
  ]
  expect(links('http://movies.localhost:4173/search')).toEqual(local)
  expect(links('http://stub.localhost:4173/')).toEqual(local)
})

test('no links off the four sites\' hosts', () => {
  expect(links('https://movies.fkn.app/'), 'the control').toHaveLength(4)
  for (const address of [
    'https://stub-ben.pages.dev/',
    'https://movie.stub-ben.pages.dev/',
    'https://bafkreihdwdcefgh4dqkjv67uzcmw7ojee6xedzdetojuzjevtenxquvyku.sdbx.app/',
    'http://127.0.0.1:4173/',
    'http://localhost:4173/',
  ]) expect(links(address), address).toEqual([])
})

test('setSite moves the site every reader sees, for the link preview, whose one isolate answers all four sites', () => {
  expect(site).toBe('stub')
  setSite('movie')
  expect(site).toBe('movie')
  expect(siteAllows(['SERIES'])).toBe(false)
  expect(siteAsks('anilist')).toBe(false)
  setSite('anime')
  expect(siteAllows(['ANIME', 'SERIES'])).toBe(true)
  expect(siteAsks('anilist')).toBe(true)
  setSite('stub')
})

test('the four sites\' own hosts are fkn.app\'s and localhost\'s, and no preview or tenant', () => {
  for (const host of ['anime.fkn.app', 'movies.fkn.app', 'series.fkn.app', 'stub.fkn.app', 'anime.localhost']) {
    expect(isSiteHost(host), host).toBe(true)
  }
  for (const host of [
    'fkn.app',
    'stub-ben.pages.dev',
    'movie.stub-ben.pages.dev',
    'bafkreihdwdcefgh4dqkjv67uzcmw7ojee6xedzdetojuzjevtenxquvyku.sdbx.app',
    '127.0.0.1',
    'localhost',
  ]) expect(isSiteHost(host), host).toBe(false)
})
