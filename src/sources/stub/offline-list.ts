import type { ListStatus, MediaType, ViewerListsSubscription } from '../../generated/graphql'
import type { AccountLink, TrackerDisk } from '../../tracking/account-link'
import type { Journal } from '../../tracking/journal'

import { joinLists, ownList } from '../../tracking/lists'
import { listItemsOf, stubTracker } from './tracker-resolvers'

type Row = NonNullable<ViewerListsSubscription['viewerLists']>['rows'][number]
export type OfflineRow = Row & { book: boolean }

type Reader = {
  disk: Pick<TrackerDisk, 'session'>
  journal: Journal
  link: Pick<AccountLink, 'canBrowseOffline' | 'onStatus'>
}

export function offlineList({ disk, journal, link }: Reader, change: () => Promise<void>) {
  let closed = false
  const device = journal.device
  const refresh = () => { if (!closed) void change().catch(() => {}) }
  const off = [journal.onChange(refresh), link.onStatus(refresh)]

  // Keep the normal grouping, but send no tracker answers, account labels or write targets.
  const rows = (medium: 'BOOK' | 'VIDEO'): OfflineRow[] => {
    const { lists } = ownList(stubTracker, 'LISTED', listItemsOf(journal, medium), medium).viewerLists
    return joinLists(lists, undefined, medium).map(({ _id, uri, summary, episodeCount, countryOfOrigin, volumeCount, type }) => ({
      _id: String(_id), uri: String(uri), episodeCount, countryOfOrigin, volumeCount,
      book: medium === 'BOOK', type: type as MediaType | null,
      answers: [], disagreements: [],
      summary: {
        _id: String(summary._id), title: summary.title, cover: summary.cover, status: summary.status as ListStatus | null,
        progress: summary.progress, progressVolumes: summary.progressVolumes, score: summary.score, updatedAt: summary.updatedAt,
      },
    }))
  }
  return {
    read: async (books: boolean) => {
      await journal.reload()
      const session = await disk.session()
      if (closed || device !== session.id || !link.canBrowseOffline(session)) return null
      return books ? [...rows('VIDEO'), ...rows('BOOK')] : rows('VIDEO')
    },
    close: () => {
      closed = true
      for (const stop of off) stop()
    },
  }
}
