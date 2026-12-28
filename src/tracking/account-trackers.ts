import type { CloudAvailability, SealedRead } from '@fkn/lib/cloud/fs'

/** Calendar can read a whole list from these trackers. Crunchyroll answers one title at a time. */
export const CALENDAR_TRACKERS = ['anilist', 'mal', 'simkl', 'trakt'] as const
export type CalendarTracker = typeof CALENDAR_TRACKERS[number]
export const ACCOUNT_TRACKERS = [...CALENDAR_TRACKERS, 'cr'] as const
export type AccountTracker = typeof ACCOUNT_TRACKERS[number]
export type TrackerLogin = { signal: AbortSignal, save: () => Promise<boolean> }
export const isAccountTracker = (site: unknown): site is AccountTracker => ACCOUNT_TRACKERS.some(id => site === id)
export const statusSite = (site: AccountTracker | 'tapas') => site === 'cr' ? 'crunchyroll' : site
export const TRACKER_NAMES: Record<CalendarTracker | 'stub', string> = {
  anilist: 'AniList', mal: 'MyAnimeList', simkl: 'Simkl', trakt: 'Trakt', stub: 'Stub',
}

export const isCalendarTracker = (site: unknown): site is CalendarTracker => CALENDAR_TRACKERS.some(id => site === id)

// An installed Calendar widget rejects its whole file on an unfamiliar tracker name.
// Keep playback links separate so signing in to Crunchyroll never hides existing lists.
type LinkFile = { path: string, trackers: readonly AccountTracker[] }
const calendar: LinkFile = { path: 'tracking/linked-sites-v1.json', trackers: CALENDAR_TRACKERS }
const players: LinkFile = { path: 'tracking/linked-players-v1.json', trackers: ['cr'] }

/** All operations must come from the same FKN realm so account changes invalidate pending work. */
export type TrackerLinkStorage = {
  onChange: (listener: (change: { switched: boolean }) => void) => Promise<() => void>
  availability: () => Promise<CloudAvailability>
  encryption: () => Promise<{ unlocked: boolean }>
  readFileSealed: (path: string) => Promise<SealedRead>
  write: (path: string, value: string, ifUpdatedAt: string | null) => Promise<unknown>
}

const code = (error: unknown) => (error as { code?: string } | null)?.code

const read = async (store: TrackerLinkStorage, { path, trackers }: LinkFile) => {
  try {
    const { data, sealedAt, updatedAt } = await store.readFileSealed(path)
    if (!sealedAt || !updatedAt || data.byteLength > 512) throw Error('Invalid tracker file')
    const sites: unknown = JSON.parse(new TextDecoder().decode(data))
    if (!Array.isArray(sites) || !sites.every(site => trackers.includes(site))) throw Error('Unknown tracker')
    return { sites: new Set<AccountTracker>(sites), stamp: updatedAt }
  } catch (error) {
    if (code(error) === 'FKN_STORAGE_NOT_FOUND') return { sites: new Set<AccountTracker>(), stamp: null }
    throw error
  }
}

/**
 * The account's tracker names are memory-only on this device. They let Stub ask for the
 * live list, never stand in for a site's answer about the viewer or permission to write.
 */
export const accountTrackers = (
  store: TrackerLinkStorage, reload: (site: AccountTracker) => void,
  { include = 'calendar', timeout = 8_000 }: { include?: 'calendar' | 'players' | 'both', timeout?: number } = {},
) => {
  const files = include === 'both' ? [calendar, players] : [include === 'players' ? players : calendar]
  const active = new Map<AccountTracker, AbortController>()
  const attempts = new Map<AccountTracker, AbortController>()
  const signedOutHere = new Set<AccountTracker>()
  const unsaved = new Set<AccountTracker>()
  let account = new AbortController()
  let pending = Promise.resolve()
  let queued: Promise<boolean> | undefined
  let closed = false
  let ready = false
  const listeners = new Set<() => void>()
  const notifyChoices = () => {
    const previous = [...listeners]
    for (const listener of previous) if (listeners.has(listener)) listener()
  }

  const replace = (site: AccountTracker, connected: boolean) => {
    const previous = active.get(site)
    if (connected) active.set(site, new AbortController())
    else active.delete(site)
    previous?.abort()
    reload(site)
  }
  const show = (sites: ReadonlySet<AccountTracker>, trackers: readonly AccountTracker[] = ACCOUNT_TRACKERS) => {
    for (const site of trackers) {
      const connected = sites.has(site) && !signedOutHere.has(site)
      if (connected !== active.has(site)) replace(site, connected)
    }
  }
  const reset = (reason?: 'switch') => {
    account.abort()
    attempts.clear()
    signedOutHere.clear()
    unsaved.clear()
    const wasReady = ready
    ready = false
    account = new AbortController()
    pending = Promise.resolve()
    queued = undefined
    show(new Set())
    // The new account's check disables sign-in and notifies listeners in
    // this same task. Do not offer a local sign-in between accounts.
    if (wasReady && reason !== 'switch') notifyChoices()
  }

  const listening = store.onChange(({ switched }) => {
    if (closed) return
    if (switched) reset('switch')
    void check()
  }).catch(() => undefined)

  const syncFile = async (file: LinkFile, signal: AbortSignal) => {
    // Keep a simultaneous edit to another tracker. Never replace a file we could not read.
    for (let attempt = 0; attempt < 3; attempt++) {
      signal.throwIfAborted()
      const { sites, stamp } = await read(store, file)
      signal.throwIfAborted()
      const size = sites.size
      for (const site of unsaved) if (file.trackers.includes(site)) sites.add(site)
      if (sites.size > size) {
        try {
          await store.write(file.path, JSON.stringify([...sites]), stamp)
        } catch (error) {
          if (code(error) === 'FKN_STORAGE_CONFLICT') continue
          throw error
        }
        signal.throwIfAborted()
      }
      for (const site of sites) unsaved.delete(site)
      show(sites, file.trackers)
      return true
    }
    return false
  }

  const update = (scope: AbortSignal, saving?: AccountTracker) => {
    const run = async (): Promise<boolean> => {
      if (queued === result) queued = undefined
      if (closed || scope.aborted) return false
      const timer = new AbortController()
      const signal = AbortSignal.any([scope, timer.signal])
      const deadline = setTimeout(() => timer.abort(), timeout)
      const sync = async () => {
        if (!await listening) return false
        signal.throwIfAborted()
        const state = await store.availability()
        signal.throwIfAborted()
        // An unavailable broker cannot tell whether the viewer signed out. Keep pending work
        // in this account's scope until a definite answer, lock or switch retires it.
        if (state === 'unknown') return false
        if (state === 'disconnected' || !(await store.encryption()).unlocked) {
          signal.throwIfAborted()
          reset()
          return false
        }
        const selected = saving ? files.filter(file => file.trackers.includes(saving)) : files
        // When loading both, the result drives Calendar refresh. A player file
        // can restore its own links but cannot authorize or stop that refresh.
        const results = await Promise.all(selected.map(file => syncFile(file, signal).catch(error => {
          if (code(error) === 'FKN_ACCOUNT_CHANGED' || code(error) === 'FKN_E2E_LOCKED') throw error
          return false
        })))
        signal.throwIfAborted()
        if (results.some(Boolean)) ready = true
        return results[0] ?? false
      }
      try {
        const cancelled = new Promise<false>(resolve => signal.addEventListener('abort', () => resolve(false), { once: true }))
        return await Promise.race([sync(), cancelled])
      } catch (error) {
        if (!scope.aborted && ['FKN_ACCOUNT_CHANGED', 'FKN_E2E_LOCKED'].includes(code(error) ?? '')) reset()
        return false
      } finally {
        clearTimeout(deadline)
        timer.abort()
      }
    }
    const result = pending.then(run)
    pending = result.then(() => {})
    return result
  }

  let opening: Promise<boolean> | undefined
  const setOpening = (next: Promise<boolean> | undefined) => {
    const changed = Boolean(opening) !== Boolean(next)
    opening = next
    if (changed) notifyChoices()
  }
  // Coalesce simultaneous focus and visibility events into one follow-up read.
  // Only an unresolved account choice should hold the sign-in buttons.
  const check = () => {
    if (queued) return queued
    const current = update(account.signal)
    queued = current
    if (!ready) {
      setOpening(current)
      void current.then(() => { if (opening === current) setOpening(undefined) })
    }
    return current
  }
  return {
    /** Refresh at startup, on focus and when back online, using the same cadence as Stub settings. */
    check,
    /** Retire a previous viewer immediately. A new connection still requires the account file. */
    recheck: (site: AccountTracker) => {
      signedOutHere.delete(site)
      if (active.has(site)) replace(site, true)
      return check()
    },
    /** Only start a new account sign-in after the current account's storage has been checked. */
    ready: () => ready,
    /** An action during startup belongs to this account, even before its list of sites arrives. */
    get signal() { return account.signal },
    /** A switch retires the first check. Wait for the replacement before choosing a sign-in window. */
    settled: async () => {
      // A listener called by reset can run just before onChange queues the next check.
      await Promise.resolve()
      let checked: Promise<void>
      do {
        checked = pending
        await checked
      } while (!ready && checked !== pending)
    },
    choosing: () => !!opening,
    watchChoice: (listener: () => void) => {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    /** A local sign-out keeps the next sign-in on the same FKN jar, without restoring its list. */
    usesAccount: (site: AccountTracker) => ready && (active.has(site) || signedOutHere.has(site)),
    /** The lifetime of this account's connection. Local connections are separate. */
    scope: (site: string) => isAccountTracker(site) ? active.get(site)?.signal : undefined,
    /** Capture before opening a sign-in window. A newer attempt or disconnect replaces it. */
    begin: (site: AccountTracker): TrackerLogin => {
      attempts.get(site)?.abort()
      const attempt = new AbortController()
      attempts.set(site, attempt)
      const signal = AbortSignal.any([account.signal, attempt.signal])
      const save = async () => {
        if (closed || signal.aborted) return false
        signedOutHere.delete(site)
        unsaved.add(site)
        // A different viewer can sign in while the tracker name stays the same.
        // Retire the old frame before the first storage call, even if saving has to wait.
        if (ready) replace(site, true)
        return update(signal, site)
      }
      return { signal, save }
    },
    /** FKN signs out on this device. Other devices still need the name to open their own frames. */
    disconnect: (site: AccountTracker) => {
      attempts.get(site)?.abort()
      attempts.delete(site)
      unsaved.delete(site)
      signedOutHere.add(site)
      replace(site, false)
    },
    close: () => {
      closed = true
      listeners.clear()
      reset()
      void listening.then(stop => stop?.())
    },
  }
}
