// APP-1444 (a release calendar page): what the calendar shows, kept as the viewer's other view choices are: everything
// until a filter is picked.
import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'

import { CALENDAR_FILTER_KEY, readCalendarFilter, setCalendarFilter, watchCalendarFilter } from '../../../src/router/calendar/filter'
import { SETTINGS_KEYS } from '../../../src/settings-sync'

const stored = new Map<string, string>()
beforeEach(() => {
  stored.clear()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => { stored.set(key, value) },
    removeItem: (key: string) => { stored.delete(key) },
  })
})
afterEach(() => { vi.unstubAllGlobals() })

test('everything until a filter is picked, each kept across reads, and everything again removes the key', () => {
  expect(readCalendarFilter()).toBe('ALL')
  stored.set(CALENDAR_FILTER_KEY, 'COMPLETED')
  expect(readCalendarFilter(), 'one this version does not know').toBe('ALL')

  for (const filter of ['LISTED', 'WATCHING', 'PLANNING'] as const) {
    setCalendarFilter(filter)
    expect(readCalendarFilter()).toBe(filter)
    expect(stored.get(CALENDAR_FILTER_KEY)).toBe(filter)
  }

  setCalendarFilter('ALL')
  expect(readCalendarFilter()).toBe('ALL')
  expect(stored.has(CALENDAR_FILTER_KEY)).toBe(false)
})

test('tells its watchers, and follows the account as the other view choices do', () => {
  const listener = vi.fn()
  const stop = watchCalendarFilter(listener)
  setCalendarFilter('WATCHING')
  setCalendarFilter('ALL')
  expect(listener).toHaveBeenCalledTimes(2)
  stop()
  expect(SETTINGS_KEYS).toContain(CALENDAR_FILTER_KEY)
})

test('storage that throws reads as everything, and a write to it throws nothing', () => {
  const blocked = () => { throw new Error('blocked') }
  vi.stubGlobal('localStorage', { getItem: blocked, setItem: blocked, removeItem: blocked })
  expect(readCalendarFilter()).toBe('ALL')
  expect(() => setCalendarFilter('PLANNING')).not.toThrow()
})
