import type { GetMediaDetailsSubscription } from '../generated/graphql'

import { site, siteAllows, type Site } from '../site'
import { bookCategoryOf } from '../worker/graph/plugins/origins'
import { isVideoFormat } from './franchise-layout'
import { relationRank } from './relation-labels'

export type RelationEdge = NonNullable<GetMediaDetailsSubscription['media']>['relations'][number]

/**
 * Sorted by what the relation IS rather than by what the source happened to return first, so the
 * source novel and the sequel sit at the top of every page instead of wherever AniList put them.
 * Ties keep their arrival order, which is at least stable between renders.
 */
export const sortRelations = (edges: readonly RelationEdge[]): RelationEdge[] =>
  [...edges].sort((a, b) => relationRank(a.relation) - relationRank(b.relation))

/**
 * The related works a card can open on `current`: every work you watch, and a manga, a novel or a one-shot where the
 * site keeps a book's page (src/site.ts). A format that is neither, which no page here draws, is left out.
 */
export const shownRelations = (edges: readonly RelationEdge[], current: Site = site): RelationEdge[] =>
  edges.filter(edge => {
    const book = bookCategoryOf(edge.format)
    return book ? siteAllows([book], current) : isVideoFormat(edge.format)
  })
