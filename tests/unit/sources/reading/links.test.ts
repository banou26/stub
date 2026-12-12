import { readFileSync } from 'node:fs'
import { expect, test } from 'vite-plus/test'

import { readEdition, readingHandles, type ReadingLink } from '../../../../src/sources/reading/links'

/** A work's format and links, as AniList's single media answer recorded them. */
const recorded = (file: string) =>
  (JSON.parse(readFileSync(new URL(`../anilist/__fixtures__/${file}`, import.meta.url), 'utf-8')) as {
    data: { Media: { format: string, externalLinks: ReadingLink[] } }
  }).data.Media

const handlesOf = (file: string) => {
  const { externalLinks, format } = recorded(file)
  return readingHandles(externalLinks, format)
}

const link = (url: string, fields: Partial<ReadingLink> = {}): ReadingLink => ({ url, type: 'STREAMING', isDisabled: false, ...fields })

test('Omniscient Reader\'s Naver Webtoon edition in Korean, and its seven WEBTOON editions, each in the language its path names', () => {
  const webtoon = [
    ['en', 2154, 'en/action/omniscient-reader'], ['th', 2106, 'th/fantasy/omniscient-reader'], ['zh', 2089, 'zh-hant/fantasy/duzhe'],
    ['es', 2208, 'es/fantasy/omniscient-reader'], ['fr', 2175, 'fr/fantasy/omniscient-reader'],
    ['de', 2582, 'de/fantasy/omniscient-reader'], ['id', 2109, 'id/fantasy/omniscient-reader'],
  ].map(([language, id, path]) => ({
    origin: 'webtoon', id: `${language}.${id}`, url: `https://www.webtoons.com/${path}/list?title_no=${id}`, scope: 'RUN',
  }))
  expect(handlesOf('anilist-webtoon-119257.json')).toEqual([
    { origin: 'naver', id: 'ko.747269', url: 'https://comic.naver.com/webtoon/list.nhn?titleId=747269', scope: 'RUN' },
    ...webtoon,
  ])
})

// hand-made: Naver's list page without `.nhn`, on its mobile host, with its query in another order, and an episode's
// page; an amateur work's list, and a title id that is not a number
test('a Naver Webtoon work is named by its list page\'s title id, on either host', () => {
  expect(readingHandles([
    link('https://comic.naver.com/webtoon/list?titleId=777767'), link('https://m.comic.naver.com/webtoon/list?page=2&titleId=747269'),
    link('https://comic.naver.com/webtoon/detail?titleId=650305&no=1'),
    link('https://comic.naver.com/challenge/list?titleId=812354'), link('https://comic.naver.com/bestChallenge/list?titleId=812355'),
    link('https://comic.naver.com/webtoon/list?titleId=7472x'),
  ], 'MANGA').map(handle => `${handle.origin}:${handle.id}`)).toEqual(['naver:ko.777767', 'naver:ko.747269'])
})

test('Chainsaw Man\'s two parts on Shonen Jump+, and no handle for its MANGA Plus, VIZ or Naver links', () => {
  expect(handlesOf('anilist-manga-105778.json')).toEqual([
    { origin: 'jumpplus', id: 'ja.e10834108156650024834', url: 'https://shonenjumpplus.com/episode/10834108156650024834', scope: 'RUN' },
    { origin: 'jumpplus', id: 'ja.e3270375685341574016', url: 'https://shonenjumpplus.com/episode/3270375685341574016', scope: 'RUN' },
  ])
})

// Of the eleven sites Solo Leveling links to read it on, stub reads Tapas, by the slug of its info page
test('Solo Leveling\'s Tapas series in English, its id the slug with each dash an underscore', () => {
  expect(handlesOf('anilist-webtoon-105398.json')).toEqual([
    { origin: 'tapas', id: 'en.solo_leveling_comic', url: 'https://tapas.io/series/solo-leveling-comic/info', scope: 'RUN' },
  ])
  // hand-made: a series named by its page alone, two series whose slugs extend each other, and an episode
  expect(readingHandles([
    link('https://tapas.io/series/solo-leveling'), link('https://tapas.io/series/solo-leveling-comic'), link('https://tapas.io/episode/2095753'),
  ], 'MANGA').map(handle => handle.id)).toEqual(['en.solo_leveling', 'en.solo_leveling_comic'])
})

test('a one-shot counts, and a link AniList names no language for is still Japanese on the shared reader', () => {
  expect(handlesOf('anilist-one-shot-136807.json').map(handle => `${handle.origin}:${handle.id}`)).toEqual(['jumpplus:ja.e3269754496401369355'])
})

// Hand-made links in the shapes the design read on AniList: Frieren's Sunday Webry detail page and NANA's Jump+ volume
test('a detail page, a volume, a link of another kind, a disabled one and one on no reading site mint nothing', () => {
  expect(readingHandles([
    link('https://www.sunday-webry.com/detail.php?title_id=1056'),
    link('https://shonenjumpplus.com/volume/3270375685313427890'),
    link('https://shonenjumpplus.com/episode/1', { type: 'INFO' }),
    link('https://shonenjumpplus.com/episode/2', { isDisabled: true }),
    link('https://www.webtoons.com/list?title_no=3'),
    link('https://mangaplus.shueisha.co.jp/titles/100037'),
    link('not a url'),
    null,
  ], 'MANGA')).toEqual([])
})

// The Canvas work is the one measured (tests/fixtures/webtoon/README.md); the `challenge` path is Canvas's older name
test('a WEBTOON Canvas work mints nothing, as its list is not where an Original\'s is', () => {
  expect(readingHandles([
    link('https://www.webtoons.com/en/canvas/charlotte-and-dribs/list?title_no=1122791'),
    link('https://www.webtoons.com/en/challenge/charlotte-and-dribs/list?title_no=1122791'),
    link('https://m.webtoons.com/fr/canvas/une-oeuvre/list?title_no=900001'),
  ], 'MANGA')).toEqual([])
  expect(readingHandles([link('https://www.webtoons.com/en/action/omniscient-reader/list?title_no=2154')], 'MANGA'), 'the control: an Original').toHaveLength(1)
})

test('only a format a site lists its works in: no novel and no anime', () => {
  const links = [
    link('https://www.webtoons.com/en/action/omniscient-reader/list?title_no=2154'), link('https://shonenjumpplus.com/episode/10834108156650024834'),
    link('https://tapas.io/series/solo-leveling/info'), link('https://comic.naver.com/webtoon/list?titleId=747269'),
  ]
  expect(readingHandles(links, 'NOVEL')).toEqual([])
  expect(readingHandles(links, 'TV')).toEqual([])
  expect(readingHandles(links, null)).toEqual([])
  expect(readingHandles(links, 'MANGA'), 'the control').toHaveLength(4)
})

test('an id named by several links is minted once, from the first', () => {
  expect(readingHandles([
    link('https://www.webtoons.com/en/action/omniscient-reader/list?title_no=2154'),
    link('https://www.webtoons.com/en/action/omniscient-reader/list?title_no=2154'),
    link('https://www.webtoons.com/en/action/another-work/list?title_no=2155'),
    link('https://m.webtoons.com/en/action/omniscient-reader/list?title_no=2154&page=2'),
  ], 'MANGA').map(handle => [handle.id, handle.url])).toEqual([
    ['en.2154', 'https://www.webtoons.com/en/action/omniscient-reader/list?title_no=2154'],
    ['en.2155', 'https://www.webtoons.com/en/action/another-work/list?title_no=2155'],
  ])
})

// Mutations: answer for any link to a reading site, or leave out the edition's check.
test('stub\'s reader shows a book from its link only on a site it reads, at an edition the site lists, named as its chapters name it', () => {
  expect(readEdition('https://www.webtoons.com/en/action/omniscient-reader/list?title_no=2154'), 'a WEBTOON Original').toEqual({ origin: 'webtoon', language: 'en' })
  expect(readEdition('https://m.webtoons.com/zh-hant/fantasy/duzhe/list?title_no=2089'), 'on its mobile host, in Traditional Chinese').toEqual({ origin: 'webtoon', language: 'zh' })
  expect(readEdition('https://www.webtoons.com/en/canvas/charlotte-and-dribs/list?title_no=1122791'), 'a Canvas work').toBeUndefined()
  expect(readEdition('https://shonenjumpplus.com/episode/10834108156650024834'), 'the shared Japanese viewer').toBeUndefined()
  expect(readEdition('https://tapas.io/series/solo-leveling-comic/info'), 'a Tapas series, in English').toEqual({ origin: 'tapas', language: 'en' })
  expect(readEdition('https://comic.naver.com/webtoon/list?titleId=747269'), 'Naver Webtoon in Korean').toEqual({ origin: 'naver', language: 'ko' })
  expect(readEdition('https://mangaplus.shueisha.co.jp/titles/100037'), 'no reading site').toBeUndefined()
  expect(readEdition('https://www.webtoons.com/list?title_no=3'), 'no edition').toBeUndefined()
  expect(readEdition('not a url')).toBeUndefined()
})
