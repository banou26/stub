import { extractAggregatedUriOrigin } from '../../utils/uri'
import { CRUNCHYROLL_TRACKER_ID } from './session'

export type Season = { id: string, seriesId: string, seasonId: string }

/**
 * The `cr` id of the season the media plays on Crunchyroll, the one the Crunchyroll source answers
 * about. A show-level id names no season, and each season counts its own episodes.
 */
export const seasonOf = (uri: string): Season | undefined => {
  const id = extractAggregatedUriOrigin(uri, CRUNCHYROLL_TRACKER_ID)?.id
  const [seriesId, seasonId] = id?.split('-') ?? []
  return id && seriesId && seasonId ? { id, seriesId, seasonId } : undefined
}
