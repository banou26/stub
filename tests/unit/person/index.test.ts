import { describe, expect, test } from 'vite-plus/test'

import type { FetchLike } from '../../../src/worker/backoff'

import { classifyImdbCredit, fetchPerson, fetchPersonCreditsPage, mergePersonCredits, parsePersonUri } from '../../../src/person'

const jsonResponse = (body: unknown): Response =>
  ({ ok: true, status: 200, json: async () => body }) as unknown as Response

describe('parsePersonUri', () => {
  test('parses supported prefixes and decodes name fallback URIs', () => {
    expect(parsePersonUri('imdb:nm0000434')).toEqual({ kind: 'imdb', id: 'nm0000434' })
    expect(parsePersonUri('anilist:95335')).toEqual({ kind: 'anilist', id: 95335 })
    expect(parsePersonUri('tvmaze:1')).toEqual({ kind: 'tvmaze', id: 1 })
    expect(parsePersonUri('name:Mark%20Hamill')).toEqual({ kind: 'name', name: 'Mark Hamill' })
    expect(parsePersonUri('mal:123')).toEqual({ kind: 'name', name: '123' })
    expect(parsePersonUri('imdb:bad')).toBeNull()
  })
})

describe('classifyImdbCredit', () => {
  test('classifies movie, series, anime, acting, voice, and staff while skipping unwatchable and archive rows', () => {
    expect(classifyImdbCredit({
      category: { id: 'actor', text: 'Actor' },
      attributes: [{ text: 'voice' }],
      characters: [{ name: 'The Joker' }],
      title: {
        id: 'tt0103359',
        titleText: { text: 'Batman: The Animated Series' },
        titleType: { id: 'tvSeries' },
        releaseYear: { year: 1992 },
        releaseDate: { year: 1992, month: 9, day: 5 },
        primaryImage: { url: 'https://m.media-amazon.com/batman._V1_.jpg' },
        genres: { genres: [{ text: 'Animation' }, { text: 'Action' }] },
        countriesOfOrigin: { countries: [{ id: 'US' }] },
        ratingsSummary: { aggregateRating: 9.0 },
      },
    })).toEqual({
      id: 'omdb:tt0103359:voice',
      uri: 'omdb:tt0103359',
      title: 'Batman: The Animated Series',
      cover: 'https://m.media-amazon.com/batman._V1_UY256_.jpg',
      year: 1992,
      startDate: '1992-09-05',
      kind: 'series',
      department: 'voice',
      characters: ['The Joker'],
      averageScore: 90,
    })

    expect(classifyImdbCredit({
      category: { id: 'actor', text: 'Actor' },
      attributes: [{ text: 'voice' }],
      characters: [{ name: 'Muska' }],
      title: {
        id: 'tt0092067',
        titleText: { text: 'Castle in the Sky' },
        titleType: { id: 'movie' },
        releaseYear: { year: 1986 },
        genres: { genres: [{ text: 'Animation' }] },
        countriesOfOrigin: { countries: [{ id: 'JP' }] },
      },
    })?.kind).toBe('anime')

    expect(classifyImdbCredit({
      category: { id: 'actor', text: 'Actor' },
      title: { id: 'tt5194726', titleText: { text: 'Squadron 42' }, titleType: { id: 'videoGame' } },
    })).toBeUndefined()

    expect(classifyImdbCredit({
      category: { id: 'archive_footage', text: 'Archive Footage' },
      title: { id: 'tt1', titleText: { text: 'Clip Show' }, titleType: { id: 'movie' } },
    })).toBeUndefined()
  })
})

describe('fetchPerson and mergePersonCredits', () => {
  test('links IMDb and AniList when name + work overlap match, deduplicates anime credits, and paginates', async () => {
    const mockFetch: FetchLike = async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      const body = init?.body ? JSON.parse(String(init.body)) : {}

      if (url.includes('imdb.com') && body.query?.includes('Person($id')) {
        return jsonResponse({
          data: {
            name: {
              id: 'nm0000434',
              nameText: { text: 'Mark Hamill' },
              bio: { text: { plainText: 'Actor and voice artist.' } },
              primaryImage: { url: 'https://m.media-amazon.com/mark._V1_.jpg' },
              birthDate: { dateComponents: { year: 1951, month: 9, day: 25 } },
              birthLocation: { text: 'Oakland, California, USA' },
              primaryProfessions: [{ category: { text: 'Actor' } }],
              externalLinks: { edges: [{ node: { label: 'Official site', url: 'https://example.test/mark' } }] },
              knownFor: { edges: [] },
              credits: {
                pageInfo: { hasNextPage: true, endCursor: 'cursor-2' },
                edges: [
                  {
                    node: {
                      category: { id: 'actor', text: 'Actor' },
                      attributes: [{ text: 'voice' }],
                      characters: [{ name: 'Colonel Muska' }],
                      title: {
                        id: 'tt0092067',
                        titleText: { text: 'Castle in the Sky' },
                        titleType: { id: 'movie' },
                        releaseYear: { year: 1986 },
                        genres: { genres: [{ text: 'Animation' }] },
                        countriesOfOrigin: { countries: [{ id: 'JP' }] },
                        ratingsSummary: { aggregateRating: 8.0 },
                      },
                    },
                  },
                ],
              },
            },
          },
        })
      }

      if (url.includes('imdb.com') && body.query?.includes('PersonCredits(') && body.variables?.after === 'cursor-2') {
        return jsonResponse({
          data: {
            name: {
              credits: {
                pageInfo: { hasNextPage: false, endCursor: null },
                edges: [
                  {
                    node: {
                      category: { id: 'actor', text: 'Actor' },
                      characters: [{ name: 'Luke Skywalker' }],
                      title: {
                        id: 'tt0076759',
                        titleText: { text: 'Star Wars' },
                        titleType: { id: 'movie' },
                        releaseYear: { year: 1977 },
                        ratingsSummary: { aggregateRating: 8.6 },
                      },
                    },
                  },
                ],
              },
            },
          },
        })
      }

      if (url.includes('anilist.co') && body.query?.includes('staff(search:')) {
        return jsonResponse({
          data: {
            Page: {
              staff: [
                {
                  id: 95335,
                  name: { full: 'Mark Hamill', native: null, alternative: [] },
                  dateOfBirth: { year: 1951, month: 9, day: 25 },
                  characters: {
                    edges: [{ media: [{ type: 'ANIME', title: { english: 'Castle in the Sky' } }] }],
                  },
                  staffMedia: { edges: [] },
                },
              ],
            },
          },
        })
      }

      if (url.includes('anilist.co') && body.query?.includes('Staff(id:')) {
        return jsonResponse({
          data: {
            Staff: {
              id: 95335,
              name: { full: 'Mark Hamill', native: null, alternative: ['Mark Richard Hamill'] },
              image: { large: 'https://s4.anilist.co/mark.jpg' },
              description: null,
              homeTown: 'Oakland',
              dateOfBirth: { year: 1951, month: 9, day: 25 },
              primaryOccupations: ['Voice Actor'],
              siteUrl: 'https://anilist.co/staff/95335',
              characters: {
                pageInfo: { hasNextPage: false, currentPage: 1 },
                edges: [
                  {
                    role: 'MAIN',
                    node: { id: 8526, name: { full: 'Muska' }, image: { large: 'https://s4.anilist.co/muska.png' } },
                    media: [
                      {
                        id: 513,
                        type: 'ANIME',
                        format: 'MOVIE',
                        startDate: { year: 1986, month: 8, day: 2 },
                        averageScore: 80,
                        title: { romaji: 'Tenkuu no Shiro Laputa', english: 'Castle in the Sky' },
                        coverImage: { large: 'https://s4.anilist.co/laputa.jpg' },
                      },
                    ],
                  },
                ],
              },
              staffMedia: { pageInfo: { hasNextPage: false, currentPage: 1 }, edges: [] },
            },
          },
        })
      }

      return jsonResponse({ data: null })
    }

    const profile = await fetchPerson('imdb:nm0000434', mockFetch)
    expect(profile).not.toBeNull()
    expect(profile!.uri).toBe('imdb:nm0000434')
    expect(profile!.name).toBe('Mark Hamill')
    expect(profile!.image).toBe('https://m.media-amazon.com/mark._V1_UY512_.jpg')
    expect(profile!.externalLinks.map(l => l.label)).toEqual(['IMDb', 'AniList', 'Official site'])
    // Castle in the Sky from IMDb + AniList collapsed into one anime entry carrying AniList uri & character portrait
    expect(profile!.credits).toHaveLength(1)
    expect(profile!.credits[0]).toMatchObject({
      uri: 'anilist:513',
      title: 'Castle in the Sky',
      kind: 'anime',
      department: 'voice',
      characterImage: 'https://s4.anilist.co/muska.png',
    })
    expect(profile!.hasMore).toBe(true)

    const nextPage = await fetchPersonCreditsPage(profile!.cursors, mockFetch)
    expect(nextPage.credits.map(c => c.uri)).toEqual(['omdb:tt0076759'])
    expect(nextPage.hasMore).toBe(false)
    expect(mergePersonCredits([profile!.credits, nextPage.credits]).map(c => c.uri)).toEqual(['anilist:513', 'omdb:tt0076759'])
  })

  test('rejects homonym matches when neither birth date nor any work title matches', async () => {
    const mockFetch: FetchLike = async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      const body = init?.body ? JSON.parse(String(init.body)) : {}

      if (url.includes('imdb.com')) {
        return jsonResponse({
          data: {
            name: {
              id: 'nm9999999',
              nameText: { text: 'John Smith' },
              birthDate: { dateComponents: { year: 1980, month: 1, day: 1 } },
              knownFor: { edges: [] },
              credits: {
                pageInfo: { hasNextPage: false, endCursor: null },
                edges: [
                  { node: { category: { id: 'actor', text: 'Actor' }, title: { id: 'tt111', titleText: { text: 'Live Action Film' }, titleType: { id: 'movie' } } } },
                ],
              },
            },
          },
        })
      }
      if (url.includes('anilist.co') && body.query?.includes('staff(search:')) {
        return jsonResponse({
          data: {
            Page: {
              staff: [
                {
                  id: 777,
                  name: { full: 'John Smith', alternative: [] },
                  dateOfBirth: { year: 1955, month: 4, day: 2 },
                  characters: { edges: [{ media: [{ type: 'ANIME', title: { english: 'Unrelated Anime' } }] }] },
                  staffMedia: { edges: [] },
                },
              ],
            },
          },
        })
      }
      return jsonResponse({ data: null })
    }

    const profile = await fetchPerson('imdb:nm9999999', mockFetch)
    expect(profile!.externalLinks.map(l => l.label)).toEqual(['IMDb'])
    expect(profile!.credits.map(c => c.uri)).toEqual(['omdb:tt111'])
  })

  test('resolves TVmaze person credits preferring IMDb omdb: uri when externals.imdb exists', async () => {
    const mockFetch: FetchLike = async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      if (url.endsWith('/people/1')) {
        return jsonResponse({ id: 1, name: 'Mike Vogel', url: 'https://www.tvmaze.com/people/1/mike-vogel', birthday: '1979-07-17', image: { original: 'https://static.tvmaze.com/mike.jpg' } })
      }
      if (url.includes('/people/1/castcredits')) {
        return jsonResponse([
          { self: false, voice: false, _links: { character: { name: 'Barbie' } }, _embedded: { show: { id: 1, name: 'Under the Dome', premiered: '2013-06-24', externals: { imdb: 'tt1553656' }, rating: { average: 6.6 } } } },
          { self: false, voice: false, _links: { character: { name: 'Lead' } }, _embedded: { show: { id: 9, name: 'Local Show', premiered: '2020-01-01', externals: { imdb: null } } } },
        ])
      }
      return jsonResponse({})
    }

    const profile = await fetchPerson('tvmaze:1', mockFetch)
    expect(profile!.uri).toBe('tvmaze:1')
    expect(profile!.credits.map(c => [c.uri, c.kind, c.averageScore])).toEqual([
      ['omdb:tt1553656', 'series', 66],
      ['tvmaze:9', 'series', undefined],
    ])
  })

  test('fetchPersonCreditsPage preserves cursors and hasMore on transient upstream failure', async () => {
    const failingFetch: FetchLike = async () => ({ ok: false, status: 503, json: async () => ({}) }) as unknown as Response
    const res = await fetchPersonCreditsPage({ imdbId: 'nm0000434', imdbAfter: 'cursor-9' }, failingFetch)
    expect(res.credits).toEqual([])
    expect(res.hasMore).toBe(true)
    expect(res.cursors).toEqual({ imdbId: 'nm0000434', imdbAfter: 'cursor-9' })
  })

  test('name fallback uses hintTitle to disambiguate homonyms', async () => {
    const mockFetch: FetchLike = async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      const body = init?.body ? JSON.parse(String(init.body)) : {}
      if (url.includes('imdb.com') && body.query?.includes('PersonSearch')) {
        return jsonResponse({
          data: {
            mainSearch: {
              edges: [
                {
                  node: {
                    entity: {
                      id: 'nm111',
                      nameText: { text: 'John Smith' },
                      knownFor: { edges: [{ node: { title: { id: 'tt1', titleText: { text: 'Other Movie' } } } }] },
                    },
                  },
                },
                {
                  node: {
                    entity: {
                      id: 'nm222',
                      nameText: { text: 'John Smith' },
                      knownFor: { edges: [{ node: { title: { id: 'tt2', titleText: { text: 'Target Movie' } } } }] },
                    },
                  },
                },
              ],
            },
          },
        })
      }
      if (url.includes('imdb.com') && body.query?.includes('Person($id')) {
        return jsonResponse({
          data: {
            name: {
              id: body.variables.id,
              nameText: { text: 'John Smith' },
              knownFor: { edges: [] },
              credits: { pageInfo: { hasNextPage: false, endCursor: null }, edges: [] },
            },
          },
        })
      }
      return jsonResponse({ data: null })
    }

    const profile = await fetchPerson('name:John Smith', mockFetch, 'Target Movie')
    expect(profile?.uri).toBe('imdb:nm222')
  })
})
