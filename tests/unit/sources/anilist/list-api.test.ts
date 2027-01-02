// How an AniList answer becomes a stub list entry, and a stub write an AniList one.
import { describe, expect, test } from 'vite-plus/test'

import { entryIdQuery, listEntryOf, listItemOf, listQuery, readResponse, saveRequest, trackingQuery } from '../../../../src/sources/anilist/list-api'
import {
  AIRING_LIST_ENTRY, FRIEREN, FRIEREN_ENTRY, GATE_REFUSED_BODY, MONSTER, MONSTER_ENTRY, MONSTER_LIST_MEDIA, NO_MEDIA_RECORDED, NO_MEDIA_TRACKING, SIGNED_OUT_BODY,
} from './list-fixtures'
import { inEnglish } from '../../in-english'

const argumentsOf = (query: string) => /SaveMediaListEntry\(([^)]*)\)/.exec(query)?.[1]?.split(', ').map(arg => arg.split(':')[0])

describe('a save as AniList takes it', () => {
  test('sends the fields named and no other, the score as scoreRaw on the 0 to 100 scale', () => {
    const built = saveRequest(154587, { status: 'REWATCHING', progress: 3, score: 85 })
    if ('error' in built) throw new Error(built.error)

    expect(built.request.variables).toEqual({ mediaId: 154587, status: 'REPEATING', progress: 3, scoreRaw: 85 })
    expect(argumentsOf(built.request.query)).toEqual(['mediaId', 'status', 'progress', 'scoreRaw'])
    expect(built.request.query).toContain('$scoreRaw: Int')
  })

  test.each([
    ['WATCHING', 'CURRENT'],
    ['REWATCHING', 'REPEATING'],
    ['PLANNING', 'PLANNING'],
    ['COMPLETED', 'COMPLETED'],
    ['PAUSED', 'PAUSED'],
    ['DROPPED', 'DROPPED'],
  ] as const)('writes %s as %s, and reads it back as %s', (status, anilist) => {
    const built = saveRequest(1, { status })
    if ('error' in built) throw new Error(built.error)
    expect(built.request.variables!.status).toBe(anilist)
    expect(listEntryOf(FRIEREN, { ...FRIEREN_ENTRY, status: anilist }).status).toBe(status)
  })

  test('an explicit null clears the score, the counts and the dates, and cannot clear a status', () => {
    const built = saveRequest(1, { status: null, progress: null, score: null, rewatchCount: null, startedAt: null, completedAt: { year: 2026, month: 9 } })
    if ('error' in built) throw new Error(built.error)
    expect(built.request.variables).toEqual({
      mediaId: 1,
      progress: 0,
      scoreRaw: 0,
      repeat: 0,
      startedAt: { year: null, month: null, day: null },
      completedAt: { year: 2026, month: 9, day: null },
    })
  })

  test('a regular progress update never sends private, notes or custom lists', () => {
    const built = saveRequest(1, { status: 'COMPLETED', progress: 28, score: 90, rewatchCount: 1 })
    if ('error' in built) throw new Error(built.error)
    expect(argumentsOf(built.request.query)).not.toContain('private')
    expect(built.request.query).not.toMatch(/\$(private|notes|customLists|hiddenFromStatusLists)/)
  })

  test('an explicit edit names just the listed id and the changed fields, including empty values', () => {
    const built = saveRequest(154587, {
      notes: '', isPrivate: false, customLists: [], rewatchCount: null, startedAt: null, completedAt: { year: 2026 },
    }, 'ANIME', FRIEREN_ENTRY.id)
    if ('error' in built) throw new Error(built.error)
    expect(built.request.variables).toEqual({
      id: FRIEREN_ENTRY.id, notes: '', private: false, customLists: [], repeat: 0,
      startedAt: { year: null, month: null, day: null }, completedAt: { year: 2026, month: null, day: null },
    })
    expect(argumentsOf(built.request.query)?.sort()).toEqual(Object.keys(built.request.variables!).sort())
    expect(built.request.query).toContain('$private: Boolean')
    expect(built.request.query).toContain('$customLists: [String]')
    expect(built.request.query).toContain('$notes: String')
  })

  test.each([
    { isPrivate: null }, { customLists: null }, { customLists: [''] }, { customLists: ['a', 'a'] },
    { notes: 'n'.repeat(6001) }, { rewatchCount: 1001 }, { favorite: false },
  ])('refuses an invalid entry edit %# instead of sending part of it', entry => {
    expect(saveRequest(154587, { ...entry, progress: 1 }, 'ANIME', FRIEREN_ENTRY.id)).toHaveProperty('error')
  })

  test('a personal field cannot be included in an upsert', () => {
    for (const entry of [{ notes: 'x' }, { isPrivate: false }, { customLists: [] }, { favorite: true }]) {
      expect(saveRequest(154587, entry)).toHaveProperty('error')
    }
  })

  test.each([
    [{ progress: -1 }, 'Progress'],
    [{ progress: 1.5 }, 'Progress'],
    [{ score: 101 }, 'score'],
    [{ rewatchCount: -2 }, 'rewatch'],
  ])('refuses %o before anything is sent', (entry, reason) => {
    const built = saveRequest(1, entry)
    expect('error' in built && built.error).toEqual(inEnglish(expect.stringContaining(reason)))
  })
})

describe('an AniList entry as stub shows it', () => {
  test('keeps its own id, its own episode count and the score on 0 to 100', () => {
    expect(listEntryOf(FRIEREN, FRIEREN_ENTRY)).toEqual({
      _id: 'anilist:398761234',
      tracker: 'anilist',
      mediaUri: 'anilist:154587',
      status: 'WATCHING',
      progress: 12,
      score: 85,
      startedAt: { year: 2026, month: 1, day: 10 },
      completedAt: null,
      rewatchCount: 0,
      updatedAt: '2026-09-20T12:00:00.000Z',
      url: 'https://anilist.co/anime/154587',
      title: 'Sousou no Frieren',
      cover: 'https://s4.anilist.co/file/anilistcdn/media/anime/cover/medium/bx154587-qQTzQnEJJ3oB.jpg',
      episodeCount: 28,
    })
  })

  test('reads AniList 0 as no score', () => {
    const entry = listEntryOf(FRIEREN, { ...FRIEREN_ENTRY, scoreRaw: 0 })
    expect(entry.score).toBeNull()
  })
})

describe('what an AniList answer said', () => {
  test('a 401 is signed out, as anilist.co answered a signed-out Viewer', () => {
    expect(readResponse(401, SIGNED_OUT_BODY)).toEqual({ kind: 'signed-out' })
    expect(readResponse(200, { errors: [{ message: 'Unauthorized.', status: 401 }], data: null })).toEqual({ kind: 'signed-out' })
  })

  // Mutation: read the gate's 403 as an error, and the tracker shows AniList's words with no way back.
  test("the CSRF gate's 403 is a lost session, not an error", () => {
    expect(readResponse(403, GATE_REFUSED_BODY)).toEqual({ kind: 'session-lost' })
    expect(readResponse(403, { errors: [{ message: 'Forbidden.', status: 403 }], data: null }), 'any other 403 is an error')
      .toEqual({ kind: 'error', message: inEnglish('AniList answered 403: Forbidden.') })
  })

  test('a 429 is a rate limit, in the status or in the body', () => {
    expect(readResponse(429, null)).toEqual({ kind: 'rate-limited' })
    expect(readResponse(200, { errors: [{ message: 'Too Many Requests.', status: 429 }] })).toEqual({ kind: 'rate-limited' })
  })

  test('errors inside a 200 are errors, with what AniList said', () => {
    const validation = { errors: [{ message: 'validation', status: 400, validation: { id: ['The selected id is invalid.'] } }], data: { DeleteMediaListEntry: null } }
    expect(readResponse(400, validation)).toEqual({ kind: 'error', message: inEnglish('AniList answered 400: validation The selected id is invalid.') })
    expect(readResponse(200, { data: null })).toEqual({ kind: 'error', message: inEnglish('AniList answered 200 with nothing to read') })
  })

  test('data is data', () => {
    expect(readResponse(200, { data: { Viewer: { id: 1 } } })).toEqual({ kind: 'data', data: { Viewer: { id: 1 } } })
  })

  // Mutation: mark every 404, and an outage's 404 page reads as an id AniList holds as no media of its type.
  test('a 404 with Media null is AniList holding no media of that type at the id, and no other answer is', () => {
    const message = inEnglish('AniList answered 404: Not Found.')
    const errors = [{ message: 'Not Found.', status: 404 }]
    expect(readResponse(404, NO_MEDIA_RECORDED)).toEqual({ kind: 'error', message, noMedia: true })
    expect(readResponse(404, NO_MEDIA_TRACKING), 'its nulled Viewer is no signed-out viewer').toEqual({ kind: 'error', message, noMedia: true })
    expect(readResponse(404, null), 'a page that is no JSON').toEqual({ kind: 'error', message: inEnglish('AniList answered 404 with nothing to read') })
    expect(readResponse(404, { errors })).toEqual({ kind: 'error', message })
    expect(readResponse(404, { errors, data: null })).toEqual({ kind: 'error', message })
    expect(readResponse(404, { errors, data: { Viewer: null } }), 'no Media asked').toEqual({ kind: 'error', message })
    expect(readResponse(200, { errors, data: { Media: null } }), 'not a 404').toEqual({ kind: 'error', message: inEnglish('AniList answered 200: Not Found.') })
  })
})

// main's documents at 0.0.114, copied whole, so a change to an anime's request shows here
const MAIN_ENTRY_FIELDS = `
  id
  status
  progress
  scoreRaw: score(format: POINT_100)
  repeat
  private
  startedAt { year month day }
  completedAt { year month day }
  updatedAt
`
const MAIN_MEDIA_FIELDS = `
  id
  episodes
  siteUrl
  title { userPreferred }
  coverImage { large }
`
const MAIN_TRACKING_QUERY = `
  query StubTracking($mediaId: Int) {
    Viewer { id name mediaListOptions { scoreFormat } }
    Media(id: $mediaId, type: ANIME) {
      ${MAIN_MEDIA_FIELDS}
      mediaListEntry { ${MAIN_ENTRY_FIELDS} }
    }
  }
`
const MAIN_LIST_QUERY = `
  query StubList($userId: Int, $chunk: Int, $perChunk: Int) {
    MediaListCollection(userId: $userId, type: ANIME, chunk: $chunk, perChunk: $perChunk) {
      hasNextChunk
      lists {
        entries {
          ${MAIN_ENTRY_FIELDS}
          media {
            ${MAIN_MEDIA_FIELDS}
            status
            format
            nextAiringEpisode { episode airingAt }
          }
        }
      }
    }
  }
`
const MAIN_ENTRY_ID_QUERY = `
  query StubListEntryId($mediaId: Int) {
    Media(id: $mediaId, type: ANIME) { id mediaListEntry { id } }
  }
`
const MAIN_SAVE = `
  mutation StubSaveListEntry($mediaId: Int, $status: MediaListStatus, $progress: Int, $scoreRaw: Int) {
    SaveMediaListEntry(mediaId: $mediaId, status: $status, progress: $progress, scoreRaw: $scoreRaw) {
      ${MAIN_ENTRY_FIELDS}
      media { ${MAIN_MEDIA_FIELDS} }
    }
  }
`

describe("an anime's requests", () => {
  test.each(['ANIME', 'MANGA'] as const)('only a title editor requests personal fields for %s', type => {
    for (const query of [trackingQuery(type), listQuery(type)]) {
      expect(query).not.toMatch(/\b(notes|isFavourite|customLists)\b/)
    }
    const query = trackingQuery(type, true)
    expect(query).toContain(type === 'MANGA' ? 'mangaList { customLists }' : 'animeList { customLists }')
    expect(query).not.toContain(type === 'MANGA' ? 'animeList' : 'mangaList')
    expect(query).toContain('isFavourite')
    expect(query).toMatch(/mediaListEntry \{[^]*\bnotes\b[^]*\bcustomLists\b/)
  })

  test('only the whole list asks for larger artwork and main studios', () => {
    expect(trackingQuery('ANIME')).toBe(MAIN_TRACKING_QUERY)
    expect(listQuery('ANIME')).toBe(MAIN_LIST_QUERY.replace('coverImage { large }', 'coverImage { extraLarge large }\n  studios(isMain: true) { nodes { name } }'))
    expect(entryIdQuery('ANIME')).toBe(MAIN_ENTRY_ID_QUERY)
    for (const built of [saveRequest(154587, { status: 'REWATCHING', progress: 3, score: 85 }), saveRequest(154587, { status: 'REWATCHING', progress: 3, score: 85 }, 'ANIME')]) {
      if ('error' in built) throw new Error(built.error)
      expect(built.request).toEqual({ query: MAIN_SAVE, variables: { mediaId: 154587, status: 'REPEATING', progress: 3, scoreRaw: 85 } })
    }
  })
})

describe("a book's requests", () => {
  // Mutation: build every query with type ANIME, and a book is read from the anime list.
  test('ask for a MANGA by its id, its list of MANGA, with its volumes, chapters, type and MyAnimeList id', () => {
    for (const query of [trackingQuery('MANGA'), entryIdQuery('MANGA')]) {
      expect(query).toContain('Media(id: $mediaId, type: MANGA)')
      expect(query).not.toContain('ANIME')
    }
    expect(listQuery('MANGA')).toContain('MediaListCollection(userId: $userId, type: MANGA, chunk: $chunk, perChunk: $perChunk)')
    expect(listQuery('MANGA')).not.toContain('ANIME')
    expect(listQuery('MANGA')).toContain('coverImage { extraLarge large }')
    expect(listQuery('MANGA')).not.toContain('studios')
    for (const query of [trackingQuery('MANGA'), listQuery('MANGA')]) {
      for (const field of ['progressVolumes', 'type', 'chapters', 'volumes', 'idMal', 'countryOfOrigin']) expect(query).toMatch(new RegExp(`^\\s*${field}$`, 'm'))
    }
  })

  // Mutation: send progressVolumes whatever the entry names, and a chapter raise clears AniList's volumes.
  test('send progressVolumes only when the entry names it, an explicit null as 0', () => {
    const chapters = saveRequest(30001, { progress: 41 }, 'MANGA')
    if ('error' in chapters) throw new Error(chapters.error)
    expect(chapters.request.variables).toEqual({ mediaId: 30001, progress: 41 })
    expect(chapters.request.query).not.toContain('$progressVolumes')

    const volumes = saveRequest(30001, { progressVolumes: 6 }, 'MANGA')
    if ('error' in volumes) throw new Error(volumes.error)
    expect(volumes.request.variables).toEqual({ mediaId: 30001, progressVolumes: 6 })
    expect(argumentsOf(volumes.request.query)).toEqual(['mediaId', 'progressVolumes'])
    expect(volumes.request.query).toContain('$progressVolumes: Int')

    const cleared = saveRequest(30001, { progressVolumes: null }, 'MANGA')
    if ('error' in cleared) throw new Error(cleared.error)
    expect(cleared.request.variables).toEqual({ mediaId: 30001, progressVolumes: 0 })
  })

  test('read back the fields a book is shown with, and keep the mutation on the media id alone', () => {
    const built = saveRequest(30001, { status: 'WATCHING' }, 'MANGA')
    if ('error' in built) throw new Error(built.error)
    expect(built.request.query).toContain('progressVolumes\n')
    expect(built.request.query).toMatch(/media \{[\s\S]*\n {2}chapters\n/)
    expect(argumentsOf(built.request.query)).toEqual(['mediaId', 'status'])
  })

  test.each([[-1], [2.5]])('refuse a volume count of %s before anything is sent', volumes => {
    const built = saveRequest(30001, { progressVolumes: volumes }, 'MANGA')
    expect('error' in built && built.error).toEqual(inEnglish(expect.stringContaining('Progress')))
  })

  // Mutations: send volumes for every type, or check them for every type, and an anime's save gains a field, or a
  // refusal, it never had.
  test('the control: an anime save naming volumes sends exactly what it sent before books', () => {
    for (const progressVolumes of [2, null, -1, 1.5]) {
      for (const type of [undefined, 'ANIME'] as const) {
        const built = saveRequest(154587, { progress: 3, progressVolumes }, type)
        expect(built, `progressVolumes ${progressVolumes}`).toEqual(saveRequest(154587, { progress: 3 }))
        if ('error' in built) throw new Error(built.error)
        expect(built.request.variables).toEqual({ mediaId: 154587, progress: 3 })
      }
    }
  })
})

describe('an AniList book as stub shows it', () => {
  // Mutation: read the episode count for every kind, and a manga reads as 0 chapters long.
  test("counts its chapters, carries its volumes and links AniList's manga page", () => {
    expect(listEntryOf(MONSTER, MONSTER_ENTRY)).toMatchObject({
      _id: 'anilist:398730001',
      mediaUri: 'anilist:30001',
      progress: 40,
      progressVolumes: 5,
      episodeCount: 162,
      url: 'https://anilist.co/manga/30001',
      title: 'MONSTER',
    })
    expect(listEntryOf({ ...MONSTER, siteUrl: null }, MONSTER_ENTRY).url).toBe('https://anilist.co/manga/30001')
  })

  test('an anime entry carries no volume field, as before', () => {
    expect(listEntryOf(FRIEREN, { ...FRIEREN_ENTRY, progressVolumes: 3 })).not.toHaveProperty('progressVolumes')
  })

  // Mutation: name a book by its MyAnimeList id under `mal`, and Monster joins Cowboy Bebop (mal:1).
  test('a list item names its AniList id and its MyAnimeList manga id, never an anime one, and its book format', () => {
    const item = listItemOf(MONSTER_LIST_MEDIA, MONSTER_ENTRY)
    expect(item).toMatchObject({ episodeCount: 162, type: 'MANGA', mediaStatus: 'FINISHED', ids: ['anilist:30001', 'malmanga:1'] })
    expect(item.ids!.some(id => id.startsWith('mal:'))).toBe(false)
    expect(listItemOf({ ...MONSTER_LIST_MEDIA, format: 'NOVEL' }, MONSTER_ENTRY).type).toBe('NOVEL')
    expect(listItemOf({ ...MONSTER_LIST_MEDIA, format: 'ONE_SHOT' }, MONSTER_ENTRY).type).toBe('ONE_SHOT')
    expect(listItemOf({ ...MONSTER_LIST_MEDIA, format: 'TV' }, MONSTER_ENTRY).type, 'an anime format is no book format').toBeNull()
    expect(listItemOf({ ...MONSTER_LIST_MEDIA, idMal: null }, MONSTER_ENTRY).ids).toEqual(['anilist:30001'])
    expect(listItemOf({ ...MONSTER_LIST_MEDIA, countryOfOrigin: 'KR' }, MONSTER_ENTRY).countryOfOrigin, 'its country, which reads a Korean comic as a webtoon').toBe('KR')
    expect([18, null].map(volumes => listItemOf({ ...MONSTER_LIST_MEDIA, volumes }, MONSTER_ENTRY).volumeCount), 'its volumes, which stop a list\'s + at the last').toEqual([18, null])
  })

  test('a book list offers the full-size cover and keeps the image the tracker already supplied', () => {
    const coverImage = { extraLarge: 'https://s4.anilist.co/large/monster.jpg', large: 'https://s4.anilist.co/medium/monster.jpg' }
    const item = listItemOf({ ...MONSTER_LIST_MEDIA, coverImage }, MONSTER_ENTRY)
    expect(item.poster).toBe(coverImage.extraLarge)
    expect(item.entry.cover).toBe(coverImage.large)
    expect(item.studios).toBeUndefined()
  })

  test('the control: an anime list item names no ids and no book format', () => {
    const item = listItemOf({ ...AIRING_LIST_ENTRY.media, countryOfOrigin: 'KR' }, AIRING_LIST_ENTRY)
    expect(item).not.toHaveProperty('ids')
    expect(item).not.toHaveProperty('countryOfOrigin')
    expect(item).not.toHaveProperty('volumeCount')
    expect(listItemOf({ ...AIRING_LIST_ENTRY.media, format: 'MANGA' }, AIRING_LIST_ENTRY).type).toBeNull()
  })
})
