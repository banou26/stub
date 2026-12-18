import { expect, test } from 'vite-plus/test'

import { HUES, hueOf } from '../../src/widget-calendar/palette'

// The tile under the widget, from fkn-client's ui/src/tokens.ts (--f-bg-2), which the widget's fallbacks also use.
const TILE = { light: '#e4e7eb', dark: '#23272c' }
/** stub's orange-red in both themes (surface.ts), which no hue may come close to. */
const ACCENT = { light: '#a93216', dark: '#ff7a5c' }

const channels = (hex: string) => [1, 3, 5].map(index => parseInt(hex.slice(index, index + 2), 16) / 255)
const luminance = (hex: string) => {
  const [r, g, b] = channels(hex).map(value => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4)
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
}
const ratio = (a: string, b: string) => {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (high! + 0.05) / (low! + 0.05)
}
/** A colour's hue in degrees, from its sRGB channels. */
const hue = (hex: string) => {
  const [r, g, b] = channels(hex) as [number, number, number]
  const max = Math.max(r, g, b)
  const span = max - Math.min(r, g, b)
  const degrees = max === r ? ((g - b) / span) % 6 : max === g ? (b - r) / span + 2 : (r - g) / span + 4
  return (degrees * 60 + 360) % 360
}

test('six to eight calm hues: each mark 3 to 1 on the tile, each chip\'s title 4.5 to 1 on its tint, in both themes', () => {
  expect(HUES.length).toBeGreaterThanOrEqual(6)
  expect(HUES.length).toBeLessThanOrEqual(8)
  const measured = HUES.map(({ mark, tint, ink }) => [0, 1].map(theme => ({
    mark: ratio(mark[theme]!, theme ? TILE.dark : TILE.light),
    chip: ratio(ink[theme]!, tint[theme]!),
  })))
  for (const [index, themes] of measured.entries()) {
    for (const [theme, { mark, chip }] of themes.entries()) {
      const where = `hue ${index} ${theme ? 'dark' : 'light'}`
      expect(mark, `${where}: mark`).toBeGreaterThanOrEqual(3)
      expect(chip, `${where}: chip`).toBeGreaterThanOrEqual(4.5)
    }
  }
  const all = measured.flat()
  expect([Math.min(...all.map(item => item.mark)), Math.min(...all.map(item => item.chip))].map(value => Math.floor(value * 10) / 10), 'as palette.ts says').toEqual([3.8, 6.9])
})

test('no hue is stub\'s orange-red, and no two are alike', () => {
  const marks = HUES.flatMap(({ mark }) => mark)
  const distance = (a: number, b: number) => Math.min(Math.abs(a - b), 360 - Math.abs(a - b))
  for (const mark of marks) {
    for (const accent of Object.values(ACCENT)) expect(distance(hue(mark), hue(accent)), `${mark} against ${accent}`).toBeGreaterThanOrEqual(25)
  }
  const darks = HUES.map(({ mark }) => hue(mark[1]))
  for (const [index, one] of darks.entries()) {
    for (const other of darks.slice(index + 1)) expect(distance(one, other), `${one} and ${other}`).toBeGreaterThanOrEqual(25)
  }
})

test('a title\'s hue is its own: the same every time, by its AniList id however its address is written, and spread over the rig\'s titles', () => {
  expect(hueOf('anilist:990001')).toBe(hueOf('anilist:990001'))
  expect(hueOf('ag:(anilist:990001,mal:5)'), 'by its AniList id in an address of several catalogues').toBe(hueOf('anilist:990001'))
  expect(hueOf('ag:(mal:5)')).toBe(hueOf('mal:5'))
  // pinned: a change of the pick recolours every show the person knows by its colour
  expect(['anilist:1', 'anilist:2', 'anilist:3', 'mal:1'].map(hueOf)).toEqual([4, 1, 2, 0])
  const counts = Array<number>(HUES.length).fill(0)
  for (let work = 0; work < 90; work++) counts[hueOf(`anilist:${990_001 + work}`)]!++
  const mean = 90 / HUES.length
  for (const count of counts) {
    expect(count, JSON.stringify(counts)).toBeGreaterThanOrEqual(mean * 0.5)
    expect(count, JSON.stringify(counts)).toBeLessThanOrEqual(mean * 1.5)
  }
  expect(Array.from({ length: 6 }, (_, work) => hueOf(`anilist:${990_001 + work}`)), 'the rig\'s first six titles, six colours').toEqual([2, 5, 0, 3, 4, 1])
})
