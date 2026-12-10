// How a book's chapter rows are drawn, kept as the viewer's other view choices are: compact until normal is picked.
import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'

import { CHAPTER_VIEW_KEY, readChapterView, setChapterView, watchChapterView } from '../../../src/utils/chapter-view'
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

test('compact until normal is picked, kept across reads, and compact again removes the key', () => {
  expect(readChapterView()).toBe('compact')
  stored.set(CHAPTER_VIEW_KEY, 'unexpected')
  expect(readChapterView()).toBe('compact')

  setChapterView('normal')
  expect(readChapterView()).toBe('normal')
  expect(stored.get(CHAPTER_VIEW_KEY)).toBe('normal')

  setChapterView('compact')
  expect(readChapterView()).toBe('compact')
  expect(stored.has(CHAPTER_VIEW_KEY)).toBe(false)
})

test('tells its watchers, and follows the account as the other view choices do', () => {
  const listener = vi.fn()
  const stop = watchChapterView(listener)
  setChapterView('normal')
  setChapterView('compact')
  expect(listener).toHaveBeenCalledTimes(2)
  stop()
  expect(SETTINGS_KEYS).toContain(CHAPTER_VIEW_KEY)
})

test('storage that throws reads as compact, and a write to it throws nothing', () => {
  const blocked = () => { throw new Error('blocked') }
  vi.stubGlobal('localStorage', { getItem: blocked, setItem: blocked, removeItem: blocked })
  expect(readChapterView()).toBe('compact')
  expect(() => setChapterView('normal')).not.toThrow()
})
