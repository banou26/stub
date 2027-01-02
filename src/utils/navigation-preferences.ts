import { toggleSetting } from '../settings-store'

export const HISTORY_BUTTONS_KEY = 'stub.navigation.buttons'

export const historyButtons = toggleSetting(HISTORY_BUTTONS_KEY)
