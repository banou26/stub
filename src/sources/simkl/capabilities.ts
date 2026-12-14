import type { Tracker } from '../../generated/schema/types.generated'

// Simkl has one entry per anime run, one per film, and one per entire TV series.
export const simklCapabilities = (film: boolean, wholeShow: boolean): Pick<Tracker, 'statuses' | 'canWriteProgress'> => ({
  statuses: film ? ['PLANNING', 'COMPLETED', 'DROPPED'] : ['WATCHING', 'PLANNING', 'COMPLETED', 'PAUSED', 'DROPPED'],
  canWriteProgress: !wholeShow,
})
