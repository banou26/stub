// Stub's own tracker: one more tracking provider, built like every other. Its list is kept on this
// device, and follows the viewer's FKN account while one is signed in and its list can be opened here
// (tracking/account-link.ts). It answers only about itself, like every provider, and is written to only
// when the viewer names it.

import type { ImportedActivity } from '../../tracking/import-history'
import type { Journal } from '../../tracking/journal'

import { accountLink, journalStoreOver, type AccountLink, type TrackerDisk } from '../../tracking/account-link'
import { onTrackerAccountChange, trackerCloud } from '../../tracking/fkn-cloud-live'
import { openJournal } from '../../tracking/journal'
import { opfsTrackerDisk } from './opfs-store'
import { STUB_TRACKER_ID, stubTracker, stubTrackerResolvers } from './tracker-resolvers'

export const origin = STUB_TRACKER_ID
export const name = stubTracker.name
export const originUrl = 'https://anime.fkn.app'
export const icon = stubTracker.icon
export const color = stubTracker.color
export const isApiOnly = true
export const scoreScale = stubTracker.scoreScale
export const media = ['VIDEO', 'BOOK'] as const

const deps = { now: Date.now, uuid: () => crypto.randomUUID() }

// one link step at a time across every tab of the origin, or two tabs could start two devices at once
const linkLock = <T>(work: () => Promise<T>): Promise<T> =>
  typeof navigator !== 'undefined' && navigator.locks
    ? navigator.locks.request('stub:tracker-link', work)
    : work()

let opened: Promise<{ disk: TrackerDisk, journal: Journal, link: AccountLink }> | undefined

// Opened once per worker. A failure is not memoized, so the next question tries again.
const open = () =>
  (opened ??= (async () => {
    const disk = opfsTrackerDisk()
    const journal = await openJournal(journalStoreOver(disk), deps)
    return { disk, journal, link: accountLink({ disk, journal, cloud: trackerCloud, onAccountChange: onTrackerAccountChange, lock: linkLock, ...deps }) }
  })().catch(error => { opened = undefined; throw error }))

/** The link between this device's list and the FKN account, which the page drives (worker/yoga.ts). */
export const stubTrackerLink = () => open().then(({ link }) => link)

export const resolvers = stubTrackerResolvers(
  () => open().then(({ journal }) => journal),
  // read from the disk at each answer, which is where a sign out or an account switch lands first
  () => open().then(({ disk }) => disk.session()).then(session => session.scope)
)

/** The current list's device changes on sign-in and sign-out. A pending import or clear belongs to that list only. */
export const trackingDevice = async (options?: { accountOnly: boolean }) => {
  const { journal, link } = await open()
  await link.check()
  if (link.status().locked) throw new Error('Tracker locked')
  const { signedIn, where, error } = link.status()
  if (options?.accountOnly && (!signedIn || where !== 'account' || error)) throw new Error('No verified account')
  await journal.reload()
  return journal.device
}

/** Clear dated history without sending changes to any external tracker. */
export const clearTrackingHistory = async (device: string) => (await open()).journal.clearHistory(device)

/** Save a viewer-requested read of third-party activity into the local Stub journal. */
export const importTrackingHistory = async (device: string, records: ImportedActivity[]) =>
  (await open()).journal.importHistory(device, records)
