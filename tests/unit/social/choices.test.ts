// What Post to Social posts: a switch per category of title, on for videos and off for books until the viewer says,
// and the genres and tags (18+ for AniList's adult mark) whose titles are never posted, kept in the settings that
// follow the FKN account.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vite-plus/test'

import {
  ADULT, categoryOf, isPosted, kindsAsked, labelsOf, POST_CATEGORIES, readSocialChoices, setNeverPosted, setPosted, SOCIAL_CATEGORIES_KEY,
  SOCIAL_NEVER_KEY, watchSocialChoices, type PostedTitle, type SocialChoices,
} from '../../../src/social/choices'

const stored = new Map<string, string>()
beforeEach(() => {
  stored.clear()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => { stored.set(key, value) },
    removeItem: (key: string) => { stored.delete(key) },
  })
})
afterEach(() => { vi.unstubAllGlobals() })

// as AniList, JustWatch and the store file them
const FRIEREN: PostedTitle = { categories: ['ANIME', 'SERIES'], type: 'TV' }
const SUZUME: PostedTitle = { categories: ['ANIME', 'MOVIE'], type: 'MOVIE' }
const BREAKING_BAD: PostedTitle = { categories: ['SERIES'], type: 'LIVE_ACTION' }
const OPPENHEIMER: PostedTitle = { categories: ['MOVIE'], type: 'MOVIE' }
const CHAINSAW_MAN: PostedTitle = { categories: ['MANGA'], type: 'MANGA', countryOfOrigin: 'JP' }
const OMNISCIENT_READER: PostedTitle = { categories: ['MANGA'], type: 'MANGA', countryOfOrigin: 'KR' }
const TALES_OF_DEMONS: PostedTitle = { categories: ['MANGA'], type: 'MANGA', countryOfOrigin: 'CN' }
const KOREAN_ONE_SHOT: PostedTitle = { categories: ['MANGA'], type: 'ONE_SHOT', countryOfOrigin: 'KR' }
const LOOK_BACK: PostedTitle = { categories: ['MANGA'], type: 'ONE_SHOT', countryOfOrigin: 'JP' }
const MUSHOKU_NOVEL: PostedTitle = { categories: ['NOVEL'], type: 'NOVEL', countryOfOrigin: 'JP' }

const DEFAULTS: SocialChoices = { posted: { anime: true, series: true, movies: true, manga: false, webtoons: false }, never: [] }
const choices = (change: Partial<SocialChoices['posted']> = {}, never: string[] = []): SocialChoices => ({ posted: { ...DEFAULTS.posted, ...change }, never })
const labelled = (title: PostedTitle, labels: Partial<NonNullable<PostedTitle['labels']>> = {}): PostedTitle =>
  ({ ...title, labels: { genres: [], tags: [], adult: false, ...labels } })

describe('one title, one switch', () => {
  test('by how its sources file it: anime with its films, else a film or a series, and a book by its format and country', () => {
    expect([FRIEREN, SUZUME, BREAKING_BAD, OPPENHEIMER, CHAINSAW_MAN, OMNISCIENT_READER, TALES_OF_DEMONS, KOREAN_ONE_SHOT, LOOK_BACK].map(categoryOf))
      .toEqual(['anime', 'anime', 'series', 'movies', 'manga', 'webtoons', 'webtoons', 'manga', 'manga'])
  })

  // the owner's answer of 2026-12-09: novels and light novels are out of stub for now, so Light Novels left the switches
  test('a novel has none, filed under a video too, and is never posted, whatever is on', () => {
    expect([MUSHOKU_NOVEL, { ...MUSHOKU_NOVEL, categories: ['ANIME', 'NOVEL'] }].map(categoryOf)).toEqual([undefined, undefined])
    const every = choices({ manga: true, webtoons: true })
    for (const kind of ['started', 'read', 'completed', 'watched'] as const) expect(isPosted(every, kind, labelled(MUSHOKU_NOVEL)), kind).toBe(false)
    expect(isPosted(every, 'started', labelled(CHAINSAW_MAN)), 'the control: a manga').toBe(true)
  })

  test('a title no source has filed yet has none, and is never posted', () => {
    for (const title of [{}, { categories: [] }, { categories: null, type: 'TV' }] as PostedTitle[]) {
      expect(categoryOf(title)).toBeUndefined()
      expect(isPosted(DEFAULTS, 'started', title)).toBe(false)
    }
  })

  test("Settings' order, and the defaults everyone gets: Anime, Series and Movies on, Manga and Webtoons off", () => {
    expect(POST_CATEGORIES.map(({ id, on }) => [id, on])).toEqual([['anime', true], ['series', true], ['movies', true], ['manga', false], ['webtoons', false]])
    expect(readSocialChoices()).toEqual(DEFAULTS)
  })
})

describe('what is posted', () => {
  test('with the defaults, every kind of a video is, as before the switches, and nothing about a book', () => {
    for (const title of [FRIEREN, SUZUME, BREAKING_BAD, OPPENHEIMER]) {
      for (const kind of ['started', 'watched', 'completed'] as const) expect(isPosted(DEFAULTS, kind, title), `${categoryOf(title)} ${kind}`).toBe(true)
    }
    for (const title of [CHAINSAW_MAN, OMNISCIENT_READER, MUSHOKU_NOVEL]) {
      for (const kind of ['started', 'watched', 'completed'] as const) expect(isPosted(DEFAULTS, kind, title), `${categoryOf(title)} ${kind}`).toBe(false)
    }
  })

  test("each switch posts its own category alone, and one turned off stops that category's posts alone", () => {
    const titles = Object.fromEntries(Object.entries({ anime: FRIEREN, series: BREAKING_BAD, movies: OPPENHEIMER, manga: CHAINSAW_MAN, webtoons: OMNISCIENT_READER })
      .map(([category, title]) => [category, labelled(title)]))
    for (const { id } of POST_CATEGORIES) {
      const only = choices(Object.fromEntries(POST_CATEGORIES.map(category => [category.id, category.id === id])))
      const allBut = choices(Object.fromEntries(POST_CATEGORIES.map(category => [category.id, category.id !== id])))
      expect(Object.entries(titles).filter(([, title]) => isPosted(only, 'started', title)).map(([category]) => category), id).toEqual([id])
      expect(Object.entries(titles).filter(([, title]) => !isPosted(allBut, 'completed', title)).map(([category]) => category), id).toEqual([id])
    }
  })

  test('a book with its switch on posts its start, its reads and its completion, and a video posts no read', () => {
    const books = choices({ manga: true, webtoons: true })
    for (const title of [CHAINSAW_MAN, OMNISCIENT_READER, LOOK_BACK]) {
      expect((['started', 'read', 'completed', 'watched'] as const).map(kind => isPosted(books, kind, title)), categoryOf(title)).toEqual([true, true, true, false])
    }
    for (const title of [FRIEREN, SUZUME, BREAKING_BAD, OPPENHEIMER]) expect(isPosted(books, 'read', title), categoryOf(title)).toBe(false)
    expect(isPosted(DEFAULTS, 'read', CHAINSAW_MAN), 'the control: its switch off').toBe(false)
  })
})

// Social shows the viewer a card for each kind an app asks for and lacks: someone who never turned a book's switch on
// is asked nothing about reading
describe('the kinds stub asks Social for', () => {
  test("a video's three with the defaults, as before the switches, whatever a video's own switch says", () => {
    expect(kindsAsked(DEFAULTS)).toEqual(['started', 'watched', 'completed'])
    expect(kindsAsked(choices({ anime: false, series: false, movies: false }))).toEqual(['started', 'watched', 'completed'])
  })

  test('and a read once Manga or Webtoons is on', () => {
    for (const id of ['manga', 'webtoons'] as const) expect(kindsAsked(choices({ [id]: true })), id).toEqual(['started', 'watched', 'completed', 'read'])
    expect(kindsAsked(choices({ manga: true, webtoons: true })), 'each kind once').toEqual(['started', 'watched', 'completed', 'read'])
  })
})

describe('the genres and tags never posted', () => {
  test('a title carrying a genre or a tag picked is never posted, whatever its switch, in any letter case', () => {
    const never = choices({}, ['ecchi', 'NUDITY'])
    expect(isPosted(never, 'watched', labelled(FRIEREN, { genres: ['Adventure', 'Ecchi'] })), 'a genre').toBe(false)
    expect(isPosted(never, 'watched', labelled(FRIEREN, { tags: ['Nudity'] })), 'a tag').toBe(false)
    expect(isPosted(never, 'watched', labelled(FRIEREN, { genres: ['Adventure', 'Drama'], tags: ['Elf'] })), 'neither').toBe(true)
    expect(isPosted(choices({ manga: true }, ['Gore']), 'completed', labelled(CHAINSAW_MAN, { tags: ['gore'] })), 'a book').toBe(false)
  })

  test("a genre JustWatch and AniList spell two ways is one pick, as the search page's picker reads it", () => {
    expect(isPosted(choices({}, ['Sports']), 'started', labelled(BREAKING_BAD, { genres: ['Sport'] }))).toBe(false)
  })

  test('18+ keeps out a title a source marks adult, and only that: an unmarked live action film is posted', () => {
    const adult = choices({}, [ADULT])
    expect(isPosted(adult, 'started', labelled(FRIEREN, { genres: ['Hentai'], adult: true }))).toBe(false)
    expect(isPosted(adult, 'started', labelled(OPPENHEIMER, { genres: ['Drama', 'History'], adult: undefined }))).toBe(true)
    expect(isPosted(DEFAULTS, 'started', labelled(FRIEREN, { adult: true })), 'nothing kept out until the viewer picks').toBe(true)
  })

  // JustWatch files a co-produced anime as a series alone until AniList or TVmaze answer, and a comic's country comes late
  test('before its details settle, a post goes only with nothing picked and every switch its medium could take on', () => {
    const SERIES_FOR_NOW: PostedTitle = { categories: ['SERIES'], type: 'TV' }
    expect(isPosted(DEFAULTS, 'watched', SERIES_FOR_NOW), 'the defaults: a video at once').toBe(true)
    expect(isPosted(choices({ anime: false }), 'watched', SERIES_FOR_NOW), 'Anime off: it may yet be anime').toBe(false)
    expect(isPosted(choices({ anime: false }), 'watched', labelled(SERIES_FOR_NOW)), 'settled a series').toBe(true)
    expect(isPosted(choices({ movies: false }), 'started', FRIEREN), 'any video switch off').toBe(false)
    expect(isPosted(choices({ manga: true }), 'started', CHAINSAW_MAN), 'a book, Webtoons off').toBe(false)
    expect(isPosted(choices({ manga: true }), 'started', labelled(CHAINSAW_MAN)), 'settled a manga').toBe(true)
    expect(isPosted(choices({ manga: true, webtoons: true }), 'started', CHAINSAW_MAN), 'every reading switch on').toBe(true)
    expect(isPosted(choices({}, ['Gore']), 'started', FRIEREN), 'a genre picked').toBe(false)
    expect(isPosted(choices({}, [ADULT]), 'started', OPPENHEIMER), '18+ picked').toBe(false)
  })

  test("a title's labels are known once every source asked has answered, with no adult mark until AniList gives one", () => {
    expect(labelsOf(undefined)).toBeUndefined()
    expect(labelsOf({ settled: false, genres: ['Drama'], tags: ['Gore'], isAdult: true })).toBeUndefined()
    expect(labelsOf({ settled: true, genres: ['Drama'], tags: ['Gore'], isAdult: true })).toEqual({ genres: ['Drama'], tags: ['Gore'], adult: true })
    expect(labelsOf({ settled: true, genres: ['Drama'], tags: [], isAdult: false })).toEqual({ genres: ['Drama'], tags: [], adult: false })
    expect(labelsOf({ settled: true, genres: null, tags: null, isAdult: null })).toEqual({ genres: [], tags: [], adult: undefined })
  })

  // AniList hides them as twists, often the very tags a viewer keeps out
  test('a tag AniList marks as a spoiler, which no page draws, keeps a title out as any other', () => {
    const labels = labelsOf({ settled: true, genres: ['Drama'], tags: ['Elf'], spoilerTags: ['Dead Protagonist'], isAdult: false })
    expect(labels).toEqual({ genres: ['Drama'], tags: ['Elf', 'Dead Protagonist'], adult: false })
    expect(isPosted(choices({}, ['dead protagonist']), 'completed', { ...FRIEREN, labels })).toBe(false)
    expect(isPosted(choices({}, ['Gore']), 'completed', { ...FRIEREN, labels }), 'the control').toBe(true)
  })

  // the owner's words: a title tagged "Adult" or "18+" kept out
  test('a pick typed Adult, in any letter case, keeps out what 18+ does, and only that', () => {
    for (const typed of ['Adult', 'adult', 'ADULT']) {
      expect(isPosted(choices({}, [typed]), 'started', labelled(FRIEREN, { adult: true })), typed).toBe(false)
      expect(isPosted(choices({}, [typed]), 'started', labelled(FRIEREN, { adult: false })), typed).toBe(true)
    }
  })

  // settled is also true when a source failed or was out for 30 seconds, and AniList alone gives tags and the mark
  test('with anything picked, a title AniList files waits on its mark: AniList failed, slow or turned off keeps it out', () => {
    const unanswered = { genres: ['Hentai'], tags: [], adult: undefined }
    for (const never of [[ADULT], ['Gore']]) {
      expect(isPosted(choices({}, never), 'started', labelled(FRIEREN, unanswered)), `anime, ${never[0]}`).toBe(false)
      expect(isPosted(choices({ manga: true }, never), 'completed', labelled(CHAINSAW_MAN, unanswered)), `manga, ${never[0]}`).toBe(false)
      expect(isPosted(choices({ webtoons: true }, never), 'started', labelled(OMNISCIENT_READER, unanswered)), `webtoon, ${never[0]}`).toBe(false)
      expect(isPosted(choices({}, never), 'started', labelled(FRIEREN, { adult: false })), `anime answered, ${never[0]}`).toBe(true)
    }
    expect(isPosted(choices({}, [ADULT]), 'started', labelled(OPPENHEIMER, { adult: undefined })), 'a live action film, known once settled').toBe(true)
    expect(isPosted(choices({}, ['Gore']), 'watched', labelled(BREAKING_BAD, { adult: undefined })), 'a live action series').toBe(true)
    expect(isPosted(DEFAULTS, 'started', labelled(FRIEREN, unanswered)), 'nothing picked, nothing waits').toBe(true)
  })
})

describe('kept in the settings that follow the account', () => {
  test('each switch is kept as the viewer set it, and one set back to its default is kept as nothing', () => {
    setPosted('series', false)
    setPosted('manga', true)
    expect(JSON.parse(stored.get(SOCIAL_CATEGORIES_KEY)!)).toEqual({ series: false, manga: true })
    expect(readSocialChoices().posted).toEqual({ ...DEFAULTS.posted, series: false, manga: true })
    setPosted('series', true)
    setPosted('manga', false)
    expect(stored.has(SOCIAL_CATEGORIES_KEY)).toBe(false)
    expect(readSocialChoices()).toEqual(DEFAULTS)
  })

  test('the picks are kept in order, and none kept as nothing', () => {
    setNeverPosted(['Nudity', ADULT])
    expect(stored.get(SOCIAL_NEVER_KEY)).toBe('["Nudity","18+"]')
    expect(readSocialChoices().never).toEqual(['Nudity', ADULT])
    setNeverPosted([])
    expect(stored.has(SOCIAL_NEVER_KEY)).toBe(false)
  })

  // the owner's answer of 2026-12-09: a Light Novels choice made before the switch left is ignored and left alone
  test('a switch this version has not, kept on, is read as nothing, and every write leaves it as it is', () => {
    stored.set(SOCIAL_CATEGORIES_KEY, '{"novels":true,"music":false}')
    expect(readSocialChoices()).toEqual(DEFAULTS)
    expect(isPosted(readSocialChoices(), 'started', labelled(MUSHOKU_NOVEL)), 'a novel').toBe(false)
    setPosted('manga', true)
    expect(JSON.parse(stored.get(SOCIAL_CATEGORIES_KEY)!)).toEqual({ novels: true, music: false, manga: true })
    setPosted('manga', false)
    expect(JSON.parse(stored.get(SOCIAL_CATEGORIES_KEY)!)).toEqual({ novels: true, music: false })
  })

  test('what a later version may keep there, or text that is no JSON, reads as the defaults it does not change', () => {
    stored.set(SOCIAL_CATEGORIES_KEY, '{"series":false,"music":true,"anime":"off"}')
    stored.set(SOCIAL_NEVER_KEY, '["Gore",7,{"tag":"x"}]')
    expect(readSocialChoices()).toEqual({ posted: { ...DEFAULTS.posted, series: false }, never: ['Gore'] })
    stored.set(SOCIAL_CATEGORIES_KEY, 'not json')
    stored.set(SOCIAL_NEVER_KEY, '{"Gore":true}')
    expect(readSocialChoices()).toEqual(DEFAULTS)
  })

  test('storage that throws reads as the defaults, and a write to it throws nothing', () => {
    const blocked = () => { throw new Error('blocked') }
    vi.stubGlobal('localStorage', { getItem: blocked, setItem: blocked, removeItem: blocked })
    expect(readSocialChoices()).toEqual(DEFAULTS)
    expect(() => setPosted('anime', false)).not.toThrow()
    expect(() => setNeverPosted(['Gore'])).not.toThrow()
  })

  test('a change to a switch or to the picks is heard, and nothing once the watch stops', () => {
    const heard = vi.fn()
    const stop = watchSocialChoices(heard)
    setPosted('webtoons', true)
    setNeverPosted(['Gore'])
    expect(heard).toHaveBeenCalledTimes(2)
    stop()
    setPosted('webtoons', false)
    expect(heard).toHaveBeenCalledTimes(2)
  })
})
