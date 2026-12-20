// The title page's words: its chips, its facts and what its Play or Read button says. Pure, so they are tested
// without rendering the page (which cannot load under vitest, see tests/unit/router/modal-media.test.ts).

import type { MessageDescriptor } from 'react-intl'

import type { MediaSeason, MediaType } from '../../generated/graphql'
import type { ReleaseDateOptions } from '../../utils/release-date'
import type { ChapterRow } from '../home/units'

import { defineMessages } from 'react-intl'

import { MediaStatus } from '../../generated/graphql'
import { intl, NAME_LIST } from '../../i18n'
import { mangaPlusTitle } from '../../sources/reading/manga-plus'
import { formatLabel, publishingStatusLabel, seasonLabel, statusLabel } from '../search/params'
import { releaseDateLabel, releaseDay } from '../../utils/release-date'
import { safeHttpUrl } from '../../utils/url'
import { workFormatLabel } from '../../utils/relation-labels'
import { isWebtoon } from '../../worker/graph/plugins/origins'
import { filmRelease } from '../home/episodes'
import { isMovieMedia } from '../home/movie'

export type TitleMedia = {
  titles?: readonly { title: string, language?: string | null }[] | null
  type?: MediaType | null
  categories?: readonly string[] | null
  status?: MediaStatus | null
  episodeCount?: number | null
  chapterCount?: number | null
  volumeCount?: number | null
  countryOfOrigin?: string | null
  startDate?: string | null
  endDate?: string | null
  season?: MediaSeason | null
  seasonYear?: number | null
  genres?: readonly string[] | null
  tags?: readonly string[] | null
  duration?: number | null
  studios?: readonly string[] | null
  sourceMaterial?: string | null
  ratings?: readonly { source: string, value: number, scale: number }[] | null
}

/**
 * A labelled fact; one with no value is held, its line kept for a source still to give it. `pills` names a list of
 * genres, as their sources name them, or tags, drawn as pills.
 */
export type Fact = { label: string, value?: string | readonly string[], pills?: 'genre' | 'tag' }

// AniList's MediaSource values
const SOURCES: Readonly<Record<string, MessageDescriptor>> = defineMessages({
  ORIGINAL: { id: 'Original#source material', defaultMessage: 'Original', description: 'source material' },
  MANGA: { id: 'Manga#source material', defaultMessage: 'Manga', description: 'source material' },
  LIGHT_NOVEL: { id: 'Light novel#source material', defaultMessage: 'Light novel', description: 'source material' },
  VISUAL_NOVEL: { id: 'Visual novel#source material', defaultMessage: 'Visual novel', description: 'source material' },
  VIDEO_GAME: { id: 'Video game#source material', defaultMessage: 'Video game', description: 'source material' },
  OTHER: { id: 'Other#source material', defaultMessage: 'Other', description: 'source material' },
  NOVEL: { id: 'Novel#source material', defaultMessage: 'Novel', description: 'source material' },
  DOUJINSHI: { id: 'Doujinshi#source material', defaultMessage: 'Doujinshi', description: 'source material' },
  ANIME: { id: 'Anime#source material', defaultMessage: 'Anime', description: 'source material' },
  WEB_NOVEL: { id: 'Web novel#source material', defaultMessage: 'Web novel', description: 'source material' },
  LIVE_ACTION: { id: 'Live action#source material', defaultMessage: 'Live action', description: 'source material' },
  GAME: { id: 'Game#source material', defaultMessage: 'Game', description: 'source material' },
  COMIC: { id: 'Comic#source material', defaultMessage: 'Comic', description: 'source material' },
  MULTIMEDIA_PROJECT: { id: 'Multimedia project#source material', defaultMessage: 'Multimedia project', description: 'source material' },
  PICTURE_BOOK: { id: 'Picture book#source material', defaultMessage: 'Picture book', description: 'source material' },
})

/** A media's episodes as the chips write them ("28 Episodes"), or nothing for none and for a film. */
export const episodesLabel = (media: Pick<TitleMedia, 'episodeCount' | 'type' | 'categories'>) =>
  !media.episodeCount || isMovieMedia(media) ? undefined
  : intl.formatMessage({ id: '{count, plural, one {{count} Episode} other {{count} Episodes}}', defaultMessage: '{count, plural, one {{count} Episode} other {{count} Episodes}}' }, { count: media.episodeCount })

// a value AniList may add later reads as its own words: AUDIO_DRAMA as Audio drama
const sourceLabel = (source: string | null | undefined) =>
  !source ? undefined
  : SOURCES[source] ? intl.formatMessage(SOURCES[source])
  : source.charAt(0) + source.slice(1).toLowerCase().replaceAll('_', ' ')

const names = (list: readonly string[] | null | undefined) => list ? intl.formatList(list, NAME_LIST) : undefined

export type RatingItem = { source: string, score: string, label: string }

const ratingItem = ({ source, value, scale }: NonNullable<TitleMedia['ratings']>[number]): RatingItem => {
  const score = intl.formatNumber(value, scale === 100 ? { style: 'unit', unit: 'percent', maximumFractionDigits: 0 } : { minimumFractionDigits: 1, maximumFractionDigits: 1 })
  return { source, score, label: `${source} ${score}` }
}

/**
 * The second title under the main one, with its language: the first that reads differently in another language,
 * usually the romaji or the native, else the first that reads differently.
 */
export const secondTitle = (titles: TitleMedia['titles']): NonNullable<TitleMedia['titles']>[number] | undefined => {
  const others = titles?.filter(({ title }) => title !== titles[0]?.title) ?? []
  return others.find(({ language }) => language !== titles?.[0]?.language) ?? others[0]
}

/**
 * The release date the preview draws under a show's title: its start as precisely as a source names it, its season
 * when a source names only the year, and nothing when no source dates it.
 */
export const releasedLabel = (media: Pick<TitleMedia, 'startDate' | 'season' | 'seasonYear'>, options: ReleaseDateOptions = {}): string | undefined => {
  const start = releaseDay(media.startDate)
  return (start?.length === 4 ? undefined : releaseDateLabel(start, options))
    ?? seasonLabel(media.season, media.seasonYear)
    ?? releaseDateLabel(start, options)
}

/** The chips under the title: episodes, format and status, each left out when no source named it. */
export const titleChips = (media: TitleMedia): string[] =>
  [episodesLabel(media), formatLabel(media.type), statusLabel(media.status)]
    .filter((chip): chip is string => !!chip)

/** Site ratings with separate source name and formatted score for preview displays. */
export const ratingItems = (media: TitleMedia): RatingItem[] => media.ratings?.map(ratingItem) ?? []

/** The chips after the score: each site's rating, IMDb 8.0 or Rotten Tomatoes 92%. */
export const ratingChips = (media: TitleMedia): string[] => ratingItems(media).map(({ label }) => label)

// one name however a source cased, spaced or punctuated it, or wrote it full width: "Season２" and "Season 2"
const nameKey = (title: string) => title.normalize('NFKC').toLowerCase().replace(/[\p{P}\p{Z}\s]/gu, '')

// the titles neither the heading nor the line under it names, each once
const otherTitles = (titles: TitleMedia['titles']): string[] => {
  const named = [titles?.[0]?.title, secondTitle(titles)?.title]
  const seen = new Set(named.flatMap(title => title === undefined ? [] : [nameKey(title)]))
  const others: string[] = []
  for (const { title } of titles ?? []) {
    if (seen.has(nameKey(title))) continue
    seen.add(nameKey(title))
    others.push(title)
  }
  return others
}

/**
 * The labelled facts, in reading order. A fact no source gave is left out rather than shown empty, unless `held`
 * (an anime's sources still answering), where it stays with no value, its line kept. A start still ahead reads
 * Releases rather than Aired: a film's when the caller says `upcoming` (its release goes by its episode), a show's by
 * its own start.
 */
export const titleFacts = (media: TitleMedia, options: ReleaseDateOptions = {}, held = false, upcoming = false): Fact[] => {
  const start = releaseDateLabel(releaseDay(media.startDate), options)
  // while it airs, a source's end is the last scheduled airing
  const airing = media.status === MediaStatus.Releasing || media.status === MediaStatus.NotYetReleased
  const end = airing ? undefined : releaseDateLabel(releaseDay(media.endDate), options)
  const others = otherTitles(media.titles)
  const film = isMovieMedia(media)
  const ahead = film ? upcoming : filmRelease({ startDate: media.startDate, status: media.status }).upcoming
  const facts: Fact[] = [
    { label: intl.formatMessage({ id: 'Format', defaultMessage: 'Format' }), value: formatLabel(media.type) },
    ...film ? [] : [{ label: intl.formatMessage({ id: 'Episodes', defaultMessage: 'Episodes' }), value: media.episodeCount ? String(media.episodeCount) : undefined }],
    {
      label: film ? intl.formatMessage({ id: 'Length', defaultMessage: 'Length' }) : intl.formatMessage({ id: 'Episode length', defaultMessage: 'Episode length' }),
      value: media.duration ? intl.formatNumber(media.duration, { style: 'unit', unit: 'minute', unitDisplay: 'short', useGrouping: false }) : undefined,
    },
    { label: intl.formatMessage({ id: 'Status', defaultMessage: 'Status' }), value: statusLabel(media.status) },
    {
      label: ahead ? intl.formatMessage({ id: 'Releases#verb', defaultMessage: 'Releases', description: 'verb' }) : intl.formatMessage({ id: 'Aired', defaultMessage: 'Aired' }),
      value: start && end && end !== start ? intl.formatMessage({ id: '{start} to {end}', defaultMessage: '{start} to {end}' }, { start, end }) : start,
    },
    { label: intl.formatMessage({ id: 'Season#broadcast season', defaultMessage: 'Season', description: 'broadcast season' }), value: seasonLabel(media.season, media.seasonYear) },
    { label: intl.formatMessage({ id: 'Studios', defaultMessage: 'Studios' }), value: names(media.studios) },
    { label: intl.formatMessage({ id: 'Source#adapted from', defaultMessage: 'Source', description: 'adapted from' }), value: sourceLabel(media.sourceMaterial) },
    { label: intl.formatMessage({ id: 'Genres', defaultMessage: 'Genres' }), value: media.genres?.length ? media.genres : undefined, pills: 'genre' },
    { label: intl.formatMessage({ id: 'Tags', defaultMessage: 'Tags' }), value: media.tags?.length ? media.tags : undefined, pills: 'tag' },
    { label: intl.formatMessage({ id: 'Also known as', defaultMessage: 'Also known as' }), value: names(others) },
  ]
  return facts.flatMap(({ value, ...fact }) => value ? [{ ...fact, value }] : held ? [fact] : [])
}

/** A book's format as a reader names it: Manga, Webtoon, Light Novel or One Shot. */
export const bookFormatLabel = (media: Pick<TitleMedia, 'type' | 'countryOfOrigin'>): string | undefined =>
  isWebtoon(media)
    ? intl.formatMessage({ id: 'Webtoon', defaultMessage: 'Webtoon' })
    : workFormatLabel(media.type)

/** A book's chapters as the chips write them ("232 Chapters"), or nothing while AniList counts none. */
export const chaptersLabel = (count: number | null | undefined) =>
  count ? intl.formatMessage({ id: '{count, plural, one {{count} Chapter} other {{count} Chapters}}', defaultMessage: '{count, plural, one {{count} Chapter} other {{count} Chapters}}' }, { count }) : undefined

/** A book's volumes as the chips write them ("24 Volumes"), or nothing while AniList counts none. */
export const volumesLabel = (count: number | null | undefined) =>
  count ? intl.formatMessage({ id: '{count, plural, one {{count} Volume} other {{count} Volumes}}', defaultMessage: '{count, plural, one {{count} Volume} other {{count} Volumes}}' }, { count }) : undefined

/** How much of a book there is in one count: a novel's volumes, as it is sold, else its chapters; nothing while uncounted. */
export const bookCount = (media: Pick<TitleMedia, 'type' | 'chapterCount' | 'volumeCount'>): string | undefined =>
  media.type === 'NOVEL' ? volumesLabel(media.volumeCount) : chaptersLabel(media.chapterCount)

/**
 * A book's chips under its title: its chapters and volumes where AniList counts them, which it does once a series is
 * finished, then its format and status. A novel is counted in volumes alone, as it is sold.
 */
export const bookChips = (media: TitleMedia): string[] =>
  [media.type === 'NOVEL' ? undefined : chaptersLabel(media.chapterCount), volumesLabel(media.volumeCount), bookFormatLabel(media), publishingStatusLabel(media.status)]
    .filter((chip): chip is string => !!chip)

const countryName = (code: string | null | undefined, locale: ReleaseDateOptions['locale']) => {
  if (!code) return undefined
  try {
    return new Intl.DisplayNames(typeof locale === 'string' ? [locale] : [...locale ?? [intl.locale]], { type: 'region' }).of(code) ?? code
  } catch {
    return code
  }
}

/** A book's labelled facts in reading order, under the same rules as `titleFacts`. */
export const bookFacts = (media: TitleMedia, options: ReleaseDateOptions = {}, held = false): Fact[] => {
  const start = releaseDateLabel(releaseDay(media.startDate), options)
  const publishing = media.status === MediaStatus.Releasing || media.status === MediaStatus.NotYetReleased
  const end = publishing ? undefined : releaseDateLabel(releaseDay(media.endDate), options)
  const ahead = filmRelease({ startDate: media.startDate, status: media.status }).upcoming
  const facts: Fact[] = [
    { label: intl.formatMessage({ id: 'Format', defaultMessage: 'Format' }), value: bookFormatLabel(media) },
    { label: intl.formatMessage({ id: 'Chapters', defaultMessage: 'Chapters' }), value: media.chapterCount ? String(media.chapterCount) : undefined },
    { label: intl.formatMessage({ id: 'Volumes', defaultMessage: 'Volumes' }), value: media.volumeCount ? String(media.volumeCount) : undefined },
    { label: intl.formatMessage({ id: 'Status', defaultMessage: 'Status' }), value: publishingStatusLabel(media.status) },
    {
      label: ahead ? intl.formatMessage({ id: 'Releases#verb', defaultMessage: 'Releases', description: 'verb' }) : intl.formatMessage({ id: 'Published', defaultMessage: 'Published' }),
      value: start && end && end !== start ? intl.formatMessage({ id: '{start} to {end}', defaultMessage: '{start} to {end}' }, { start, end }) : start,
    },
    { label: intl.formatMessage({ id: 'Country', defaultMessage: 'Country' }), value: countryName(media.countryOfOrigin, options.locale) },
    { label: intl.formatMessage({ id: 'Source#adapted from', defaultMessage: 'Source', description: 'adapted from' }), value: sourceLabel(media.sourceMaterial) },
    { label: intl.formatMessage({ id: 'Genres', defaultMessage: 'Genres' }), value: media.genres?.length ? media.genres : undefined, pills: 'genre' },
    { label: intl.formatMessage({ id: 'Tags', defaultMessage: 'Tags' }), value: media.tags?.length ? media.tags : undefined, pills: 'tag' },
    { label: intl.formatMessage({ id: 'Also known as', defaultMessage: 'Also known as' }), value: names(otherTitles(media.titles)) },
  ]
  return facts.flatMap(({ value, ...fact }) => value ? [{ ...fact, value }] : held ? [fact] : [])
}

/** One of a book's pages, as `streamingLinks` carries it: an official reader (`reads`), or its publisher's or its own. */
export type BookLink = { site: string, url: string, icon?: string | null, language?: string | null, reads?: boolean | null }

/**
 * Prefer a publisher edition we can open if there are no native chapter rows.
 * A different language never takes the place of the one the viewer selected.
 */
export const readOn = <T extends BookLink>(links: readonly T[], language: string): { reader?: T, icons: T[] } => {
  const spoken = language.split('-')[0]!.toLowerCase()
  const own = (link: T) => link.language === spoken
  const readers = links.filter(link => link.reads)
  const reader = readers.find(link => own(link) && mangaPlusTitle(link.url)) ?? readers.find(own)
  const others = readers.filter(link => link !== reader)
  return { reader, icons: [...others.filter(own), ...others.filter(link => !own(link)), ...links.filter(link => !link.reads && own(link))] }
}

export type PlayLabel = 'Play' | 'Continue' | 'Rewatch'

export type Tracked = { status?: string | null, progress?: number | null, episodeCount?: number | null } | null | undefined
type Playable = { episodeNumber?: number | null, uri?: string | null, unreleased: boolean }

/** What the Play button says: Rewatch once completed, Continue once an episode is watched, Play otherwise. */
export const playLabel = (summary: Tracked): PlayLabel =>
  summary?.status === 'COMPLETED' ? 'Rewatch'
  : (summary?.progress ?? 0) > 0 ? 'Continue'
  : 'Play'

/**
 * The Play button: its label, and the episode it opens, the one after the progress to continue and
 * the first otherwise. Nothing when that episode is not out or has no page to watch it on.
 */
export const playTarget = (episodes: readonly Playable[], summary: Tracked): { label: PlayLabel, episodeUri: string } | undefined => {
  const label = playLabel(summary)
  const episode = label === 'Continue'
    ? episodes.find(({ episodeNumber }) => episodeNumber === (summary?.progress ?? 0) + 1)
    : episodes[0]
  return episode?.uri && !episode.unreleased ? { label, episodeUri: episode.uri } : undefined
}

export type ReadLabel = 'Read' | 'Continue' | 'Reread'

const READ_LABEL: Record<PlayLabel, ReadLabel> = { Play: 'Read', Continue: 'Continue', Rewatch: 'Reread' }

/**
 * What a book's big button reads, as `playTarget`'s label is a show's: Reread once completed, Continue once a chapter is
 * read, Read otherwise, and the row it names among `rows`, newest first as `chapterRows` lists them. Read and Reread name
 * the lowest numbered, or in a list with no number its last row; Continue the lowest numbered above the progress, only
 * when that is the next one, at most one above it (10.5 or 11 after 10). No row when the list names none (it has not
 * answered, its pages skip the next one, or the viewer is at or past its newest). The one rule the button and stub's
 * reader at a book's own address (src/router/read/resolve.ts) both read.
 */
export const readRow = (rows: readonly ChapterRow[], summary: Tracked): { label: ReadLabel, row?: ChapterRow } => {
  const label = READ_LABEL[playLabel(summary)]
  const progress = summary?.progress ?? 0
  const row = label === 'Continue'
    ? rows.findLast(({ number }) => number !== undefined && number > progress && number <= progress + 1)
    : rows.findLast(({ number }) => number !== undefined) ?? rows.at(-1)
  return { label, row }
}

/**
 * The big button's label and the chapter it opens (`readRow`), on the platform its row opens, the first. No chapter
 * where `readRow` names none, or where the edition in the viewer's language has neither a reader package nor a web page.
 */
export const readTarget = (rows: readonly ChapterRow[], summary: Tracked): { label: ReadLabel, chapter?: ChapterRow } => {
  const { label, row } = readRow(rows, summary)
  const platform = row?.platforms[0]
  return { label, chapter: platform?.own && (platform.reader || safeHttpUrl(platform.url)) ? row : undefined }
}

/**
 * Where the episode list opens, as an index into `episodes`: the episode after the viewer's progress while they
 * are on a show, or the last one listed before it, and the first otherwise.
 */
export const currentEpisode = (episodes: readonly { episodeNumber?: number | null }[], summary: Tracked): number =>
  playLabel(summary) !== 'Continue' ? 0
  : Math.max(0, episodes.findLastIndex(({ episodeNumber }) => episodeNumber != null && episodeNumber <= (summary?.progress ?? 0) + 1))

/**
 * Whether the viewer watched episode `episodeNumber`: the show is Completed, or the episode is at or under
 * the progress, as Continue reads it. Never when the tracking counts the media in other episodes than
 * the page's `episodeCount`, where its progress means something else.
 */
export const watchedEpisode = (episodeNumber: number | null | undefined, summary: Tracked, episodeCount?: number | null): boolean =>
  !!summary
  && !(summary.episodeCount != null && episodeCount != null && summary.episodeCount !== episodeCount)
  && (summary.status === 'COMPLETED' || (episodeNumber != null && episodeNumber > 0 && episodeNumber <= (summary.progress ?? 0)))
