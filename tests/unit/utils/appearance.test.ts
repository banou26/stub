import { afterEach, expect, test, vi } from 'vite-plus/test'

import {
  colorsOf, decodeTheme, lightPalette, palettes, parsePalette, readSize, saveSize, surfaceColors, UI_SIZE_KEY, watchSize,
} from '../../../src/utils/appearance'

afterEach(() => vi.unstubAllGlobals())

test('every built-in palette is a valid color file, including custom round trips', () => {
  for (const [name, colors] of Object.entries(palettes)) {
    const file = JSON.stringify(colors)
    expect(parsePalette(JSON.parse(file)), name).toEqual(colors)
    expect(lightPalette(colors)).toBe(name === 'light')
    const custom = decodeTheme(JSON.stringify({ name: 'custom', custom: colors }))
    expect(colorsOf(custom, true)).toEqual(colors)
    for (const surface of Object.values(surfaceColors(colors))) {
      expect(parsePalette({ ...colors, '--stub-surface': surface })).toBeDefined()
    }
  }
  const system = decodeTheme('{"name":"system"}')
  expect(colorsOf(system, false)).toBe(palettes.dark)
  expect(colorsOf(system, true)).toBe(palettes.light)
})

test('an imported palette near the contrast limit stays legible on buttons and hover', () => {
  const colors = {
    '--stub-background': '#ffffff', '--stub-surface': '#ffffff',
    '--stub-text': '#767676', '--stub-muted': '#767676', '--stub-accent': '#767676',
  }
  expect(parsePalette(colors)).toBeDefined()
  expect(Object.values(surfaceColors(colors))).toEqual(['#ffffff', '#ffffff', '#ffffff'])
})

test('only complete palettes of opaque colors with readable text are accepted', () => {
  const dark = palettes.dark
  for (const bad of [
    null, [], {}, { ...dark, extra: 1 }, { ...dark, '--stub-accent': 123 },
    { ...dark, '--stub-text': 'var(--anything)' }, { ...dark, '--stub-accent': '#a45' },
    { ...dark, '--stub-background': '#777777ff' }, { ...dark, '--stub-muted': '#202020' },
    { ...dark, '--stub-surface': '#ffffff' }, { ...dark, '--stub-text': '#191919' },
    { ...dark, '--stub-text': 'red; display:none' },
  ]) {
    expect(parsePalette(bad)).toBeUndefined()
    expect(decodeTheme(JSON.stringify({ name: 'custom', custom: bad }))).toEqual({ name: 'dark' })
  }
  for (const raw of [null, 'bad', 'null', '{"name":"constructor"}', '{"name":"__proto__"}', '{"name": []}']) {
    expect(decodeTheme(raw)).toEqual({ name: 'dark' })
  }
})

test('size stays local, bounded, and removes the stored override when reset', () => {
  const stored = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (name: string) => stored.get(name) ?? null,
    setItem: (name: string, value: string) => stored.set(name, value),
    removeItem: (name: string) => stored.delete(name),
  })
  const heard = vi.fn()
  const stop = watchSize(heard)
  for (const raw of ['75', '0', '120%', 'Infinity', '150', '91', 'unreadable']) {
    stored.set(UI_SIZE_KEY, raw)
    expect(readSize()).toBe(100)
  }
  saveSize(80)
  saveSize(200)
  expect(readSize()).toBe(80)
  saveSize(140)
  expect(readSize()).toBe(140)
  stop()
  saveSize(100)
  expect(stored.size).toBe(0)
  expect(heard).toHaveBeenCalledTimes(2)
})
