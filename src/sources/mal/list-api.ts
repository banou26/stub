// The viewer's MyAnimeList lists, anime and manga, as the MyAnimeList tracker reads and writes them: what
// each answer the page script hands back means, how a list row maps onto stub's list entries, and which
// writes a save takes. Import free apart from types, ./page-text.ts, the messages it writes and the page
// script's MAL_MEDIA table, so every mapping is pinned under vitest.

import type { ListEntry, ListEntryInput, ListItem, ListStatus, MediaStatus, MediaType, Medium, Tracker } from '../../generated/schema/types.generated'
import type { Said, SaidMessage } from '../../i18n/said'
import type { MalListStatus, MalPageAnswer, MalWhoAmI, MalWrite } from './session-page'

import { forPage } from '../../i18n/said'
import { isScored, nativeScore } from '../../tracking/score-scale'
import { endedSignedOut, episodesOf, isBlockPage } from './page-text'
import { MAL_MEDIA } from './session-page'
import { malLargeImage } from '../mal-image'

export const MAL_TRACKER_ID = 'mal'
export const MAL_URL = 'https://myanimelist.net'
export const MAL_ICON = 'https://cdn.myanimelist.net/images/favicon.ico'
/** MyAnimeList's one scale: whole points from 1 to 10, 0 being no score. */
export const MAL_SCORE_SCALE = 'POINT_10'

/**
 * How many rows one load.json page held (300, measured 2026-09-29 on the anime list, and INFERRED for the
 * manga list). Only a cost rule reads it: a list that fits in one page is read whole rather than by its
 * recent changes. Paging never relies on it.
 */
export const LIST_PAGE_SIZE = 300

/**
 * One row of load.json as the tracker keeps it, read off the list of `medium` (absent: the anime list).
 * `animeId` is its MyAnimeList id in that medium (a manga's in a BOOK row), `progress` and `episodes` what
 * was read and the count (chapters in a BOOK row), `volumes` and `volumeCount` a BOOK row's volumes.
 * `status` is MyAnimeList's own number, `rewatching` its raw rewatch or reread flag whatever the status,
 * `score` 0 to 10 (0 is no score), `updatedAt` unix seconds, `airing` its airing or publishing status and
 * `mediaType` its media type string.
 */
export type MalListRow = {
  medium?: Medium
  animeId: number
  status: number
  rewatching: boolean
  score: number
  progress: number
  episodes: number | null
  volumes?: number
  volumeCount?: number | null
  title: string | null
  url: string
  cover: string | null
  updatedAt: number | null
  airing: number | null
  mediaType: string | null
}

const whole = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value
  : typeof value === 'string' && /^\d+$/.test(value) ? Number(value)
  : undefined

/**
 * A load.json row of the list of `medium`, read tolerantly under the keys MAL_MEDIA names. `is_rewatching`
 * came as 0 and as "" (measured), so only 1 or "1" is a rewatch. `anime_num_episodes` 0 is a count
 * MyAnimeList does not know yet, as a manga's chapters and volumes are. The start and finish dates are
 * never read: two digit years, in a format that may follow a setting of the list's owner.
 */
export const rowOf = (raw: unknown, medium: Medium = 'VIDEO'): MalListRow | undefined => {
  if (!raw || typeof raw !== 'object') return undefined
  const row = raw as Record<string, unknown>
  const keys = MAL_MEDIA[medium]
  const animeId = whole(row[keys.id])
  const status = whole(row.status)
  if (!animeId || status === undefined) return undefined
  const { [keys.row.url]: url, [keys.row.title]: title, [keys.row.image]: image, [keys.row.format]: format, [keys.again]: again } = row
  return {
    ...medium === 'BOOK' ? { medium } : {},
    animeId,
    status,
    rewatching: again === 1 || again === '1',
    score: Math.min(10, whole(row.score) ?? 0),
    progress: whole(row[keys.progress]) ?? 0,
    episodes: whole(row[keys.row.count]) || null,
    ...keys.volumes && keys.row.volumeCount ? { volumes: whole(row[keys.volumes]) ?? 0, volumeCount: whole(row[keys.row.volumeCount]) || null } : {},
    title: typeof title === 'string' ? title : typeof title === 'number' ? String(title) : null,
    url: `${MAL_URL}${typeof url === 'string' && url.startsWith('/') ? url : `/${keys.own}/${animeId}`}`,
    cover: typeof image === 'string' && image ? image : null,
    updatedAt: whole(row.updated_at) || null,
    airing: whole(row[keys.row.status]) ?? null,
    mediaType: typeof format === 'string' ? format : null,
  }
}

/** What one answer said, before it means anything about a media. */
export type MalRead<T> =
  | { kind: 'data', data: T }
  | { kind: 'signed-out' }
  | { kind: 'blocked', retryAfter: number | null }
  | { kind: 'error', message: Said }

const NOT_JSON = Symbol('not json')

const parsed = (text: string): unknown => {
  try { return JSON.parse(text) as unknown } catch { return NOT_JSON }
}

const isOk = (status: number) => status >= 200 && status < 300

// {"errors":[{"message":"invalid request"}]}, MyAnimeList's JSON refusal (measured on a 400)
const errorMessageOf = (body: unknown) => {
  const message = (body as { errors?: { message?: unknown }[] } | null)?.errors?.[0]?.message
  return typeof message === 'string' && message ? message : undefined
}

const answered = (status: number) =>
  forPage.formatMessage({ id: 'MyAnimeList answered {status}', defaultMessage: 'MyAnimeList answered {status}' }, { status })
// `said` is MyAnimeList's own words
const refusedWith = (status: number, said: string) =>
  forPage.formatMessage({ id: 'MyAnimeList answered {status}: {said}', defaultMessage: 'MyAnimeList answered {status}: {said}' }, { status, said })

/** Who a fresh about.php says the session is. */
export const readWhoAmI = (answer: MalWhoAmI): MalRead<string> =>
  answer.blocked ? { kind: 'blocked', retryAfter: answer.retryAfter }
  : !answer.page ? { kind: 'error', message: forPage.formatMessage({ id: 'MyAnimeList answered {status} with a page stub could not read', defaultMessage: 'MyAnimeList answered {status} with a page stub could not read' }, { status: answer.status }) }
  : !answer.user ? { kind: 'signed-out' }
  : { kind: 'data', data: answer.user }

/**
 * One load.json page. JSON is read FIRST: a JSON array is the list whatever text the viewer put in it,
 * so a note saying "request blocked" is data. A body that is not JSON is never a list: a block page,
 * or an interstitial served in its place, which is read as blocked too, since pausing costs one viewer
 * a few minutes where asking again costs everyone on FKN's shared egress. `medium` is the list's.
 */
export const readListPage = (answer: MalPageAnswer, medium?: Medium): MalRead<MalListRow[]> => {
  if (endedSignedOut(answer.url)) return { kind: 'signed-out' }
  if (answer.status === 429) return { kind: 'blocked', retryAfter: answer.retryAfter }
  const body = parsed(answer.text)
  if (body !== NOT_JSON) {
    if (isOk(answer.status) && Array.isArray(body)) {
      const rows = body.flatMap(raw => rowOf(raw, medium) ?? [])
      // a page none of whose rows reads under the keys MAL_MEDIA names (the manga list's are inferred) is no list, never an empty one
      if (rows.length || !body.length) return { kind: 'data', data: rows }
    }
    const said = errorMessageOf(body)
    if (answer.status >= 400 && answer.status < 500 && said) return { kind: 'error', message: refusedWith(answer.status, said) }
    return { kind: 'error', message: forPage.formatMessage({ id: 'MyAnimeList answered {status} with a list it could not read', defaultMessage: 'MyAnimeList answered {status} with a list it could not read' }, { status: answer.status }) }
  }
  if (answer.status === 403 || isOk(answer.status) || isBlockPage(answer.text)) return { kind: 'blocked', retryAfter: answer.retryAfter }
  return { kind: 'error', message: answered(answer.status) }
}

/**
 * A hover card's episode count, null when MyAnimeList names none. A card that says no count is still
 * a card; an answer that is not one is an error, and never a pause unless it is MyAnimeList refusing.
 */
export const readCard = (answer: MalPageAnswer): MalRead<number | null> => {
  if (answer.status === 429) return { kind: 'blocked', retryAfter: answer.retryAfter }
  const episodes = isOk(answer.status) ? episodesOf(answer.text) : undefined
  if (episodes !== undefined) return { kind: 'data', data: episodes }
  if (answer.status === 403 || isBlockPage(answer.text)) return { kind: 'blocked', retryAfter: answer.retryAfter }
  return { kind: 'error', message: forPage.formatMessage({ id: 'MyAnimeList answered {status} with no card stub could read', defaultMessage: 'MyAnimeList answered {status} with no card stub could read' }, { status: answer.status }) }
}

/**
 * One write's answer. A 2xx is accepted and its body never read: what add.json and edit.json answer
 * was not measured, and the delete follows a redirect onto an HTML page that carries the viewer's own
 * notes. The tracker reads the list back instead.
 */
export const readWriteAnswer = (answer: MalPageAnswer): MalRead<null> => {
  if (endedSignedOut(answer.url)) return { kind: 'signed-out' }
  if (answer.status === 429) return { kind: 'blocked', retryAfter: answer.retryAfter }
  const body = parsed(answer.text)
  if (answer.status === 403 && body === NOT_JSON) return { kind: 'blocked', retryAfter: answer.retryAfter }
  if (isOk(answer.status)) return { kind: 'data', data: null }
  const said = body === NOT_JSON ? undefined : errorMessageOf(body)
  if (answer.status >= 400 && answer.status < 500 && said) return { kind: 'error', message: refusedWith(answer.status, said) }
  return { kind: 'error', message: answered(answer.status) }
}

const FROM_MAL: Record<number, ListStatus> = { 1: 'WATCHING', 2: 'COMPLETED', 3: 'PAUSED', 4: 'DROPPED', 6: 'PLANNING' }

/**
 * A row's status in stub's words. The rewatch flag counts only beside status 2, as in MyAnimeList's
 * own `getIsCompleted` (`2 === status && 1 !== is_rewatching`). Null for a status stub does not know,
 * and the entry is still listed.
 */
export const statusOf = (row: Pick<MalListRow, 'status' | 'rewatching'>): ListStatus | null =>
  row.status === 2 && row.rewatching ? 'REWATCHING' : FROM_MAL[row.status] ?? null

/** MyAnimeList's status for each of stub's. A rewatch is status 2 with the flag set. */
export const TO_MAL: Record<ListStatus, Exclude<MalListStatus, 7>> = {
  WATCHING: 1,
  REWATCHING: 2,
  COMPLETED: 2,
  PAUSED: 3,
  DROPPED: 4,
  PLANNING: 6,
}

/**
 * A 0 to 100 score as MyAnimeList keeps it, a whole number from 0 (no score) to 10: score-scale.ts's
 * POINT_10, rounded DOWN and never below 1 as AniList keeps it (measured on graphql.anilist.co), so the
 * star shows exactly what MyAnimeList stores. MAL-Sync rounds instead (api
 * single.ts:126-137); stub does not follow it there.
 */
export const malScore = (score?: number | null): number => isScored(score) ? nativeScore(score, MAL_SCORE_SCALE) : 0

/**
 * One row as a stub list entry, a BOOK row's with its volumes. MyAnimeList numbers anime and manga apart,
 * so a manga's `_id` names its list and never meets the anime of the same number; an anime's is what it
 * always was. MyAnimeList's dates and rewatch count are not read in this slice.
 */
export const listEntryOf = (user: string, row: MalListRow): ListEntry => ({
  _id: `${MAL_TRACKER_ID}:${user}:${row.medium === 'BOOK' ? `${MAL_MEDIA.BOOK.own}:` : ''}${row.animeId}`,
  tracker: MAL_TRACKER_ID,
  mediaUri: `${MAL_MEDIA[row.medium ?? 'VIDEO'].origin}:${row.animeId}`,
  status: statusOf(row),
  progress: row.progress,
  score: row.score ? row.score * 10 : null,
  startedAt: null,
  completedAt: null,
  rewatchCount: null,
  updatedAt: row.updatedAt ? new Date(row.updatedAt * 1_000).toISOString() : null,
  url: row.url,
  title: row.title,
  cover: row.cover,
  episodeCount: row.episodes,
  ...row.medium === 'BOOK' ? { progressVolumes: row.volumes ?? null } : {},
})

/**
 * The airing or publishing status as stub's status. An anime's 1 airing and 2 finished are the two values
 * 191 Watching rows of a public list held (measured 2026-10-29). A manga's 1, 3 and 4 are what
 * MyAnimeList's list page words as Publishing, Not Yet Published and On Hiatus; its 2 is inferred. Any
 * other is left unsaid.
 */
const RELEASE: Record<Medium, Record<number, MediaStatus>> = {
  VIDEO: { 1: 'RELEASING', 2: 'FINISHED' },
  BOOK: { 1: 'RELEASING', 2: 'FINISHED', 3: 'NOT_YET_RELEASED', 4: 'HIATUS' },
}

/** The media type string as stub's format: the five an anime list's rows held, and a manga's INFERRED (no manga list was read). */
const MEDIA_TYPES: Record<Medium, Record<string, MediaType>> = {
  VIDEO: { TV: 'TV', Movie: 'MOVIE', OVA: 'OVA', ONA: 'ONA', 'TV Special': 'SPECIAL' },
  BOOK: { Manga: 'MANGA', Manhwa: 'MANGA', Manhua: 'MANGA', 'Light Novel': 'NOVEL', Novel: 'NOVEL', 'One-shot': 'ONE_SHOT' },
}

// a manga's media type naming where it comes from, as MyAnimeList's list words a Korean or Chinese comic (INFERRED)
const COUNTRY_OF: Record<string, string> = { Manhwa: 'KR', Manhua: 'CN' }

/** One row as an item of the viewer's whole list. MyAnimeList's list states no schedule. */
export const listItemOf = (user: string, row: MalListRow): ListItem => {
  const poster = malLargeImage(row.cover)
  return {
    entry: listEntryOf(user, row),
    ...poster !== row.cover && { poster },
    episodeCount: row.episodes,
    mediaStatus: row.airing == null ? null : RELEASE[row.medium ?? 'VIDEO'][row.airing] ?? null,
    type: row.mediaType ? MEDIA_TYPES[row.medium ?? 'VIDEO'][row.mediaType] ?? null : null,
    nextAiringEpisode: null,
    ...row.medium === 'BOOK' ? { countryOfOrigin: row.mediaType && COUNTRY_OF[row.mediaType] || null, volumeCount: row.volumeCount ?? null } : {},
  }
}

/** What the list should show once a phase of a save landed, its volumes only when the save named them. */
export type MalExpect = { status: ListStatus, progress?: number, score?: number, volumes?: number }

/** Steps sent together, then checked against the list before anything after them goes out. */
export type MalPhase = { steps: MalWrite[], expect: MalExpect }

export type MalPlan = { phases: MalPhase[] } | { noop: true } | { error: Said }

const UNKNOWN_STATUS = forPage.formatMessage({ id: 'MyAnimeList lists it under a status stub does not know: change it on myanimelist.net', defaultMessage: 'MyAnimeList lists it under a status stub does not know: change it on myanimelist.net' })
const NOT_SHOWN_YET = forPage.formatMessage({ id: "MyAnimeList's list does not show the save yet", defaultMessage: "MyAnimeList's list does not show the save yet" })

const AGAIN: Record<Medium, { fromCompleted: Said, flagged: Said, ends: Said, kept: Said }> = {
  VIDEO: {
    fromCompleted: forPage.formatMessage({ id: 'MyAnimeList starts a rewatch on a completed entry: save it as Completed first', defaultMessage: 'MyAnimeList starts a rewatch on a completed entry: save it as Completed first' }),
    flagged: forPage.formatMessage({ id: 'MyAnimeList keeps a rewatch flag on this entry: change it on myanimelist.net', defaultMessage: 'MyAnimeList keeps a rewatch flag on this entry: change it on myanimelist.net' }),
    ends: forPage.formatMessage({ id: 'MyAnimeList ends a rewatch as Completed: save it as Completed, or change it on myanimelist.net', defaultMessage: 'MyAnimeList ends a rewatch as Completed: save it as Completed, or change it on myanimelist.net' }),
    kept: forPage.formatMessage({ id: 'MyAnimeList kept it as Completed, so the rewatch did not start', defaultMessage: 'MyAnimeList kept it as Completed, so the rewatch did not start' }),
  },
  BOOK: {
    fromCompleted: forPage.formatMessage({ id: 'MyAnimeList starts a reread on a completed entry: save it as Completed first', defaultMessage: 'MyAnimeList starts a reread on a completed entry: save it as Completed first' }),
    flagged: forPage.formatMessage({ id: 'MyAnimeList keeps a reread flag on this entry: change it on myanimelist.net', defaultMessage: 'MyAnimeList keeps a reread flag on this entry: change it on myanimelist.net' }),
    ends: forPage.formatMessage({ id: 'MyAnimeList ends a reread as Completed: save it as Completed, or change it on myanimelist.net', defaultMessage: 'MyAnimeList ends a reread as Completed: save it as Completed, or change it on myanimelist.net' }),
    kept: forPage.formatMessage({ id: 'MyAnimeList kept it as Completed, so the reread did not start', defaultMessage: 'MyAnimeList kept it as Completed, so the reread did not start' }),
  },
}

const NOT_A_PROGRESS = forPage.formatMessage({ id: 'Progress has to be a whole number of episodes', defaultMessage: 'Progress has to be a whole number of episodes' })
const NOT_A_SCORE = forPage.formatMessage({ id: 'A score is a whole number from 0 to 100', defaultMessage: 'A score is a whole number from 0 to 100' })

const isNamed = (input: ListEntryInput, field: keyof ListEntryInput) => field in input && input[field] !== undefined

const isWhole = (value: number | null | undefined) => value == null || (Number.isInteger(value) && value >= 0)

const overCount = (medium: Medium, count: number) =>
  medium === 'BOOK'
    ? forPage.formatMessage({ id: 'MyAnimeList counts {count, plural, one {{count} chapter} other {{count} chapters}} for this manga', defaultMessage: 'MyAnimeList counts {count, plural, one {{count} chapter} other {{count} chapters}} for this manga' }, { count })
    : forPage.formatMessage({ id: 'MyAnimeList counts {count, plural, one {{count} episode} other {{count} episodes}} for this anime', defaultMessage: 'MyAnimeList counts {count, plural, one {{count} episode} other {{count} episodes}} for this anime' }, { count })

/**
 * The writes a save takes on the MyAnimeList list of `medium`, or why it takes none. One rule for both
 * lists, under the keys MAL_MEDIA names.
 *
 * Only what MyAnimeList's own list page sends goes out: the id and `status` with the named fields (its
 * partial edits send the status every time), and add.json with every key its `addAnimeEntry` or
 * `addMangaEntry` sends. A book's volumes are clamped to its count, as the list page clamps them. No
 * MyAnimeList client sends `is_rewatching` or `is_rereading` to edit.json, so a rewatch or a reread starts
 * only on an entry already Completed, with the flag sent ALONE first: if MyAnimeList ignores it, nothing
 * on the entry changed, and the check after it says so before anything else goes out. It ends only as
 * Completed, through the list page's own "done rewatching" or "done rereading" step, which counts one
 * finished rewatch. Dates and the rewatch count are refused, null included, so nothing is half written.
 */
export const planWrite = (animeId: number, row: MalListRow | undefined, input: ListEntryInput, medium: Medium = 'VIDEO'): MalPlan => {
  const keys = MAL_MEDIA[medium]
  if (!isWhole(input.progress) || (keys.volumes && !isWhole(input.progressVolumes))) return { error: NOT_A_PROGRESS }
  if (input.score != null && !(Number.isInteger(input.score) && input.score >= 0 && input.score <= 100)) return { error: NOT_A_SCORE }
  if (isNamed(input, 'startedAt') || isNamed(input, 'completedAt') || isNamed(input, 'rewatchCount')) {
    return { error: forPage.formatMessage({ id: 'MyAnimeList takes status, progress and score from stub', defaultMessage: 'MyAnimeList takes status, progress and score from stub' }) }
  }
  const progress = isNamed(input, 'progress') ? input.progress ?? 0 : undefined
  const named = keys.volumes && isNamed(input, 'progressVolumes') ? input.progressVolumes ?? 0 : undefined
  const volumes = named !== undefined && row?.volumeCount ? Math.min(named, row.volumeCount) : named
  const score = isNamed(input, 'score') ? malScore(input.score) : undefined
  // MyAnimeList's list page clamps to its count before it sends; the server takes more, so stub asks it the same
  if (progress !== undefined && row?.episodes != null && progress > row.episodes) return { error: overCount(medium, row.episodes) }

  const fields = {
    ...score === undefined ? {} : { score },
    ...progress === undefined ? {} : { [keys.progress]: progress },
    ...volumes === undefined || !keys.volumes ? {} : { [keys.volumes]: volumes },
  }
  const on = medium === 'BOOK' ? { medium } : {}
  const volumesSent = volumes === undefined ? {} : { volumes }
  const expectOf = (status: ListStatus): MalExpect =>
    ({ status, ...progress === undefined ? {} : { progress }, ...score === undefined ? {} : { score }, ...volumesSent })

  if (!row) {
    const status = input.status
    if (!status) return { error: forPage.formatMessage({ id: 'Pick a status to add it to MyAnimeList', defaultMessage: 'Pick a status to add it to MyAnimeList' }) }
    if (status === 'REWATCHING') return { error: AGAIN[medium].fromCompleted }
    const added = { [keys.id]: animeId, status: TO_MAL[status], score: score ?? 0, [keys.progress]: progress ?? 0, ...keys.volumes ? { [keys.volumes]: volumes ?? 0 } : {} }
    return {
      phases: [{
        steps: [{ kind: 'add', fields: added, ...on }],
        expect: { status, progress: progress ?? 0, score: score ?? 0, ...volumesSent },
      }],
    }
  }

  const current = statusOf(row)
  const wanted = input.status ?? current
  if (!wanted) return { error: UNKNOWN_STATUS }
  // MyAnimeList's own edit form hides the checkbox without clearing it, so the flag can sit under any status
  if (row.rewatching && row.status !== 2 && (wanted === 'COMPLETED' || wanted === 'REWATCHING')) {
    return { error: AGAIN[medium].flagged }
  }
  if (current === 'REWATCHING' && wanted !== 'REWATCHING' && wanted !== 'COMPLETED') {
    return { error: AGAIN[medium].ends }
  }
  if (wanted === 'REWATCHING' && current !== 'REWATCHING' && current !== 'COMPLETED') return { error: AGAIN[medium].fromCompleted }

  const changes = (score !== undefined && score !== row.score) || (progress !== undefined && progress !== row.progress)
    || (volumes !== undefined && volumes !== row.volumes)
  if (wanted === current && !changes) return { noop: true }

  const edit = (status: number, extra: Record<string, number> = fields): MalWrite => ({ kind: 'edit', fields: { [keys.id]: animeId, status, ...extra }, ...on })
  if (current === 'REWATCHING' && wanted === 'COMPLETED') {
    return { phases: [{ steps: [{ kind: 'finish-rewatch', animeId, ...on }, edit(2)], expect: expectOf('COMPLETED') }] }
  }
  if (current === 'COMPLETED' && wanted === 'REWATCHING') {
    // a reread's flag on edit.json is INFERRED from the rewatch's, which is unmeasured too: the check after it tells
    const start: MalPhase = { steps: [edit(2, { [keys.again]: 1 })], expect: { status: 'REWATCHING' } }
    return { phases: changes ? [start, { steps: [edit(2)], expect: expectOf('REWATCHING') }] : [start] }
  }
  // a rewatching entry edited as REWATCHING leaves the flag out, as the list page's own edits do
  return { phases: [{ steps: [edit(TO_MAL[wanted])], expect: expectOf(wanted) }] }
}

const sameState = (a: MalListRow, b: MalListRow) =>
  a.status === b.status && a.rewatching === b.rewatching && a.progress === b.progress && a.score === b.score && a.volumes === b.volumes

/** Whether the list shows nothing of a write yet: no entry, or the entry exactly as it was before it. */
export const showsNoChange = (after: MalListRow | undefined, before: MalListRow | undefined) =>
  !after || (before !== undefined && sameState(after, before))

/** What the list shows that a phase did not ask for, said as MyAnimeList shows it, or undefined when it matches. */
export const mismatchOf = (expect: MalExpect, after: MalListRow | undefined, before: MalListRow | undefined): Said | undefined => {
  if (!after) return forPage.formatMessage({ id: "MyAnimeList's list does not show this entry after the save", defaultMessage: "MyAnimeList's list does not show this entry after the save" })
  const status = statusOf(after)
  const book = after.medium === 'BOOK'
  const shown: SaidMessage[] = []
  if (status !== expect.status) {
    shown.push(book
      ? forPage.formatMessage({
        id: 'it as {status, select, WATCHING {Reading} REWATCHING {Rereading} COMPLETED {Completed} PAUSED {Paused} DROPPED {Dropped} PLANNING {Plan to read} other {a status stub does not know}}',
        defaultMessage: 'it as {status, select, WATCHING {Reading} REWATCHING {Rereading} COMPLETED {Completed} PAUSED {Paused} DROPPED {Dropped} PLANNING {Plan to read} other {a status stub does not know}}',
      }, { status: status ?? 'unknown' })
      : forPage.formatMessage({
        id: 'it as {status, select, WATCHING {Watching} REWATCHING {Rewatching} COMPLETED {Completed} PAUSED {Paused} DROPPED {Dropped} PLANNING {Plan to watch} other {a status stub does not know}}',
        defaultMessage: 'it as {status, select, WATCHING {Watching} REWATCHING {Rewatching} COMPLETED {Completed} PAUSED {Paused} DROPPED {Dropped} PLANNING {Plan to watch} other {a status stub does not know}}',
      }, { status: status ?? 'unknown' }))
  }
  if (expect.progress !== undefined && after.progress !== expect.progress) {
    // `progress`, not `count`: another message than the episode count every page shows, which reads as a total
    shown.push(book
      ? forPage.formatMessage({ id: '{progress, plural, one {{progress} chapter} other {{progress} chapters}}', defaultMessage: '{progress, plural, one {{progress} chapter} other {{progress} chapters}}' }, { progress: after.progress })
      : forPage.formatMessage({ id: '{progress, plural, one {{progress} episode} other {{progress} episodes}}', defaultMessage: '{progress, plural, one {{progress} episode} other {{progress} episodes}}' }, { progress: after.progress }))
  }
  if (expect.score !== undefined && after.score !== expect.score) {
    shown.push(after.score
      ? forPage.formatMessage({ id: 'a score of {score} / 10', defaultMessage: 'a score of {score} / 10' }, { score: after.score })
      : forPage.formatMessage({ id: 'no score', defaultMessage: 'no score' }))
  }
  // volumes have no words of their own: other volumes than the save's are a save the list does not show yet
  if (!shown.length) return expect.volumes === undefined || after.volumes === expect.volumes ? undefined : NOT_SHOWN_YET
  if (expect.status === 'REWATCHING' && before && statusOf(before) === 'COMPLETED' && status === 'COMPLETED') {
    return AGAIN[book ? 'BOOK' : 'VIDEO'].kept
  }
  if (before && sameState(after, before)) return NOT_SHOWN_YET
  return forPage.formatMessage({ id: 'MyAnimeList shows {shown}', defaultMessage: 'MyAnimeList shows {shown}' }, { shown: { list: shown, join: 'names' } })
}

/** The rows the tracker holds, by anime id, and the newest `updated_at` among them. */
export type MalRows = { rows: ReadonlyMap<number, MalListRow>, watermark: number }

const newest = (rows: Iterable<MalListRow>, from = 0) => {
  let watermark = from
  for (const row of rows) watermark = Math.max(watermark, row.updatedAt ?? 0)
  return watermark
}

/** `rows` read afresh, each replacing its anime's row. */
export const upsertRows = (list: MalRows, rows: readonly MalListRow[]): MalRows => {
  const next = new Map(list.rows)
  for (const row of rows) next.set(row.animeId, row)
  return { rows: next, watermark: newest(rows, list.watermark) }
}

/**
 * The lists a row may be served in. A rewatch is status 2 with the flag, and whether MyAnimeList serves
 * it under Watching or Completed was not measured (no signed-in list), so it may be either.
 */
export const listsHolding = (row: Pick<MalListRow, 'status' | 'rewatching'>): MalListStatus[] =>
  row.status === 2 && row.rewatching ? [1, 2] : [row.status as MalListStatus]

/** The lists an entry with this status may be served in. */
export const listsFor = (status: ListStatus): MalListStatus[] => status === 'REWATCHING' ? [1, 2] : [TO_MAL[status]]

/**
 * `rows` are the whole of the lists `statuses` names, read afresh. List 7 is everything, so it replaces
 * all. Otherwise each row read replaces its own, and a row held but not read is dropped only when every
 * list that may serve it was read.
 */
export const replaceLists = (list: MalRows | undefined, statuses: readonly MalListStatus[], rows: readonly MalListRow[]): MalRows => {
  if (!list || statuses.includes(7)) return { rows: new Map(rows.map(row => [row.animeId, row])), watermark: newest(rows) }
  const read = new Set(rows.map(row => row.animeId))
  const next = new Map(list.rows)
  for (const [id, row] of list.rows) {
    if (!read.has(id) && listsHolding(row).every(status => statuses.includes(status))) next.delete(id)
  }
  for (const row of rows) next.set(row.animeId, row)
  return { rows: next, watermark: newest(next.values()) }
}

/** The tracker as its answers name it, from the viewer the last read found (none: signed out). */
export const malTracker = (user?: string): Tracker => ({
  id: MAL_TRACKER_ID,
  name: 'MyAnimeList',
  icon: MAL_ICON,
  color: null,
  signedIn: Boolean(user),
  account: user ?? null,
  canWrite: Boolean(user),
  scoreScale: MAL_SCORE_SCALE,
})
