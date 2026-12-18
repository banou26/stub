import { afterEach, expect, test, vi } from 'vite-plus/test'

import { dateOf } from '../../src/router/calendar/model'
import { SETTINGS_KEYS } from '../../src/settings-sync'
import { readPreferences, validCustom, WIDGET_CALENDAR_KEY, windowOf } from '../../src/widget-calendar/preferences'

const zone = process.env.TZ
afterEach(() => {
  vi.unstubAllGlobals()
  if (zone === undefined) delete process.env.TZ
  else process.env.TZ = zone
})

test('the rolling range, week and month follow the local calendar across a clock change and New Year', () => {
  process.env.TZ = 'America/Los_Angeles'
  const now = new Date(2026, 2, 8, 12).getTime()
  const days = (value: Parameters<typeof windowOf>[0], at = now) => {
    const { start, end } = windowOf(value, at)
    return [dateOf(start), dateOf(end), (end - start) / 3_600_000]
  }
  expect(days('today')).toEqual(['2026-03-08', '2026-03-09', 23])
  expect(days('days')).toEqual(['2026-03-08', '2026-03-15', 167])
  expect(days('week')).toEqual(['2026-03-02', '2026-03-09', 167])
  expect(days('month', new Date(2026, 11, 30).getTime())).toEqual(['2026-12-01', '2027-01-01', 744])
  expect(days({ from: '2026-10-31', to: '2026-11-01' })).toEqual(['2026-10-31', '2026-11-02', 49])
})

test('custom dates include both ends, refuse bad dates and fit in six local weeks', () => {
  const from = '2026-02-01'
  expect(validCustom({ from, to: from })).toBe(true)
  expect(validCustom({ from, to: '2026-03-14' })).toBe(true)
  for (const to of ['', '2026-01-31', '2026-02-30', '2026-03-15', '2039-01-01']) expect(validCustom({ from, to })).toBe(false)
})

test('the widget has a separate synced preference, validates older settings and stays bounded on corrupted data', () => {
  expect(SETTINGS_KEYS).toContain(WIDGET_CALENDAR_KEY)
  let text = ''
  vi.stubGlobal('localStorage', { getItem: (key: string) => key === WIDGET_CALENDAR_KEY ? text : null })
  const saved = { statuses: ['PLANNING', 'WATCHING', 'UNKNOWN'], categories: ['MANGA', 'MANGA'], range: 'month', layout: 'calendar' }
  text = JSON.stringify(saved)
  expect(readPreferences()).toEqual({ ...saved, statuses: ['WATCHING', 'PLANNING'], categories: ['MANGA'] })
  for (text of ['{', 'null', JSON.stringify({ ...saved, statuses: [] }), JSON.stringify({ ...saved, range: { from: '2026-01-02', to: '2037-09-15' } })]) {
    expect(readPreferences()).toEqual({ statuses: ['ALL'], categories: ['ANIME'], layout: 'rows', range: 'days' })
  }
})

test('Month is kept as saved, and a view a newer build saved draws Rows and keeps every other choice', () => {
  let text = ''
  vi.stubGlobal('localStorage', { getItem: (key: string) => key === WIDGET_CALENDAR_KEY ? text : null })
  const saved = { statuses: ['WATCHING'], categories: ['ANIME'], range: 'days', layout: 'month' }
  text = JSON.stringify(saved)
  expect(readPreferences()).toEqual(saved)
  for (const layout of ['agenda', 3, null, undefined]) {
    text = JSON.stringify({ ...saved, layout })
    expect(readPreferences(), String(layout)).toEqual({ ...saved, layout: 'rows' })
  }
})
