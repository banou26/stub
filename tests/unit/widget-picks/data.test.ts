import { expect, test } from 'vite-plus/test'
import { bytesOf, dataOf, fits, isPick, linkedTitle, MAX_PICKS, readPicks, stubLink, type MediaPick } from '../../../src/widget-picks/data'
import { shortenPath } from '../../../src/utils/share-link'
import { canonicalWidgetData, MAX_WIDGET_DATA_BYTES } from '../../widget-picks-social'

const uri = 'ag:(example:7,another:abc-42,offline:some-9)'
const other = 'ag:(unknown:900)'

test('Stub links resolve just the source-independent title, including a title absent from search', () => {
  const book = 'ag:(anilist:119257,malmanga:132214)'
  expect(linkedTitle('just a title')).toBeUndefined()
  expect(linkedTitle('https://stub.fkn.app/media/' + encodeURIComponent(book) + '/name?plugins=other')).toBe(book)
  expect(linkedTitle('https://anime.fkn.app/title/anilist:119257')).toBe('ag:(anilist:119257)')
  expect(linkedTitle('https://stub.fkn.app/read/' + book + '/edition:1')).toBe(book)
  const short = shortenPath('/title/' + book)
  expect(short).toBeTruthy()
  expect(linkedTitle('https://stub.fkn.app/s/' + short)).toBe(book)
  for (const link of ['https://example.org/title/' + book, 'https://stub.fkn.app/settings', 'https://stub.fkn.app/title/a:1,2']) {
    expect(linkedTitle(link)).toBeNull()
  }
})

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
  const picks = Array.from({length: MAX_PICKS + 1}, (_, i): MediaPick => `ag:(example:${i},second:id-${i})`)
  expect(fits(picks.slice(1))).toBe(true)
  expect(fits(picks)).toBe(false)
  expect(readPicks({picks})).toEqual(picks.slice(0, MAX_PICKS))
  const long = picks.slice(0, 8).map((_, i): MediaPick => `ag:(example:${i},second:${'z'.repeat(290)})`)
  expect(bytesOf(dataOf(long))).toBeGreaterThan(MAX_WIDGET_DATA_BYTES)
  expect(fits(long)).toBe(false)
  expect(canonicalWidgetData(dataOf(long))).toBeNull()
})
