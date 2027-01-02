import { useSyncExternalStore } from 'preact/compat'

import { toggleSetting } from '../settings-store'

export const SHOW_ADULT_TITLES_KEY = 'stub.catalogue.show-adult'
export const showAdultTitles = toggleSetting(SHOW_ADULT_TITLES_KEY)

const all = () => true
const unmarked = (media: { isAdult?: boolean | null }) => media.isAdult !== true

// A catalogue can omit its rating. Keep unrated titles, and never change a source's own limits.
export const useCatalogueFilter = () => useSyncExternalStore(showAdultTitles.watch, showAdultTitles.read) ? all : unmarked
