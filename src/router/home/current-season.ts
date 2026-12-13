import { MediaSort } from '../../generated/graphql'
import { mediaSeasonNow } from '../../sources/season'
import { seasonValue } from '../search/params'

// Read at module load rather than per render: a tab open across a quarter boundary would relabel the link under the
// user, and the listing itself does not move either.
const now = mediaSeasonNow()

/** The season the clock was in when the page loaded, as the search page's filters name it. */
export const CURRENT_SEASON = { season: seasonValue(now.season)!, year: now.year }

/**
 * Home's Current season listing: that season, its most followed works first. The release calendar asks the same
 * input, so the two ask the sources the same question.
 */
export const CURRENT_SEASON_INPUT = { season: CURRENT_SEASON.season, seasonYear: CURRENT_SEASON.year, sorts: [MediaSort.PopularityDesc] }
