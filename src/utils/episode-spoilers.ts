import { toggleSetting } from '../settings-store'

export const HIDE_EPISODE_SPOILERS_KEY = 'stub.episodes.hide-spoilers'

export const hideEpisodeSpoilers = toggleSetting(HIDE_EPISODE_SPOILERS_KEY)
