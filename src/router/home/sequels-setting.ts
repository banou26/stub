import { toggleSetting } from '../../settings-store'

/** Home asks AniList about titles from My list only after the viewer opts in. */
export const MISSED_SEQUELS_KEY = 'stub.home.missed-sequels'
export const missedSequels = toggleSetting(MISSED_SEQUELS_KEY)
