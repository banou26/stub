import type { Filter } from './model'

import { settings } from '../../settings-store'
import { FILTERS } from './model'

/** The setting holding what the release calendar shows: one of FILTERS but ALL, or nothing for ALL. */
export const CALENDAR_FILTER_KEY = 'stub.calendar.filter'

/** Every release unless the viewer picked a filter, and where storage cannot be read or holds one this version does not know. */
export const readCalendarFilter = (): Filter => FILTERS.find(filter => filter === settings.getItem(CALENDAR_FILTER_KEY)) ?? 'ALL'

/** Keeps what the calendar shows and tells every watcher. */
export const setCalendarFilter = (filter: Filter) => {
  try {
    if (filter === 'ALL') settings.removeItem(CALENDAR_FILTER_KEY)
    else settings.setItem(CALENDAR_FILTER_KEY, filter)
  } catch {}
}

/** Calls `listener` whenever what the calendar shows changes, in this tab, in another one, or on the account. */
export const watchCalendarFilter = (listener: () => void): () => void => settings.watch(CALENDAR_FILTER_KEY, listener)
