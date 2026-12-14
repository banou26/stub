import type { AnimePick } from './data'

import { matchAggregatedUris } from '../utils/uri'
import { fits } from './data'

/** Whether `picks` holds the work `pick` names. */
export const holds = (picks: readonly AnimePick[], pick: AnimePick) => picks.some(one => matchAggregatedUris(one, pick))

/** What an answer of the search offers: Add, or Added once picked, or Full when the panel has no room for it. */
export const offerOf = (picks: readonly AnimePick[], pick: AnimePick): 'add' | 'added' | 'full' =>
  holds(picks, pick) ? 'added' : fits([...picks, pick]) ? 'add' : 'full'

/** `picks` with `pick` added last, or as they are when it is picked already or there is no room for it. */
export const added = (picks: readonly AnimePick[], pick: AnimePick) => offerOf(picks, pick) === 'add' ? [...picks, pick] : picks

/** `picks` with the one at `index` moved `by` places (-1 up, 1 down), or as they are when it would leave the list. */
export const moved = (picks: readonly AnimePick[], index: number, by: -1 | 1) => {
  const to = index + by
  if (index < 0 || index >= picks.length || to < 0 || to >= picks.length) return picks
  const next = [...picks]
  next.splice(to, 0, ...next.splice(index, 1))
  return next
}

/** `picks` without the one at `index`. */
export const removed = (picks: readonly AnimePick[], index: number) => picks.filter((_, at) => at !== index)

/**
 * Where the focus goes once the pick at `index` was removed from a list now `left` long: the Remove of the pick that
 * took its place, else of the one before it, else, at -1, the search field.
 */
export const focusAfterRemove = (index: number, left: number) => Math.min(index, left - 1)
