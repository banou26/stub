// FIRST: ../components/dom installs the document @emotion/react reads at module scope.
import { mount, unmount } from '../components/dom'

import type { Filter } from '../../../src/router/calendar/model'

import { afterEach, expect, test, vi } from 'vite-plus/test'
import { render } from 'preact'
import { act } from 'preact/test-utils'

import { addDays } from '../../../src/router/calendar/model'

const fake = vi.hoisted(() => ({
  disabled: false,
  changed: () => {},
  rows: [] as unknown[],
  season: [] as unknown[],
  quarters: new Map<string, unknown[]>(),
  fetch: vi.fn<typeof fetch>(),
}))

vi.mock('../../../src/worker/browser-fetch', () => ({ browserFetch: fake.fetch }))
vi.mock('../../../src/sources/disabled-sources', () => ({
  readDisabledSources: () => fake.disabled ? ['anilist'] : [],
  watchDisabledSources: (notify: () => void) => {
    fake.changed = notify
    return () => { fake.changed = () => {} }
  },
}))
vi.mock('urql', () => ({
  useSubscription: ({ query, variables, pause }: {
    query: { definitions: { name: { value: string } }[] }, variables?: { input: { season: string, seasonYear: number } }, pause?: boolean
  }) => {
    if (pause) return [{}]
    const name = query.definitions[0]!.name.value
    if (name === 'CalendarSeason') {
      const { season, seasonYear } = variables!.input
      return [{ data: { mediaPage: { settled: true, nodes: fake.quarters.get(`${seasonYear}-${season}`) ?? fake.season } } }]
    }
    if (name === 'ViewerLists') return [{ data: { viewerLists: { lists: [], rows: fake.rows } } }]
    throw new Error(`unexpected query ${name}`)
  },
}))
vi.mock('../../../src/router/home/new-episodes-row', () => ({
  useListedStore: () => { throw new Error('a calendar window must never ask for individual titles') },
}))

const { useCalendarWindow } = await import('../../../src/router/calendar/releases')

let result: ReturnType<typeof useCalendarWindow>
const Read = (props: { start: number, end: number, filter: Filter }) => {
  result = useCalendarWindow(props)
  return null
}

let host: HTMLElement | undefined
const show = (start: number, count: number, filter: Filter) => {
  const view = <Read start={start} end={addDays(start, count)} filter={filter}/>
  if (host) act(() => render(view, host!))
  else host = mount(view)
}
const flush = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })
const titles = () => result.days.flatMap(day => day.releases.map(release => release.title))
const answer = (at: number) => Response.json({ data: { Page: { pageInfo: { hasNextPage: false }, airingSchedules: [
  { mediaId: 10, episode: 3, airingAt: at / 1_000 },
  { mediaId: 20, media: { idMal: 77 }, episode: 7, airingAt: at / 1_000 + 60 },
  { mediaId: 30, episode: 8, airingAt: at / 1_000 + 120 },
] } } })

afterEach(() => {
  if (host) unmount(host)
  host = undefined
  fake.disabled = false
  fake.fetch.mockReset()
  fake.rows = []
  fake.season = []
  fake.quarters.clear()
})

test('a month has every day while loading, and changing a list filter never reads the schedule again', async () => {
  const start = new Date(2026, 1, 23).getTime()
  fake.fetch.mockResolvedValueOnce(answer(start))
  fake.season = [{ uri: 'anilist:10', covers: [], titles: [{ title: 'This season' }] }]
  fake.rows = [{ uri: 'mal:77', summary: { title: 'Other season', status: 'PLANNING' } }]
  show(start, 42, 'ALL')
  expect(result.settled).toBe(false)
  expect(result.days).toHaveLength(42)
  await flush()
  expect(result).toMatchObject({ listed: true, incomplete: false, settled: true })
  expect(titles()).toEqual(['This season', 'Other season'])
  show(start, 42, 'PLANNING')
  expect(titles()).toEqual(['Other season'])
  show(start, 42, 'WATCHING')
  expect(titles()).toEqual([])
  fake.rows = []
  show(start, 42, 'LISTED')
  expect(titles()).toEqual(['This season'])
  expect(fake.fetch).toHaveBeenCalledTimes(1)
})

test('when AniList is off the calendar asks nothing, keeps list dates, and stops a read on a settings change', async () => {
  const start = new Date(2026, 5, 8).getTime()
  const pending = Promise.withResolvers<Response>()
  fake.fetch.mockReturnValueOnce(pending.promise)
  fake.disabled = true
  fake.rows = [{ uri: 'anilist:10', summary: { title: 'From my list' }, nextAiringEpisode: { episodeNumber: 4, airingAt: new Date(start).toISOString() } }]
  show(start, 7, 'ALL')
  expect(result).toMatchObject({ settled: true, incomplete: true })
  expect(fake.fetch).not.toHaveBeenCalled()
  expect(titles()).toEqual(['From my list'])
  fake.disabled = false
  act(() => fake.changed())
  const signal = fake.fetch.mock.calls[0]![1]!.signal!
  expect(signal.aborted).toBe(false)
  fake.disabled = true
  act(() => fake.changed())
  expect(signal.aborted).toBe(true)
  pending.resolve(answer(start))
  await flush()
  expect(titles()).toEqual(['From my list'])
})

test('moving to another week aborts the previous read, and a failure keeps the new week’s known dates', async () => {
  const start = new Date(2026, 11, 14).getTime()
  const pending = Promise.withResolvers<Response>()
  fake.fetch.mockReturnValueOnce(pending.promise).mockRejectedValueOnce(new Error('offline'))
  const next = addDays(start, 7)
  fake.season = [{ uri: 'anilist:10', covers: [], titles: [{ title: 'Known date' }], nextAiringEpisode: { episodeNumber: 4, airingAt: new Date(next).toISOString() } }]
  show(start, 7, 'ALL')
  expect(result.settled).toBe(false)
  show(next, 7, 'ALL')
  expect(fake.fetch.mock.calls[0]![1]!.signal!.aborted).toBe(true)
  await flush()
  expect(result).toMatchObject({ settled: true, incomplete: true })
  pending.resolve(answer(start))
  await flush()
  expect(result).toMatchObject({ settled: true, incomplete: true })
  expect(titles()).toEqual(['Known date'])
  expect(result.days[0]?.day).toBe(next)
})

test('a date range crossing New Year joins both seasons and shows each title once', async () => {
  const start = new Date(2024, 11, 30).getTime()
  const winter = addDays(start, 3)
  const series = (uri: string, title: string, day: number) => ({
    uri, covers: [], titles: [{ title }], nextAiringEpisode: { episodeNumber: 1, airingAt: new Date(day).toISOString() },
  })
  const first = series('anilist:310', 'December', start)
  const second = series('anilist:311', 'January', winter)
  fake.quarters.set('2024-FALL', [first])
  fake.quarters.set('2025-WINTER', [first, second])
  fake.fetch.mockResolvedValueOnce(answer(start))
  show(start, 7, 'ALL')
  await flush()
  expect(titles()).toEqual(['December', 'January'])
  expect(result.days[3]?.releases[0]?.title).toBe('January')
})
