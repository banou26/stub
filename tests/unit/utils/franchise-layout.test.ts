// A franchise graph has three ways of going wrong that all look like a rendering bug: the same
// relationship drawn twice because the source published both ends of it, a season placed beside the
// thing it follows instead of after it, and a cycle that a naive depth-first layering never returns
// from. All three are arithmetic, so none of them needs a browser.
import { describe, expect, test } from 'vite-plus/test'

import { canonicalEdges, edgeKey, formatsIn, highlightFor, initiallyShown, inStoryOrder, isVideoFormat, layoutFranchise, nodeTitle, onlyFormats } from '../../../src/utils/franchise-layout'
import type { FranchiseEdge, FranchiseNode } from '../../../src/utils/franchise-layout'

const node = (uri: string, extra: Partial<FranchiseNode> = {}): FranchiseNode =>
  ({ uri, titles: [{ title: uri }], ...extra })

const edge = (from: string, to: string, relation: string): FranchiseEdge => ({ from, to, relation })

describe('canonicalEdges', () => {
  test('both ends of one relationship become one arrow, pointing the way the story runs', () => {
    // exactly what AniList publishes: 108465 says SEQUEL to 127720, and 127720 says PREQUEL back
    const edges = canonicalEdges([edge('a', 'b', 'SEQUEL'), edge('b', 'a', 'PREQUEL')])
    expect(edges).toEqual([{ from: 'a', to: 'b', relation: 'SEQUEL' }])
  })

  test('and it works when only the backwards one was published', () => {
    expect(canonicalEdges([edge('b', 'a', 'PREQUEL')])).toEqual([{ from: 'a', to: 'b', relation: 'SEQUEL' }])
  })

  test('every inverse pair collapses, not just the sequel one', () => {
    expect(canonicalEdges([edge('novel', 'show', 'ADAPTATION'), edge('show', 'novel', 'SOURCE')]))
      .toEqual([{ from: 'show', to: 'novel', relation: 'SOURCE' }])
    expect(canonicalEdges([edge('a', 'b', 'COMPILATION'), edge('b', 'a', 'CONTAINS')]))
      .toEqual([{ from: 'b', to: 'a', relation: 'CONTAINS' }])
  })

  test('two DIFFERENT relationships between the same works both survive', () => {
    const edges = canonicalEdges([edge('a', 'b', 'SEQUEL'), edge('a', 'b', 'ALTERNATIVE')])
    expect(edges).toHaveLength(2)
  })

  test('a spin off and the parent story it names back are one arrow, out of the parent', () => {
    // what AniList publishes: 5114 says SPIN_OFF to 7902, and 7902 says PARENT back
    const one = [{ from: 'a', to: 'b', relation: 'SPIN_OFF' }]
    expect(canonicalEdges([edge('a', 'b', 'SPIN_OFF'), edge('b', 'a', 'PARENT')])).toEqual(one)
    expect(canonicalEdges([edge('b', 'a', 'PARENT'), edge('a', 'b', 'SPIN_OFF')])).toEqual(one)
  })

  test('and so are a recap and the parent story it names back', () => {
    // 97986 says SUMMARY to 101343, and 101343 says PARENT back
    expect(canonicalEdges([edge('a', 'b', 'SUMMARY'), edge('b', 'a', 'PARENT')])).toEqual([{ from: 'a', to: 'b', relation: 'SUMMARY' }])
  })

  test('a side story keeps its one arrow, back to its parent', () => {
    expect(canonicalEdges([edge('a', 'b', 'SIDE_STORY'), edge('b', 'a', 'PARENT')])).toEqual([{ from: 'b', to: 'a', relation: 'PARENT' }])
  })

  test('a parent story that mirrors no spin off and no recap stays', () => {
    expect(canonicalEdges([edge('b', 'a', 'PARENT')])).toEqual([{ from: 'b', to: 'a', relation: 'PARENT' }])
    expect(canonicalEdges([edge('b', 'a', 'PARENT'), edge('a', 'b', 'SEQUEL')])).toHaveLength(2)
    // the same way round is no mirror: both are the first work's own account of the second
    expect(canonicalEdges([edge('a', 'b', 'PARENT'), edge('a', 'b', 'SPIN_OFF')])).toHaveLength(2)
    // and a side story also named a spin off keeps its own arrow beside the spin off's
    expect(canonicalEdges([edge('a', 'b', 'SIDE_STORY'), edge('a', 'b', 'SPIN_OFF'), edge('b', 'a', 'PARENT')])).toEqual([
      { from: 'b', to: 'a', relation: 'PARENT' },
      { from: 'a', to: 'b', relation: 'SPIN_OFF' },
    ])
  })

  test('two versions of one work are joined by one arrow, from the earlier to the later', () => {
    // what AniList publishes: 121 says ALTERNATIVE to 5114, and 5114 says ALTERNATIVE back
    const nodes = [node('remake', { startDate: '2009-04-05' }), node('original', { startDate: '2003-10-04' })]
    const one = [{ from: 'original', to: 'remake', relation: 'ALTERNATIVE' }]
    expect(canonicalEdges([edge('original', 'remake', 'ALTERNATIVE'), edge('remake', 'original', 'ALTERNATIVE')], nodes)).toEqual(one)
    expect(canonicalEdges([edge('remake', 'original', 'ALTERNATIVE'), edge('original', 'remake', 'ALTERNATIVE')], nodes)).toEqual(one)
    expect(canonicalEdges([edge('remake', 'original', 'ALTERNATIVE')], nodes), 'only the later one named it').toEqual(one)
  })

  test('a version dated by its year alone is the later of that year', () => {
    const both = [edge('a', 'b', 'ALTERNATIVE'), edge('b', 'a', 'ALTERNATIVE')]
    expect(canonicalEdges(both, [node('a', { startDate: '2027' }), node('b', { startDate: '2027-12-20' })])).toEqual([{ from: 'b', to: 'a', relation: 'ALTERNATIVE' }])
  })

  test('a dated version comes before an undated one, and two of one date, or of none, go by their uris', () => {
    const both = [edge('b', 'a', 'ALTERNATIVE'), edge('a', 'b', 'ALTERNATIVE')]
    expect(canonicalEdges(both, [node('a'), node('b', { startDate: '2020-01-01' })])).toEqual([{ from: 'b', to: 'a', relation: 'ALTERNATIVE' }])
    const sameDay = { startDate: '2020-01-01' }
    expect(canonicalEdges(both, [node('b', sameDay), node('a', sameDay)])).toEqual([{ from: 'a', to: 'b', relation: 'ALTERNATIVE' }])
    expect(canonicalEdges(both, [node('b'), node('a')])).toEqual([{ from: 'a', to: 'b', relation: 'ALTERNATIVE' }])
    expect(canonicalEdges(both), 'no work known').toEqual([{ from: 'a', to: 'b', relation: 'ALTERNATIVE' }])
  })

  test('another version beside another relation of the same two works stays beside it', () => {
    expect(canonicalEdges([edge('a', 'b', 'SPIN_OFF'), edge('b', 'a', 'ALTERNATIVE'), edge('a', 'b', 'ALTERNATIVE')])).toEqual([
      { from: 'a', to: 'b', relation: 'SPIN_OFF' },
      { from: 'a', to: 'b', relation: 'ALTERNATIVE' },
    ])
  })

  test('a work related to itself is dropped rather than drawn as a loop', () => {
    expect(canonicalEdges([edge('a', 'a', 'SEQUEL')])).toEqual([])
  })

  test('and an edge missing an end is dropped rather than placing a phantom column', () => {
    expect(canonicalEdges([{ from: '', to: 'b', relation: 'SEQUEL' } as FranchiseEdge])).toEqual([])
  })
})

describe('layoutFranchise', () => {
  const columnOf = (layout: ReturnType<typeof layoutFranchise>, uri: string) =>
    layout.nodes.find(node => node.uri === uri)?.column

  test('a series reads left to right in the order it happened', () => {
    // the shape the whole layout is for: season one, season two, the film, season three
    const layout = layoutFranchise({
      nodes: [
        node('film', { startDate: '2022-06-01' }),
        node('s3', { startDate: '2024-01-05' }),
        node('s1', { startDate: '2018-10-02' }),
        node('s2', { startDate: '2021-01-12' }),
      ],
      edges: [],
    })
    expect(columnOf(layout, 's1')).toBe(0)
    expect(columnOf(layout, 's2')).toBe(1)
    expect(columnOf(layout, 'film')).toBe(2)
    expect(columnOf(layout, 's3')).toBe(3)
    expect(layout.columns).toBe(4)
  })

  test('and the chain says that order outright, step by step', () => {
    const layout = layoutFranchise({
      nodes: [
        node('s2', { startDate: '2021-01-12' }),
        node('s1', { startDate: '2018-10-02' }),
        node('film', { startDate: '2022-06-01' }),
      ],
      edges: [],
    })
    expect(layout.chain).toEqual([{ from: 's1', to: 's2' }, { from: 's2', to: 'film' }])
  })

  test('the order is by DAY, not by year, since a franchise puts two cours in one year', () => {
    const layout = layoutFranchise({
      nodes: [node('cour2', { startDate: '2021-10-04' }), node('cour1', { startDate: '2021-01-11' })],
      edges: [],
    })
    expect(columnOf(layout, 'cour1')).toBe(0)
    expect(columnOf(layout, 'cour2')).toBe(1)
  })

  test('a work whose date nobody recorded goes last, not first', () => {
    const layout = layoutFranchise({
      nodes: [node('unknown'), node('s1', { startDate: '2018-10-02' })],
      edges: [],
    })
    expect(columnOf(layout, 's1')).toBe(0)
    expect(columnOf(layout, 'unknown')).toBe(1)
  })

  test('a work dated by its year alone has the column after that year\'s dated works, and two such share it', () => {
    const layout = layoutFranchise({
      nodes: [
        node('film', { startDate: '2027' }),
        node('special', { startDate: '2027' }),
        node('december', { startDate: '2027-12-20' }),
        node('january', { startDate: '2027-01-10' }),
      ],
      edges: [],
    })
    expect(['january', 'december', 'film', 'special'].map(uri => columnOf(layout, uri))).toEqual([0, 1, 2, 2])
    expect(layout.chain).toEqual([{ from: 'january', to: 'december' }, { from: 'december', to: 'film' }])
  })

  test('a cycle lays out instead of hanging, which a depth-first walk would not', () => {
    const layout = layoutFranchise({
      nodes: [node('a'), node('b'), node('c')],
      edges: [edge('a', 'b', 'SEQUEL'), edge('b', 'c', 'SEQUEL'), edge('c', 'a', 'OTHER')],
    })
    expect(layout.nodes).toHaveLength(3)
    expect(layout.nodes.every(placed => Number.isFinite(placed.column))).toBe(true)
  })

  test('works released the same day share a column and stack, rather than being put in an order nobody stated', () => {
    const layout = layoutFranchise({
      nodes: [node('a', { startDate: '2020-04-01' }), node('b', { startDate: '2020-04-01' })],
      edges: [],
    })
    expect(columnOf(layout, 'a')).toBe(columnOf(layout, 'b'))
    expect(new Set(layout.nodes.map(item => item.row)).size).toBe(2)
    expect(layout.rows).toBe(2)
    // and no chain step between them, since neither comes first
    expect(layout.chain).toEqual([])
  })

  test('and their order is stable, by year then title, so the same graph draws the same twice', () => {
    const build = () => layoutFranchise({
      nodes: [node('root'), node('later', { startDate: '2021' }), node('earlier', { startDate: '2018' })],
      edges: [edge('root', 'later', 'SIDE_STORY'), edge('root', 'earlier', 'SIDE_STORY')],
    })
    const rows = (layout: ReturnType<typeof layoutFranchise>) =>
      layout.nodes.filter(item => item.uri !== 'root').sort((a, b) => a.row - b.row).map(item => item.uri)
    expect(rows(build())).toEqual(['earlier', 'later'])
    expect(rows(build())).toEqual(rows(build()))
  })

  test('a graph is never wider than it has works, however the edges loop', () => {
    // the guard for a real measurement: 18 works of one franchise laid out across 56 columns, a canvas
    // 16,730px wide, because a cycle kept raising its members' columns on every pass
    const nodes = ['a', 'b', 'c', 'd'].map(uri => node(uri))
    const layout = layoutFranchise({
      nodes,
      edges: [
        edge('a', 'b', 'SEQUEL'), edge('b', 'c', 'SEQUEL'),
        edge('c', 'd', 'SEQUEL'), edge('d', 'b', 'OTHER'),
      ],
    })
    expect(layout.columns).toBeLessThanOrEqual(nodes.length)
    expect(Math.max(...layout.nodes.map(placed => placed.column))).toBeLessThan(nodes.length)
  })

  test('and its columns are consecutive, so no empty band is drawn between two works', () => {
    const layout = layoutFranchise({
      nodes: [node('a'), node('b'), node('c')],
      edges: [edge('a', 'b', 'SEQUEL'), edge('b', 'c', 'SEQUEL'), edge('c', 'a', 'OTHER')],
    })
    const columns = [...new Set(layout.nodes.map(placed => placed.column))].sort((x, y) => x - y)
    expect(columns).toEqual(columns.map((_, index) => index))
  })

  test('an edge naming a work the graph has no node for is not drawn', () => {
    const layout = layoutFranchise({
      nodes: [node('a', { startDate: '2018-01-01' }), node('b', { startDate: '2019-01-01' })],
      edges: [edge('a', 'b', 'SEQUEL'), edge('a', 'ghost', 'SEQUEL')],
    })
    expect(layout.edges).toHaveLength(1)
    expect(layout.columns).toBe(2)
  })

  test('an empty franchise lays out as nothing rather than throwing', () => {
    const layout = layoutFranchise({ nodes: [], edges: [] })
    expect(layout.nodes).toEqual([])
    expect(layout.columns).toBe(0)
    expect(layout.rows).toBe(0)
  })
})

describe('nodeTitle', () => {
  test('a work with no title still names itself, so no box is blank', () => {
    expect(nodeTitle({ uri: 'anilist:1', titles: [] })).toBe('anilist:1')
    expect(nodeTitle({ uri: 'anilist:1', titles: [{ title: 'Slime' }] })).toBe('Slime')
  })
})

describe('isVideoFormat', () => {
  test('the things you watch', () => {
    for (const format of ['TV', 'TV_SHORT', 'MOVIE', 'SPECIAL', 'OVA', 'ONA', 'MUSIC']) {
      expect(isVideoFormat(format), format).toBe(true)
    }
  })

  test('and the things you read', () => {
    for (const format of ['MANGA', 'NOVEL', 'ONE_SHOT']) {
      expect(isVideoFormat(format), format).toBe(false)
    }
  })

  test('a work whose format nobody named is kept, since a gap is worse than a stray box', () => {
    expect(isVideoFormat(undefined)).toBe(true)
    expect(isVideoFormat(null)).toBe(true)
    expect(isVideoFormat('')).toBe(true)
  })
})

describe('formatsIn', () => {
  test('names every kind present, once each, in a stable order', () => {
    const franchise = {
      nodes: [node('a', { format: 'TV' }), node('b', { format: 'NOVEL' }), node('c', { format: 'TV' })],
      edges: [],
    }
    expect(formatsIn(franchise)).toEqual(['NOVEL', 'TV'])
  })

  test('and offers nothing for a work whose format is unknown', () => {
    expect(formatsIn({ nodes: [node('a')], edges: [] })).toEqual([])
  })
})

describe('isVideoFormat', () => {
  test('the things you watch', () => {
    for (const format of ['TV', 'TV_SHORT', 'MOVIE', 'SPECIAL', 'OVA', 'ONA', 'MUSIC']) {
      expect(isVideoFormat(format), format).toBe(true)
    }
  })

  test('and the things you read', () => {
    for (const format of ['MANGA', 'NOVEL', 'ONE_SHOT']) {
      expect(isVideoFormat(format), format).toBe(false)
    }
  })

  test('a work whose format nobody named is kept, since a gap is worse than a stray box', () => {
    expect(isVideoFormat(undefined)).toBe(true)
    expect(isVideoFormat(null)).toBe(true)
    expect(isVideoFormat('')).toBe(true)
  })
})

describe('formatsIn', () => {
  test('names every kind present, once each, in a stable order', () => {
    const franchise = {
      nodes: [node('a', { format: 'TV' }), node('b', { format: 'NOVEL' }), node('c', { format: 'TV' })],
      edges: [],
    }
    expect(formatsIn(franchise)).toEqual(['NOVEL', 'TV'])
  })

  test('and offers nothing for a work whose format is unknown', () => {
    expect(formatsIn({ nodes: [node('a')], edges: [] })).toEqual([])
  })
})

describe('initiallyShown', () => {
  const franchise = {
    nodes: [
      node('show', { format: 'TV' }), node('film', { format: 'MOVIE' }), node('ova', { format: 'OVA' }),
      node('manga', { format: 'MANGA' }), node('novel', { format: 'NOVEL' }), node('one-shot', { format: 'ONE_SHOT' }),
    ],
    edges: [],
  }

  // the owner's answer of 2026-12-07: books beside an anime show in its Relations row, and stay off in the series graph
  test('on an anime\'s page is every video format there, and no book format', () => {
    expect([...initiallyShown(franchise, ['show', 'mal:1'])]).toEqual(['MOVIE', 'OVA', 'TV'])
    expect([...initiallyShown(franchise)], 'and so it is where no work of the graph is the open one').toEqual(['MOVIE', 'OVA', 'TV'])
  })

  test('on a book\'s page is that book\'s own format too, and no other book format', () => {
    expect([...initiallyShown(franchise, ['mal:2', 'manga'])]).toEqual(['MANGA', 'MOVIE', 'OVA', 'TV'])
    expect([...initiallyShown(franchise, ['novel'])]).toEqual(['MOVIE', 'NOVEL', 'OVA', 'TV'])
  })

  test('is every format of a franchise of books alone, whichever is open', () => {
    const books = { nodes: [node('manga', { format: 'MANGA' }), node('sequel', { format: 'MANGA' }), node('novel', { format: 'NOVEL' })], edges: [] }
    expect([...initiallyShown(books, ['manga'])]).toEqual(['MANGA', 'NOVEL'])
    expect([...initiallyShown(books)]).toEqual(['MANGA', 'NOVEL'])
  })
})

describe('inStoryOrder', () => {
  test('earliest first, and an undated work last', () => {
    const ordered = inStoryOrder([
      node('late', { startDate: '2024-01-01' }),
      node('undated'),
      node('early', { startDate: '2018-01-01' }),
    ])
    expect(ordered.map(item => item.uri)).toEqual(['early', 'late', 'undated'])
  })

  test('and ties break on the title, so the same series draws the same way twice', () => {
    const same = { startDate: '2020-01-01' }
    expect(inStoryOrder([node('b', same), node('a', same)]).map(item => item.uri)).toEqual(['a', 'b'])
  })

  // AniList dates a work not yet released by its year alone, and IMDb some by year, or by year and month
  test('a work dated by its year alone comes after every dated work of that year, and before the next year', () => {
    const ordered = inStoryOrder([
      node('next year', { startDate: '2028-01-05' }),
      node('year alone', { startDate: '2027' }),
      node('december', { startDate: '2027-12-20' }),
      node('january', { startDate: '2027-01-10' }),
      node('undated'),
    ])
    expect(ordered.map(item => item.uri)).toEqual(['january', 'december', 'year alone', 'next year', 'undated'])
  })

  test('and one dated by its year and month after the dated works of that month, before the next month and the year alone', () => {
    const ordered = inStoryOrder([
      node('year alone', { startDate: '2027' }),
      node('june', { startDate: '2027-06-01' }),
      node('may alone', { startDate: '2027-05' }),
      node('end of may', { startDate: '2027-05-31' }),
      node('april', { startDate: '2027-04-30' }),
    ])
    expect(ordered.map(item => item.uri)).toEqual(['april', 'end of may', 'may alone', 'june', 'year alone'])
  })
})

describe('onlyFormats', () => {
  const mixed = () => ({
    nodes: [
      node('s1', { format: 'TV', startDate: '2018-01-01' }),
      node('novel', { format: 'NOVEL', startDate: '2014-01-01' }),
      node('s2', { format: 'TV', startDate: '2021-01-01' }),
    ],
    edges: [edge('s1', 'novel', 'SOURCE'), edge('s2', 'novel', 'SOURCE')],
  })

  test('a hidden work is GONE, not shrunk, and its arrows go with it', () => {
    const only = onlyFormats(mixed(), item => isVideoFormat(item.format))
    expect(only.nodes.map(item => item.uri).sort()).toEqual(['s1', 's2'])
    expect(only.edges).toEqual([])
  })

  test('and the survivors still read in order, which is what replaces the arrows', () => {
    const layout = layoutFranchise(onlyFormats(mixed(), item => isVideoFormat(item.format)))
    expect(layout.nodes.find(item => item.uri === 's1')?.column).toBe(0)
    expect(layout.nodes.find(item => item.uri === 's2')?.column).toBe(1)
    expect(layout.chain).toEqual([{ from: 's1', to: 's2' }])
  })

  test('keeping everything changes nothing', () => {
    const only = onlyFormats(mixed(), () => true)
    expect(only.nodes).toHaveLength(3)
    expect(only.edges).toHaveLength(2)
  })

  test('hiding everything leaves nothing rather than throwing', () => {
    expect(onlyFormats(mixed(), () => false)).toEqual({ nodes: [], edges: [] })
  })
})

describe("layoutFranchise in 'graph' mode", () => {
  const columnOf = (layout: ReturnType<typeof layoutFranchise>, uri: string) =>
    layout.nodes.find(node => node.uri === uri)?.column

  test('columns follow the edges rather than the calendar', () => {
    // dated so that story order would put them in the OPPOSITE order to the relations
    const franchise = {
      nodes: [node('novel', { startDate: '2024-01-01' }), node('show', { startDate: '2018-01-01' })],
      edges: [edge('novel', 'show', 'ADAPTATION')],
    }
    expect(columnOf(layoutFranchise(franchise, 'story'), 'show')).toBe(0)
    // ADAPTATION canonicalises to SOURCE pointing show -> novel, so the show leads on depth
    expect(columnOf(layoutFranchise(franchise, 'graph'), 'show')).toBe(0)
    expect(columnOf(layoutFranchise(franchise, 'graph'), 'novel')).toBe(1)
  })

  test('a work that follows TWO things sits after both, not beside the earlier one', () => {
    const layout = layoutFranchise({
      nodes: [node('s1'), node('s2'), node('film')],
      edges: [edge('s1', 's2', 'SEQUEL'), edge('s2', 'film', 'SEQUEL'), edge('s1', 'film', 'SEQUEL')],
    }, 'graph')
    expect(columnOf(layout, 'film')).toBe(2)
  })

  test('it PACKS, which is the reason it comes back once the books are shown', () => {
    // ten works that share no edges are ten timeline columns and one depth column
    const nodes = Array.from({ length: 10 }, (_, index) =>
      node(`m${index}`, { format: 'MANGA', startDate: `20${10 + index}-01-01` }))
    const franchise = { nodes, edges: [] }
    expect(layoutFranchise(franchise, 'story').columns).toBe(10)
    expect(layoutFranchise(franchise, 'graph').columns).toBe(1)
  })

  test('and draws no reading-order chain, since a column there is depth rather than a date', () => {
    // The edge is load bearing. Without one, depth puts both works in column 0 and the chain comes out
    // empty for that reason instead of the intended one, so removing the guard would not be noticed.
    const franchise = {
      nodes: [node('a', { startDate: '2018-01-01' }), node('b', { startDate: '2020-01-01' })],
      edges: [edge('a', 'b', 'SEQUEL')],
    }
    expect(layoutFranchise(franchise, 'graph').nodes.find(item => item.uri === 'b')?.column).toBe(1)
    expect(layoutFranchise(franchise, 'story').chain).toHaveLength(1)
    expect(layoutFranchise(franchise, 'graph').chain).toEqual([])
  })

  test('a spin off and a recap sit one column after the work they come from', () => {
    // each pair was a cycle of two, which the depth pass raised to its bound: the first season came out after its sequel
    const layout = layoutFranchise({
      nodes: [node('s1'), node('s2'), node('spin'), node('recap')],
      edges: [
        edge('s1', 's2', 'SEQUEL'),
        edge('s1', 'spin', 'SPIN_OFF'), edge('spin', 's1', 'PARENT'),
        edge('s1', 'recap', 'SUMMARY'), edge('recap', 's1', 'PARENT'),
      ],
    }, 'graph')
    expect(columnOf(layout, 's1')).toBe(0)
    expect(['s2', 'spin', 'recap'].map(uri => columnOf(layout, uri))).toEqual([1, 1, 1])
  })

  test('and of two versions the earlier sits first, its own sequel beside the later version', () => {
    const layout = layoutFranchise({
      nodes: [node('remake', { startDate: '2009-04-05' }), node('original', { startDate: '2003-10-04' }), node('film', { startDate: '2005-07-23' })],
      edges: [edge('original', 'film', 'SEQUEL'), edge('original', 'remake', 'ALTERNATIVE'), edge('remake', 'original', 'ALTERNATIVE')],
    }, 'graph')
    expect(['original', 'film', 'remake'].map(uri => columnOf(layout, uri))).toEqual([0, 1, 1])
  })

  test('a cycle lays out instead of hanging, which a depth-first walk would not', () => {
    const layout = layoutFranchise({
      nodes: [node('a'), node('b'), node('c')],
      edges: [edge('a', 'b', 'SEQUEL'), edge('b', 'c', 'SEQUEL'), edge('c', 'a', 'OTHER')],
    }, 'graph')
    expect(layout.nodes).toHaveLength(3)
    expect(layout.columns).toBeLessThanOrEqual(3)
  })

  test('story is the default, so a caller that names no mode gets the timeline', () => {
    const franchise = {
      nodes: [node('a', { startDate: '2018-01-01' }), node('b', { startDate: '2020-01-01' })],
      edges: [],
    }
    expect(layoutFranchise(franchise).chain).toEqual(layoutFranchise(franchise, 'story').chain)
  })
})

describe('highlightFor', () => {
  const edges = [edge('s1', 's2', 'SEQUEL'), edge('s2', 's3', 'SEQUEL'), edge('s1', 'ova', 'SIDE_STORY')]

  test('nothing is lit when the pointer is on nothing', () => {
    expect(highlightFor(undefined, edges)).toEqual({ nodes: new Set(), edges: new Set() })
  })

  test('a work lights itself and every arrow that touches it, in or out', () => {
    const lit = highlightFor({ kind: 'node', uri: 's2' }, edges)
    expect([...lit.nodes]).toEqual(['s2'])
    expect(lit.edges.size).toBe(2)
    expect(lit.edges.has(edgeKey(edges[0]!))).toBe(true)
    expect(lit.edges.has(edgeKey(edges[1]!))).toBe(true)
  })

  test('and NOT the works at the far ends, which would light most of a small series', () => {
    const lit = highlightFor({ kind: 'node', uri: 's1' }, edges)
    expect(lit.nodes.has('s2')).toBe(false)
    expect(lit.nodes.has('ova')).toBe(false)
  })

  test('an arrow lights itself and the two works it joins', () => {
    const lit = highlightFor({ kind: 'edge', key: edgeKey(edges[2]!) }, edges)
    expect([...lit.nodes].sort()).toEqual(['ova', 's1'])
    expect([...lit.edges]).toEqual([edgeKey(edges[2]!)])
  })

  test('and only that arrow, not the other one leaving the same work', () => {
    const lit = highlightFor({ kind: 'edge', key: edgeKey(edges[0]!) }, edges)
    expect(lit.edges.size).toBe(1)
    expect(lit.nodes.has('ova')).toBe(false)
  })

  test('an arrow that is no longer there lights nothing rather than throwing', () => {
    expect(highlightFor({ kind: 'edge', key: 'gone' }, edges)).toEqual({ nodes: new Set(), edges: new Set() })
  })

  test('two arrows between the same works are told apart', () => {
    const both = [edge('a', 'b', 'SEQUEL'), edge('a', 'b', 'ALTERNATIVE')]
    expect(edgeKey(both[0]!)).not.toBe(edgeKey(both[1]!))
    expect(highlightFor({ kind: 'edge', key: edgeKey(both[1]!) }, both).edges.size).toBe(1)
  })
})
