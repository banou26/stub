// What Post to Social posts: a switch per category of title and the genres and tags whose titles are never posted,
// settings that follow the FKN account (src/settings-store.ts), and the one rule each post is held to.

import type { Post } from '@banou/social'
import type { MessageDescriptor } from 'react-intl'

import { defineMessage, defineMessages } from 'react-intl'

import { settings } from '../settings-store'
import { genreKey } from '../sources/justwatch/genres'
import { isWebtoon, type Medium } from '../worker/graph/plugins/origins'

const LABELS = defineMessages({
  anime: { id: 'Anime#category', defaultMessage: 'Anime', description: 'category' },
  series: { id: 'Series#category', defaultMessage: 'Series', description: 'category' },
  movies: { id: 'Movies#category', defaultMessage: 'Movies', description: 'category' },
  manga: { id: 'Manga#category', defaultMessage: 'Manga', description: 'category' },
  webtoons: { id: 'Webtoons#category', defaultMessage: 'Webtoons', description: 'category' },
})

// a chapter or a volume raised is a read, as an episode raised is a watch
const KINDS: Record<Medium, readonly Post['kind'][]> = { VIDEO: ['started', 'watched', 'completed'], BOOK: ['started', 'read', 'completed'] }

export type PostCategory = 'anime' | 'series' | 'movies' | 'manga' | 'webtoons'

/**
 * The categories a title is posted under, in Settings' order: each one's word, whether it is posted until the viewer
 * says otherwise, the same for everyone, its medium, which tells the kinds of post it makes and the categories a title
 * may still move between while its sources answer, and whether AniList files its titles, the one source of the adult
 * mark. Nothing about a book is posted until its category is turned on, and someone who posted before these switches
 * posts as before.
 */
export const POST_CATEGORIES: readonly { id: PostCategory, label: MessageDescriptor, on: boolean, medium: Medium, anilist: boolean }[] = [
  { id: 'anime', label: LABELS.anime, on: true, medium: 'VIDEO', anilist: true },
  { id: 'series', label: LABELS.series, on: true, medium: 'VIDEO', anilist: false },
  { id: 'movies', label: LABELS.movies, on: true, medium: 'VIDEO', anilist: false },
  { id: 'manga', label: LABELS.manga, on: false, medium: 'BOOK', anilist: true },
  { id: 'webtoons', label: LABELS.webtoons, on: false, medium: 'BOOK', anilist: true },
]

// a title's category by the first of these its sources file it under: a book's before a video's, as
// `mediumOfCategories` reads a title filed under both, and anime before a film or a series, its films and series included.
// A novel has none, so it is never posted
const FILED: readonly [string, PostCategory | undefined][] = [['NOVEL', undefined], ['MANGA', 'manga'], ['ANIME', 'anime'], ['MOVIE', 'movies'], ['SERIES', 'series']]

/** The pick that keeps out every title a source marks adult (AniList's `isAdult`), whatever its genres and tags. */
export const ADULT = '18+'

/** The word the 18+ pick is searched by, beside its mark: a pick typed as its English, in any letter case, is 18+ too. */
export const ADULT_WORD = defineMessage({ id: 'Adult#a title for adults only, as searched', defaultMessage: 'Adult', description: 'a title for adults only, as searched' })

/** A pick or a label as the rule compares them: in any letter case, a genre as either source spells it, Adult as 18+. */
export const pickKey = (label: string) => {
  const key = genreKey(label)
  return key === genreKey(ADULT_WORD.defaultMessage) ? ADULT : key
}

/** A title's genres, its tags and whether AniList marks it adult, as its details answered them: no mark until AniList has. */
export type Labels = { genres: readonly string[], tags: readonly string[], adult?: boolean }

/** A title as the rule reads it: how its sources file it, and its labels once its details have answered. */
export type PostedTitle = {
  categories?: readonly string[] | null
  type?: string | null
  countryOfOrigin?: string | null
  labels?: Labels
}

/** The category a title is posted under, and none while no source has filed it. A Korean or Chinese comic is a webtoon. */
export const categoryOf = (title: PostedTitle): PostCategory | undefined => {
  const category = FILED.find(([filed]) => title.categories?.includes(filed))?.[1]
  return category === 'manga' && isWebtoon(title) ? 'webtoons' : category
}

/** Whether each category is posted, and the genres and tags (and ADULT) whose titles never are. */
export type SocialChoices = { posted: Readonly<Record<PostCategory, boolean>>, never: readonly string[] }

/**
 * Whether a post of `kind` about `title` is made: its category is posted and makes that kind, and none of its genres
 * or tags, in any letter case, nor its adult mark, is one the viewer keeps out. Before its details settle (no
 * `labels`), a post goes only when no answer still to come could change that: nothing is kept out, and every category
 * of its medium is posted, since its sources may yet file it under another. Once they settle, while anything is kept
 * out, a title AniList files waits on AniList's own answer for its mark, which a failed, slow or turned off AniList
 * never gives.
 */
export const isPosted = ({ posted, never }: SocialChoices, kind: Post['kind'], title: PostedTitle): boolean => {
  const category = POST_CATEGORIES.find(({ id }) => id === categoryOf(title))
  if (!category || !posted[category.id] || !KINDS[category.medium].includes(kind)) return false
  const { labels } = title
  if (!labels) return !never.length && POST_CATEGORIES.every(({ id, medium }) => medium !== category.medium || posted[id])
  if (!never.length) return true
  if (category.anilist && labels.adult === undefined) return false
  const out = new Set(never.map(pickKey))
  return ![...labels.genres, ...labels.tags, ...labels.adult ? [ADULT] : []].some(label => out.has(pickKey(label)))
}

/**
 * The kinds stub asks Social to let it post: a video's always, so that someone who posted before these switches is
 * asked nothing new, and a book's once one of its categories is posted. Social asks the viewer about the kinds an app
 * already allowed lacks, and the app keeps posting the others meanwhile.
 */
export const kindsAsked = ({ posted }: Pick<SocialChoices, 'posted'>): Post['kind'][] =>
  [...new Set(POST_CATEGORIES.flatMap(({ id, medium }) => medium === 'VIDEO' || posted[id] ? KINDS[medium] : []))]

type Details = { settled?: boolean | null, genres?: readonly string[] | null, tags?: readonly string[] | null, spoilerTags?: readonly string[] | null, isAdult?: boolean | null }

/**
 * A title's labels from the details a page holds, once every source asked has answered, and none before: its tags
 * with those AniList marks as a spoiler, which no page draws but a pick keeps out all the same.
 */
export const labelsOf = (media: Details | null | undefined): Labels | undefined =>
  media?.settled ? { genres: media.genres ?? [], tags: [...media.tags ?? [], ...media.spoilerTags ?? []], adult: media.isAdult ?? undefined } : undefined

/** The setting holding the categories the viewer switched from their default, a JSON object of each to whether it is posted. */
export const SOCIAL_CATEGORIES_KEY = 'stub.social.categories'

/** The setting holding the genres and tags, and ADULT, whose titles are never posted, a JSON array. */
export const SOCIAL_NEVER_KEY = 'stub.social.never'

const parsed = (key: string): unknown => {
  try { return JSON.parse(settings.getItem(key) ?? 'null') } catch { return null }
}

const kept = (): Record<string, unknown> => {
  const value = parsed(SOCIAL_CATEGORIES_KEY)
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
}

// the switches the viewer set, each to a boolean; anything else kept there is read as unset
const switched = (): Partial<Record<PostCategory, boolean>> => {
  const set = kept()
  return Object.fromEntries(POST_CATEGORIES.flatMap(({ id }) => typeof set[id] === 'boolean' ? [[id, set[id]]] : []))
}

/** The viewer's choices, the defaults where nothing is kept or storage cannot be read. */
export const readSocialChoices = (): SocialChoices => {
  const set = switched()
  const never = parsed(SOCIAL_NEVER_KEY)
  return {
    posted: Object.fromEntries(POST_CATEGORIES.map(({ id, on }) => [id, set[id] ?? on])) as Record<PostCategory, boolean>,
    never: Array.isArray(never) ? never.filter((label): label is string => typeof label === 'string') : [],
  }
}

/**
 * Posts a category or stops posting it, and tells every watcher. A switch back to its default is kept as unset, and
 * whatever else is kept there, such as a switch this version has not, is left as it is.
 */
export const setPosted = (category: PostCategory, on: boolean) => {
  const set = { ...kept(), [category]: on }
  if (on === POST_CATEGORIES.find(({ id }) => id === category)!.on) delete set[category]
  try {
    if (Object.keys(set).length) settings.setItem(SOCIAL_CATEGORIES_KEY, JSON.stringify(set))
    else settings.removeItem(SOCIAL_CATEGORIES_KEY)
  } catch {}
}

/** Keeps the genres and tags whose titles are never posted, and tells every watcher. */
export const setNeverPosted = (labels: readonly string[]) => {
  try {
    if (labels.length) settings.setItem(SOCIAL_NEVER_KEY, JSON.stringify(labels))
    else settings.removeItem(SOCIAL_NEVER_KEY)
  } catch {}
}

/** Calls `listener` whenever a choice changes, in this tab, in another one, or on the account. */
export const watchSocialChoices = (listener: () => void): () => void => {
  const stops = [settings.watch(SOCIAL_CATEGORIES_KEY, listener), settings.watch(SOCIAL_NEVER_KEY, listener)]
  return () => { for (const stop of stops) stop() }
}

/** Opt in to creating a temporary party for each video shared through live activity. */
export const DISCORD_PARTY_KEY = 'stub.social.discord-party'

/** Only an explicit yes allows new rooms. */
export const readDiscordParty = () => settings.getItem(DISCORD_PARTY_KEY) === 'on'

/** Keep the preference with the other Social choices, never a room invite. */
export const setDiscordParty = (on: boolean) => {
  try {
    if (on) settings.setItem(DISCORD_PARTY_KEY, 'on')
    else settings.removeItem(DISCORD_PARTY_KEY)
  } catch {}
}

/** Follow edits here, in another tab or on the same account. */
export const watchDiscordParty = (listener: () => void) => settings.watch(DISCORD_PARTY_KEY, listener)
