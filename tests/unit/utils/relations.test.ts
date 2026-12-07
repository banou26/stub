import { describe, expect, test } from 'vite-plus/test'

import { shownRelations, sortRelations, type RelationEdge } from '../../../src/utils/relations'

const edge = (relation: string, id: string, format: string | null = 'TV'): RelationEdge =>
  ({ relation, format, node: { uri: `anilist:${id}`, titles: [{ title: id }] } } as unknown as RelationEdge)

const uris = (edges: readonly RelationEdge[]) => edges.map(e => e.node.uri)

describe('sortRelations', () => {
  test('ranks by what the relation is, ties in the order they came', () => {
    const sorted = sortRelations([edge('OTHER', 'z'), edge('SIDE_STORY', 'm1'), edge('SEQUEL', 'next'), edge('SIDE_STORY', 'm2'), edge('PREQUEL', 'previous')])
    expect(uris(sorted)).toEqual(['anilist:previous', 'anilist:next', 'anilist:m1', 'anilist:m2', 'anilist:z'])
  })
})

// Mushoku Tensei's relations as AniList names them: its source light novel, its sequel, its manga and a one-shot, a
// music video, an untyped work, and a format no page here draws
const MUSHOKU = [
  edge('SOURCE', 'novel', 'NOVEL'),
  edge('SEQUEL', 'cour-2'),
  edge('ALTERNATIVE', 'manga', 'MANGA'),
  edge('SIDE_STORY', 'one-shot', 'ONE_SHOT'),
  edge('OTHER', 'music', 'MUSIC'),
  edge('OTHER', 'untyped', null),
  edge('OTHER', 'game', 'GAME'),
]

describe('shownRelations', () => {
  // the owner's answer of 2026-12-07: books in the Relations row by default, on the sites that keep a book's page
  test('keeps the novel, the manga and the one-shot beside the works you watch on stub and anime', () => {
    for (const site of ['stub', 'anime'] as const) {
      expect(uris(shownRelations(MUSHOKU, site)), site)
        .toEqual(['anilist:novel', 'anilist:cour-2', 'anilist:manga', 'anilist:one-shot', 'anilist:music', 'anilist:untyped'])
    }
  })

  test('keeps only the works you watch on movies and series, which keep no book', () => {
    for (const site of ['movie', 'series'] as const) {
      expect(uris(shownRelations(MUSHOKU, site)), site).toEqual(['anilist:cour-2', 'anilist:music', 'anilist:untyped'])
    }
  })
})
