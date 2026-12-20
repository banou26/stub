import type { ComponentChildren } from 'preact'
import type { RowCellProps } from './card-row'

import CardRow from './card-row'
import { HomeMediaCard } from './media-section'

export type DiscoveryPoster = {
  media: Parameters<typeof HomeMediaCard>[0]['media']
  detail?: ComponentChildren
}

const Cell = ({ posters, columnIndex, style, card }: RowCellProps<{ posters: DiscoveryPoster[] }>) => {
  const poster = posters[columnIndex]
  return poster ? <HomeMediaCard {...poster} style={style} card={card}/> : null
}

/** Give each tab its own scroll position, including when returning from a title. */
export const DiscoveryPosters = ({ name, posters }: { name: string, posters: DiscoveryPoster[] }) => (
  <CardRow key={name} name={name} count={posters.length} cell={Cell} cellProps={{ posters }}/>
)
