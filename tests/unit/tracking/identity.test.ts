// What the stub tracker keys an entry on. The case that shaped these rules is a season beside its own
// show: a cluster may hold the show-level Crunchyroll id next to the season id (utils/uri.ts), so any
// rule that matches on SHARED MEMBERS files season 2 under season 1's entry.
import { describe, expect, test } from 'vite-plus/test'

import { catalogFor, catalogueTargetOf, entryMatches, entryMediaUri, identify, newEntryIdentity, type CatalogLookup, type MediaIdentity } from '../../../src/tracking/identity'

const ROWS = [
  { mal: 10, anilist: 1, kitsu: 5, anidb: 7 },
  { mal: 20, anilist: 2, kitsu: 6, anidb: 8 },
  // rows the catalogue holds only part of, where a zero is a catalogue the run is not in
  { mal: 30, anilist: 3, kitsu: 0, anidb: 0 },
  { mal: 0, anilist: 0, kitsu: 40, anidb: 0 },
]
const catalog: CatalogLookup = { lookup: (origin, id) => ROWS.find(row => row[origin] === id) }

const writable = (identity: MediaIdentity) => {
  if (identity.kind !== 'catalogue' && identity.kind !== 'keys') throw new Error(`expected an identity that can hold an entry, got ${identity.kind}`)
  return identity
}

const SEASON_1 = 'ag:(anilist:1,cr:G24H1N3MP,cr:G24H1N3MP-GS1)'
const SEASON_2 = 'ag:(anilist:2,cr:G24H1N3MP,cr:G24H1N3MP-GS2)'

describe('a season beside its show-level id', () => {
  test('season 2 does not find season 1\'s entry through the Crunchyroll show id they share', () => {
    const entry = newEntryIdentity(writable(identify(SEASON_1, catalog)))

    expect(entryMatches(entry, identify(SEASON_1, catalog)), 'the control: season 1 finds its own entry').toBe(true)
    expect(entryMatches(entry, identify(SEASON_2, catalog))).toBe(false)
  })

  test('with no catalogue id at all, each season is keyed on its own most specific id and matched by equality', () => {
    const first = identify('ag:(cr:G24H1N3MP,cr:G24H1N3MP-GS1)')
    const second = identify('ag:(cr:G24H1N3MP,cr:G24H1N3MP-GS2)')

    expect(first).toEqual({ kind: 'keys', keys: ['cr:G24H1N3MP-GS1'] })
    const entry = newEntryIdentity(writable(first))
    expect(entryMatches(entry, second)).toBe(false)
    expect(entryMatches(entry, identify('ag:(cr:G24H1N3MP-GS1,hulu:abc)')), 'the season found again once the cluster grew').toBe(true)
  })

  test('an entry saved before the media had a catalogue id is still found once it has one', () => {
    const entry = newEntryIdentity(writable(identify('ag:(cr:G24H1N3MP-GS1)')))

    expect(entryMatches(entry, identify(`ag:(anilist:1,cr:G24H1N3MP-GS1)`, catalog))).toBe(true)
    expect(entryMatches(entry, identify(`ag:(anilist:2,cr:G24H1N3MP-GS2)`, catalog))).toBe(false)
  })
})

describe('catalogue ids', () => {
  test('an entry saved under the AniList id is found from a uri naming only the MyAnimeList one', () => {
    const entry = newEntryIdentity(writable(identify('ag:(anilist:1)', catalog)))

    expect(entry.ids).toEqual(['anidb:7', 'anilist:1', 'kitsu:5', 'mal:10'])
    expect(entryMatches(entry, identify('ag:(cr:ZZZ,mal:10)', catalog))).toBe(true)
    expect(entryMatches(entry, identify('ag:(offline:mal-10)', catalog)), 'the offline source\'s borrowed id counts').toBe(true)
    expect(entryMatches(entry, identify('ag:(mal:20)', catalog)), 'the control: another run').toBe(false)
  })

  test('the catalogue fills in only the catalogues the media does not name', () => {
    expect(identify('ag:(anilist:1,mal:10)', catalog), 'two ids of one run').toEqual({ kind: 'catalogue', ids: ['anidb:7', 'anilist:1', 'kitsu:5', 'mal:10'], keys: [] })
    expect(identify('ag:(anilist:4,mal:99)', catalog), 'ids the catalogue does not hold are kept as named').toEqual({ kind: 'catalogue', ids: ['anilist:4', 'mal:99'], keys: [] })
  })
})

// A cluster can weld season 1's AniList id to season 2's MyAnimeList id. Kept as one catalogue
// identity, the entry would store both, and season 2 (which widens to the same MyAnimeList id) would
// read and write season 1's entry from then on.
describe('catalogue ids of two runs', () => {
  test('are ambiguous when the catalogue places them in two rows', () => {
    expect(identify('ag:(anilist:1,mal:20)', catalog)).toEqual({ kind: 'ambiguous', candidates: ['anilist:1', 'mal:20'] })
    expect(identify('ag:(anilist:1,kitsu:6)', catalog)).toEqual({ kind: 'ambiguous', candidates: ['anilist:1', 'kitsu:6'] })
  })

  test('are ambiguous when the row of one names another id than the media for a catalogue', () => {
    // mal:99 is in no row, but anilist:1's row says its MyAnimeList id is 10
    expect(identify('ag:(anilist:1,mal:99)', catalog)).toEqual({ kind: 'ambiguous', candidates: ['anilist:1', 'mal:99'] })
  })

  test('are ambiguous in two rows even when neither row names the other\'s catalogue', () => {
    expect(identify('ag:(anilist:3,kitsu:40)', catalog)).toEqual({ kind: 'ambiguous', candidates: ['anilist:3', 'kitsu:40'] })
  })
})

describe('ambiguous', () => {
  test('two ids of one catalogue, which a weld of two runs produces', () => {
    expect(identify('ag:(anilist:1,anilist:2)', catalog)).toEqual({ kind: 'ambiguous', candidates: ['anilist:1', 'anilist:2'] })
  })

  test('two ids of one origin where neither extends the other', () => {
    expect(identify('ag:(cr:X-GS1,cr:X-GS2)')).toEqual({ kind: 'ambiguous', candidates: ['cr:X-GS1', 'cr:X-GS2'] })
  })

  test('the control: a show id beside its own season is not ambiguous', () => {
    expect(identify('ag:(cr:X,cr:X-GS1)')).toEqual({ kind: 'keys', keys: ['cr:X-GS1'] })
  })

  test('an entry matches no ambiguous media, whatever it holds', () => {
    const entry = newEntryIdentity(writable(identify('ag:(anilist:1)', catalog)))
    expect(entryMatches(entry, identify('ag:(anilist:1,anilist:2)', catalog))).toBe(false)
  })
})

test('a media naming nothing to key on', () => {
  expect(identify('ag:(offline:unknown)')).toEqual({ kind: 'none' })
  expect(identify('not a uri')).toEqual({ kind: 'none' })
})

// what a catalogue's own list (AniList's) keys a media on
describe('the id of one catalogue a media is kept under', () => {
  test('is the one it names itself, the offline source\'s borrowed id included', () => {
    expect(catalogueTargetOf('ag:(anilist:1,cr:G24H1N3MP-GS1)', 'anilist', catalog)).toEqual({ kind: 'id', id: 1 })
    expect(catalogueTargetOf('ag:(offline:anilist-2)', 'anilist', catalog)).toEqual({ kind: 'id', id: 2 })
  })

  test('is widened through the catalogue when it names none', () => {
    expect(catalogueTargetOf('ag:(mal:10)', 'anilist', catalog)).toEqual({ kind: 'id', id: 1 })
    expect(catalogueTargetOf('ag:(anilist:1,mal:10)', 'anilist', catalog), 'the control: two ids of one run').toEqual({ kind: 'id', id: 1 })
    expect(catalogueTargetOf('ag:(kitsu:40)', 'anilist', catalog), 'a row with no AniList id').toEqual({ kind: 'none' })
  })

  test('is ambiguous wherever the stub tracker is, the id it names itself included', () => {
    expect(catalogueTargetOf('ag:(anilist:1,mal:20)', 'anilist', catalog), 'a weld of two runs, where its own id does not win')
      .toEqual({ kind: 'ambiguous', candidates: ['anilist:1', 'mal:20'] })
    expect(catalogueTargetOf('ag:(anilist:2,anilist:1)', 'anilist', catalog)).toEqual({ kind: 'ambiguous', candidates: ['anilist:1', 'anilist:2'] })
    expect(catalogueTargetOf('ag:(mal:10,mal:20)', 'anilist', catalog)).toEqual({ kind: 'ambiguous', candidates: ['mal:10', 'mal:20'] })
  })

  // Mutation: drop the medium, and a book asked by a MyAnimeList anime id reads and writes that anime's AniList entry.
  test("for a BOOK question, is the book's own AniList id, never one found through an anime's ids", () => {
    expect(catalogueTargetOf('ag:(anilist:30001,malmanga:1)', 'anilist', catalog, 'BOOK')).toEqual({ kind: 'id', id: 30001 })
    expect(catalogueTargetOf('ag:(mal:10)', 'anilist', catalog, 'BOOK')).toEqual({ kind: 'none' })
    expect(catalogueTargetOf('ag:(anilist:1,mal:20)', 'anilist', catalog, 'BOOK'), 'no anime row to weld a book with').toEqual({ kind: 'id', id: 1 })
    expect(catalogueTargetOf('ag:(anilist:30001,malmanga:1,malmanga:2)', 'anilist', catalog, 'BOOK')).toEqual({ kind: 'ambiguous', candidates: ['malmanga:1', 'malmanga:2'] })
    expect(catalogueTargetOf('ag:(mal:10)', 'anilist', catalog, 'VIDEO'), 'the control: a VIDEO question is widened as before').toEqual({ kind: 'id', id: 1 })
  })
})

describe('the catalogue a media is identified with', () => {
  test('is loaded only for a media that names a catalogue id, the only ids it widens', async () => {
    const loads: string[] = []
    const load = async () => { loads.push('load'); return catalog }
    expect(await catalogFor('ag:(jw:1,nf:2)', load)).toBeUndefined()
    expect(loads).toEqual([])
    expect(await catalogFor('ag:(jw:1,mal:10)', load)).toBe(catalog)
    expect(await catalogFor('ag:(offline:mal-10)', load), "the offline source's borrowed id").toBe(catalog)
    expect(loads).toHaveLength(2)
  })
})

// MyAnimeList numbers its manga apart from its anime: manga 10 and anime 10 (the catalogue's anilist:1)
// are two works, here with one title, Monster. An AniList id names one medium only, but an address can
// carry a wrong one (AniList's idMal is sometimes wrong), and entries saved before books were told
// apart can hold one.
describe('a manga and an anime with one MyAnimeList number', () => {
  const MANGA = 'ag:(anilist:30001,malmanga:10)'
  const ANIME = 'ag:(anilist:1,mal:10)'

  test('a book question names the manga id beside the AniList one, keeps it as a key, and is never widened', () => {
    const lookups: string[] = []
    const watched: CatalogLookup = { lookup: (origin, id) => { lookups.push(`${origin}:${id}`); return catalog.lookup(origin, id) } }

    expect(identify(MANGA, watched, 'BOOK')).toEqual({ kind: 'catalogue', ids: ['anilist:30001', 'malmanga:10'], keys: ['malmanga:10'], medium: 'BOOK' })
    expect(identify('ag:(anilist:1)', watched, 'BOOK')).toEqual({ kind: 'catalogue', ids: ['anilist:1'], keys: [], medium: 'BOOK' })
    // a reading platform's ids, an edition a language, are never keys: one or seven, the entry is the same
    expect(identify('ag:(anilist:1,webtoon:en.2154)', watched, 'BOOK')).toEqual({ kind: 'catalogue', ids: ['anilist:1'], keys: [], medium: 'BOOK' })
    expect(identify('ag:(anilist:1,webtoon:en.2154,webtoon:th.2106)', watched, 'BOOK')).toEqual({ kind: 'catalogue', ids: ['anilist:1'], keys: [], medium: 'BOOK' })
    expect(identify('ag:(anilist:1,tapas:en.solo_leveling_comic)', watched, 'BOOK')).toEqual({ kind: 'catalogue', ids: ['anilist:1'], keys: [], medium: 'BOOK' })
    expect(identify('ag:(anilist:1,naver:ko.747269,webtoon:en.2154)', watched, 'BOOK')).toEqual({ kind: 'catalogue', ids: ['anilist:1'], keys: [], medium: 'BOOK' })
    expect(lookups).toEqual([])
    expect(identify('ag:(anilist:1)', watched), 'the control: a video question is widened').toMatchObject({ ids: ['anidb:7', 'anilist:1', 'kitsu:5', 'mal:10'] })
    expect(identify('ag:(malmanga:1,malmanga:2)', undefined, 'BOOK')).toEqual({ kind: 'ambiguous', candidates: ['malmanga:1', 'malmanga:2'] })
  })

  test('a question never names an id only the other medium has', () => {
    expect(identify(`ag:(anilist:30001,mal:10,malmanga:10)`, catalog, 'BOOK')).toMatchObject({ ids: ['anilist:30001', 'malmanga:10'] })
    expect(identify(`ag:(anilist:30001,offline:mal-10)`, catalog, 'BOOK'), "the offline source's borrowed id").toMatchObject({ ids: ['anilist:30001'] })
    expect(identify(`ag:(anilist:1,mal:10,malmanga:10)`, catalog)).toEqual({ kind: 'catalogue', ids: ['anidb:7', 'anilist:1', 'kitsu:5', 'mal:10'], keys: [] })
  })

  test('the book question never takes the anime\'s entry, nor the anime question the book\'s', () => {
    const book = newEntryIdentity(writable(identify(MANGA, catalog, 'BOOK')))
    const anime = newEntryIdentity(writable(identify(ANIME, catalog)))
    expect(book.ids).toEqual(['anilist:30001', 'malmanga:10'])
    expect(anime.ids).toEqual(['anidb:7', 'anilist:1', 'kitsu:5', 'mal:10'])

    expect(entryMatches(book, identify(MANGA, catalog, 'BOOK')), 'the control').toBe(true)
    expect(entryMatches(anime, identify(ANIME, catalog)), 'the control').toBe(true)
    expect(entryMatches(anime, identify(MANGA, catalog, 'BOOK'))).toBe(false)
    expect(entryMatches(book, identify(ANIME, catalog))).toBe(false)
    expect(entryMatches({ ids: [], key: 'malmanga:10' }, identify('ag:(anilist:1,jw:5)', catalog)), 'a book key entry').toBe(false)
  })

  test('a book entry naming another manga id is another book', () => {
    expect(entryMatches({ ids: ['anilist:30001', 'malmanga:10'] }, identify('ag:(anilist:30001,malmanga:2)', undefined, 'BOOK'))).toBe(false)
    expect(entryMatches({ ids: ['anilist:30001', 'malmanga:10'] }, identify('ag:(anilist:30001)', undefined, 'BOOK')), 'the control').toBe(true)
  })

  test('a book key entry an older version stored is still found', () => {
    expect(entryMatches({ ids: [], key: 'malmanga:10' }, identify(MANGA, catalog, 'BOOK'))).toBe(true)
    expect(entryMatches({ ids: [], key: 'malmanga:10' }, identify('ag:(malmanga:10)', undefined, 'BOOK'))).toBe(true)
  })

  test('an entry known only by its manga id shows that id', () => {
    expect(entryMediaUri({ ids: ['malmanga:10'] })).toBe('malmanga:10')
    expect(entryMediaUri({ ids: ['anilist:30001', 'malmanga:10'] })).toBe('anilist:30001')
  })
})
