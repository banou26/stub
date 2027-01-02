import { toggleSetting } from '../settings-store'

export const HISTORY_BUTTONS_KEY = 'stub.navigation.buttons'
export const GAMEPAD_KEY = 'stub.navigation.gamepad'

export const historyButtons = toggleSetting(HISTORY_BUTTONS_KEY)
export const gamepad = toggleSetting(GAMEPAD_KEY)
