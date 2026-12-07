// The source names and icons a page draws (`originPage`), driven through the app's own resolver over the graph's
// `Origin` rows: answered in the order asked, filtered, and answered again when a later row lands.
import { afterAll, afterEach, describe, expect, test, vi } from 'vite-plus/test'

import { closeGraph } from '../../../../src/worker/graph/engine'
import { ingestAnswers } from '../../../../src/worker/graph/ingest'
import { answer } from '../graph/plugins/fixtures'

// the sources the subscription fans out to: one that never answers, since urql's CommonJS build cannot load here
vi.mock('../../../../src/worker/extractor', () => ({
  extractors: [{ client: { subscription: () => ({ subscribe: () => ({ unsubscribe: () => {} }) }) } }],
}))

const { resolvers } = await import('../../../../src/worker/resolvers/origin/index')

type Origin = { id: string, isApiOnly: boolean }
const origin = (id: string, isApiOnly: boolean) => ({ id, url: `https://${id}.test`, name: id, icon: null, color: null, isApiOnly })
const SITE = origin('site', false)
const API = origin('api', true)

const closers: (() => void)[] = []
const open = (ids: string[], filters?: ('IS_API_ONLY' | 'IS_NOT_API_ONLY')[]) => {
  const controller = new AbortController()
  const ctx = { request: { signal: controller.signal }, params: { query: 'Q', variables: {} } }
  const answers = (resolvers.Subscription.originPage.subscribe as any)(undefined, { input: { ids, filters } }, ctx) as AsyncGenerator<Origin[]>
  closers.push(() => { controller.abort(); void answers.return(undefined as never) })
  return async () => (await answers.next()).value!.map(({ id }) => id)
}

afterEach(() => {
  while (closers.length) closers.pop()!()
})

afterAll(async () => {
  await closeGraph()
})

describe('the origin page', { timeout: 5_000 }, () => {
  // Mutation: answer the rows as the engine returns them rather than in the order of `ids`, or invert a filter.
  test('answers the ids in the order asked, a repeated one twice, and keeps what every filter allows', async () => {
    await ingestAnswers([await answer('origin', SITE), await answer('origin', API)])

    expect(await open(['api', 'site', 'nobody', 'api'])()).toEqual(['api', 'site', 'api'])
    expect(await open(['api', 'site'], ['IS_NOT_API_ONLY'])()).toEqual(['site'])
    expect(await open(['api', 'site'], ['IS_API_ONLY'])()).toEqual(['api'])
    expect(await open(['api', 'site'], ['IS_API_ONLY', 'IS_NOT_API_ONLY'])()).toEqual([])
  })

  // A plugin's origin has no seed: its row lands only once the ingest has its answer.
  // Mutation: drop the ingest's `origin:changed` and this page never answers again, so the test times out. End the
  // listener's loop after its first wake and the second row answers without itself.
  test('answers again each time a later origin row lands', async () => {
    await ingestAnswers([await answer('origin', SITE)])
    const next = open(['site', 'plugin', 'other'])
    expect(await next()).toEqual(['site'])

    const second = next()
    await ingestAnswers([await answer('origin', origin('plugin', false))])
    expect(await second).toEqual(['site', 'plugin'])

    const third = next()
    await ingestAnswers([await answer('origin', origin('other', false))])
    expect(await third).toEqual(['site', 'plugin', 'other'])
  })
})
