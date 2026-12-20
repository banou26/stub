import '../../components/dom'

import { expect, test, vi } from 'vite-plus/test'

import { publisherChapters, publisherPages } from '../../../../src/sources/publishers'
import { sources } from '../../../../src/sources/publishers/extractor'
import { chapterRows } from '../../../../src/router/home/units'
import { publisherChapter } from '../../../../src/router/read/publisher'

const series = 'https://www.omoi.com/series/bird'
const id = 'ffc78700-79ec-45d8-834f-82a3d8cc1384'
const uri = 'omoi:ec628fdbbacda8068c4c9ef60d93a5a921664509c67b1a837b2d32ef1e3bfa08'
const link = { url: series, reads: true }
const card = `<div class="m-chapter-row">
  <a class="a-card-link" data-ga-item-id="chapter-${id}" href="/series/bird/read/${id}"><span class="m-chapter-row__title-cluster">Chapter 1</span></a>
  <span class="m-chapter-row__free"></span>
</div>`
const member = { relation: 'SAME_AS', node: { origin: 'anilist', id: '123', type: 'MANGA', streamingLinks: [link] } }

test('a book reuses its own AniList links with one request per distinct catalogue and stable bookmark keys', async () => {
  const pages = publisherPages([{ ...member, node: {
    ...member.node,
    streamingLinks: [link, link, { url: 'https://www.azuki.co/series/bird', reads: true }],
  } }], [])
  expect(sources).toHaveLength(19)
  expect(pages.map(page => [page.publisher.origin, page.url.href])).toEqual([['omoi', series]])
  const fetch = vi.fn(async () => new Response(card + card))
  const chapters = await publisherChapters(pages[0]!, fetch, new AbortController().signal)
  expect(fetch).toHaveBeenCalledOnce()
  expect(fetch).toHaveBeenCalledWith(series, expect.objectContaining({ credentials: 'omit', referrerPolicy: 'no-referrer' }))
  expect(chapters).toEqual([{
    uri, title: 'Chapter 1', language: 'en', number: 1, access: 'none', url: series + '/read/' + id,
  }])
  const rows = chapterRows([], ['en'], 0, [{ publisher: pages[0]!.publisher, chapters }])
  expect(rows[0]!.platforms[0]).toMatchObject({ origin: 'omoi', own: true, access: 'NONE', uri })
  expect(rows[0]!.platforms[0]!.reader).toBeUndefined()
  expect(publisherChapter(uri, rows, [])).toMatchObject({ name: 'Omoi', url: series + '/read/' + id })
  expect(publisherChapter(uri, rows, ['omoi'])).toBeUndefined()
  expect(publisherChapter(uri, rows, ['anilist'])).toBeUndefined()
  expect(publisherChapter('omoi:' + '0'.repeat(64), rows, [])).toBeUndefined()
  expect(publisherChapter(uri, [], [])).toBeUndefined()
  rows[0]!.platforms[0]!.url = 'https://other.example/read/12'
  expect(publisherChapter(uri, rows, [])).toBeUndefined()
})

test('an unlisted, disabled or unrelated title cannot supply a publisher address', () => {
  expect(publisherPages([member], ['omoi'])).toEqual([])
  expect(publisherPages([member], ['anilist'])).toEqual([])
  expect(publisherPages([{ ...member, relation: 'PART_OF' }], [])).toEqual([])
  expect(publisherPages([member, { ...member, node: { ...member.node, id: '222' } }], [])).toEqual([])
  for (const changes of [
    { type: 'NOVEL' }, { type: 'MOVIE' }, { id: 'abc' }, { origin: 'other' },
    { streamingLinks: [
      { ...link, reads: false }, { url: series },
      ...['http://www.omoi.com/series/bird', 'https://www.omoi.com:8080/series/bird', 'https://user@www.omoi.com/series/bird',
        'https://www.omoi.com.test/series/bird', 'https://www.omoi.com/', 'bad'].map(url => ({ url, reads: true })),
    ] },
  ]) expect(publisherPages([{ ...member, node: { ...member.node, ...changes } }], [])).toEqual([])
  const shot = { ...member, node: { ...member.node, type: 'ONE_SHOT' } }
  expect(publisherPages([shot], [])).toHaveLength(1)
})

test('only chapters returned by the matching page may be used after navigating to the reader', async () => {
  const [page] = publisherPages([member], [])
  const fetch = vi.fn(async () => new Response(card.replace('/series/bird/', '/series/other/')))
  const abort = new AbortController()
  expect(await publisherChapters(page!, fetch, abort.signal)).toEqual([])
  expect(await publisherChapters({ ...page!, url: new URL('https://other.example') }, fetch, abort.signal)).toEqual([])
  expect(fetch).toHaveBeenCalledOnce()
  expect(await publisherChapters(page!, async () => new Response(card, { status: 404 }), abort.signal)).toEqual([])
  abort.abort()
  await expect(publisherChapters(page!, fetch, abort.signal)).rejects.toThrow()
})
