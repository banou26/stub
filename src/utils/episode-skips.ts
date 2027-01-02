import { toggleSetting } from '../settings-store'

export const SKIP_FILLER_KEY = 'stub.player.skip-filler'
export const AUTO_SKIP_KEY = 'stub.player.auto-skip'
export const skipFiller = toggleSetting(SKIP_FILLER_KEY)
export const autoSkipSegments = toggleSetting(AUTO_SKIP_KEY)
