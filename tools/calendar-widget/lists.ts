// The trackers' lists of the Trackers page's pictures, in place of src/widget-calendar/tracker-lists.ts in a build of
// build.mjs --lists: AniList read with an invented account, MyAnimeList signed out, Simkl and Trakt as their lists answer
// before a sign in, and Stub's own list on this device. A picture's job connects the trackers it names (stub.sessions),
// which no picture signs in to. Never part of the widget.
import { STUB_ICON } from '../../src/sources/stub/icon'
import { TRAKT_ICON } from '../../src/sources/trakt/icon'

const LISTS = [
  { state: 'LISTED', tracker: { id: 'anilist', name: 'AniList', icon: 'https://anilist.co/img/icons/favicon-32x32.png', signedIn: true, account: 'paper.lantern' } },
  { state: 'SIGNED_OUT', tracker: { id: 'mal', name: 'MyAnimeList', icon: 'https://cdn.myanimelist.net/images/favicon.ico', signedIn: false, account: null } },
  { state: 'SIGNED_OUT', tracker: { id: 'simkl', name: 'Simkl', icon: 'https://simkl.com/favicon.ico', signedIn: false, account: null } },
  { state: 'SIGNED_OUT', tracker: { id: 'trakt', name: 'Trakt', icon: TRAKT_ICON, signedIn: false, account: null } },
  { state: 'LISTED', tracker: { id: 'stub', name: 'Stub', icon: STUB_ICON, signedIn: true, account: { message: 'This device' } } },
]

export const useTrackerLists = () => LISTS
