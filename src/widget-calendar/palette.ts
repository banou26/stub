import { css } from '@emotion/react'

import { handleUrisOf } from '../utils/uri'

/** One hue of the month's marks, each a light and a dark value: the pill and bar, a chip's tint and a chip's title. */
export type Hue = { mark: readonly [string, string], tint: readonly [string, string], ink: readonly [string, string] }

/**
 * Six calm hues, none of them stub's orange-red, made in OKLCH at one lightness a theme: a mark is 3.8 to 6.4 to 1
 * against the tile in both themes, and a chip's title 6.9 to 8.1 to 1 against its tint (measured in
 * tests/unit/widget-calendar-palette.test.ts against the tile of FKN's tokens, #e4e7eb and #23272c).
 */
export const HUES: readonly Hue[] = [
  { mark: ['#346fb8', '#6fa7ee'], tint: ['#c0d8f7', '#293e5a'], ink: ['#144073', '#c9e0ff'] },
  { mark: ['#a44b79', '#dd84af'], tint: ['#f1c9da', '#533141'], ink: ['#652547', '#fcd0e3'] },
  { mark: ['#258343', '#69ba7c'], tint: ['#bfe0c5', '#27452d'], ink: ['#034e21', '#c5e9cb'] },
  { mark: ['#7b5aae', '#b093e5'], tint: ['#dacff3', '#423656'], ink: ['#48316c', '#e3d6fe'] },
  { mark: ['#836d03', '#bca341'], tint: ['#e0d6b1', '#463d18'], ink: ['#4c3f00', '#e9deb5'] },
  { mark: ['#017e88', '#17bac8'], tint: ['#b0e0e6', '#0f454b'], ink: ['#03494f', '#b4e9ef'] },
]

/**
 * The hue of a title, by its own id: its AniList id where it has one, else its first catalogue id, else its address.
 * The same show has the same colour every week and on every device, and nothing is stored.
 */
export const hueOf = (uri: string) => {
  const handles = handleUrisOf(uri)
  const id = handles.find(handle => handle.startsWith('anilist:')) ?? handles[0] ?? uri
  // FNV-1a, which spreads ids that differ in their last digit
  let hash = 0x811c9dc5
  for (let index = 0; index < id.length; index++) hash = Math.imul(hash ^ id.charCodeAt(index), 0x01000193)
  return (hash >>> 0) % HUES.length
}

/** `.hue-N` sets --mark, --tint and --chip to hue N in the frame's theme. */
export const hueStyle = css(HUES.map(({ mark, tint, ink }, index) =>
  `.hue-${index} { --mark: light-dark(${mark.join(', ')}); --tint: light-dark(${tint.join(', ')}); --chip: light-dark(${ink.join(', ')}); }`).join('\n'))
