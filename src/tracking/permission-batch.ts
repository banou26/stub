import type { Site } from '../site'

import { cloud, permissions } from '@fkn/lib'

import { SAUCENAO_DOMAINS } from '../scene/site'
import { asksReading, site, siteAsks } from '../site'
import { primePermissionHost, primeSiteFor } from '../sources/amazon/session'
import { ANILIST_DOMAINS } from '../sources/anilist/session'
import { viewerCountry } from '../sources/country'
import { CRUNCHYROLL_DOMAINS } from '../sources/crunchyroll/session'
import { readDisabledSources } from '../sources/disabled-sources'
import { MAL_DOMAINS } from '../sources/mal/session'
import { MANGA_PLUS } from '../sources/reading/manga-plus'
import { SIMKL_DOMAINS } from '../sources/simkl/session'
import { TAPAS_DOMAINS } from '../sources/tapas/session'
import { TRAKT_DOMAINS } from '../sources/trakt/session'
import { detectBackend, type FknBackend } from '../utils/fkn-backend'

export const FIRST_PERMISSIONS_KEY = 'stub.website-prompts'

const LISTS = 'Read and update your lists'
const PLAY = 'Play episodes and films'
const READ = 'Open chapters'
const SCENE = 'Find a scene from a picture'

type Website = { id: string, hosts: string[], reason: string }
type BatchRequestItem = { category: 'evaluation', hosts: string[], reason: string }
type BatchRequester = (backend: FknBackend, requests: BatchRequestItem[]) => Promise<readonly { allow: boolean }[]>

const requestBatch: BatchRequester = (backend, requests) =>
  backend === 'cloud' ? cloud.permissions.request(requests) : permissions.request(requests)

const websites = (country: string): Website[] => [
  { id: 'anilist', hosts: ANILIST_DOMAINS, reason: LISTS },
  { id: 'mal', hosts: MAL_DOMAINS, reason: LISTS },
  { id: 'simkl', hosts: SIMKL_DOMAINS, reason: LISTS },
  { id: 'trakt', hosts: TRAKT_DOMAINS, reason: LISTS },
  { id: 'cr', hosts: CRUNCHYROLL_DOMAINS, reason: PLAY },
  { id: 'amazon', hosts: [primePermissionHost(primeSiteFor(country))], reason: PLAY },
  { id: 'mangaplus', hosts: [new URL(MANGA_PLUS).hostname], reason: READ },
  { id: 'tapas', hosts: TAPAS_DOMAINS, reason: READ },
  { id: 'saucenao', hosts: SAUCENAO_DOMAINS, reason: SCENE },
]
const known = new Set(websites('US').map(entry => entry.id))

/** The same website can have several hosts. Keep them together on the extension's sheet. */
export const firstSites = (current: Site, country: string, disabled: readonly string[]): Website[] =>
  websites(country).filter(({ id, reason }) => !disabled.includes(id) && siteAsks(id, current) && (reason !== READ || asksReading(current)))

export const currentSites = () => firstSites(site, viewerCountry(), readDisabledSources())

/** The cloud card has room for eight groups. The extension names only the first website of an entry. */
export const permissionRows = (backend: FknBackend, sites: readonly Website[]): BatchRequestItem[] => {
  const rows: BatchRequestItem[] = []
  for (const { hosts, reason } of sites) {
    const group = backend === 'cloud' && rows.find(row => row.reason === reason)
    if (group) group.hosts.push(...hosts)
    else rows.push({ category: 'evaluation', hosts: [...hosts], reason })
  }
  return rows
}

type Visit = { backend: FknBackend, sites: Website[], synced?: string[] }
type Store = Pick<Storage, 'getItem' | 'setItem'>
type Prompts = { started?: boolean, deferred?: string[], widget?: string[] }

/**
 * Remember only when to stay quiet. FKN still checks every operation, including after a
 * grant expires or is removed. A widget can meet a tracker before the full app opens.
 */
export const createFirstPermissions = (request: BatchRequester, storage: () => Store) => {
  let opening: Promise<void> | undefined
  let batch: Promise<void> | undefined
  let settled = false
  let available: string[] = []
  const homeRequests = new Map<string, Promise<void>>()
  let extensionSites: Set<string> | undefined
  const managedByHome = (site: string) => extensionSites !== undefined && !extensionSites.has(site)
  const paused = new Set<string>()
  const listeners = new Set<() => void>()
  const notify = () => { for (const listener of listeners) listener() }
  let memory: Prompts = {}
  let volatile = false
  const read = (): Prompts => {
    if (volatile) return memory
    try {
      const data = JSON.parse(storage().getItem(FIRST_PERMISSIONS_KEY) ?? '{}') as Prompts
      if (data && typeof data === 'object') return {
        started: data.started === true,
        deferred: Array.isArray(data.deferred) ? data.deferred : [],
        widget: Array.isArray(data.widget) ? data.widget : [],
      }
    } catch {}
    return memory
  }
  const write = (data: Prompts) => {
    memory = data
    try { storage().setItem(FIRST_PERMISSIONS_KEY, JSON.stringify(data)) } catch { volatile = true }
    if (settled) notify()
  }
  const show = async (kind: 'app' | 'calendar', { backend, sites }: Visit) => {
    const prior = read()
    if (prior.started) return
    // Before the app's first visit, an older Calendar may have paused a tracker
    // that Home has since allowed. Include it in the app's normal opening card.
    const fresh = sites.filter(({ id }) => !prior.widget?.includes(id) || (backend === 'cloud' && prior.deferred?.includes(id)))
    if (!fresh.length && kind === 'calendar') return
    const ids = fresh.map(site => site.id)
    const deferred = new Set(prior.deferred)
    // Claim the visit before the call. A reload with a card still open must not ask twice.
    for (const id of ids) deferred.add(id)
    const visit = kind === 'app' ? { started: true } : { widget: [...prior.widget ?? [], ...ids] }
    write({ ...visit, deferred: [...deferred] })
    if (!fresh.length) return
    const rows = permissionRows(backend, fresh)
    const answers = await request(backend, rows)
    if (answers.length !== rows.length) return
    const allowed = new Set<string>()
    for (const [i, site] of fresh.entries()) {
      const index = backend === 'extension' ? i : rows.findIndex(row => row.reason === site.reason)
      if (answers[index]?.allow) allowed.add(site.id)
    }
    const latest = read()
    write({ ...latest, deferred: latest.deferred?.filter(id => !allowed.has(id)) })
  }
  const remember = (site: string, defer: boolean) => {
    if (!opening) return
    if (managedByHome(site)) {
      if (paused.has(site) === defer) return
      if (defer) paused.add(site)
      else paused.delete(site)
      notify()
      return
    }
    const last = read()
    const later = new Set(last.deferred)
    if (later.has(site) === defer) return
    if (defer) later.add(site)
    else later.delete(site)
    write({ ...last, deferred: [...later] })
  }
  const resume = (site: string) => remember(site, false)
  const deferred = (site: string) => managedByHome(site) ? paused.has(site) : settled && !!read().deferred?.includes(site)
  const askOne = async (backend: FknBackend, target: Website) => {
    try {
      const answer = await request(backend, permissionRows(backend, [target]))
      return answer.length === 1 && answer[0]?.allow === true
    } catch {
      return false
    }
  }
  const wait = async (site: string) => {
    await opening
    if (managedByHome(site)) return homeRequests.get(site)
    if (!available.includes(site) || read().deferred?.includes(site)) await batch
  }
  const startBatch = async (kind: 'app' | 'calendar', visit: Visit) => {
    const prior = read()
    available = (prior.widget ?? []).filter(id => !prior.deferred?.includes(id))
    const ask = () => show(kind, visit).catch(() => {})
    try {
      if (globalThis.navigator?.locks) return await navigator.locks.request(FIRST_PERMISSIONS_KEY, ask)
    } catch { /* The browser can refuse storage and locks together. */ }
    return ask()
  }
  return {
    /** Start without holding the page, including a widget's local and public data. */
    start: (kind: 'app' | 'calendar', load: () => Promise<Visit>) => {
      if (opening) return
      if (kind === 'calendar') extensionSites = new Set()
      opening = load().then(({ backend, sites, synced }) => {
        // Home remembers refusals and remounts the widget after Allow. FKN combines
        // simultaneous questions on one card, but answers an approved site immediately.
        if (extensionSites) {
          for (const site of sites) {
            if (backend === 'extension' && !synced?.includes(site.id)) extensionSites.add(site.id)
            else homeRequests.set(site.id, askOne('cloud', site).then(allowed => remember(site.id, !allowed)))
          }
          sites = sites.filter(site => !managedByHome(site.id))
          if (!sites.length) return
        }
        // The extension has its own sheet. Keep its device choices and the full app's
        // first visit separate from Home's answers.
        batch = startBatch(kind, { backend, sites }).finally(() => { settled = true; notify() })
      }).catch(() => { settled = true; notify() })
    },
    /** Only a website that needs access waits for the first answer. */
    active: () => !!opening,
    /** A scheduled page can only resume visits that a visible tab did not defer. */
    canResume: (site: string) => {
      const answer = read()
      return !!answer.started && !answer.deferred?.includes(site)
    },
    before: (site: string) => {
      if (!opening || !known.has(site)) return
      return wait(site).then(() => !deferred(site))
    },
    deferred,
    watch: (site: string, listener: () => void) => {
      let previous = deferred(site)
      const refresh = () => {
        const next = deferred(site)
        if (next === previous) return
        previous = next
        listener()
      }
      const changed = (event: StorageEvent) => {
        if (!event.key || event.key === FIRST_PERMISSIONS_KEY) refresh()
      }
      listeners.add(refresh)
      globalThis.addEventListener?.('storage', changed)
      return () => {
        listeners.delete(refresh)
        globalThis.removeEventListener?.('storage', changed)
      }
    },
    /** A later refusal, for example after changing a grant in FKN, has the same effect as Not now. */
    defer: (site: string) => { if (known.has(site)) remember(site, true) },
    /** A viewer who has signed in can use the site again. */
    resume,
    /** From a direct press only. Declining must leave the automatic checks paused. */
    retry: async (site: string, backend: FknBackend) => {
      await wait(site)
      const target = currentSites().find(entry => entry.id === site)
      if (!target || !await askOne(backend, target)) return false
      resume(site)
      return true
    },
  }
}

export const firstPermissions = createFirstPermissions(requestBatch, () => localStorage)

export const startSitePermissions = () =>
  firstPermissions.start('app', async () => ({ backend: await detectBackend(), sites: currentSites() }))
