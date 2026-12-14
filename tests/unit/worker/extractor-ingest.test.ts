// The similar consumer picks the shows it asks about from the graph's source tables (`similarRows`), so a source's answer
// must be there, through the answer log, once its event has left the server.
import { afterAll, expect, test, vi } from 'vite-plus/test'

// see tests/unit/worker/graph/read.test.ts: urql's CommonJS build cannot load here, and nothing below calls it
vi.mock('urql', () => ({ Client: class {}, fetchExchange: {}, mapExchange: () => ({}), getOperationName: () => undefined }))

const { makeExtractor } = await import('../../../src/worker/extractor')
const { closeGraph, startGraph } = await import('../../../src/worker/graph')
const { similarRows } = await import('../../../src/worker/graph/read')

afterAll(async () => {
  await closeGraph()
})

// Mutation: drop the `recordAnswers` call from the extractor's `ingestPlugin` and the consumer reads nothing.
test("a source's resolved media reaches the rows the similar consumer reads", async () => {
  await startGraph()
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
  // the event leaves the server only once the ingest hook has awaited the answer log, and with it the ingest
  await response.text()

  expect((await similarRows('spec:1')).rows.map(row => row.uri)).toEqual(['spec:1'])
})

// Mutation: drop the await in ingestPlugin. The subscription can then emit a page before its
// batch reaches Answer. Read the table directly here, since exportAnswers would flush it for us.
test('a listing event leaves the source with its media and episode answers already in the log', async () => {
  const { graphReady } = await import('../../../src/worker/graph/schema')
  await startGraph()
  const { query } = await graphReady()
  const nodes = ['2', '3'].map(id => ({
    uri: 'spec:' + id, origin: 'spec', id, scope: 'RUN',
    episodes: [{ uri: 'spec:' + id + '-1', origin: 'spec', id: id + '-1', mediaUri: 'spec:' + id, episodeNumber: 1 }],
  }))
  const { server } = makeExtractor({
    origin: 'spec', originUrl: 'https://spec.test', name: 'Spec', isApiOnly: false,
    resolvers: { Subscription: { mediaPage: { subscribe: async function* () { yield { mediaPage: { nodes } } } } } } as never,
  }, { responseCache: false })
  const response = await server.handleRequest(new Request('http://d/graphql', {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'text/event-stream' },
    body: JSON.stringify({ query: 'subscription { mediaPage(input: {}) { nodes { uri episodes { uri } } } }' }),
  }), {} as never)
  const payload = await response.text()
  expect(payload).not.toContain('"errors"')
  expect(payload).toContain('spec:3-1')
  const rows = await query("MATCH (a:Answer {origin: 'spec'}) RETURN a.uri AS uri, a.kind AS kind")
  expect(rows.filter(row => row.uri !== 'spec:1').map(row => row.kind + ' ' + row.uri).sort())
    .toEqual(['episode spec:2-1', 'episode spec:3-1', 'media spec:2', 'media spec:3'])
})
