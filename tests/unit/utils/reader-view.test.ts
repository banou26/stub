// How stub's reader is drawn, kept as the viewer's other view choices are: the chapter's own width until another is picked.
import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'

import { READER_WIDTH_KEY, readReaderWidth, setReaderWidth, watchReaderWidth } from '../../../src/utils/reader-view'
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
