import { settings } from '../settings-store'

export const AUTOMATIC_COMPLETION_KEY = 'stub.player.automatic-completion'

export const automaticCompletion = {
  read: () => settings.getItem(AUTOMATIC_COMPLETION_KEY) !== 'off',
  watch: (listener: () => void) => settings.watch(AUTOMATIC_COMPLETION_KEY, listener),
  set: (on: boolean) => {
    try {
      if (on) settings.removeItem(AUTOMATIC_COMPLETION_KEY)
      else settings.setItem(AUTOMATIC_COMPLETION_KEY, 'off')
    } catch {}
  },
}
