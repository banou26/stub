// The viewer's AniList list as the AniList tracker reads and writes it: the documents it sends through
// the viewer's own anilist.co session and how their answers map onto stub's list entries. Import free
// apart from types, the score scales, the messages it writes, ./kinds.ts and ./frontend.ts's import free
// gate check, so every mapping is pinned under vitest.

import type { FuzzyDate, FuzzyDateInput, ListEntry, ListEntryInput, ListItem, ListStatus, MediaStatus, MediaType, Tracker } from '../../generated/schema/types.generated'
import type { Said } from '../../i18n/said'
import type { AnilistBody } from './frontend'
import type { SessionRequest } from './session-page'

import { forPage } from '../../i18n/said'
import { isGateRejection } from './frontend'
import { ANILIST_KINDS, type AnilistType } from './kinds'

export const ANILIST_TRACKER_ID = 'anilist'
export const ANILIST_ICON = 'https://anilist.co/img/icons/favicon-32x32.png'

type AnilistDate = { year: number | null, month: number | null, day: number | null } | null

export type AnilistEntry = {
  id: number
  userId?: number
  mediaId?: number
  notes?: string | null
  customLists?: unknown
  status: string | null
  progress: number | null
  /** 0 to 100, whatever the viewer's format. 0 is AniList's "no score". */
  scoreRaw: number | null
  repeat: number | null
  private: boolean | null
  startedAt: AnilistDate
  completedAt: AnilistDate
  /** Unix seconds. */
  updatedAt: number | null
  /** Asked of a book only. */
  progressVolumes?: number | null
}

export type AnilistMedia = {
  id: number
  isFavourite?: boolean
  isFavouriteBlocked?: boolean
  episodes: number | null
  siteUrl: string | null
  title: { userPreferred: string | null } | null
  coverImage: { large: string | null, extraLarge?: string | null } | null
  /** Asked of a book only, so a media read without it is an anime. */
  type?: string | null
  chapters?: number | null
  idMal?: number | null
  countryOfOrigin?: string | null
  volumes?: number | null
}

type ListOptions = { customLists: (string | null)[] | null }
type CustomLists = { animeList?: ListOptions | null, mangaList?: ListOptions | null }
export type AnilistViewer = {
  id: number
  name: string
  mediaListOptions: ({ scoreFormat: string | null } & CustomLists) | null
}

const optionsOf = (type: AnilistType) => type === 'MANGA' ? 'mangaList' : 'animeList'

const ENTRY_FIELDS = `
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

const mediaFields = (type: AnilistType, list = false) => `
  id
  episodes
  siteUrl
  title { userPreferred }
  coverImage { ${list ? 'extraLarge ' : ''}large }
${type === 'MANGA' ? '  type\n  chapters\n  volumes\n  idMal\n  countryOfOrigin\n' : list ? '  studios(isMain: true) { nodes { name } }\n' : ''}`

const FIELDS: Record<AnilistType, { entry: string, media: string }> = {
  ANIME: { entry: ENTRY_FIELDS, media: mediaFields('ANIME') },
  MANGA: { entry: `${ENTRY_FIELDS}  progressVolumes\n`, media: mediaFields('MANGA') },
}

/**
 * The viewer and their entry for one media of `type`, in one request. Signed out, AniList answers the whole
 * of it 401 with `Media` null too (measured on anilist.co/graphql, 2026-09-27), so the Viewer cannot be
 * asked beside a read that has to survive without it. `Media` asked by an id of the other type answers 404
 * with `Media` null (measured alone on graphql.anilist.co, signed out, 2026-12-06), nulling `Viewer` too
 * (`readResponse` says what of that was measured).
 */
export const trackingQuery = (type: AnilistType, details = false) => `
  query StubTracking($mediaId: Int) {
    Viewer { id name mediaListOptions { scoreFormat${details ? ` ${optionsOf(type)} { customLists }` : ''} } }
    Media(id: $mediaId, type: ${type}) {
      ${FIELDS[type].media}${details && type === 'ANIME' ? ' type' : ''}${details ? ' isFavourite isFavouriteBlocked' : ''}
      mediaListEntry { ${FIELDS[type].entry}${details ? ' userId mediaId notes customLists' : ''} }
    }
  }
`

export type TrackingData = { Viewer: AnilistViewer | null, Media: (AnilistMedia & { mediaListEntry: AnilistEntry | null }) | null }

export type EditData = {
  Viewer: { id: number, mediaListOptions?: CustomLists | null } | null
  Media: (Pick<AnilistMedia, 'id' | 'type' | 'isFavourite' | 'isFavouriteBlocked'> & {
    mediaListEntry: Pick<AnilistEntry, 'id' | 'userId' | 'mediaId' | 'customLists'> | null
  }) | null
}

/** Recheck identity and only the fields an edit depends on. Never fetch the note for a write. */
export const editQuery = (type: AnilistType, entry: ListEntryInput) => `
  query StubEditCheck($mediaId: Int) {
    Viewer { id ${entry.customLists ? `mediaListOptions { ${optionsOf(type)} { customLists } }` : ''} }
    Media(id: $mediaId, type: ${type}) {
      id type ${entry.favorite != null ? 'isFavourite isFavouriteBlocked' : ''}
      mediaListEntry { id userId mediaId ${entry.customLists ? 'customLists' : ''} }
    }
  }
`

export const toggleRequest = (type: AnilistType, mediaId: number): SessionRequest => {
  const field = type === 'MANGA' ? 'mangaId' : 'animeId'
  return {
    query: `mutation StubToggleFavourite($${field}: Int) { ToggleFavourite(${field}: $${field}) { __typename } }`,
    variables: { [field]: mediaId },
    noRetry: true,
  }
}

export const VIEWER_QUERY = `
  query StubViewer {
    Viewer { id name mediaListOptions { scoreFormat } }
  }
`

export type ViewerData = { Viewer: AnilistViewer | null }

/**
 * One chunk of the viewer's whole list of `type`, every status and custom list, with the media's airing
 * status, format and next episode beside each entry. A list of 125 entries came in one chunk with
 * `hasNextChunk` false (a public list, 2026-10-29); the chunks after the first were not measured.
 */
export const listQuery = (type: AnilistType) => `
  query StubList($userId: Int, $chunk: Int, $perChunk: Int) {
    MediaListCollection(userId: $userId, type: ${type}, chunk: $chunk, perChunk: $perChunk) {
      hasNextChunk
      lists {
        entries {
          ${FIELDS[type].entry}
          media {
            ${mediaFields(type, true)}
            status
            format
            nextAiringEpisode { episode airingAt }
          }
        }
      }
    }
  }
`

export type AnilistListMedia = AnilistMedia & {
  studios?: { nodes?: ({ name: string } | null)[] | null } | null
  status: string | null
  format: string | null
  /** `airingAt` in unix seconds. */
  nextAiringEpisode: { episode: number, airingAt: number } | null
}

export type ListData = {
  MediaListCollection: { hasNextChunk: boolean | null, lists: { entries: (AnilistEntry & { media: AnilistListMedia })[] | null }[] | null } | null
}

/** DeleteMediaListEntry takes the entry's own id, not the media's, so a delete looks it up first. */
export const entryIdQuery = (type: AnilistType) => `
  query StubListEntryId($mediaId: Int) {
    Media(id: $mediaId, type: ${type}) { id mediaListEntry { id } }
  }
`

export type EntryIdData = { Media: { id: number, mediaListEntry: { id: number } | null } | null }

export const DELETE_MUTATION = `
  mutation StubDeleteListEntry($id: Int) {
    DeleteMediaListEntry(id: $id) { deleted }
  }
`

export type DeleteData = { DeleteMediaListEntry: { deleted: boolean | null } | null }

export type SaveData = { SaveMediaListEntry: (AnilistEntry & { media: AnilistMedia | null }) | null }

const FROM_ANILIST: Record<string, ListStatus> = {
  CURRENT: 'WATCHING',
  REPEATING: 'REWATCHING',
  PLANNING: 'PLANNING',
  COMPLETED: 'COMPLETED',
  PAUSED: 'PAUSED',
  DROPPED: 'DROPPED',
}

const TO_ANILIST: Record<ListStatus, string> = {
  WATCHING: 'CURRENT',
  REWATCHING: 'REPEATING',
  PLANNING: 'PLANNING',
  COMPLETED: 'COMPLETED',
  PAUSED: 'PAUSED',
  DROPPED: 'DROPPED',
}

const isCount = (value: unknown) => value == null || (Number.isInteger(value) && (value as number) >= 0)

const dateInput = (date: FuzzyDateInput | null | undefined): FuzzyDateInput =>
  ({ year: date?.year ?? null, month: date?.month ?? null, day: date?.day ?? null })

const NOT_A_PROGRESS = forPage.formatMessage({ id: 'Progress has to be a whole number of episodes', defaultMessage: 'Progress has to be a whole number of episodes' })
const NOT_A_SCORE = forPage.formatMessage({ id: 'A score is a whole number from 0 to 100', defaultMessage: 'A score is a whole number from 0 to 100' })
const NOT_A_REWATCH_COUNT = forPage.formatMessage({ id: 'The rewatch count has to be a whole number', defaultMessage: 'The rewatch count has to be a whole number' })
export const NOT_SAVED = forPage.formatMessage({ id: 'Did not save', defaultMessage: 'Did not save' })

const listNames = (names: unknown): names is string[] =>
  Array.isArray(names) && names.every(name => typeof name === 'string' && name.trim()) && new Set(names).size === names.length

export const membershipOf = (type: AnilistType, viewer: NonNullable<EditData['Viewer']>, entry: Pick<AnilistEntry, 'customLists'>) => {
  const names = viewer.mediaListOptions?.[optionsOf(type)]?.customLists
  const availableLists = listNames(names) ? names : null
  const selected = entry.customLists
  const unknown = { availableLists, customLists: null }
  if (!availableLists || typeof selected !== 'object' || !selected) return unknown
  if (Array.isArray(selected) && selected.length > 0) return unknown
  const members = Object.entries(selected)
  if (members.some(([name, on]) => typeof on !== 'boolean' || (on && !availableLists.includes(name)))) return unknown
  return { availableLists, customLists: members.filter(([, on]) => on).map(([name]) => name) }
}

export const favoriteOf = (media: Pick<AnilistMedia, 'isFavourite' | 'isFavouriteBlocked'>) =>
  media.isFavouriteBlocked === false && typeof media.isFavourite === 'boolean' ? media.isFavourite : null

export const editorFields = (type: AnilistType, viewer: AnilistViewer, media: AnilistMedia, entry: AnilistEntry) => ({
  notes: entry.notes === null ? '' : typeof entry.notes === 'string' ? entry.notes : null,
  isPrivate: typeof entry.private === 'boolean' ? entry.private : null,
  favorite: favoriteOf(media),
  ...membershipOf(type, viewer, entry),
})

/**
 * SaveMediaListEntry carrying the fields `entry` names and no other, so everything else on the entry is
 * left as it is. A write is an absolute set, never an increment.
 *
 * - `score` (0 to 100) goes as `scoreRaw`, which AniList stores in the viewer's own format.
 * - An explicit null clears: a score or a count to 0, a date to no date. A status has no clearing on
 *   AniList, so a null one is left as it is.
 * - Personal fields require an existing entry and an explicit value. Privacy only changes on a boolean.
 *
 * `entryId` updates that list entry only. Otherwise the mutation uses the media ID. `type` picks the
 * fields the answer reads back, and only a MANGA save sends or checks `progressVolumes`, so an anime's save
 * is what it was before books whatever the entry names.
 */
export const saveRequest = (mediaId: number, entry: ListEntryInput, type: AnilistType = 'ANIME', entryId?: number): { request: SessionRequest } | { error: Said } => {
  const book = type === 'MANGA'
  if (!isCount(entry.progress) || (book && !isCount(entry.progressVolumes))) return { error: NOT_A_PROGRESS }
  if (!isCount(entry.rewatchCount)) return { error: NOT_A_REWATCH_COUNT }
  if (entry.score != null && !(Number.isInteger(entry.score) && entry.score >= 0 && entry.score <= 100)) return { error: NOT_A_SCORE }
  const named = (field: keyof ListEntryInput) => field in entry && entry[field] !== undefined
  if (named('favorite') || (entryId == null && (named('notes') || named('isPrivate') || named('customLists')))) return { error: NOT_SAVED }
  if ((entryId != null && (entry.rewatchCount ?? 0) > 1000)
    || (named('notes') && (typeof entry.notes !== 'string' || entry.notes.length > 6_000))
    || (named('isPrivate') && typeof entry.isPrivate !== 'boolean')
    || (named('customLists') && !listNames(entry.customLists))) return { error: NOT_SAVED }
  const args: [name: string, type: string, value: unknown][] = [entryId == null ? ['mediaId', 'Int', mediaId] : ['id', 'Int', entryId]]
  if (entry.status != null) args.push(['status', 'MediaListStatus', TO_ANILIST[entry.status]])
  if (named('progress')) args.push(['progress', 'Int', entry.progress ?? 0])
  if (book && named('progressVolumes')) args.push(['progressVolumes', 'Int', entry.progressVolumes ?? 0])
  if (named('score')) args.push(['scoreRaw', 'Int', entry.score ?? 0])
  if (named('rewatchCount')) args.push(['repeat', 'Int', entry.rewatchCount ?? 0])
  if (named('startedAt')) args.push(['startedAt', 'FuzzyDateInput', dateInput(entry.startedAt)])
  if (named('completedAt')) args.push(['completedAt', 'FuzzyDateInput', dateInput(entry.completedAt)])
  if (named('notes')) args.push(['notes', 'String', entry.notes])
  if (named('isPrivate')) args.push(['private', 'Boolean', entry.isPrivate])
  if (named('customLists')) args.push(['customLists', '[String]', entry.customLists])
  if (entryId != null && args.length === 1) return { error: NOT_SAVED }
  const query = `
  mutation StubSaveListEntry(${args.map(([name, type]) => `$${name}: ${type}`).join(', ')}) {
    SaveMediaListEntry(${args.map(([name]) => `${name}: $${name}`).join(', ')}) {
      ${FIELDS[type].entry}${entryId == null ? '' : ' userId mediaId'}
      media { ${FIELDS[type].media} }
    }
  }
`
  return { request: { query, variables: Object.fromEntries(args.map(([name, , value]) => [name, value])) } }
}

type AnilistError = NonNullable<AnilistBody['errors']>[number] & { validation?: Record<string, string[]> }

/**
 * What one answer said, before it means anything about a media. `noMedia`: the error is AniList saying it holds no
 * media of the asked type at the id a `Media` read named (`readResponse`).
 */
export type Read<T> =
  | { kind: 'data', data: T }
  | { kind: 'signed-out' }
  | { kind: 'rate-limited' }
  | { kind: 'error', message: Said, noMedia?: true }

// `said` is AniList's own words
const errorMessage = (status: number, errors: AnilistError[]) => {
  const said = errors
    .map(error => [error.message, ...Object.values(error.validation ?? {}).flat()].filter(Boolean).join(' '))
    .filter(Boolean)
  return said.length
    ? forPage.formatMessage({ id: 'AniList answered {status}: {said}', defaultMessage: 'AniList answered {status}: {said}' }, { status, said: said.join('; ') })
    : forPage.formatMessage({ id: 'AniList answered {status} with nothing to read', defaultMessage: 'AniList answered {status} with nothing to read' }, { status })
}

/** Whether AniList refused a call for its rate limit, in the status or only in the body. */
export const isRateLimited = (status: number, body: AnilistBody | null) =>
  status === 429 || Boolean(body?.errors?.some(error => error.status === 429))

/**
 * What `readResponse` makes of one answer: a `Read`, or `session-lost` when anilist.co's CSRF gate refused
 * the request's session itself ("Forbidden. (Use graphql subdomain)", a token with no session cookie it
 * belongs to). The session page answers that once its copy of the viewer's session cookie has lapsed.
 */
export type Answered<T> = Read<T> | { kind: 'session-lost' }

const nullsMedia = (body: AnilistBody | null) => {
  const data = body?.data
  return typeof data === 'object' && data !== null && (data as { Media?: unknown }).Media === null
}

/**
 * AniList reports most failures inside the body, beside whatever status it sent.
 *
 * An id AniList holds under no media of the asked type is answered 404 with `Media` null and every other field of
 * `data` nulled too: measured signed out on graphql.anilist.co on 2026-12-07, `GenreCollection` beside
 * `Media(id: 30001, type: ANIME)`, and inferred for the signed-in `Viewer` beside it. That answer alone, a 404
 * whose `data` holds `Media` null, is marked `noMedia`; its nulled `Viewer` says nothing of the session.
 */
export const readResponse = <T>(status: number, body: AnilistBody<T> | null): Answered<T> => {
  const errors = (body?.errors ?? []) as AnilistError[]
  if (isRateLimited(status, body)) return { kind: 'rate-limited' }
  if (isGateRejection(status, body ?? undefined)) return { kind: 'session-lost' }
  if (status === 401 || errors.some(error => error.status === 401)) return { kind: 'signed-out' }
  if (status < 200 || status >= 300 || errors.length || body?.data == null) {
    const message = errorMessage(status, errors)
    return status === 404 && nullsMedia(body) ? { kind: 'error', message, noMedia: true } : { kind: 'error', message }
  }
  return { kind: 'data', data: body.data }
}

export const scoreFormatOf = (viewer: AnilistViewer | undefined) => viewer?.mediaListOptions?.scoreFormat ?? 'POINT_100'

const fuzzyDate = (date: AnilistDate): FuzzyDate | null =>
  date?.year ? { year: date.year, month: date.month ?? null, day: date.day ?? null } : null

const kindOf = (media: AnilistMedia) => ANILIST_KINDS[media.type === 'MANGA' ? 'MANGA' : 'ANIME']

/** What AniList counts the media in: its episodes, or a book's chapters. */
export const countOf = (media: AnilistMedia) => media[kindOf(media).count] ?? null

/**
 * One AniList entry as a stub list entry: its own id, its own count, the score on 0 to 100. A book's
 * entry carries its volumes too.
 */
export const listEntryOf = (media: AnilistMedia, entry: AnilistEntry): ListEntry => {
  const kind = kindOf(media)
  return {
    _id: `${ANILIST_TRACKER_ID}:${entry.id}`,
    tracker: ANILIST_TRACKER_ID,
    mediaUri: `${ANILIST_TRACKER_ID}:${media.id}`,
    status: (entry.status && FROM_ANILIST[entry.status]) || null,
    progress: entry.progress ?? null,
    score: entry.scoreRaw ? Math.round(entry.scoreRaw) : null,
    startedAt: fuzzyDate(entry.startedAt),
    completedAt: fuzzyDate(entry.completedAt),
    rewatchCount: entry.repeat ?? null,
    updatedAt: entry.updatedAt ? new Date(entry.updatedAt * 1_000).toISOString() : null,
    url: media.siteUrl ?? `https://anilist.co/${kind.malPath}/${media.id}`,
    title: media.title?.userPreferred ?? null,
    cover: media.coverImage?.large ?? null,
    episodeCount: countOf(media),
    ...kind.medium === 'BOOK' ? { progressVolumes: entry.progressVolumes ?? null } : {},
  }
}

const MEDIA_STATUSES = new Set<string>(['FINISHED', 'RELEASING', 'NOT_YET_RELEASED', 'CANCELLED', 'HIATUS'])

/**
 * One entry of the whole list as an item, with what AniList says of its media. A book's item names every
 * id it is known by, its MyAnimeList manga id included, so the lists join it on any of them, its country and its volume count.
 */
export const listItemOf = (media: AnilistListMedia, entry: AnilistEntry): ListItem => {
  const kind = kindOf(media)
  return {
    entry: listEntryOf(media, entry),
    poster: media.coverImage?.extraLarge,
    ...kind.medium === 'VIDEO' && media.studios && { studios: media.studios.nodes?.flatMap(node => node?.name ? [node.name] : []) },
    episodeCount: countOf(media),
    mediaStatus: media.status && MEDIA_STATUSES.has(media.status) ? media.status as MediaStatus : null,
    type: media.format && (kind.formats as readonly string[]).includes(media.format) ? media.format as MediaType : null,
    nextAiringEpisode: media.nextAiringEpisode
      ? { episodeNumber: media.nextAiringEpisode.episode, airingAt: new Date(media.nextAiringEpisode.airingAt * 1_000).toISOString() }
      : null,
    ...kind.medium === 'BOOK' ? { ids: [`${ANILIST_TRACKER_ID}:${media.id}`, ...media.idMal ? [`${kind.malOrigin}:${media.idMal}`] : []], countryOfOrigin: media.countryOfOrigin ?? null, volumeCount: media.volumes ?? null } : {},
  }
}

/** The tracker as its answers name it, from the viewer the last read found (none: signed out). */
export const anilistTracker = (viewer: AnilistViewer | undefined): Tracker => ({
  id: ANILIST_TRACKER_ID,
  name: 'AniList',
  icon: ANILIST_ICON,
  color: null,
  signedIn: Boolean(viewer),
  account: viewer?.name ?? null,
  canWrite: Boolean(viewer),
  scoreScale: scoreFormatOf(viewer),
})
