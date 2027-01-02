import { toggleSetting } from '../settings-store'

export const SKIP_FILLER_KEY = 'stub.player.skip-filler'
export const skipFiller = toggleSetting(SKIP_FILLER_KEY)
