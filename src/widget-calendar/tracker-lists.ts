import { useSubscription } from 'urql'

import { VIEWER_LISTS } from '../components/viewer-lists-query'

/**
 * Each tracker's list as the viewer's lists answer it, which says where the viewer stands on that tracker: the one place
 * the widget reads a tracker's state, icon and account. The same subscription the calendar reads its rows from, so
 * opening the Trackers page asks the trackers nothing more.
 */
export const useTrackerLists = () => useSubscription({ query: VIEWER_LISTS })[0].data?.viewerLists?.lists
