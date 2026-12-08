/**
 * A book's units cannot move a video answer, because no recorded answer holds a reading origin or a unit.
 *
 * Read over every labelled case, and over the recorded season when its dump is here: `corpus/` is git-ignored, so a
 * checkout without it reads the cases alone and says the season was skipped.
 */
import { existsSync, readFileSync } from 'node:fs'
import { expect, test } from 'vite-plus/test'

import type { AnswerRow } from '../../../../src/worker/graph/answers'

import { loadCases } from '../../../corpus/run'
import { READING_ORIGINS } from '../../../../src/worker/graph/plugins/origins'

const SEASON = new URL('../../../../corpus/season/summer-2026/answers.jsonl', import.meta.url).pathname

const UNIT_KEYS = new Set(['unit', 'unitNumber', 'unitSequence'])

/** Every unit key, and every reading origin named as an origin or as a uri's, anywhere inside a value. */
const readingIn = (value: unknown, found: string[] = []): string[] => {
  if (Array.isArray(value)) {
    for (const entry of value) readingIn(entry, found)
  } else if (value !== null && typeof value === 'object') {
    for (const [key, entry] of Object.entries(value)) {
      if (UNIT_KEYS.has(key)) found.push(key)
      readingIn(entry, found)
    }
  } else if (typeof value === 'string') {
    // a bare origin, a uri, or each member of an `ag:(...)` address
    for (const [, origin] of value.matchAll(/(?:^|[(,])([a-z]+)(?::|$)/g)) {
      if (READING_ORIGINS.has(origin!)) found.push(value)
    }
  }
  return found
}

test('the check finds a reading origin or a unit wherever an answer can carry one', () => {
  expect(readingIn({ origin: 'webtoon' })).toEqual(['webtoon'])
  expect(readingIn({ handles: [{ node: { uri: 'jumpplus:ja.e1' } }] })).toEqual(['jumpplus:ja.e1'])
  expect(readingIn({ uri: 'ag:(anilist:119257,webtoon:en.2154)' })).toEqual(['ag:(anilist:119257,webtoon:en.2154)'])
  expect(readingIn({ episodes: [{ unit: 'CHAPTER', unitNumber: 1 }] })).toEqual(['unit', 'unitNumber'])
  expect(readingIn({ uri: 'anilist:1', url: 'https://www.webtoons.com/en/action/omniscient-reader/list?title_no=2154' })).toEqual([])
})

test('no labelled case holds a reading origin or a unit', () => {
  const cases = loadCases()
  expect(cases.length).toBeGreaterThan(0)
  expect(cases.flatMap(({ file, corpusCase }) => readingIn(corpusCase).map(found => `${file}: ${found}`))).toEqual([])
})

test.skipIf(!existsSync(SEASON))('no answer of the recorded season holds a reading origin or a unit', () => {
  const rows = readFileSync(SEASON, 'utf-8').split('\n').filter(line => line.trim()).map(line => JSON.parse(line) as AnswerRow)
  expect(rows.length, 'the recorded season is 8556 answers (2026-09-12)').toBe(8556)
  expect(rows.flatMap(row => readingIn([row.origin, row.uri, JSON.parse(row.raw)]).map(found => `${row.key}: ${found}`))).toEqual([])
})
