import './components/dom'

import { act } from 'preact/test-utils'
import { expect, test, vi } from 'vite-plus/test'

import { setCalendarFilter } from '../../src/router/calendar/filter'
import { ACCOUNT_SETTINGS_KEY } from '../../src/settings-store'

const calls = vi.hoisted(() => ({
  trackerCheck: vi.fn(async () => {}),
  trackerFocused: vi.fn(async () => {}),
  checkSettings: vi.fn(async () => {}),
}))
vi.mock('../../src/worker', () => calls)
vi.mock('../../src/settings-account', () => calls)
vi.mock('../../src/urql', () => ({ default: {} }))
vi.mock('lucide-react', () => ({ ListVideo: () => null }))
vi.mock('../../src/router/home/card-row', () => ({ default: () => null }))
vi.mock('urql', async importOriginal => {
  const { Provider } = await importOriginal<typeof import('urql')>()
  const nextAiringEpisode = { episodeNumber: 3, airingAt: new Date(Date.now() + 60_000).toISOString() }
  const season = ['Listed', 'Other'].map((title, id) => ({ uri: `anilist:${id + 1}`, titles: [{ title }], covers: [], nextAiringEpisode }))
  const rows = [
    { uri: 'anilist:1', summary: { status: 'PLANNING' }, nextAiringEpisode },
    { uri: 'anilist:3', summary: { status: 'WATCHING', title: 'Ongoing' }, mediaStatus: 'RELEASING' },
  ]
  const replies = {
    CalendarSeason: { mediaPage: { nodes: season, settled: true } },
    ViewerLists: { viewerLists: { lists: [], rows } },
    NewEpisodesReleases: { media: { nextAiringEpisode, settled: true } },
  }
  return { Provider, useSubscription: ({ query }) => [{ data: replies[query.definitions[0].name.value] }] }
})

test('Home uses Stub’s list and kept filter, including works outside the season, and resumes with the current filter', async () => {
  const values = new Map([[ACCOUNT_SETTINGS_KEY, JSON.stringify({ 'stub.calendar.filter': 'WATCHING' })]])
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
  })
  const visible = (show: boolean) => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: show ? 'visible' : 'hidden' })
    document.dispatchEvent(new Event('visibilitychange'))
  }
  const titles = () => [...document.querySelectorAll('main .card .title')].map(title => title.textContent)
  try {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    vi.stubGlobal('addEventListener', vi.fn())
    await act(async () => { await import('../../src/widget-calendar') })
    expect(calls.trackerCheck).toHaveBeenCalledOnce()
    expect(calls.checkSettings).toHaveBeenCalledOnce()
    expect(titles()).toEqual(['Ongoing'])
    expect(document.querySelectorAll('.mine')).toHaveLength(1)
    act(() => setCalendarFilter('PLANNING'))
    expect(titles()).toEqual(['Listed'])
    act(() => visible(false))
    expect(document.querySelector('.days')).toBeNull()
    act(() => setCalendarFilter('ALL'))
    act(() => visible(true))
    expect(calls.trackerFocused).toHaveBeenCalledOnce()
    expect(titles()).toEqual(['Listed', 'Ongoing', 'Other'])
    expect(document.querySelectorAll('.mine')).toHaveLength(2)
    expect(document.querySelector('a')).toBeNull()
  } finally {
    act(() => visible(false))
    vi.useRealTimers()
    vi.unstubAllGlobals()
  }
})
