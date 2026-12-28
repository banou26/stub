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

export const firstSites = (current: Site, country: string, disabled: readonly string[]): Website[] =>
  websites(country).filter(({ id, reason }) => !disabled.includes(id) && siteAsks(id, current) && (reason !== READ || asksReading(current)))

export const currentSites = () => firstSites(site, viewerCountry(), readDisabledSources())

/** One entry for each website, since FKN says yes to an entry only where every host of it was allowed. */
export const permissionRows = (sites: readonly Website[]): BatchRequestItem[] =>
  sites.map(({ hosts, reason }) => ({ category: 'evaluation', hosts, reason }))

type Visit = { backend: FknBackend, sites: Website[], synced?: string[] }
type Store = Pick<Storage, 'getItem' | 'setItem'>
type Prompts = { started?: boolean, deferred?: string[], widget?: string[] }

/**
 * Remember only when to stay quiet. FKN still checks every operation, including after a
 * grant expires or is removed. A widget can meet a tracker before the full app opens.
 */
export const createFirstPermissions = (request: BatchRequester, storage: () => Store) => {
  let loadApp: (() => Promise<Visit>) | undefined
  let opening: Promise<void> | undefined
  let batch: Promise<void> | undefined
  let pending = false
  const active = () => !!(loadApp || opening)
  const available = new Set<string>()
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
    if (!pending) notify()
  }
  const allowedOf = async (backend: FknBackend, sites: readonly Website[]) => {
    const answers = await request(backend, permissionRows(sites))
    return sites.filter((_, i) => answers[i]?.allow).map(site => site.id)
  }
  const alreadyAsked = (site: string, prior: Prompts) =>
    (available.has(site) || prior.widget?.includes(site)) && !prior.deferred?.includes(site)
  const show = async (kind: 'app' | 'calendar', { backend, sites }: Visit) => {
    const prior = read()
    if (prior.started) return
    // An older Calendar may have paused a tracker that Home has since allowed.
    const fresh = sites.filter(({ id }) => !alreadyAsked(id, prior) && (backend === 'cloud' || !prior.widget?.includes(id)))
    if (!fresh.length) return
    const ids = fresh.map(site => site.id)
    const deferred = new Set(prior.deferred)
    // Claim the visit before the call. A reload with a card still open must not ask twice.
    for (const id of ids) deferred.add(id)
    const visit = kind === 'app' ? { started: true } : { widget: [...prior.widget ?? [], ...ids] }
    write({ ...visit, deferred: [...deferred] })
    const allowed = await allowedOf(backend, fresh)
    const latest = read()
    write({ ...latest, deferred: latest.deferred?.filter(id => !allowed.includes(id)) })
  }
  const remember = (site: string, defer: boolean) => {
    if (!active()) return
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
  const resume = (site: string) => {
    // A sign-in window can have asked for its site before the first in-page request.
    if (loadApp && !opening) available.add(site)
    remember(site, false)
  }
  const deferred = (site: string) => managedByHome(site) ? paused.has(site) : active() && !pending && !!read().deferred?.includes(site)
  const askOne = (backend: FknBackend, target: Website) =>
    allowedOf(backend, [target]).then(allowed => allowed.length > 0, () => false)
  const wait = async (site: string) => {
    await opening
    if (managedByHome(site)) return homeRequests.get(site)
    if (!available.has(site) || read().deferred?.includes(site)) await batch
  }
  const startBatch = async (kind: 'app' | 'calendar', visit: Visit) => {
    pending = true
    const prior = read()
    for (const id of prior.widget ?? []) if (!prior.deferred?.includes(id)) available.add(id)
    const ask = () => show(kind, visit).catch(() => {})
    try {
      if (globalThis.navigator?.locks) return await navigator.locks.request(FIRST_PERMISSIONS_KEY, ask)
    } catch { /* The browser can refuse storage and locks together. */ }
    return ask()
  }
  const finished = () => { pending = false; notify() }
  return {
    /** The app waits for a protected operation. A visible Calendar already needs its connected lists. */
    start: (kind: 'app' | 'calendar', load: () => Promise<Visit>) => {
      if (active()) return
      if (kind === 'app') {
        loadApp = load
        return
      }
      const native = new Set<string>()
      extensionSites = native
      opening = load().then(({ backend, sites, synced }) => {
        // Home remembers refusals and remounts the widget after Allow. FKN combines
        // simultaneous questions on one card, but answers an approved site immediately.
        for (const site of sites) {
          if (backend === 'extension' && !synced?.includes(site.id)) native.add(site.id)
          else homeRequests.set(site.id, askOne('cloud', site).then(allowed => remember(site.id, !allowed)))
        }
        sites = sites.filter(site => !managedByHome(site.id))
        if (sites.length) batch = startBatch('calendar', { backend, sites }).finally(finished)
      }).catch(finished)
    },
    /** Only a website that needs access waits for the first answer. */
    active,
    /** Optional background reads must not open the app's first card. */
    unasked: (site: string) => {
      if (!loadApp || opening) return false
      const prior = read()
      return !prior.started && !alreadyAsked(site, prior)
    },
    /** A scheduled page can only resume visits that a visible tab did not defer. */
    canResume: (site: string) => {
      const answer = read()
      return !!answer.started && !answer.deferred?.includes(site)
    },
    before: (site: string) => {
      if (!active() || !known.has(site)) return
      if (loadApp && !opening) {
        const prior = read()
        if (alreadyAsked(site, prior)) return Promise.resolve(true)
        opening = loadApp().then(visit => {
          batch = startBatch('app', visit).finally(finished)
        }).catch(finished)
      }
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
      if (!target) return false
      // Another tab marks its sites deferred while the first card is still open.
      if (loadApp && !opening) {
        try {
          const locks = globalThis.navigator?.locks
          if (locks && !await locks.request(FIRST_PERMISSIONS_KEY, { ifAvailable: true }, lock => !!lock)) {
            return await locks.request(FIRST_PERMISSIONS_KEY, () => !deferred(site))
          }
        } catch { /* A browser without locks can still retry. */ }
      }
      if (!await askOne(backend, target)) return false
      resume(site)
      return true
    },
  }
}

export const firstPermissions = createFirstPermissions(requestBatch, () => localStorage)

export const prepareSitePermissions = () =>
  firstPermissions.start('app', async () => ({ backend: await detectBackend(), sites: currentSites() }))
