// The settings page lists the sources stub ships with on the main thread, where the extractors (and the
// wasm they pull in) must not be bundled. So the list is its own client-safe module, and this pins it to
// what actually runs: src/sources/list.ts, less the `imdb` origin that answers nothing.
import { expect, test } from 'vite-plus/test'

import { builtInSources, drawnAs, NON_WATCH_ORIGINS } from '../../../src/sources/built-in'
import { STREAMING_ORIGINS } from '../../../src/sources/justwatch/id'
import { providers } from '../../../src/sources/publishers/providers'
import { newSites, STREAMING_ORIGINS as regional } from '../../../src/sources/streaming/services'
import { sourceList } from '../../../src/sources/list'
import { READING_ORIGINS } from '../../../src/worker/graph/plugins/origins'

test('names every source that answers, under its own origin, name, site and icon, in the order they run', () => {
  const answering = sourceList
    .filter(source => source.origin !== 'imdb')
    .map(source => ({ origin: source.origin, name: source.name, url: source.originUrl, icon: 'icon' in source ? source.icon : undefined }))
  expect(builtInSources).toEqual(answering)
  expect(providers).toHaveLength(19)
  expect(newSites).toHaveLength(30)
  expect(builtInSources).toHaveLength(98)
  expect(new Set(builtInSources.map(s => s.origin)).size).toBe(98)
  expect(builtInSources.filter(source => !source.icon).map(source => source.origin), 'origins with no icon of their own')
    .toEqual(['anizip', 'livechart', 'offline', 'tonarinoyj', 'kuragebunch', 'magcomi', 'comictrail', ...providers.map(p => p.origin), ...newSites.map(s => s.origin)])
})

test('lists IMDb once, as the source that reads it', () => {
  expect(builtInSources.filter(source => source.name === 'IMDb').map(source => source.origin)).toEqual(['omdb'])
})

test('lists Anime News Network, for its credits', () => {
  expect(builtInSources).toContainEqual({ origin: 'ann', name: 'Anime News Network', url: 'https://www.animenewsnetwork.com', icon: 'https://www.animenewsnetwork.com/favicon.ico' })
})

test('names the origin of exactly the icons stub draws, IMDb\'s as imdb', () => {
  const drawn = sourceList.filter(source => !source.isApiOnly).map(source => source.origin)
  const byName = (a: string, b: string) => a.localeCompare(b)
  expect(builtInSources.flatMap(source => drawnAs(source.origin) ?? []).sort(byName)).toEqual([...drawn].sort(byName))
  expect(drawnAs('omdb')).toBe('imdb')
  expect(drawnAs('kitsu'), 'an api only source').toBeUndefined()
})

test('every non-API-only source is a streaming origin, in NON_WATCH_ORIGINS, or a reading platform', () => {
  for (const origin of [...NON_WATCH_ORIGINS, ...READING_ORIGINS]) {
    expect(STREAMING_ORIGINS.has(origin), origin).toBe(false)
  }
  expect(sourceList.filter(source => READING_ORIGINS.has(source.origin)), 'the control: every reading platform has its source here').toHaveLength(READING_ORIGINS.size)
  for (const source of sourceList) {
    if (source.isApiOnly) continue
    expect(
      STREAMING_ORIGINS.has(source.origin) || regional.has(source.origin) || NON_WATCH_ORIGINS.has(source.origin) || READING_ORIGINS.has(source.origin),
      source.origin,
    ).toBe(true)
  }
})
