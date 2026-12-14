// A book's title page and preview, as the owner chose on 2026-12-07 (look A): its counts as chips where "25 Episodes"
// is on an anime, its facts in publishing words, and "Read on" its reader in the viewer's language.
import { expect, test } from 'vite-plus/test'

import { MediaStatus, MediaType } from '../../../../src/generated/graphql'
import { bookLine } from '../../../../src/router/home/preview-facts'
import { bookChips, bookFacts, bookFormatLabel, readOn, type BookLink } from '../../../../src/router/title/facts'

// Chainsaw Man, Omniscient Reader and Mushoku Tensei's light novel as AniList answered them on 2026-12-07
const CHAINSAW_MAN = {
  titles: [{ title: 'Chainsaw Man', language: 'en' }, { title: 'Chainsaw Man', language: 'jp-en' }, { title: 'チェンソーマン', language: 'jp' }],
  type: MediaType.Manga, status: MediaStatus.Finished, chapterCount: 232, volumeCount: 24, countryOfOrigin: 'JP',
  startDate: '2018-12-03', endDate: '2026-03-25', sourceMaterial: 'ORIGINAL', genres: ['Action', 'Comedy'], tags: ['Demons'],
}
const OMNISCIENT_READER = {
  titles: [{ title: 'Omniscient Reader', language: 'en' }, { title: 'Jeonjijeok Dokja Sijeom', language: 'jp-en' }],
  type: MediaType.Manga, status: MediaStatus.Releasing, chapterCount: null, volumeCount: null, countryOfOrigin: 'KR',
  startDate: '2020-05-26', endDate: null, sourceMaterial: 'OTHER',
}
const MUSHOKU_NOVEL = {
  titles: [{ title: 'Mushoku Tensei: Jobless Reincarnation', language: 'en' }],
  type: MediaType.Novel, status: MediaStatus.Finished, chapterCount: 334, volumeCount: 26, countryOfOrigin: 'JP',
  startDate: '2014-01-23', endDate: '2022-11-25', sourceMaterial: 'ORIGINAL',
}

test('a book\'s chips are its chapters and volumes where AniList counts them, then its format and publishing status', () => {
  expect(bookChips(CHAINSAW_MAN)).toEqual(['232 Chapters', '24 Volumes', 'Manga', 'Finished'])
  expect(bookChips(OMNISCIENT_READER), 'still releasing, AniList counts nothing').toEqual(['Webtoon', 'Publishing'])
  expect(bookChips(MUSHOKU_NOVEL), 'a novel by its volumes').toEqual(['26 Volumes', 'Light Novel', 'Finished'])
  expect(bookChips({ type: MediaType.OneShot, status: MediaStatus.Finished, chapterCount: 1, volumeCount: 1 })).toEqual(['1 Chapter', '1 Volume', 'One Shot', 'Finished'])
})

test('a book\'s status is in publishing words, Cancelled and Hiatus as an anime\'s', () => {
  const status = (value: MediaStatus) => bookChips({ type: MediaType.Manga, status: value }).at(-1)
  expect([MediaStatus.Releasing, MediaStatus.Finished, MediaStatus.NotYetReleased, MediaStatus.Cancelled, MediaStatus.Hiatus].map(status))
    .toEqual(['Publishing', 'Finished', 'Not yet published', 'Cancelled', 'Hiatus'])
})

test('a manga from Korea or China reads Webtoon, and from anywhere else Manga', () => {
  expect(['KR', 'CN', 'JP', 'TW', null].map(countryOfOrigin => bookFormatLabel({ type: MediaType.Manga, countryOfOrigin })))
    .toEqual(['Webtoon', 'Webtoon', 'Manga', 'Manga', 'Manga'])
  expect(bookFormatLabel({ type: MediaType.Novel, countryOfOrigin: 'KR' }), 'a Korean novel stays a novel').toBe('Light Novel')
})

test('a book\'s facts are labelled in reading order, a count or a date AniList has not given left out', () => {
  expect(bookFacts(CHAINSAW_MAN, { locale: 'en-US' })).toEqual([
    { label: 'Format', value: 'Manga' },
    { label: 'Chapters', value: '232' },
    { label: 'Volumes', value: '24' },
    { label: 'Status', value: 'Finished' },
    { label: 'Published', value: 'Dec 3, 2018 to Mar 25, 2026' },
    { label: 'Country', value: 'Japan' },
    { label: 'Source', value: 'Original' },
    { label: 'Genres', value: ['Action', 'Comedy'], pills: 'genre' },
    { label: 'Tags', value: ['Demons'], pills: 'tag' },
  ])
  expect(bookFacts(OMNISCIENT_READER, { locale: 'en-US' })).toEqual([
    { label: 'Format', value: 'Webtoon' },
    { label: 'Status', value: 'Publishing' },
    { label: 'Published', value: 'May 26, 2020' },
    { label: 'Country', value: 'South Korea' },
    { label: 'Source', value: 'Other' },
  ])
  expect(bookFacts({}, {}, true).map(({ label }) => label), 'held, every line keeps its place').toEqual(
    ['Format', 'Chapters', 'Volumes', 'Status', 'Published', 'Country', 'Source', 'Genres', 'Tags', 'Also known as'])
  expect(bookFacts(CHAINSAW_MAN).map(({ label }) => label), 'no episode, length, season or studio').not.toEqual(expect.arrayContaining(['Episodes']))
})

test('the preview\'s line over a book\'s title names its format, its start and its chapters, a novel\'s volumes', () => {
  expect(bookLine(CHAINSAW_MAN)).toBe('Manga · Dec 3, 2018 · 232 Chapters')
  expect(bookLine(OMNISCIENT_READER)).toBe('Webtoon · May 26, 2020')
  expect(bookLine(MUSHOKU_NOVEL)).toBe('Light Novel · Jan 23, 2014 · 26 Volumes')
})

const reader = (site: string, language: string): BookLink => ({ site, url: `https://${site.toLowerCase().replaceAll(' ', '')}.example/${language}`, reads: true, language })
const page = (site: string, language: string): BookLink => ({ site, url: `https://${site.toLowerCase().replaceAll(' ', '')}.example/`, reads: false, language })
// Chainsaw Man's pages in AniList's order, shortened
const LINKS = [reader('Shonen Jump', 'ja'), reader('MANGA Plus', 'en'), reader('MANGA Plus', 'fr'), page('Official Site', 'zh'), reader('VIZ', 'en'), reader('Naver Series', 'ko'), reader('MANGA Plus', 'pt'), page('Yen Press', 'en')]
const sites = ({ reader, icons }: ReturnType<typeof readOn>) => [reader && `${reader.site} ${reader.language}`, icons.map(link => `${link.site} ${link.language}`)]

test('an unsupported link cannot hide a usable publisher edition in the same language', () => {
  const en = { ...reader('MANGA Plus', 'en'), url: 'https://mangaplus.shueisha.co.jp/titles/100196' }
  const other = reader('VIZ', 'en')
  expect(readOn([other, en], 'en-US').reader).toBe(en)
  expect(readOn([other, { ...en, language: 'fr' }], 'en-US').reader).toBe(other)
})

test('Read on is the first reader in the viewer\'s language, with every other reader and the publisher\'s pages in that language beside it', () => {
  expect(sites(readOn(LINKS, 'en-US'))).toEqual(['MANGA Plus en', ['VIZ en', 'Shonen Jump ja', 'MANGA Plus fr', 'Naver Series ko', 'MANGA Plus pt', 'Yen Press en']])
  expect(sites(readOn(LINKS, 'ja'))[0]).toBe('Shonen Jump ja')
  expect(sites(readOn(LINKS, 'fr'))[0]).toBe('MANGA Plus fr')
  expect(sites(readOn(LINKS, 'pt-BR'))[0], 'a regional language by its own').toBe('MANGA Plus pt')
})

test('no reader in the viewer\'s language, or none at all, is no Read on, its readers and pages still icons', () => {
  expect(sites(readOn(LINKS, 'sv'))).toEqual([undefined, ['Shonen Jump ja', 'MANGA Plus en', 'MANGA Plus fr', 'VIZ en', 'Naver Series ko', 'MANGA Plus pt']])
  // Mushoku Tensei's light novel: its publisher's page and its official site, in English and Japanese
  expect(sites(readOn([page('Seven Seas Entertainment', 'en'), page('Official Site', 'ja')], 'en'))).toEqual([undefined, ['Seven Seas Entertainment en']])
})
