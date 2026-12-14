import { afterAll, expect, test } from 'vite-plus/test'

import { isMovie, makeMedia, makeMovieEpisode, sameAs } from '../../../../src/sources/utils'
import { episodesOf, resolveMedia } from '../../../../src/worker/graph/read'
import { closeAfterAsks, joinInGraph, land } from '../land'

afterAll(closeAfterAsks)

// A film is one playable slot. Grouping by source URI instead of position creates two play rows.
test('one film from two catalogues keeps both streams in a single episode', async () => {
  const movie = (origin: string, id: string) => makeMedia({
    origin, id, score: 0.2, categories: ['MOVIE'], type: 'MOVIE', episodeCount: 1,
    titles: [{ language: 'en', title: 'Blade Runner 2049', score: 0.2 }],
  })
  const netflix = movie('nf', 'movie-81234567')
  const justwatch = movie('jw', 'movie-99')
  const url = 'https://www.netflix.com/watch/movie-81234567'
  const stream = makeMovieEpisode(netflix, { url })
  expect(isMovie(netflix)).toBe(true)
  expect(stream).toMatchObject({
    uri: netflix.uri + '-1', mediaUri: netflix.uri, episodeNumber: 1, url,
    titles: [{ title: 'Blade Runner 2049' }],
  })

  await land(
    { ...netflix, episodes: [stream] },
    { ...justwatch, handles: [sameAs(netflix)], episodes: [makeMovieEpisode(justwatch)] },
  )
  await joinInGraph()
  const film = await resolveMedia(netflix.uri)
  if (!film) throw new Error('the film is missing')
  expect(film.handles.map(handle => String(handle.node.uri)).sort()).toEqual([justwatch.uri, netflix.uri])
  const episodes = await episodesOf(film._id)
  expect(episodes).toHaveLength(1)
  expect(episodes[0]!.handles.map(handle => String(handle.node.uri)).sort()).toEqual([justwatch.uri + '-1', stream.uri])
})
