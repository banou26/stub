// What stub keeps per viewer, where, and for how long, as the privacy page lists it. Its keys are taken
// from the modules that write or list them, so the list cannot drift from what is written.

import { CARRIED_LANGUAGE_KEY } from '../../i18n/languages'
import { PARTY_NAME_KEY, PARTY_OWNER_KEY, PARTY_SESSION_KEY } from '../../party/store'
import { UPDATE_RELOADS_KEY } from '../../update/gate'
import { ACCOUNT_PLUGINS_KEY, ACCOUNT_VALUES_KEY, ENABLED_PLUGINS_KEY, PLUGIN_VALUES_KEY, TAB_VALUES_KEY } from '../../plugin-list'
import { ACCOUNT_SETTINGS_KEY } from '../../settings-store'
import { SETTINGS_KEYS } from '../../settings-sync'
import { CANDIDATE_KEY, INTERFACE_KEY } from '../../interfaces/choice'
import { AUTO_PAUSE_KEY } from '../../tracking/auto-pause-setting'
import { CONTINUE_WATCHING_KEY, KEPT_WATCH_CARDS } from '../../utils/watch-card-data'
import { CONNECTED_KEY } from '../../tracking/connections'
import { FIRST_PERMISSIONS_KEY } from '../../tracking/permission-batch'
import { SITE_STATUS_KEY } from '../../tracking/site-status'
import { TRAKT_SESSION_GEN_KEY } from '../../sources/trakt/session'
import { UI_SIZE_KEY } from '../../utils/appearance'
import { PLAYER_VOLUME_KEY } from '../../utils/player-volume'
import { ACCOUNT_POSITIONS_KEY, KEPT_POSITIONS, READER_POSITIONS_KEY, WATCH_POSITIONS_KEY } from '../../utils/watch-positions'
import { RECOMMENDED_KEY } from '../home/recommended'
import { EPISODE_ALERTS_KEY, EPISODE_TIMES_KEY } from '../home/website-alerts'
import { PHONE_AIRINGS_KEY } from '../calendar/phone-airings'

export type StoredItem = {
  id: string
  title: string
  what: string
  where: string
  lasts: string
  /** The web storage keys the item is, when it is kept there. */
  keys?: { store: 'local' | 'session', names: readonly string[] }
}

const LOCAL = 'This browser, in its storage for stub at this address'
const SESSION = 'This tab, in its storage for stub'
const ACCOUNT_COPY = "The account's copy is deleted with your FKN account, and this browser's copy of it when you sign out, or, on a stub site closed at that moment, the next time it opens"

export const STORED: readonly StoredItem[] = [
  {
    id: 'phone-airings',
    title: 'Public anime schedule for phone alerts',
    what: 'AniList’s public release times, episode numbers and catalogue IDs. This copy contains no titles, watch list or viewing progress.',
    where: LOCAL,
    lasts: 'Stub reuses the schedule for one day and replaces it at the next check. Clearing this site’s data removes it.',
    keys: { store: 'local', names: [PHONE_AIRINGS_KEY] },
  },
  {
    id: 'episode-alerts',
    title: 'Website episode alerts',
    what: 'Whether you enabled alerts, plus episode codes and times for upcoming and recently announced episodes. This record contains no titles, links, account details or viewing progress.',
    where: LOCAL,
    lasts: 'Until you stop notifications or clear this site’s data. Stub drops old codes at the next check a day after the episode airs or the alert appears.',
    keys: { store: 'local', names: [EPISODE_ALERTS_KEY, EPISODE_TIMES_KEY] },
  },
  {
    id: 'website-prompts',
    title: 'Website permission prompts',
    what: 'Whether Stub has asked about its built-in websites, which trackers Calendar has asked the browser extension about, and which sites should wait for you to use them before asking again. FKN checks the actual permissions and remembers your choices.',
    where: LOCAL,
    lasts: 'Until you clear this site’s data. Using a site can end its wait.',
    keys: { store: 'local', names: [FIRST_PERMISSIONS_KEY] },
  },
  {
    id: 'added-sources',
    title: 'Added sources',
    what: "The source packages you added from npm or that a link you opened named, installed for stub through FKN. Signed in to FKN, the list is your account's, so every stub site you sign in on gets it. Sources added while signed out join the list of the next FKN account signed in on this browser. A source you make temporary is not kept on this device, and neither are the sources a link added in the page you sign out on: FKN holds them for that tab alone.",
    where: `${LOCAL}, and your FKN account's storage while you are signed in, encrypted in this browser before it is stored`,
    lasts: `Until you remove them. ${ACCOUNT_COPY}. A temporary source lasts as long as its tab, and a copy your browser makes of that tab, such as a duplicated tab, takes it along`,
    keys: { store: 'local', names: [ENABLED_PLUGINS_KEY, ACCOUNT_PLUGINS_KEY] },
  },
  {
    id: 'source-settings',
    title: 'Source settings',
    what: "What you enter in Settings for a source you added, such as a server address or an access key, as you typed it. stub hands it to that source each time the source connects and when you save it, and to no other source. Signed in to FKN, it is your account's, so every stub site and device you sign in on gets it. What you entered while signed out joins the next FKN account signed in on this browser, unless that account already set it.",
    where: `${LOCAL}, not encrypted, and your FKN account's storage while you are signed in, encrypted in this browser before it is stored`,
    lasts: `Until you change it or remove the source, on any site or device. ${ACCOUNT_COPY}`,
    keys: { store: 'local', names: [PLUGIN_VALUES_KEY, ACCOUNT_VALUES_KEY] },
  },
  {
    id: 'tab-source-settings',
    title: 'Temporary source settings',
    what: 'What you enter in Settings for a temporary source, which stub hands to that source alone. It never reaches your FKN account.',
    where: SESSION,
    lasts: 'Until you remove the source or close the tab. A copy your browser makes of the tab takes it along',
    keys: { store: 'session', names: [TAB_VALUES_KEY] },
  },
  {
    id: 'settings',
    title: 'Settings',
    what: "Your choices in Settings and around stub: sources turned off, hidden icons, the country and the interface and title languages you picked, your built-in theme and any colors you imported, controller navigation and history buttons, whether to show adult titles in the catalogue, autoplay, whether to skip filler, repeated themes and recaps, whether Stub marks episodes and movies as watched at 85%, whether episodes open in a new tab, whether episode ratings or unwatched episode details are hidden, how watch sources and a manga's or a webtoon's chapters are shown, how you scroll or turn pages, the reader's width, whether its controls are in a sidebar and whether ambient mode is on, the search layout, what the release calendar shows, whether Coming up, For you and Sequels You Missed appear on Home, the Home widget’s layout, filters and date range, the trackers you chose not to save to and whether you expanded them, the play order, the merge order, the audio and subtitle languages you picked in Settings or last picked in a player, whether subtitles always show, whether Stub starts watch parties and shares invites in your live activity, and the categories Post to FKN Social posts and the genres and tags it never posts. Signed in to FKN, they are your account's, so every stub site and device you sign in on gets them. What you set while signed out joins the next FKN account signed in on this browser, unless that account already set it.",
    where: `${LOCAL}, and your FKN account's storage while you are signed in, encrypted in this browser before it is stored`,
    lasts: `Until you change them. ${ACCOUNT_COPY}`,
    keys: { store: 'local', names: [...SETTINGS_KEYS, ACCOUNT_SETTINGS_KEY] },
  },
  {
    id: 'interface-size',
    title: 'Interface size',
    what: 'The size you confirmed for the built-in interface on this screen.',
    where: LOCAL,
    lasts: 'Until you reset the size or clear the site’s data',
    keys: { store: 'local', names: [UI_SIZE_KEY] },
  },
  {
    id: 'interface-candidate',
    title: 'Interface preview',
    what: 'The address of the last interface you chose to preview, so you can find it after a reload.',
    where: SESSION,
    lasts: 'Until you choose another interface, change accounts or close the tab',
    keys: { store: 'session', names: [CANDIDATE_KEY] },
  },
  {
    id: 'interface',
    title: 'Browsing interface',
    what: 'If you make an interface your default, Stub stores the package name, address and version with an identifier for your local tracker profile.',
    where: LOCAL,
    lasts: 'Until you choose another default, select Use Stub or clear this site’s data',
    keys: { store: 'local', names: [INTERFACE_KEY] },
  },
  {
    id: 'auto-pause',
    title: 'Automatic pause',
    what: 'If you turn this on, Stub checks for new episodes and chapters and can pause inactive titles after one month on your Stub, AniList and MyAnimeList lists. It remembers which local tracker profile opted in.',
    where: LOCAL,
    lasts: 'Until you turn it off or clear this site’s data',
    keys: { store: 'local', names: [AUTO_PAUSE_KEY] },
  },
  {
    id: 'connected-sites',
    title: 'Connected sites',
    what: 'Which of AniList, MyAnimeList, Simkl, Trakt, Crunchyroll and Tapas you connected locally on this device, and a random session marker for Trakt so a signed-out fallback token is never reused.',
    where: LOCAL,
    lasts: "Until you sign out of them, or clear this site's data in your browser",
    keys: { store: 'local', names: [CONNECTED_KEY, TRAKT_SESSION_GEN_KEY] },
  },
  {
    id: 'site-status',
    title: 'Site sign-in states',
    what: 'Whether you were signed in to Crunchyroll, Prime Video, Tapas, AniList, MyAnimeList, Simkl and Trakt when stub last learned it, when, and whether you were signed in to it on this browser before. Never your name there.',
    where: LOCAL,
    lasts: "Until stub learns it again, or you clear this site's data in your browser. That you were signed in before stays through the sign outs stub finds after it, and goes when you sign out in stub's Settings",
    keys: { store: 'local', names: [SITE_STATUS_KEY] },
  },
  {
    id: 'party-name',
    title: 'Party name',
    what: 'The name you gave yourself in a watch party.',
    where: SESSION,
    lasts: 'Until you close the tab',
    keys: { store: 'session', names: [PARTY_NAME_KEY] },
  },
  {
    id: 'party-invite',
    title: 'Party you are in',
    what: 'The invitation and the host’s member ID for a party you started or joined yourself. They let this tab rejoin the same host after a reload. Automatic invitations stay in memory only.',
    where: SESSION,
    lasts: 'Until you leave the party or close the tab',
    keys: { store: 'session', names: [PARTY_SESSION_KEY, PARTY_OWNER_KEY] },
  },
  {
    id: 'update-reloads',
    title: 'Update reloads',
    what: 'When this tab last reloaded by itself onto a new version of stub, so it does so at most twice in five minutes.',
    where: SESSION,
    lasts: 'Until you close the tab',
    keys: { store: 'session', names: [UPDATE_RELOADS_KEY] },
  },
  {
    id: 'language-carried',
    title: 'Language picked while FKN was not answering',
    what: 'The language you picked in Settings while your FKN account could not take it, so the reload that shows it still saves it to your account.',
    where: SESSION,
    lasts: 'Until that reload',
    keys: { store: 'session', names: [CARRIED_LANGUAGE_KEY] },
  },
  {
    id: 'stub-list',
    title: "Stub's list",
    what: "Stub keeps status, progress, scores, repeat counts and dates with each title's name and cover. When you edit an AniList entry, Stub reads and saves its notes, privacy, custom lists and favorite status on AniList. Those fields stay out of the Stub list. When you link AniList, MyAnimeList, Simkl or Trakt through your FKN account, Stub automatically copies list entries and newer updates into your Stub list. It encrypts the list in this browser before saving it to FKN. Disconnecting a tracker leaves the copy in place. Copying never writes back to a tracker. Stub keeps dated progress, status, rewatch and rating changes. You can also import dated AniList activity for matching Stub entries without changing your lists or sending history back.",
    where: "The browser's private files for stub at this address, on this device only, and your FKN account's storage once you use its list",
    lasts: 'As long as the list: a removed entry stays in it, with its title and last values, as a record that it was removed. History stays until you clear it in Settings under Tracking. Other devices apply the change when they sync.',
  },
  {
    id: 'calendar-trackers',
    title: 'Connected trackers',
    what: 'When you sign in to AniList, MyAnimeList, Simkl, Trakt or Crunchyroll through an FKN window while connected to your FKN account, Stub remembers which tracker to ask about your progress. These files hold only the tracker names. FKN saves the sign-in separately, only if you select that option on the permission card.',
    where: 'Your FKN account, encrypted on your device before upload. Sign-ins from your browser through the extension stay in your browser.',
    lasts: 'Signing out of a tracker in Stub affects this device only. Removing Stub’s saved sign-ins in FKN Account clears them together across devices as Stub next connects. The tracker names stay until you delete Stub’s FKN data or your account.',
  },
  {
    id: 'site-sign-ins',
    title: 'Site sign-ins',
    what: "Stub uses the cookies that Crunchyroll, Prime Video, Tapas, AniList, MyAnimeList, Simkl and Trakt set. For a local Trakt connection, Stub can also use the sign-in Trakt's own page keeps in its storage and a fallback copy of the access token Stub keeps there while signed in. For a saved Trakt sign-in, Stub leaves that cache unused.",
    where: 'FKN keeps website sign-ins on this device. If you allow it, FKN also keeps an encrypted copy of the tracker’s cookies for Stub in your account. These can include site preferences. Your browser’s own sign-ins stay in your browser.',
    lasts: "The device copy lasts until you sign out or the session expires. The saved copy stays in your FKN account until you remove it, delete Stub’s data or delete the account. The site may end the session sooner. Signing out clears Trakt’s fallback copy if its session frame is open. Otherwise the session marker invalidates it immediately and Stub clears it at expiry or when you reconnect Trakt.",
  },
  {
    id: 'fkn-account',
    title: 'FKN account',
    what: 'Which FKN account you are signed in with.',
    where: 'FKN, not stub',
    lasts: 'Until you disconnect',
  },
  {
    id: 'player',
    title: 'Player volume',
    what: 'The volume you last left a player at, and whether it was muted, so the next episode starts the same. Speed is not kept.',
    where: LOCAL,
    lasts: "Until you clear this site's data in your browser",
    keys: { store: 'local', names: [PLAYER_VOLUME_KEY] },
  },
  {
    id: 'positions',
    title: 'Where you stopped',
    what: `The point you stopped at in each episode you have not finished, with its length and when you stopped, and when you finished each episode you finished. Each is kept under the source it played on and under up to two catalogue ids of the episode (its AniZip, Kitsu or AniList id, for example), so another device finds it without that source: the ${KEPT_POSITIONS} newest points and the ${KEPT_POSITIONS} newest finished marks are kept, about ${KEPT_POSITIONS / 3} episodes each. The same is kept for each chapter you read in stub's reader, under that chapter's own address: how far down you stopped, or when you finished it. Chapters are kept apart from episodes: the ${KEPT_POSITIONS} newest points and the ${KEPT_POSITIONS} newest finished chapters. Signed in to FKN, they are your account's, so every stub site and device you sign in on resumes there. Those kept while signed out join the next FKN account signed in on this browser. Continue watching also keeps title and episode addresses, source IDs, names, covers, formats and progress for up to ${KEPT_WATCH_CARDS} recent titles. A dated mark replaces the details when you finish or remove a title. Unlisted titles disappear from the row after one month without playback.`,
    where: `${LOCAL}, and your FKN account's storage while you are signed in, encrypted in this browser before it is stored`,
    lasts: `Playback positions stay until ${KEPT_POSITIONS} newer entries replace them. Continue watching keeps each card or its dated mark until ${KEPT_WATCH_CARDS} newer titles replace it. ${ACCOUNT_COPY}`,
    keys: { store: 'local', names: [WATCH_POSITIONS_KEY, READER_POSITIONS_KEY, CONTINUE_WATCHING_KEY, ACCOUNT_POSITIONS_KEY] },
  },
  {
    id: 'recommended',
    title: 'Recommended for you',
    what: 'Recommendations from For you and the AniList IDs used to find them.',
    where: LOCAL,
    lasts: "Home clears the saved answer when it opens. For you reuses it for up to a day for the same shows, then replaces it on the next successful request. You can also clear this site's data in your browser",
    keys: { store: 'local', names: [RECOMMENDED_KEY] },
  },
  {
    id: 'fetched',
    title: 'Titles, artwork and streams',
    what: 'What Stub fetched to show you, including summaries of up to 50 recent titles for browsing while offline. The recent titles clear when you switch accounts.',
    where: 'Memory, in this tab',
    lasts: 'Until you refresh or close the tab',
  },
]
