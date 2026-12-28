import { expect, test } from 'vite-plus/test'

import { resolvers } from '../../../../src/sources/omdb/extractor'
import { applyMediaFilters } from '../../../../src/worker/store/filter'

const series = {
  id: 'tt1000001', titleText: { text: 'Show' }, titleType: { id: 'tvSeries' }, releaseYear: { year: 2022 },
  plot: { plotText: { plainText: 'A show about space.' } }, primaryImage: { url: 'https://example.org/space.jpg' },
  genres: { genres: [{ text: 'Sci-Fi' }, { text: 'Drama' }] },
}
const film = { ...series, id: 'tt1000002', titleText: { text: 'Film' }, titleType: { id: 'movie' } }

const listing = async (input: object, titles: unknown[]) => {
  const sent: { query: string, variables: Record<string, unknown> }[] = []
  const context = {
    fetch: async (url: string, init: { body: string }) => {
      expect(url).toBe('https://caching.graphql.imdb.com/')
      sent.push(JSON.parse(init.body))
      const edges = titles.map(title => ({ node: { title } }))
      return Response.json({ data: { advancedTitleSearch: { edges } } })
    },
  }
  const { value } = await (resolvers.Subscription as any).mediaPage.subscribe(undefined, { input }, context).next()
  return { sent, nodes: value.mediaPage.nodes }
}

test('a backup listing keeps source rank, filters and artwork without asking for seasons', async () => {
  const { nodes, sent } = await listing({ categories: ['SERIES'], genres: ['Science-Fiction', 'Drama'], seasonYear: 2022 }, [
    series, film, { ...series, id: 'tt1000003', titleText: { text: 'Second' } },
  ])
  expect(sent).toHaveLength(1)
  expect(sent[0]!.query).not.toContain('seasons')
  expect(sent[0]!.variables).toEqual({ filter: {
    titleTypeConstraint: { anyTitleTypeIds: ['tvSeries', 'tvMiniSeries'] },
    genreConstraint: { anyGenreIds: ['Sci-Fi'] },
    releaseDateConstraint: { releaseDateRange: { start: '2022-01-01', end: '2022-12-31' } },
  } })
  expect(applyMediaFilters(nodes, { genres: ['Science-Fiction', 'Drama'], seasonYear: 2022 }, 'series')).toEqual(nodes)
  expect(nodes.map((row: { uri: string }) => row.uri)).toEqual(['omdb:tt1000001', 'omdb:tt1000003'])
  expect(nodes[0].covers[0].url).toContain('space.jpg')
  expect(nodes[0].shortDescriptions[0].shortDescription).toContain('space')
})

test('anime remains off the Series site and bad rows in the backup leave other cards intact', async () => {
  const anime = { ...series, id: 'tt1000004', genres: { genres: [{ text: 'Animation' }] }, countriesOfOrigin: { countries: [{ id: 'JP' }] } }
  const { nodes } = await listing({ categories: ['SERIES'] }, [null, { ...series, genres: { genres: [null] }, id: 'tt1000006' }, anime, series])
  expect(applyMediaFilters(nodes, {}, 'series')).toMatchObject([{ uri: 'omdb:tt1000001' }])
  expect(nodes).toMatchObject([{ uri: 'omdb:tt1000004' }, { uri: 'omdb:tt1000001' }])
})

test('an unrelated shelf or anime season does not start this listing', async () => {
  for (const input of [{ categories: ['ANIME'] }, { season: 'FALL', seasonYear: 2022 }, { bookShelf: 'RECENT' }]) {
    expect((await listing(input, [])).sent).toHaveLength(0)
  }
})
