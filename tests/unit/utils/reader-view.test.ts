// How stub's reader is drawn, kept as the viewer's other view choices are: the chapter's own width until another is picked,
// and the bars until the sidebar is.
import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'

import { READER_AMBIENT_KEY, readReaderAmbient, setReaderAmbient, watchReaderAmbient, READER_DISPLAY_KEY, READER_MODE_KEY, READER_WIDTH_KEY, readReaderDisplay, readReaderMode, readReaderWidth, setReaderDisplay, setReaderMode, setReaderWidth, watchReaderDisplay, watchReaderMode, watchReaderWidth } from '../../../src/utils/reader-view'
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

test('scroll by default, remember each page method and remove the choice on returning to scroll', () => {
  const changed = vi.fn()
  const stop = watchReaderMode(changed)
  expect(readReaderMode()).toBe('scroll')
  for (const mode of ['gaps', 'overlap', 'image'] as const) {
    setReaderMode(mode)
    expect(readReaderMode()).toBe(mode)
    expect(stored.get(READER_MODE_KEY)).toBe(mode)
  }
  setReaderMode('scroll')
  expect(changed).toHaveBeenCalledTimes(4)
  expect(stored.has(READER_MODE_KEY)).toBe(false)
  expect(SETTINGS_KEYS).toContain(READER_MODE_KEY)
  stop()
  stored.set(READER_MODE_KEY, 'other')
  expect(readReaderMode()).toBe('scroll')
  const blocked = () => { throw new Error('blocked') }
  vi.stubGlobal('localStorage', { getItem: blocked, setItem: blocked, removeItem: blocked })
  expect(readReaderMode()).toBe('scroll')
  expect(() => setReaderMode('gaps')).not.toThrow()
})

test('the chapter\'s own width until another is picked, kept across reads, and the chapter\'s width again removes the key', () => {
  expect(readReaderWidth()).toBe('chapter')
  setReaderWidth('narrow')
  expect([readReaderWidth(), stored.get(READER_WIDTH_KEY)]).toEqual(['narrow', 'narrow'])
  setReaderWidth('full')
  expect([readReaderWidth(), stored.get(READER_WIDTH_KEY)]).toEqual(['full', 'full'])
  setReaderWidth('chapter')
  expect(readReaderWidth()).toBe('chapter')
  expect(stored.has(READER_WIDTH_KEY)).toBe(false)
})

test('a width this version does not know, which a later one may keep, reads as the chapter\'s own', () => {
  stored.set(READER_WIDTH_KEY, 'wide')
  expect(readReaderWidth()).toBe('chapter')
  stored.set(READER_WIDTH_KEY, 'narrow')
  expect(readReaderWidth(), 'the control').toBe('narrow')
})

test('tells its watchers, and follows the account as the other view choices do', () => {
  const listener = vi.fn()
  const stop = watchReaderWidth(listener)
  setReaderWidth('narrow')
  setReaderWidth('chapter')
  expect(listener).toHaveBeenCalledTimes(2)
  stop()
  expect(SETTINGS_KEYS).toContain(READER_WIDTH_KEY)
})

test('storage that throws reads as the chapter\'s width, and a write to it throws nothing', () => {
  const blocked = () => { throw new Error('blocked') }
  vi.stubGlobal('localStorage', { getItem: blocked, setItem: blocked, removeItem: blocked })
  expect(readReaderWidth()).toBe('chapter')
  expect(() => setReaderWidth('full')).not.toThrow()
})

test('the bars until the sidebar is picked, kept across reads, and the bars again remove the key; anything else reads as the bars', () => {
  expect(readReaderDisplay()).toBe('bars')
  setReaderDisplay('sidebar')
  expect([readReaderDisplay(), stored.get(READER_DISPLAY_KEY)]).toEqual(['sidebar', 'sidebar'])
  setReaderDisplay('bars')
  expect(readReaderDisplay()).toBe('bars')
  expect(stored.has(READER_DISPLAY_KEY)).toBe(false)
  stored.set(READER_DISPLAY_KEY, 'rail')
  expect(readReaderDisplay()).toBe('bars')
})

test('where the controls are drawn tells its watchers and follows the account; storage that throws reads as the bars', () => {
  const listener = vi.fn()
  const stop = watchReaderDisplay(listener)
  setReaderDisplay('sidebar')
  setReaderDisplay('bars')
  expect(listener).toHaveBeenCalledTimes(2)
  stop()
  expect(SETTINGS_KEYS).toContain(READER_DISPLAY_KEY)
  const blocked = () => { throw new Error('blocked') }
  vi.stubGlobal('localStorage', { getItem: blocked, setItem: blocked, removeItem: blocked })
  expect(readReaderDisplay()).toBe('bars')
  expect(() => setReaderDisplay('sidebar')).not.toThrow()
})

test('ambient light starts on and remembers an explicit choice even when a different device has no margins', () => {
  const changed = vi.fn()
  const stop = watchReaderAmbient(changed)
  expect(readReaderAmbient()).toBe(true)
  expect(stored.has(READER_AMBIENT_KEY)).toBe(false)
  setReaderAmbient(false)
  expect([readReaderAmbient(), stored.get(READER_AMBIENT_KEY)]).toEqual([false, 'off'])
  setReaderAmbient(true)
  expect([readReaderAmbient(), stored.get(READER_AMBIENT_KEY)]).toEqual([true, 'on'])
  expect(changed).toHaveBeenCalledTimes(2)
  stop()
  expect(SETTINGS_KEYS).toContain(READER_AMBIENT_KEY)
  stored.set(READER_AMBIENT_KEY, 'other')
  expect(readReaderAmbient()).toBe(true)
  const blocked = () => { throw new Error('blocked') }
  vi.stubGlobal('localStorage', { getItem: blocked, setItem: blocked })
  expect(readReaderAmbient()).toBe(true)
  expect(() => setReaderAmbient(false)).not.toThrow()
})
