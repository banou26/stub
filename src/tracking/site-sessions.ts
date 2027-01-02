// The main thread's session frames, one per site a tracker reaches with the viewer's own session
// (anilist.co, myanimelist.net, simkl.com, app.trakt.tv and www.crunchyroll.com) and per reading platform whose
// chapters stub's reader reads on it (tapas.io), the sign in that connects a site on this device and
// the sign out that disconnects it. src/worker.ts exposes `sessionResolvers` to the worker on the
// `sessions` osra key.

import type { AuthAdapter } from '@banou/fkn-3p-auth'
import type { WindowFrame } from '@fkn/lib'

import type { WindowSignIn } from '../sources/login-window'
import type { ReadingSite } from '../sources/reading/sites'
import type { TapasPageApi } from '../sources/tapas/session-page'
import type { PageApi, SiteSessionResolvers } from './site-session'

import { createSessionSync } from '@banou/fkn-3p-auth'
import { attachFrame, fetch as fknFetch, isExtensionExposed } from '@fkn/lib'
import { expose } from 'osra'

import { siteAsks } from '../site'
import anilistPageScript from '../sources/anilist/session-page.ts?page-script'
import { ANILIST_DOMAINS, ANILIST_LOGIN_URL, ANILIST_ORIGIN, ANILIST_SESSION_URL, anilistSignedIn } from '../sources/anilist/session'
import { clearCloudCookies } from '../sources/cloud-sign-out'
import { readDisabledSources, watchDisabledSources } from '../sources/disabled-sources'
import crunchyrollPageScript from '../sources/crunchyroll/session-page.ts?page-script'
import {
  CRUNCHYROLL_BASE_URL, CRUNCHYROLL_DOMAINS, CRUNCHYROLL_LOGIN_URL, CRUNCHYROLL_SESSION_URL, CRUNCHYROLL_TRACKER_ID, crunchyrollSignedIn,
} from '../sources/crunchyroll/session'
import { signInThroughWindow, signInWithAdapter } from '../sources/login-window'
import malPageScript from '../sources/mal/session-page.ts?page-script'
import { MAL_DOMAINS, MAL_LOGIN_URL, MAL_ORIGIN, MAL_SESSION_URL, MAL_WINDOW_WIDTH, malSignedIn } from '../sources/mal/session'
import simklPageScript from '../sources/simkl/session-page.ts?page-script'
import { SIMKL_DOMAINS, SIMKL_LOGIN_URL, SIMKL_ORIGIN, SIMKL_SESSION_URL, SIMKL_SIGN_OUT_DOMAINS, simklSignedIn } from '../sources/simkl/session'
import traktPageScript from '../sources/trakt/session-page.ts?page-script'
import {
  TRAKT_DOMAINS,
  TRAKT_ORIGIN,
  TRAKT_SESSION_GEN_KEY,
  TRAKT_SESSION_URL,
  TRAKT_SIGN_OUT_DOMAINS,
  createTraktAuthAdapter,
} from '../sources/trakt/session'
import tapasPageScript from '../sources/tapas/session-page.ts?page-script'
import { readEpisode } from '../sources/tapas/session-page'
import {
  TAPAS_DOMAINS, TAPAS_ORIGIN, TAPAS_REASON, TAPAS_SESSION_URL, TAPAS_SIGN_OUT_DOMAINS, createTapasLoginAdapter, createTapasUnlockAdapter,
} from '../sources/tapas/session'
import { attachCookies, detectBackend, hasNativeWindow, type FknBackend } from '../utils/fkn-backend'
import { mountHiddenFrame } from '../utils/hidden-frame'
import { accountTrackers, ACCOUNT_TRACKERS, CALENDAR_TRACKERS, isAccountTracker, type AccountTracker, isCalendarTracker, statusSite } from './account-trackers'
import { trackerLinkStorage } from './account-trackers-live'
import { confirmTrackerDevice } from './account-link'
import { trackerCloud } from './fkn-cloud-live'
import { REFRESH_MS, watchTrackerAccount } from './account-watch'
import { calendarViewer } from './calendar-viewer'
import { viewerPrefs, watchCompactPrefs } from './compact-prefs'
import { CONNECTED_CHANNEL, CONNECTED_KEY, connectedSites, createConnections, disconnectAndReload, signInAndConnect, siteSessionResolvers } from './connections'
import { currentSites, firstPermissions } from './permission-batch'
import { createSessionFrames, type SessionFrames, type SessionSite } from './session-frames'
import { FRESH_MS, recordSessionAnswer, rememberSignIn, siteStatuses, type SiteState, type SiteStatus, type StatusSite } from './site-status'

const ANILIST_REASON = 'Read and update your AniList list with your own anilist.co session'
const MAL_REASON = 'Read and update your MyAnimeList list with your own myanimelist.net session'
const SIMKL_REASON = 'Read and update your Simkl lists, progress and ratings on simkl.com'
const TRAKT_REASON = 'Read and update your Trakt history, watchlist and ratings with your own app.trakt.tv session'
const CRUNCHYROLL_REASON = 'Read and update your Crunchyroll history, ratings and Watchlist with your crunchyroll.com session'

const SESSION_SITE_IDS = [...ACCOUNT_TRACKERS, 'tapas'] as const

// the reading platforms read on the viewer's session, each by its origin, which is also its session site's id
const READING_SESSION_SITES: readonly string[] = ['tapas']

const readTraktSessionGen = (): string | undefined => {
  try { return localStorage.getItem(TRAKT_SESSION_GEN_KEY) ?? undefined } catch { return undefined }
}

const rotateTraktSessionGen = (): void => {
  try { localStorage.setItem(TRAKT_SESSION_GEN_KEY, crypto.randomUUID()) } catch {}
}

const sessionSync = createSessionSync<string | { signedOut: AccountTracker }>({
  channelName: CONNECTED_CHANNEL,
  storageKeys: [CONNECTED_KEY],
})
const connections = createConnections(() => localStorage, { postMessage: site => sessionSync.post(site) })

const trackerFrames = {
  anilist: {
    url: ANILIST_SESSION_URL,
    origin: ANILIST_ORIGIN,
    domains: ANILIST_DOMAINS,
    reason: ANILIST_REASON,
    pageScript: anilistPageScript,
  },
  mal: {
    url: MAL_SESSION_URL,
    origin: MAL_ORIGIN,
    domains: MAL_DOMAINS,
    reason: MAL_REASON,
    pageScript: malPageScript,
  },
  simkl: {
    url: SIMKL_SESSION_URL,
    origin: SIMKL_ORIGIN,
    domains: SIMKL_DOMAINS,
    reason: SIMKL_REASON,
    pageScript: simklPageScript,
  },
  trakt: {
    url: TRAKT_SESSION_URL,
    origin: TRAKT_ORIGIN,
    domains: TRAKT_DOMAINS,
    reason: TRAKT_REASON,
    pageScript: traktPageScript,
    sessionGen: () => accountScope('trakt') ? null : readTraktSessionGen(),
  },
  cr: {
    url: CRUNCHYROLL_SESSION_URL,
    origin: CRUNCHYROLL_BASE_URL,
    domains: CRUNCHYROLL_DOMAINS,
    reason: CRUNCHYROLL_REASON,
    pageScript: crunchyrollPageScript,
  },
} satisfies Record<AccountTracker, Omit<SessionSite, 'id'>>

let scheduled = false
const frames: SessionFrames<PageApi> = createSessionFrames<PageApi>(
  [...ACCOUNT_TRACKERS.map(id => ({ id, ...trackerFrames[id] })), {
    id: 'tapas',
    url: TAPAS_SESSION_URL,
    origin: TAPAS_ORIGIN,
    domains: TAPAS_DOMAINS,
    reason: TAPAS_REASON,
    pageScript: tapasPageScript,
  }],
  {
    // the backend the sign-in picks too, so the frame reads the session the sign-in reached. On the
    // cloud an empty page presented at the url: a goto there adds a history entry, so the browser's Back
    // lands in the hidden frame and leaves it with no page. Only the render proxy can present one.
    attach: async ({ site, url, ...options }, onClose) => {
      const scope = accountScope(site)
      const backend = scope ? 'cloud' : await detectBackend()
      if (await firstPermissions.before(site) === false) {
        throw Object.assign(new Error('frame.evaluate: the user did not grant evaluation here'), { name: 'LocatorDeniedError' })
      }
      scope?.throwIfAborted()
      const cookies = scope ? syncedCookies : attachCookies(backend)
      return attachFrame({ ...options, onClose, cookies, ...backend === 'cloud' ? { blank: { url } } : {} })
    },
    mount: () => mountHiddenFrame('Session'),
    connect: (port, unregisterSignal) => expose<PageApi>({}, { transport: port, unregisterSignal }),
    answered: (site, frame, method, response, scope) => {
      if (!isAccountTracker(site) || accountScope(site) !== scope) return
      const linked = links.scope(site)
      if (!linked) return
      const state = calendarViewer(site, method, response)
      if (!state) return
      if (!scope) {
        // Let subscribers read on the saved session without replaying a refused request.
        if (state === 'signed-out') {
          expiredFor.set(site, linked)
          frames.reload(site)
        }
        return
      }
      rememberViewer(site, scope, state)
      if (!scheduled && state !== 'signed-out') {
        // A failed save must not interrupt the list or repeat a successful tracker request.
        void trackerLinkStorage.signedIn(frame).catch(() => {})
      }
    },
    appOrigin: location.origin,
    key: () => crypto.randomUUID(),
  },
)

const { cookies: syncedCookies } = trackerLinkStorage
const links = accountTrackers(trackerLinkStorage, site => frames.reload(site), { include: siteAsks('cr') ? 'both' : 'calendar' })
// A saved name alone must not replace a working local sign-in. Try the local
// connection again after an account change or a new sign-in in another tab.
const expiredFor = new Map<AccountTracker, AbortSignal>()
const localSession = (site: AccountTracker) => connections.isConnected(site) && (expiredFor.get(site)?.aborted ?? true)
const accountScope = (site: string): AbortSignal | undefined =>
  isAccountTracker(site) && !localSession(site) ? links.scope(site) : undefined

/** Resolve linked sites before the scheduled page takes its one snapshot. It never starts a permission card. */
export const prepareEpisodeCheck = async () => {
  scheduled = true
  await links.settled()
}

/** Home asks only for trackers that can supply this viewer's lists, never for playback or reading. */
export const startCalendarPermissions = () => firstPermissions.start('calendar', async () => {
  await links.settled()
  const sites = currentSites().filter(({ id }) => isCalendarTracker(id) && isSiteConnected(id))
  const synced = sites.filter(({ id }) => accountScope(id)).map(({ id }) => id)
  const backend = synced.length === sites.length ? 'cloud' : await detectBackend()
  return { backend, sites, synced }
})

/** Retry one connected tracker from Settings or Home without opening a sign-in window. */
export const retryTrackerPermission = async (site: TrackerSite) => {
  if (!isSiteConnected(site) || turnedOff(site)) return
  const backend = accountScope(site) ? 'cloud' : await detectBackend()
  if (await firstPermissions.retry(site, backend)) frames.reload(site)
}

// A remembered answer on this device can belong to a different viewer. An account
// connection starts with only the name of the tracker to ask.
const viewers = new WeakMap<AbortSignal, SiteStatus>()
const rememberViewer = (site: AccountTracker, scope: AbortSignal, answer: SiteState | 'no-plan') => {
  const state = answer === 'no-plan' ? 'signed-in' : answer
  const previous = viewers.get(scope)
  const checkedAt = Date.now()
  const noPlan = answer === 'no-plan'
  viewers.set(scope, { state, checkedAt, ...noPlan && { noPlan: true } })
  if (previous?.state !== state || !!previous?.noPlan !== noPlan) siteStatuses.record(statusSite(site), answer, checkedAt)
}

type ListListener = Parameters<SiteSessionResolvers['watch']>[1]
const listReaders = new Map(CALENDAR_TRACKERS.map(site => [site, new Set<ListListener>()]))

// A viewer who turned off Save to Stub should not acquire a copy through the very
// next list refresh. Retire in-flight reads too, even if they turn saving back on.
let saving = viewerPrefs.read().targets.stub === false ? undefined : new AbortController()
const copyListeners = new Set<() => void>()
watchCompactPrefs(() => {
  const enabled = viewerPrefs.read().targets.stub !== false
  if (enabled === Boolean(saving)) return
  saving?.abort()
  saving = enabled ? new AbortController() : undefined
  for (const publish of copyListeners) publish()
})

const matchesAccount = confirmTrackerDevice(trackerCloud, () => links.signal)
const copyScope = (site: string) => {
  const scope = accountScope(site)
  if (!scope || !saving || scheduled || turnedOff(site)) return
  const signal = AbortSignal.any([scope, saving.signal])
  const ownsDevice = async (id: string) => !signal.aborted && await matchesAccount(id) && !signal.aborted
  return { signal, ownsDevice }
}

// FKN restores a saved sign-in when attaching. The tracker name can arrive
// before that sign-in, so give a signed-out page a fresh frame on return.
// A quick return gets one retry at the end of the freshness interval. Focus
// and visibility can both fire for that return and must share the retry.
const retryOnReturn = new Map<AccountTracker, ReturnType<typeof setTimeout>>()
const resumeTrackers = async (reason: 'return' | 'timer' = 'return') => {
  const before = CALENDAR_TRACKERS.map(site => {
    const scope = accountScope(site)
    return { site, scope, previous: scope && viewers.get(scope) }
  })
  const checked = await links.check()
  if (!checked || document.visibilityState === 'hidden') return checked
  for (const { site, scope, previous } of before) {
    if (!scope || !previous) continue
    const current = () => accountScope(site) === scope && viewers.get(scope) === previous && !turnedOff(site)
    if (!current()) continue
    if (previous.state === 'signed-in') {
      for (const notify of listReaders.get(site)!) notify('refresh')
      continue
    }
    // A timer never wakes signed-out sites. Only a return can schedule a retry.
    if (reason === 'timer') continue
    clearTimeout(retryOnReturn.get(site))
    retryOnReturn.delete(site)
    const remaining = FRESH_MS - (Date.now() - previous.checkedAt)
    if (remaining > 0) {
      retryOnReturn.set(site, setTimeout(() => {
        retryOnReturn.delete(site)
        if (document.visibilityState !== 'hidden' && current()) void resumeTrackers()
      }, remaining))
    } else {
      viewers.delete(scope)
      frames.reload(site)
    }
  }
  return checked
}
watchTrackerAccount({ check: resumeTrackers, focused: resumeTrackers, periodic: () => resumeTrackers('timer'), intervalMs: REFRESH_MS })

/** Settings shows a restored account's own confirmation, never the previous device session's. */
export const readSiteStatus = (site: StatusSite): SiteStatus | undefined => {
  const scope = accountScope(site === 'crunchyroll' ? 'cr' : site)
  return scope ? viewers.get(scope) : siteStatuses.read(site)
}

// a reading platform turned off in Settings is read on no session: its frame goes at once, and none is attached while
// it stays off
const turnedOff = (site: string) => (site === 'simkl' || READING_SESSION_SITES.includes(site)) && readDisabledSources().includes(site)
let simklDisabled = turnedOff('simkl')
watchDisabledSources(() => {
  for (const site of READING_SESSION_SITES) if (turnedOff(site)) frames.reattach(site)
  const disabled = turnedOff('simkl')
  if (simklDisabled !== disabled) {
    simklDisabled = disabled
    frames.reload('simkl')
  }
})

// with the FKN extension a Tapas episode is read in stub's own page, through @fkn/lib's fetch on the browser's own
// cookies, which asks FKN's "Fetch from other sites, signed in as you" for tapas.io with stub's reason: no frame of
// tapas.io is loaded there, and the page cut to what the reader reads is all that leaves this function
const tapasInPage: TapasPageApi = {
  episode: request => readEpisode(request, (input, init) => fknFetch(input, { ...init, reason: TAPAS_REASON })),
}

const resolvers = siteSessionResolvers(frames, connections, {
  off: turnedOff,
  account: accountScope,
  refused: firstPermissions.defer,
  inPage: async site => site === 'tapas' && await firstPermissions.before(site) !== false && await detectBackend() === 'extension' ? tapasInPage : undefined,
})

let background = false
const skipped = new Set<string>()

/** Home shares list subscriptions with My list. Refresh them only when a view needs the trackers. */
export const setTrackerView = (visible: boolean) => {
  background = !visible
  if (!visible) return
  for (const site of skipped) frames.reload(site)
  skipped.clear()
}

/** Settings can display local data without opening the connected lists. */
export const requestTrackerLists = (ids: readonly string[]) => {
  const needed = currentSites().find(({ id }) => ids.includes(id) && isSiteConnected(id) && firstPermissions.unasked(id))
  if (needed) void firstPermissions.before(needed.id)
  // Only invalidate the worker's cached absence. A session change would cancel the export.
  for (const site of ids) {
    if (!isCalendarTracker(site) || !skipped.delete(site)) continue
    for (const notify of listReaders.get(site)!) notify()
  }
}

export const sessionResolvers: SiteSessionResolvers = {
  ...resolvers,
  watch: (site, listener, linked) => {
    // Bind a list to its account session before the worker starts reading it. A local
    // browser connection on a shared device must not populate somebody else's FKN list.
    const publish = () => linked?.(copyScope(site))
    if (linked && isCalendarTracker(site)) {
      copyListeners.add(publish)
      publish()
      resolvers.watch(site, () => { publish(); listener() })
    } else {
      resolvers.watch(site, listener)
    }
    if (isCalendarTracker(site)) listReaders.get(site)!.add(listener)
  },
  // what a read of a Tapas episode on the session says of its log in is remembered, as a tracker's answers are
  call: async (site, method, arg, options) => {
    // Chrome's hidden frame cannot attach a native site. Leave that session for a visible tab.
    if (scheduled && (!firstPermissions.canResume(site) || (window.parent !== window && !accountScope(site)))) {
      return { kind: 'not-connected' }
    }
    if (site === 'simkl' && turnedOff(site)) return { kind: 'response', response: { kind: 'disabled' } }
    if (background && firstPermissions.unasked(site) && isSiteConnected(site)) {
      skipped.add(site)
      return { kind: 'not-connected' }
    }
    const checkPlan = site === CRUNCHYROLL_TRACKER_ID && (method === 'watched' || method === 'save')
    const previous = checkPlan ? siteStatuses.read('crunchyroll')?.checkedAt : undefined
    const result = await resolvers.call(site, method, arg, options)
    if (checkPlan && result.kind === 'response') {
      const answer = result.response as { status?: number, hasPlan?: boolean } | null
      if (answer?.status === 200 && typeof answer.hasPlan === 'boolean') {
        const { hasPlan, ...response } = answer
        if (connections.isConnected(site) && siteStatuses.read('crunchyroll')?.checkedAt === previous) {
          siteStatuses.record('crunchyroll', hasPlan ? 'signed-in' : 'no-plan')
        }
        return { kind: 'response', response }
      }
    }
    if (site === 'tapas' && result.kind === 'response') recordSessionAnswer(siteStatuses, 'tapas', result.response)
    if (site === 'simkl' && !accountScope(site) && method === 'whoami' && result.kind === 'response') recordSessionAnswer(siteStatuses, 'simkl', result.response)
    return result
  },
}

// a site signed in to or out of in another document of this browser is read again here: the player runs
// in the embed's own document, and its sign in connects Crunchyroll from there
sessionSync.onStorage(({ key, oldValue, newValue }) => {
  if (key === null) {
    expiredFor.clear()
    for (const site of SESSION_SITE_IDS) frames.reload(site)
    return
  }
  const before = connectedSites(oldValue)
  const after = connectedSites(newValue)
  for (const site of [...before, ...after]) {
    if (before.includes(site) !== after.includes(site)) {
      if (isAccountTracker(site)) expiredFor.delete(site)
      frames.reload(site)
    }
  }
})
sessionSync.onMessage(message => {
  if (typeof message !== 'string') {
    if (isAccountTracker(message?.signedOut)) links.disconnect(message.signedOut)
    return
  }
  if (!isAccountTracker(message)) return frames.reload(message)
  expiredFor.delete(message)
  // The other tab only signals a change. Never treat a message as account authorization.
  if (!links.scope(message) && connections.isConnected(message)) frames.reload(message)
  void links.recheck(message)
})

// These windows also visit other sign-in providers. Retry only the named site, while the press still counts.
const retryInWindow = (site: 'trakt' | 'tapas') => async (frame: WindowFrame) => {
  if (!firstPermissions.deferred(site) || frame.backend() !== 'cloud') return
  const target = currentSites().find(entry => entry.id === site)
  if (!target) return
  const [grant] = await frame.requestPermissions([{ category: 'evaluation', reason: target.reason }], { hosts: target.hosts })
  if (grant?.allow) firstPermissions.resume(site)
}

const resumeAfterSignIn = (site: string, cloud: boolean) => {
  // A successful sign-in does not undo a separate No to list or chapter access.
  if (cloud && (site === 'trakt' || site === 'tapas') && firstPermissions.deferred(site)) return
  firstPermissions.resume(site)
}

// Connect on older extensions uses an existing session. Only resume automatic reads
// when the sign-in flow actually connects the site, before notifying its subscribers.
const trackerConnection = (useExisting?: boolean) => {
  const native = isExtensionExposed()
  return {
    frames, useExisting: useExisting ?? (native && !hasNativeWindow()),
    connections: {
      connect: (site: string) => {
        resumeAfterSignIn(site, !native)
        connections.connect(site)
      },
    },
  }
}

// Settings has no list subscription. Confirm the viewer on the account's inline frame,
// which can also ask FKN to save a sign-in after the window closes.
const checking = new WeakMap<AbortSignal, Promise<void>>()
export const checkAccountSession = (site: TrackerSite): Promise<void> | undefined => {
  if (!isAccountTracker(site) || turnedOff(site)) return
  // The sign-in window needs the click itself. Resolve the jar before enabling that
  // click so a slow startup cannot silently send it to the device-only session.
  if (!links.ready()) return links.settled()
  if (firstPermissions.unasked(site)) return
  const scope = accountScope(site)
  if (!scope || Date.now() - (viewers.get(scope)?.checkedAt ?? -Infinity) < FRESH_MS) return
  const pending = checking.get(scope)
  if (pending) return pending
  const confirmation = site === 'anilist'
    ? sessionResolvers.call(site, 'graphql', { query: 'query { Viewer { id } }' }, { once: true })
    : sessionResolvers.call(site, 'whoami', site === 'simkl' ? null : {}, { once: true })
  const check = confirmation
    .then(() => {}, () => {})
    .finally(() => checking.delete(scope))
  checking.set(scope, check)
  return check
}

const trackerWindows: Record<AccountTracker, (cookies?: typeof syncedCookies) => Promise<WindowSignIn>> = {
  cr: cookies => signInThroughWindow({
    cookies,
    url: CRUNCHYROLL_LOGIN_URL,
    domains: CRUNCHYROLL_DOMAINS,
    permissions: [{ category: 'evaluation', reason: CRUNCHYROLL_REASON }],
    isSignedIn: crunchyrollSignedIn,
  }),
  anilist: cookies => signInThroughWindow({
    cookies,
    url: ANILIST_LOGIN_URL,
    domains: ANILIST_DOMAINS,
    permissions: [{ category: 'evaluation', reason: ANILIST_REASON }],
    isSignedIn: login => anilistSignedIn(login, anilistPageScript),
  }),
  mal: cookies => signInThroughWindow({
    cookies,
    url: MAL_LOGIN_URL,
    domains: MAL_DOMAINS,
    permissions: [{ category: 'evaluation', reason: MAL_REASON }],
    width: MAL_WINDOW_WIDTH,
    isSignedIn: login => malSignedIn(login, malPageScript),
  }),
  simkl: cookies => signInThroughWindow({
    cookies,
    url: SIMKL_LOGIN_URL,
    domains: SIMKL_DOMAINS,
    permissions: [{ category: 'evaluation', reason: SIMKL_REASON }],
    isSignedIn: simklSignedIn,
  }),
  trakt: cookies => signInWithAdapter(createTraktAuthAdapter({ cookies }), retryInWindow('trakt')),
}

const connectAccountTracker = async (site: AccountTracker): Promise<WindowSignIn> => {
  const { signal, save } = links.begin(site)
  const outcome = await trackerWindows[site](syncedCookies)
  if (signal.aborted) return 'closed'
  if (outcome !== 'authed') return outcome
  resumeAfterSignIn(site, true)
  const existing = links.scope(site)
  if (connections.isConnected(site)) {
    if (site === 'trakt') rotateTraktSessionGen()
    connections.disconnect(site)
  }
  const saving = save()
  if (existing) sessionSync.post(site)
  void checkAccountSession(site)
  const saved = await saving
  if (signal.aborted) return 'closed'
  if (!existing && saved) sessionSync.post(site)
  const scope = copyScope(site)
  if (scope && isCalendarTracker(site) && !firstPermissions.deferred(site)) {
    // Settings can be the only view open. Let the login finish while the worker fills in the list.
    const current = AbortSignal.any([scope.signal, signal, AbortSignal.timeout(120_000)])
    void import('../worker').then(({ importTrackerList }) => {
      if (!current.aborted) return importTrackerList(site, { ...scope, signal: current })
    }).catch(() => {})
  }
  return outcome
}

/** Open the tracker window in the click handler. Only a confirmed viewer can add a tracker name. */
const signInToTracker = (site: AccountTracker): Promise<WindowSignIn> => {
  const account = links.ready()
  if (!account && site === 'trakt') rotateTraktSessionGen()
  return (account
    ? connectAccountTracker(site)
    : signInAndConnect(site, trackerWindows[site], trackerConnection())).then(rememberSignIn(siteStatuses, statusSite(site)))
}

export const signInToAniList = () => signInToTracker('anilist')
export const signInToMyAnimeList = () => signInToTracker('mal')
export const signInToSimkl = () => signInToTracker('simkl')
export const signInToTrakt = () => signInToTracker('trakt')

export const signInToCrunchyroll = () => signInToTracker(CRUNCHYROLL_TRACKER_ID)

type TrackerSignIns = Record<string, () => Promise<WindowSignIn>>
export const trackerSignIns: TrackerSignIns = {
  anilist: signInToAniList,
  mal: signInToMyAnimeList,
  simkl: signInToSimkl,
  trakt: signInToTrakt,
  [CRUNCHYROLL_TRACKER_ID]: signInToCrunchyroll,
}

// Reserve the width of the login action even while we cannot open its window.
const pendingSignIns: Partial<TrackerSignIns> = { ...trackerSignIns }
for (const site of ACCOUNT_TRACKERS) pendingSignIns[site] = undefined

/** A title may be ready to display a Log in button before the FKN account is known. */
export const trackerSignInChoices = {
  choosing: links.choosing,
  read: () => links.choosing() ? pendingSignIns : trackerSignIns,
  watch: links.watchChoice,
  // Keep an existing local connection until the account window confirms a viewer.
  sync: (site: TrackerSite) => {
    if (!isAccountTracker(site) || !links.ready() || turnedOff(site) || usesAccountSession(site)) return
    const account = links.signal
    return async (): Promise<WindowSignIn> => {
      if (account.aborted || turnedOff(site) || usesAccountSession(site)) return 'closed'
      return signInToTracker(site)
    }
  },
}

/**
 * With the FKN extension, a plain popup on `url`, as Prime Video's player opens: FKN serves no window on the browser's
 * own cookies, and the session stub then reads is the browser's own. `closed` once the viewer closed it, `blocked`
 * when the browser opened none.
 */
const popupOn = (url: string): Promise<WindowSignIn> => {
  const popup = globalThis.open(url, '_blank', 'width=500,height=700')
  if (!popup) return Promise.resolve('blocked')
  return new Promise(resolve => {
    const watch = setInterval(() => {
      if (!popup.closed) return
      clearInterval(watch)
      resolve('closed')
    }, 500)
  })
}

const openTapas = (adapter: AuthAdapter) => isExtensionExposed()
  ? popupOn(adapter.entryUrl)
  : signInWithAdapter(adapter, retryInWindow('tapas'))

/**
 * Opens Tapas's own log in page in an FKN window, for the episode `id` (`en.solo_leveling_comic-2099909`), which Tapas
 * returns to once logged in, or with the FKN extension a plain popup on it, which the viewer closes; whatever its end
 * but a blocked one, Tapas is connected here and its session frame loads afresh, as a tracker's site after its sign
 * in. Call it directly in the click handler. Throws for an id naming no episode.
 */
export const logInToTapas = (id: string): Promise<WindowSignIn> =>
  signInAndConnect('tapas', () => openTapas(createTapasLoginAdapter(id)), trackerConnection(true))
    .then(rememberSignIn(siteStatuses, 'tapas'))

/**
 * Opens the episode `id`'s own Tapas page in an FKN window, where Tapas offers its own unlock, or with the FKN
 * extension a plain popup on it; the window ends once the page lists the episode's pictures, and whatever its end but a
 * blocked one, Tapas's session frame then loads afresh. Stub presses nothing there, and connects nothing: the reader
 * offers it only while Tapas is connected here. Call it directly in the click handler. Throws for an id naming no
 * episode.
 */
export const unlockOnTapas = (id: string): Promise<WindowSignIn> =>
  openTapas(createTapasUnlockAdapter(id)).then(outcome => {
    if (outcome !== 'blocked') frames.reload('tapas')
    return outcome
  })

/**
 * What stub's reader offers on a reading platform it logs in to, by the platform's family, for a chapter by its id:
 * `logIn` the platform's own log in, `unlock` the chapter's own page once logged in. Each opens its window, so it is
 * called first thing in the click, and whatever its end but a blocked one changes the platform's session. `watch` calls
 * its listener after every change of the platform's session on this device: a log in, an unlock, a sign out, here or in
 * another document of this browser. `isConnected` is whether the viewer logged in to the platform through stub on this
 * device, which `unlock` alone does not do.
 */
export const readingLogIns: Partial<Record<ReadingSite['family'], {
  logIn: (id: string) => Promise<WindowSignIn>
  unlock: (id: string) => Promise<WindowSignIn>
  watch: (listener: () => void) => () => void
  isConnected: () => boolean
}>> = {
  tapas: { logIn: logInToTapas, unlock: unlockOnTapas, watch: listener => frames.watch('tapas', listener), isConnected: () => connections.isConnected('tapas') },
}

// Settings has no chapter of its own, so its log in returns to a free episode, Solo Leveling's Episode 0, which Tapas
// opens signed out (2026-12-12): the window's check reads the episode's own page
const SIGN_IN_EPISODE = 'en.solo_leveling_comic-2095753'

/**
 * Tapas's Sign in on its card in Settings: its log in in an FKN window, as a tracker's site's; with the FKN extension
 * the lib serves no such window, so it only connects Tapas (`unsupported`), as Connect does a tracker's site. Call it
 * directly in the click handler.
 */
export const signInToTapas = (): Promise<WindowSignIn> =>
  signInAndConnect('tapas', () => signInWithAdapter(createTapasLoginAdapter(SIGN_IN_EPISODE), retryInWindow('tapas')), trackerConnection())
    .then(rememberSignIn(siteStatuses, 'tapas'))

/** The sites stub reaches with the viewer's own session and whose card in Settings signs in and out, by stub's name for them. */
export type TrackerSite = AccountTracker | 'tapas'

const SITE_DOMAINS: Record<TrackerSite, string[]> = {
  cr: CRUNCHYROLL_DOMAINS,
  anilist: ANILIST_DOMAINS, mal: MAL_DOMAINS, simkl: SIMKL_SIGN_OUT_DOMAINS, trakt: TRAKT_SIGN_OUT_DOMAINS, tapas: TAPAS_SIGN_OUT_DOMAINS,
}

/**
 * Whether the tracker can try a session through this account or on this device. The site
 * itself answers whether it is still signed in.
 */
export const isSiteConnected = (site: string): boolean => !!accountScope(site) || connections.isConnected(site)

/** A restored tracker uses FKN's window even on a device with a native browser session. */
export const usesAccountSession = (site: TrackerSite): boolean =>
  isAccountTracker(site) && !localSession(site) && links.usesAccount(site)

/** Called after every sign in to the site and every sign out of it. */
export const watchSite = (site: TrackerSite, listener: () => void): (() => void) => frames.watch(site, listener)

/**
 * Clear the synced jar on this device only. FKN leaves its other devices and the browser's native
 * cookies alone. The tracker name in the account is still needed by those other devices.
 */
export const signOutOfSite = async (site: TrackerSite, backend: FknBackend): Promise<void> => {
  // A local connection can show Sign out before the account answers. Include the
  // saved sign-in here too, but never clear a different account that arrived later.
  const account = links.signal
  const pendingLocal = isAccountTracker(site) && !links.ready() && localSession(site)
  if (pendingLocal) connections.disconnect(site)
  if (site === 'trakt' && !accountScope(site)) {
    rotateTraktSessionGen()
    // Clear the device cache while its page can still answer. An account frame
    // never opens the device cache and can be released immediately.
    await frames.ifAttached(site, async api => {
      await (api as { clearSession?: () => Promise<void> }).clearSession?.()
    })
  }
  if (pendingLocal) frames.reload(site)
  if (isAccountTracker(site) && !links.ready()) await links.settled()
  if (isAccountTracker(site) && !account.aborted && links.scope(site)) {
    // After falling back to Stub's saved session the old local marker can still
    // exist. Another app may have signed back in on the shared jar since then.
    const clearShared = backend === 'cloud' && (pendingLocal || localSession(site))
    if (connections.isConnected(site)) connections.disconnect(site)
    links.disconnect(site)
    sessionSync.post({ signedOut: site })
    await Promise.all([
      clearCloudCookies(SITE_DOMAINS[site], {
        attach: options => attachFrame({ ...options, cookies: syncedCookies, blank: { url: trackerFrames[site].url } }),
      }),
      clearShared && clearCloudCookies(SITE_DOMAINS[site]),
    ])
    siteStatuses.recordSignOut(statusSite(site))
    return
  }
  if (!pendingLocal) disconnectAndReload(site, { frames, connections })
  if (backend !== 'cloud') return
  await clearCloudCookies(SITE_DOMAINS[site])
  siteStatuses.recordSignOut(statusSite(site))
}

/**
 * Crunchyroll's sign out on the cloud: as `signOutOfSite`, the tracker stops reaching it at once, then
 * its cookies leave FKN's jar and it is remembered as signed out. Rejects when that removal failed.
 */
export const signOutOfCrunchyroll = () => signOutOfSite(CRUNCHYROLL_TRACKER_ID, 'cloud')
