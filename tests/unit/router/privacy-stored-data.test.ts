// What stub keeps per viewer, as the privacy page lists it: every key stub writes is named, and every
// item says where it is kept and for how long.
import { readFileSync, readdirSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, test } from 'vite-plus/test'

import { COMPACT_PREFS_KEY } from '../../../src/tracking/compact-prefs'
import { TRAKT_SESSION_GEN_KEY } from '../../../src/sources/trakt/session'
import { CONNECTED_KEY } from '../../../src/tracking/connections'
import { FIRST_PERMISSIONS_KEY } from '../../../src/tracking/permission-batch'
import { SITE_STATUS_KEY } from '../../../src/tracking/site-status'
import { DISPLAY_MODE_KEY } from '../../../src/router/search/display'
import { WIDGET_CALENDAR_KEY } from '../../../src/widget-calendar/preferences'
import { HOME_DISCOVERY_KEY } from '../../../src/router/home/discovery-setting'
import { CALENDAR_FILTER_KEY } from '../../../src/router/calendar/filter'
import { PHONE_AIRINGS_KEY } from '../../../src/router/calendar/phone-airings'
import { ACCOUNT_PLUGINS_KEY, ACCOUNT_VALUES_KEY, ENABLED_PLUGINS_KEY, PLUGIN_VALUES_KEY, TAB_VALUES_KEY } from '../../../src/plugin-list'
import { CARRIED_LANGUAGE_KEY, LANGUAGE_KEY } from '../../../src/i18n/languages'
import { ACCOUNT_SETTINGS_KEY } from '../../../src/settings-store'
import { COUNTRY_KEY } from '../../../src/sources/country'
import { DISABLED_SOURCES_KEY } from '../../../src/sources/disabled-sources'
import { HIDDEN_ICONS_KEY } from '../../../src/sources/hidden-icons'
import { MERGE_ORDER_KEY } from '../../../src/sources/merge-order'
import { PLAY_ORDER_KEY } from '../../../src/sources/play-order'
import { PARTY_NAME_KEY, PARTY_OWNER_KEY, PARTY_SESSION_KEY } from '../../../src/party/store'
import { UPDATE_RELOADS_KEY } from '../../../src/update/gate'
import { PLAYER_VOLUME_KEY } from '../../../src/utils/player-volume'
import { ALWAYS_SUBTITLES_KEY, AUDIO_LANGUAGE_KEY, SUBTITLE_LANGUAGE_KEY } from '../../../src/utils/track-languages'
import { AUTOMATIC_COMPLETION_KEY } from '../../../src/utils/automatic-completion'
import { AUTOPLAY_KEY } from '../../../src/utils/autoplay'
import { AUTO_SKIP_KEY, SKIP_FILLER_KEY } from '../../../src/utils/episode-skips'
import { MISSED_SEQUELS_KEY } from '../../../src/router/home/sequels-setting'
import { HIDE_EPISODE_SPOILERS_KEY } from '../../../src/utils/episode-spoilers'
import { THEME_KEY, UI_SIZE_KEY } from '../../../src/utils/appearance'
import { SHOW_ADULT_TITLES_KEY } from '../../../src/utils/adult-titles'
import { GAMEPAD_KEY, HISTORY_BUTTONS_KEY } from '../../../src/utils/navigation-preferences'
import { TITLE_LANGUAGE_KEY } from '../../../src/utils/title-preference'
import { BLUR_EPISODE_SCORES_KEY } from '../../../src/utils/blur-episode-scores'
import { OPEN_IN_NEW_TAB_KEY } from '../../../src/utils/open-in-new-tab'
import { WATCH_SOURCE_VIEW_KEY } from '../../../src/utils/watch-source-view'
import { CHAPTER_VIEW_KEY } from '../../../src/utils/chapter-view'
import { READER_AMBIENT_KEY, READER_DISPLAY_KEY, READER_MODE_KEY, READER_WIDTH_KEY } from '../../../src/utils/reader-view'
import { AUTO_PAUSE_KEY } from '../../../src/tracking/auto-pause-setting'
import { CONTINUE_WATCHING_KEY, KEPT_WATCH_CARDS } from '../../../src/utils/watch-card-data'
import { ACCOUNT_POSITIONS_KEY, KEPT_POSITIONS, READER_POSITIONS_KEY, WATCH_POSITIONS_KEY } from '../../../src/utils/watch-positions'
import { SOCIAL_CATEGORIES_KEY, SOCIAL_NEVER_KEY, DISCORD_PARTY_KEY } from '../../../src/social/choices'
import { STORED } from '../../../src/router/privacy/stored-data'

const byId = (id: string) => {
  const item = STORED.find(candidate => candidate.id === id)
  if (!item) throw new Error(`no stored item ${id}`)
  return item
}

describe('what stub keeps per viewer', () => {
  test('the phone schedule cache holds public broadcasts separately from the viewer’s list', () => {
    const airings = byId('phone-airings')
    expect(airings.keys).toEqual({ store: 'local', names: [PHONE_AIRINGS_KEY] })
    expect(airings.what).toContain('public release times, episode numbers and catalogue IDs')
    expect(airings.lasts).toContain('one day')
  })

  test('the device remembers which website prompts to leave until a press', () => {
    const prompts = byId('website-prompts')
    expect(prompts.keys).toEqual({ store: 'local', names: [FIRST_PERMISSIONS_KEY] })
    expect(prompts.what).toContain('FKN checks the actual permissions')
    expect(prompts.lasts).toContain('clear this site')
  })
  test('distinguishes the tracker names from the sign-ins saved by FKN with permission', () => {
    const trackers = byId('calendar-trackers')
    expect(trackers.what).toContain('AniList, MyAnimeList, Simkl, Trakt or Crunchyroll')
    expect(trackers.what).toContain('only the tracker names')
    expect(trackers.what).toContain('only if you select that option on the permission card')
    expect(trackers.where).toContain('encrypted on your device')
    expect(trackers.lasts).toContain('affects this device only')
    expect(trackers.lasts).toContain('Removing Stub’s saved sign-ins in FKN Account clears them together across devices as Stub next connects')
    expect(trackers.lasts).toContain('delete Stub’s FKN data')
    expect(trackers.keys).toBeUndefined()
  })

  test('names each key under the constant its owner writes, so the two cannot drift', () => {
    expect(byId('added-sources').keys).toEqual({ store: 'local', names: [ENABLED_PLUGINS_KEY, ACCOUNT_PLUGINS_KEY] })
    expect(byId('source-settings').keys).toEqual({ store: 'local', names: [PLUGIN_VALUES_KEY, ACCOUNT_VALUES_KEY] })
    expect(byId('tab-source-settings').keys).toEqual({ store: 'session', names: [TAB_VALUES_KEY] })
    expect(byId('interface-size').keys).toEqual({ store: 'local', names: [UI_SIZE_KEY] })
    expect(byId('settings').keys).toEqual({
      store: 'local',
      names: [DISABLED_SOURCES_KEY, HIDDEN_ICONS_KEY, COUNTRY_KEY, LANGUAGE_KEY, TITLE_LANGUAGE_KEY, THEME_KEY, GAMEPAD_KEY, HISTORY_BUTTONS_KEY, SHOW_ADULT_TITLES_KEY, AUTOPLAY_KEY, SKIP_FILLER_KEY, AUTO_SKIP_KEY, AUTOMATIC_COMPLETION_KEY, OPEN_IN_NEW_TAB_KEY, BLUR_EPISODE_SCORES_KEY, HIDE_EPISODE_SPOILERS_KEY, WATCH_SOURCE_VIEW_KEY, CHAPTER_VIEW_KEY, READER_WIDTH_KEY, READER_DISPLAY_KEY, READER_MODE_KEY, READER_AMBIENT_KEY, DISPLAY_MODE_KEY, CALENDAR_FILTER_KEY, HOME_DISCOVERY_KEY, MISSED_SEQUELS_KEY, WIDGET_CALENDAR_KEY, COMPACT_PREFS_KEY, PLAY_ORDER_KEY, MERGE_ORDER_KEY, AUDIO_LANGUAGE_KEY, SUBTITLE_LANGUAGE_KEY, ALWAYS_SUBTITLES_KEY, SOCIAL_CATEGORIES_KEY, SOCIAL_NEVER_KEY, DISCORD_PARTY_KEY, ACCOUNT_SETTINGS_KEY],
    })
    expect(byId('connected-sites').keys).toEqual({ store: 'local', names: [CONNECTED_KEY, TRAKT_SESSION_GEN_KEY] })
    expect(byId('site-status').keys).toEqual({ store: 'local', names: [SITE_STATUS_KEY] })
    expect(byId('player').keys).toEqual({ store: 'local', names: [PLAYER_VOLUME_KEY] })
    expect(byId('auto-pause').keys).toEqual({ store: 'local', names: [AUTO_PAUSE_KEY] })
    expect(byId('positions').keys).toEqual({ store: 'local', names: [WATCH_POSITIONS_KEY, READER_POSITIONS_KEY, CONTINUE_WATCHING_KEY, ACCOUNT_POSITIONS_KEY] })
    expect(byId('party-name').keys).toEqual({ store: 'session', names: [PARTY_NAME_KEY] })
    expect(byId('party-invite').keys).toEqual({ store: 'session', names: [PARTY_SESSION_KEY, PARTY_OWNER_KEY] })
    expect(byId('party-invite').what).toContain('Automatic invitations stay in memory only')
    expect(byId('update-reloads').keys).toEqual({ store: 'session', names: [UPDATE_RELOADS_KEY] })
    expect(byId('language-carried').keys).toEqual({ store: 'session', names: [CARRIED_LANGUAGE_KEY] })
  })

  // what src writes, read from src itself, so a new key anywhere turns this red until the list names it
  test('names every key src writes with setItem, each spelled as a constant the list can import', () => {
    const SRC = join(import.meta.dirname, '../../../src')
    const files = (readdirSync(SRC, { recursive: true }) as string[])
      .filter(file => /\.tsx?$/.test(file))
      .map(file => ({ file, text: readFileSync(join(SRC, file), 'utf-8') }))
    const constants = new Map(files.flatMap(({ text }) => [...text.matchAll(/export const ([A-Z][A-Z0-9_]*) = '([^']*)'/g)].map(([, name, value]) => [name!, value!])))

    const written = files.flatMap(({ file, text }) => [...text.matchAll(/\bsetItem\(\s*([^,)]+?)\s*,/g)].map(([, key]) => ({ at: relative(SRC, join(SRC, file)), key: key! })))
    expect(written.length, 'the scan finds the writes').toBeGreaterThanOrEqual(7)

    const named = STORED.flatMap(item => item.keys?.names ?? [])
    // settings-store writes the caller's key, and utils/watch-positions one of the two its `PositionsKey` allows, both named
    // above; sources/trakt/session-page caches the fallback token inside app.trakt.tv (covered by site-sign-ins)
    for (const { at, key } of written.filter(write => !(['settings-store.ts', 'utils/watch-positions.ts'].includes(write.at) && write.key === 'key') && !(write.at === 'sources/trakt/session-page.ts' && write.key === 'TRAKT_SESSION_CACHE_KEY'))) {
      const value = /^'[^']*'$/.test(key) ? key.slice(1, -1) : constants.get(key)
      expect(value, `${at} writes ${key}, which is not an exported constant`).toBeDefined()
      expect(named, `${at} writes ${key}`).toContain(value)
    }
  })

  test('distinguishes hiding an unlisted title from replacing its saved details and its playback position', () => {
    const { what, lasts } = byId('positions')
    expect(what).toContain('Unlisted titles disappear from the row after one month without playback.')
    expect(lasts).toContain(`${KEPT_POSITIONS} newer entries`)
    expect(lasts).toContain(`${KEPT_WATCH_CARDS} newer titles`)
  })

  test('says where every item lives and how long it lasts', () => {
    for (const item of STORED) {
      expect(item.title, item.id).toBeTruthy()
      expect(item.what, item.id).toBeTruthy()
      expect(item.where, item.id).toBeTruthy()
      expect(item.lasts, item.id).toBeTruthy()
    }
  })

  test('lists the stores kept outside web storage too: the list, the sign-ins, the account', () => {
    expect(STORED.map(item => item.id)).toEqual(expect.arrayContaining(['stub-list', 'site-sign-ins', 'fkn-account', 'fetched']))
    expect(byId('stub-list').where).toContain('this device')
    expect(byId('stub-list').what).toContain('Stub keeps dated progress, status, rewatch and rating changes.')
    expect(byId('stub-list').what).toContain('import dated AniList activity for matching Stub entries without changing your lists or sending history back')
    expect(byId('stub-list').lasts).toContain('History stays until you clear it in Settings under Tracking. Other devices apply the change when they sync.')
    expect(byId('site-sign-ins').what).toContain('fallback copy of the access token Stub keeps there while signed in')
    expect(byId('site-sign-ins').what).toContain('For a saved Trakt sign-in, Stub leaves that cache unused.')
  })

  test('explains automatic tracker copies separately from optional history imports', () => {
    const { what } = byId('stub-list')
    expect(what).toContain('AniList, MyAnimeList, Simkl or Trakt through your FKN account')
    expect(what).toContain('automatically copies list entries and newer updates')
    expect(what).toContain('encrypts the list in this browser')
    expect(what).toContain('Disconnecting a tracker leaves the copy in place. Copying never writes back to a tracker.')
  })

  test('says the player keeps its volume and mute on the device and not its speed, and the languages last picked with the settings', () => {
    expect(byId('player').what).toContain('whether it was muted')
    expect(byId('player').what).toContain('Speed is not kept')
    expect(byId('player').what).not.toContain('language')
    expect(byId('settings').what).toContain('the audio and subtitle languages you picked in Settings or last picked in a player, whether subtitles always show')
  })

  test('names what Post to FKN Social posts among the settings that follow the account', () => {
    expect(byId('settings').what).toContain('and the categories Post to FKN Social posts and the genres and tags it never posts.')
  })

  // HOR-1026 (stub in the viewer's language): the Language setting follows the account as the country does
  test('names the language picked in Settings among the settings', () => {
    expect(byId('settings').what).toContain('the country and the interface and title languages you picked')
    expect(byId('settings').what).toContain('controller navigation and history buttons')
    expect(byId('settings').what).toContain('whether to show adult titles in the catalogue')
    expect(byId('settings').what).toContain('whether Stub marks episodes and movies as watched at 85%')
    expect(byId('settings').what).toContain('episode ratings or unwatched episode details are hidden')
  })

  test("says a removed entry stays in stub's list, with its title and last values", () => {
    expect(byId('stub-list').lasts).toContain('a removed entry stays in it, with its title and last values')
    expect(byId('stub-list').what).toContain("each title's name and cover")
    expect(byId('stub-list').what).toContain('notes, privacy, custom lists and favorite status on AniList')
  })

  test('says what this browser keeps is per address of stub, since each address is its own origin', () => {
    for (const item of STORED.filter(candidate => candidate.keys?.store === 'local')) expect(item.where, item.id).toContain('at this address')
    expect(byId('stub-list').where).toContain('at this address')
  })

  test('says the added sources are kept on the FKN account, encrypted in this browser, until removed or the account is deleted', () => {
    const added = byId('added-sources')
    expect(added.where).toContain("your FKN account's storage while you are signed in, encrypted in this browser before it is stored")
    expect(added.lasts).toContain('Until you remove them')
    expect(added.lasts).toContain("The account's copy is deleted with your FKN account")
    expect(added.lasts).toContain("this browser's copy of it when you sign out")
  })

  test('says a link can add a source, and that a temporary one, or one a link added in the page signed out on, is not kept here', () => {
    expect(byId('added-sources').what).toContain('or that a link you opened named')
    expect(byId('added-sources').what).toContain('A source you make temporary is not kept on this device, and neither are the sources a link added in the page you sign out on: FKN holds them for that tab alone.')
    expect(byId('added-sources').lasts).toContain('A temporary source lasts as long as its tab, and a copy your browser makes of that tab, such as a duplicated tab, takes it along')
  })

  test('says what is entered for a temporary source stays in its tab and never reaches the account', () => {
    const tab = byId('tab-source-settings')
    expect(tab.where).toBe('This tab, in its storage for stub')
    expect(tab.what).toContain('It never reaches your FKN account.')
    expect(tab.lasts).toBe('Until you remove the source or close the tab. A copy your browser makes of the tab takes it along')
  })

  test('says what is entered for a source is kept on the FKN account, encrypted in this browser, and what joins it', () => {
    const kept = byId('source-settings')
    expect(kept.where).toContain("your FKN account's storage while you are signed in, encrypted in this browser before it is stored")
    expect(kept.where, 'and plainly what is not').toContain('not encrypted')
    expect(kept.what).toContain('every stub site and device you sign in on')
    expect(kept.what).toContain('What you entered while signed out joins the next FKN account signed in on this browser, unless that account already set it.')
    expect(kept.lasts).toContain('Until you change it or remove the source, on any site or device')
    expect(kept.lasts).toContain("The account's copy is deleted with your FKN account")
    expect(kept.lasts).toContain("this browser's copy of it when you sign out, or, on a stub site closed at that moment, the next time it opens")
  })

  test('says the settings are kept on the FKN account, encrypted in this browser, until changed or the account is deleted', () => {
    const kept = byId('settings')
    expect(kept.where).toContain("your FKN account's storage while you are signed in, encrypted in this browser before it is stored")
    expect(kept.lasts).toContain('Until you change them')
    expect(kept.lasts).toContain("The account's copy is deleted with your FKN account")
    expect(kept.lasts).toContain("this browser's copy of it when you sign out")
    expect(kept.what).toContain('What you set while signed out joins the next FKN account signed in on this browser, unless that account already set it.')
    expect(kept.what).toContain("how watch sources and a manga's or a webtoon's chapters are shown, how you scroll or turn pages, the reader's width, whether its controls are in a sidebar and whether ambient mode is on, the search layout")
    expect(kept.what).toContain('the play order, the merge order, the audio and subtitle languages')
  })

  test('keeps the volume, the tracking sites and their sign-in states on the device, and names them apart', () => {
    for (const key of [PLAYER_VOLUME_KEY, CONNECTED_KEY, SITE_STATUS_KEY, WATCH_POSITIONS_KEY]) expect(byId('settings').keys!.names, key).not.toContain(key)
    for (const id of ['player', 'connected-sites', 'site-status']) expect(byId(id).where, id).not.toContain('FKN account')
  })

  test('says where you stopped is kept on the FKN account, encrypted in this browser, with when, and what joins it', () => {
    const kept = byId('positions')
    expect(kept.where).toContain("your FKN account's storage while you are signed in, encrypted in this browser before it is stored")
    expect(kept.what).toContain('when you stopped')
    expect(kept.what).toContain('every stub site and device you sign in on')
    expect(kept.what).toContain('Those kept while signed out join the next FKN account signed in on this browser.')
    expect(kept.lasts).toContain("The account's copy is deleted with your FKN account")
    expect(kept.lasts).toContain("this browser's copy of it when you sign out")
  })

  // the owner's words of 2026-12-12, right after the episodes' numbers
  test("says each chapter read in stub's reader keeps its place under its own address, apart from the episodes", () => {
    expect(byId('positions').what).toContain("episodes each. The same is kept for each chapter you read in stub's reader, under that chapter's own address: how far down you stopped, or when you finished it. Chapters are kept apart from episodes: the 600 newest points and the 600 newest finished chapters. Signed in to FKN")
  })

  test('says the sources added while signed out join the next FKN account signed in here', () => {
    expect(byId('added-sources').what).toContain('Sources added while signed out join the list of the next FKN account signed in on this browser.')
  })

  // with the extension stub offers no Crunchyroll sign out, so a sign out is not the only way it goes; Tapas joined the
  // list once stub's reader logs in to it (APP-1407), the row named for every site, no longer the trackers alone
  test('names every site a sign in through stub connects, Crunchyroll and Tapas included, and how its entry goes without a sign out', () => {
    expect(byId('connected-sites').what).toContain('AniList, MyAnimeList, Simkl, Trakt, Crunchyroll and Tapas')
    expect(byId('connected-sites').lasts).toContain("or clear this site's data in your browser")
  })

  // the words proposed to the owner for Tapas's log in (APP-1407), each row's in full
  test('names Tapas among the connected sites, the sign-in states and the sessions stub reads with', () => {
    expect(byId('connected-sites').title).toBe('Connected sites')
    expect(byId('connected-sites').what).toBe('Which of AniList, MyAnimeList, Simkl, Trakt, Crunchyroll and Tapas you connected locally on this device, and a random session marker for Trakt so a signed-out fallback token is never reused.')
    expect(byId('site-status').what).toBe('Whether you were signed in to Crunchyroll, Prime Video, Tapas, AniList, MyAnimeList, Simkl and Trakt when stub last learned it, when, and whether you were signed in to it on this browser before. Never your name there.')
    expect(byId('site-sign-ins').what).toBe("Stub uses the cookies that Crunchyroll, Prime Video, Tapas, AniList, MyAnimeList, Simkl and Trakt set. For a local Trakt connection, Stub can also use the sign-in Trakt's own page keeps in its storage and a fallback copy of the access token Stub keeps there while signed in. For a saved Trakt sign-in, Stub leaves that cache unused.")
    expect(byId('site-sign-ins').where).toContain('If you allow it, FKN also keeps an encrypted copy of the tracker’s cookies for Stub in your account.')
    expect(byId('site-sign-ins').where).toContain('These can include site preferences.')
  })

  test('the sign-in states keep no account name', () => {
    expect(byId('site-status').what).toContain('Never your name there')
  })
})
