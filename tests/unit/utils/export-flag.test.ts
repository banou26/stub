import { expect, test } from 'vite-plus/test'

import {
  EXPORT_ANSWERS_VALUE, EXPORT_PARAM, readAnswersExportFlag, readQueryProbeFlag, readsLegacyStore,
} from '../../../src/utils/export-flag'

test('the answer log flag is exactly ?export=answers', () => {
  expect(EXPORT_PARAM).toBe('export')
  expect(EXPORT_ANSWERS_VALUE).toBe('answers')
  expect(readAnswersExportFlag('https://anime.fkn.app/?export=answers')).toBe(true)
  expect(readAnswersExportFlag('https://anime.fkn.app/media/mal:1?graph=1&export=answers')).toBe(true)
})

// `?export=store` attached the older store's export, which is gone: a link or a walk still carrying it attaches nothing.
// Mutation: read the param's presence rather than its value and the first url attaches both hooks.
test('anything else reads false, ?export=store and an unparseable url included', () => {
  for (const url of ['https://anime.fkn.app/?export=store', 'https://anime.fkn.app/?export=1', 'https://anime.fkn.app/?plugin=x', 'https://anime.fkn.app/', 'not a url']) {
    expect(readAnswersExportFlag(url), url).toBe(false)
    expect(readQueryProbeFlag(url), url).toBe(false)
  }
})

test('the two values on the one param are read apart', () => {
  const both = 'https://anime.fkn.app/?export=answers&export=query'
  expect([readAnswersExportFlag(both), readQueryProbeFlag(both)]).toEqual([true, true])
  expect(readQueryProbeFlag('https://anime.fkn.app/?export=answers')).toBe(false)
  expect(readAnswersExportFlag('https://anime.fkn.app/?export=query')).toBe(false)
})

test('a relative url resolves against the base', () => {
  expect(readAnswersExportFlag('/?export=answers', 'https://x')).toBe(true)
  expect(readAnswersExportFlag('/', 'https://x')).toBe(false)
})

// THE STORE FLIP of 2026-09-13: the graph became the default and `?store=legacy` the only way back.
// Before that the switch was `?store=graph` and its ABSENCE meant the old store, so these two cases
// are exact opposites of what this file asserted the day before.
// MUTATED: make `readsLegacyStore` test `params.has(STORE_PARAM)` rather than its value, and the
// third case flips: `?store=graph` starts reading the store it names the opposite of.
test('the graph is the default store, and only the exact opt out leaves it', () => {
  expect(readsLegacyStore('https://x/y'), 'no flag at all').toBe(false)
  expect(readsLegacyStore('https://x/y?store=legacy'), 'the opt out').toBe(true)
  expect(readsLegacyStore('https://x/y?store=graph'), 'the OLD switch, now a no-op').toBe(false)
  expect(readsLegacyStore('https://x/y?store=legcy'), 'a typo lands on the default').toBe(false)
  expect(readsLegacyStore('https://x/y?store=1'), 'and so does a stray value').toBe(false)
  expect(readsLegacyStore('https://x/y?graph=1'), 'the engine flag is a different question').toBe(false)
  expect(readsLegacyStore('not a url'), 'never throws').toBe(false)
  expect(readsLegacyStore('/y?store=legacy', 'https://x'), 'relative, with a base').toBe(true)
})
