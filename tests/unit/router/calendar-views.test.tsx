// Install the test document before Emotion reads it.
import { mount, unmount, withIntl } from '../components/dom'

import type { Release } from '../../../src/router/calendar/model'

import { render } from 'preact'
import { act } from 'preact/test-utils'
import { afterEach, expect, test, vi } from 'vite-plus/test'

import { daysFrom, spanStart } from '../../../src/router/calendar/model'

const state = vi.hoisted(() => ({
  now: new Date(2026, 11, 16, 18).getTime(),
  search: '',
  scheduled: vi.fn(),
  rolling: vi.fn(),
  incomplete: false,
  settled: true,
}))
const episodes = Array.from({ length: 4 }, (_, index): Release => ({
  at: new Date(2026, 11, 16, 17 + index).getTime(), episode: index + 1, listed: false,
  title: 'December show', uri: 'anilist:1', cover: 'https://cover.test/one',
}))

vi.mock('lucide-react', () => ({ ChevronLeft: () => null, ChevronRight: () => null, ListVideo: () => null }))
vi.mock('../../../src/utils/use-now', () => ({ useNow: () => state.now }))
vi.mock('../../../src/router/calendar/filter', () => ({
  readCalendarFilter: () => 'WATCHING',
  watchCalendarFilter: () => () => {},
}))
vi.mock('wouter', () => ({
  useLocation: () => ['/calendar', (url: string, { replace }: { replace: boolean }) => {
    expect(replace).toBe(true)
    state.search = new URL(url, 'https://stub.test').search
  }],
  useSearch: () => state.search,
  Link: 'a',
}))
vi.mock('../../../src/router/calendar/releases', () => ({
  useCalendar: ({ offset, filter }: { offset: number, filter: string }) => {
    state.rolling(offset, filter)
    return { now: state.now, listed: true, settled: true, steps: { previous: offset > 0, today: offset > 0, next: true }, days: daysFrom(spanStart(state.now, offset), []) }
  },
  useCalendarWindow: ({ start, end, filter }: { start: number, end: number, filter: string }) => {
    state.scheduled(start, end, filter)
    return { now: state.now, listed: true, settled: state.settled, incomplete: state.incomplete, days: daysFrom(start, episodes, end) }
  },
}))

const { default: Calendar } = await import('../../../src/router/calendar')
let host: HTMLElement
const show = () => {
  const view = withIntl(<Calendar/>)
  if (host?.isConnected) act(() => render(view, host))
  else host = mount(view)
}
afterEach(() => {
  if (host) unmount(host)
  state.search = ''
  state.incomplete = false
  state.settled = true
  vi.clearAllMocks()
  vi.unstubAllGlobals()
})

const press = (selector: string) => {
  act(() => host.querySelector<HTMLButtonElement>(selector)!.click())
  show()
}

test('old week links use only the rolling data, and a view change keeps the day and the saved filter', () => {
  state.search = '?week=1'
  show()
  expect(state.rolling).toHaveBeenCalledWith(1, 'WATCHING')
  expect(state.scheduled).not.toHaveBeenCalled()
  expect(host.querySelector('.views [aria-pressed="true"]')?.textContent).toBe('7 days')
  state.rolling.mockClear()
  press('.views button:nth-child(2)')
  expect(state.search).toBe('?view=week&date=2026-12-23')
  expect(state.rolling).not.toHaveBeenCalled()
  expect(state.scheduled).toHaveBeenCalledWith(new Date(2026, 11, 21).getTime(), new Date(2026, 11, 28).getTime(), 'WATCHING')
  expect(host.querySelector('.week .day')?.getAttribute('data-day')).toBe('2026-12-21')
  press('.steps [aria-label="Previous week"]')
  expect(state.search).toBe('?view=week')
  expect(host.querySelectorAll('.today .aired')).toHaveLength(2)
  expect(host.querySelector('.today .now + a .episode')?.textContent).toBe('Episode 3')
  press('.views button:last-child')
  expect(state.search).toBe('?view=month')
  expect(host.querySelectorAll('.month .cell')).toHaveLength(35)
  expect(host.querySelectorAll('.month .today .thumb')).toHaveLength(3)
  expect(host.querySelector('.month .today .count')?.textContent).toBe('+1')
  expect(host.querySelectorAll('.agenda a.card')).toHaveLength(4)
  press('.month [data-day="2026-12-19"]')
  expect(state.search).toBe('?view=month&date=2026-12-19')
  expect(host.querySelector('.agenda .none')?.textContent).toBe('No releases')
  press('.steps [aria-label="Next month"]')
  expect(state.search).toBe('?view=month&date=2027-01-01')
  press('.steps [aria-label="Previous month"]')
  expect(state.search).toBe('?view=month')
  state.scheduled.mockClear()
  press('.views button:first-child')
  expect(state.search).toBe('')
  expect(state.scheduled).not.toHaveBeenCalled()
})

test('an incomplete or pending schedule never presents an empty date as known', () => {
  state.search = '?view=month&date=2026-12-24'
  state.settled = false
  show()
  expect(host.querySelector('.month')?.getAttribute('aria-busy')).toBe('true')
  expect(host.querySelector('.none, .incomplete')).toBeNull()
  state.settled = true
  state.incomplete = true
  show()
  expect(host.querySelector('[role="status"]')?.textContent).toBe('Some releases may be missing.')
  expect(host.querySelector('.none')).toBeNull()
  expect(host.querySelector('.cell[aria-pressed="true"]')?.getAttribute('aria-label')).not.toContain('0 episodes')
  press('.views button:nth-child(2)')
  expect(host.querySelector('.none')).toBeNull()
})

test('arrow keys move one date or week and reverse horizontally in RTL, across month boundaries', () => {
  state.search = '?view=month&date=2026-12-31'
  show()
  const move = (key: string, direction: string) => {
    vi.stubGlobal('getComputedStyle', () => ({ direction }))
    // Linkedom binds a bubbling listener to the target. Dispatch on the grid that owns the key handler.
    const grid = host.querySelector('.month')!
    act(() => { grid.dispatchEvent(Object.assign(new Event('keydown', { cancelable: true }), { key })) })
    show()
    const stops = [...host.querySelectorAll('.cell')].filter(cell => cell.getAttribute('tabIndex') === '0')
    expect(stops).toHaveLength(1)
    expect(stops[0]?.getAttribute('aria-pressed')).toBe('true')
    return stops[0]?.getAttribute('data-day')
  }
  expect(move('ArrowRight', 'ltr')).toBe('2027-01-01')
  expect(move('ArrowRight', 'rtl')).toBe('2026-12-31')
  expect(move('ArrowDown', 'rtl')).toBe('2027-01-07')
  expect(move('ArrowUp', 'ltr')).toBe('2026-12-31')
})
