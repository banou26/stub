// The similar consumer picks the shows it asks about from the older store's media (`findMediaForPage`), so a source's
// answer must still be written there. This test goes away with the older store.
import { expect, test, vi } from 'vite-plus/test'

// see tests/unit/worker/graph/read.test.ts: urql's CommonJS build cannot load here, and nothing below calls it
vi.mock('urql', () => ({ Client: class {}, fetchExchange: {}, mapExchange: () => ({}), getOperationName: () => undefined }))

const { makeExtractor } = await import('../../../src/worker/extractor')
const { findMediaForPage } = await import('../../../src/worker/store/db')

// Mutation: skip `upsertMedia` in the extractor's `mediaInserter` and the consumer reads nothing.
test("a source's resolved media reaches the rows the similar consumer reads", async () => {
  const media = { uri: 'spec:1', origin: 'spec', id: '1', scope: 'RUN', titles: [{ language: 'en', title: 'Spec', score: 1 }] }
  const { server } = makeExtractor({
    origin: 'spec',
    originUrl: 'https://spec.test',
    name: 'Spec',
    isApiOnly: false,
    resolvers: { Subscription: { media: { subscribe: async function* () { yield { media } } } } } as never,
  }, { responseCache: false })

  const response = await server.handleRequest(new Request('http://d/graphql', {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'text/event-stream' },
    body: JSON.stringify({ query: 'subscription { media(input: { uri: "spec:1" }) { uri titles { language title score } } }' }),
  }), {} as never)
  // the event leaves the server only once the ingest hook has awaited the inserter
  await response.text()

  expect((await findMediaForPage('spec:1')).map(row => row.uri)).toEqual(['spec:1'])
})
