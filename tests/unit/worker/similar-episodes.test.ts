// The link preview Function keeps no episode in its graph (`keepEpisodes(false)` in src/preview/index.ts), but the
// similar consumer's own answers keep theirs: a later question of the run carries the episode titles a Netflix season
// answered with, and the answer's body in the private source store's inbox carries none. Replayed through the sources'
// own ingest hook (`makeExtractor`), as the Function runs it.
import { afterAll, beforeAll, expect, test, vi } from 'vite-plus/test'

import type { SimilarMediaInput } from '../../../src/generated/schema/types.generated'
import type { Run } from '../../../src/preview/inbox'
import type { SimilarOutcome } from '../../../src/sources/similar'

// see tests/unit/worker/graph/read.test.ts: urql's CommonJS build cannot load here, and nothing below calls it
vi.mock('urql', () => ({ Client: class {}, fetchExchange: {}, mapExchange: () => ({}), getOperationName: () => undefined }))

const { makeExtractor } = await import('../../../src/worker/extractor')
const { closeGraph, enableGraph, exportAnswers, keepEpisodes, setReadStore } = await import('../../../src/worker/graph')
const { inboxLines } = await import('../../../src/preview/inbox')
const { SIMILAR_MEDIA_DOCUMENT } = await import('../../../src/worker/similar-document')
const { closeRoot, openRoot } = await import('../../../src/worker/request-context')
const { resolveSimilarRuns } = await import('../../../src/worker/similar-consumer')

const titled = (title: string) => [{ language: 'en', title, score: 1 }]
const show = (uri: string) => ({ relation: 'PART_OF', node: { uri, origin: uri.slice(0, uri.indexOf(':')), id: uri.slice(uri.indexOf(':') + 1), scope: 'CONTAINER', titles: titled('Show') } })
const RUN = { uri: 'anilist:1', origin: 'anilist', id: '1', scope: 'RUN', titles: titled('Show'), handles: [show('cr:X'), show('nf:9')] }
const SEASON = {
  uri: 'nf:9-1', origin: 'nf', id: '9-1', scope: 'RUN', titles: titled('Show'),
  episodes: ['Pilot', 'Second', 'Third'].map((title, index) => ({
    uri: `nf:9-1-${index + 1}`, origin: 'nf', id: `9-1-${index + 1}`, mediaUri: 'nf:9-1', episodeNumber: index + 1, titles: titled(title),
    descriptions: [{ language: 'en', description: `What happens in ${title}`, score: 1 }], thumbnails: [{ url: `https://nf.test/${index}.jpg` }], runtime: 1440,
  })),
}

const source = (origin: string, resolvers: object) =>
  makeExtractor({ origin, originUrl: `https://${origin}.test`, name: origin, isApiOnly: false, resolvers: { Subscription: resolvers } as never }, { responseCache: false })
const anilist = source('anilist', { media: { subscribe: async function* () { yield { media: RUN } } } })
const netflix = source('nf', { similarMedia: { subscribe: async function* () { yield { similarMedia: SEASON } } } })

/** One document through a source's server, done once its last event has left, and with it the ingest. */
const serve = async (extractor: typeof anilist, query: string, variables: object = {}) => {
  const response = await extractor.server.handleRequest(new Request('http://d/graphql', {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'text/event-stream' },
    body: JSON.stringify({ query, variables }),
  }), {} as never)
  return response.text()
}

beforeAll(async () => {
  keepEpisodes(false)
  await enableGraph(true)
  setReadStore('graph')
})
afterAll(async () => {
  keepEpisodes(true)
  setReadStore('legacy')
  await enableGraph(false)
  await closeGraph()
})

// Mutation: drop the consumer's positions from `recordAnswers`' episode rule, and Crunchyroll is never asked again; log
// the Netflix answer with its episodes, and its inbox body carries them; log its episodes whole, and each keeps its
// description, its picture and its runtime.
test('a question after a Netflix answer carries that season\'s episode titles, its inbox body none, its episodes kept for their titles alone', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  // the title the preview draws, which selects no episode
  await serve(anilist, 'subscription { media(input: { uri: "anilist:1" }) { uri titles { title } handles { relation node { uri } } } }')
  const questions: [string, SimilarMediaInput][] = []
  const ask = async (origin: string, input: SimilarMediaInput): Promise<SimilarOutcome> => {
    questions.push([origin, input])
    if (origin !== 'nf') return { outcome: 'refused', reason: 'null' }
    await serve(netflix, SIMILAR_MEDIA_DOCUMENT, { input: { showId: input.showId } })
    return { outcome: 'answered', media: SEASON }
  }
  const root = openRoot('MEDIA')
  try {
    await resolveSimilarRuns('anilist:1', root, { ask, implemented: origin => origin === 'cr' || origin === 'nf' })
    await resolveSimilarRuns('anilist:1', root, { ask, implemented: origin => origin === 'cr' || origin === 'nf' })
  } finally {
    closeRoot(root.rootId)
  }

  expect(questions.map(([origin, input]) => [origin, input.episodeTitles])).toEqual([
    ['cr', []],
    ['nf', []],
    ['cr', ['Pilot', 'Second', 'Third']],
  ])
  const run: Run = { run: 'anilist:1', handles: [], settled: true, fetchedAt: '2026-12-11T00:00:00.000Z', writer: { by: 'stub-preview', stub: '0', commit: '0' }, regionOf: () => null }
  const season = inboxLines(await exportAnswers(), run).find(line => line.index.source === 'nf')
  expect(season?.body.selection).toEqual(['id', 'origin', 'scope', 'titles', 'uri'])
  expect(season?.body.body).toBe(JSON.stringify({ ...SEASON, episodes: undefined }))
  const kept = (await exportAnswers()).filter(answer => answer.kind === 'episode')
  expect(kept.map(answer => [answer.uri, answer.selection]), 'an episode kept for its title alone').toEqual(
    SEASON.episodes.map(episode => [episode.uri, ['episodeNumber', 'id', 'mediaUri', 'origin', 'titles', 'uri']])
  )
})
