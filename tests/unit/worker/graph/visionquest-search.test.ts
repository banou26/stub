// APP-1339 (searching "VisionQuest" shows the same show twice). JustWatch's answer to the search on 2026-12-13, cut as
// tests/unit/sources/justwatch/series-film-entry.test.ts tells, beside the series as TVmaze lists a show, made from
// its ids that day. JustWatch's film entry for the series names no id of any catalogue, so nothing joins it to the
// series, and stub.fkn.app's search page drew the two as two cards.
import { afterAll, beforeAll, expect, test } from 'vite-plus/test'

import type { ClusterCard } from '../../../../src/worker/graph/plugins/fields'
import type { Media } from '../../../../src/generated/schema/types.generated'

import { resolvers } from '../../../../src/sources/justwatch/extractor'
import { enableGraph } from '../../../../src/worker/graph'
import { closeGraph } from '../../../../src/worker/graph/engine'
import { ingestAnswers } from '../../../../src/worker/graph/ingest'
import { pageClusters } from '../../../../src/worker/graph/read'
import { resetPassState, runPlugins } from '../../../../src/worker/graph/plugins/runner'
import { DEFAULT_PLUGINS } from '../../../../src/worker/graph/scheduler'
import { sortPage } from '../../../../src/worker/store/filter'
import VISIONQUEST from '../../../fixtures/justwatch/visionquest-search.json'
import { answer, media, sameAs, title } from './plugins/fixtures'

const SEARCH = { search: 'VisionQuest' }

const justwatch = async () => {
  const context = {
    findAggregatedMedia: async () => null,
    listenForMediaChanges: async function* () {},
    fetch: async () => ({ json: async () => VISIONQUEST }),
  }
  const { value } = await (resolvers.Subscription as any).mediaPage.subscribe(undefined, { input: SEARCH }, context).next()
  return JSON.parse(JSON.stringify(value.mediaPage.nodes)) as Record<string, unknown>[]
}

const TVMAZE = media('tvmaze:64950', {
  scope: 'CONTAINER',
  categories: ['SERIES'],
  titles: [title('en', 'VisionQuest', 0.2)],
  startDate: '2026-10-13',
  handles: [sameAs(media('imdb:tt23112594', { scope: 'CONTAINER' }))],
})

let page: { uri: string, title: string, startDate: string }[] = []

beforeAll(async () => {
  await enableGraph(true)
  const rows = [...await justwatch(), TVMAZE]
  await ingestAnswers(await Promise.all(rows.map(row => answer('media', row, 'MEDIA_PAGE'))))
  resetPassState()
  const report = await runPlugins(DEFAULT_PLUGINS, { reason: 'manual' }, { audit: true })
  expect(report.runs.filter(run => run.failed).map(run => `${run.id}: ${run.failed}`)).toEqual([])
  const uris = rows.map(row => String(row.uri))
  const cards = await sortPage(await pageClusters(uris) as unknown as (Media & ClusterCard)[], SEARCH, uris, 'stub')
  page = cards.map(card => ({ uri: card.uri, title: (card.titles[0] as { title: string }).title, startDate: String(card.startDate) }))
}, 300_000)

afterAll(async () => { await closeGraph() })

test('the search page draws one VisionQuest card, the series', () => {
  expect(page.filter(card => card.title === 'VisionQuest').map(card => card.uri)).toEqual(['ag:(imdb:tt23112594,tvmaze:64950)'])
})

test('each Vision Quest film keeps a card of its own', () => {
  const films = page.filter(card => card.title === 'Vision Quest').sort((one, other) => one.startDate.localeCompare(other.startDate))
  expect(films.map(card => [card.uri, card.startDate])).toEqual([
    ['ag:(jw:127962)', '1985-02-15'],
    ['ag:(jw:1300422)', '2020-01-01'],
    ['ag:(jw:1640345)', '2026-06-23'],
  ])
})
