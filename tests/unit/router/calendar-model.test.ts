// APP-1444 (a release calendar page): the releases stub knows of, the days they fall on in the viewer's own zone, the
// filter and the steps. Node reads `process.env.TZ` again on each Date operation, so each zone is pinned per test, as
// tests/unit/utils/release-date.test.ts does: run in Tokyo alone, a clock change is never met.
import { afterEach, describe, expect, test } from 'vite-plus/test'

import type { Filter, ListedWork, Release, SeasonWork } from '../../../src/router/calendar/model'

import { addDays, dateOf, dayOf, daysFrom, FILTERS, releasesOf, shows, SPAN, spanStart, stepsOf, weekOf, weekSearch } from '../../../src/router/calendar/model'

const TZ = process.env.TZ
const inZone = <T>(zone: string, read: () => T): T => {
  process.env.TZ = zone
  try { return read() } finally { process.env.TZ = TZ }
}
afterEach(() => { if (TZ === undefined) delete process.env.TZ; else process.env.TZ = TZ })

const airing = (episodeNumber: number, at: string) => ({ episodeNumber, airingAt: new Date(at).toISOString() })
const work = (uri: string, title: string, next?: ReturnType<typeof airing>): SeasonWork => ({ uri, titles: [{ title }], covers: [{ url: `https://cover.test/${title}.webp` }], nextAiringEpisode: next ?? null })
const row = (uri: string, title: string, status: string | null, next?: ReturnType<typeof airing>): ListedWork => ({ uri, nextAiringEpisode: next ?? null, summary: { status, title, cover: null } })
const release = (title: string, at: number, listed = false, status?: string): Release => ({ uri: `anilist:${title}`, title, episode: 1, at, listed, ...status ? { status } : {} })

describe('the days', () => {
  test('a span is seven calendar days from today, a day long each whatever its hours: Paris leaves summer time on 25 October 2026', () => {
    inZone('Europe/Paris', () => {
      // Thursday 22 October 2026, 18:00 in Paris, summer time (UTC+2)
      const now = Date.UTC(2026, 9, 22, 16)
      const days = daysFrom(spanStart(now, 0), [])
      expect(days.map(({ day }) => dateOf(day))).toEqual(['2026-10-22', '2026-10-23', '2026-10-24', '2026-10-25', '2026-10-26', '2026-10-27', '2026-10-28'])
      expect(days.map(({ day }) => new Date(day).getHours()), 'each day starts at midnight, after the change too').toEqual([0, 0, 0, 0, 0, 0, 0])
      expect(addDays(days[3]!.day, 1) - days[3]!.day, 'the day of the change is 25 hours long').toBe(25 * 3_600_000)
      // 23:30 on Sunday 25 October in Paris, winter time (UTC+1): 24 hours after its midnight would call it Monday's
      const late = Date.UTC(2026, 9, 25, 22, 30)
      expect(daysFrom(spanStart(now, 0), [release('Late', late)]).map(({ releases }) => releases.length)).toEqual([0, 0, 0, 1, 0, 0, 0])
    })
  })

  test('Los Angeles springs forward on 14 March 2027, a day of 23 hours, and keeps its days', () => {
    inZone('America/Los_Angeles', () => {
      const now = Date.UTC(2027, 2, 12, 20)
      const days = daysFrom(spanStart(now, 0), [release('Early', Date.UTC(2027, 2, 15, 7, 30))])
      expect(days.map(({ day }) => dateOf(day))).toEqual(['2027-03-12', '2027-03-13', '2027-03-14', '2027-03-15', '2027-03-16', '2027-03-17', '2027-03-18'])
      expect(addDays(days[2]!.day, 1) - days[2]!.day).toBe(23 * 3_600_000)
      // 00:30 on Monday 15 March in Los Angeles, daylight time (UTC-7)
      expect(days.map(({ releases }) => releases.length)).toEqual([0, 0, 0, 1, 0, 0, 0])
    })
  })

  test('a span runs over the new year, and a step on starts the week after', () => {
    inZone('Europe/Paris', () => {
      const now = Date.UTC(2026, 11, 30, 17)
      expect(daysFrom(spanStart(now, 0), []).map(({ day }) => dateOf(day))).toEqual(['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03', '2027-01-04', '2027-01-05'])
      expect(dateOf(spanStart(now, 1))).toBe('2027-01-06')
      expect(dateOf(spanStart(now, -1)), 'and back').toBe('2026-12-23')
    })
  })

  test('a release at 23:59 is on its day and one at 00:00 on the next, in the viewer\'s zone, not in UTC', () => {
    for (const [zone, offset] of [['Asia/Tokyo', 9], ['America/Los_Angeles', -8], ['Europe/Paris', 1]] as const) {
      inZone(zone, () => {
        // 23:59 on 17 December 2026 and 00:00 on 18 December, local
        const before = Date.UTC(2026, 11, 17, 23 - offset, 59)
        const after = Date.UTC(2026, 11, 18, 0 - offset, 0)
        const days = daysFrom(dayOf(Date.UTC(2026, 11, 16, 12 - offset)), [release('Before', before), release('After', after)])
        expect(days.map(({ releases }) => releases.map(({ title }) => title)), zone).toEqual([[], ['Before'], ['After'], [], [], [], []])
        expect(dayOf(after), zone).toBe(after)
      })
    }
  })

  test('a span is seven days, and dayOf names the first instant of the day holding a time', () => {
    inZone('Asia/Tokyo', () => {
      expect(SPAN).toBe(7)
      expect(dateOf(dayOf(Date.UTC(2026, 11, 16, 15)))).toBe('2026-12-17')
    })
  })
})

describe('the releases', () => {
  const at = '2026-12-17T14:30:00.000Z'

  test('a release retains its alternative titles and keeps the original link name', () => {
    const titles = [{ title: 'Frieren', language: 'en' }, { title: '葬送のフリーレン', language: 'jp' }]
    const [item] = releasesOf([{ ...work('anilist:1', 'Frieren', airing(12, at)), titles }], [])
    expect(item).toMatchObject({ title: 'Frieren', titles })
  })

  test('a work in the season and on the lists is one release, matched on an id the two share, with its list status', () => {
    // an AniList list row names the same next episode the season does
    const releases = releasesOf(
      [work('ag:(anilist:1,mal:11)', 'Frieren', airing(12, at))],
      [row('mal:11', 'Frieren on the list', 'REWATCHING', airing(12, at))],
    )
    expect(releases).toEqual([{ uri: 'ag:(anilist:1,mal:11)', title: 'Frieren', cover: 'https://cover.test/Frieren.webp', episode: 12, at: Date.parse(at), listed: true, status: 'REWATCHING' }])
  })

  test('a work of the season whose listing names no next episode takes the one its list row names', () => {
    const releases = releasesOf(
      [work('ag:(anilist:1,mal:11)', 'Frieren')],
      [row('anilist:1', 'Frieren on the list', 'WATCHING', airing(13, at))],
    )
    expect(releases).toEqual([{ uri: 'ag:(anilist:1,mal:11)', title: 'Frieren', cover: 'https://cover.test/Frieren.webp', episode: 13, at: Date.parse(at), listed: true, status: 'WATCHING' }])
  })

  test('a long run of an earlier season the viewer watches shows from the list\'s own schedule, or from stub\'s data where the list names none', () => {
    const releases = releasesOf(
      [work('anilist:1', 'This season', airing(3, at))],
      [
        row('anilist:21', 'One Piece', 'WATCHING', airing(1160, '2026-12-20T00:30:00.000Z')),
        row('mal:235', 'Detective Conan', 'WATCHING'),
        row('mal:999', 'Not airing', 'COMPLETED'),
      ],
      { 'mal:235': { nextAiringEpisode: airing(1190, '2026-12-19T09:00:00.000Z') } },
    )
    expect(releases.map(({ title, episode, listed, status }) => [title, episode, listed, status])).toEqual([
      ['This season', 3, false, undefined],
      ['Detective Conan', 1190, true, 'WATCHING'],
      ['One Piece', 1160, true, 'WATCHING'],
    ])
  })

  test('a work with no next episode has no release, nor one with a time that does not read', () => {
    expect(releasesOf(
      [work('anilist:1', 'Finished'), { ...work('anilist:2', 'Broken'), nextAiringEpisode: { episodeNumber: 2, airingAt: 'soon' } }],
      [row('anilist:3', 'Done', 'COMPLETED')],
    )).toEqual([])
  })

  test('soonest first, and two at once by title', () => {
    const releases = releasesOf([work('anilist:2', 'B', airing(1, at)), work('anilist:1', 'A', airing(1, at)), work('anilist:3', 'C', airing(1, '2026-12-17T10:00:00.000Z'))], [])
    expect(releases.map(({ title }) => title)).toEqual(['C', 'A', 'B'])
  })

  test('a listed work keeps its cover and title from the list when the season gives none', () => {
    const [only] = releasesOf([], [{ uri: 'mal:5', nextAiringEpisode: airing(4, at), summary: { status: 'PLANNING', title: 'Planned', cover: 'https://cover.test/planned.webp' } }])
    expect(only).toEqual({ uri: 'mal:5', title: 'Planned', cover: 'https://cover.test/planned.webp', episode: 4, at: Date.parse(at), listed: true, status: 'PLANNING' })
  })
})

describe('the filter', () => {
  const releases = [
    release('Everyone\'s', 1),
    release('Watching', 2, true, 'WATCHING'),
    release('Rewatching', 3, true, 'REWATCHING'),
    release('Planning', 4, true, 'PLANNING'),
    release('Paused', 5, true, 'PAUSED'),
    release('No status', 6, true),
  ]
  const shown = (filter: Filter) => releases.filter(release => shows(filter, release)).map(({ title }) => title)

  test('Everything by default, the lists whatever the status, Watching with Rewatching, and Planning', () => {
    expect(FILTERS[0]).toBe('ALL')
    expect(shown('ALL')).toEqual(['Everyone\'s', 'Watching', 'Rewatching', 'Planning', 'Paused', 'No status'])
    expect(shown('LISTED')).toEqual(['Watching', 'Rewatching', 'Planning', 'Paused', 'No status'])
    expect(shown('WATCHING')).toEqual(['Watching', 'Rewatching'])
    expect(shown('PLANNING')).toEqual(['Planning'])
  })
})

describe('the steps', () => {
  test('back only after a step on, Today only away from today, and on only while a release lies past the span', () => {
    inZone('Europe/Paris', () => {
      const now = Date.UTC(2026, 11, 16, 17)
      const inSpan = release('This week', Date.UTC(2026, 11, 22, 22, 59))
      const next = release('Next week', Date.UTC(2026, 11, 22, 23))
      expect(stepsOf(now, 0, [inSpan])).toEqual({ previous: false, today: false, next: false })
      expect(stepsOf(now, 0, [inSpan, next]), 'midnight after the seventh day is past the span').toEqual({ previous: false, today: false, next: true })
      expect(stepsOf(now, 1, [inSpan, next])).toEqual({ previous: true, today: true, next: false })
      expect(stepsOf(now, 0, []), 'nothing known').toEqual({ previous: false, today: false, next: false })
    })
  })

  test('on stays on while the releases are not all known, so a listing still out never reads as nothing to come', () => {
    inZone('Europe/Paris', () => {
      const now = Date.UTC(2026, 11, 16, 17)
      expect(stepsOf(now, 0, [], false)).toEqual({ previous: false, today: false, next: true })
      expect(stepsOf(now, 1, [], false), 'nor does back lead to what aired').toEqual({ previous: true, today: true, next: true })
      expect(stepsOf(now, 0, [], true), 'known to be nothing').toEqual({ previous: false, today: false, next: false })
    })
  })
})

// the week a step shows is the calendar's address, so a preview opened from it closes back to that week, after a reload too
describe('the week in the address', () => {
  test('?week= names how many steps on from today the calendar shows: today\'s for none, or for one no step reaches', () => {
    expect(weekOf('')).toBe(0)
    expect(weekOf('week=2')).toBe(2)
    expect(weekOf('?trace=1&week=12')).toBe(12)
    for (const search of ['week=0', 'week=-1', 'week=1.5', 'week=', 'week=two', 'week=1e9', 'week=0x10', 'week=1000']) expect(weekOf(search), search).toBe(0)
  })

  test('a step writes its week beside what else the address holds, and today\'s writes none', () => {
    expect(weekSearch('', 1)).toBe('?week=1')
    expect(weekSearch('week=1', 2)).toBe('?week=2')
    expect(weekSearch('trace=1&week=2', 3)).toBe('?trace=1&week=3')
    expect(weekSearch('trace=1&week=2', 0)).toBe('?trace=1')
    expect(weekSearch('week=2', 0)).toBe('')
  })
})

describe('a week or month with the public schedule', () => {
  test('a listed work in the season keeps each episode once at the latest time, including two on the same day', () => {
    const start = Date.parse('2026-12-14T15:00:00Z')
    const first = { mediaId: 1, idMal: 11, episode: 11, at: start }
    const later = { ...first, episode: 12, at: start + 3_600_000 }
    const known = releasesOf(
      [work('anilist:1', 'A', airing(12, '2026-12-15T15:00:00Z'))],
      [row('mal:11', 'A, listed', 'REWATCHING')],
      {},
      [later, first, later, { ...first, mediaId: 3, idMal: 33 }],
    )
    expect(known.map(item => [item.title, item.episode, item.at, shows('WATCHING', item)])).toEqual([
      ['A', 11, first.at, true], ['A', 12, later.at, true],
    ])
  })

  test('an earlier season appears for a planned title with no next date, and a separate list time still fills a gap', () => {
    const at = Date.parse('2026-12-14T15:00:00Z')
    const known = releasesOf([], [
      row('mal:22', 'Another season', 'PLANNING'),
      row('anilist:7', 'Undated by the schedule', 'WATCHING', airing(17, '2026-12-15T15:00:00Z')),
    ], {}, [{ mediaId: 2, idMal: 22, episode: 13, at }])
    expect(known.map(item => [item.title, item.episode, shows('PLANNING', item)])).toEqual([
      ['Another season', 13, true], ['Undated by the schedule', 17, false],
    ])
  })

  test('one airing of a long run known by two list ids is one entry', () => {
    const at = Date.parse('2026-12-14T15:00:00Z')
    const known = releasesOf([], [row('mal:22', 'Title', 'WATCHING'), row('anilist:2', 'Title', 'WATCHING')], {},
      [{ mediaId: 2, idMal: 22, episode: 13, at }])
    expect(known).toHaveLength(1)
  })

  test('a 42-day grid preserves empty days and crosses a clock change at local midnight', () => {
    inZone('Europe/Paris', () => {
      const start = new Date(2026, 1, 23).getTime()
      const end = new Date(2026, 3, 6).getTime()
      const days = daysFrom(start, [release('First', start), release('Last', end - 1), release('Out', end)], end)
      expect(days).toHaveLength(42)
      expect(days.flatMap(day => day.releases.map(item => item.title))).toEqual(['First', 'Last'])
      expect(days.every(day => new Date(day.day).getHours() === 0)).toBe(true)
      expect(dateOf(days.at(-1)!.day)).toBe('2026-04-05')
    })
  })
})
