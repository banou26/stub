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

type Visit = { backend: FknBackend, sites: Website[] }
type Store = Pick<Storage, 'getItem' | 'setItem'>
type Prompts = { started?: boolean, deferred?: string[], widget?: string[] }

/**
 * Remember only when to stay quiet. FKN still checks every operation, including after a
 * grant expires or is removed. A widget can meet a tracker before the full app opens.
 */
export const createFirstPermissions = (request: BatchRequester, storage: () => Store) => {
  let opening: Promise<void> | undefined
  let settled = false
  let available: string[] = []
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
    const fresh = sites.filter(site => !prior.widget?.includes(site.id))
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
    const last = read()
    const later = new Set(last.deferred)
    if (later.has(site) === defer) return
    if (defer) later.add(site)
    else later.delete(site)
    write({ ...last, deferred: [...later] })
  }
  const resume = (site: string) => remember(site, false)
  const deferred = (site: string) => !!read().deferred?.includes(site)
  return {
    /** Start without holding the page, including a widget's local and public data. */
    start: (kind: 'app' | 'calendar', load: () => Promise<Visit>) => {
      if (opening) return
      // An earlier Home visit may already have permission to read a list.
      // Keep showing it while FKN asks about the other sites.
      const prior = read()
      available = (prior.widget ?? []).filter(id => !prior.deferred?.includes(id))
      opening = load().then(async visit => {
        // A tab and a Home tile can start together. Let both use the same answer.
        const ask = () => show(kind, visit).catch(() => {})
        try {
          if (globalThis.navigator?.locks) return await navigator.locks.request(FIRST_PERMISSIONS_KEY, ask)
        } catch { /* The browser can refuse storage and locks together. */ }
        return ask()
      }).catch(() => {}).finally(() => { settled = true; notify() })
    },
    /** Only a website that needs access waits for the first answer. */
    active: () => !!opening,
    before: (site: string) => {
      if (!opening || !known.has(site)) return
      if (available.includes(site) && !deferred(site)) return Promise.resolve(true)
      return opening.then(() => !deferred(site))
    },
    deferred: (site: string) => settled && deferred(site),
    watch: (site: string, listener: () => void) => {
      let previous = settled && deferred(site)
      const refresh = () => {
        const next = settled && deferred(site)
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
      await opening
      const target = currentSites().find(entry => entry.id === site)
      if (!target) return false
      try {
        const answer = await request(backend, permissionRows(backend, [target]))
        if (!answer?.[0]?.allow) return false
        resume(site)
        return true
      } catch {
        return false
      }
    },
  }
}

export const firstPermissions = createFirstPermissions(requestBatch, () => localStorage)

export const startSitePermissions = () =>
  firstPermissions.start('app', async () => ({ backend: await detectBackend(), sites: currentSites() }))
