import type { HomeItem } from '../../../src/router/home/theaters/types'

import { expect, test } from 'vite-plus/test'

import { MediaHandleRelation } from '../../../src/generated/graphql'
import { layoutOf } from '../../../src/router/home/theaters/types'
import { homePicks } from '../../../src/router/home/theaters/picks'

const title = (uri: string, name = uri): HomeItem => ({
  uri, _id: uri, origin: 'test', id: uri, handles: [], categories: [], trailers: [],
  titles: [{ language: 'en', title: name }],
  shortDescriptions: [{ language: 'en', shortDescription: 'Synopsis' }],
  covers: [{ url: 'https://example.org/cover' }],
  banners: [{ url: 'https://example.org/banner' }],
})

test('a homepage design is opt-in and only a known name selects it', () => {
  for (const query of ['', '?q=marquee', 'theater=', 'theater=toString', 'theater=__proto__', 'theater=other']) {
    expect(layoutOf(query)).toBeUndefined()
  }
  for (const name of ['marquee', 'screening', 'stack', 'original']) {
    expect(layoutOf('?other=1&theater=' + name)).toBe(name)
  }
})

test('featured choices share the shelves in order, skipping duplicates and missing titles', () => {
  const series = title('ag:(anilist:41,mal:31)')
  const movie = title('jw:1')
  const other = title('mal:55')
  const book = title('manga:1')
  const rows = [
    { nodes: [series, other] }, { nodes: [movie, title('jw:2', '')] },
    { nodes: [] }, { nodes: [book, title('mal:31')] },
  ]
  const { picks, current } = homePicks(rows)
  expect(picks).toEqual([series, movie, book, other])
  expect(current).toBe(series)
  expect(homePicks([{ nodes: [] }], movie)).toEqual({ current: undefined, picks: [] })
  expect(homePicks([{ nodes: [other] }], movie).current).toBe(other)
})

test('the selected title follows catalogue merges even when it is beyond the first twelve', () => {
  const before = title('ag:(mal:34)')
  const merged = title('ag:(anilist:14,mal:34)')
  const rows = [{ nodes: [...Array.from({ length: 18 }, (_, n) => title('test:' + n)), merged] }]
  const { current, picks } = homePicks(rows, before)
  expect(current).toBe(merged)
  expect(picks).toHaveLength(12)
  expect(picks[0]).toBe(merged)
  expect(rows[0]!.nodes.at(-1)).toBe(merged)
})

test('a listed season takes the place of its selected show, without conflating sibling seasons', () => {
  const show = title('ag:(jw:287292)', 'FROM')
  const parent = title('jw:287292')
  show.handles = [{ relation: MediaHandleRelation.SameAs, node: parent }]
  const season = (id: number) => {
    const item = title(`jw:287292-${id}`, 'FROM')
    item.handles = [
      { relation: MediaHandleRelation.SameAs, node: title(item.uri) },
      { relation: MediaHandleRelation.PartOf, node: parent },
    ]
    return item
  }
  const one = season(1)
  const two = season(2)
  const other = title('jw:2982496')
  const rows = [{ nodes: [other, one, two] }]
  expect(homePicks(rows, show)).toEqual({ current: one, picks: rows[0]!.nodes })
  expect(homePicks(rows, two).current).toBe(two)
  expect(homePicks([{ nodes: [other, one] }], two).current).toBe(other)
  expect(homePicks([...rows, { nodes: [show] }], show).current).toBe(show)
})

test('a partial first result still works while another catalogue is unavailable', () => {
  const basic = { ...title('show:1'), banners: [], covers: [], shortDescriptions: [] }
  const illustrated = title('show:2')
  expect(homePicks([{ nodes: [basic] }]).current).toBe(basic)
  expect(homePicks([{ nodes: [basic, illustrated] }]).current).toBe(illustrated)
  expect(homePicks([{ nodes: [basic, illustrated] }], basic).current).toBe(basic)
})
