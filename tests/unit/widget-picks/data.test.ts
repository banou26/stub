import { expect, test } from 'vite-plus/test'
import { bytesOf, dataOf, fits, isPick, MAX_PICKS, readPicks, stubLink, type AnimePick } from '../../../src/widget-picks/data'
import { canonicalWidgetData, MAX_WIDGET_DATA_BYTES } from '../../widget-picks-social'

const uri = 'ag:(example:7,another:abc-42,offline:some-9)'
const other = 'ag:(unknown:900)'

test('only the complete returned addresses are saved, unchanged and in order', () => {
  const payload = { picks: [uri, other], v: 2 }
  expect(dataOf([uri, other])).toEqual(payload)
  expect(canonicalWidgetData(payload)).toEqual(payload)
  expect(readPicks(payload)).toEqual([uri, other])
  expect(stubLink(uri)).toBe('https://stub.fkn.app/title/' + uri)
  expect(dataOf([])).toBeNull()
})

test('overlapping addresses name one work even if the catalogue grew a handle', () => {
  expect(readPicks({ picks: [uri, 'ag:(another:abc-42,new:4)', other, uri] })).toEqual([uri, other])
})

test('only aggregate media segments can enter the catalogue or an open link', () => {
  const invalid = [null, false, [], {}, 1, 'x:42', 'ag:()', 'ag:(:)', 'ag:(bad:)', 'ag:(a:1)-5',
    'ag:(a:1,,b:1)', 'ag:(https://bad.example)', 'ag:(a:1)?x=1', 'ag:(a:1#x)', 'ag:(a:1,b:2:3)',
    'ag:(a:bad/value)', 'ag:(a:1)more)', 'ag:(a:1\n)', 'ag:(a:1\\path)', 'ag:(a:' + 'x'.repeat(500) + ')']
  for (const bad of invalid) expect(isPick(bad), JSON.stringify(bad)).toBe(false)
  expect(readPicks({picks: [...invalid, uri]})).toEqual([uri])
  for (const data of [null, undefined, [], {}, {picks: 3}]) expect(readPicks(data)).toEqual([])
})

test('legacy shelves can be resolved and migrated on the holder’s next edit', () => {
  const old = { v: 1, picks: [['bx154587-qQTzQnEJJ3oB.jpg', 'Old', 'a note'], [1535, 'Old name'], ['default.jpg','Bad'],[154587,'Again']] }
  const picks = readPicks(old)
  expect(picks).toEqual(['ag:(anilist:154587)', 'ag:(anilist:1535)'])
  expect(dataOf(picks)).toEqual({ picks, v: 2 })
})

test('the item and UTF-8 limits never cause an aggregate to be shortened', () => {
  const picks = Array.from({length: MAX_PICKS + 1}, (_, i): AnimePick => `ag:(example:${i},second:id-${i})`)
  expect(fits(picks.slice(1))).toBe(true)
  expect(fits(picks)).toBe(false)
  expect(readPicks({picks})).toEqual(picks.slice(0, MAX_PICKS))
  const long = picks.slice(0, 8).map((_, i): AnimePick => `ag:(example:${i},second:${'z'.repeat(290)})`)
  expect(bytesOf(dataOf(long))).toBeGreaterThan(MAX_WIDGET_DATA_BYTES)
  expect(fits(long)).toBe(false)
  expect(canonicalWidgetData(dataOf(long))).toBeNull()
})
