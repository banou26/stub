// What the Trakt tracker reads off each answer, how show/movie entries map onto stub entries and list
// items, and how writes and removals plan POST payloads.
import { describe, expect, test } from 'vite-plus/test'

import type { TraktRange } from '../../../../src/sources/trakt/identity'

import {
  activitiesOf, buildLists, droppedOf, listEntryOf, listEntryOfMovie, listItemsOf,
  planMovieRemove, planMovieWrite, planShowRemove, planShowWrite, ratingsOf, readAnswer, readList,
  statusOf, traktTracker, watchlistOf,
} from '../../../../src/sources/trakt/list-api'
import { inEnglish } from '../../in-english'
import { droppedPage, movieRatingItem, movieWatchlistItem, progress, ratingItem, watchedMovieItem, watchedShowItem, watchlistItem } from './fake-trakt'

const answer = (status: number, body: unknown = {}, retryAfter: number | null = null) => ({ kind: 'answer' as const, status, body, retryAfter, pageCount: null })

const listsWith = (fields: Partial<Parameters<typeof buildLists>[0]> = {}) => buildLists({
  ratingsSeasons: [],
  ratingsMovies: [],
  watchlistShows: [],
  watchlistSeasons: [],
  watchlistMovies: [],
  dropped: [],
  watchedMovies: [],
  ...fields,
})

describe('one answer', () => {
  test('a 2xx with a body is data, 401 is signed out, 429 is blocked, 420 is free list limit error', () => {
    expect(readAnswer(answer(200, { a: 1 }))).toEqual({ kind: 'data', data: { a: 1 } })
    expect(readAnswer(answer(401, null))).toEqual({ kind: 'signed-out' })
    expect(readAnswer({ kind: 'signed-out' })).toEqual({ kind: 'signed-out' })
    expect(readAnswer(answer(429, null, 30))).toEqual({ kind: 'blocked', retryAfter: 30 })
    expect(readAnswer(answer(420, null))).toMatchObject({ kind: 'error', message: inEnglish('Trakt refused the save: free account list limit reached') })
  })

  test('anything else is an error that says what answered', () => {
    expect(readAnswer(answer(500, null))).toMatchObject({ kind: 'error', message: inEnglish('Trakt answered 500') })
    expect(readAnswer(answer(200, null))).toMatchObject({ kind: 'error', message: inEnglish('Trakt answered 200 with nothing stub could read') })
    expect(readAnswer({ kind: 'no-session', status: 403 })).toMatchObject({ kind: 'error', message: inEnglish('app.trakt.tv answered 403 with no session stub could read') })
    expect(readAnswer({ kind: 'challenge', status: 403 })).toMatchObject({ kind: 'error', message: inEnglish('app.trakt.tv asked for a browser check') })
  })

  test('a list read is an array, and anything else is an error, never an empty list', () => {
    expect(readList(answer(200, []))).toEqual({ kind: 'data', data: [] })
    expect(readList(answer(200, { error: 'not a list' }))).toMatchObject({ kind: 'error', message: inEnglish('Trakt answered something other than a list') })
    expect(readList(answer(429, null, 30))).toEqual({ kind: 'blocked', retryAfter: 30 })
  })
})

describe('the lists', () => {
  test('season ratings, watchlist and dropped shows', () => {
    expect(ratingsOf([ratingItem(198225, 1, 9), { rating: 7, type: 'show', show: { ids: { trakt: 198225 } } }, ratingItem(1, 1, 11), null, 'x']))
      .toEqual(new Map([['198225:1', 9]]))
    expect(watchlistOf([watchlistItem(190742)], [watchlistItem(1420, 4)])).toEqual(new Set(['190742', '1420:4']))
    expect(droppedOf(droppedPage([198225, 1420]))).toEqual([198225, 1420])
  })

  test('last_activities moves when show/season/episode/movie stamps move', () => {
    const at = () => ({
      shows: { watchlisted_at: 'w', dropped_at: 'd', hidden_at: 'h' },
      seasons: { rated_at: 'r', watchlisted_at: 'sw' },
      episodes: { watched_at: 'ew' },
      movies: { rated_at: 'mr', watchlisted_at: 'mw', watched_at: 'mwa' },
    })
    for (const stamp of ['seasons.rated_at', 'seasons.watchlisted_at', 'shows.watchlisted_at', 'shows.dropped_at', 'shows.hidden_at', 'episodes.watched_at', 'movies.rated_at', 'movies.watchlisted_at', 'movies.watched_at']) {
      const moved: Record<string, Record<string, string>> = at()
      const [group, field] = stamp.split('.') as [string, string]
      moved[group]![field] = 'later'
      expect(activitiesOf(moved)).not.toBe(activitiesOf(at()))
    }
    expect(activitiesOf({})).toBeUndefined()
  })
})

describe("a run's status and tracker capabilities", () => {
  const base = { dropped: false, rewatching: false, watched: 0, total: 10, planned: false }
  test.each([
    [{ dropped: true, watched: 10, planned: true }, 'DROPPED'],
    [{ dropped: true, rewatching: true, watched: 3 }, 'DROPPED'],
    [{ rewatching: true, watched: 3 }, 'REWATCHING'],
    [{ rewatching: true, watched: 10 }, 'COMPLETED'],
    [{ watched: 10 }, 'COMPLETED'],
    [{ watched: 4, planned: true }, 'WATCHING'],
    [{ planned: true }, 'PLANNING'],
    [{}, null],
  ])('%o is %s', (over, status) => {
    expect(statusOf({ ...base, ...over })).toBe(status)
  })

  test('traktTracker enables writes when signed in and exposes no partial status cap', () => {
    expect(traktTracker('viewer')).toMatchObject({ id: 'trakt', signedIn: true, canWrite: true, account: 'viewer', scoreScale: 'POINT_10' })
    expect(traktTracker()).toMatchObject({ signedIn: false, canWrite: false, account: null })
  })
})

describe('entries and viewerLists items', () => {
  const SECOND_RUN: TraktRange = { show: { trakt: 198225, slug: 'frieren-beyond-journey-s-end', title: 'Frieren' }, season: 1, from: 29, to: 38 }
  const DUNE = { trakt: 486228, slug: 'dune-2021', title: 'Dune' }

  test('a newer rating keeps its own date without changing the last watch of a season or movie', () => {
    const played = '2026-06-11T14:30:00.000Z'
    const seasonRating = '2026-10-01T00:00:00.000Z'
    const movieRating = '2026-12-13T23:02:10.000Z'
    const lists = listsWith({
      ratingsSeasons: [ratingItem(42, 1, 8)], ratingsMovies: [{ ...movieRatingItem(42, 9), rated_at: movieRating }],
      watchedMovies: [watchedMovieItem(42, played)],
    })
    const items = listItemsOf('viewer', lists, [watchedShowItem(42, { 1: [1, 2] }, played)])
    expect(items).toMatchObject([
      { type: 'TV', scoreUpdatedAt: seasonRating, entry: { progress: 2, score: 80, updatedAt: played } },
      { type: 'MOVIE', scoreUpdatedAt: movieRating, entry: { progress: 1, score: 90, updatedAt: played } },
    ])
  })

  test('a rating alone supplies no progress and leaves the watchlist date intact', () => {
    const planned = '2026-04-01T00:00:00.000Z'
    const rated = '2026-10-01T00:00:00.000Z'
    const lists = listsWith({
      ratingsSeasons: [ratingItem(1, 1, 5), ratingItem(1, 2, 6)],
      ratingsMovies: [movieRatingItem(1, 7), movieRatingItem(2, 8)],
      watchlistSeasons: [{ ...watchlistItem(1, 2), listed_at: planned }],
      watchlistMovies: [{ ...movieWatchlistItem(2), listed_at: planned }],
    })
    expect(listItemsOf('viewer', lists, [])).toMatchObject([
      { scoreUpdatedAt: rated, entry: { score: 50, status: null, progress: null, updatedAt: null } },
      { scoreUpdatedAt: rated, entry: { score: 60, status: 'PLANNING', progress: 0, updatedAt: planned } },
      { scoreUpdatedAt: rated, entry: { score: 70, status: null, progress: null, updatedAt: null } },
      { scoreUpdatedAt: rated, entry: { score: 80, status: 'PLANNING', progress: 0, updatedAt: planned } },
    ])
  })

  test('a dropped show with no play carries its hidden date, including a season with an undated rating', () => {
    const lists = listsWith({
      dropped: [1, 2], droppedItems: droppedPage([1, 2]),
      ratingsSeasons: [{ ...ratingItem(1, 2, 8), rated_at: null }],
    })
    const [rated, show] = listItemsOf('viewer', lists, [])
    expect(rated?.entry).toMatchObject({ score: 80, status: 'DROPPED', updatedAt: '2026-10-01T00:00:00.000Z' })
    expect(rated?.scoreUpdatedAt).toBeNull()
    expect(rated?.statusUpdatedAt).toBe('2026-10-01T00:00:00.000Z')
    expect(show?.entry).toMatchObject({ status: 'DROPPED', updatedAt: '2026-10-01T00:00:00.000Z' })
    expect(show?.statusUpdatedAt).toBe('2026-10-01T00:00:00.000Z')
  })

  test('starting a rewatch dates the status independently of the last play for seasons and movies', () => {
    const played = '2026-01-03T00:00:00.000Z'
    const reset = '2026-05-09T00:00:00.000Z'
    const lists = listsWith({ watchedMovies: [watchedMovieItem(1, played, reset)] })
    const items = listItemsOf('viewer', lists, [watchedShowItem(1, { 1: [1] }, played, reset)])
    expect(items).toMatchObject([
      { type: 'TV', statusUpdatedAt: reset, entry: { status: 'REWATCHING', updatedAt: played } },
      { type: 'MOVIE', statusUpdatedAt: reset, entry: { status: 'REWATCHING', updatedAt: played } },
    ])
  })

  test('undated plays do not borrow the date of a drop or a watchlist addition', () => {
    const lists = listsWith({
      dropped: [1], droppedItems: droppedPage([1]),
      watchedMovies: [watchedMovieItem(2, '')], watchlistMovies: [movieWatchlistItem(2)],
    })
    const items = listItemsOf('viewer', lists, [watchedShowItem(1, { 1: [1] }, '')])
    expect(items).toMatchObject([
      { statusUpdatedAt: '2026-10-01T00:00:00.000Z', entry: { status: 'DROPPED', progress: 1, updatedAt: null } },
      { entry: { status: 'COMPLETED', progress: 1, updatedAt: null } },
    ])
  })

  test('an aired count alone cannot complete an ongoing season, even if the whole show has that many episodes so far', () => {
    const watched = watchedShowItem(42, { 1: [1, 2, 3] })
    const show = { ...watched.show, aired_episodes: 3 }
    const ongoing = { ...watched, show: { ...show, status: 'returning series' } }
    const finished = { ...watched, show: { ...show, status: 'ended' } }
    expect(listItemsOf('viewer', listsWith(), [ongoing])[0]).toMatchObject({
      episodeCount: null, entry: { status: 'WATCHING', progress: 3, episodeCount: null },
    })
    expect(listItemsOf('viewer', listsWith(), [finished])[0]).toMatchObject({
      episodeCount: 3, entry: { status: 'COMPLETED', progress: 3, episodeCount: 3 },
    })
  })

  test('counts only the run episodes, handles updatedAt and status priorities', () => {
    const body = progress({ 1: { watched: [...Array.from({ length: 28 }, (_, n) => n + 1), 29, 30, 31], aired: 38, at: '2026-01-30T15:00:00.000Z' } })
    const lists = buildLists({ ratingsSeasons: [ratingItem(198225, 1, 8)], ratingsMovies: [], watchlistShows: [], watchlistSeasons: [], watchlistMovies: [], dropped: [], watchedMovies: [] })
    expect(listEntryOf('viewer', SECOND_RUN, body, lists)).toEqual({
      _id: 'trakt:viewer:198225-s1e29-38',
      tracker: 'trakt',
      mediaUri: 'trakt:198225-s1e29-38',
      status: 'WATCHING',
      progress: 3,
      score: 80,
      startedAt: null,
      completedAt: null,
      rewatchCount: null,
      updatedAt: '2026-01-30T15:00:00.000Z',
      url: 'https://app.trakt.tv/shows/frieren-beyond-journey-s-end/seasons/1',
      title: 'Frieren',
      cover: null,
      episodeCount: 10,
    })
  })

  test('maps movies and viewerLists items across shows and movies', () => {
    const lists = buildLists({
      ratingsSeasons: [ratingItem(190742, 1, 8)],
      ratingsMovies: [movieRatingItem(486228, 9)],
      watchlistShows: [watchlistItem(1420)],
      watchlistSeasons: [],
      watchlistMovies: [movieWatchlistItem(777)],
      dropped: [1420],
      droppedItems: droppedPage([1420]),
      watchedMovies: [watchedMovieItem(486228)],
    })
    expect(listEntryOfMovie('viewer', DUNE, lists)).toMatchObject({
      _id: 'trakt:viewer:movie-486228',
      status: 'COMPLETED',
      progress: 1,
      score: 90,
      episodeCount: 1,
      url: 'https://app.trakt.tv/movies/dune-2021',
    })

    const items = listItemsOf('viewer', lists, [watchedShowItem(190742, { 1: [1, 2, 3] })])
    expect(items.find(i => i.entry._id === 'trakt:viewer:s:190742:1')).toMatchObject({
      type: 'TV',
      entry: { status: 'WATCHING', progress: 3, score: 80, mediaUri: 'tmdb:1907420-s1' },
    })
    expect(items.find(i => i.entry._id === 'trakt:viewer:show:1420')).toMatchObject({
      type: 'TV',
      entry: { status: 'DROPPED', mediaUri: 'tmdb:14200-s1' },
    })
    expect(items.find(i => i.entry._id === 'trakt:viewer:movie-486228')).toMatchObject({
      type: 'MOVIE',
      episodeCount: 1,
      entry: { status: 'COMPLETED', progress: 1, score: 90, mediaUri: 'omdb:tt9486228' },
    })
    expect(items.find(i => i.entry._id === 'trakt:viewer:movie-777')).toMatchObject({
      type: 'MOVIE',
      entry: { status: 'PLANNING', progress: 0 },
    })

    const completedItems = listItemsOf('viewer', lists, [{
      plays: 12,
      last_watched_at: '2026-10-01T00:00:00.000Z',
      last_updated_at: '2026-10-01T00:00:00.000Z',
      reset_at: null,
      show: { title: 'Done Show', year: 2024, status: 'ended', aired_episodes: 12, ids: { trakt: 901, slug: 'done-show', tmdb: 9010, imdb: 'tt901' } },
      seasons: [{ number: 1, aired: 12, episodes: Array.from({ length: 12 }, (_, idx) => ({ number: idx + 1, plays: 1 })) }],
    }])
    expect(completedItems.find(i => i.entry._id === 'trakt:viewer:s:901:1')).toMatchObject({
      type: 'TV',
      episodeCount: 12,
      entry: { status: 'COMPLETED', progress: 12, episodeCount: 12 },
    })
  })
})

describe('write and removal planning', () => {
  const RUN: TraktRange = { show: { trakt: 198225, slug: 'frieren', title: 'Frieren' }, season: 1, from: 29, to: 38 }
  const DUNE = { trakt: 486228, slug: 'dune-2021', title: 'Dune' }
  const NOW = '2026-11-23T12:00:00.000Z'

  test('refuses PAUSED, REWATCHING, bad numbers, Watching at 0, Planning above 0, and Dropped movies', () => {
    const empty = listsWith()
    const prog = progress({ 1: { watched: [29], aired: 38 } })
    expect(planShowWrite(RUN, prog, empty, { status: 'PAUSED' }, NOW)).toMatchObject({ error: inEnglish('Trakt has no Paused status') })
    expect(planShowWrite(RUN, prog, empty, { status: 'REWATCHING' }, NOW)).toMatchObject({ error: inEnglish('Trakt rewatching can only be started on Trakt itself') })
    expect(planShowWrite(RUN, prog, empty, { status: 'WATCHING', progress: 0 }, NOW)).toMatchObject({ error: inEnglish('Watch at least one episode to mark as Watching on Trakt') })
    expect(planShowWrite(RUN, prog, empty, { status: 'PLANNING' }, NOW)).toMatchObject({ error: inEnglish('Lower progress to 0 on Trakt before moving it to Planning') })
    expect(planShowWrite(RUN, prog, empty, { progress: 11 }, NOW)).toMatchObject({ error: inEnglish('Trakt lists only 10 episodes in this run') })
    expect(planMovieWrite(DUNE, empty, { status: 'DROPPED' }, NOW)).toMatchObject({ error: inEnglish('Trakt does not support Dropping movies') })
  })

  test('plans adding plays, removing trailing plays, rating, dropped, and Remove preserving history', () => {
    const empty = listsWith()
    expect(planShowWrite(RUN, progress({ 1: { watched: [29], aired: 38 } }), empty, { progress: 3, score: 80 }, NOW)).toEqual({
      steps: [
        { path: '/sync/history', body: { shows: [{ ids: { trakt: 198225 }, seasons: [{ number: 1, episodes: [{ number: 30, watched_at: NOW }, { number: 31, watched_at: NOW }] }] }] } },
        { path: '/sync/ratings', body: { shows: [{ ids: { trakt: 198225 }, seasons: [{ number: 1, rating: 8 }] }] } },
      ],
    })

    expect(planShowWrite(RUN, progress({ 1: { watched: [29, 30, 31], aired: 38 } }), empty, { progress: 1 }, NOW)).toEqual({
      steps: [
        { path: '/sync/history/remove', body: { shows: [{ ids: { trakt: 198225 }, seasons: [{ number: 1, episodes: [{ number: 30 }, { number: 31 }] }] }] } },
      ],
    })

    const listed = buildLists({
      ratingsSeasons: [ratingItem(198225, 1, 9)],
      ratingsMovies: [movieRatingItem(486228, 8)],
      watchlistShows: [],
      watchlistSeasons: [watchlistItem(198225, 1)],
      watchlistMovies: [movieWatchlistItem(486228)],
      dropped: [198225],
      watchedMovies: [],
    })
    expect(planShowRemove(RUN, listed)).toEqual([
      { path: '/users/hidden/dropped/remove', body: { shows: [{ ids: { trakt: 198225 } }] } },
      { path: '/sync/watchlist/remove', body: { shows: [{ ids: { trakt: 198225 }, seasons: [{ number: 1 }] }] } },
      { path: '/sync/ratings/remove', body: { shows: [{ ids: { trakt: 198225 }, seasons: [{ number: 1 }] }] } },
    ])
    expect(planMovieRemove(DUNE, listed)).toEqual([
      { path: '/sync/watchlist/remove', body: { movies: [{ ids: { trakt: 486228 } }] } },
      { path: '/sync/ratings/remove', body: { movies: [{ ids: { trakt: 486228 } }] } },
    ])

    const dualWatchlist = buildLists({
      ratingsSeasons: [],
      ratingsMovies: [],
      watchlistShows: [watchlistItem(198225)],
      watchlistSeasons: [watchlistItem(198225, 1)],
      watchlistMovies: [],
      dropped: [],
      watchedMovies: [],
    })
    expect(planShowWrite(RUN, progress({ 1: { watched: [], aired: 38 } }), dualWatchlist, { status: 'COMPLETED' }, NOW)).toEqual({
      steps: [
        { path: '/sync/watchlist/remove', body: { shows: [{ ids: { trakt: 198225 }, seasons: [{ number: 1 }] }] } },
        { path: '/sync/history', body: { shows: [{ ids: { trakt: 198225 }, seasons: [{ number: 1, episodes: Array.from({ length: 10 }, (_, idx) => ({ number: 29 + idx, watched_at: NOW })) }] }] } },
      ],
    })
    expect(planShowRemove(RUN, dualWatchlist)).toEqual([
      { path: '/sync/watchlist/remove', body: { shows: [{ ids: { trakt: 198225 }, seasons: [{ number: 1 }] }] } },
      { path: '/sync/watchlist/remove', body: { shows: [{ ids: { trakt: 198225 } }] } },
    ])
  })
})
