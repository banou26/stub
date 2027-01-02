// Where each work in a franchise sits, and which arrows join them.
//
// Pure, and separate from the drawing, because the interesting parts are all arithmetic: an edge set
// that says the same thing twice, a graph with a cycle in it, and a column of works that must not
// overlap. None of that needs a browser to be wrong.

import type { DisplayTitle } from './title-preference'

export type FranchiseNode = {
  uri: string
  titles: readonly DisplayTitle[]
  format?: string | null
  status?: string | null
  episodeCount?: number | null
  startDate?: string | null
}

export type FranchiseEdge = {
  from: string
  to: string
  relation: string
}

export type Franchise = { nodes: readonly FranchiseNode[], edges: readonly FranchiseEdge[] }

/**
 * A start date as it sorts. One known to its year or its month alone (`2027`, `2027-05`, as AniList and IMDb give a
 * work with no day yet) comes after every dated work of that year or month, and an undated work after everything.
 */
const sortableDate = (date: string | null | undefined): string => (date ?? '9999').padEnd('2027-05-12'.length, '-99')

/**
 * The pairs that say the same thing from opposite ends.
 *
 * AniList publishes BOTH: 108465 says SEQUEL to 127720, and 127720 says PREQUEL back. Kept as they
 * arrive the graph draws every relationship twice and, worse, has a cycle in it, which no layering
 * can order. Canonicalised to the LEFT of each pair, which is the direction the story runs, so a
 * layered layout reads earliest first.
 */
const INVERSES: Record<string, string> = {
  PREQUEL: 'SEQUEL',
  ADAPTATION: 'SOURCE',
  COMPILATION: 'CONTAINS',
  SIDE_STORY: 'PARENT',
}

/**
 * What a `PARENT` answers from the other end, besides a side story: a spin off and a recap name the work they come
 * from as their parent story too. Of 568 works AniList answered on 2026-12-13, 155 pairs were a SPIN_OFF with a PARENT
 * back and 37 a SUMMARY with one.
 */
const NAMED_BACK_AS_PARENT = new Set(['SPIN_OFF', 'SUMMARY'])

/**
 * One arrow per relationship, pointing the way the story runs.
 *
 * A `PREQUEL` from B to A is the same fact as a `SEQUEL` from A to B, so it is rewritten into that
 * and then deduplicated. Whichever of the pair arrives is enough: the other is dropped rather than
 * trusted to also be present, since a source that names only one direction still has to draw.
 *
 * A `PARENT` that only mirrors a spin off or a recap is dropped instead of rewritten: the arrow out of the parent says
 * what the work is, where the one back said "parent story" of all three. A side story keeps its arrow back to its
 * parent, and a `PARENT` nothing mirrors stays as it came.
 *
 * An `ALTERNATIVE` is named the same from both ends (113 pairs of those 568 works), so neither is the story's way. It
 * runs from the earlier work to the later, which is why the works are asked for: an undated one counts as the later,
 * and two of one date, or of none, go by their uris, so a pair draws the same way from every page.
 */
export const canonicalEdges = (edges: readonly FranchiseEdge[], nodes: readonly FranchiseNode[] = []): FranchiseEdge[] => {
  const stated = edges.filter(edge => edge?.from && edge?.to && edge.from !== edge.to)
  const namedBack = new Set(
    stated.filter(edge => NAMED_BACK_AS_PARENT.has(edge.relation)).map(edge => `${edge.to}\u0000${edge.from}`),
  )
  const dates = new Map(nodes.map(node => [node.uri, node.startDate]))
  const isLater = (uri: string, other: string) => {
    const [date, otherDate] = [sortableDate(dates.get(uri)), sortableDate(dates.get(other))]
    return date === otherDate ? uri > other : date > otherDate
  }
  const seen = new Set<string>()
  const out: FranchiseEdge[] = []
  for (const edge of stated) {
    if (edge.relation === 'PARENT' && namedBack.has(`${edge.from}\u0000${edge.to}`)) continue
    const flipped = INVERSES[edge.relation]
    const backwards = flipped !== undefined || (edge.relation === 'ALTERNATIVE' && isLater(edge.from, edge.to))
    const canonical: FranchiseEdge =
      backwards ? { from: edge.to, to: edge.from, relation: flipped ?? edge.relation } : edge
    const key = `${canonical.from}\u0000${canonical.to}\u0000${canonical.relation}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push(canonical)
  }
  return out
}

/**
 * The kinds of work that are something you WATCH.
 *
 * The default view of a graph, because a franchise's video entries are what a viewer of this app came
 * for: the novels and manga are context. Everything not named here is a book of some kind and starts
 * hidden.
 */
export const VIDEO_FORMATS = new Set(['TV', 'TV_SHORT', 'MOVIE', 'SPECIAL', 'OVA', 'ONA', 'MUSIC'])

/** Whether a work is watchable. An unnamed format counts as one: better a stray box than a gap. */
export const isVideoFormat = (format: string | null | undefined): boolean =>
  !format || VIDEO_FORMATS.has(format)

/** Every distinct format in a graph, in a stable order, so a filter can offer exactly what is there. */
export const formatsIn = (franchise: Franchise): string[] =>
  [...new Set((franchise.nodes ?? []).map(node => node.format ?? '').filter(Boolean))].sort()

/**
 * The formats a series graph shows at first: the video ones. A book beside an anime is a card in its Relations row and
 * stays behind the graph's checkboxes here, as the owner chose on 2026-12-07, though its page reads where books show.
 *
 * The open work's own format is shown too, so a book's page draws the book it is opened from, and a franchise with no
 * video format shows every format, where the video ones alone would leave an empty graph.
 */
export const initiallyShown = (franchise: Franchise, currentUris: readonly string[] = []): ReadonlySet<string> => {
  const formats = formatsIn(franchise)
  if (!formats.some(isVideoFormat)) return new Set(formats)
  const own = new Set((franchise.nodes ?? []).filter(node => currentUris.includes(node.uri)).map(node => node.format))
  return new Set(formats.filter(format => isVideoFormat(format) || own.has(format)))
}

/**
 * A graph with some kinds of work left out entirely.
 *
 * Removed rather than shrunk. An earlier version collapsed a hidden work to a dot in its own place,
 * which kept every arrow but left the picture just as crowded and buried the reading order under the
 * books it was drawn around. Dropping them outright, and laying the survivors out by date, is what
 * makes "season one, season two, the film, season three" legible at a glance.
 *
 * Edges to a removed work go with it. Nothing is derived to replace them: the timeline itself is what
 * carries the order now, so there is no need to invent a relationship nobody stated.
 */
export const onlyFormats = (franchise: Franchise, keep: (node: FranchiseNode) => boolean): Franchise => {
  const nodes = (franchise.nodes ?? []).filter(keep)
  const kept = new Set(nodes.map(node => node.uri))
  return { nodes, edges: (franchise.edges ?? []).filter(edge => kept.has(edge.from) && kept.has(edge.to)) }
}

/** A stable name for one arrow, so hovering it can be told from hovering another between the same works. */
export const edgeKey = (edge: FranchiseEdge): string => `${edge.from}\u0000${edge.to}\u0000${edge.relation}`

/** What the pointer is on: one work, or one arrow. */
export type HoverTarget = { kind: 'node', uri: string } | { kind: 'edge', key: string } | undefined

/**
 * What lights up when the pointer is on something.
 *
 * The two directions are deliberately NOT symmetric, because they answer different questions. Hovering
 * a WORK asks "what is this connected to", so the work and every arrow touching it light up, and the
 * works at the far ends stay quiet: lighting them too would leave most of a small franchise
 * highlighted and say nothing. Hovering an ARROW asks "what does this one join", so the arrow and the
 * two works at its ends light up and nothing else does.
 */
export const highlightFor = (
  target: HoverTarget,
  edges: readonly FranchiseEdge[],
): { nodes: ReadonlySet<string>, edges: ReadonlySet<string> } => {
  if (!target) return { nodes: new Set(), edges: new Set() }
  if (target.kind === 'node') {
    const touching = edges.filter(edge => edge.from === target.uri || edge.to === target.uri)
    return { nodes: new Set([target.uri]), edges: new Set(touching.map(edgeKey)) }
  }
  const edge = edges.find(item => edgeKey(item) === target.key)
  if (!edge) return { nodes: new Set(), edges: new Set() }
  return { nodes: new Set([edge.from, edge.to]), edges: new Set([target.key]) }
}

export type PlacedNode = FranchiseNode & { column: number, row: number }
/** One step of the reading order: this work, then that one. Not a relation anybody stated. */
export type ChainStep = { from: string, to: string }
export type Layout = {
  nodes: PlacedNode[]
  edges: FranchiseEdge[]
  /** The order to watch the series in, drawn as its own run of arrows. See `layoutFranchise`. */
  chain: ChainStep[]
  columns: number
  rows: number
}

/** A work's own title, or its uri when a source named none, so a node is never a blank box. */
export const nodeTitle = (node: FranchiseNode): string => node.titles?.[0]?.title || node.uri

/**
 * The order a series happened in: by start date, then by title where two works share a day.
 *
 * Works with NO date sort last rather than first. A missing date is usually an unannounced entry, and
 * putting those at the front would open the timeline with the thing furthest from being watchable. A work dated by
 * its year alone is the same kind of entry one step nearer, and sorts last within that year (`sortableDate`).
 */
export const inStoryOrder = (nodes: readonly FranchiseNode[]): FranchiseNode[] =>
  [...nodes].sort((a, b) =>
    sortableDate(a.startDate).localeCompare(sortableDate(b.startDate)) || nodeTitle(a).localeCompare(nodeTitle(b)))

/**
 * Which axis the columns mean. Two layouts, because one picture cannot do both jobs.
 *
 * `story` puts TIME on the horizontal axis: season one, season two, the film, season three, read
 * straight off. It is right when everything on screen is something you watch, which is a handful of
 * works in a line.
 *
 * `graph` puts RELATION DEPTH there instead, packing works into as few columns as the edges allow.
 * It is right once the books are shown: a franchise has far more manga volumes and novels than
 * seasons, they share dates freely, and a timeline of forty works is a mile of empty rows. Depth
 * folds those into columns beside the works they adapt.
 */
export type LayoutMode = 'story' | 'graph'

/**
 * Which column each work sits in by RELATION DEPTH: how far along the edges it is.
 *
 * The longest path from any work with nothing pointing at it, so a season that follows two things
 * sits after BOTH rather than beside the earlier one. Iterated to a fixed point rather than recursed,
 * which is what makes a cycle safe: the data is usually a tree but nothing guarantees it, and a
 * depth-first version would either stack overflow or need a colour per node. The bound is the node
 * count, since no longest path can exceed it.
 */
const depthColumns = (nodes: readonly FranchiseNode[], edges: readonly FranchiseEdge[]): Map<string, number> => {
  const column = new Map<string, number>(nodes.map(node => [node.uri, 0]))
  for (let pass = 0; pass < nodes.length; pass++) {
    let moved = false
    for (const edge of edges) {
      const from = column.get(edge.from)
      const to = column.get(edge.to)
      if (from === undefined || to === undefined) continue
      if (to < from + 1) { column.set(edge.to, from + 1); moved = true }
    }
    if (!moved) break
  }

  // COMPACTED, and this is not tidying. The loop above raises a column every pass it can, so a cycle
  // the canonical form did not remove keeps pushing its members along for the whole bound: 18 works
  // of one franchise came out spread over 56 columns and a canvas 16,730px wide, measured 2026-09-08.
  // Renumbering the columns actually used onto 0, 1, 2 ... makes the width the number of steps.
  const used = [...new Set(column.values())].sort((a, b) => a - b)
  const dense = new Map(used.map((value, index) => [value, index]))
  for (const [uri, value] of column) column.set(uri, dense.get(value) ?? 0)
  return column
}

/**
 * Every work placed on a grid, left to right IN THE ORDER THE SERIES HAPPENED.
 *
 * The column is a work's place in TIME, not its depth in the relation graph, and that is the whole
 * design. Laying a franchise out by graph depth put the source novel at one end and hung everything
 * off it, so the thing a viewer actually wants to read off the picture, which season follows which,
 * was nowhere in the shape. Sorting by date instead makes the horizontal axis mean one thing, and
 * `chain` draws the steps between so the run is explicit rather than merely implied by position.
 *
 * Works sharing a date share a column and stack, so a cour and the film released beside it sit
 * together rather than inventing an order between them that nobody stated.
 */
export const layoutFranchise = (franchise: Franchise, mode: LayoutMode = 'story'): Layout => {
  const edges = canonicalEdges(franchise.edges ?? [], franchise.nodes ?? [])
  const known = new Set((franchise.nodes ?? []).map(node => node.uri))
  // an edge naming a work the graph has no node for cannot be drawn
  const drawable = edges.filter(edge => known.has(edge.from) && known.has(edge.to))

  // Ordered by date either way. In `story` that decides the column; in `graph` it only decides which
  // of two works sharing a column sits above the other, which keeps the picture stable between draws.
  const ordered = inStoryOrder(franchise.nodes ?? [])
  const byDepth = mode === 'graph' ? depthColumns(ordered, drawable) : undefined
  const dates = [...new Set(ordered.map(node => node.startDate ?? ''))]
  const byDate = new Map(dates.map((date, index) => [date, index]))

  const rows = new Map<number, number>()
  const nodes: PlacedNode[] = ordered.map(node => {
    const column = byDepth ? byDepth.get(node.uri) ?? 0 : byDate.get(node.startDate ?? '') ?? 0
    const row = rows.get(column) ?? 0
    rows.set(column, row + 1)
    return { ...node, column, row }
  })

  // One run through the timeline: each work to the next one that sits in a LATER column. Pairs inside
  // a column are skipped, since nothing says which of two works released the same day comes first.
  // Only in `story`, where a column IS a date; in `graph` a column is depth and a chain drawn across
  // it would claim an order the axis does not carry.
  const chain: ChainStep[] = []
  if (mode === 'story') {
    for (let index = 0; index < nodes.length - 1; index++) {
      const here = nodes[index]!
      const next = nodes[index + 1]!
      if (next.column > here.column) chain.push({ from: here.uri, to: next.uri })
    }
  }

  return {
    nodes,
    edges: drawable,
    chain,
    columns: Math.max(0, ...nodes.map(node => node.column + 1)),
    rows: Math.max(0, ...rows.values()),
  }
}
