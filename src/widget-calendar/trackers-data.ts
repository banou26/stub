// The Trackers page's rules as data: which rows it draws, what each says and which control it offers. Type imports
// alone, so every rule is pinned under vitest.

import type { Said } from '../i18n/said'
import type { FknBackend } from '../utils/fkn-backend'

/** The trackers whose list My list reads and whose sign-in the app's Settings offers, by their id, in the page's order. */
export const TRACKERS = ['anilist', 'mal', 'simkl', 'trakt'] as const

export type TrackerId = typeof TRACKERS[number]

/**
 * Whether a calendar of `categories` shows books alone, and so reads only the reading lists, in which Simkl answers for
 * no viewer: its row is left out then.
 */
export const booksAlone = (categories: readonly string[]) => categories.every(category => category === 'MANGA' || category === 'WEBTOONS')

/** Each tracker's name, and Stub's: a name, the same in every language, until its list answers with its own. */
const NAMES: Record<TrackerId | 'stub', string> = { anilist: 'AniList', mal: 'MyAnimeList', simkl: 'Simkl', trakt: 'Trakt', stub: 'Stub' }

/** A tracker's list as the widget's lists answer it. */
export type TrackerList = {
  state: string
  tracker: { id: string, name: string, icon?: string | null, signedIn?: boolean, account?: Said | null }
}

/**
 * Where a row stands: `not-connected` until the viewer signed in to it through the app on this device, `loading` while
 * its list is read, `signed-out` when its site says nobody is signed in, `unread` when its list could not be read,
 * `signed-in` when it is read and names no account, `account` when it names one (Stub's: This device or FKN account).
 */
export type TrackerState = 'not-connected' | 'loading' | 'signed-out' | 'unread' | 'signed-in' | 'account'

/** What a row's control does in the app, by the app's own word for it: Sign in or Connect. */
export type TrackerControl = 'sign-in' | 'connect'

export type TrackerRow = {
  id: TrackerId | 'stub'
  name: string
  /** The list's icon where it is a data: address, drawn with no request; else none, and the row draws a letter. */
  icon?: string
  state: TrackerState
  account?: Said
  control?: TrackerControl
}

const stateOf = (list: TrackerList | undefined): TrackerState =>
  !list || list.state === 'LOADING' ? 'loading'
  : list.state === 'ERROR' || list.state === 'PAUSED' ? 'unread'
  : list.state === 'SIGNED_OUT' || list.tracker.signedIn === false ? 'signed-out'
  : list.tracker.account ? 'account' : 'signed-in'

/**
 * The page's rows: AniList, MyAnimeList, Simkl where `simkl` keeps it, Trakt, each where the site `asks` it,
 * then Stub's own list. A tracker is not connected until `connected` says so, whatever its list answers; a connected
 * one stands where its list in `lists` says. The control follows the app's card: a tracker not connected offers Sign in
 * on the cloud and Connect with the extension, none until the `backend` is known; one signed out offers Sign in on the
 * cloud and none with the extension, whose card only links to the site; one signed in, loading or unread offers none,
 * and Stub's row never does, since signing out stays in the app.
 */
export const trackerRows = ({ lists, connected, simkl, asks = () => true, backend }: {
  lists?: readonly TrackerList[] | null, connected: (id: TrackerId) => boolean, simkl: boolean, asks?: (id: TrackerId) => boolean,
  backend?: FknBackend,
}): TrackerRow[] => {
  const listOf = (id: string) => lists?.find(list => list.tracker.id === id)
  const row = (id: TrackerId | 'stub'): TrackerRow => {
    const list = listOf(id)
    // AniList's, MyAnimeList's and Simkl's icons are on their own sites: a request to each, made only because the
    // page opened
    const icon = list?.tracker.icon?.startsWith('data:') ? list.tracker.icon : undefined
    const named = { id, name: list?.tracker.name || NAMES[id], icon }
    if (id !== 'stub' && !connected(id)) {
      return { ...named, state: 'not-connected', control: backend === 'cloud' ? 'sign-in' : backend === 'extension' ? 'connect' : undefined }
    }
    const state = stateOf(list)
    return {
      ...named, state,
      ...state === 'account' ? { account: list!.tracker.account! } : {},
      ...state === 'signed-out' && id !== 'stub' && backend === 'cloud' ? { control: 'sign-in' as const } : {},
    }
  }
  return [...TRACKERS.filter(id => asks(id) && (id !== 'simkl' || simkl)).map(row), row('stub')]
}
