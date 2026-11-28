import type { FetchLike } from '../worker/backoff'

import { imdbThumbUrl } from '../sources/omdb/relations'
import { nameKey } from '../worker/graph/plugins/credits'
import { percentScore } from '../sources/average-score'

const IMDB_GRAPHQL = 'https://caching.graphql.imdb.com/'
const IMDB_CLIENT = 'imdb-web-next-localized'
const ANILIST_GRAPHQL = 'https://graphql.anilist.co/'
const TVMAZE_API = 'https://api.tvmaze.com'

export type PersonCreditKind = 'movie' | 'series' | 'anime'
export type PersonCreditDepartment = 'acting' | 'voice' | 'staff'

export type PersonCredit = {
  id: string
  uri: string
  title: string
  cover?: string
  year?: number
  startDate?: string
  kind: PersonCreditKind
  department: PersonCreditDepartment
  characters?: string[]
  characterImage?: string
  roles?: string[]
  averageScore?: number
}

export type PersonExternalLink = {
  label: string
  url: string
}

export type PersonCursors = {
  imdbId?: string
  imdbAfter?: string | null
  anilistId?: number
  anilistCharPage?: number | null
  anilistStaffPage?: number | null
}

export type PersonProfile = {
  uri: string
  name: string
  nativeName?: string
  alternativeNames: string[]
  image?: string
  bio?: string
  birthDate?: string
  deathDate?: string
  birthPlace?: string
  gender?: string
  occupations: string[]
  externalLinks: PersonExternalLink[]
  credits: PersonCredit[]
  knownFor: PersonCredit[]
  hasMore: boolean
  cursors: PersonCursors
}

export type ParsedPersonUri =
  | { kind: 'imdb', id: string }
  | { kind: 'anilist', id: number }
  | { kind: 'tvmaze', id: number }
  | { kind: 'name', name: string }

const MOVIE_TYPES = new Set(['movie', 'tvMovie', 'tvSpecial', 'short', 'tvShort', 'video'])
const SERIES_TYPES = new Set(['tvSeries', 'tvMiniSeries'])
const ACTING_CATEGORIES = new Set(['actor', 'actress', 'self'])
const SKIP_CATEGORIES = new Set(['archive_footage', 'archive_sound', 'thanks'])
const NON_VOICE_ANIME_STAFF = /\b(director|writer|producer|storyboard|music|composer|animation|key animation|character design)\b/i

const IMDB_PERSON_FIELDS = `
  id
  nameText { text }
  bio { text { plainText } }
  primaryImage { url }
  birthDate { dateComponents { year month day } }
  deathDate { dateComponents { year month day } }
  birthLocation { text }
  primaryProfessions { category { text } }
  externalLinks(first: 10) { edges { node { url label } } }
  knownFor(first: 12) {
    edges {
      node {
        title {
          id
          titleText { text }
          titleType { id }
          releaseYear { year }
          primaryImage { url }
          genres { genres { text } }
          countriesOfOrigin { countries { id } }
          ratingsSummary { aggregateRating }
        }
        credit {
          ... on Cast { characters { name } }
        }
      }
    }
  }
`

const IMDB_CREDITS_SELECTION = `
  credits(first: 50, after: $after) {
    pageInfo { hasNextPage endCursor }
    edges {
      node {
        category { id text }
        attributes { text }
        title {
          id
          titleText { text }
          titleType { id }
          releaseYear { year }
          releaseDate { year month day }
          primaryImage { url }
          genres { genres { text } }
          countriesOfOrigin { countries { id } }
          ratingsSummary { aggregateRating }
        }
        ... on Cast { characters { name } }
      }
    }
  }
`

const IMDB_PERSON_QUERY = `query Person($id: ID!, $after: ID) { name(id: $id) { ${IMDB_PERSON_FIELDS} ${IMDB_CREDITS_SELECTION} } }`
const IMDB_CREDITS_PAGE_QUERY = `query PersonCredits($id: ID!, $after: ID) { name(id: $id) { ${IMDB_CREDITS_SELECTION} } }`
const IMDB_SEARCH_QUERY = `query PersonSearch($q: String!) { mainSearch(first: 8, options: { searchTerm: $q, type: NAME }) { edges { node { entity { ... on Name { id nameText { text } primaryImage { url } primaryProfessions { category { text } } birthDate { dateComponents { year month day } } knownFor(first: 6) { edges { node { title { id titleText { text } releaseYear { year } } } } } } } } } } }`

const ANILIST_STAFF_QUERY = `
  query ($id: Int!, $cPage: Int!, $mPage: Int!) {
    Staff(id: $id) {
      id
      name { full native alternative }
      image { large }
      description(asHtml: false)
      gender
      homeTown
      dateOfBirth { year month day }
      dateOfDeath { year month day }
      primaryOccupations
      siteUrl
      characters(page: $cPage, perPage: 25, sort: [ROLE, ID_DESC]) {
        pageInfo { hasNextPage currentPage }
        edges {
          role
          node { id name { full } image { large } }
          media {
            id
            type
            format
            startDate { year month day }
            averageScore
            genres
            title { romaji english native }
            coverImage { large }
          }
        }
      }
      staffMedia(page: $mPage, perPage: 25, sort: [START_DATE_DESC, ID_DESC]) {
        pageInfo { hasNextPage currentPage }
        edges {
          staffRole
          node {
            id
            type
            format
            startDate { year month day }
            averageScore
            genres
            title { romaji english native }
            coverImage { large }
          }
        }
      }
    }
  }
`

const ANILIST_SEARCH_QUERY = `
  query ($q: String!) {
    Page(page: 1, perPage: 8) {
      staff(search: $q) {
        id
        name { full native alternative }
        dateOfBirth { year month day }
        characters(page: 1, perPage: 12, sort: [ROLE, ID_DESC]) {
          edges {
            media {
              type
              title { romaji english native }
            }
          }
        }
        staffMedia(page: 1, perPage: 12, sort: [START_DATE_DESC, ID_DESC]) {
          edges {
            node {
              type
              title { romaji english native }
            }
          }
        }
      }
    }
  }
`

type FuzzyDate = { year?: number | null, month?: number | null, day?: number | null } | null

type ImdbTitleNode = {
  id?: string | null
  titleText?: { text?: string | null } | null
  titleType?: { id?: string | null } | null
  releaseYear?: { year?: number | null } | null
  releaseDate?: FuzzyDate
  primaryImage?: { url?: string | null } | null
  genres?: { genres?: ({ text?: string | null } | null)[] | null } | null
  countriesOfOrigin?: { countries?: ({ id?: string | null } | null)[] | null } | null
  ratingsSummary?: { aggregateRating?: number | null } | null
}

export type ImdbRawCreditNode = {
  category?: { id?: string | null, text?: string | null } | null
  attributes?: ({ text?: string | null } | null)[] | null
  title?: ImdbTitleNode | null
  characters?: ({ name?: string | null } | null)[] | null
}

type ImdbNameNode = {
  id?: string | null
  nameText?: { text?: string | null } | null
  bio?: { text?: { plainText?: string | null } | null } | null
  primaryImage?: { url?: string | null } | null
  birthDate?: { dateComponents?: FuzzyDate } | null
  deathDate?: { dateComponents?: FuzzyDate } | null
  birthLocation?: { text?: string | null } | null
  primaryProfessions?: ({ category?: { text?: string | null } | null } | null)[] | null
  externalLinks?: { edges?: ({ node?: { url?: string | null, label?: string | null } | null } | null)[] | null } | null
  knownFor?: {
    edges?: ({
      node?: {
        title?: ImdbTitleNode | null
        credit?: { characters?: ({ name?: string | null } | null)[] | null } | null
      } | null
    } | null)[] | null
  } | null
  credits?: {
    pageInfo?: { hasNextPage?: boolean | null, endCursor?: string | null } | null
    edges?: ({ node?: ImdbRawCreditNode | null } | null)[] | null
  } | null
}

type AnilistMediaNode = {
  id?: number | null
  type?: string | null
  format?: string | null
  startDate?: FuzzyDate
  averageScore?: number | null
  genres?: (string | null)[] | null
  title?: { romaji?: string | null, english?: string | null, native?: string | null } | null
  coverImage?: { large?: string | null } | null
}

type AnilistStaffNode = {
  id?: number | null
  name?: { full?: string | null, native?: string | null, alternative?: (string | null)[] | null } | null
  image?: { large?: string | null } | null
  description?: string | null
  gender?: string | null
  homeTown?: string | null
  dateOfBirth?: FuzzyDate
  dateOfDeath?: FuzzyDate
  primaryOccupations?: (string | null)[] | null
  siteUrl?: string | null
  characters?: {
    pageInfo?: { hasNextPage?: boolean | null, currentPage?: number | null } | null
    edges?: ({
      role?: string | null
      node?: { id?: number | null, name?: { full?: string | null } | null, image?: { large?: string | null } | null } | null
      media?: (AnilistMediaNode | null)[] | null
    } | null)[] | null
  } | null
  staffMedia?: {
    pageInfo?: { hasNextPage?: boolean | null, currentPage?: number | null } | null
    edges?: ({
      staffRole?: string | null
      node?: AnilistMediaNode | null
    } | null)[] | null
  } | null
}

type TvmazePerson = {
  id?: number | null
  url?: string | null
  name?: string | null
  birthday?: string | null
  deathday?: string | null
  gender?: string | null
  country?: { name?: string | null } | null
  image?: { medium?: string | null, original?: string | null } | null
}

type TvmazeShow = {
  id?: number | null
  url?: string | null
  name?: string | null
  type?: string | null
  language?: string | null
  genres?: string[] | null
  premiered?: string | null
  rating?: { average?: number | null } | null
  externals?: { imdb?: string | null } | null
  image?: { medium?: string | null, original?: string | null } | null
}

type TvmazeCastCredit = {
  self?: boolean | null
  voice?: boolean | null
  _links?: { character?: { name?: string | null } | null } | null
  _embedded?: { show?: TvmazeShow | null } | null
}

const imdbPortraitUrl = (url: string | null | undefined): string | undefined =>
  url ? url.replace(/\._V1_(\.[a-z]+)$/i, '._V1_UY512_$1') : undefined

const pad = (value: number) => String(value).padStart(2, '0')

const formatDate = (date: FuzzyDate | undefined): string | undefined => {
  if (!date?.year) return undefined
  if (date.month && date.day) return `${date.year}-${pad(date.month)}-${pad(date.day)}`
  if (date.month) return `${date.year}-${pad(date.month)}`
  return String(date.year)
}

const cleanBio = (text: string | null | undefined): string | undefined => {
  if (!text) return undefined
  const cleaned = text
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  return cleaned || undefined
}

const titleKey = (value: string | null | undefined): string =>
  (value ?? '')
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()

const personKeysFor = (name: string): string[] => {
  const forward = nameKey(name)
  if (!forward) return []
  const words = forward.split(' ').filter(Boolean)
  if (words.length === 2) return [forward, `${words[1]} ${words[0]}`]
  return [forward]
}

const namesMatch = (aNames: readonly (string | null | undefined)[], bNames: readonly (string | null | undefined)[]): boolean => {
  const setA = new Set<string>()
  for (const name of aNames) {
    if (!name) continue
    for (const key of personKeysFor(name)) setA.add(key)
  }
  if (!setA.size) return false
  for (const name of bNames) {
    if (!name) continue
    for (const key of personKeysFor(name)) {
      if (setA.has(key)) return true
    }
  }
  return false
}

const exactBirthDatesMatch = (a?: string, b?: string): boolean =>
  Boolean(a && b && /^\d{4}-\d{2}-\d{2}$/.test(a) && a === b)

const workTitlesOverlap = (aTitles: ReadonlySet<string>, bTitles: readonly (string | null | undefined)[]): boolean => {
  if (!aTitles.size) return false
  for (const title of bTitles) {
    const key = titleKey(title)
    if (key.length >= 3 && aTitles.has(key)) return true
  }
  return false
}

const imdbQuery = <T>(query: string, variables: Record<string, unknown>, fetchFn: FetchLike): Promise<T | undefined> =>
  fetchFn(IMDB_GRAPHQL, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-imdb-client-name': IMDB_CLIENT },
    body: JSON.stringify({ query, variables }),
  })
    .then(r => (r.ok ? r.json() as Promise<{ data?: T }> : undefined))
    .then(answer => answer?.data)
    .catch(() => undefined)

const anilistQuery = <T>(query: string, variables: Record<string, unknown>, fetchFn: FetchLike): Promise<T | undefined> =>
  fetchFn(ANILIST_GRAPHQL, {
    method: 'POST',
    spread: true,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ query, variables }),
  })
    .then(r => (r.ok ? r.json() as Promise<{ data?: T | null }> : undefined))
    .then(answer => answer?.data ?? undefined)
    .catch(() => undefined)

const tvmazeGet = <T>(path: string, fetchFn: FetchLike): Promise<T | undefined> =>
  fetchFn(`${TVMAZE_API}${path}`)
    .then(r => (r.ok ? r.json() as Promise<T> : undefined))
    .catch(() => undefined)

export const parsePersonUri = (raw: string): ParsedPersonUri | null => {
  let decoded = raw.trim()
  try {
    decoded = decodeURIComponent(decoded).trim()
  } catch {
    // keep raw if malformed escape sequence
  }
  if (!decoded) return null
  if (decoded.startsWith('imdb:')) {
    const id = decoded.slice(5).trim()
    return /^nm\d+$/.test(id) ? { kind: 'imdb', id } : null
  }
  if (decoded.startsWith('anilist:')) {
    const id = Number(decoded.slice(8).trim())
    return Number.isInteger(id) && id > 0 ? { kind: 'anilist', id } : null
  }
  if (decoded.startsWith('tvmaze:')) {
    const id = Number(decoded.slice(7).trim())
    return Number.isInteger(id) && id > 0 ? { kind: 'tvmaze', id } : null
  }
  if (decoded.startsWith('name:')) {
    const name = decoded.slice(5).trim()
    return name ? { kind: 'name', name } : null
  }
  const colon = decoded.indexOf(':')
  if (colon > 0) {
    const rest = decoded.slice(colon + 1).trim()
    return rest ? { kind: 'name', name: rest } : null
  }
  return { kind: 'name', name: decoded }
}

const imdbTitleKind = (title: ImdbTitleNode | null | undefined): PersonCreditKind | undefined => {
  const typeId = title?.titleType?.id
  if (!typeId) return undefined
  const isMovie = MOVIE_TYPES.has(typeId)
  const isSeries = SERIES_TYPES.has(typeId)
  if (!isMovie && !isSeries) return undefined
  const genres = (title?.genres?.genres ?? []).map(g => g?.text).filter(Boolean)
  const countries = (title?.countriesOfOrigin?.countries ?? []).map(c => c?.id).filter(Boolean)
  if (genres.includes('Animation') && countries.includes('JP')) return 'anime'
  return isMovie ? 'movie' : 'series'
}

/** Turns one IMDb `Name.credits` node into a classified watchable screen credit, or drops unwatchable/archive rows. */
export const classifyImdbCredit = (node: ImdbRawCreditNode | null | undefined): PersonCredit | undefined => {
  const title = node?.title
  const titleName = title?.titleText?.text?.trim()
  const imdbTitleId = title?.id
  if (!imdbTitleId || !titleName) return undefined

  const kind = imdbTitleKind(title)
  if (!kind) return undefined

  const categoryId = node?.category?.id ?? ''
  if (!categoryId || SKIP_CATEGORIES.has(categoryId)) return undefined
  const attributes = (node?.attributes ?? []).map(attr => attr?.text ?? '').filter(Boolean)
  if (attributes.some(attr => /\barchive (footage|sound)\b/i.test(attr))) return undefined

  let department: PersonCreditDepartment
  if (ACTING_CATEGORIES.has(categoryId)) {
    department = attributes.some(attr => /\b(voice|narration)\b/i.test(attr)) ? 'voice' : 'acting'
  } else {
    department = 'staff'
  }

  const characters = (node?.characters ?? []).map(c => c?.name?.trim()).filter((c): c is string => Boolean(c))
  const startDate = formatDate(title?.releaseDate) ?? (title?.releaseYear?.year ? String(title.releaseYear.year) : undefined)
  const year = title?.releaseDate?.year ?? title?.releaseYear?.year ?? undefined
  const uri = `omdb:${imdbTitleId}`
  const roleLabel = node?.category?.text?.trim() || categoryId

  return {
    id: `${uri}:${department}`,
    uri,
    title: titleName,
    cover: imdbThumbUrl(title?.primaryImage?.url),
    year,
    startDate,
    kind,
    department,
    ...(characters.length ? { characters } : {}),
    ...(department === 'staff' && roleLabel ? { roles: [roleLabel] } : {}),
    averageScore: percentScore(title?.ratingsSummary?.aggregateRating, 10),
  }
}

const anilistTitleOf = (media: AnilistMediaNode): string | undefined =>
  media.title?.english?.trim() || media.title?.romaji?.trim() || media.title?.native?.trim() || undefined

const anilistCreditsFromStaff = (staff: AnilistStaffNode): PersonCredit[] => {
  const credits: PersonCredit[] = []
  for (const edge of staff.characters?.edges ?? []) {
    const characterName = edge?.node?.name?.full?.trim()
    const characterImage = edge?.node?.image?.large ?? undefined
    for (const media of edge?.media ?? []) {
      if (!media?.id || media.type !== 'ANIME') continue
      const title = anilistTitleOf(media)
      if (!title) continue
      const uri = `anilist:${media.id}`
      credits.push({
        id: `${uri}:voice`,
        uri,
        title,
        cover: media.coverImage?.large ?? undefined,
        year: media.startDate?.year ?? undefined,
        startDate: formatDate(media.startDate),
        kind: 'anime',
        department: 'voice',
        ...(characterName ? { characters: [characterName] } : {}),
        characterImage,
        averageScore: media.averageScore ?? undefined,
      })
    }
  }
  for (const edge of staff.staffMedia?.edges ?? []) {
    const media = edge?.node
    if (!media?.id || media.type !== 'ANIME') continue
    const title = anilistTitleOf(media)
    if (!title) continue
    const role = edge?.staffRole?.trim()
    const uri = `anilist:${media.id}`
    credits.push({
      id: `${uri}:staff`,
      uri,
      title,
      cover: media.coverImage?.large ?? undefined,
      year: media.startDate?.year ?? undefined,
      startDate: formatDate(media.startDate),
      kind: 'anime',
      department: 'staff',
      ...(role ? { roles: [role] } : {}),
      averageScore: media.averageScore ?? undefined,
    })
  }
  return credits
}

const ANIME_LANGUAGES = new Set(['Japanese', 'Chinese', 'Korean'])

const tvmazeCreditsFromCast = (entries: TvmazeCastCredit[]): PersonCredit[] => {
  const credits: PersonCredit[] = []
  for (const entry of entries) {
    const show = entry._embedded?.show
    if (!show?.id || !show.name) continue
    const anime = Boolean(show.genres?.includes('Anime') || (show.type === 'Animation' && show.language && ANIME_LANGUAGES.has(show.language)))
    const imdbId = show.externals?.imdb
    const uri = imdbId ? `omdb:${imdbId}` : `tvmaze:${show.id}`
    const department: PersonCreditDepartment = entry.voice ? 'voice' : 'acting'
    const charName = entry._links?.character?.name?.trim()
    const yearMatch = show.premiered?.match(/^(\d{4})/)
    credits.push({
      id: `${uri}:${department}`,
      uri,
      title: show.name,
      cover: show.image?.medium ?? show.image?.original ?? undefined,
      year: yearMatch ? Number(yearMatch[1]) : undefined,
      startDate: show.premiered || undefined,
      kind: anime ? 'anime' : 'series',
      department,
      ...(charName ? { characters: [charName] } : {}),
      averageScore: percentScore(show.rating?.average, 10),
    })
  }
  return credits
}

const mergeStringLists = (a?: readonly string[], b?: readonly string[]): string[] | undefined => {
  const merged: string[] = []
  const seen = new Set<string>()
  for (const list of [a, b]) {
    for (const item of list ?? []) {
      const key = item.trim().toLowerCase()
      if (!key || seen.has(key)) continue
      seen.add(key)
      merged.push(item.trim())
    }
  }
  return merged.length ? merged : undefined
}

const preferCredit = (base: PersonCredit, incoming: PersonCredit): PersonCredit => {
  // For anime credits, prefer the AniList `anilist:` URI and character thumbnail over a secondary source's entry.
  const incomingIsAnilist = incoming.uri.startsWith('anilist:')
  const baseIsAnilist = base.uri.startsWith('anilist:')
  const uri = incomingIsAnilist && !baseIsAnilist ? incoming.uri : base.uri
  const id = `${uri}:${base.department}`
  const kind: PersonCreditKind = base.kind === 'anime' || incoming.kind === 'anime' ? 'anime' : base.kind
  return {
    id,
    uri,
    title: baseIsAnilist || !incomingIsAnilist ? base.title : incoming.title,
    cover: base.cover ?? incoming.cover,
    year: base.year ?? incoming.year,
    startDate: base.startDate && (!incoming.startDate || base.startDate.length >= incoming.startDate.length)
      ? base.startDate
      : (incoming.startDate ?? base.startDate),
    kind,
    department: base.department,
    characters: mergeStringLists(base.characters, incoming.characters),
    characterImage: base.characterImage ?? incoming.characterImage,
    roles: mergeStringLists(base.roles, incoming.roles),
    averageScore: base.averageScore ?? incoming.averageScore,
  }
}

/** Deduplicates and merges credits across sources by URI first and then normalized title + year + department. */
export const mergePersonCredits = (groups: readonly (readonly PersonCredit[])[]): PersonCredit[] => {
  const result: PersonCredit[] = []
  const byExact = new Map<string, number>()
  const byFuzzy = new Map<string, number>()

  for (const list of groups) {
    for (const credit of list) {
      const exactKey = `${credit.uri}\u0000${credit.department}`
      const tKey = titleKey(credit.title)
      const fuzzyKey = tKey ? `${tKey}\u0000${credit.year ?? ''}\u0000${credit.department}` : undefined
      // Also match AniList VA credit (`voice`) to IMDb credit that omitted the `(voice)` attribute (`acting`) when title+year align.
      const altDeptKey = tKey && credit.department === 'voice'
        ? `${tKey}\u0000${credit.year ?? ''}\u0000acting`
        : tKey && credit.department === 'acting'
          ? `${tKey}\u0000${credit.year ?? ''}\u0000voice`
          : undefined

      const existingIdx =
        byExact.get(exactKey)
        ?? (fuzzyKey ? byFuzzy.get(fuzzyKey) : undefined)
        ?? (credit.kind === 'anime' && altDeptKey ? byFuzzy.get(altDeptKey) : undefined)

      if (existingIdx !== undefined) {
        const merged = preferCredit(result[existingIdx]!, {
          ...credit,
          department: result[existingIdx]!.department === 'voice' || credit.department === 'voice' ? 'voice' : result[existingIdx]!.department,
        })
        result[existingIdx] = merged
        byExact.set(`${merged.uri}\u0000${merged.department}`, existingIdx)
        if (fuzzyKey) byFuzzy.set(fuzzyKey, existingIdx)
      } else {
        const index = result.length
        result.push(credit)
        byExact.set(exactKey, index)
        if (fuzzyKey) byFuzzy.set(fuzzyKey, index)
      }
    }
  }
  return result
}

const titlesOfAnilistStaff = (staff: AnilistStaffNode): string[] => {
  const out: string[] = []
  for (const edge of staff.characters?.edges ?? []) {
    for (const media of edge?.media ?? []) {
      if (media?.type !== 'ANIME') continue
      if (media.title?.english) out.push(media.title.english)
      if (media.title?.romaji) out.push(media.title.romaji)
      if (media.title?.native) out.push(media.title.native)
    }
  }
  for (const edge of staff.staffMedia?.edges ?? []) {
    const media = edge?.node
    if (media?.type !== 'ANIME') continue
    if (media.title?.english) out.push(media.title.english)
    if (media.title?.romaji) out.push(media.title.romaji)
    if (media.title?.native) out.push(media.title.native)
  }
  return out
}

const findMatchingAnilistStaff = async (
  names: string[],
  knownTitles: ReadonlySet<string>,
  birthDate: string | undefined,
  fetchFn: FetchLike,
): Promise<AnilistStaffNode | undefined> => {
  const primaryName = names[0]
  if (!primaryName) return undefined
  const search = await anilistQuery<{ Page?: { staff?: (AnilistStaffNode | null)[] | null } | null }>(
    ANILIST_SEARCH_QUERY,
    { q: primaryName },
    fetchFn,
  )
  const candidates = (search?.Page?.staff ?? []).filter((c): c is AnilistStaffNode => Boolean(c?.id))
  const match = candidates.find(candidate => {
    const candNames = [candidate.name?.full, candidate.name?.native, ...(candidate.name?.alternative ?? [])]
    if (!namesMatch(names, candNames)) return false
    const candBirth = formatDate(candidate.dateOfBirth)
    if (exactBirthDatesMatch(birthDate, candBirth)) return true
    return workTitlesOverlap(knownTitles, titlesOfAnilistStaff(candidate))
  })
  if (!match?.id) return undefined
  return (await anilistQuery<{ Staff?: AnilistStaffNode | null }>(ANILIST_STAFF_QUERY, { id: match.id, cPage: 1, mPage: 1 }, fetchFn))?.Staff ?? undefined
}

const findMatchingImdbPerson = async (
  names: string[],
  knownTitles: ReadonlySet<string>,
  birthDate: string | undefined,
  fetchFn: FetchLike,
): Promise<ImdbNameNode | undefined> => {
  const primaryName = names[0]
  if (!primaryName) return undefined
  const search = await imdbQuery<{ mainSearch?: { edges?: ({ node?: { entity?: ImdbNameNode | null } | null } | null)[] | null } | null }>(
    IMDB_SEARCH_QUERY,
    { q: primaryName },
    fetchFn,
  )
  const candidates = (search?.mainSearch?.edges ?? [])
    .map(edge => edge?.node?.entity)
    .filter((c): c is ImdbNameNode => Boolean(c?.id))
  const match = candidates.find(candidate => {
    if (!namesMatch(names, [candidate.nameText?.text])) return false
    const candBirth = formatDate(candidate.birthDate?.dateComponents)
    if (exactBirthDatesMatch(birthDate, candBirth)) return true
    const kfTitles = (candidate.knownFor?.edges ?? []).map(edge => edge?.node?.title?.titleText?.text)
    return workTitlesOverlap(knownTitles, kfTitles)
  })
  if (!match?.id) return undefined
  return (await imdbQuery<{ name?: ImdbNameNode | null }>(IMDB_PERSON_QUERY, { id: match.id, after: null }, fetchFn))?.name ?? undefined
}

const findMatchingTvmazeCredits = async (
  names: string[],
  knownTitles: ReadonlySet<string>,
  birthDate: string | undefined,
  fetchFn: FetchLike,
): Promise<{ person: TvmazePerson, credits: TvmazeCastCredit[] } | undefined> => {
  const primaryName = names[0]
  if (!primaryName) return undefined
  const search = await tvmazeGet<{ person?: TvmazePerson | null }[]>(`/search/people?q=${encodeURIComponent(primaryName)}`, fetchFn)
  for (const hit of search ?? []) {
    const candidate = hit?.person
    if (!candidate?.id || !namesMatch(names, [candidate.name])) continue
    const birthOk = exactBirthDatesMatch(birthDate, candidate.birthday ?? undefined)
    if (!birthOk && !knownTitles.size) continue
    const castcredits = await tvmazeGet<TvmazeCastCredit[]>(`/people/${candidate.id}/castcredits?embed=show`, fetchFn) ?? []
    if (birthOk || workTitlesOverlap(knownTitles, castcredits.map(c => c._embedded?.show?.name))) {
      return { person: candidate, credits: castcredits }
    }
  }
  return undefined
}

const buildProfile = ({
  uri,
  imdb,
  anilist,
  tvmaze,
}: {
  uri: string
  imdb?: ImdbNameNode
  anilist?: AnilistStaffNode
  tvmaze?: { person: TvmazePerson, credits: TvmazeCastCredit[] }
}): PersonProfile | null => {
  const name = imdb?.nameText?.text?.trim() || anilist?.name?.full?.trim() || tvmaze?.person.name?.trim()
  if (!name) return null

  const alternativeNames = [...new Set([
    ...(anilist?.name?.alternative ?? []).map(s => s?.trim()).filter((s): s is string => Boolean(s)),
  ])].filter(alt => alt.toLowerCase() !== name.toLowerCase())

  const externalLinks: PersonExternalLink[] = []
  const seenUrls = new Set<string>()
  const pushLink = (label: string, url: string | null | undefined) => {
    if (!url || !/^https?:\/\//i.test(url) || seenUrls.has(url)) return
    seenUrls.add(url)
    externalLinks.push({ label, url })
  }
  if (imdb?.id) pushLink('IMDb', `https://www.imdb.com/name/${imdb.id}`)
  if (anilist?.id) pushLink('AniList', anilist.siteUrl ?? `https://anilist.co/staff/${anilist.id}`)
  if (tvmaze?.person.id) pushLink('TVmaze', tvmaze.person.url ?? `https://www.tvmaze.com/people/${tvmaze.person.id}`)
  for (const edge of imdb?.externalLinks?.edges ?? []) {
    if (edge?.node?.url && edge.node.label) pushLink(edge.node.label, edge.node.url)
  }

  const occupations = [...new Set([
    ...(imdb?.primaryProfessions ?? []).map(p => p?.category?.text?.trim()).filter((s): s is string => Boolean(s)),
    ...(anilist?.primaryOccupations ?? []).map(s => s?.trim()).filter((s): s is string => Boolean(s)),
  ])]

  const imdbCredits = (imdb?.credits?.edges ?? [])
    .map(edge => classifyImdbCredit(edge?.node))
    .filter((c): c is PersonCredit => Boolean(c))

  const knownFor = (imdb?.knownFor?.edges ?? [])
    .map(edge => {
      const title = edge?.node?.title
      if (!title?.id || !title.titleText?.text) return undefined
      return classifyImdbCredit({
        category: { id: 'actor', text: 'Actor' },
        title,
        characters: edge?.node?.credit?.characters ?? undefined,
      })
    })
    .filter((c): c is PersonCredit => Boolean(c))

  const anilistCredits = anilist ? anilistCreditsFromStaff(anilist) : []
  const tvCredits = tvmaze ? tvmazeCreditsFromCast(tvmaze.credits) : []

  // Merge AniList first so anime credits prefer canonical AniList links and character portraits, then IMDb and TVmaze.
  const credits = mergePersonCredits([anilistCredits, imdbCredits, tvCredits])

  const imdbHasNext = Boolean(imdb?.credits?.pageInfo?.hasNextPage && imdb.credits.pageInfo.endCursor)
  const anilistCharNext = Boolean(anilist?.characters?.pageInfo?.hasNextPage)
  const anilistStaffNext = Boolean(anilist?.staffMedia?.pageInfo?.hasNextPage)

  const cursors: PersonCursors = {
    ...(imdb?.id && imdbHasNext ? { imdbId: imdb.id, imdbAfter: imdb.credits?.pageInfo?.endCursor ?? null } : {}),
    ...(anilist?.id && (anilistCharNext || anilistStaffNext)
      ? {
          anilistId: anilist.id,
          anilistCharPage: anilistCharNext ? (anilist.characters?.pageInfo?.currentPage ?? 1) + 1 : null,
          anilistStaffPage: anilistStaffNext ? (anilist.staffMedia?.pageInfo?.currentPage ?? 1) + 1 : null,
        }
      : {}),
  }

  return {
    uri,
    name,
    nativeName: anilist?.name?.native?.trim() || undefined,
    alternativeNames,
    image: imdbPortraitUrl(imdb?.primaryImage?.url) ?? anilist?.image?.large ?? tvmaze?.person.image?.original ?? tvmaze?.person.image?.medium ?? undefined,
    bio: cleanBio(imdb?.bio?.text?.plainText) ?? cleanBio(anilist?.description),
    birthDate: formatDate(imdb?.birthDate?.dateComponents) ?? formatDate(anilist?.dateOfBirth) ?? tvmaze?.person.birthday ?? undefined,
    deathDate: formatDate(imdb?.deathDate?.dateComponents) ?? formatDate(anilist?.dateOfDeath) ?? tvmaze?.person.deathday ?? undefined,
    birthPlace: imdb?.birthLocation?.text?.trim() || anilist?.homeTown?.trim() || tvmaze?.person.country?.name?.trim() || undefined,
    gender: anilist?.gender?.trim() || tvmaze?.person.gender?.trim() || undefined,
    occupations,
    externalLinks,
    credits,
    knownFor: knownFor.length ? knownFor : credits.slice(0, 8),
    hasMore: Boolean(cursors.imdbAfter || cursors.anilistCharPage || cursors.anilistStaffPage),
    cursors,
  }
}

/**
 * Fetches an actor or staff member profile and their merged filmography across IMDb, AniList, and TVmaze.
 * Secondary sources only join after verifying both name similarity and either an exact birth date or shared credit.
 */
export const fetchPerson = async (
  rawUri: string,
  fetchFn: FetchLike,
  hintTitle?: string,
): Promise<PersonProfile | null> => {
  const parsed = parsePersonUri(rawUri)
  if (!parsed) return null

  if (parsed.kind === 'imdb') {
    const imdb = (await imdbQuery<{ name?: ImdbNameNode | null }>(IMDB_PERSON_QUERY, { id: parsed.id, after: null }, fetchFn))?.name
    if (!imdb?.id || !imdb.nameText?.text) return null
    const knownTitles = new Set<string>()
    for (const edge of imdb.knownFor?.edges ?? []) {
      const k = titleKey(edge?.node?.title?.titleText?.text)
      if (k) knownTitles.add(k)
    }
    for (const edge of imdb.credits?.edges ?? []) {
      const k = titleKey(edge?.node?.title?.titleText?.text)
      if (k) knownTitles.add(k)
    }
    const birth = formatDate(imdb.birthDate?.dateComponents)
    const anilist = await findMatchingAnilistStaff([imdb.nameText.text], knownTitles, birth, fetchFn)
    return buildProfile({ uri: `imdb:${imdb.id}`, imdb, anilist })
  }

  if (parsed.kind === 'anilist') {
    const anilist = (await anilistQuery<{ Staff?: AnilistStaffNode | null }>(ANILIST_STAFF_QUERY, { id: parsed.id, cPage: 1, mPage: 1 }, fetchFn))?.Staff
    if (!anilist?.id || !anilist.name?.full) return null
    const knownTitles = new Set(titlesOfAnilistStaff(anilist).map(t => titleKey(t)).filter(Boolean))
    const birth = formatDate(anilist.dateOfBirth)
    const names = [anilist.name.full, ...(anilist.name.alternative ?? [])].filter((s): s is string => Boolean(s))
    const imdb = await findMatchingImdbPerson(names, knownTitles, birth, fetchFn)
    return buildProfile({ uri: imdb?.id ? `imdb:${imdb.id}` : `anilist:${anilist.id}`, imdb, anilist })
  }

  if (parsed.kind === 'tvmaze') {
    const [person, castcredits] = await Promise.all([
      tvmazeGet<TvmazePerson>(`/people/${parsed.id}`, fetchFn),
      tvmazeGet<TvmazeCastCredit[]>(`/people/${parsed.id}/castcredits?embed=show`, fetchFn),
    ])
    if (!person?.id || !person.name) return null
    const credits = castcredits ?? []
    const knownTitles = new Set(credits.map(c => titleKey(c._embedded?.show?.name)).filter(Boolean))
    const imdb = await findMatchingImdbPerson([person.name], knownTitles, person.birthday ?? undefined, fetchFn)
    const anilist = !imdb ? await findMatchingAnilistStaff([person.name], knownTitles, person.birthday ?? undefined, fetchFn) : undefined
    return buildProfile({
      uri: imdb?.id ? `imdb:${imdb.id}` : `tvmaze:${person.id}`,
      imdb,
      anilist,
      tvmaze: { person, credits },
    })
  }

  // Fallback by name (`name:<person name>`): resolve the best matching upstream record without merging unrelated homonyms.
  const queryName = parsed.name
  const hintKey = hintTitle ? titleKey(hintTitle) : ''
  const hints = hintKey.length >= 3 ? new Set([hintKey]) : undefined
  const [imdbSearch, anilistSearch, tvSearch] = await Promise.all([
    imdbQuery<{ mainSearch?: { edges?: ({ node?: { entity?: ImdbNameNode | null } | null } | null)[] | null } | null }>(IMDB_SEARCH_QUERY, { q: queryName }, fetchFn),
    anilistQuery<{ Page?: { staff?: (AnilistStaffNode | null)[] | null } | null }>(ANILIST_SEARCH_QUERY, { q: queryName }, fetchFn),
    tvmazeGet<{ person?: TvmazePerson | null }[]>(`/search/people?q=${encodeURIComponent(queryName)}`, fetchFn),
  ])

  const imdbCandidates = (imdbSearch?.mainSearch?.edges ?? [])
    .map(edge => edge?.node?.entity)
    .filter((entity): entity is ImdbNameNode => Boolean(entity?.id && namesMatch([queryName], [entity.nameText?.text])))
  const anilistCandidates = (anilistSearch?.Page?.staff ?? []).filter((staff): staff is AnilistStaffNode =>
    Boolean(staff?.id && namesMatch([queryName], [staff.name?.full, staff.name?.native, ...(staff.name?.alternative ?? [])])))

  const imdbHintHit = hints
    ? imdbCandidates.find(entity => workTitlesOverlap(hints, (entity.knownFor?.edges ?? []).map(e => e?.node?.title?.titleText?.text)))
    : undefined
  const anilistHintHit = hints
    ? anilistCandidates.find(staff => workTitlesOverlap(hints, titlesOfAnilistStaff(staff)))
    : undefined

  // When a context title hint identifies a specific AniList voice actor (e.g. from an anime page), prefer that
  // confirmed match over an unconfirmed IMDb homonym, unless IMDb also confirms the work.
  const imdbHit = imdbHintHit ?? (!anilistHintHit ? imdbCandidates[0] : undefined)

  if (imdbHit?.id) {
    const imdb = (await imdbQuery<{ name?: ImdbNameNode | null }>(IMDB_PERSON_QUERY, { id: imdbHit.id, after: null }, fetchFn))?.name
    if (imdb?.id && imdb.nameText?.text) {
      const knownTitles = new Set((imdb.credits?.edges ?? []).map(edge => titleKey(edge?.node?.title?.titleText?.text)).filter(Boolean))
      for (const edge of imdb.knownFor?.edges ?? []) {
        const k = titleKey(edge?.node?.title?.titleText?.text)
        if (k) knownTitles.add(k)
      }
      const birth = formatDate(imdb.birthDate?.dateComponents)
      const anilist = await findMatchingAnilistStaff([imdb.nameText.text], knownTitles, birth, fetchFn)
      return buildProfile({ uri: `imdb:${imdb.id}`, imdb, anilist })
    }
  }

  const anilistHit = anilistHintHit ?? anilistCandidates[0]
  if (anilistHit?.id) {
    const anilist = (await anilistQuery<{ Staff?: AnilistStaffNode | null }>(ANILIST_STAFF_QUERY, { id: anilistHit.id, cPage: 1, mPage: 1 }, fetchFn))?.Staff
    if (anilist?.id) {
      const knownTitles = new Set(titlesOfAnilistStaff(anilist).map(t => titleKey(t)).filter(Boolean))
      const tvmaze = await findMatchingTvmazeCredits([queryName], knownTitles, formatDate(anilist.dateOfBirth), fetchFn)
      return buildProfile({ uri: `anilist:${anilist.id}`, anilist, tvmaze })
    }
  }

  const tvCandidates = (tvSearch ?? []).map(hit => hit.person).filter((p): p is TvmazePerson => Boolean(p?.id && namesMatch([queryName], [p.name])))
  if (hints && tvCandidates.length > 1) {
    for (const candidate of tvCandidates) {
      const castcredits = (await tvmazeGet<TvmazeCastCredit[]>(`/people/${candidate.id}/castcredits?embed=show`, fetchFn)) ?? []
      if (workTitlesOverlap(hints, castcredits.map(c => c._embedded?.show?.name))) {
        return buildProfile({ uri: `tvmaze:${candidate.id}`, tvmaze: { person: candidate, credits: castcredits } })
      }
    }
  }
  const tvHit = tvCandidates[0]
  if (tvHit?.id) {
    const castcredits = (await tvmazeGet<TvmazeCastCredit[]>(`/people/${tvHit.id}/castcredits?embed=show`, fetchFn)) ?? []
    return buildProfile({ uri: `tvmaze:${tvHit.id}`, tvmaze: { person: tvHit, credits: castcredits } })
  }

  return null
}

/** Loads the next page of credits from active upstream cursors (IMDb and/or AniList). */
export const fetchPersonCreditsPage = async (
  cursors: PersonCursors,
  fetchFn: FetchLike,
): Promise<{ credits: PersonCredit[], hasMore: boolean, cursors: PersonCursors }> => {
  const askImdb = Boolean(cursors.imdbId && cursors.imdbAfter)
  const askAnilist = Boolean(cursors.anilistId && (cursors.anilistCharPage || cursors.anilistStaffPage))
  const [imdbPage, anilistPage] = await Promise.all([
    askImdb
      ? imdbQuery<{ name?: ImdbNameNode | null }>(IMDB_CREDITS_PAGE_QUERY, { id: cursors.imdbId, after: cursors.imdbAfter }, fetchFn)
      : undefined,
    askAnilist
      ? anilistQuery<{ Staff?: AnilistStaffNode | null }>(
          ANILIST_STAFF_QUERY,
          { id: cursors.anilistId, cPage: cursors.anilistCharPage ?? 1, mPage: cursors.anilistStaffPage ?? 1 },
          fetchFn,
        )
      : undefined,
  ])

  const imdbEdges = imdbPage?.name?.credits?.edges ?? []
  const imdbCredits = imdbEdges
    .map(edge => classifyImdbCredit(edge?.node))
    .filter((c): c is PersonCredit => Boolean(c))

  const alStaff = anilistPage?.Staff
  const alCharCredits = cursors.anilistCharPage && alStaff
    ? anilistCreditsFromStaff({ characters: alStaff.characters })
    : []
  const alStaffCredits = cursors.anilistStaffPage && alStaff
    ? anilistCreditsFromStaff({ staffMedia: alStaff.staffMedia })
    : []

  // Preserve the previous cursor on transient upstream failure (`undefined` response) so Load more stays retryable.
  const nextImdbAfter = !askImdb
    ? null
    : imdbPage === undefined
      ? (cursors.imdbAfter ?? null)
      : imdbPage.name?.credits?.pageInfo?.hasNextPage
        ? (imdbPage.name.credits.pageInfo.endCursor ?? null)
        : null
  const nextCharPage = !cursors.anilistCharPage
    ? null
    : anilistPage === undefined
      ? cursors.anilistCharPage
      : alStaff?.characters?.pageInfo?.hasNextPage
        ? (alStaff.characters.pageInfo.currentPage ?? cursors.anilistCharPage) + 1
        : null
  const nextStaffPage = !cursors.anilistStaffPage
    ? null
    : anilistPage === undefined
      ? cursors.anilistStaffPage
      : alStaff?.staffMedia?.pageInfo?.hasNextPage
        ? (alStaff.staffMedia.pageInfo.currentPage ?? cursors.anilistStaffPage) + 1
        : null

  const nextCursors: PersonCursors = {
    ...(cursors.imdbId && nextImdbAfter ? { imdbId: cursors.imdbId, imdbAfter: nextImdbAfter } : {}),
    ...(cursors.anilistId && (nextCharPage || nextStaffPage)
      ? { anilistId: cursors.anilistId, anilistCharPage: nextCharPage, anilistStaffPage: nextStaffPage }
      : {}),
  }

  return {
    credits: mergePersonCredits([alCharCredits, alStaffCredits, imdbCredits]),
    hasMore: Boolean(nextCursors.imdbAfter || nextCursors.anilistCharPage || nextCursors.anilistStaffPage),
    cursors: nextCursors,
  }
}
