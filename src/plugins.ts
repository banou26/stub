import type { InstalledPackage, InstallOptions } from '@fkn/lib/packages'
import type { RegisteredSource } from './worker/plugin-sources'

import { packages } from '@fkn/lib'

import { closeRemoteSettings, configureRemoteSource, openRemoteSettings, registerRemoteSource, remoteAccount, unregisterRemoteSource } from './worker'
import { pluginAccounts } from './plugin-accounts'
import { STUB_SOURCE_PROTOCOL, type PluginSettingField } from './plugin-api'
import { ACCOUNT_PLUGINS_KEY, editedValues, ENABLED_PLUGINS_KEY, loadDevice, loadEnabled, loadPluginValues, savePluginValues, saveTabValues, type PluginEdits } from './plugin-list'
import { sourceListSync } from './plugin-sync'
import { onTrackerAccountChange, trackerCloud, unlockTracker } from './tracking/fkn-cloud-live'
import { comparablePluginUri } from './utils/plugin-links'

const RECONNECT_DELAY_MS = 3_000

export type PluginStatus = {
  uri: string
  state: 'connecting' | 'connected' | 'error'
  /** while connecting, that the source already connected or failed in this page and this is its retry */
  retry?: true
  /** every source the package registered, and what playing its releases needs; one package may ship a family of them */
  sources?: (Pick<RegisteredSource, 'origin' | 'name'> & Partial<RegisteredSource>)[]
  /** sources the package declared that could not be registered; the rest still serve */
  rejected?: { origin: string, reason: string }[]
  /** what the package asks the viewer for, known once it connected */
  settings?: PluginSettingField[]
  /** The package can present its own panel on the existing source connection. */
  hasSettingsPanel?: true
  /** FKN holds it for this tab alone, and no list stub keeps names it: see `makeTemporary` */
  temporary?: true
}

const statuses = new Map<string, PluginStatus>()
const listeners = new Set<() => void>()

const notify = () => listeners.forEach(listener => { try { listener() } catch {} })

export const onPluginsChange = (listener: () => void): (() => void) => {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

// the sources FKN holds for this tab alone, which no list stub keeps names: this tab's address carries them
const temporary = new Set<string>()

const shown = () => [...new Set([...loadEnabled(), ...temporary])]

export const pluginStatuses = (): PluginStatus[] => shown().map(uri => {
  const status = statuses.get(uri) ?? { uri, state: 'connecting' }
  return temporary.has(uri) ? { ...status, temporary: true } : status
})

export const enabledPluginUris = (): string[] => shown()

/** The packages FKN holds installed for this app, whichever of its sites installed them, and those it holds for this tab alone. */
export const installedPlugins = async (): Promise<Pick<InstalledPackage, 'uri' | 'temporary'>[]> => packages.list()

let temporaryInstalls = false

/** Whether FKN can hold a source for one tab alone. Asked before a link adds one, so a sign out knows without asking. */
export const supportsTemporary = async (): Promise<boolean> => {
  temporaryInstalls = await packages.supportsTemporary().catch(() => false)
  return temporaryInstalls
}

// FKN's list never settles when no broker answers, and a website's first one may wait 3 s on FKN's own api
const LIST_WAIT_MS = 5_000

// FKN keeps one install record for every site of this app, so a source removed on another site fails to
// connect here. Only FKN's list answering without it says so; a failure, or no answer, says nothing.
const unheld = async (uri: string): Promise<boolean> => {
  const held = await Promise.race([
    installedPlugins(),
    new Promise<undefined>(resolve => setTimeout(resolve, LIST_WAIT_MS)),
  ]).catch(() => undefined)
  return held !== undefined && !held.some(installed => comparablePluginUri(installed.uri) === comparablePluginUri(uri))
}

const setStatus = (uri: string, status: Omit<PluginStatus, 'uri'>) => {
  const row = { uri, ...status }
  statuses.set(uri, row)
  notify()
  return row
}

const CONNECT_TIMEOUT_MS = 45_000

const withDeadline = <T>(promise: Promise<T>, message: string): Promise<T> =>
  Promise.race([
    promise,
    new Promise<never>((_, reject) => setTimeout(() => reject(new Error(message)), CONNECT_TIMEOUT_MS)),
  ])

// A saved source is already connecting when the initial URL is read. Only a
// trusted fresh link can authorize a repair, and only for that exact attempt.
// A retry, later frame closure or deliberate removal cannot reuse this grant.
const linkedStarts = new WeakMap<PluginStatus, () => boolean>()

/** Remember a source explicitly named on arrival without delaying healthy connections. */
export const repairLinkedSource = (uri: string) => {
  const status = statuses.get(uri)
  if (status?.state === 'connecting' && !status.retry && !temporary.has(uri)) linkedStarts.set(status, sourceList.currentAccount())
}

const connected = new Set<string>()
// the connection each source is on, so the close of one it has left tears nothing down
const live = new Map<string, Promise<void>>()
// what each source registered in this page last took, as JSON
const handed = new Map<string, string>()
const retryTimers = new Map<string, ReturnType<typeof setTimeout>>()
const RECONNECT_MAX_MS = 30_000

const scheduleReconnect = (uri: string, attempt: number) => {
  if (!shown().includes(uri) || connected.has(uri) || retryTimers.has(uri)) return
  // keep a recorded failure on screen while the retry is pending
  if (statuses.get(uri)?.state !== 'error') setStatus(uri, { state: 'connecting', retry: true })
  const delay = Math.min(RECONNECT_DELAY_MS * attempt, RECONNECT_MAX_MS)
  const timer = setTimeout(() => {
    retryTimers.delete(uri)
    connectPlugin(uri, attempt + 1).catch(() => {})
  }, delay)
  retryTimers.set(uri, timer)
}

const connectPlugin = async (uri: string, attempt = 1): Promise<void> => {
  if (connected.has(uri)) return
  connected.add(uri)
  const opening = setStatus(uri, attempt > 1 ? { state: 'connecting', retry: true } : { state: 'connecting' })
  try {
    // `connected` is claimed before the attempt succeeds, so an attempt that never settles holds the slot forever
    const { port, closed } = await withDeadline<{ port: MessagePort, closed: Promise<void> }>(
      packages.connect(uri, { protocol: STUB_SOURCE_PROTOCOL, raw: true }),
      `connecting to '${uri}' timed out`,
    )
    if (statuses.get(uri) !== opening) { port.close(); return }
    // wire teardown BEFORE the worker handshake: a frame death mid-registration must still recover
    live.set(uri, closed)
    void closed.then(async () => {
      if (live.get(uri) !== closed) return
      const registered = statuses.get(uri)?.state === 'connected'
      const sameAccount = sourceList.currentAccount()
      // Closing a frame can also mean reload or a crash. Only remove a previously working
      // source when the broker confirms its install disappeared in the same account.
      const gone = registered && !temporary.has(uri) && await unheld(uri)
      if (live.get(uri) !== closed) return
      if (gone && sameAccount() && shown().includes(uri)) {
        void sourceList.remove(uri)
        disconnect(uri)
        notify()
        return
      }
      live.delete(uri)
      connected.delete(uri)
      void unregisterRemoteSource(uri)
      scheduleReconnect(uri, 1)
    })
    const values = loadPluginValues(uri)
    const result = await withDeadline(Promise.race([
      registerRemoteSource(port, uri, values),
      closed.then(() => ({ error: 'the plugin closed while connecting' as string })),
    ]), `'${uri}' did not finish connecting`)
    if ('error' in result) throw new Error(result.error)
    if (statuses.get(uri) !== opening) return
    setStatus(uri, {
      state: 'connected', sources: result.ok.sources, rejected: result.ok.rejected, settings: result.ok.settings,
      ...result.ok.hasSettingsPanel === true ? { hasSettingsPanel: true as const } : {},
    })
    // the worker can only hand values over from here, so what the account sent while it registered goes now
    handed.set(uri, JSON.stringify(values))
    followValues()
  } catch (error) {
    // Keep the connection slot while the broker confirms absence. A saved
    // address can outlive the installation in a different storage partition.
    const missing = await unheld(uri)
    if (statuses.get(uri) !== opening) throw error
    const sameAccount = linkedStarts.get(opening)
    if (missing && sameAccount?.() && (error as { code?: string } | null)?.code === 'not-installed' && shown().includes(uri)) {
      // Use the saved address, never a different version supplied by the link.
      const installing = packages.install(uri, { noConfirm: true }).then(record => {
        // Remove can finish before this install. Release its late result only
        // while the same account still has the source removed.
        if (record && sameAccount() && !shown().includes(uri)) void packages.uninstall(record.uri).catch(() => {})
        return record
      })
      const restored = await withDeadline(installing, 'Source install timed out').catch(() => null)
      if (statuses.get(uri) !== opening) return
      if (sameAccount() && shown().includes(uri)) {
        connected.delete(uri)
        if (restored && !restored.temporary && comparablePluginUri(restored.uri) === comparablePluginUri(uri)) {
          return connectPlugin(uri, attempt + 1)
        }
        // Keep the source's settings if the install failed. Only an explicit
        // Retry should start another installation from this page.
        setStatus(uri, { state: 'error' })
        throw error
      }
    }
    console.warn(`Plugin '${uri}' failed to connect:`, error)
    if (missing) {
      dropTemporary(uri)
      await sourceList.forget(uri)
    }
    if (!shown().includes(uri)) {
      disconnect(uri)
      notify()
      throw error
    }
    connected.delete(uri)
    setStatus(uri, { state: 'error' })
    // registration errors leave the frame alive, so `closed` never fires: the reconnect comes from here
    scheduleReconnect(uri, attempt + 1)
    throw error
  }
}

// another site saved them, or they came with the account: a source already connected takes them now
const followValues = () => {
  let moved = false
  for (const [uri, text] of handed) {
    const values = loadPluginValues(uri)
    if (JSON.stringify(values) === text) continue
    handed.set(uri, JSON.stringify(values))
    configureRemoteSource(uri, values).catch(() => {})
    moved = true
  }
  if (moved) notify()
}

// what a link installed on this device in this page
const fromLinks = new Set<string>()

/** Keeps `uri` through a sign out while it stays on the list in this page: for this tab alone where FKN can, else on this device. */
export const addedByLink = (uri: string): void => { fromLinks.add(uri) }

const cancelReconnect = (uri: string) => {
  const timer = retryTimers.get(uri)
  if (timer !== undefined) { clearTimeout(timer); retryTimers.delete(uri) }
}

// no longer held for this tab alone, so what was entered for it in this tab goes
const dropTemporary = (uri: string) => {
  temporary.delete(uri)
  saveTabValues(uri, undefined)
}

// the source left this site, by any way a source leaves it, so what the viewer entered for it goes too
const disconnect = (uri: string) => {
  cancelReconnect(uri)
  connected.delete(uri)
  live.delete(uri)
  fromLinks.delete(uri)
  dropTemporary(uri)
  statuses.delete(uri)
  handed.delete(uri)
  savePluginValues(uri, {})
  void unregisterRemoteSource(uri)
}

// The list changed under this page: the account's list arrived, changed on another site, device or tab,
// or left at sign out. A source new here is installed without FKN's confirm, since the viewer approved it
// when they added it; FKN shows its own notice only when no site of this app installed it on this device.
const follow = (before: string[], after: string[]) => {
  for (const uri of before) {
    if (after.includes(uri) || temporary.has(uri)) continue
    disconnect(uri)
    packages.uninstall(uri).catch(() => {})
  }
  notify()
  for (const uri of after) {
    if (before.includes(uri)) continue
    // a list that keeps it keeps it in FKN too, which an install without `temporary` does
    dropTemporary(uri)
    packages.install(uri, { noConfirm: true })
      .then(installed => {
        if (!installed) throw new Error(`FKN did not install '${uri}'`)
        connectPlugin(uri).catch(() => {})
      })
      .catch(error => {
        console.warn(`Plugin '${uri}' could not be installed:`, error)
        setStatus(uri, { state: 'error' })
      })
  }
}

// one step at a time across every tab of the origin, or two tabs adding at once could each write the
// account's file without the other's source
const listLock = <T>(work: () => Promise<T>): Promise<T> =>
  typeof navigator !== 'undefined' && navigator.locks
    ? navigator.locks.request('stub:source-list', work)
    : work()

const sourceList = sourceListSync({
  cloud: trackerCloud,
  onAccountChange: onTrackerAccountChange,
  lock: listLock,
  onList: follow,
  onValues: followValues,
  unlock: unlockTracker,
  keep: account => {
    // A prior account's mirror may disappear while the link is opening. Keep
    // only the requested address for this tab, with no previous account values.
    const device = loadDevice()
    const arriving = account.filter(uri => {
      const opening = statuses.get(uri)
      return !device.includes(uri) && opening && linkedStarts.get(opening)?.()
    })
    const linked = account.filter(uri => fromLinks.has(uri))
    if (!temporaryInstalls) {
      for (const uri of arriving) void holdForTab(uri)
      return linked
    }
    // FKN ends at a sign out what it held for this tab while signed in, so those go back in too
    for (const uri of new Set([...arriving, ...linked, ...temporary])) void holdForTab(uri)
    return []
  },
})

/** Brings the list in line with the FKN account's: at start, and whenever the page asks again. */
export const checkSources = () => sourceList.check()

// another tab of this site changed the list, so this one follows at once and its address stops naming what left
globalThis.addEventListener?.('storage', ({ key }) => {
  if (key === ENABLED_PLUGINS_KEY || key === ACCOUNT_PLUGINS_KEY) void checkSources()
})

// install through FKN first and only persist to the enabled list once it took: FKN refuses to connect a package this app has not installed, so a mistyped address written straight to the list is retried forever
// key everything on the id FKN hands back, never the caller's string: FKN canonicalizes a version away ('npm:x@1.2.3' installs as 'npm:x')
const install = async (uri: string, options?: InstallOptions): Promise<string | null> => {
  const installed = await packages.install(uri, options)
  if (!installed) return null
  void sourceList.add(installed.uri)
  return installed.uri
}

/**
 * Installs a package and adds it to the list, resolving with its id once FKN has installed it and the
 * connection it started, which rejects when the source cannot connect; null when the viewer declines
 * FKN's confirm. Rejects only when FKN refuses the install.
 */
export const enablePlugin = async (uri: string, options?: InstallOptions): Promise<{ uri: string, connected: Promise<void> } | null> => {
  const installed = await install(uri, options)
  if (!installed) return null
  const connected = connectPlugin(installed)
  connected.catch(() => {})
  return { uri: installed, connected }
}

/** As `enablePlugin`, resolving with the id alone: the connection's state, a failure included, is the list's to show. */
export const installPlugin = async (uri: string): Promise<string | null> => (await enablePlugin(uri))?.uri ?? null

// FKN keeps a package that is installed again without `temporary`, so it goes first. An install that fails then,
// offline say, leaves it uninstalled, and it leaves this page too.
const holdForTab = async (uri: string) => {
  temporary.add(uri)
  fromLinks.delete(uri)
  cancelReconnect(uri)
  // claimed until it is back, so no retry asks FKN for a package between the uninstall and the install
  connected.add(uri)
  live.delete(uri)
  handed.delete(uri)
  void unregisterRemoteSource(uri)
  setStatus(uri, { state: 'connecting' })
  try {
    const held = (await packages.list().catch(() => [])).find(installed => installed.uri === uri)
    await packages.uninstall(uri)
    if (!await packages.install(uri, { temporary: true, noConfirm: true, version: held?.version ?? undefined })) throw new Error('declined')
  } catch (error) {
    console.warn(`Plugin '${uri}' could not be made temporary:`, error)
    disconnect(uri)
    notify()
    return
  }
  connected.delete(uri)
  // removed while it moved, which FKN heard before this install
  if (!shown().includes(uri)) {
    void packages.uninstall(uri).catch(() => {})
    return
  }
  connectPlugin(uri).catch(() => {})
}

/**
 * Keeps `uri` for this tab alone, which its address carries to stub's other sites: off this device's list and the
 * account's, so it follows neither. Resolves once FKN holds it so, the connection it starts again being the list's
 * to show. Only once `supportsTemporary` said yes, since an older FKN would uninstall it and not put it back.
 */
export const makeTemporary = async (uri: string): Promise<void> => {
  // shown throughout, or the address would drop it while FKN moves it
  temporary.add(uri)
  saveTabValues(uri, loadPluginValues(uri))
  savePluginValues(uri, {})
  void sourceList.remove(uri)
  await holdForTab(uri)
}

/** Shows `uri`, which FKN already holds for this tab alone: a reload, or another of stub's sites, whose address names it. */
export const showTemporary = (uri: string): void => {
  temporary.add(uri)
  notify()
  connectPlugin(uri).catch(() => {})
}

export const disablePlugin = async (uri: string): Promise<void> => {
  void sourceList.remove(uri)
  disconnect(uri)
  // told before the uninstall, which FKN may never answer
  notify()
  await packages.uninstall(uri).catch(() => {})
}

/** Applies what the viewer changed for a source, on the account while one is in use here, in this tab alone for one FKN holds so, and hands the source its values at once. */
export const configurePlugin = async (uri: string, edits: PluginEdits): Promise<void> => {
  if (temporary.has(uri)) saveTabValues(uri, editedValues(loadPluginValues(uri), edits))
  else void sourceList.save(uri, edits)
  const values = loadPluginValues(uri)
  handed.set(uri, JSON.stringify(values))
  notify()
  await configureRemoteSource(uri, values)
}

/**
 * Show the document already serving the worker. The viewer can close while show() is still
 * pending. Release just this element, even when its view arrives after dismissal.
 */
export const showPluginSettings = (uri: string, element: HTMLElement, finish: (failed: boolean) => void) => {
  const status = statuses.get(uri)
  if (!status?.hasSettingsPanel || status.state !== 'connected') { finish(true); return }
  const id = crypto.randomUUID()
  let done = false
  let pending = false
  let view: { hide: () => void } | undefined
  const run = async () => {
    try {
      view = await packages.show(uri, { element })
      if (done || statuses.get(uri) !== status) { view.hide(); return }
      pending = true
      const result = await openRemoteSettings(uri, id)
      pending = false
      if (done || statuses.get(uri) !== status) return
      if (result === 'changed') {
        for (const { origin, access } of status.sources ?? []) {
          if (!access || access === 'none') continue
          void remoteAccount(origin).catch(() => undefined).then(account => {
            if (statuses.get(uri) === status) pluginAccounts.record(origin, account)
          })
        }
        notify()
      }
      finish(result === 'failed')
    } catch { if (!done) finish(true) }
  }
  void run()
  return () => {
    if (done) return
    done = true
    if (pending) void closeRemoteSettings(uri, id).catch(() => {})
    view?.hide()
  }
}

// picks over npm packages tagged fkn-plugin:stub
export const addPlugins = async (): Promise<void> => {
  const picked = await packages.pick(
    { type: 'plugin', id: 'stub' },
    { multiple: true, title: 'Add stub sources' },
  )
  for (const result of picked) {
    const added = await enablePlugin(result.uri).catch(() => null)
    await added?.connected.catch(() => {})
  }
}

for (const uri of loadEnabled()) {
  connectPlugin(uri).catch(() => {})
}
