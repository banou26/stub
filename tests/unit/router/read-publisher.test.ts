import { expect, test } from 'vite-plus/test'

import { issueKey } from '../../../src/sources/reading/manga-plus'
import { chapterRows } from '../../../src/router/home/units'
import { issueList, openIssue, publisherSteps } from '../../../src/router/read/publisher-steps'

const title = '100037'
const uri = (id: string) => issueKey(title, id)
const issues = [{ id: '1051', number: 51 }, { id: '1001', number: 1 }, { id: '1002', number: 2 }]

test('the publisher panel keeps the edition’s actual list, with no shortcut over a gap', () => {
  const rows = issueList(title, [...issues, issues[0]!, { id: '../1003', number: 3 }], 1)
  expect(rows.map(row => [row.number, row.read])).toEqual([[51, false], [2, false], [1, true]])
  expect(publisherSteps(rows, uri('1001'))?.next?.platform.uri).toBe(uri('1002'))
  const two = publisherSteps(rows, uri('1002'))
  expect(two?.previous?.platform.uri).toBe(uri('1001'))
  expect(two?.next).toBeUndefined()
  expect(publisherSteps(rows, uri('1051'))?.previous).toBeUndefined()
  expect(publisherSteps(rows, uri('1003'))).toBeUndefined()
})

test('a selected issue must be listed for the exact edition and restores only that issue’s place', () => {
  const kept = [[uri('1001'), 600, 0, 5], [uri('1002'), 300, 0, 6]] as [string, number, number, number][]
  expect(openIssue(title, issues, null, kept)).toMatchObject({ id: '1002', page: 3 })
  expect(openIssue(title, issues, { progress: 2 }, kept, uri('1001'))).toMatchObject({ id: '1001', page: 6 })
  expect(openIssue(title, issues, null, [[uri('1002'), 10]], uri('1002'))).toMatchObject({ id: '1002', page: 1 })
  expect(openIssue(title, issues, null, kept, uri('1003'))).toBeUndefined()
  expect(openIssue(title, issues, null, kept, issueKey('100038', '1001'))).toBeUndefined()
})

test('publisher steps stay on this provider and in this language, keeping large IDs intact', () => {
  const at = (origin: string, number: number, language = 'ja') => ({
    unitNumber: number,
    handles: [{ relation: 'SAME_AS', node: { origin, language, uri: origin + ':' + language + '.e10834108156650024834-' + number, url: 'https://example.test/' + number } }],
  })
  const rows = chapterRows([at('jumpplus', 1), at('jumpplus', 2), at('other', 3), at('jumpplus', 4, 'en')], ['ja'])
  const current = publisherSteps(rows, 'jumpplus:ja.e10834108156650024834-2')
  expect(current?.previous?.platform.uri).toBe('jumpplus:ja.e10834108156650024834-1')
  expect(current?.next).toBeUndefined()
})
