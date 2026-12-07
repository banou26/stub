import { describe, expect, test } from 'vite-plus/test'

import { mixedCandidates, slowConnection, theaterCandidates } from '../../../src/utils/theater'

const media = (
  { title = true, description = true, trailer = false, score }:
  { title?: boolean, description?: boolean, trailer?: boolean, score?: number } = {}
) => ({
  score,
  titles: title ? [{ title: 'a title' }] : [],
  shortDescriptions: description ? [{ shortDescription: 'a description' }] : [],
  trailers: trailer ? [{ url: 'https://youtube.com/watch?v=x' }] : [],
})

describe('theaterCandidates', () => {
  // The 2026-08-16 regression, reproduced. Kitsu scores 0.3, the old gate needed >= 0.8, and every
  // record on the page was Kitsu's, so the hero rendered an empty shell over a full season row.
  test('a low-scoring source can still fill the hero', () => {
    const nodes = [media({ score: 0.3 }), media({ score: 0.3 })]
    expect(theaterCandidates(nodes)).toHaveLength(2)
    expect(nodes.some(node => (node.score ?? 0) >= 0.8)).toBe(false)
  })

  test('a media with no title or no description cannot fill the hero', () => {
    expect(theaterCandidates([media({ title: false })])).toHaveLength(0)
    expect(theaterCandidates([media({ description: false })])).toHaveLength(0)
    expect(theaterCandidates([])).toHaveLength(0)
  })

  // The hero autoplays a trailer, so one that has it is a better pick.
  test('media with a trailer are preferred when any exist', () => {
    const withTrailer = media({ trailer: true })
    const candidates = theaterCandidates([media(), withTrailer, media()])
    expect(candidates).toEqual([withTrailer])
  })

  // Preferred, not required: Kitsu carries a trailer on about half its season, and a hero with a
  // title and a description still beats no hero.
  test('falls back to media without a trailer rather than showing nothing', () => {
    expect(theaterCandidates([media(), media()])).toHaveLength(2)
  })
})

describe('mixedCandidates', () => {
  const titled = (name: string, { trailer = false, banner = false, score = 0.8 } = {}) => ({
    uri: name,
    titles: [{ title: name }],
    shortDescriptions: [{ shortDescription: `${name} description`, score }],
    trailers: trailer ? [{ url: `https://youtube.com/watch?v=${name}` }] : [],
    banners: banner ? [{ url: `https://img.test/${name}.jpg` }] : [],
  })
  const listing = (kind: string, count: number, art: { trailer?: boolean, banner?: boolean, score?: number }) =>
    Array.from({ length: count }, (_, index) => titled(`${kind}-${index}`, art))
  const firsts = (listings: ReturnType<typeof listing>[], starts: number[]) =>
    starts.map(start => mixedCandidates(listings, start, false)[0]?.uri)

  // stub.fkn.app's season lists about 150 anime and AniList's books page 50, against a handful of a kind elsewhere
  test('each listing leads an equal share of loads, however many titles another lists', () => {
    const anime = listing('anime', 150, { trailer: true })
    const movies = listing('movie', 4, { trailer: true, score: 0.2 })
    const books = listing('book', 3, { banner: true })
    expect(firsts([anime, movies, books], [0, 0.32, 0.34, 0.65, 0.67, 0.99])).toEqual(['anime-0', 'anime-0', 'movie-0', 'movie-0', 'book-0', 'book-0'])
    expect(mixedCandidates([anime, movies, books], 0.5, false).slice(0, 10).map(media => media.uri), 'then the others in turn')
      .toEqual(['movie-0', 'movie-1', 'movie-2', 'movie-3', 'book-0', 'book-1', 'book-2', 'anime-0', 'anime-1', 'anime-2'])
  })

  test('a listing with no title gives way to the next', () => {
    expect(firsts([listing('anime', 5, { trailer: true }), [], listing('book', 2, { banner: true })], [0.4])).toEqual(['book-0'])
  })

  // a book has no trailer, so it is drawn as its banner; a cover is a poster, never stretched across the banner
  test('a title with a trailer or a banner is kept, one with neither skipped', () => {
    const books = [titled('bare'), titled('art', { banner: true }), titled('clip', { trailer: true })]
    expect(mixedCandidates([books], 0, false).map(media => media.uri)).toEqual(['clip'])
    expect(mixedCandidates([[titled('bare'), titled('art', { banner: true })]], 0, false).map(media => media.uri)).toEqual(['art'])
    expect(mixedCandidates([[titled('bare')]], 0, false)).toEqual([])
  })

  // every source of a movie or a series reads below a good one, so with the others there the hero would never land on one
  test('while the hero waits for a good source, only the listing landed on', () => {
    const anime = listing('anime', 3, { trailer: true })
    const movies = listing('movie', 2, { trailer: true, score: 0.2 })
    expect(mixedCandidates([anime, movies], 0.6, true).map(media => media.uri)).toEqual(['movie-0', 'movie-1'])
    expect(mixedCandidates([anime, movies], 0.6, false).map(media => media.uri), 'the control: after it').toEqual(['movie-0', 'movie-1', 'anime-0', 'anime-1', 'anime-2'])
  })
})

describe('slowConnection', () => {
  test('a connection read as 2G or slower is slow, and 3G is not', () => {
    expect(slowConnection({ effectiveType: 'slow-2g' })).toBe(true)
    expect(slowConnection({ effectiveType: '2g' })).toBe(true)
    expect(slowConnection({ effectiveType: '3g' })).toBe(false)
    expect(slowConnection({ effectiveType: '4g' })).toBe(false)
  })

  // Measured 2026-10-25, Chrome 155 under CDP's 6 KB/s and 300 ms: effective type 3g, downlink 0.05.
  // A fresh profile on this machine's fast link read 4g and 1.5.
  test('a downlink at or under the 2G bound of 70 kbps is slow whatever the effective type', () => {
    expect(slowConnection({ effectiveType: '3g', downlink: 0.05 })).toBe(true)
    expect(slowConnection({ effectiveType: '4g', downlink: 0.025 })).toBe(true)
    expect(slowConnection({ effectiveType: '3g', downlink: 0.075 })).toBe(false)
    expect(slowConnection({ effectiveType: '4g', downlink: 1.5 })).toBe(false)
  })

  test('a downlink of 0 is not read as slow', () => {
    expect(slowConnection({ effectiveType: '4g', downlink: 0 })).toBe(false)
  })

  test('data saving is slow on any connection', () => {
    expect(slowConnection({ effectiveType: '4g', saveData: true })).toBe(true)
    expect(slowConnection({ saveData: true })).toBe(true)
  })

  test('with no connection to read, it is not slow', () => {
    expect(slowConnection(undefined)).toBe(false)
    expect(slowConnection({})).toBe(false)
  })
})
