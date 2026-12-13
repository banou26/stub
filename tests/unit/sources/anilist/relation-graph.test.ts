// AniList's relations of a few franchises as it named them on 2026-12-13 (tests/fixtures/anilist/relations), through
// the extractor's walk and the graph's layout: the arrows and boxes a viewer gets in the Relation graph.
import { describe, expect, test } from 'vite-plus/test'

import { resolvers } from '../../../../src/sources/anilist/extractor'
import { isVideoFormat, layoutFranchise, onlyFormats } from '../../../../src/utils/franchise-layout'
import type { Franchise, Layout } from '../../../../src/utils/franchise-layout'
import FULLMETAL from '../../../fixtures/anilist/relations/fullmetal-alchemist-121.json'
import ABYSS from '../../../fixtures/anilist/relations/made-in-abyss-97986.json'

type Answer = { data: { Media: { id: number } } }

/** The franchise the extractor builds of one answer, as the title page of that work gets it. */
const franchiseOf = async (answer: Answer): Promise<Franchise> => {
  const fetch = async () => ({ status: 200, json: async () => answer })
  const subscribe = (resolvers.Subscription as any).media.subscribe
  const { value } = await subscribe(undefined, { input: { uri: `anilist:${answer.data.Media.id}` } }, { fetch, similarMedia: async () => undefined }).next()
  return value.media.franchise
}

/** An anime page's first view, and the view with every kind ticked. */
const firstView = (franchise: Franchise) => layoutFranchise(onlyFormats(franchise, node => isVideoFormat(node.format)), 'story')
const everyKind = (franchise: Franchise) => layoutFranchise(franchise, 'graph')

const uri = (id: number) => `anilist:${id}`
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

  test('the series and Brotherhood are joined by one Alternative arrow, from the 2003 one', async () => {
    const layout = firstView(await franchiseOf(FULLMETAL))
    expect(between(layout, ORIGINAL, BROTHERHOOD)).toEqual(['121 ALTERNATIVE 5114'])
  })

  test('its recap special and a film\'s spin off each draw one arrow, and its side story the one it had', async () => {
    const layout = firstView(await franchiseOf(FULLMETAL))
    expect(between(layout, ORIGINAL, REFLECTIONS)).toEqual(['121 SUMMARY 664'])
    expect(between(layout, SHAMBALLA, PREMIUM)).toEqual(['430 SPIN_OFF 908'])
    expect(between(layout, BROTHERHOOD, FOUR_KOMA)).toEqual(['5114 SPIN_OFF 7902'])
    // the same collection is the series' side story, which keeps its arrow back to its parent
    expect(between(layout, ORIGINAL, PREMIUM)).toEqual(['908 PARENT 121'])
  })

  test('no two works are joined twice, with the books ticked too', async () => {
    const franchise = await franchiseOf(FULLMETAL)
    expect(doubled(firstView(franchise))).toEqual([])
    expect(doubled(everyKind(franchise))).toEqual([])
  })
})

describe('Made in Abyss, from its first season', () => {
  const [SERIES, JOURNEYS_DAWN, WANDERING_TWILIGHT, DAWN_OF_THE_DEEP_SOUL] = [97986, 101343, 101344, 100643]

  test('each recap film draws one Summary arrow out of the series, and no parent story back', async () => {
    const layout = firstView(await franchiseOf(ABYSS))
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
