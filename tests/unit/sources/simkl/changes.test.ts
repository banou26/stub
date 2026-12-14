import type { ListEntryInput } from '../../../../src/generated/schema/types.generated'
import type { SimklTitle } from '../../../../src/sources/simkl/identity'
import type { SimklRow } from '../../../../src/sources/simkl/list-api'
import type { SimklPlan } from '../../../../src/sources/simkl/changes'

import { describe, expect, test } from 'vite-plus/test'

import { planSimklChange, simklMatches } from '../../../../src/sources/simkl/changes'

const anime: SimklTitle = { type: 'anime', id: '40002' }
const watching: SimklRow = { ...anime, status: 'WATCHING', progress: 3, lastEpisode: 3, episodeCount: 33, score: 70 }
const movie: SimklTitle = { type: 'movies', id: '60002' }
const watched: SimklRow = { ...movie, status: 'COMPLETED', progress: 1, episodeCount: 1, score: null }
const show: SimklTitle = { type: 'tv', id: '10002' }

const plan = (title: SimklTitle, before: SimklRow | null, input: ListEntryInput | 'remove'): SimklPlan => {
  const result = planSimklChange(title, before, input)
  if (result.kind !== 'plan') throw new Error(result.reason)
  return result
}

describe('Simkl list edits', () => {
  test('adds before progress and stars, then verifies the named fields on the requested title', () => {
    const added = plan(anime, null, { status: 'WATCHING', progress: 3, score: 75 })
    expect(added.changes).toEqual([
      { kind: 'status', status: 'WATCHING' }, { kind: 'progress', progress: 3 }, { kind: 'rating', stars: 7 },
    ])
    expect(simklMatches(added, watching)).toBe(true)
    for (const change of [
      { id: '40003' }, { type: 'tv' as const }, { status: 'PAUSED' as const }, { progress: 2, lastEpisode: 2 },
      { lastEpisode: 4 }, { score: null }, { score: 80 },
    ]) expect(simklMatches(added, { ...watching, ...change })).toBe(false)
    expect(simklMatches(added, null)).toBe(false)
    expect(simklMatches(added, undefined)).toBe(false)
  })

  test('the status and score are independent edits and repeated saves do nothing', () => {
    for (const status of ['PAUSED', 'DROPPED', 'PLANNING', 'COMPLETED'] as const) {
      expect(plan(anime, watching, { status }).changes).toEqual([{ kind: 'status', status }])
    }
    expect(plan(anime, watching, { progress: 3, status: 'WATCHING', score: 79 }).changes).toEqual([])
    expect(plan(anime, watching, {}).changes).toEqual([])
    expect(planSimklChange(anime, null, { score: 40 })).toEqual({ kind: 'refused', reason: 'status' })
    expect(plan(anime, null, { status: 'PLANNING', score: null, progress: 0 }).changes).toEqual([{ kind: 'status', status: 'PLANNING' }])
  })

  test.each([
    [null, 0], [0, 0], [1, 1], [9, 1], [19, 1], [89, 8], [100, 10],
  ] as const)('converts %s onto the 10-star scale and checks it after saving', (score, stars) => {
    const edit = plan(anime, watching, { score })
    expect(edit.changes).toEqual([{ kind: 'rating', stars }])
    expect(simklMatches(edit, watching)).toBe(false)
    expect(simklMatches(edit, { ...watching, score: stars ? stars * 10 : null })).toBe(true)
  })

  test('one step back preserves earlier episodes and a larger drop never clears the list', () => {
    const previous = plan(anime, watching, { progress: 2 })
    expect(previous.changes).toEqual([{ kind: 'previous' }])
    expect(simklMatches(previous, { ...watching, progress: 2, lastEpisode: 2 })).toBe(true)
    expect(simklMatches(previous, { ...watching, progress: 2, lastEpisode: 3 })).toBe(false)
    const one = { ...watching, progress: 1, lastEpisode: 1 }
    expect(plan(anime, one, { progress: null }).changes).toEqual([{ kind: 'previous' }])
    for (const progress of [1, 0, null]) {
      expect(planSimklChange(anime, watching, { progress, score: 80 })).toEqual({ kind: 'refused', reason: 'lower' })
    }
  })

  test('a non-contiguous or unknown history cannot be overwritten as a prefix', () => {
    for (const row of [
      { ...watching, lastEpisode: 8 }, { ...watching, lastEpisode: null }, { ...watching, progress: null },
    ]) {
      for (const progress of [2, 4]) {
        expect(planSimklChange(anime, row, { progress })).toEqual({ kind: 'refused', reason: 'history' })
      }
      expect(plan(anime, row, { score: 20 }).changes).toEqual([{ kind: 'rating', stars: 2 }])
    }
    expect(plan(anime, watching, { progress: 6 }).changes).toEqual([{ kind: 'progress', progress: 6 }])
    expect(plan(anime, watching, { progress: 6, status: 'PAUSED' }).changes).toEqual([
      { kind: 'progress', progress: 6 }, { kind: 'status', status: 'PAUSED' },
    ])
  })

  test('an unchanged count in a sync never requires filling skipped episodes to verify a rating', () => {
    const skipped = { ...watching, lastEpisode: 8 }
    const edit = plan(anime, skipped, { progress: 3, score: 90 })
    expect(edit.changes).toEqual([{ kind: 'rating', stars: 9 }])
    expect(simklMatches(edit, { ...skipped, score: 90 })).toBe(true)
    expect(simklMatches(edit, { ...skipped, score: 90, progress: 4 })).toBe(false)
  })

  test('a TV total is never a season episode number', () => {
    const row = { ...watching, ...show }
    expect(planSimklChange(show, row, { progress: 4 })).toEqual({ kind: 'refused', reason: 'tv-progress' })
    expect(planSimklChange(show, row, { progress: 2 })).toEqual({ kind: 'refused', reason: 'tv-progress' })
    expect(planSimklChange(show, null, { status: 'WATCHING', progress: 2 })).toEqual({ kind: 'refused', reason: 'tv-progress' })
    expect(plan(show, row, { progress: 3, status: 'DROPPED' }).changes).toEqual([{ kind: 'status', status: 'DROPPED' }])
  })

  test('rejects internally inconsistent titles and counts before issuing any operation', () => {
    for (const target of [{ ...show, film: true }, { ...anime, id: '0' }, { ...anime, id: '4.2' }, { ...anime, id: '9007199254740992' }]) {
      expect(planSimklChange(target, null, { status: 'COMPLETED' })).toEqual({ kind: 'refused', reason: 'unreadable' })
    }
    const raise = plan(anime, watching, { progress: 4 })
    for (const episodeCount of [-2, 0, 2.5, 2]) {
      const invalid = { ...watching, episodeCount }
      expect(planSimklChange(anime, invalid, 'remove')).toEqual({ kind: 'refused', reason: 'unreadable' })
      expect(simklMatches(raise, { ...invalid, progress: 4, lastEpisode: 4 })).toBe(false)
    }
  })

  test('a completed anime adds before marking its episodes, with its final status last', () => {
    const add = plan(anime, null, { progress: 12, status: 'COMPLETED' })
    expect(add.changes).toEqual([
      { kind: 'status', status: 'WATCHING' }, { kind: 'progress', progress: 12 }, { kind: 'status', status: 'COMPLETED' },
    ])
    expect(simklMatches(add, { ...watching, status: 'COMPLETED', progress: 12, lastEpisode: 12, episodeCount: 12 })).toBe(true)
  })

  test('viewing and unviewing a film use only the film statuses, even for an anime movie', () => {
    const done = plan(movie, null, { progress: 1 })
    expect(done.changes).toEqual([{ kind: 'status', status: 'COMPLETED' }])
    expect(simklMatches(done, watched)).toBe(true)
    expect(plan(movie, watched, { progress: 0 }).changes).toEqual([{ kind: 'status', status: 'PLANNING' }])
    expect(plan(movie, watched, { status: 'DROPPED' }).changes).toEqual([{ kind: 'status', status: 'DROPPED' }])
    const film = { ...anime, film: true }
    expect(plan(film, null, { status: 'COMPLETED', progress: 1 }).changes).toEqual(done.changes)
    expect(plan(anime, { ...watched, ...film }, { progress: null }).changes).toEqual([{ kind: 'status', status: 'PLANNING' }])
    for (const input of [
      { progress: 2 }, { status: 'PAUSED' }, { status: 'WATCHING' },
      { status: 'PLANNING', progress: 1 }, { status: 'COMPLETED', progress: 0 },
    ] as const) expect(planSimklChange(movie, watched, input).kind).toBe('refused')
  })

  test('removal only succeeds when absence is explicit, and never sends rating or history resets', () => {
    const remove = plan(anime, watching, 'remove')
    expect(remove.changes).toEqual([{ kind: 'remove' }])
    expect(simklMatches(remove, null)).toBe(true)
    expect(simklMatches(remove, undefined)).toBe(false)
    expect(simklMatches(remove, watching)).toBe(false)
    expect(plan(anime, null, 'remove').changes).toEqual([])
  })

  test('refuses the entire edit on invalid input, mismatched identity or unsupported prior state', () => {
    for (const input of [
      { status: 'REWATCHING' }, { status: null }, { score: -1 }, { score: 101 }, { score: 1.2 },
      { progress: -1 }, { progress: 1.5 }, { progress: 34 }, { progress: Number.NaN }, { progressVolumes: 0 },
      { startedAt: null }, { completedAt: { year: 2026 } }, { rewatchCount: 1 },
      { status: 'PLANNING', progress: 3 }, { status: 'COMPLETED', progress: 20 },
    ] as const) expect(planSimklChange(anime, watching, { score: 50, ...input }).kind).toBe('refused')
    for (const prior of [
      undefined, { ...watching, id: '123' }, { ...watching, type: 'tv' as const },
      { ...watching, score: 777 }, { ...watching, status: 'REWATCHING' as const },
    ]) expect(planSimklChange(anime, prior, 'remove')).toEqual({ kind: 'refused', reason: 'unreadable' })
  })
})
