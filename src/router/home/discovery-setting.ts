import { settings } from '../../settings-store'

/** The Home row is opt-in. Which tab is open is deliberately never a saved preference. */
export const HOME_DISCOVERY_KEY = 'stub.home.discovery'

export const readHomeDiscovery = () => settings.getItem(HOME_DISCOVERY_KEY) === 'on'

export const setHomeDiscovery = (on: boolean) => {
  try {
    if (on) settings.setItem(HOME_DISCOVERY_KEY, 'on')
    else settings.removeItem(HOME_DISCOVERY_KEY)
  } catch {}
}

export const watchHomeDiscovery = (listener: () => void) => settings.watch(HOME_DISCOVERY_KEY, listener)
