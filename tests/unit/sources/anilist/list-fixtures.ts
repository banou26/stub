// AniList answers for the tracker's tests.
//
// RECORDED from anilist.co/graphql on 2026-09-27, signed out, with the CSRF pair stub's metadata code
// uses: `SIGNED_OUT_BODY` (HTTP 401, the whole query refused, `Media` null beside `Viewer`), and the
// media half of `FRIEREN`, which any caller may read.
//
// SHAPED from the schema (introspected 2026-09-26, scratchpad research/intro.out): the viewer and the
// list entry. Those need a signed-in session, which no test here can hold; the main session checks them
// live with the owner signed in.

import type { AnilistEntry, AnilistMedia, AnilistViewer } from '../../../../src/sources/anilist/list-api'

export const SIGNED_OUT_BODY = {
  errors: [{ message: 'Unauthorized.', status: 401, locations: [{ line: 2, column: 25 }] }],
  data: { Viewer: null, Media: null },
}

/**
 * RECORDED from anilist.co/graphql on 2026-12-01, HTTP 403: a fresh CSRF token sent with no session cookie,
 * one error per field. The session page answers it in a frame whose copy of the viewer's session lapsed,
 * and a cross-site frame answered it for a token it had just read.
 */
export const GATE_REFUSED_BODY = {
  errors: [
    { message: 'Forbidden. (Use graphql subdomain)', status: 403, locations: [{ line: 1, column: 9 }] },
    { message: 'Forbidden. (Use graphql subdomain)', status: 403, locations: [{ line: 1, column: 23 }] },
  ],
  data: { Viewer: null, Media: null },
}

export const FRIEREN_PUBLIC = {
  data: {
    Media: {
      id: 154587,
      episodes: 28,
      siteUrl: 'https://anilist.co/anime/154587',
      title: { userPreferred: 'Sousou no Frieren' },
      coverImage: { large: 'https://s4.anilist.co/file/anilistcdn/media/anime/cover/medium/bx154587-qQTzQnEJJ3oB.jpg' },
      mediaListEntry: null,
    },
  },
}

export const FRIEREN: AnilistMedia = FRIEREN_PUBLIC.data.Media

export const VIEWER: AnilistViewer = { id: 5_551_234, name: 'viewer', mediaListOptions: { scoreFormat: 'POINT_10_DECIMAL' } }

export const FRIEREN_ENTRY: AnilistEntry = {
  id: 398_761_234,
  status: 'CURRENT',
  progress: 12,
  scoreRaw: 85,
  repeat: 0,
  private: false,
  startedAt: { year: 2026, month: 1, day: 10 },
  completedAt: { year: null, month: null, day: null },
  updatedAt: 1_789_905_600,
}

/** The tracking query's answer with the entry present. */
export const LISTED_BODY = { data: { Viewer: VIEWER, Media: { ...FRIEREN, mediaListEntry: FRIEREN_ENTRY } } }

/** The tracking query's answer signed in, with nothing listed. */
export const NOT_LISTED_BODY = { data: { Viewer: VIEWER, Media: { ...FRIEREN, mediaListEntry: null } } }

/**
 * Two entries of the whole list as `MediaListCollection(userName, type: ANIME, status_in: [CURRENT, REPEATING])`
 * answered for a public list, signed out, 2026-10-29: the entry's progress and updatedAt and the media's id,
 * status, episodes, format and nextAiringEpisode RECORDED; that read asked for nothing else, so the entry's other
 * fields and the media's titles, cover and page are SHAPED from the schema.
 */
const SHAPED_ENTRY = { status: 'CURRENT', scoreRaw: 0, repeat: 0, private: false, startedAt: { year: null, month: null, day: null }, completedAt: { year: null, month: null, day: null } }
const shapedMedia = (id: number) => ({ siteUrl: `https://anilist.co/anime/${id}`, title: { userPreferred: `Anime ${id}` }, coverImage: { large: `https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx${id}.jpg` } })

export const AIRING_LIST_ENTRY = {
  ...SHAPED_ENTRY,
  id: 501_212_888,
  progress: 5,
  updatedAt: 1793039474,
  media: { ...shapedMedia(212888), id: 212888, status: 'RELEASING', episodes: 12, format: 'ONA', nextAiringEpisode: { episode: 6, airingAt: 1793543400 } },
}

export const FINISHED_LIST_ENTRY = {
  ...SHAPED_ENTRY,
  id: 501_159_559,
  progress: 0,
  updatedAt: 0,
  media: { ...shapedMedia(159559), id: 159559, status: 'FINISHED', episodes: 13, format: 'TV', nextAiringEpisode: null },
}

export const listBody = (entries: unknown[], hasNextChunk = false) =>
  ({ data: { MediaListCollection: { hasNextChunk, lists: [{ entries }] } } })

/**
 * RECORDED from graphql.anilist.co on 2026-12-06, signed out: `Media(id: 30001, type: MANGA)` with a book's
 * media fields, Monster, whose MyAnimeList manga id is 1 (MyAnimeList's anime 1 is Cowboy Bebop).
 */
export const MONSTER_PUBLIC = {
  data: {
    Media: {
      id: 30001,
      episodes: null,
      siteUrl: 'https://anilist.co/manga/30001',
      title: { userPreferred: 'MONSTER' },
      coverImage: { large: 'https://s4.anilist.co/file/anilistcdn/media/manga/cover/medium/bx30001-Knby7l1jevE7.jpg' },
      type: 'MANGA',
      chapters: 162,
      idMal: 1,
      mediaListEntry: null,
    },
  },
}

export const MONSTER: AnilistMedia = MONSTER_PUBLIC.data.Media

/** RECORDED there the same day: the list read's other media fields, for the same book. */
export const MONSTER_LIST_MEDIA = { ...MONSTER, status: 'FINISHED', format: 'MANGA', nextAiringEpisode: null }

/** SHAPED from the schema (`MediaList.progressVolumes: Int`, introspected 2026-12-06): a book's entry. */
export const MONSTER_ENTRY: AnilistEntry = { ...FRIEREN_ENTRY, id: 398_730_001, progress: 40, progressVolumes: 5 }

/**
 * RECORDED from graphql.anilist.co on 2026-12-07, signed out, HTTP 404: `GenreCollection` beside
 * `Media(id: 30001, type: ANIME)`, an id AniList holds as a manga. Every field of `data` comes back null.
 */
export const NO_MEDIA_RECORDED = { errors: [{ message: 'Not Found.', status: 404 }], data: { GenreCollection: null, Media: null } }

/**
 * INFERRED from it, for a signed-in session no test here holds: the tracking query's answer, `Viewer` where
 * `GenreCollection` was, and the entry id lookup's, which asks `Media` alone (that answered 404 with `Media` null
 * signed out on 2026-12-06).
 */
export const NO_MEDIA_TRACKING = { errors: [{ message: 'Not Found.', status: 404 }], data: { Viewer: null, Media: null } }
export const NO_MEDIA_ENTRY = { errors: [{ message: 'Not Found.', status: 404 }], data: { Media: null } }
