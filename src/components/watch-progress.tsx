import { useIntl } from 'react-intl'

import { WATCHED_AT } from '../tracking/watched'
import { newestPosition, playedShare, usePositions } from '../utils/watch-positions'

/** A picture or Play button's progress. Time runs left to right, as on the player seek bar. */
export const WatchProgress = ({ share }: { share?: number }) => {
  const intl = useIntl()
  if (share === undefined || !Number.isFinite(share) || share <= 0) return null
  return <span className="bar" dir="ltr" role="progressbar" aria-label={intl.formatMessage({ id: 'Watched#progress', defaultMessage: 'Watched', description: 'progress' })}
    aria-valuenow={Math.round(share * 100)} style={{ position: 'absolute', bottom: 0, insetInlineStart: 0, width: `${share * 100}%`, height: '0.4rem', background: '#e50914', pointerEvents: 'none' }}/>
}

/** The unfinished position for the episode the Play button opens, excluding related episodes. */
export const FilmProgress = ({ episode }: { episode: {
  runtime?: number | null
  handles: readonly { relation: string, node: { uri: string } }[]
} }) => {
  const kept = usePositions()
  const uris = episode.handles?.filter(h => h.relation === 'SAME_AS').map(h => h.node.uri) ?? []
  const share = playedShare(newestPosition(uris, kept), episode.runtime)
  return share !== undefined && share < WATCHED_AT ? <WatchProgress share={share}/> : null
}
