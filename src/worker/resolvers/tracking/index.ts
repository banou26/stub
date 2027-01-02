// @ts-expect-error
import _schema from './schema.gql?raw'
import { automaticImport } from '../../../tracking/automatic-import'
import { trackerListScope } from '../../site-sessions'
import { askable } from '../../disabled-origins'
import { trackerOf, trackers } from '../../trackers'
import { trackingResolvers } from '../../../tracking/app-resolvers'
import { loadCatalog } from '../../../sources/offline/catalog'
import { stubStorageResolvers } from '../../../sources/stub/storage-resolvers'
import { stubTrackerLink } from '../../../sources/stub/tracker'

export const schema = _schema as string

const copies = automaticImport(async () => (await stubTrackerLink())?.prepareListImport(), loadCatalog, trackerListScope)
const tracking = trackingResolvers(trackers, trackerOf, loadCatalog, copies)

export const importTrackerList = async (origin: string, signal: AbortSignal) => {
  const tracker = askable(trackers).find(entry => entry.extractor.origin === origin)
  if (tracker) await copies.connected(tracker, signal)
}

// the stub tracker's own storage, which no other provider has: asked of it directly, not through the fan-out
const stubStorage = stubStorageResolvers(stubTrackerLink)

export const resolvers = {
  ...tracking,
  Mutation: { ...tracking.Mutation, ...stubStorage.Mutation },
  Subscription: { ...tracking.Subscription, ...stubStorage.Subscription },
}
