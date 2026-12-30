import { expect, test } from 'vite-plus/test'

import { ListStatus, MediaCategory, MediaType, MediaStatus, EpisodeUnit, MediaHandleRelation } from '../../../src/generated/graphql'
import { newEpisodes, askedOfStore } from '../../../src/router/home/new-episodes'
import { listedPauses, pausesFor, pauseCandidates } from '../../../src/tracking/auto-pause'
import { unchangedForPause } from '../../../src/tracking/auto-pause-guard'

const stamp = '2028-01-31T17:30:00.000Z'
const now = Date.parse('2028-02-29T17:30:00.000Z')
const answer = (id: string, at = stamp, status = 'WATCHING') => ({
  tracker: { id, canWrite: true }, state: 'LISTED', episodeCount: 12,
  entry: { _id: id + ':9', status, progress: 2, progressVolumes: null, updatedAt: at },
})
type Row = Parameters<typeof pausesFor>[0]
type Media = Parameters<typeof pausesFor>[2]
const row = (...answers: ReturnType<typeof answer>[]) => ({
  _id: 'row:anilist:5', uri: 'anilist:5', summary: { status: 'WATCHING', progress: 2, updatedAt: stamp },
  answers, type: 'TV', mediaStatus: null,
}) as unknown as Row
const target = row(answer('stub'))
const state = { now, disabled: [], cards: [], points: [] }
const media: Media = {
  titles: [],
  _id: 'ag:(anilist:5)', uri: 'ag:(anilist:5,mal:71)', type: MediaType.Tv, categories: [MediaCategory.Anime, MediaCategory.Series],
  status: MediaStatus.Finished, settled: true, episodes: [], episodeCount: 12,
}
const book: Media = { ...media, categories: [MediaCategory.Manga], type: MediaType.Manga, episodeCount: null, chapterCount: 12 }
const slot = {
  _id: 'p', episodeNumber: 3, unitNumber: 3, releaseDate: '2028-02-02', unit: EpisodeUnit.Chapter,
  handles: [{ relation: MediaHandleRelation.SameAs, node: { _id: 'n', uri: 'webtoon:en.12-3', origin: 'webtoon' } }],
}
const selected = (over: Partial<Media> = {}) => pausesFor(target, 'VIDEO', { ...media, ...over }, state)

test('only opted-in eligible sources with an existing unchanged Watching entry can be targets', () => {
  const mixed = row(...['stub', 'anilist', 'mal', 'trakt', 'simkl', 'cr'].map(id => answer(id)))
  expect(pausesFor(mixed, 'VIDEO', media, state).map(job => job.tracker)).toEqual(['stub', 'anilist', 'mal'])
  expect(pausesFor(mixed, 'VIDEO', media, { ...state, disabled: ['mal', 'anilist'] }).map(job => job.tracker)).toEqual(['stub'])
  for (const status of ['REWATCHING', 'PAUSED', 'PLANNING', 'COMPLETED', 'DROPPED']) {
    expect(pauseCandidates(row(answer('stub', stamp, status)), 'VIDEO', state)).toEqual([])
  }
  for (const record of [
    { ...answer('stub'), state: 'NOT_LISTED' }, { ...answer('stub'), tracker: { id: 'stub', canWrite: false } },
    { ...answer('mal'), tracker: { id: 'mal', canWrite: true, statuses: ['WATCHING'] } }, answer('stub', 'unknown'),
  ]) expect(pauseCandidates(row(record), 'VIDEO', state)).toEqual([])
})

test('the end of a short month and recent activity on a second device keep the exact cutoff', () => {
  expect(pausesFor(target, 'VIDEO', media, { ...state, now: now - 1 })).toEqual([])
  expect(selected()).toHaveLength(1)
  expect(pausesFor(target, 'VIDEO', media, { ...state, cards: [{ uri: 'ag:(anilist:5)', at: now - 1 }] })).toEqual([])
  expect(pausesFor(target, 'VIDEO', media, { ...state, cards: [{ uri: 'mal:71', at: now - 1 }] })).toEqual([])
  expect(pausesFor(target, 'VIDEO', media, { ...state, cards: [{ uri: 'mal:710', at: now - 1 }] })).toHaveLength(1)
  for (const point of [['webtoon:en.12-3', now - 1], ['webtoon:en.12-3', 55, 1000, now - 1]] as const) {
    expect(pausesFor(target, 'BOOK', { ...book, episodes: [slot] }, { ...state, points: [[...point]] })).toEqual([])
  }
})

test('the original tracker ID protects recent playback even when the catalogue omits that alias', () => {
  const work = row(answer('mal'))
  work.answers[0]!.entry!.mediaUri = 'mal:71'
  const playing = { ...state, cards: [{ uri: 'mal:71', at: now - 1 }] }
  expect(pauseCandidates(work, 'VIDEO', playing)).toEqual([])
  expect(pausesFor(work, 'VIDEO', { ...media, uri: 'ag:(anilist:5,offline:mal-71)' }, playing)).toEqual([])
})

test('airing shows pause only when an episode has actually aired beyond progress', () => {
  const airing = { status: MediaStatus.Releasing }
  expect(selected(airing)).toEqual([])
  expect(selected({ ...airing, episodes: [{ ...slot, releaseDate: '2028-03-17' }] })).toEqual([])
  expect(selected({ ...airing, episodes: [{ ...slot, releaseDate: null }] })).toEqual([])
  expect(selected({ ...airing, episodes: [slot] })).toHaveLength(1)
  const next = { episodeNumber: 3, airingAt: '2028-04-01' }
  expect(selected({ ...airing, nextAiringEpisode: next, episodes: [slot] })).toEqual([])
  expect(selected({ ...airing, nextAiringEpisode: { ...next, episodeNumber: 4 } })).toHaveLength(1)
  expect(selected({ ...airing, nextAiringEpisode: { ...next, airingAt: '2028-01-31' } })).toHaveLength(1)
})

test('the preview compares aired episodes to progress on each tracker, ignoring the planned count', () => {
  const show: Row = {
    ...row(answer('anilist'), answer('mal')), summary: { ...target.summary, title: 'Weekly' },
    episodeCount: 12, mediaStatus: MediaStatus.Releasing,
    nextAiringEpisode: { episodeNumber: 4, airingAt: '2028-04-01' },
  }
  show.answers[1]!.entry!.progress = 3
  const preview = (changes: Partial<Row>, covered = ['anilist']) => {
    const work = { ...show, ...changes }
    return listedPauses(work, pauseCandidates(work, 'VIDEO', state), now, covered)?.map(change => change.tracker)
  }
  expect(preview({})).toEqual(['anilist'])
  expect(preview({ nextAiringEpisode: { episodeNumber: 4, airingAt: stamp } })).toEqual(['anilist', 'mal'])
  expect(preview({ nextAiringEpisode: { episodeNumber: 3, airingAt: '2028-04-01' } })).toEqual([])
  expect(preview({ nextAiringEpisode: null })).toBeUndefined()
  expect(preview({ nextAiringEpisode: { episodeNumber: 4, airingAt: 'unknown' } })).toBeUndefined()
  expect(preview({ mediaStatus: MediaStatus.Finished })).toBeUndefined()
  expect(preview({}, ['mal'])).toBeUndefined()
  const finished = { mediaStatus: MediaStatus.Finished, nextAiringEpisode: null }
  expect(preview(finished)).toEqual(['anilist', 'mal'])
  expect(preview({ ...finished, answers: target.answers })).toBeUndefined()
  show.answers[1]!.episodeCount = 24
  expect(preview({})).toBeUndefined()
})

test('manga and webtoons can pause when ended or behind, excluding volumes and provider-specific numbering', () => {
  const check = (edits: Partial<Media>) => pausesFor(target, 'BOOK', { ...book, status: MediaStatus.Releasing, ...edits }, state)
  expect(check({})).toEqual([])
  expect(check({ episodes: [slot] })).toHaveLength(1)
  expect(check({ episodes: [{ ...slot, unit: EpisodeUnit.Volume }] })).toEqual([])
  expect(check({ episodes: [{ ...slot, unitSequence: true }] })).toEqual([])
  expect(check({ episodes: [{ ...slot, unitNumber: 2 }] })).toEqual([])
  expect(check({ status: MediaStatus.Finished })).toHaveLength(1)
  expect(check({ status: MediaStatus.Finished, type: MediaType.Novel })).toEqual([])
  expect(check({ status: MediaStatus.Finished, chapterCount: 6 })).toEqual([])
})

test('a recent MANGA Plus position protects its edition even when the issue is no longer listed', () => {
  const edition = { ...book, streamingLinks: [{ url: 'https://mangaplus.shueisha.co.jp/titles/175' }] }
  expect(pausesFor(target, 'BOOK', edition, { ...state, points: [['mangaplus:175-203', 200, 1200, now - 1]] })).toEqual([])
  expect(pausesFor(target, 'BOOK', edition, { ...state, points: [['mangaplus:1750-203', now - 1]] })).toHaveLength(1)
})

test('never infer availability from an unmatched, incomplete, future or conflicting catalogue answer', () => {
  for (const over of [
    { settled: false }, { uri: 'ag:(anilist:8)' }, { categories: [] }, { status: MediaStatus.NotYetReleased },
    { type: MediaType.Movie }, { categories: [MediaCategory.Movie] }, { episodeCount: 24 }, { status: null },
  ]) expect(selected(over)).toEqual([])
  expect(selected(book)).toEqual([])
})

test('the write boundary refuses a changed status, time, count, account, or any extra field', () => {
  const guard = { id: 'mal:me:1', updatedAt: '2020-01-01T00:00:00.000Z', progress: 4 }
  const current = { _id: guard.id, updatedAt: guard.updatedAt, progress: 4, status: 'WATCHING' as const, tracker: 'mal' }
  const pause = { status: 'PAUSED' as const }
  expect(unchangedForPause(guard, pause, current)).toBe(true)
  expect(unchangedForPause(guard, pause, undefined)).toBe(false)
  for (const change of [{ _id: 'mal:other:1' }, { updatedAt: stamp }, { status: ListStatus.Dropped }, { progress: 3 }, { progressVolumes: 1 }]) {
    expect(unchangedForPause(guard, pause, { ...current, ...change })).toBe(false)
  }
  expect(unchangedForPause(guard, { ...pause, progress: 8 }, current)).toBe(false)
  expect(unchangedForPause(guard, { status: 'COMPLETED' }, current)).toBe(false)
})

test('only opt-in lifts the display cutoff for old Watching entries and for unknown releases', () => {
  const today = new Date('2028-06-01')
  expect(newEpisodes([target], () => ({ count: 12 }), today)).toHaveLength(0)
  expect(newEpisodes([target], () => ({ count: 12 }), today, true)).toHaveLength(1)
  expect(askedOfStore([target], today)).toHaveLength(0)
  expect(askedOfStore([target], today, true)).toHaveLength(1)
})

test('a recent rating only delays auto-pause on trackers that cannot distinguish it from progress', () => {
  const rated = answer('stub', new Date(now - 15_000).toISOString())
  const withActivity = { ...rated, entry: { ...rated.entry, activityAt: stamp } }
  expect(pauseCandidates(row(rated), 'VIDEO', state)).toEqual([])
  expect(pauseCandidates(row(withActivity), 'VIDEO', state)).toEqual([{
    tracker: 'stub', count: 12, guard: { id: rated.entry._id, updatedAt: rated.entry.updatedAt, progress: 2, progressVolumes: null },
  }])
})
