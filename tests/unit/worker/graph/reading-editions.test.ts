/**
 * A book's ids on a reading platform: what the engine joins and what it refuses, on hand-built rows.
 *
 * A reading origin names a book, so a video naming one of its ids is refused like a video naming a manga.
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

const clusterOf = async (uri: string) =>
  (await rowsOf(
    `MATCH (m:Media {uri: $uri})-[:MEMBER_OF]->(c:Cluster)<-[:MEMBER_OF]-(other:Media)
     RETURN other.uri AS uri ORDER BY uri`,
    { uri }
  )).map(row => String(row.uri))

beforeAll(async () => {
  await enableGraph(true)
  await ingestAnswers([
    // an anime naming an Omniscient Reader edition, which only the WEBTOON origin says is a book
    await answer('media', media('kitsu:9', {
      type: 'TV', categories: ['ANIME', 'SERIES'], titles: [title('en', 'Nine')],
      handles: [sameAs(media('webtoon:en.2154'))],
    })),
  ])
  const report = await runPlugins([profilePlugin, directPlugin, aggregatePlugin], { reason: 'manual' })
  expect(report.runs.filter(run => run.failed)).toEqual([])
})

afterAll(async () => {
  await closeGraph()
})

test('a video naming a reading platform\'s id is refused cross-medium, and stays apart from it', async () => {
  expect(await linksOf('kitsu:9')).toEqual(['kitsu:9 webtoon:en.2154 refused cross-medium'])
  expect(await clusterOf('kitsu:9')).toEqual(['kitsu:9'])
})
