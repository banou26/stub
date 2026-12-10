/**
 * A book's ids on a reading platform: what the engine joins and what it refuses, on hand-built rows.
 *
 * One book has several ids on one platform, an edition per language and a series per part, so two of them in one
 * cluster do not disagree. Two works still never join through one: their AniList ids do. And a reading origin names a
 * book, so a video naming one of its ids is refused like a video naming a manga.
 */
import { afterAll, beforeAll, expect, test } from 'vite-plus/test'

import { enableGraph } from '../../../../src/worker/graph'
import { closeGraph } from '../../../../src/worker/graph/engine'
import { ingestAnswers } from '../../../../src/worker/graph/ingest'
import { aggregatePlugin } from '../../../../src/worker/graph/plugins/aggregate'
import { directPlugin } from '../../../../src/worker/graph/plugins/direct'
import { profilePlugin } from '../../../../src/worker/graph/plugins/profile'
import { runPlugins } from '../../../../src/worker/graph/plugins/runner'
import { answer, media, rowsOf, sameAs, title } from './plugins/fixtures'

const linksOf = async (uri: string) =>
  (await rowsOf(
    `MATCH (a:Media)-[l:LINK]->(b:Media) WHERE l.kind = 'SAME_AS' AND (a.uri = $uri OR b.uri = $uri)
     RETURN a.uri AS fromUri, b.uri AS toUri, l.status AS status, l.reason AS reason ORDER BY fromUri, toUri`,
    { uri }
  )).map(row => `${String(row.fromUri)} ${String(row.toUri)} ${String(row.status)} ${String(row.reason)}`)

// Omniscient Reader's seven WEBTOON editions and its Naver Webtoon one, Chainsaw Man's two parts on Shonen Jump+ and Solo
// Leveling's Tapas series, as AniList links them, the last beside a WEBTOON id made up by hand
const EDITIONS = ['en.2154', 'th.2106', 'zh.2089', 'es.2208', 'fr.2175', 'de.2582', 'id.2109'].map(id => `webtoon:${id}`)
const NAVER = 'naver:ko.747269'
const PARTS = ['ja.e10834108156650024834', 'ja.e3270375685341574016'].map(id => `jumpplus:${id}`)
const SOLO_LEVELING = ['tapas:en.solo_leveling_comic', 'webtoon:en.9001']

const manga = (uri: string, name: string, claims: string[]) => media(uri, {
  type: 'MANGA', categories: ['MANGA'], titles: [title('en', name)], handles: claims.map(claim => sameAs(media(claim))),
})

const clusterOf = async (uri: string) =>
  (await rowsOf(
    `MATCH (m:Media {uri: $uri})-[:MEMBER_OF]->(c:Cluster)<-[:MEMBER_OF]-(other:Media)
     RETURN other.uri AS uri ORDER BY uri`,
    { uri }
  )).map(row => String(row.uri))

beforeAll(async () => {
  await enableGraph(true)
  await ingestAnswers([
    await answer('media', manga('anilist:119257', 'Omniscient Reader', [NAVER, ...EDITIONS])),
    await answer('media', manga('anilist:105778', 'Chainsaw Man', PARTS)),
    await answer('media', manga('anilist:105398', 'Solo Leveling', SOLO_LEVELING)),
    // a platform's own answer naming its other part, as one answer for a work in two parts does
    await answer('media', manga('anilist:903', 'Nine hundred and three', ['jumpplus:ja.e6', 'jumpplus:ja.e7'])),
    await answer('media', manga('jumpplus:ja.e6', 'Part one', ['jumpplus:ja.e7'])),
    // two works naming one edition
    await answer('media', manga('anilist:500', 'Five hundred', ['webtoon:en.500'])),
    await answer('media', manga('anilist:501', 'Five hundred and one', ['webtoon:en.500'])),
    // an anime naming an Omniscient Reader edition, which only the WEBTOON origin says is a book, one naming Solo
    // Leveling's Tapas series, and one naming Omniscient Reader's Naver Webtoon title
    await answer('media', media('kitsu:9', {
      type: 'TV', categories: ['ANIME', 'SERIES'], titles: [title('en', 'Nine')],
      handles: [sameAs(media('webtoon:en.2154'))],
    })),
    await answer('media', media('kitsu:10', {
      type: 'TV', categories: ['ANIME', 'SERIES'], titles: [title('en', 'Ten')],
      handles: [sameAs(media('tapas:en.solo_leveling_comic'))],
    })),
    await answer('media', media('kitsu:11', {
      type: 'TV', categories: ['ANIME', 'SERIES'], titles: [title('en', 'Eleven')],
      handles: [sameAs(media(NAVER))],
    })),
  ])
  const report = await runPlugins([profilePlugin, directPlugin, aggregatePlugin], { reason: 'manual' })
  expect(report.runs.filter(run => run.failed)).toEqual([])
})

afterAll(async () => {
  await closeGraph()
})

test('a book\'s seven editions on one platform, and its edition on another, are one cluster, with no disagreeing ids', async () => {
  expect(await clusterOf('anilist:119257')).toEqual(['anilist:119257', NAVER, ...EDITIONS].sort())
  expect((await linksOf('anilist:119257')).filter(link => !link.endsWith('active asserted'))).toEqual([])
  const [cluster] = await rowsOf('MATCH (m:Media {uri: \'anilist:119257\'})-[:MEMBER_OF]->(c:Cluster) RETURN c.anomalies AS anomalies')
  expect(String(cluster!.anomalies)).toBe('[]')
})

test('and so are a work\'s two parts on one platform', async () => {
  expect(await clusterOf('anilist:105778')).toEqual(['anilist:105778', ...PARTS].sort())
})

test('and a book on two platforms, one of them Tapas', async () => {
  expect(await clusterOf('anilist:105398')).toEqual(['anilist:105398', ...SOLO_LEVELING].sort())
  expect((await linksOf('anilist:105398')).filter(link => !link.endsWith('active asserted'))).toEqual([])
})

test('a part naming the work\'s other part is the same work, not a disagreement', async () => {
  expect(await clusterOf('anilist:903')).toEqual(['anilist:903', 'jumpplus:ja.e6', 'jumpplus:ja.e7'])
  expect((await linksOf('jumpplus:ja.e6')).filter(link => !link.endsWith('active asserted'))).toEqual([])
  const [cluster] = await rowsOf('MATCH (m:Media {uri: \'anilist:903\'})-[:MEMBER_OF]->(c:Cluster) RETURN c.anomalies AS anomalies')
  expect(String(cluster!.anomalies)).toBe('[]')
})

test('two works naming one edition stay two', async () => {
  expect(await clusterOf('anilist:500')).not.toContain('anilist:501')
  expect(await clusterOf('anilist:501')).not.toContain('anilist:500')
})

test('a video naming a reading platform\'s id is refused cross-medium, and stays apart from it', async () => {
  expect(await linksOf('kitsu:9')).toEqual(['kitsu:9 webtoon:en.2154 refused cross-medium'])
  expect(await clusterOf('kitsu:9')).toEqual(['kitsu:9'])
  expect(await linksOf('kitsu:10')).toEqual(['kitsu:10 tapas:en.solo_leveling_comic refused cross-medium'])
  expect(await clusterOf('kitsu:10')).toEqual(['kitsu:10'])
  expect(await linksOf('kitsu:11')).toEqual([`kitsu:11 ${NAVER} refused cross-medium`])
  expect(await clusterOf('kitsu:11')).toEqual(['kitsu:11'])
})
