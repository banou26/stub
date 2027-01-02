// The settings following the viewer's FKN account across stub's sites and devices. FKN is faked at
// @fkn/lib's surface (./tracking/fkn-fake.ts) and reached through the tracker's real adapter, as
// ./plugin-sync.test.ts does.
import { afterEach, describe, expect, test, vi } from 'vite-plus/test'

import type { FknStorage } from '../../src/tracking/fkn-cloud'

import { SETTINGS_KEYS, SETTINGS_PATH, settingsSync } from '../../src/settings-sync'
import { ACCOUNT_SETTINGS_KEY, createSettings, settings as pageSettings } from '../../src/settings-store'
import { DISABLED_SOURCES_KEY as OFF, readDisabledSources, watchDisabledSources } from '../../src/sources/disabled-sources'
import { HIDDEN_ICONS_KEY as ICONS, readHiddenIcons } from '../../src/sources/hidden-icons'
import { MERGE_ORDER_KEY as MERGE } from '../../src/sources/merge-order'
import { PLAY_ORDER_KEY as PLAY, readPlayOrder } from '../../src/sources/play-order'
import { AUTOMATIC_COMPLETION_KEY } from '../../src/utils/automatic-completion'
import { AUTOPLAY_KEY as AUTOPLAY, readAutoplay, watchAutoplay } from '../../src/utils/autoplay'
import { BLUR_EPISODE_SCORES_KEY as BLUR_EPISODE_SCORES, readBlurEpisodeScores, watchBlurEpisodeScores } from '../../src/utils/blur-episode-scores'
import { TITLE_LANGUAGE_KEY } from '../../src/utils/title-preference'
import { THEME_KEY } from '../../src/utils/appearance'
import { SHOW_ADULT_TITLES_KEY } from '../../src/utils/adult-titles'
import { GAMEPAD_KEY, HISTORY_BUTTONS_KEY } from '../../src/utils/navigation-preferences'
import { AUTO_SKIP_KEY, SKIP_FILLER_KEY } from '../../src/utils/episode-skips'
import { MISSED_SEQUELS_KEY } from '../../src/router/home/sequels-setting'
import { HIDE_EPISODE_SPOILERS_KEY } from '../../src/utils/episode-spoilers'
import { OPEN_IN_NEW_TAB_KEY as OPEN_NEW_TAB, readOpenInNewTab, watchOpenInNewTab } from '../../src/utils/open-in-new-tab'
import { readWatchSourceView, WATCH_SOURCE_VIEW_KEY as WATCH_SOURCE_VIEW, watchWatchSourceView } from '../../src/utils/watch-source-view'
import { PLAYER_VOLUME_KEY as VOLUME } from '../../src/utils/player-volume'
import { ALWAYS_SUBTITLES_KEY as ALWAYS, AUDIO_LANGUAGE_KEY as AUDIO, SUBTITLE_LANGUAGE_KEY as SUBTITLES, keepAlwaysSubtitles, keepAudioLanguage, keepSubtitleLanguage, readTrackLanguages } from '../../src/utils/track-languages'
import { COUNTRY_KEY as COUNTRY, readPickedCountry } from '../../src/sources/country'
import { CARRIED_LANGUAGE_KEY, LANGUAGE_KEY as LANGUAGE, pickLanguage, readPickedLanguage, resumeLanguagePick } from '../../src/i18n/languages'
import { DISPLAY_MODE_KEY, readDisplayMode } from '../../src/router/search/display'
import { COMPACT_PREFS_KEY, viewerPrefs } from '../../src/tracking/compact-prefs'
import { SOCIAL_CATEGORIES_KEY as POSTED, SOCIAL_NEVER_KEY as NEVER, DISCORD_PARTY_KEY } from '../../src/social/choices'
import { READER_AMBIENT_KEY as READER_AMBIENT, READER_DISPLAY_KEY as READER_DISPLAY, READER_MODE_KEY as READER_MODE, READER_WIDTH_KEY as READER_WIDTH } from '../../src/utils/reader-view'
import { fknTrackerCloud } from '../../src/tracking/fkn-cloud'
import { fknWorld, mutex } from './tracking/fkn-fake'

type World = ReturnType<typeof fknWorld>
type Browser = ReturnType<World['browser']>

const memoryStorage = () => {
  const items = new Map<string, string>()
  return {
    items,
    storage: {
      getItem: (key: string) => items.get(key) ?? null,
      setItem: (key: string, value: string) => { items.set(key, value) },
      removeItem: (key: string) => { items.delete(key) },
    },
  }
}

/** A tab of one of stub's sites in `browser`: the site's storage and lock, which its tabs share, and the tab's own @fkn/lib realm. */
const tab = (browser: Browser, shared = { ...memoryStorage(), lock: mutex() }, wrap = (lib: FknStorage) => lib, keys?: readonly string[]) => {
  const realm = browser.realm()
  const settings = createSettings(() => shared.storage)
  const heard: string[] = []
  for (const key of SETTINGS_KEYS) settings.watch(key, () => heard.push(key))
  const sync = settingsSync({ settings, cloud: fknTrackerCloud(wrap(realm.lib), { timeoutMs: 20 }), onAccountChange: realm.onChange, lock: shared.lock, keys })
  // a write queues a step; the test waits for it, which the page never has to
  const set = async (key: string, value: string | null) => {
    if (value === null) settings.removeItem(key)
    else settings.setItem(key, value)
    await sync.check()
  }
  return { items: shared.items, settings, sync, set, heard }
}

/** One of stub's sites open in `browser`, in one tab. */
const site = (browser: Browser, wrap?: (lib: FknStorage) => FknStorage) => tab(browser, undefined, wrap)

const fileOf = (world: World, account: string): unknown => {
  const file = world.storageOf(account).get(SETTINGS_PATH)
  return file && JSON.parse(file.text)
}
const holds = (world: World, account: string, values: Record<string, string | null>) =>
  world.storageOf(account).set(SETTINGS_PATH, { text: JSON.stringify(values), updatedAt: new Date(0).toISOString() })
// the step an account change queues, which nothing awaits
const settle = () => new Promise(resolve => setTimeout(resolve, 50))

describe('settings on the FKN account', () => {
  test.each(['locked', 'offline'])('switching accounts while %s immediately drops the previous viewer’s preferences', async reason => {
    const world = fknWorld()
    holds(world, 'alice', { [TITLE_LANGUAGE_KEY]: 'jp', [GAMEPAD_KEY]: 'on', [HISTORY_BUTTONS_KEY]: 'on', [SHOW_ADULT_TITLES_KEY]: 'on', [THEME_KEY]: '{"name":"light"}', [AUTOMATIC_COMPLETION_KEY]: 'off' })
    holds(world, 'bob', { [TITLE_LANGUAGE_KEY]: 'jp-en' })
    const browser = world.browser({ account: 'alice', locked: reason === 'locked' ? ['bob'] : [] })
    const viewer = site(browser)
    await viewer.sync.check()
    expect(viewer.settings.getItem(TITLE_LANGUAGE_KEY)).toBe('jp')
    expect(viewer.settings.getItem(AUTOMATIC_COMPLETION_KEY)).toBe('off')
    expect(viewer.settings.getItem(SHOW_ADULT_TITLES_KEY)).toBe('on')
    viewer.heard.length = 0
    if (reason === 'offline') browser.state.reachable = false
    browser.account.signIn('bob')
    expect(viewer.settings.getItem(TITLE_LANGUAGE_KEY)).toBeNull()
    expect(viewer.settings.getItem(GAMEPAD_KEY)).toBeNull()
    expect(viewer.settings.getItem(AUTOMATIC_COMPLETION_KEY)).toBeNull()
    expect(viewer.heard).toContain(AUTOMATIC_COMPLETION_KEY)
    expect(viewer.settings.getItem(SHOW_ADULT_TITLES_KEY)).toBeNull()
    expect(viewer.settings.getItem(THEME_KEY)).toBeNull()
    expect(viewer.heard).toContain(THEME_KEY)
    expect(viewer.heard).toContain(SHOW_ADULT_TITLES_KEY)
    expect(viewer.heard).toContain(GAMEPAD_KEY)
    await viewer.sync.check()
    expect(viewer.settings.getItem(HISTORY_BUTTONS_KEY)).toBeNull()
    expect(browser.state.cards).toBe(0)
    browser.state.reachable = true
    if (reason === 'locked') await browser.account.unlock()
    await viewer.sync.check()
    expect(viewer.settings.getItem(TITLE_LANGUAGE_KEY)).toBe('jp-en')
    expect(browser.state.writes).toHaveLength(0)
  })

  test('title, playback, spoiler and navigation choices follow the active account, including a return to defaults', async () => {
    const world = fknWorld()
    const from = site(world.browser({ account: 'alice' }))
    const to = site(world.browser({ account: 'alice' }))
    const other = site(world.browser({ account: 'bob' }))
    await from.sync.check()
    const preferences = {
      [TITLE_LANGUAGE_KEY]: 'jp', [HIDE_EPISODE_SPOILERS_KEY]: 'on', [HISTORY_BUTTONS_KEY]: 'on', [SHOW_ADULT_TITLES_KEY]: 'on', [THEME_KEY]: '{"name":"light"}', [GAMEPAD_KEY]: 'on',
      [AUTO_SKIP_KEY]: 'on', [SKIP_FILLER_KEY]: 'on', [MISSED_SEQUELS_KEY]: 'on', [AUTOMATIC_COMPLETION_KEY]: 'off',
    }
    for (const [key, value] of Object.entries(preferences)) await from.set(key, value)
    await to.sync.check()
    await other.sync.check()
    for (const [key, value] of Object.entries(preferences)) {
      expect(to.settings.getItem(key)).toBe(value)
      expect(other.settings.getItem(key)).toBeNull()
      await to.set(key, null)
    }
    await from.sync.check()
    for (const key of Object.keys(preferences)) expect(from.settings.getItem(key)).toBeNull()
  })

  test('a source turned off on one site is off on every other site and device signed in to the account', async () => {
    const world = fknWorld()
    const anime = site(world.browser({ account: 'alice' }))
    await anime.sync.check()
    await anime.set(OFF, '["simkl"]')
    expect(fileOf(world, 'alice')).toEqual({ [OFF]: '["simkl"]' })

    const series = site(world.browser({ account: 'alice' }))
    expect(series.settings.getItem(OFF)).toBe(null)
    await series.sync.check()
    expect(series.settings.getItem(OFF)).toBe('["simkl"]')
    expect(series.heard).toEqual([OFF])
  })

  test('first sign in: this browser fills what the account never set, the account wins the rest, and this browser\'s own leave', async () => {
    const world = fknWorld()
    holds(world, 'alice', { [COUNTRY]: 'JP' })
    const browser = world.browser()
    const anime = site(browser)
    await anime.set(COUNTRY, 'GB')
    await anime.set(AUTOPLAY, 'off')
    expect(browser.state.writes).toEqual([])

    browser.account.signIn('alice')
    await anime.sync.check()
    expect(fileOf(world, 'alice')).toEqual({ [COUNTRY]: 'JP', [AUTOPLAY]: 'off' })
    expect(anime.settings.getItem(COUNTRY)).toBe('JP')
    expect(anime.items.has(COUNTRY)).toBe(false)
    expect(anime.items.has(AUTOPLAY)).toBe(false)

    browser.account.signOut()
    await anime.sync.check()
    expect(anime.items.has(ACCOUNT_SETTINGS_KEY), 'the account\'s copy leaves at sign out').toBe(false)
    expect(anime.settings.getItem(COUNTRY), 'back to the default').toBe(null)
    expect(anime.settings.getItem(AUTOPLAY)).toBe(null)
  })

  // the play order is one value too: two orders combined would rank sources neither device put there
  test('at the first sign in the switch lists combine, while a single value keeps the account\'s', async () => {
    const world = fknWorld()
    holds(world, 'alice', { [OFF]: '["trakt","simkl"]', [ICONS]: null, [AUTOPLAY]: null, [PLAY]: '["nf","cr"]' })
    const browser = world.browser()
    const anime = site(browser)
    await anime.set(OFF, '["simkl","anilist"]')
    await anime.set(ICONS, '["nf"]')
    await anime.set(AUTOPLAY, 'off')
    await anime.set(PLAY, '["extsrc"]')
    browser.account.signIn('alice')
    await anime.sync.check()
    expect(fileOf(world, 'alice')).toEqual({ [OFF]: '["trakt","simkl","anilist"]', [ICONS]: '["nf"]', [AUTOPLAY]: null, [PLAY]: '["nf","cr"]' })
    expect(anime.settings.getItem(OFF)).toBe('["trakt","simkl","anilist"]')
    expect(anime.items.has(PLAY), 'this browser\'s own order leaves').toBe(false)
  })

  test('a merge order set on one site is the order on every other site and device signed in to the account', async () => {
    const world = fknWorld()
    const anime = site(world.browser({ account: 'alice' }))
    await anime.sync.check()
    await anime.set(MERGE, '["anilist","mal"]')
    expect(fileOf(world, 'alice')).toEqual({ [MERGE]: '["anilist","mal"]' })

    const series = site(world.browser({ account: 'alice' }))
    await series.sync.check()
    expect(series.settings.getItem(MERGE)).toBe('["anilist","mal"]')
  })

  test('a value set back to its default on one device overrules the other device\'s own value', async () => {
    const world = fknWorld()
    holds(world, 'alice', { [AUTOPLAY]: null })
    const browser = world.browser()
    const anime = site(browser)
    await anime.set(AUTOPLAY, 'off')
    browser.account.signIn('alice')
    await anime.sync.check()
    expect(anime.settings.getItem(AUTOPLAY)).toBe(null)
    expect(fileOf(world, 'alice')).toEqual({ [AUTOPLAY]: null })
  })

  test('another device\'s change reaches an open page at its next check, and tells its watchers', async () => {
    const world = fknWorld()
    holds(world, 'alice', { [ICONS]: '["nf"]' })
    const anime = site(world.browser({ account: 'alice' }))
    await anime.sync.check()
    expect(anime.heard).toEqual([ICONS])
    holds(world, 'alice', { [ICONS]: '[]' })
    await anime.sync.check()
    expect(anime.settings.getItem(ICONS)).toBe('[]')
    expect(anime.heard).toEqual([ICONS, ICONS])
  })

  test('FKN not answering, refusing the read, or no key here moves nothing and raises no card', async () => {
    const world = fknWorld()
    holds(world, 'alice', { [OFF]: '["simkl"]' })
    const browser = world.browser({ account: 'alice' })
    let refuse = false
    const anime = site(browser, lib => ({ ...lib, readFile: async path => { if (refuse) throw new Error('storage: the request failed'); return lib.readFile(path) } }))
    await anime.sync.check()
    browser.state.reachable = false
    await anime.sync.check()
    expect(anime.settings.getItem(OFF)).toBe('["simkl"]')
    browser.state.reachable = true
    refuse = true
    await anime.sync.check()
    expect(anime.settings.getItem(OFF), 'a refused read is never the defaults').toBe('["simkl"]')

    const locked = world.browser({ account: 'alice', unlocked: false })
    const series = site(locked)
    await series.set(OFF, '["trakt"]')
    expect(locked.state.cards).toBe(0)
    expect(locked.state.writes).toEqual([])
    expect(series.settings.getItem(OFF), 'this browser\'s own while locked').toBe('["trakt"]')
  })

  test('a change made while FKN does not answer is written once it answers, not overwritten by the account\'s older value', async () => {
    const world = fknWorld()
    holds(world, 'alice', { [OFF]: '["simkl"]' })
    const browser = world.browser({ account: 'alice' })
    const anime = site(browser)
    await anime.sync.check()
    browser.state.reachable = false
    await anime.set(OFF, '[]')
    expect(anime.settings.getItem(OFF), 'shown at once').toBe('[]')
    browser.state.reachable = true
    await anime.sync.check()
    expect(fileOf(world, 'alice')).toEqual({ [OFF]: '[]' })
    expect(anime.settings.getItem(OFF)).toBe('[]')
    holds(world, 'alice', { [OFF]: '["trakt"]' })
    await anime.sync.check()
    expect(anime.settings.getItem(OFF), 'once written, the edit gives way to the next device\'s').toBe('["trakt"]')
  })

  test('a renewal of the same account\'s connection keeps a change FKN has not taken yet', async () => {
    const world = fknWorld()
    holds(world, 'alice', { [OFF]: '["simkl"]' })
    const browser = world.browser({ account: 'alice' })
    const anime = site(browser)
    await anime.sync.check()
    browser.state.reachable = false
    await anime.set(OFF, '[]')
    browser.state.reachable = true
    browser.account.renew()
    await settle()
    await anime.sync.check()
    expect(anime.settings.getItem(OFF)).toBe('[]')
    expect(fileOf(world, 'alice')).toEqual({ [OFF]: '[]' })
  })

  test('a sign in heard late never lets a value set while signed out overrule the account\'s', async () => {
    const world = fknWorld()
    holds(world, 'alice', { [COUNTRY]: 'JP' })
    const browser = world.browser()
    const anime = site(browser)
    await anime.set(COUNTRY, 'GB')
    browser.state.account = 'alice'
    await anime.sync.check()
    browser.account.notify()
    await settle()
    await anime.sync.check()
    expect(anime.settings.getItem(COUNTRY)).toBe('JP')
    expect(fileOf(world, 'alice')).toEqual({ [COUNTRY]: 'JP' })
  })

  test('a sign out reaches an open page without a check, and the account\'s settings leave it', async () => {
    const world = fknWorld()
    holds(world, 'alice', { [OFF]: '["simkl"]' })
    const browser = world.browser({ account: 'alice' })
    const anime = site(browser)
    await anime.sync.check()
    expect(anime.settings.getItem(OFF), 'the control: the account\'s while signed in').toBe('["simkl"]')
    browser.account.signOut()
    await settle()
    expect(anime.items.has(ACCOUNT_SETTINGS_KEY)).toBe(false)
    expect(anime.settings.getItem(OFF)).toBe(null)
  })

  test('a switch to another account never writes the first account\'s settings into it', async () => {
    const world = fknWorld()
    holds(world, 'alice', { [OFF]: '["simkl"]', [ICONS]: '["nf"]' })
    const browser = world.browser({ account: 'alice' })
    const anime = site(browser)
    await anime.sync.check()
    browser.account.signIn('bob')
    await anime.sync.check()
    expect(fileOf(world, 'bob')).toBeUndefined()
    expect(anime.settings.getItem(OFF), 'bob\'s settings, the defaults').toBe(null)
    expect(browser.state.writes.filter(write => write.account === 'bob')).toEqual([])
  })

  test('a setting that stays on the device is never in the file', async () => {
    const world = fknWorld()
    const anime = site(world.browser({ account: 'alice' }))
    anime.items.set(VOLUME, '{"volume":0.2,"muted":false}')
    await anime.set(OFF, '["simkl"]')
    expect(Object.keys(fileOf(world, 'alice') as object)).toEqual([OFF])
    expect(anime.items.get(VOLUME)).toBe('{"volume":0.2,"muted":false}')
    await anime.set(VOLUME, '{"volume":0.5,"muted":true}')
    await anime.set(AUTOPLAY, 'off')
    expect(Object.keys(fileOf(world, 'alice') as object), 'not even written through the settings').toEqual([OFF, AUTOPLAY])
    expect(SETTINGS_KEYS).not.toContain(VOLUME)
  })

  test('an edit FKN never took leaves at sign out and never reaches the next account', async () => {
    const world = fknWorld()
    holds(world, 'alice', { [OFF]: '["simkl"]' })
    const browser = world.browser({ account: 'alice' })
    const anime = site(browser)
    await anime.sync.check()
    browser.state.reachable = false
    await anime.set(ICONS, '["nf"]')
    browser.state.reachable = true
    browser.account.signOut()
    await anime.sync.check()
    browser.account.signIn('bob')
    await anime.sync.check()
    expect(fileOf(world, 'bob')).toBeUndefined()
    expect(fileOf(world, 'alice')).toEqual({ [OFF]: '["simkl"]' })
  })

  test('a switch heard while one account\'s file is read never shows its settings for the next account', async () => {
    const world = fknWorld()
    holds(world, 'alice', { [OFF]: '["simkl"]' })
    const browser = world.browser({ account: 'alice', locked: ['bob'] })
    let switchOnRead = true
    const anime = site(browser, lib => ({
      ...lib,
      readFile: async path => {
        const text = await lib.readFile(path)
        if (switchOnRead) { switchOnRead = false; browser.account.signIn('bob') }
        return text
      },
    }))
    await anime.sync.check()
    await anime.sync.check()
    expect(anime.settings.getItem(OFF)).toBe(null)
    expect(anime.heard).toEqual([])
  })

  test('ten edits in a row leave at most one step waiting behind the running one', async () => {
    const world = fknWorld()
    holds(world, 'alice', {})
    const browser = world.browser({ account: 'alice' })
    let open = () => {}
    const gate = new Promise<void>(resolve => { open = resolve })
    const anime = site(browser, lib => ({ ...lib, readFile: async path => { await gate; return lib.readFile(path) } }))
    const first = anime.sync.check()
    await new Promise(resolve => setTimeout(resolve, 0))
    for (let index = 0; index < 10; index++) anime.settings.setItem(OFF, JSON.stringify([`s${index}`]))
    open()
    await first
    await anime.sync.check()
    expect(browser.state.reads.length).toBeLessThanOrEqual(3)
    expect(fileOf(world, 'alice')).toEqual({ [OFF]: '["s9"]' })
  })

  test('an edit made while the first sign in\'s write is in flight is kept, even over a value the account set', async () => {
    const world = fknWorld()
    holds(world, 'alice', { [AUTOPLAY]: null })
    const browser = world.browser()
    let editOnWrite = false
    const anime = site(browser, lib => ({
      ...lib,
      writeFile: async (path, text) => {
        await lib.writeFile(path, text)
        if (editOnWrite) { editOnWrite = false; anime.settings.setItem(AUTOPLAY, 'off') }
      },
    }))
    await anime.set(OFF, '["simkl"]')
    editOnWrite = true
    browser.account.signIn('alice')
    await anime.sync.check()
    expect(anime.settings.getItem(AUTOPLAY), 'shown at once, before its own step').toBe('off')
    await anime.sync.check()
    expect(anime.settings.getItem(AUTOPLAY)).toBe('off')
    expect(fileOf(world, 'alice')).toEqual({ [AUTOPLAY]: 'off', [OFF]: '["simkl"]' })
    expect(anime.items.has(AUTOPLAY)).toBe(false)
  })

  test('the same setting changed again while its first write is in flight keeps the second value', async () => {
    const world = fknWorld()
    holds(world, 'alice', {})
    const browser = world.browser({ account: 'alice' })
    let editOnWrite = false
    const anime = site(browser, lib => ({
      ...lib,
      writeFile: async (path, text) => {
        await lib.writeFile(path, text)
        if (editOnWrite) { editOnWrite = false; anime.settings.setItem(COUNTRY, 'GB') }
      },
    }))
    await anime.sync.check()
    editOnWrite = true
    await anime.set(COUNTRY, 'JP')
    await anime.sync.check()
    expect(anime.settings.getItem(COUNTRY)).toBe('GB')
    expect(fileOf(world, 'alice')).toEqual({ [COUNTRY]: 'GB' })
  })

  test('another tab\'s edit made during a step is never shown reverted, and is written', async () => {
    const world = fknWorld()
    holds(world, 'alice', { [OFF]: '["simkl"]' })
    const browser = world.browser({ account: 'alice' })
    const shared = { ...memoryStorage(), lock: mutex() }
    let editOnRead = false
    const first = tab(browser, shared, lib => ({
      ...lib,
      readFile: async path => {
        const text = await lib.readFile(path)
        if (editOnRead) { editOnRead = false; other.settings.setItem(ICONS, '["nf"]') }
        return text
      },
    }))
    const other = tab(browser, shared)
    await first.sync.check()
    editOnRead = true
    await first.sync.check()
    expect(other.settings.getItem(ICONS), 'still shown after the step').toBe('["nf"]')
    await other.sync.check()
    expect(other.settings.getItem(ICONS)).toBe('["nf"]')
    expect(fileOf(world, 'alice')).toEqual({ [OFF]: '["simkl"]', [ICONS]: '["nf"]' })
  })

  test('another tab\'s edit made during the first sign in\'s write is never shown reverted, and is written', async () => {
    const world = fknWorld()
    holds(world, 'alice', { [OFF]: '["simkl"]' })
    const browser = world.browser({ account: 'alice' })
    const shared = { ...memoryStorage(), lock: mutex() }
    shared.items.set(COUNTRY, 'GB')
    let editOnWrite = true
    const first = tab(browser, shared, lib => ({
      ...lib,
      writeFile: async (path, text) => {
        await lib.writeFile(path, text)
        if (editOnWrite) { editOnWrite = false; other.settings.setItem(AUTOPLAY, 'off') }
      },
    }))
    const other = tab(browser, shared)
    await first.sync.check()
    expect(other.settings.getItem(AUTOPLAY), 'still shown after the first step').toBe('off')
    await other.sync.check()
    expect(other.settings.getItem(AUTOPLAY)).toBe('off')
    expect(fileOf(world, 'alice')).toEqual({ [OFF]: '["simkl"]', [COUNTRY]: 'GB', [AUTOPLAY]: 'off' })
  })

  // the keys 0.0.119 synced, from before Post to Social's switches and genres and tags: a tab of it still open, or
  // another device on it, runs this same step over its own list, which names neither of theirs
  const KEYS_0_0_119 = [
    'stub.sources.disabled', 'stub.sources.hidden-icons', 'stub.country', 'stub.language', 'stub.player.autoplay',
    'stub.episodes.open-in-new-tab', 'stub.episodes.blur-scores', 'stub.watch.source-view', 'stub-search-display-mode',
    'stub.tracking.compact', 'stub.sources.play-order', 'stub.sources.merge-order', 'stub.player.audio-language',
    'stub.player.subtitle-language', 'stub.player.always-subtitles',
  ]

  test("what Post to Social posts follows the account, and a version from before it keeps it on the account and in its copy", async () => {
    const world = fknWorld()
    const anime = site(world.browser({ account: 'alice' }))
    await anime.sync.check()
    await anime.set(POSTED, '{"series":false,"manga":true}')
    await anime.set(NEVER, '["Gore","18+"]')
    await anime.set(DISCORD_PARTY_KEY, 'on')
    const choices = { [DISCORD_PARTY_KEY]: 'on', [POSTED]: '{"series":false,"manga":true}', [NEVER]: '["Gore","18+"]' }
    expect(fileOf(world, 'alice')).toEqual(choices)

    const older = tab(world.browser({ account: 'alice' }), undefined, undefined, KEYS_0_0_119)
    await older.sync.check()
    await older.set(AUTOPLAY, 'off')
    expect(fileOf(world, 'alice'), 'its own edit written beside them').toEqual({ ...choices, [AUTOPLAY]: 'off' })
    expect(JSON.parse(older.items.get(ACCOUNT_SETTINGS_KEY)!), "this browser's copy of the account's").toEqual({ ...choices, [AUTOPLAY]: 'off' })
    expect(older.settings.getItem(AUTOPLAY)).toBe('off')

    await anime.sync.check()
    expect([POSTED, NEVER, AUTOPLAY].map(key => anime.settings.getItem(key))).toEqual([choices[POSTED], choices[NEVER], 'off'])
  })

  test("the reader's width, sidebar, ambient mode and page mode follow the account, and a version from before them keeps them there, telling nothing of them", async () => {
    const world = fknWorld()
    const reading = site(world.browser({ account: 'alice' }))
    await reading.sync.check()
    await reading.set(READER_WIDTH, 'narrow')
    await reading.set(READER_DISPLAY, 'sidebar')
    await reading.set(READER_MODE, 'overlap')
    await reading.set(READER_AMBIENT, 'off')
    const choices = { [READER_WIDTH]: 'narrow', [READER_DISPLAY]: 'sidebar', [READER_MODE]: 'overlap', [READER_AMBIENT]: 'off' }
    expect(fileOf(world, 'alice')).toEqual(choices)

    const older = tab(world.browser({ account: 'alice' }), undefined, undefined, SETTINGS_KEYS.filter(key => key !== READER_WIDTH && key !== READER_DISPLAY && key !== READER_MODE && key !== READER_AMBIENT))
    await older.sync.check()
    await older.set(AUTOPLAY, 'off')
    expect(fileOf(world, 'alice'), 'its own edit written beside them').toEqual({ ...choices, [AUTOPLAY]: 'off' })
    expect(older.heard, 'its own edit heard').toContain(AUTOPLAY)
    expect(older.heard, 'and nothing of the reader').not.toContain(READER_WIDTH)
    expect(older.heard).not.toContain(READER_DISPLAY)
    expect(older.heard).not.toContain(READER_MODE)
    expect(older.heard).not.toContain(READER_AMBIENT)

    const phone = site(world.browser({ account: 'alice' }))
    await phone.sync.check()
    expect([phone.settings.getItem(READER_WIDTH), phone.settings.getItem(READER_DISPLAY), phone.settings.getItem(READER_MODE)], 'another device on this version').toEqual(['narrow', 'sidebar', 'overlap'])
    expect(phone.settings.getItem(READER_AMBIENT)).toBe('off')
    expect(phone.heard, 'which hears them').toEqual(expect.arrayContaining([READER_WIDTH, READER_DISPLAY, READER_MODE, READER_AMBIENT]))
  })
})

describe('the page\'s settings', () => {
  afterEach(() => { vi.unstubAllGlobals() })

  test('every setting\'s module reads the account\'s value once a sync step applied it', async () => {
    const { storage } = memoryStorage()
    vi.stubGlobal('localStorage', storage)
    const world = fknWorld()
    holds(world, 'alice', {
      [OFF]: '["simkl"]', [ICONS]: '["nf"]', [COUNTRY]: 'JP', [AUTOPLAY]: 'off', [BLUR_EPISODE_SCORES]: 'off', [WATCH_SOURCE_VIEW]: 'list',
      [DISPLAY_MODE_KEY]: 'list', [COMPACT_PREFS_KEY]: '{"targets":{"anilist":false}}', [PLAY]: '["extsrc","cr"]',
      [AUDIO]: 'Japanese', [SUBTITLES]: 'off', [ALWAYS]: 'on',
    })
    const realm = world.browser({ account: 'alice' }).realm()
    const sync = settingsSync({ settings: pageSettings, cloud: fknTrackerCloud(realm.lib, { timeoutMs: 20 }), onAccountChange: realm.onChange, lock: mutex() })
    await sync.check()
    expect(storage.getItem(OFF), 'the control: nothing of this browser\'s own').toBe(null)
    expect({
      sources: readDisabledSources(), icons: readHiddenIcons(), country: readPickedCountry(), autoplay: readAutoplay(), blurEpisodeScores: readBlurEpisodeScores(),
      sourceView: readWatchSourceView(), layout: readDisplayMode(), prefs: viewerPrefs.read(), order: readPlayOrder(), languages: readTrackLanguages(),
    }).toEqual({
      sources: ['simkl'], icons: ['nf'], country: 'JP', autoplay: false, blurEpisodeScores: false, sourceView: 'list', layout: 'list', prefs: { targets: { anilist: false } }, order: ['extsrc', 'cr'],
      languages: { audio: 'Japanese', subtitles: null, alwaysSubtitles: true },
    })
  })

  test('the languages last picked on one device are the account\'s, which another device starts in', async () => {
    const { storage } = memoryStorage()
    vi.stubGlobal('localStorage', storage)
    const world = fknWorld()
    const realm = world.browser({ account: 'alice' }).realm()
    const sync = settingsSync({ settings: pageSettings, cloud: fknTrackerCloud(realm.lib, { timeoutMs: 20 }), onAccountChange: realm.onChange, lock: mutex() })
    await sync.check()
    keepAudioLanguage('Japanese')
    keepSubtitleLanguage(null)
    keepAlwaysSubtitles(true)
    await sync.check()
    expect(fileOf(world, 'alice')).toEqual({ [AUDIO]: 'Japanese', [SUBTITLES]: 'off', [ALWAYS]: 'on' })

    const other = site(world.browser({ account: 'alice' }))
    await other.sync.check()
    expect([other.settings.getItem(AUDIO), other.settings.getItem(SUBTITLES), other.settings.getItem(ALWAYS)]).toEqual(['Japanese', 'off', 'on'])
  })

  test('a language picked is on the account before the tab reloads, so the next load and another device show it', async () => {
    const { storage } = memoryStorage()
    vi.stubGlobal('localStorage', storage)
    const session = memoryStorage()
    vi.stubGlobal('sessionStorage', session.storage)
    const world = fknWorld()
    holds(world, 'alice', { [LANGUAGE]: 'de' })
    const browser = world.browser({ account: 'alice' })
    const load = (settings = pageSettings) => {
      const realm = browser.realm()
      return settingsSync({ settings, cloud: fknTrackerCloud(realm.lib, { timeoutMs: 20 }), onAccountChange: realm.onChange, lock: mutex() })
    }
    const sync = load()
    await sync.check()
    expect(readPickedLanguage(), 'the account\'s pick').toBe('de')

    let atReload: unknown
    await pickLanguage('ja', { saved: sync.check, reload: () => { atReload = fileOf(world, 'alice') } })
    expect(atReload, 'written before the reload').toEqual({ [LANGUAGE]: 'ja' })
    expect(session.items.size, 'nothing carried over the reload').toBe(0)

    // the reloaded tab: a fresh store over this browser's storage, which the account's file overrules where they differ
    const reloaded = createSettings(() => storage)
    await load(reloaded).check()
    expect(reloaded.getItem(LANGUAGE)).toBe('ja')
    const other = site(world.browser({ account: 'alice' }))
    await other.sync.check()
    expect(other.settings.getItem(LANGUAGE)).toBe('ja')
  })

  test('a language picked while FKN does not answer is carried over the reload, and the account takes it once FKN answers', async () => {
    const { storage } = memoryStorage()
    vi.stubGlobal('localStorage', storage)
    const session = memoryStorage()
    vi.stubGlobal('sessionStorage', session.storage)
    const world = fknWorld()
    holds(world, 'alice', { [LANGUAGE]: 'de' })
    const browser = world.browser({ account: 'alice' })
    const load = (settings = pageSettings) => {
      const realm = browser.realm()
      return settingsSync({ settings, cloud: fknTrackerCloud(realm.lib, { timeoutMs: 20 }), onAccountChange: realm.onChange, lock: mutex() })
    }
    const sync = load()
    await sync.check()
    browser.state.reachable = false
    await pickLanguage('ja', { saved: sync.check, reload: () => {} })
    expect(fileOf(world, 'alice'), 'the control: FKN took nothing').toEqual({ [LANGUAGE]: 'de' })
    expect(session.items.get(CARRIED_LANGUAGE_KEY)).toBe('ja')

    // the reload: this page's edits go with it, and the next load's store starts from this browser's storage
    pageSettings.internal.edits.clear()
    const reloaded = createSettings(() => storage)
    const again = load(reloaded)
    resumeLanguagePick(reloaded)
    expect(reloaded.getItem(LANGUAGE), 'shown at once').toBe('ja')
    expect(session.items.size, 'carried once').toBe(0)
    browser.state.reachable = true
    await again.check()
    expect(fileOf(world, 'alice')).toEqual({ [LANGUAGE]: 'ja' })
    expect(reloaded.getItem(LANGUAGE)).toBe('ja')
    const other = site(world.browser({ account: 'alice' }))
    await other.sync.check()
    expect(other.settings.getItem(LANGUAGE)).toBe('ja')
  })

  test('the worker\'s watcher and the Autoplay, Open episodes in a new tab, Blur episode ratings and Watch sources view settings hear a change a sync step applied', async () => {
    const { storage } = memoryStorage()
    vi.stubGlobal('localStorage', storage)
    const world = fknWorld()
    holds(world, 'alice', { [OFF]: '["simkl"]', [AUTOPLAY]: 'off', [OPEN_NEW_TAB]: 'on', [BLUR_EPISODE_SCORES]: 'off', [WATCH_SOURCE_VIEW]: 'list' })
    const realm = world.browser({ account: 'alice' }).realm()
    const sync = settingsSync({ settings: pageSettings, cloud: fknTrackerCloud(realm.lib, { timeoutMs: 20 }), onAccountChange: realm.onChange, lock: mutex() })
    const sources = vi.fn()
    const autoplay = vi.fn()
    const openNewTab = vi.fn()
    const blurEpisodeScores = vi.fn()
    const sourceView = vi.fn()
    watchDisabledSources(sources)
    watchAutoplay(autoplay)
    watchOpenInNewTab(openNewTab)
    watchBlurEpisodeScores(blurEpisodeScores)
    watchWatchSourceView(sourceView)
    await sync.check()
    expect(sources).toHaveBeenCalledTimes(1)
    expect(readDisabledSources()).toEqual(['simkl'])
    expect(autoplay).toHaveBeenCalledTimes(1)
    expect(readAutoplay()).toBe(false)
    expect(openNewTab).toHaveBeenCalledTimes(1)
    expect(readOpenInNewTab()).toBe(true)
    expect(blurEpisodeScores).toHaveBeenCalledTimes(1)
    expect(readBlurEpisodeScores()).toBe(false)
    expect(sourceView).toHaveBeenCalledTimes(1)
    expect(readWatchSourceView()).toBe('list')
  })
})
