import type { Media as GQLMedia, MediaFranchise as GQLMediaFranchise, MediaRelation, MediaRelationEdge } from '../../generated/schema/types.generated'

import { img, makeMedia } from '../utils'

const SCORE = 0.3

export const CONNECTION_CATEGORIES = [
  'followed_by',
  'follows',
  'spin_off',
  'spun_off_from',
  'remake_of',
  'remade_as',
  'version_of',
] as const

export type ConnectionDay = { year?: number | null, month?: number | null, day?: number | null } | null

export type ConnectionTitle = {
  id?: string | null
  titleText?: { text?: string | null } | null
  titleType?: { id?: string | null } | null
  releaseYear?: { year?: number | null } | null
  releaseDate?: ConnectionDay
  primaryImage?: { url?: string | null } | null
  connections?: { edges?: ({ node?: ConnectionEdgeNode | null } | null)[] | null } | null
}

export type ConnectionEdgeNode = {
  category?: { id?: string | null } | null
  associatedTitle?: ConnectionTitle | null
}

const FILM_TYPES = new Set(['movie', 'tvMovie'])
const SERIES_TYPES = new Set(['tvSeries', 'tvMiniSeries'])
const MAX_NODES = 50

const pad = (value: number) => String(value).padStart(2, '0')

const releaseDateOf = (title: ConnectionTitle): string | undefined => {
  const date = title.releaseDate
  if (date?.year && date.month && date.day) return `${date.year}-${pad(date.month)}-${pad(date.day)}`
  if (date?.year && date.month) return `${date.year}-${pad(date.month)}`
  const year = date?.year ?? title.releaseYear?.year
  return year ? String(year) : undefined
}

const formatOf = (titleTypeId: string | null | undefined): 'MOVIE' | 'TV' | undefined => {
  if (!titleTypeId) return undefined
  if (FILM_TYPES.has(titleTypeId)) return 'MOVIE'
  if (SERIES_TYPES.has(titleTypeId)) return 'TV'
  return undefined
}

export const imdbThumbUrl = (url: string | null | undefined): string | undefined =>
  url ? url.replace(/\._V1_(\.[a-z]+)$/i, '._V1_UY256_$1') : undefined

type CanonicalRelation = 'SEQUEL' | 'SPIN_OFF' | 'ALTERNATIVE'

type ParsedNode = {
  uri: string
  id: string
  title: string
  format: 'MOVIE' | 'TV'
  cover?: string
  startDate?: string
}

const dateSortKey = (node: ParsedNode | undefined): string => node?.startDate ?? '9999'

const canonicalPair = (
  from: string,
  to: string,
  category: string,
  nodes: ReadonlyMap<string, ParsedNode>,
): { from: string, to: string, relation: CanonicalRelation } | undefined => {
  if (from === to) return undefined
  switch (category) {
    case 'followed_by':
      return { from, to, relation: 'SEQUEL' }
    case 'follows':
      return { from: to, to: from, relation: 'SEQUEL' }
    case 'spin_off':
      return { from, to, relation: 'SPIN_OFF' }
    case 'spun_off_from':
      return { from: to, to: from, relation: 'SPIN_OFF' }
    case 'remake_of':
    case 'remade_as':
    case 'version_of': {
      const a = nodes.get(from)
      const b = nodes.get(to)
      const cmp = dateSortKey(a).localeCompare(dateSortKey(b)) || from.localeCompare(to)
      return cmp <= 0 ? { from, to, relation: 'ALTERNATIVE' } : { from: to, to: from, relation: 'ALTERNATIVE' }
    }
    default:
      return undefined
  }
}

const reaches = (start: string, target: string, adj: ReadonlyMap<string, Set<string>>, skip?: { from: string, to: string }): boolean => {
  const visited = new Set<string>([start])
  const queue = [start]
  while (queue.length) {
    const current = queue.shift()!
    for (const next of adj.get(current) ?? []) {
      if (skip && current === skip.from && next === skip.to) continue
      if (next === target) return true
      if (!visited.has(next)) {
        visited.add(next)
        queue.push(next)
      }
    }
  }
  return false
}

const addAdj = (adj: Map<string, Set<string>>, from: string, to: string) => {
  let set = adj.get(from)
  if (!set) {
    set = new Set()
    adj.set(from, set)
  }
  set.add(to)
}

/**
 * Turns IMDb's `title.connections` graph into flat direct `relations` and an acyclic reduced
 * `franchise` graph of watchable films and series.
 *
 * IMDb publishes transitive `followed_by`/`follows` edges (for instance linking the first film of a
 * franchise directly to nine later entries), so `SEQUEL` edges undergo DAG cycle breaking followed
 * by transitive reduction before building both direct cards and graph edges.
 */
export const parseImdbRelations = (
  root: ConnectionTitle,
): { relations: MediaRelationEdge[], franchise?: GQLMediaFranchise } => {
  const rootFormat = formatOf(root.titleType?.id)
  if (!root.id || !rootFormat) return { relations: [] }

  const nodes = new Map<string, ParsedNode>()
  const rawEdges: { from: string, to: string, category: string }[] = []

  const register = (node: ConnectionTitle | null | undefined): string | undefined => {
    const format = formatOf(node?.titleType?.id)
    const text = node?.titleText?.text
    if (!node?.id || !format || !text) return undefined
    const uri = `omdb:${node.id}`
    const existing = nodes.get(uri)
    const startDate = releaseDateOf(node)
    const cover = imdbThumbUrl(node.primaryImage?.url)
    if (!existing) {
      nodes.set(uri, { uri, id: node.id, title: text, format, cover, startDate })
    } else {
      existing.cover ??= cover
      if (!existing.startDate || (startDate && startDate.length > existing.startDate.length)) existing.startDate = startDate
    }
    return uri
  }

  const visit = (source: ConnectionTitle | null | undefined, remainingDepth: number) => {
    const fromUri = register(source)
    if (!fromUri) return
    for (const edge of source?.connections?.edges ?? []) {
      const category = edge?.node?.category?.id
      const target = edge?.node?.associatedTitle
      if (!category || !target) continue
      const toUri = register(target)
      if (!toUri) continue
      rawEdges.push({ from: fromUri, to: toUri, category })
      if (remainingDepth > 0) visit(target, remainingDepth - 1)
    }
  }

  const rootUri = `omdb:${root.id}`
  visit(root, 2)
  if (nodes.size < 2 || !rawEdges.length) return { relations: [] }

  // Deduplicate canonical pairs. When IMDb tags the same pair with both `followed_by` and `spin_off`
  // (common for sequel TV series like Better Call Saul), keep one relation per pair: `SPIN_OFF` if
  // the endpoints differ in format, else `SEQUEL` ahead of `SPIN_OFF` ahead of `ALTERNATIVE`.
  const pairPriority = (relation: CanonicalRelation, from: string, to: string): number => {
    const sameFormat = nodes.get(from)?.format === nodes.get(to)?.format
    if (relation === 'SEQUEL') return sameFormat ? 0 : 1
    if (relation === 'SPIN_OFF') return sameFormat ? 1 : 0
    return 2
  }
  const bestByPair = new Map<string, { from: string, to: string, relation: CanonicalRelation }>()
  for (const edge of rawEdges) {
    const canonical = canonicalPair(edge.from, edge.to, edge.category, nodes)
    if (!canonical) continue
    const key = `${canonical.from}\u0000${canonical.to}`
    const held = bestByPair.get(key)
    if (!held || pairPriority(canonical.relation, canonical.from, canonical.to) < pairPriority(held.relation, held.from, held.to)) {
      bestByPair.set(key, canonical)
    }
  }

  const sequelCandidates: { from: string, to: string }[] = []
  const otherEdges: { from: string, to: string, relation: CanonicalRelation }[] = []
  for (const edge of bestByPair.values()) {
    if (edge.relation === 'SEQUEL') sequelCandidates.push({ from: edge.from, to: edge.to })
    else otherEdges.push(edge)
  }

  // Build an acyclic SEQUEL DAG (chronological pairs first so dates decide which edge breaks a cycle),
  // then perform transitive reduction so F1 -> F2 -> F3 replaces F1 -> {F2, F3, ...}.
  sequelCandidates.sort((a, b) =>
    dateSortKey(nodes.get(a.from)).localeCompare(dateSortKey(nodes.get(b.from)))
    || dateSortKey(nodes.get(a.to)).localeCompare(dateSortKey(nodes.get(b.to)))
    || a.from.localeCompare(b.from)
    || a.to.localeCompare(b.to))
  const sequelAdj = new Map<string, Set<string>>()
  const dagSequels: { from: string, to: string }[] = []
  for (const edge of sequelCandidates) {
    if (reaches(edge.to, edge.from, sequelAdj)) continue
    addAdj(sequelAdj, edge.from, edge.to)
    dagSequels.push(edge)
  }
  const reducedSequels = dagSequels.filter(edge => !reaches(edge.from, edge.to, sequelAdj, edge))

  const spinOffParents = new Map<string, Set<string>>()
  for (const edge of otherEdges) {
    if (edge.relation === 'SPIN_OFF') addAdj(spinOffParents, edge.to, edge.from)
  }
  const prunedOther = otherEdges.filter(edge => {
    if (edge.relation !== 'SPIN_OFF') return true
    for (const earlier of spinOffParents.get(edge.to) ?? []) {
      if (earlier !== edge.from && reaches(earlier, edge.from, sequelAdj)) return false
    }
    return true
  })

  const reducedEdges: { from: string, to: string, relation: CanonicalRelation }[] = [
    ...reducedSequels.map(edge => ({ ...edge, relation: 'SEQUEL' as const })),
    ...prunedOther,
  ]

  // Restrict to connected component reachable from root (capped at MAX_NODES chronologically/closest).
  const undirected = new Map<string, Set<string>>()
  for (const edge of reducedEdges) {
    addAdj(undirected, edge.from, edge.to)
    addAdj(undirected, edge.to, edge.from)
  }
  const keptUris = new Set<string>([rootUri])
  const bfs = [rootUri]
  while (bfs.length && keptUris.size < MAX_NODES) {
    const current = bfs.shift()!
    for (const next of undirected.get(current) ?? []) {
      if (keptUris.has(next)) continue
      keptUris.add(next)
      bfs.push(next)
      if (keptUris.size >= MAX_NODES) break
    }
  }
  if (keptUris.size < 2) return { relations: [] }

  const finalEdges = reducedEdges.filter(edge => keptUris.has(edge.from) && keptUris.has(edge.to))
  if (!finalEdges.length) return { relations: [] }

  const snapshotOf = (node: ParsedNode): GQLMedia =>
    makeMedia({
      origin: 'omdb',
      id: node.id,
      url: `https://www.imdb.com/title/${node.id}`,
      scope: node.format === 'MOVIE' ? 'RUN' : 'CONTAINER',
      type: node.format === 'MOVIE' ? 'MOVIE' : undefined,
      categories: node.format === 'MOVIE' ? ['MOVIE'] : ['SERIES'],
      score: SCORE,
      titles: [{ language: 'en', title: node.title, score: SCORE }],
      covers: img(node.cover, SCORE),
      startDate: node.startDate,
    })

  const relations: MediaRelationEdge[] = []
  for (const edge of finalEdges) {
    if (edge.from !== rootUri && edge.to !== rootUri) continue
    const outgoing = edge.from === rootUri
    const other = nodes.get(outgoing ? edge.to : edge.from)
    if (!other) continue
    const relation: MediaRelation =
      edge.relation === 'SEQUEL' ? (outgoing ? 'SEQUEL' : 'PREQUEL')
      : edge.relation === 'SPIN_OFF' ? (outgoing ? 'SPIN_OFF' : 'PARENT')
      : 'ALTERNATIVE'
    relations.push({
      relation,
      format: other.format,
      node: snapshotOf(other),
    })
  }

  const franchiseNodes = [...keptUris]
    .map(uri => nodes.get(uri)!)
    .sort((a, b) => dateSortKey(a).localeCompare(dateSortKey(b)) || a.uri.localeCompare(b.uri))
    .map(node => ({
      uri: node.uri,
      titles: [{ language: 'en', title: node.title, score: SCORE }],
      covers: img(node.cover, SCORE),
      format: node.format,
      startDate: node.startDate,
    }))

  return {
    relations,
    franchise: franchiseNodes.length >= 2
      ? { nodes: franchiseNodes, edges: finalEdges }
      : undefined,
  }
}
