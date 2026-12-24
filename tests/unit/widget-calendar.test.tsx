import './components/dom'

import { act } from 'preact/test-utils'
import { expect, test, vi } from 'vite-plus/test'

import { savePreferences } from '../../src/widget-calendar/preferences'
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
vi.mock('lucide-react', () => ({ ListVideo: () => null, SlidersHorizontal: () => null, X: () => null, List: () => null, CalendarDays: () => null, Grid3x3: () => null, ChevronLeft: () => null, ChevronRight: () => null }))
vi.mock('../../src/worker/browser-fetch', () => ({
  browserFetch: async () => Response.json({ data: { Page: { pageInfo: { hasNextPage: false }, airingSchedules: [] } } }),
}))
vi.mock('../../src/router/home/card-row', () => {
  throw new Error('The calendar widget must load list data without importing Home cards')
})
vi.mock('urql', async importOriginal => {
  const { Provider } = await importOriginal<typeof import('urql')>()
  const nextAiringEpisode = { episodeNumber: 3, airingAt: new Date(Date.now() + 60_000).toISOString() }
  const season = ['Listed', 'Other'].map((title, id) => ({ uri: `anilist:${id + 1}`, titles: [{ title }], covers: [], nextAiringEpisode }))
  const rows = [
    { uri: 'anilist:1', summary: { status: 'PLANNING' }, nextAiringEpisode },
    { uri: 'anilist:3', summary: { status: 'WATCHING', title: 'Ongoing' }, mediaStatus: 'RELEASING' },
  ]
  const book = { uri: 'anilist:4', type: 'MANGA', countryOfOrigin: 'JP', summary: { title: 'Listed manga', status: 'PLANNING' } }
  const replies = {
    WidgetListedReleases: { media: {
      ...book, _id: book.uri, settled: true, titles: [], covers: [], categories: ['MANGA'],
      episodes: [{
        uri: 'chapter:5', unit: 'CHAPTER', unitNumber: 5, handles: [{
          relation: 'SAME_AS', node: { origin: 'webtoon', url: 'https://example.test/5', language: 'en', releaseDate: '2026-12-17', titles: [] },
        }],
      }],
    } },
    CalendarSeason: { mediaPage: { nodes: season, settled: true } },
    ViewerLists: { viewerLists: { lists: [], rows } },
    NewEpisodesReleases: { media: { nextAiringEpisode, settled: true } },
  }
  return {
    Provider,
    useSubscription: ({ query, variables, pause }) => pause ? [{}] : [{ data: variables?.medium === 'BOOK'
      ? { viewerLists: { lists: [], rows: [book] } } : replies[query.definitions[0].name.value] }],
  }
})

test('Home uses Stub’s list and kept filter, including works outside the season, and resumes with the current filter', async () => {
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] })
  vi.setSystemTime(new Date(2026, 11, 17, 12))
  const values = new Map([[ACCOUNT_SETTINGS_KEY, JSON.stringify({ 'stub.calendar.filter': 'WATCHING' })]])
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
  })
  const visible = (show: boolean) => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: show ? 'visible' : 'hidden' })
    document.dispatchEvent(new Event('visibilitychange'))
  }
  const titles = () => [...document.querySelectorAll('main .item .title')].map(title => title.textContent)
  try {
    vi.stubGlobal('location', new URL('https://stub.test/'))
    vi.stubGlobal('addEventListener', vi.fn())
    await act(async () => { await import('../../src/widget-calendar') })
    expect(calls.trackerCheck).toHaveBeenCalledOnce()
    expect(calls.checkSettings).toHaveBeenCalledOnce()
    expect(titles()).toEqual(['Ongoing'])
    expect(document.querySelectorAll('.mine')).toHaveLength(1)
    act(() => setCalendarFilter('PLANNING'))
    expect(titles()).toEqual(['Listed'])
    act(() => visible(false))
    expect(document.querySelector('main .calendar'), 'nothing drawn while the tab is hidden').toBeNull()
    act(() => setCalendarFilter('ALL'))
    act(() => visible(true))
    expect(calls.trackerFocused).toHaveBeenCalledOnce()
    expect(titles()).toEqual(['Listed', 'Ongoing', 'Other'])
    expect(document.querySelectorAll('.mine')).toHaveLength(2)
    expect(document.querySelector('a')).toBeNull()
    act(() => savePreferences({ categories: ['ANIME'], statuses: ['WATCHING', 'PLANNING'], range: 'days', layout: 'rows' }))
    expect(titles()).toEqual(['Listed', 'Ongoing'])
    act(() => setCalendarFilter('PLANNING'))
    act(() => visible(false))
    act(() => visible(true))
    expect(titles()).toEqual(['Listed', 'Ongoing'])
    act(() => savePreferences({ categories: ['ANIME'], statuses: ['PAUSED'], range: 'days', layout: 'rows' }))
    expect(titles()).toEqual([])
    act(() => savePreferences({ categories: ['MANGA'], statuses: ['PLANNING'], range: 'days', layout: 'rows' }))
    expect(titles()).toEqual(['Listed manga'])
    expect(document.querySelector('.item .meta')?.textContent).toBe('Chapter 5')
    expect(document.querySelector('.item .when')?.textContent, 'a chapter with only a date says its day and no time').toBe('Today')
    act(() => savePreferences())
    expect(titles()).toEqual(['Listed'])
  } finally {
    act(() => visible(false))
    vi.useRealTimers()
    vi.unstubAllGlobals()
  }
})
