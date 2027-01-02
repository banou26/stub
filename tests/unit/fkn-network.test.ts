import { networkOf } from '@fkn/package-manifest'
import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { getDomain } from 'tldts'
import { expect, test } from 'vite-plus/test'

import seasons from '../../src/generated/anime-seasons'
import { primeSignInUrl, primeSiteFor } from '../../src/sources/amazon/session'
import { ANILIST_LOGIN_URL, ANILIST_SESSION_URL } from '../../src/sources/anilist/session'
import { builtInSources } from '../../src/sources/built-in'
import { MANGA_PLUS_HOSTS } from '../../src/sources/reading/manga-plus'
import { providers } from '../../src/sources/publishers/providers'
import { READING_SITES } from '../../src/sources/reading/sites'
import { PICTURES } from '../../src/sources/webtoon/extractor'
import { pages } from '../../src/sources/webtoon/pages'
import { PICTURES as NAVER_PICTURES } from '../../src/sources/naver/extractor'
import { CRUNCHYROLL_LOGIN_URL, CRUNCHYROLL_SESSION_URL } from '../../src/sources/crunchyroll/session'
import { serviceLogo } from '../../src/sources/justwatch/logos'
import { MAL_LOGIN_URL, MAL_SESSION_URL } from '../../src/sources/mal/session'
import { createTapasLoginAdapter, createTapasUnlockAdapter, TAPAS_SESSION_URL } from '../../src/sources/tapas/session'
import { SIMKL_LOGIN_URL, SIMKL_SESSION_URL, SIMKL_SIGN_OUT_DOMAINS } from '../../src/sources/simkl/session'
import { TRAKT_LOGIN_URL, TRAKT_SESSION_URL } from '../../src/sources/trakt/session'
import { historyEntry, historyMedia, SHARDS } from '../../src/sources/offline/history'
import { loadShard } from '../../src/sources/offline/history-shards'
import { seasonMedia, type ManamiRecord } from '../../src/sources/offline/normalize'
import { DIRECT_FETCH_ORIGINS } from '../../src/worker/direct-fetch'
import { answer } from '../fake-fetch'

// HOR-1183: inside fkn.app stub reaches only the sites its fkn.network names, read here as fkn-sign reads it before
// signing a release
const { fkn } = JSON.parse(readFileSync(fileURLToPath(new URL('../../package.json', import.meta.url)), 'utf-8'))
const network = networkOf(fkn, name => getDomain(name, { allowPrivateDomains: true }) === null)
const hostOf = (url: string) => new URL(url).hostname
const unlisted = (hosts: Iterable<string>) => [...new Set(hosts)].filter(host => !network.hosts.includes(host))
const TAPAS_EPISODE = 'en.solo_leveling_comic-2099909'

test('AnimeThemes supplies credits and version metadata without direct video access', () => {
  expect(network.hosts).toContain('graphql.animethemes.moe')
  expect(network.hosts).not.toContain('v.animethemes.moe')
})

// the owner's answer of 2026-11-20: FKN's package searches and lookups on npm stay outside the rule
test('every entry is a site fkn-sign accepts and keeps, none an FKN page and neither of npm\'s', () => {
  expect(network.problems).toEqual([])
  // APP-1350: inside fkn.app a trailer is FTube mounted as a package, so no website is framed there
  expect(network.frames).toEqual([])
  expect(network.hosts).not.toContain('www.youtube.com')
  expect([...network.hosts, ...network.frames].sort()).toEqual([...fkn.network].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)))
  expect(network.hosts).not.toContain('registry.npmjs.org')
  expect(network.hosts).not.toContain('unpkg.com')
})

// Settings draws every built-in source's icon on anime.fkn.app, which asks them all
test('names every host stub asks from the browser, every source icon it draws and every sign-in page it opens', () => {
  const needed = [
    ...MANGA_PLUS_HOSTS,
    ...providers.map(site => site.host),
    'www.nfb.ca', 'www.onf.ca', 'upload.wikimedia.org',
    ...[...DIRECT_FETCH_ORIGINS].map(hostOf),
    ...builtInSources.flatMap(({ icon }) => icon && !icon.startsWith('data:') ? [hostOf(icon)] : []),
    hostOf(serviceLogo('nf')!),
    ...SIMKL_SIGN_OUT_DOMAINS,
    ...[SIMKL_LOGIN_URL, SIMKL_SESSION_URL, ANILIST_LOGIN_URL, ANILIST_SESSION_URL, CRUNCHYROLL_LOGIN_URL, CRUNCHYROLL_SESSION_URL, MAL_LOGIN_URL, MAL_SESSION_URL, TRAKT_LOGIN_URL, TRAKT_SESSION_URL].map(hostOf),
    // Tapas's log in and unlock windows start on tapas.io, its session frame too; Facebook's and Google's hosts are the
    // windows' domains alone, crossed only inside them, as Trakt's Google host is
    ...[createTapasLoginAdapter(TAPAS_EPISODE).entryUrl, createTapasUnlockAdapter(TAPAS_EPISODE).entryUrl, TAPAS_SESSION_URL].map(hostOf),
    ...['US', 'GB', 'DE', 'JP', 'FR'].map(country => hostOf(primeSignInUrl(primeSiteFor(country)))),
  ]
  expect(unlisted(needed)).toEqual([])
})

/** The hosts of every picture the recorded lists of a reading platform (tests/fixtures/<family>) name. */
const picturesIn = <List>(family: string, picturesOf: (list: List) => string[]) => {
  const folder = fileURLToPath(new URL(`../fixtures/${family}`, import.meta.url))
  return readdirSync(folder).filter(file => file.endsWith('.json'))
    .flatMap(file => picturesOf(JSON.parse(readFileSync(`${folder}/${file}`, 'utf-8')) as List).map(hostOf))
}

// a book's page asks each reading site for its chapters, and draws each chapter's picture from WEBTOON's and Naver's
// picture hosts or from the one Tapas's and the shared reader's lists name, recorded in every window of their fixtures
test('names every reading site stub asks and every host it draws a chapter\'s picture from', () => {
  const shared = picturesIn('gigaviewer', (rows: { thumbnail_uri: string }[]) => rows.map(row => row.thumbnail_uri))
  const tapas = picturesIn('tapas', (list: { data: { episodes: { thumb_url: string }[] } }) => list.data.episodes.map(row => row.thumb_url))
  expect([shared.length > 50, tapas.length], 'the control: the windows are read').toEqual([true, 19])
  expect(unlisted([...READING_SITES.map(site => site.host), hostOf(PICTURES), hostOf(NAVER_PICTURES), ...shared, ...tapas])).toEqual([])
})

// stub's own reader reads a WEBTOON chapter's page and draws its pictures, on the chapters recorded (tests/fixtures/webtoon/pages)
test('names every host stub\'s reader reads a chapter\'s page from and draws its pictures from', async () => {
  const hosts = new Set<string>()
  let pictures = 0
  for (const id of ['en.2154-315', 'en.2154-316', 'fr.2175-315', 'zh.2089-315', 'th.2106-315', 'de.2582-309', 'es.2208-315', 'id.2109-315', 'en.95-653', 'en.485-1']) {
    const chapter = await pages(id, async input => {
      const url = input instanceof Request ? input.url : String(input)
      hosts.add(hostOf(url))
      return (await answer(url))!
    })
    for (const { url } of chapter.kind === 'pictures' ? chapter.pictures : []) hosts.add(hostOf(url))
    pictures += chapter.kind === 'pictures' ? chapter.pictures.length : 0
  }
  expect(pictures, 'the control: every chapter is read').toBe(1466)
  expect(unlisted(hosts)).toEqual([])
})

// the owner's answer of 2026-11-21: remote plugin packages hand stub each source icon as a data url, so the list does not grow
test('keeps third-party plugin icon hosts out of fkn.network', () => {
  const disallowed = ['source-icon.example', 'cdn.plugin-source.test']
  expect(network.hosts.filter(host => disallowed.includes(host))).toEqual([])
})

// manami takes each picture from whichever source supplied it, so the shipped data names hosts no source asks
test('names every host the offline data built for this release draws a cover or banner from', async () => {
  const media = Object.values((seasons as { seasons: Record<string, ManamiRecord[]> }).seasons).flat().flatMap(record => seasonMedia(record) ?? [])
  for (let shard = 0; shard < SHARDS; shard++) {
    for (const key of Object.keys((await loadShard('dump', shard))?.records ?? {})) {
      const entry = await historyEntry(key, loadShard, false)
      if (entry) media.push(historyMedia(entry, []))
    }
  }
  const images = media.flatMap(({ covers, banners }) => [...covers, ...banners].map(({ url }) => url))
  expect(images.length, 'control: the data has to be built for this to prove anything').toBeGreaterThan(10_000)
  expect(unlisted(images.map(hostOf))).toEqual([])
})
