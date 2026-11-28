import { expect, test } from 'vite-plus/test'

import { imdbThumbUrl, parseImdbRelations, type ConnectionTitle } from '../../../../src/sources/omdb/relations'
import { aggregateFields } from '../../../../src/worker/graph/plugins/fields'

const film = (id: string, title: string, year: number, edges: ConnectionTitle['connections'] = undefined): ConnectionTitle => ({
  id,
  titleText: { text: title },
  titleType: { id: 'movie' },
  releaseYear: { year },
  releaseDate: { year, month: 6, day: 1 },
  primaryImage: { url: `https://m.media-amazon.com/${id}._V1_.jpg` },
  connections: edges,
})

const edge = (category: string, associatedTitle: ConnectionTitle) => ({
  node: { category: { id: category }, associatedTitle },
})

test('imdbThumbUrl resizes full _V1_ IMDb artwork cleanly', () => {
  expect(imdbThumbUrl('https://m.media-amazon.com/images/M/abc._V1_.jpg')).toBe('https://m.media-amazon.com/images/M/abc._V1_UY256_.jpg')
  expect(imdbThumbUrl(undefined)).toBeUndefined()
})

test('transitively reduces SEQUEL edges and prunes redundant SPIN_OFF shortcuts on franchises', () => {
  const hobbs = film('tt6806448', 'Hobbs & Shaw', 2019)
  const f3 = film('tt0463985', 'Tokyo Drift', 2006, { edges: [edge('spin_off', hobbs)] })
  const f2 = film('tt0322259', '2 Fast 2 Furious', 2003, {
    edges: [edge('followed_by', f3), edge('spin_off', hobbs)],
  })
  const f1 = film('tt0232500', 'The Fast and the Furious', 2001, {
    edges: [
      edge('followed_by', f2),
      edge('followed_by', f3),
      edge('spin_off', hobbs),
    ],
  })

  const parsed = parseImdbRelations(f1)
  expect(parsed.franchise?.nodes.map(n => n.uri)).toEqual([
    'omdb:tt0232500',
    'omdb:tt0322259',
    'omdb:tt0463985',
    'omdb:tt6806448',
  ])
  expect(parsed.franchise?.edges).toEqual([
    { from: 'omdb:tt0232500', to: 'omdb:tt0322259', relation: 'SEQUEL' },
    { from: 'omdb:tt0322259', to: 'omdb:tt0463985', relation: 'SEQUEL' },
    { from: 'omdb:tt0232500', to: 'omdb:tt6806448', relation: 'SPIN_OFF' },
  ])
  // Direct relations on F1 only keep reduced edges touching F1 (not F3 shortcut)
  expect(parsed.relations.map(r => `${r.relation}:${r.node.uri}`)).toEqual([
    'SEQUEL:omdb:tt0322259',
    'SPIN_OFF:omdb:tt6806448',
  ])
})

test('breaks cyclical sequel assertions safely and keeps watchable film/series types only', () => {
  const b: ConnectionTitle = { id: 'tt2', titleText: { text: 'Part 2' }, titleType: { id: 'movie' }, releaseYear: { year: 2022 } }
  const game: ConnectionTitle = { id: 'tt3', titleText: { text: 'Tie-In Game' }, titleType: { id: 'videoGame' }, releaseYear: { year: 2023 } }
  const a: ConnectionTitle = {
    id: 'tt1',
    titleText: { text: 'Part 1' },
    titleType: { id: 'movie' },
    releaseYear: { year: 2020 },
    connections: {
      edges: [
        edge('followed_by', b),
        edge('follows', b),
        edge('followed_by', game),
      ],
    },
  }
  const parsed = parseImdbRelations(a)
  expect(parsed.relations.map(r => `${r.relation}:${r.node.uri}`)).toEqual(['SEQUEL:omdb:tt2'])
  expect(parsed.franchise?.nodes.map(n => n.uri)).toEqual(['omdb:tt1', 'omdb:tt2'])
})

test('prefers SPIN_OFF over SEQUEL when format changes (TV -> Movie) and keeps SEQUEL when both are TV', () => {
  const movieSpinOff = film('tt9243946', 'El Camino', 2019)
  const bcs: ConnectionTitle = { id: 'tt3032476', titleText: { text: 'Better Call Saul' }, titleType: { id: 'tvSeries' }, releaseYear: { year: 2015 } }
  const bb: ConnectionTitle = {
    id: 'tt0903747',
    titleText: { text: 'Breaking Bad' },
    titleType: { id: 'tvSeries' },
    releaseYear: { year: 2008 },
    connections: {
      edges: [
        edge('followed_by', bcs),
        edge('spin_off', bcs),
        edge('followed_by', movieSpinOff),
        edge('spin_off', movieSpinOff),
      ],
    },
  }
  const parsed = parseImdbRelations(bb)
  expect(parsed.relations.map(r => `${r.relation}:${r.node.uri}`).sort()).toEqual([
    'SEQUEL:omdb:tt3032476',
    'SPIN_OFF:omdb:tt9243946',
  ])
})

test('aggregateFields keeps only the highest-ranked owned claimer relations so anime avoids duplicate IMDb cards', () => {
  const member = (uri: string, score: number) => ({
    uri,
    origin: uri.slice(0, uri.indexOf(':')),
    id: uri.slice(uri.indexOf(':') + 1),
    owned: true,
    score,
    raw: {},
    fieldSeq: {},
  })
  const row = aggregateFields({
    cluster: {
      id: 'cl:ag:(anilist:513,omdb:tt0092067)',
      aggUri: 'ag:(anilist:513,omdb:tt0092067)',
      scope: 'RUN',
      runLength: null,
      runLengthTier: null,
      runLengthWitnesses: 0,
      runLengthFrom: [],
      anomalies: [],
    },
    members: [member('anilist:513', 0.8), member('omdb:tt0092067', 0.3)],
    related: [],
    relations: [
      { fromUri: 'anilist:513', toUri: 'anilist:999', relation: 'ADAPTATION', format: 'MANGA', claimer: 'anilist', node: { titles: [{ title: 'AniList Card' }], covers: [] } },
      { fromUri: 'omdb:tt0092067', toUri: 'omdb:tt888', relation: 'ALTERNATIVE', format: 'MOVIE', claimer: 'omdb', node: { titles: [{ title: 'IMDb Card' }], covers: [] } },
    ],
    locationOrigin: '',
  })
  expect((row.relations as { node: { uri: string } }[]).map(r => r.node.uri)).toEqual(['anilist:999'])
})
