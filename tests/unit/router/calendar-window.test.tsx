// FIRST: ../components/dom installs the document @emotion/react reads at module scope.
import { mount, unmount } from '../components/dom'

import type { Filter } from '../../../src/router/calendar/model'
import type { ReadOptions } from '../../../src/router/calendar/schedule'

import { afterEach, expect, test, vi } from 'vite-plus/test'
import { render } from 'preact'
import { act } from 'preact/test-utils'

import { memoryStorage } from '../party/fake-room'
import { showAdultTitles } from '../../../src/utils/adult-titles'
import { addDays } from '../../../src/router/calendar/model'

const fake = vi.hoisted(() => ({
  disabled: false,
  changed: () => {},
  rows: [] as unknown[],
  season: [] as unknown[],
  quarters: new Map<string, unknown[]>(),
  fetch: vi.fn<typeof fetch>(),
  /** Each season's subscription asked again, by its `seasonYear-season`. */
  asked: [] as string[],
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
      return [{ data: { mediaPage: { settled: true, nodes: fake.quarters.get(`${seasonYear}-${season}`) ?? fake.season } } }, () => fake.asked.push(`${seasonYear}-${season}`)]
    }
    if (name === 'ViewerLists') return [{ data: { viewerLists: { lists: [], rows: fake.rows } } }]
    throw new Error(`unexpected query ${name}`)
  },
}))
vi.mock('../../../src/router/home/listed-store', () => ({
  useListedStore: () => { throw new Error('a calendar window must never ask for individual titles') },
}))

const { useAirings, useCalendarWindow } = await import('../../../src/router/calendar/releases')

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
  fake.asked = []
  vi.unstubAllGlobals()
})

test('the catalogue switch updates a public calendar without requesting the schedule again', async () => {
  vi.stubGlobal('localStorage', memoryStorage())
  const start = new Date(2026, 1, 23).getTime()
  fake.fetch.mockResolvedValueOnce(answer(start))
  fake.season = [
    { uri: 'anilist:10', covers: [], titles: [{ title: 'Marked' }], isAdult: true },
    { uri: 'anilist:20', covers: [], titles: [{ title: 'Other' }] },
  ]
  show(start, 7, 'ALL')
  await flush()
  expect(titles()).toEqual(['Other'])
  act(() => showAdultTitles.set(true))
  expect(titles()).toEqual(['Marked', 'Other'])
  expect(fake.fetch).toHaveBeenCalledTimes(1)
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

test('again asks AniList only for what did not answer: the schedule where its read stopped short, the season where it named nothing or none aired', async () => {
  let airings: ReturnType<typeof useAirings>
  const Airings = ({ start }: { start: number }) => {
    airings = useAirings(start, addDays(start, 7))
    return null
  }
  const start = new Date(2026, 3, 13).getTime()
  fake.season = [{ uri: 'anilist:10', covers: [], titles: [{ title: 'Answered' }] }]
  fake.fetch.mockResolvedValueOnce(new Response(null, { status: 503 })).mockResolvedValueOnce(answer(start))
  host = mount(<Airings start={start}/>)
  await flush()
  expect(airings!).toMatchObject({ settled: true, incomplete: true })
  act(() => airings.again())
  await flush()
  expect(fake.fetch, 'the schedule, read again').toHaveBeenCalledTimes(2)
  expect(airings!).toMatchObject({ settled: true, incomplete: false })
  expect(fake.asked, 'the season answered').toEqual([])
  act(() => airings.again())
  await flush()
  expect(fake.fetch, 'a whole schedule is not read again').toHaveBeenCalledTimes(2)
  act(() => airings.again(true))
  expect(fake.asked, 'the season named none of the works aired').toEqual(['2026-SPRING'])
})

test('the timer\'s reads at retryAt are marked automatic, and the reads of a range shown or a Retry pressed are not', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
  const tick = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })
  try {
    const marks: (boolean | undefined)[] = []
    const read = vi.fn(async (_start: number, _end: number, _signal: AbortSignal, options?: ReadOptions) => {
      marks.push(options?.automatic)
      return { entries: [], incomplete: true, retryAt: Date.now() + 60_000 }
    })
    let airings: ReturnType<typeof useAirings>
    const Airings = ({ start }: { start: number }) => {
      airings = useAirings(start, addDays(start, 7), true, read)
      return null
    }
    const start = new Date(2026, 3, 13).getTime()
    host = mount(<Airings start={start}/>)
    await tick(0)
    expect(marks, 'the range shown').toEqual([false])
    await tick(60_000)
    expect(marks, 'read on at retryAt').toEqual([false, true])
    act(() => airings.again())
    await tick(0)
    expect(marks, 'Retry').toEqual([false, true, false])
    await tick(60_000)
    act(() => render(<Airings start={addDays(start, 7)}/>, host!))
    await tick(0)
    expect(marks, 'read on, then the next week shown').toEqual([false, true, false, true, false])
  } finally {
    vi.useRealTimers()
  }
})

test('the timer reads on within an hour, even where a retryAt is further ahead by the time it is set, as after a clock set back', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
  const tick = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })
  try {
    const marks: (boolean | undefined)[] = []
    const read = vi.fn(async (_start: number, _end: number, _signal: AbortSignal, options?: ReadOptions) => {
      marks.push(options?.automatic)
      return { entries: [], incomplete: true, retryAt: Date.now() + 2 * 86_400_000 }
    })
    const Airings = ({ start }: { start: number }) => {
      useAirings(start, addDays(start, 7), true, read)
      return null
    }
    host = mount(<Airings start={new Date(2026, 3, 13).getTime()}/>)
    await tick(0)
    await tick(3_600_000 - 1)
    expect(marks, 'not yet').toEqual([false])
    await tick(1)
    expect(marks, 'read on at the hour').toEqual([false, true])
  } finally {
    vi.useRealTimers()
  }
})

test('on the site\'s page, a month with an unreadable row read right after another reads on by itself to its last page, and still says releases may be missing', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
  // the reader's monotonic clock runs with the fake one, past the minute of the requests the tests before made
  const monotonic = vi.spyOn(performance, 'now').mockImplementation(() => Date.now())
  vi.setSystemTime(Date.now() + 120_000)
  const tick = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })
  try {
    const first = new Date(2025, 8, 29).getTime()
    const second = new Date(2025, 9, 27).getTime()
    fake.season = Array.from({ length: 13 }, (_, index) => ({ uri: `anilist:${index + 1}`, covers: [], titles: [{ title: `Page ${index + 1}` }] }))
    const asked: { from: number, page: number }[] = []
    fake.fetch.mockImplementation(async (_url, init) => {
      const { page, start } = JSON.parse(init!.body as string).variables as { page: number, start: number }
      const from = (start + 1) * 1_000
      asked.push({ from, page })
      const episode = from === second && page === 2 ? 0 : 1
      return Response.json({ data: { Page: { pageInfo: { hasNextPage: page < 13 }, airingSchedules: [{ mediaId: page, episode, airingAt: from / 1_000 + page * 3_600 }] } } })
    })
    const pages = (from: number) => asked.filter(each => each.from === from).map(each => each.page)
    const thirteen = Array.from({ length: 13 }, (_, index) => index + 1)
    show(first, 42, 'ALL')
    await tick(0)
    expect([result.incomplete, pages(first)], 'the first month, whole').toEqual([false, thirteen])
    show(second, 42, 'ALL')
    await tick(0)
    expect([result.incomplete, pages(second)], 'cut at the 20th request of the minute').toEqual([true, thirteen.slice(0, 7)])
    await tick(60_000)
    await tick(0)
    expect(pages(second), 'read on with no press, each page once').toEqual(thirteen)
    expect(result).toMatchObject({ settled: true, incomplete: true })
    expect(titles(), 'every release but the unreadable one').toEqual(thirteen.filter(number => number !== 2).map(number => `Page ${number}`))
  } finally {
    vi.useRealTimers()
    monotonic.mockRestore()
  }
})

test('on the site\'s page, a week AniList failed on with a 503 reads on by itself a minute later, from the page that failed', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
  // the reader's monotonic clock runs with the fake one, past the minute of the requests the tests before made
  const monotonic = vi.spyOn(performance, 'now').mockImplementation(() => Date.now())
  vi.setSystemTime(Date.now() + 600_000)
  const tick = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })
  try {
    const start = new Date(2026, 5, 1).getTime()
    const airing = (mediaId: number, at: number) => ({ mediaId, episode: 1, airingAt: at / 1_000 })
    fake.season = [10, 20].map(id => ({ uri: `anilist:${id}`, covers: [], titles: [{ title: `On page ${id / 10}` }] }))
    fake.fetch
      .mockResolvedValueOnce(Response.json({ data: { Page: { pageInfo: { hasNextPage: true }, airingSchedules: [airing(10, start)] } } }))
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockResolvedValueOnce(Response.json({ data: { Page: { pageInfo: { hasNextPage: false }, airingSchedules: [airing(20, start + 60_000)] } } }))
    show(start, 7, 'ALL')
    await tick(0)
    expect(result).toMatchObject({ settled: true, incomplete: true })
    expect(titles()).toEqual(['On page 1'])
    await tick(59_000)
    expect(fake.fetch, 'nothing asked within the minute').toHaveBeenCalledTimes(2)
    await tick(1_000)
    await tick(0)
    expect(result).toMatchObject({ settled: true, incomplete: false })
    expect(titles()).toEqual(['On page 1', 'On page 2'])
    expect(fake.fetch.mock.calls.map(([, init]) => JSON.parse(init!.body as string).variables.page)).toEqual([1, 2, 2])
  } finally {
    vi.useRealTimers()
    monotonic.mockRestore()
  }
})

// last in this file: the refusal it fakes pauses the module's one schedule reader
test('a range AniList refused in part reads on by itself once AniList\'s wait is over, from the refused page', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
  const monotonic = vi.spyOn(performance, 'now').mockImplementation(() => Date.now())
  vi.setSystemTime(Date.now() + 86_400_000)
  const tick = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })
  try {
    const start = new Date(2026, 6, 6).getTime()
    const airing = (mediaId: number, at: number) => ({ mediaId, episode: 1, airingAt: at / 1_000 })
    fake.season = [10, 20].map(id => ({ uri: `anilist:${id}`, covers: [], titles: [{ title: `On page ${id / 10}` }] }))
    fake.fetch
      .mockResolvedValueOnce(Response.json({ data: { Page: { pageInfo: { hasNextPage: true }, airingSchedules: [airing(10, start)] } } }))
      .mockResolvedValueOnce(new Response(null, { status: 429, headers: { 'retry-after': '60' } }))
      .mockResolvedValueOnce(Response.json({ data: { Page: { pageInfo: { hasNextPage: false }, airingSchedules: [airing(20, start + 60_000)] } } }))
    show(start, 7, 'ALL')
    await tick(0)
    expect(result).toMatchObject({ settled: true, incomplete: true })
    expect(titles()).toEqual(['On page 1'])
    await tick(59_000)
    expect(fake.fetch, 'nothing asked while AniList asks to wait').toHaveBeenCalledTimes(2)
    await tick(1_000)
    // the read starts as the wait ends, and its answer lands on the next turn
    await tick(0)
    expect(result).toMatchObject({ settled: true, incomplete: false })
    expect(titles()).toEqual(['On page 1', 'On page 2'])
    expect(fake.fetch.mock.calls.map(([, init]) => JSON.parse(init!.body as string).variables.page)).toEqual([1, 2, 2])
  } finally {
    vi.useRealTimers()
    monotonic.mockRestore()
  }
})
