import { readFileSync } from 'node:fs'
import { expect, test } from 'vite-plus/test'

import { READING_SITES } from '../../../../src/sources/reading/sites'

const siteOf = (origin: string) => READING_SITES.find(site => site.origin === origin)!

const idOf = (origin: string, url: string) => {
  const { pathname, search } = new URL(url)
  return siteOf(origin).idPattern.exec(pathname + search)?.[1]
}

/** The links AniList answered for a work, recorded with its single media answer. */
const linksOf = (file: string): string[] =>
  (JSON.parse(readFileSync(new URL(`../anilist/__fixtures__/${file}`, import.meta.url), 'utf-8')) as {
    data: { Media: { externalLinks: { url: string }[] } }
  }).data.Media.externalLinks.map(link => link.url)

test('one row per site: WEBTOON, Tapas, Naver Webtoon and the eleven sites of the shared Japanese reader', () => {
  expect(READING_SITES.map(site => `${site.origin} ${site.family} ${site.host}`)).toEqual([
    'webtoon webtoon m.webtoons.com',
    'tapas tapas tapas.io',
    'naver naver comic.naver.com',
    'jumpplus gigaviewer shonenjumpplus.com',
    'comicdays gigaviewer comic-days.com',
    'sundaywebry gigaviewer www.sunday-webry.com',
    'tonarinoyj gigaviewer tonarinoyj.jp',
    'comicaction gigaviewer comic-action.com',
    'kuragebunch gigaviewer kuragebunch.com',
    'comiczenon gigaviewer comic-zenon.com',
    'magcomi gigaviewer magcomi.com',
    'comictrail gigaviewer comic-trail.com',
    'feelweb gigaviewer feelweb.jp',
    'ichicomi gigaviewer ichicomi.com',
  ])
  expect(new Set(READING_SITES.map(site => site.name)).size).toBe(14)
  expect(READING_SITES.every(site => site.types.join() === 'MANGA,ONE_SHOT')).toBe(true)
})

test('stub\'s own reader shows chapters from WEBTOON, Tapas and Naver Webtoon, as one long strip, and every other site is read on its own pages', () => {
  expect(READING_SITES.flatMap(site => site.reads ? [`${site.origin} ${site.reads}`] : [])).toEqual(['webtoon strip', 'tapas strip', 'naver strip'])
})

test('WEBTOON reads the title number of each of Omniscient Reader\'s seven editions', () => {
  const webtoon = READING_SITES.find(site => site.origin === 'webtoon')!
  // AniList links the site's www host, and stub asks its m host
  const links = linksOf('anilist-webtoon-119257.json').filter(url => webtoon.linkHosts!.includes(new URL(url).host))
  expect(links.map(url => idOf('webtoon', url))).toEqual(['2154', '2106', '2089', '2208', '2175', '2582', '2109'])
  expect(READING_SITES.filter(site => site.linkHosts).map(site => site.origin), 'every other site is linked on the host stub asks alone').toEqual(['webtoon', 'naver'])
})

test('a site of the shared reader reads an episode link, and no volume or detail page', () => {
  expect(linksOf('anilist-manga-105778.json').flatMap(url => new URL(url).host === 'shonenjumpplus.com' ? [idOf('jumpplus', url)] : []))
    .toEqual(['10834108156650024834', '3270375685341574016'])
  expect(idOf('jumpplus', 'https://shonenjumpplus.com/volume/3270375685313427890')).toBeUndefined()
  expect(idOf('sundaywebry', 'https://www.sunday-webry.com/detail.php?title_id=1056')).toBeUndefined()
})

test('Tapas reads a series\' slug, with or without its info page, and no episode or other page', () => {
  expect(linksOf('anilist-webtoon-105398.json').flatMap(url => new URL(url).host === 'tapas.io' ? [idOf('tapas', url)] : [])).toEqual(['solo-leveling-comic'])
  expect(['https://tapas.io/series/Lets-Play-official', 'https://tapas.io/series/villains-are-destined-to-die?x=1'].map(url => idOf('tapas', url))).toEqual(['Lets-Play-official', 'villains-are-destined-to-die'])
  // hand-made: an episode, the series list, and a slug holding a character no recorded slug does
  expect(['https://tapas.io/episode/2095753', 'https://tapas.io/series/', 'https://tapas.io/series/solo_leveling', 'https://tapas.io/series/solo.leveling/info'].map(url => idOf('tapas', url))).toEqual([undefined, undefined, undefined, undefined])
})

test('Naver Webtoon reads the title id of Omniscient Reader\'s list page, on its host and its mobile one', () => {
  const naver = siteOf('naver')
  const links = linksOf('anilist-webtoon-119257.json').filter(url => naver.linkHosts!.includes(new URL(url).host))
  expect(links.map(url => idOf('naver', url))).toEqual(['747269'])
  expect(naver.linkHosts).toEqual([naver.host, `m.${naver.host}`])
  // hand-made: another page of the same work, and an amateur work's list
  expect(['https://comic.naver.com/webtoon/detail?titleId=747269&no=1', 'https://comic.naver.com/challenge/list?titleId=812354'].map(url => idOf('naver', url))).toEqual([undefined, undefined])
})
