import { expect, test } from 'vite-plus/test'

import { aggregateFields, cardOf, type MemberRow } from '../../../../../src/worker/graph/plugins/fields'

const member = (uri: string, score: number, raw: Record<string, unknown>): MemberRow => {
  const origin = uri.slice(0, uri.indexOf(':'))
  return { uri, origin, id: uri.slice(origin.length + 1), owned: true, score, raw: { uri, origin, ...raw }, fieldSeq: {} }
}

const merge = (...members: MemberRow[]) => aggregateFields({
  cluster: { id: 'cl', aggUri: 'ag:()', scope: 'RUN', runLength: null, runLengthTier: null, runLengthWitnesses: 0, runLengthFrom: [], anomalies: [] },
  members,
  related: [],
  relations: [],
  locationOrigin: '',
})

// every ordering of every subset of the video categories, and the categories a merged title answers for it
const VIDEO_LISTS: [string[], string[]][] = [
  [[], []],
  [['ANIME'], ['ANIME']],
  [['ANIME', 'MOVIE'], ['ANIME', 'MOVIE']],
  [['ANIME', 'MOVIE', 'SERIES'], ['ANIME', 'MOVIE']],
  [['ANIME', 'SERIES'], ['ANIME', 'SERIES']],
  [['ANIME', 'SERIES', 'MOVIE'], ['ANIME', 'SERIES']],
  [['MOVIE'], ['MOVIE']],
  [['MOVIE', 'ANIME'], ['ANIME', 'MOVIE']],
  [['MOVIE', 'ANIME', 'SERIES'], ['ANIME', 'MOVIE']],
  [['MOVIE', 'SERIES'], ['MOVIE']],
  [['MOVIE', 'SERIES', 'ANIME'], ['ANIME', 'MOVIE']],
  [['SERIES'], ['SERIES']],
  [['SERIES', 'ANIME'], ['ANIME', 'SERIES']],
  [['SERIES', 'ANIME', 'MOVIE'], ['ANIME', 'SERIES']],
  [['SERIES', 'MOVIE'], ['SERIES']],
  [['SERIES', 'MOVIE', 'ANIME'], ['ANIME', 'SERIES']],
]

test('every video category list answers what it answered before books', () => {
  for (const [categories, expected] of VIDEO_LISTS) {
    expect(merge(member('anilist:1', 0.8, { categories })).categories, categories.join()).toEqual(expected)
    const split = categories.map((category, at) => member(`mal:${at}`, 0.9 - at / 10, { categories: [category] }))
    expect(merge(...split).categories, `split ${categories.join()}`).toEqual(expected)
  }
})

// Mutation: take a book category from any member and the series below is filed under MANGA.
test('a video row filed under a book category answers as a video', () => {
  expect(merge(member('anilist:1', 0.8, { type: 'TV', categories: ['ANIME', 'SERIES', 'MANGA'] })).categories).toEqual(['ANIME', 'SERIES'])
  expect(merge(member('anilist:1', 0.8, { type: 'TV', categories: ['ANIME', 'SERIES'] }), member('kitsu:1', 0.5, { type: 'TV', categories: ['NOVEL'] })).categories)
    .toEqual(['ANIME', 'SERIES'])
})

test('a book keeps its category', () => {
  expect(merge(member('anilist:110218', 0.8, { type: 'MANGA', categories: ['MANGA'] })).categories).toEqual(['MANGA'])
  expect(merge(member('anilist:86406', 0.8, { type: 'NOVEL', categories: ['NOVEL'] })).categories).toEqual(['NOVEL'])
})

test('the best scored member names a book\'s category, as it names a video\'s format', () => {
  const novel = (score: number) => member('anilist:86406', score, { type: 'NOVEL', categories: ['NOVEL'] })
  const manga = (score: number) => member('malmanga:1', score, { categories: ['MANGA'] })
  expect(merge(novel(0.8), manga(0.5)).categories).toEqual(['NOVEL'])
  expect(merge(novel(0.5), manga(0.8)).categories).toEqual(['MANGA'])
})

test('a book\'s chapters, volumes and country reach the row', () => {
  const row = merge(member('anilist:110218', 0.8, { chapterCount: 11, volumeCount: 3, countryOfOrigin: 'JP' }))
  expect([row.chapterCount, row.volumeCount, row.countryOfOrigin]).toEqual([11, 3, 'JP'])
})

test('a video row gains no key for the book fields', () => {
  const row = merge(member('anilist:1', 0.8, { categories: ['ANIME', 'SERIES'], episodeCount: 12 }))
  expect(Object.keys(row).filter(key => ['chapterCount', 'volumeCount', 'countryOfOrigin'].includes(key))).toEqual([])
})

// home's Popular books row draws listing cards, which carry only their closed set: a Korean manga is tagged Webtoon by
// its country, and its preview counts its chapters
test('a book\'s listing card carries its country and counts, and a video\'s card gains no key for them', () => {
  const book = cardOf(merge(member('anilist:119257', 0.8, { type: 'MANGA', categories: ['MANGA'], chapterCount: null, countryOfOrigin: 'KR' })), ['anilist:119257'])
  expect([book.countryOfOrigin, book.chapterCount]).toEqual(['KR', undefined])
  const manga = cardOf(merge(member('anilist:105778', 0.8, { type: 'MANGA', categories: ['MANGA'], chapterCount: 232, volumeCount: 24, countryOfOrigin: 'JP' })), ['anilist:105778'])
  expect([manga.countryOfOrigin, manga.chapterCount, manga.volumeCount]).toEqual(['JP', 232, 24])
  const show = cardOf(merge(member('anilist:1', 0.8, { categories: ['ANIME', 'SERIES'], episodeCount: 12 })), ['anilist:1'])
  expect(Object.keys(show).filter(key => ['chapterCount', 'volumeCount', 'countryOfOrigin'].includes(key))).toEqual([])
})
