import { expect, test } from 'vite-plus/test'

import {
  EXPORT_ANSWERS_VALUE, EXPORT_PARAM, readAnswersExportFlag, readQueryProbeFlag,
} from '../../../src/utils/export-flag'

test('the answer log flag is exactly ?export=answers', () => {
  expect(EXPORT_PARAM).toBe('export')
  expect(EXPORT_ANSWERS_VALUE).toBe('answers')
  expect(readAnswersExportFlag('https://anime.fkn.app/?export=answers')).toBe(true)
  expect(readAnswersExportFlag('https://anime.fkn.app/media/mal:1?trace=1&export=answers')).toBe(true)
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
