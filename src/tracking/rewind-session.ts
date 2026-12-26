import { joinedPath, type AccountLink, type TrackerCloud, type TrackerDisk } from './account-link'
import type { Journal } from './journal'
import { rewindYear, type RewindYear } from './rewind'

type Snapshot<T> = { state: 'ready', data: T, revision: number }
  | { state: 'locked' | 'unavailable' | 'stale' }
export type YearAnswer = Snapshot<RewindYear>

type Reader = {
  journal: Journal
  disk: Pick<TrackerDisk, 'session'>
  link: Pick<AccountLink, 'status' | 'onStatus'>
  cloud: Pick<TrackerCloud, 'list' | 'unlocked'>
}

/**
 * One read-only view of the merged journal. A clear or an account change
 * invalidates both the displayed year and any reply already crossing the port.
 * Account storage is only queried for ownership, never to import activity.
 */
export function rewindSession({ journal, disk, link, cloud }: Reader, invalidate: () => void) {
  let revision = 0
  let closed = false
  const changed = () => {
    revision++
    if (!closed) invalidate()
  }
  const off = [journal.onChange(changed), link.onStatus(changed)]
  const current = (value: number) => !closed && revision === value

  const snapshot = async <T>(select: (journal: Journal) => T): Promise<Snapshot<T>> => {
    if (closed) return { state: 'stale' }
    await journal.reload()
    const start = revision
    const session = await disk.session()
    const status = link.status()
    if (!current(start)) return { state: 'stale' }
    if (status.locked) return { state: 'locked' }
    if (session.id !== journal.device || status.where !== session.scope || status.error) return { state: 'unavailable' }
    if (session.scope === 'account') {
      // A display name is not an account identifier. Verify the same marker
      // the tracker uses to recognize a device joined to this account.
      if (status.signedIn !== true) return { state: 'unavailable' }
      const [listing, unlocked] = await Promise.all([cloud.list(), cloud.unlocked()])
      if (!current(start)) return { state: 'stale' }
      if (!unlocked || 'locked' in listing) return { state: 'locked' }
      if (!('ok' in listing) || !listing.ok.some(row => row.path === joinedPath(session.id))) return { state: 'unavailable' }
    } else if (status.signedIn === true) return { state: 'unavailable' }
    if (!current(start)) return { state: 'stale' }
    return { state: 'ready', revision: start, data: select(journal) }
  }

  return {
    read: (year?: number) => snapshot(source => rewindYear(source.listEntries(), source.history(), year)),
    snapshot, current, changed,
    close() {
      if (closed) return
      closed = true
      for (const stop of off) stop()
    },
  }
}
