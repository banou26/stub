import type { HomeItem, HomeShelf } from './layout'

import { isSameShow } from '../../../utils/theater'
import { namesSameWork } from '../modal-media'

const same = (a: HomeItem, b: HomeItem) => isSameShow(a, b) || namesSameWork(a.uri, b.uri)

/** Interleave the visible catalogues without re-ranking them. A later merge can change a title's address. */
export const homePicks = (shelves: Pick<HomeShelf, 'nodes'>[], selected?: HomeItem) => {
  const rows = shelves.map(({ nodes }) => nodes.filter(item => item.titles[0]?.title && item.uri))
  const choices: HomeItem[] = []
  const limit = 12
  for (let i = 0; choices.length < limit && rows.some(row => i < row.length); i++) {
    for (const row of rows) {
      const item = row[i]
      if (item && !choices.some(choice => same(item, choice))) choices.push(item)
      if (choices.length === limit) break
    }
  }
  const picked = selected && (choices.find(item => same(item, selected))
    ?? rows.flat().find(item => same(item, selected)))
  // The index also allows selecting titles further down the list.
  if (picked && !choices.includes(picked)) choices.unshift(picked)
  const current = picked ?? choices.find(item => item.banners.length && item.shortDescriptions.length)
    ?? choices.find(item => item.banners.length || item.covers.length) ?? choices[0]
  return { picks: choices.slice(0, limit), current }
}
