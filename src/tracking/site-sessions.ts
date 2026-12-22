// The main thread's session frames, one per site a tracker reaches with the viewer's own session
// (anilist.co, myanimelist.net, simkl.com, app.trakt.tv and www.crunchyroll.com) and per reading platform whose
// chapters stub's reader reads on it (tapas.io), the sign in that connects a site on this device and
// the sign out that disconnects it. src/worker.ts exposes `sessionResolvers` to the worker on the
// `sessions` osra key.

import type { WindowSignIn } from '../sources/login-window'
import type { ReadingSite } from '../sources/reading/sites'
import type { TapasPageApi } from '../sources/tapas/session-page'
import type { PageApi, SiteSessionResolvers } from './site-session'

import { createSessionSync } from '@banou/fkn-3p-auth'
import { attachFrame, fetch as fknFetch, isExtensionExposed } from '@fkn/lib'
import { expose } from 'osra'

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
import { attachCookies, detectBackend, type FknBackend } from '../utils/fkn-backend'
import { mountHiddenFrame } from '../utils/hidden-frame'
import { CONNECTED_CHANNEL, CONNECTED_KEY, connectedSites, createConnections, disconnectAndReload, signInAndConnect, siteSessionResolvers } from './connections'
import { evaluationPermissionBatch } from './permission-batch'
import { createSessionFrames } from './session-frames'
import { recordSessionAnswer, rememberSignIn, siteStatuses } from './site-status'

const ANILIST_REASON = 'Read and update your AniList list with your own anilist.co session'
const MAL_REASON = 'Read and update your MyAnimeList list with your own myanimelist.net session'
const SIMKL_REASON = 'Read and update your Simkl lists, progress and ratings on simkl.com'
const TRAKT_REASON = 'Read and update your Trakt history, watchlist and ratings with your own app.trakt.tv session'
const CRUNCHYROLL_REASON = 'Read and update your Crunchyroll history, ratings and Watchlist with your crunchyroll.com session'

const SESSION_SITE_IDS = ['anilist', 'mal', 'simkl', 'trakt', CRUNCHYROLL_TRACKER_ID, 'tapas'] as const

// the reading platforms read on the viewer's session, each by its origin, which is also its session site's id
const READING_SESSION_SITES: readonly string[] = ['tapas']

const readTraktSessionGen = (): string | undefined => {
  try { return localStorage.getItem(TRAKT_SESSION_GEN_KEY) ?? undefined } catch { return undefined }
}

const rotateTraktSessionGen = (): void => {
  try { localStorage.setItem(TRAKT_SESSION_GEN_KEY, crypto.randomUUID()) } catch {}
}

const sessionSync = createSessionSync<string>({
  channelName: CONNECTED_CHANNEL,
  storageKeys: [CONNECTED_KEY],
})
const connections = createConnections(() => localStorage, { postMessage: site => sessionSync.post(site) })

const frames = createSessionFrames<PageApi>(
  [{
    id: 'anilist',
    url: ANILIST_SESSION_URL,
    origin: ANILIST_ORIGIN,
    domains: ANILIST_DOMAINS,
    reason: ANILIST_REASON,
    pageScript: anilistPageScript,
  }, {
    // the tracker's id and the site's are both `mal`
    id: 'mal',
    url: MAL_SESSION_URL,
    origin: MAL_ORIGIN,
    domains: MAL_DOMAINS,
    reason: MAL_REASON,
    pageScript: malPageScript,
  }, {
    id: 'simkl',
    url: SIMKL_SESSION_URL,
    origin: SIMKL_ORIGIN,
    domains: SIMKL_DOMAINS,
    reason: SIMKL_REASON,
    pageScript: simklPageScript,
  }, {
    id: 'trakt',
    url: TRAKT_SESSION_URL,
    origin: TRAKT_ORIGIN,
    domains: TRAKT_DOMAINS,
    reason: TRAKT_REASON,
    pageScript: traktPageScript,
    sessionGen: readTraktSessionGen,
  }, {
    id: CRUNCHYROLL_TRACKER_ID,
    url: CRUNCHYROLL_SESSION_URL,
    origin: CRUNCHYROLL_BASE_URL,
    domains: CRUNCHYROLL_DOMAINS,
    reason: CRUNCHYROLL_REASON,
    pageScript: crunchyrollPageScript,
  }, {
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
    attach: async ({ url, ...options }, onClose) => {
      const backend = await detectBackend()
      const connectedCount = SESSION_SITE_IDS.filter(id => connections.isConnected(id)).length
      if (connectedCount >= 2 || evaluationPermissionBatch.isHeld()) {
        const reason = options.permissions[0]?.reason ?? ''
        const granted = await evaluationPermissionBatch.ask({ hosts: options.domains, reason, backend })
        if (granted === false) {
          throw Object.assign(new Error('frame.evaluate: the user did not grant evaluation here'), { name: 'LocatorDeniedError' })
        }
      }
      return attachFrame({ ...options, onClose, cookies: attachCookies(backend), ...backend === 'cloud' ? { blank: { url } } : {} })
    },
    mount: () => mountHiddenFrame('Session'),
    connect: port => expose<PageApi>({}, { transport: port }),
    appOrigin: location.origin,
    key: () => crypto.randomUUID(),
  },
)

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
  inPage: async site => site === 'tapas' && await detectBackend() === 'extension' ? tapasInPage : undefined,
})

export const sessionResolvers: SiteSessionResolvers = {
  ...resolvers,
  // what a read of a Tapas episode on the session says of its log in is remembered, as a tracker's answers are
  call: async (site, method, arg, options) => {
    if (site === 'simkl' && turnedOff(site)) return { kind: 'response', response: { kind: 'disabled' } }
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
    if (site === 'simkl' && method === 'whoami' && result.kind === 'response') recordSessionAnswer(siteStatuses, 'simkl', result.response)
    return result
  },
}

// a site signed in to or out of in another document of this browser is read again here: the player runs
// in the embed's own document, and its sign in connects Crunchyroll from there
sessionSync.onStorage(({ key, oldValue, newValue }) => {
  if (key === null) {
    for (const site of SESSION_SITE_IDS) frames.reload(site)
    return
  }
  const before = connectedSites(oldValue)
  const after = connectedSites(newValue)
  for (const site of [...before, ...after]) {
    if (before.includes(site) !== after.includes(site)) {
      frames.reload(site)
    }
  }
})
sessionSync.onMessage(site => {
  frames.reload(site)
})

const trackerConnection = () => ({ frames, connections, useExisting: isExtensionExposed() })

/** Opens anilist.co's sign-in page in an FKN window. Call it directly in the click handler. */
export const signInToAniList = (): Promise<WindowSignIn> =>
  signInAndConnect(
    'anilist',
    () => signInThroughWindow({
      url: ANILIST_LOGIN_URL,
      domains: ANILIST_DOMAINS,
      permissions: [{ category: 'evaluation', reason: ANILIST_REASON }],
      isSignedIn: login => anilistSignedIn(login, anilistPageScript),
    }),
    trackerConnection(),
  ).then(rememberSignIn(siteStatuses, 'anilist'))

/** Opens myanimelist.net's sign-in page in an FKN window. Call it directly in the click handler. */
export const signInToMyAnimeList = (): Promise<WindowSignIn> =>
  signInAndConnect(
    'mal',
    () => signInThroughWindow({
      url: MAL_LOGIN_URL,
      domains: MAL_DOMAINS,
      permissions: [{ category: 'evaluation', reason: MAL_REASON }],
      width: MAL_WINDOW_WIDTH,
      isSignedIn: login => malSignedIn(login, malPageScript),
    }),
    trackerConnection(),
  ).then(rememberSignIn(siteStatuses, 'mal'))

/** Open Simkl's own profile link from the click that connects the tracker. */
export const signInToSimkl = (): Promise<WindowSignIn> =>
  signInAndConnect(
    'simkl',
    () => signInThroughWindow({
      url: SIMKL_LOGIN_URL,
      domains: SIMKL_DOMAINS,
      permissions: [{ category: 'evaluation', reason: SIMKL_REASON }],
      isSignedIn: simklSignedIn,
    }),
    trackerConnection(),
  ).then(rememberSignIn(siteStatuses, 'simkl'))

/** Opens Crunchyroll's sign-in page in an FKN window. Call it directly in the click handler. */
export const signInToCrunchyroll = (): Promise<WindowSignIn> =>
  signInAndConnect(
    CRUNCHYROLL_TRACKER_ID,
    () => signInThroughWindow({
      url: CRUNCHYROLL_LOGIN_URL,
      domains: CRUNCHYROLL_DOMAINS,
      permissions: [{ category: 'evaluation', reason: CRUNCHYROLL_REASON }],
      isSignedIn: crunchyrollSignedIn,
    }),
    trackerConnection(),
  ).then(rememberSignIn(siteStatuses, 'crunchyroll'))

/** Opens app.trakt.tv in an FKN window and drives Trakt login and Google assists. Call it directly in the click handler. */
export const signInToTrakt = (): Promise<WindowSignIn> => {
  rotateTraktSessionGen()
  return signInAndConnect(
    'trakt',
    () => signInWithAdapter(createTraktAuthAdapter()),
    trackerConnection(),
  ).then(rememberSignIn(siteStatuses, 'trakt'))
}

/** The sign in each tracker offers, by tracker id, for a tracker that answers SIGNED_OUT. */
export const trackerSignIns: Record<string, () => Promise<WindowSignIn>> = {
  anilist: signInToAniList,
  mal: signInToMyAnimeList,
  simkl: signInToSimkl,
  trakt: signInToTrakt,
  [CRUNCHYROLL_TRACKER_ID]: signInToCrunchyroll,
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

/**
 * Opens Tapas's own log in page in an FKN window, for the episode `id` (`en.solo_leveling_comic-2099909`), which Tapas
 * returns to once logged in, or with the FKN extension a plain popup on it, which the viewer closes; whatever its end
 * but a blocked one, Tapas is connected here and its session frame loads afresh, as a tracker's site after its sign
 * in. Call it directly in the click handler. Throws for an id naming no episode.
 */
export const logInToTapas = (id: string): Promise<WindowSignIn> =>
  signInAndConnect('tapas', () => isExtensionExposed() ? popupOn(createTapasLoginAdapter(id).entryUrl) : signInWithAdapter(createTapasLoginAdapter(id)), { frames, connections, useExisting: true })
    .then(rememberSignIn(siteStatuses, 'tapas'))

/**
 * Opens the episode `id`'s own Tapas page in an FKN window, where Tapas offers its own unlock, or with the FKN
 * extension a plain popup on it; the window ends once the page lists the episode's pictures, and whatever its end but a
 * blocked one, Tapas's session frame then loads afresh. Stub presses nothing there, and connects nothing: the reader
 * offers it only while Tapas is connected here. Call it directly in the click handler. Throws for an id naming no
 * episode.
 */
export const unlockOnTapas = (id: string): Promise<WindowSignIn> =>
  (isExtensionExposed() ? popupOn(createTapasUnlockAdapter(id).entryUrl) : signInWithAdapter(createTapasUnlockAdapter(id))).then(outcome => {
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
  signInAndConnect('tapas', () => signInWithAdapter(createTapasLoginAdapter(SIGN_IN_EPISODE)), trackerConnection())
    .then(rememberSignIn(siteStatuses, 'tapas'))

/** The sites stub reaches with the viewer's own session and whose card in Settings signs in and out, by stub's name for them. */
export type TrackerSite = 'anilist' | 'mal' | 'simkl' | 'trakt' | 'tapas'

const SITE_DOMAINS: Record<TrackerSite, string[]> = {
  anilist: ANILIST_DOMAINS, mal: MAL_DOMAINS, simkl: SIMKL_SIGN_OUT_DOMAINS, trakt: TRAKT_SIGN_OUT_DOMAINS, tapas: TAPAS_SIGN_OUT_DOMAINS,
}

/**
 * Whether the viewer signed in to the site through stub on this device, named by stub's name for it, which is its
 * tracker's id, Crunchyroll's too. Until then that tracker answers SIGNED_OUT without asking the site.
 */
export const isSiteConnected = (site: string): boolean => connections.isConnected(site)

/** Called after every sign in to the site and every sign out of it. */
export const watchSite = (site: TrackerSite, listener: () => void): (() => void) => frames.watch(site, listener)

/**
 * Stops stub reaching the site with the viewer's session on this device, at once, and on the cloud then
 * removes the site's cookies from FKN's jar (`clearCloudCookies`) and remembers the site as signed out.
 * Rejects when that removal failed; the site is disconnected here either way. With the extension the
 * session is the browser's own and stays.
 */
export const signOutOfSite = async (site: TrackerSite, backend: FknBackend): Promise<void> => {
  if (site === 'trakt') rotateTraktSessionGen()
  await frames.ifAttached(site, async api => {
    await (api as { clearSession?: () => Promise<void> }).clearSession?.()
  })
  disconnectAndReload(site, { frames, connections })
  if (backend !== 'cloud') return
  await clearCloudCookies(SITE_DOMAINS[site])
  siteStatuses.recordSignOut(site)
}

/**
 * Crunchyroll's sign out on the cloud: as `signOutOfSite`, the tracker stops reaching it at once, then
 * its cookies leave FKN's jar and it is remembered as signed out. Rejects when that removal failed.
 */
export const signOutOfCrunchyroll = async (): Promise<void> => {
  disconnectAndReload(CRUNCHYROLL_TRACKER_ID, { frames, connections })
  await clearCloudCookies(CRUNCHYROLL_DOMAINS)
  siteStatuses.recordSignOut('crunchyroll')
}
