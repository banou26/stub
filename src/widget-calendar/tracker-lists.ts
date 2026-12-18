import { useSubscription } from 'urql'

import { VIEWER_LISTS } from '../components/viewer-lists-query'
import { Medium } from '../generated/graphql'

/**
 * Each tracker's list as the viewer's lists answer it, which says where the viewer stands on that tracker: the one place
 * the widget reads a tracker's state, icon and account. The lists the calendar already reads, the reading lists for
 * `books` alone (booksAlone) and the watched lists otherwise, so opening the Trackers page asks the trackers nothing
 * more, but on a site that reads no books, where a calendar of books alone reads no list.
 */
export const useTrackerLists = (books: boolean) =>
  useSubscription({ query: VIEWER_LISTS, variables: books ? { medium: Medium.Book } : undefined })[0].data?.viewerLists?.lists
