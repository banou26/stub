// AniList's relations of a few franchises as it named them on 2026-12-13 (tests/fixtures/anilist/relations), through
// the extractor's walk and the graph's layout: the arrows and boxes a viewer gets in the Relation graph.
import { describe, expect, test } from 'vite-plus/test'

import { resolvers } from '../../../../src/sources/anilist/extractor'
import { initiallyShown, isVideoFormat, layoutFranchise, onlyFormats } from '../../../../src/utils/franchise-layout'
import { franchiseFlowGraph } from '../../../../src/utils/franchise-flow'
import type { Franchise, Layout } from '../../../../src/utils/franchise-layout'
import BOYS from '../../../fixtures/anilist/relations/20th-century-boys-30003.json'
import FULLMETAL from '../../../fixtures/anilist/relations/fullmetal-alchemist-121.json'
import HAIKYU from '../../../fixtures/anilist/relations/haikyu-20464.json'
import ABYSS from '../../../fixtures/anilist/relations/made-in-abyss-97986.json'
import CHAINSAW_MAN from './__fixtures__/anilist-manga-105778.json'

type Answer = { data: { Media: { id: number } } }

/** The franchise the extractor builds of one answer, as the title page of that work gets it. */
const franchiseOf = async (answer: Answer): Promise<Franchise> => {
  const fetch = async () => ({ status: 200, json: async () => answer })
  const subscribe = (resolvers.Subscription as any).media.subscribe
  const { value } = await subscribe(undefined, { input: { uri: `anilist:${answer.data.Media.id}` } }, { fetch, similarMedia: async () => undefined }).next()
  return value.media.franchise
}

const uri = (id: number) => `anilist:${id}`

/** What the dialog draws as it opens on the page of `open`, as src/components/media-franchise.tsx puts it together. */
const firstView = (franchise: Franchise, open: number) => {
  const shown = initiallyShown(franchise, [uri(open)])
  return layoutFranchise(onlyFormats(franchise, node => !node.format || shown.has(node.format)), [...shown].every(isVideoFormat) ? 'story' : 'graph')
}
/** The view with every kind ticked. */
const everyKind = (franchise: Franchise) => layoutFranchise(franchise, 'graph')
/** The arrows joining two works, whichever way they point, as `from relation to`. */
const between = (layout: Layout, a: number, b: number) =>
  layout.edges
    .filter(edge => (edge.from === uri(a) && edge.to === uri(b)) || (edge.from === uri(b) && edge.to === uri(a)))
    .map(edge => `${edge.from.slice('anilist:'.length)} ${edge.relation} ${edge.to.slice('anilist:'.length)}`)
/** The pairs of works joined by more than one arrow. */
const doubled = (layout: Layout) => {
  const pairs = new Map<string, number>()
  for (const edge of layout.edges) {
    const pair = [edge.from, edge.to].sort().join(' and ')
    pairs.set(pair, (pairs.get(pair) ?? 0) + 1)
  }
  return [...pairs].filter(([, arrows]) => arrows > 1).map(([pair]) => pair)
}
const columnOf = (layout: Layout, id: number) => layout.nodes.find(node => node.uri === uri(id))!.column
/** The arrows that do not run to a later column. */
const notForward = (layout: Layout) => {
  const column = new Map(layout.nodes.map(node => [node.uri, node.column]))
  return layout.edges.filter(edge => column.get(edge.to)! <= column.get(edge.from)!)
}

describe('Fullmetal Alchemist, from the 2003 series', () => {
  const [ORIGINAL, BROTHERHOOD, SHAMBALLA, REFLECTIONS, PREMIUM, FOUR_KOMA] = [121, 5114, 430, 664, 908, 7902]

  test('native titles reach the graph without changing the names used for navigation', async () => {
    const data = { Media: { ...FULLMETAL.data.Media, title: { ...FULLMETAL.data.Media.title, native: '鋼の錬金術師' } } }
    const layout = firstView(await franchiseOf({ data }), ORIGINAL)
    const graph = franchiseFlowGraph(layout, { current: new Set([uri(ORIGINAL)]), hover: undefined, preference: 'jp' })
    expect(graph.nodes.find(node => node.id === uri(ORIGINAL))?.data).toMatchObject({
      title: '鋼の錬金術師', lines: ['鋼の錬金術師'], name: 'Fullmetal Alchemist',
    })
  })

  test('the series and Brotherhood are joined by one Alternative arrow, from the 2003 one', async () => {
    const layout = firstView(await franchiseOf(FULLMETAL), ORIGINAL)
    expect(between(layout, ORIGINAL, BROTHERHOOD)).toEqual(['121 ALTERNATIVE 5114'])
  })

  test('its recap special and a film\'s spin off each draw one arrow, and its side story the one it had', async () => {
    const layout = firstView(await franchiseOf(FULLMETAL), ORIGINAL)
    expect(between(layout, ORIGINAL, REFLECTIONS)).toEqual(['121 SUMMARY 664'])
    expect(between(layout, SHAMBALLA, PREMIUM)).toEqual(['430 SPIN_OFF 908'])
    expect(between(layout, BROTHERHOOD, FOUR_KOMA)).toEqual(['5114 SPIN_OFF 7902'])
    // the same collection is the series' side story, which keeps its arrow back to its parent
    expect(between(layout, ORIGINAL, PREMIUM)).toEqual(['908 PARENT 121'])
  })

  test('no two works are joined twice, with the books ticked too', async () => {
    const franchise = await franchiseOf(FULLMETAL)
    expect(doubled(firstView(franchise, ORIGINAL))).toEqual([])
    expect(doubled(everyKind(franchise))).toEqual([])
  })
})

describe('the kinds ticked as the graph opens', () => {
  const formatsOf = (layout: Layout) => [...new Set(layout.nodes.map(node => node.format ?? 'no format'))].sort()

  // the owner's rule of 2026-12-07, kept: books start unticked beside an anime
  test('an anime\'s page draws no book: Fullmetal Alchemist\'s manga and light novel stay behind their boxes', async () => {
    const franchise = await franchiseOf(FULLMETAL)
    expect([...initiallyShown(franchise, [uri(121)])]).toEqual(['MOVIE', 'OVA', 'SPECIAL', 'TV'])
    expect(formatsOf(firstView(franchise, 121))).toEqual(['MOVIE', 'OVA', 'SPECIAL', 'TV'])
  })

  test('a manga\'s page draws the manga it is opened from beside the anime, and not the light novel', async () => {
    const [MANGA, SERIES, BUDDY_STORIES] = [105778, 127230, 138829]
    const franchise = await franchiseOf(CHAINSAW_MAN)
    expect([...initiallyShown(franchise, [uri(MANGA), 'mal:116778'])]).toEqual(['MANGA', 'MOVIE', 'ONA', 'TV'])
    const drawn = firstView(franchise, MANGA).nodes.map(node => node.uri)
    expect(drawn).toContain(uri(MANGA))
    expect(drawn).toContain(uri(SERIES))
    expect(drawn).not.toContain(uri(BUDDY_STORIES))
  })

  test('a franchise of books alone draws them all: 20th Century Boys, its sequel and its spin off', async () => {
    const [BOYS_20TH, BOYS_21ST, SPIN_OFF] = [30003, 30743, 45691]
    const franchise = await franchiseOf(BOYS)
    expect([...initiallyShown(franchise, [uri(BOYS_20TH)])]).toEqual(['MANGA'])
    const layout = firstView(franchise, BOYS_20TH)
    expect(layout.nodes.map(node => node.uri).sort()).toEqual([BOYS_20TH, BOYS_21ST, SPIN_OFF].map(uri).sort())
    expect(layout.edges.map(edge => `${edge.from} ${edge.relation} ${edge.to}`)).toEqual([
      'anilist:30003 SEQUEL anilist:30743',
      'anilist:30003 SPIN_OFF anilist:45691',
    ])
  })
})

describe('Made in Abyss, from its first season', () => {
  const [SERIES, JOURNEYS_DAWN, WANDERING_TWILIGHT, DAWN_OF_THE_DEEP_SOUL] = [97986, 101343, 101344, 100643]

  test('each recap film draws one Summary arrow out of the series, and no parent story back', async () => {
    const layout = firstView(await franchiseOf(ABYSS), SERIES)
    expect(between(layout, SERIES, JOURNEYS_DAWN)).toEqual(['97986 SUMMARY 101343'])
    expect(between(layout, SERIES, WANDERING_TWILIGHT)).toEqual(['97986 SUMMARY 101344'])
    expect(doubled(layout)).toEqual([])
    // the control: the films' own order and the sequel film keep their arrows
    expect(between(layout, JOURNEYS_DAWN, WANDERING_TWILIGHT)).toEqual(['101343 SEQUEL 101344'])
    expect(between(layout, SERIES, DAWN_OF_THE_DEEP_SOUL)).toEqual(['97986 SEQUEL 100643'])
  })

  test('with the books ticked a column is a depth: every arrow runs to a later column', async () => {
    const layout = everyKind(await franchiseOf(ABYSS))
    expect(notForward(layout)).toEqual([])
    expect(columnOf(layout, SERIES)).toBe(0)
    expect(columnOf(layout, JOURNEYS_DAWN)).toBe(1)
  })
})

describe('Haikyu, from its first season', () => {
  // a film and a special not yet released, which AniList dates 2027 and no more
  const [FILM, SPECIAL, DUMPSTER_BATTLE] = [174871, 187261, 153658]

  test('its two works dated by the year alone keep that date, and share the column after every dated work', async () => {
    const franchise = await franchiseOf(HAIKYU)
    const dateOf = (id: number) => franchise.nodes.find(node => node.uri === uri(id))!.startDate
    expect([FILM, SPECIAL, DUMPSTER_BATTLE].map(dateOf)).toEqual(['2027', '2027', '2024-02-16'])
    const layout = firstView(franchise, 20464)
    expect(columnOf(layout, FILM)).toBe(layout.columns - 1)
    expect(columnOf(layout, SPECIAL)).toBe(layout.columns - 1)
    expect(columnOf(layout, DUMPSTER_BATTLE)).toBe(layout.columns - 2)
  })

  test('a work dated in January 2027 would come before them, not after', async () => {
    const franchise = await franchiseOf(HAIKYU)
    // made, where every other work is AniList's: no dated work of 2027 is in the franchise yet
    const january = { uri: 'made:january-2027', titles: [{ title: 'A January premiere' }], format: 'TV', startDate: '2027-01-10' }
    const layout = firstView({ ...franchise, nodes: [...franchise.nodes, january] }, 20464)
    const column = layout.nodes.find(node => node.uri === january.uri)!.column
    expect(columnOf(layout, DUMPSTER_BATTLE)).toBeLessThan(column)
    expect(columnOf(layout, FILM)).toBeGreaterThan(column)
    expect(columnOf(layout, SPECIAL)).toBeGreaterThan(column)
  })
})
