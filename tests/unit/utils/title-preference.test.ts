import { afterEach, expect, test, vi } from 'vite-plus/test'

import { ACCOUNT_SETTINGS_KEY } from '../../../src/settings-store'
import { TITLE_LANGUAGE_KEY, preferredTitle, readTitlePreference, setTitlePreference } from '../../../src/utils/title-preference'
import { memoryStorage } from '../party/fake-room'

const french = { language: 'fr', title: 'Le mystère des pingouins' }
const english = { language: 'en', title: 'Penguin Highway' }
const romaji = { language: 'jp-en', title: 'Pengin Haiuei' }
const native = { language: 'ja', title: 'ペンギン・ハイウェイ' }

afterEach(() => vi.unstubAllGlobals())

test('a missing preference falls back to the automatic title, preserving the source order and later matches', () => {
  const titles = Object.freeze([french, english, { language: 'en', title: 'Alternate' }, native])
  expect(preferredTitle(titles, '')).toBe(french)
  expect(preferredTitle(titles, 'jp-en')).toBe(french)
  expect(preferredTitle(titles, 'en')).toBe(english)
  expect(preferredTitle(titles, 'jp')).toBe(native)
  expect(preferredTitle(titles, 'jp-en', [romaji])).toBe(romaji)
  expect(preferredTitle([french, { language: 'en', title: '  ' }], 'en')).toBe(french)
  expect(preferredTitle([], 'en')).toBeUndefined()
  expect(preferredTitle(undefined, 'jp', [english])).toBe(english)
  expect(preferredTitle([english, { language: 'jp', title: '나 혼자만 레벨업' }], 'jp')?.title).toBe('나 혼자만 레벨업')
})

test('a saved preference follows the current account and unknown values leave Automatic selected', () => {
  const storage = memoryStorage()
  vi.stubGlobal('localStorage', storage)
  storage.setItem(TITLE_LANGUAGE_KEY, 'jp-en')
  expect(readTitlePreference()).toBe('jp-en')
  storage.setItem(ACCOUNT_SETTINGS_KEY, JSON.stringify({ [TITLE_LANGUAGE_KEY]: 'jp' }))
  expect(readTitlePreference()).toBe('jp')
  setTitlePreference('')
  expect(readTitlePreference()).toBe('')
  storage.removeItem(ACCOUNT_SETTINGS_KEY)
  expect(readTitlePreference()).toBe('jp-en')
  storage.setItem(TITLE_LANGUAGE_KEY, 'unexpected')
  expect(readTitlePreference()).toBe('')
})
