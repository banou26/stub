// Stub's own tracker: one more tracking provider, built like every other. Its list is kept on this
// device, and follows the viewer's FKN account while one is signed in and its list can be opened here
// (tracking/account-link.ts). It answers only about itself, like every provider, and is written to only
// when the viewer names it.

import type { ImportedActivity } from '../../tracking/import-history'
import type { Journal } from '../../tracking/journal'

import { available } from '@fkn/lib/opfs'

import { saidError } from '../../i18n/said'
import { accountLink, journalStoreOver, type AccountLink, type TrackerDisk } from '../../tracking/account-link'
import { onTrackerAccountChange, trackerCloud } from '../../tracking/fkn-cloud-live'
import { openJournal } from '../../tracking/journal'
import { offlineList } from './offline-list'
import { opfsTrackerDisk } from './opfs-store'
import { STORAGE_UNAVAILABLE } from './storage-resolvers'
import { STUB_TRACKER_ID, stubTracker, stubTrackerResolvers } from './tracker-resolvers'

export const origin = STUB_TRACKER_ID
export const name = stubTracker.name
export const originUrl = 'https://anime.fkn.app'
export const icon = stubTracker.icon
export const color = stubTracker.color
export const isApiOnly = true
export const scoreScale = stubTracker.scoreScale
export const media = ['VIDEO', 'BOOK'] as const

const HISTORY_CHANNEL = 'stub:tracking-history'
const deps = { now: Date.now, uuid: () => crypto.randomUUID() }

let clearPage: (() => Promise<void>) | undefined
export const watchOfflineOwner = (clear: () => Promise<void>) => { clearPage = clear }
const clearBrowse = () => { void clearPage?.().catch(() => {}) }

// one link step at a time across every tab of the origin, or two tabs could start two devices at once
const linkLock = <T>(work: () => Promise<T>): Promise<T> =>
  typeof navigator !== 'undefined' && navigator.locks
    ? navigator.locks.request('stub:tracker-link', work)
    : work()

let opened: Promise<{ disk: TrackerDisk, journal: Journal, link: AccountLink }> | undefined

// Without the device file we cannot establish which journal belongs to this account.
// Check again on a later visit. A real failure reading an accessible disk must still surface.
const tryOpen = async () => {
  if (!opened && !await available()) return
  return opened ??= (async () => {
    const disk = opfsTrackerDisk()
    const journal = await openJournal(journalStoreOver(disk), deps)
    return { disk, journal, link: accountLink({ disk, journal, cloud: trackerCloud, onAccountChange: onTrackerAccountChange, clearBrowse, lock: linkLock, ...deps }) }
  })().catch(error => { opened = undefined; throw error })
}

const open = async () => {
  const current = await tryOpen()
  if (!current) throw saidError(STORAGE_UNAVAILABLE)
  return current
}

/** The link between this device's list and the FKN account, which the page drives (worker/yoga.ts). */
export const stubTrackerLink = async () => (await tryOpen())?.link

export const resolvers = stubTrackerResolvers(
  () => open().then(({ journal }) => journal),
  // read from the disk at each answer, which is where a sign out or an account switch lands first
  () => open().then(({ disk }) => disk.session()).then(session => session.scope)
)

/** The current list's device changes on sign-in and sign-out. A pending import or clear belongs to that list only. */
export const trackingDevice = async (options?: { accountOnly?: boolean, deviceOnly?: boolean }) => {
  const { journal, link, disk } = await open()
  if (!options?.deviceOnly) await link.check()
  await journal.reload()
  const { id, scope } = await disk.session()
  const { signedIn, where, error, locked } = link.status()
  if (locked) throw new Error('Tracker locked')
  if (id !== journal.device || scope !== where) throw new Error('Tracker changed')
  if (options?.accountOnly && (!signedIn || where !== 'account' || error)) throw new Error('No verified account')
  if (options?.deviceOnly && (signedIn || where !== 'device' || error)) throw new Error('Not a device list')
  return id
}

/** Clear dated history without sending changes to any external tracker. */
export const clearTrackingHistory = async (device: string) => {
  await (await open()).journal.clearHistory(device)
  if (typeof BroadcastChannel === 'function') {
    const channel = new BroadcastChannel(HISTORY_CHANNEL)
    channel.postMessage(null)
    channel.close()
  }
}

/** Save a viewer-requested read of third-party activity into the local Stub journal. */
export const importTrackingHistory = async (device: string, records: ImportedActivity[]) =>
  (await open()).journal.importHistory(device, records)

/** Only code in this worker can select journal fields. The cross-tab signal carries no data. */
export const openTrackingView = async (invalidate: () => Promise<void>) => {
  const [{ journal, disk, link }, { rewindSession }] = await Promise.all([open(), import('../../tracking/rewind-session')])
  const view = rewindSession({ journal, disk, link, cloud: trackerCloud }, () => { void invalidate().catch(() => {}) })
  const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel(HISTORY_CHANNEL) : undefined
  if (channel) channel.onmessage = view.changed
  const stop = await onTrackerAccountChange(view.changed).catch(() => undefined)
  return {
    // Serialize with normal tracking checks to avoid reading a session mid-switch.
    read: (year?: number) => linkLock(() => view.read(year)),
    snapshot: <T>(select: (journal: Journal) => T) => linkLock(() => view.snapshot(select)),
    current: view.current,
    close: () => { view.close(); channel?.close(); stop?.() },
  }
}

export const openRewind = async (invalidate: () => Promise<void>) => {
  const { read, current, close } = await openTrackingView(invalidate)
  return { read, current, close }
}

export const openOfflineList = async (change: () => Promise<void>) => offlineList(await open(), change)
