// Breaking Bad as TVmaze and Watchmode answered its search on 2026-10-13, each cut to the show and its
// minisodes, and The Last of Us cut to the show. Watchmode's series record names the whole show, as
// TVmaze's does, and both carry its IMDb id, so each show is one card; series.fkn.app listed a second,
// thinner `ag:(watchmode:03173903)` beside Breaking Bad's.
import { afterAll, beforeAll, expect, test } from 'vite-plus/test'

import * as tvmaze from '../../../../src/sources/tvmaze/extractor'
import * as watchmode from '../../../../src/sources/watchmode/extractor'
import { startGraph } from '../../../../src/worker/graph'
import { closeGraph } from '../../../../src/worker/graph/engine'
import { ingestAnswers } from '../../../../src/worker/graph/ingest'
import { resolveMedia } from '../../../../src/worker/graph/read'
import { resetPassState, runPlugins } from '../../../../src/worker/graph/plugins/runner'
import { DEFAULT_PLUGINS } from '../../../../src/worker/graph/scheduler'
import TVMAZE from '../../../fixtures/tvmaze/search-breaking-bad.json'
import TVMAZE_TLOU from '../../../fixtures/tvmaze/search-the-last-of-us.json'
import WATCHMODE from '../../../fixtures/watchmode/search-breaking-bad.json'
import WATCHMODE_TLOU from '../../../fixtures/watchmode/search-the-last-of-us.json'
import TLOU_DETAILS from '../../sources/watchmode/__fixtures__/title-details-01564613.json'
import { answer } from './plugins/fixtures'

const search = async (source: { resolvers: unknown }, body: unknown) => {
  const context = {
    findAggregatedMedia: async () => null,
    listenForMediaChanges: async function* () {},
    fetch: async () => ({ ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) }),
  }
  const { value } = await (source.resolvers as any).Subscription.mediaPage.subscribe(undefined, { input: { search: 'breaking bad' } }, context).next()
  return value.mediaPage.nodes as { uri: string }[]
}

beforeAll(async () => {
  await startGraph()
  const rows = [
    ...await search(tvmaze, TVMAZE), ...await search(watchmode, WATCHMODE),
    ...await search(tvmaze, TVMAZE_TLOU), ...await search(watchmode, WATCHMODE_TLOU),
  ]
  expect(rows.map(row => row.uri).sort()).toEqual([
    'tvmaze:169', 'tvmaze:27845', 'tvmaze:46562', 'watchmode:01564613', 'watchmode:03173903', 'watchmode:03317920',
  ])
  await ingestAnswers(await Promise.all(rows.map(row => answer('media', row as never, 'MEDIA_PAGE'))))
  resetPassState()
  const report = await runPlugins(DEFAULT_PLUGINS, { reason: 'manual' }, { audit: true })
  expect(report.runs.filter(run => run.failed).map(run => `${run.id}: ${run.failed}`)).toEqual([])
}, 300_000)

afterAll(async () => { await closeGraph() })

const members = async (uri: string) => {
  const page = await resolveMedia(uri) as { handles: { relation: string, node: { uri: string } }[] } | undefined
  return page?.handles.filter(handle => handle.relation === 'SAME_AS').map(handle => handle.node.uri).sort()
}

test('each Watchmode show is one card with the TVmaze show of the same IMDb id', async () => {
  expect(await members('tvmaze:169')).toEqual(['imdb:tt0903747', 'tmdb:1396', 'tvmaze:169', 'watchmode:03173903'])
  expect(await members('tvmaze:27845')).toEqual(['imdb:tt2387761', 'tmdb:337563', 'tvmaze:27845', 'watchmode:03317920'])
})

test('The Last of Us, a show whose Watchmode id starts 01, is one card with TVmaze\'s', async () => {
  expect(await members('tvmaze:46562')).toEqual(['imdb:tt3581920', 'tmdb:100088', 'tvmaze:46562', 'watchmode:01564613'])
})

// the details the page asks once opened name the show, its year and its links, beside the search hit's same name and year
test('The Last of Us\'s own details, read after its search, leave every card as it was', async () => {
  const cards = ['tvmaze:169', 'tvmaze:27845', 'tvmaze:46562']
  const before = await Promise.all(cards.map(members))
  const context = { fetch: async () => ({ json: async () => [TLOU_DETAILS] }) }
  const { value } = await (watchmode.resolvers as any).Subscription.media.subscribe(undefined, { input: { uri: 'watchmode:01564613' } }, context).next()
  expect([value.media.titles.map((title: { title: string }) => title.title), value.media.startDate], 'control: the answer names the show').toEqual([['The Last of Us'], '2023'])
  const links = (value.media.handles as { node: { uri: string } }[]).map(handle => handle.node.uri)
  const linked = async () => ((await resolveMedia('tvmaze:46562')) as unknown as { handles: { node: { uri: string } }[] }).handles.map(handle => handle.node.uri)
  expect(links.length, 'control: the answer links the show elsewhere').toBeGreaterThan(0)
  expect(await linked()).not.toEqual(expect.arrayContaining(links))

  await ingestAnswers([await answer('media', JSON.parse(JSON.stringify(value.media)))])
  resetPassState()
  const report = await runPlugins(DEFAULT_PLUGINS, { reason: 'manual' }, { audit: true })
  expect(report.runs.filter(run => run.failed).map(run => `${run.id}: ${run.failed}`)).toEqual([])
  expect(await linked(), 'control: the details were taken in').toEqual(expect.arrayContaining(links))
  expect(await Promise.all(cards.map(members))).toEqual(before)
})
