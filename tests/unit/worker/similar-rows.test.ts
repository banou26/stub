// The rows the similar consumer reads off the graph (`similarRows` in src/worker/graph/read.ts), on shapes the recorded
// season holds none of. Each case lands its answers as the worker does and reads the questions the consumer puts.
import { afterAll, afterEach, beforeAll, beforeEach, expect, test, vi } from 'vite-plus/test'

import type { Media } from '../../../src/generated/schema/types.generated'
import type { SimilarOutcome } from '../../../src/sources/similar'

import { makeMedia, partOf, sameAs } from '../../../src/sources/utils'
import { closeGraph, setGraphEnabled } from '../../../src/worker/graph/engine'
import { writeAskClaim } from '../../../src/worker/graph/ingest'
import { resolveMedia, setReadStore } from '../../../src/worker/graph/read'
import { closeRoot, openRoot, type RequestContext } from '../../../src/worker/request-context'
import { resetSimilarAsks, resolveSimilarRuns } from '../../../src/worker/similar-consumer'
import { joinInGraph, land, resetStores } from './land'

const row = (uri: string, titles: string[], fields: Partial<Omit<Media, 'handles'>> & { handles?: Media['handles'] } = {}) =>
  makeMedia({
    origin: uri.slice(0, uri.indexOf(':')),
    id: uri.slice(uri.indexOf(':') + 1),
    ...fields,
    titles: titles.map(title => ({ language: 'en', title, score: 1 })),
  })

const bare = (uri: string) => row(uri, [])

const episode = (uri: string, mediaUri: string, title: string, episodeNumber = 1) => ({
  uri,
  origin: uri.slice(0, uri.indexOf(':')),
  id: uri.slice(uri.indexOf(':') + 1),
  mediaUri,
  titles: [{ language: 'en', title, score: 1 }],
  episodeNumber,
}) as unknown as NonNullable<Media['episodes']>[number]

/** The run: AniList's season, hung off Crunchyroll's show, with one episode. */
const RUN = row('anilist:1', ['Show'], {
  startDate: '2026-07-04',
  handles: [partOf(row('cr:X', ['Show']))],
  episodes: [episode('anilist:1-1', 'anilist:1', 'Alpha')],
})
const run = (...handles: Media['handles']) => ({ ...RUN, handles: [...RUN.handles, ...handles] })

const implemented = (origin: string) => ['cr', 'jw', 'nf'].includes(origin)

let root: RequestContext

/** What the consumer asks on the page at `address`, each question declined so nothing is claimed. */
const asked = async (address: string) => {
  const ask = vi.fn(async (_origin: string, _input: unknown): Promise<SimilarOutcome> => ({ outcome: 'declined', reason: 'ceiling' }))
  await resolveSimilarRuns(address, root, { ask, implemented })
  return ask.mock.calls.map(([origin, input]) => {
    const { showId, titles, episodeCount, episodeTitles } = input as Record<string, unknown>
    return { origin, showId, titles, episodeCount, episodeTitles }
  })
}

beforeAll(() => {
  setGraphEnabled(true)
  setReadStore('graph')
})
afterAll(async () => {
  setReadStore('legacy')
  setGraphEnabled(false)
  await closeGraph()
})
beforeEach(async () => {
  await resetStores()
  resetSimilarAsks()
  root = openRoot('MEDIA')
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(() => {
  closeRoot(root.rootId)
  vi.restoreAllMocks()
})

// Netflix lists its own seasons as `INCLUDES` of the show, which is no containment the run states.
// Mutation: let `INCLUDES` join in `similarRows`, and Netflix is asked about its show.
test('an INCLUDES claim hangs the run off nothing', async () => {
  await land(
    run(sameAs(row('nf:9-1', ['Show']))),
    row('nf:9', ['Show'], { scope: 'CONTAINER', handles: [{ relation: 'INCLUDES', node: bare('nf:9-1') }] }),
  )

  expect((await asked('anilist:1')).map(question => question.origin)).toEqual(['cr'])
})

// Two sources naming one uri nobody has described are two rows apart, as `pendingClaims` keeps them in the older store.
// Mutation: read a uri its identity alone describes as a row, and Kitsu's other run joins with its episode.
test('a uri only identity fields describe joins no rows', async () => {
  await land(
    run(sameAs(bare('mal:1'))),
    row('kitsu:7', ['Show'], { handles: [sameAs(bare('mal:1'))], episodes: [episode('kitsu:7-1', 'kitsu:7', 'Elsewhere')] }),
  )

  expect((await asked('anilist:1')).map(question => question.episodeTitles)).toEqual([['Alpha']])
})

// AniList's node for Kitsu's row lands first, Kitsu's own answer after it: the fields fold in that order, the longer list
// staying and the later count winning.
// Mutation: read the owner's answer alone, and the titles AniList gave are lost; fold the node last, and the count is 13.
test('a row two sources describe folds both, in the order they answered', async () => {
  await land({ ...run(sameAs(row('kitsu:2', ['Node Title A', 'Node Title B'], { episodeCount: 13 }))), startDate: null })
  await land(row('kitsu:2', ['Show'], { episodeCount: 12 }))

  expect(await asked('anilist:1')).toMatchObject([{ origin: 'cr', titles: ['Show', 'Node Title A', 'Node Title B'], episodeCount: 12 }])
})

// The other way round: Kitsu's own answer says 12, AniList's node in a later answer says 13.
// Mutation: fold every claim node before the owner's fields, and the count is 12.
test('a later answer\'s node folds over the owner\'s count', async () => {
  await land(row('kitsu:2', ['Show'], { episodeCount: 12 }))
  await land({ ...run(sameAs(row('kitsu:2', ['Show'], { episodeCount: 13 }))), startDate: null })

  expect(await asked('anilist:1')).toMatchObject([{ origin: 'cr', episodeCount: 13 }])
})

// Netflix's own answer says RUN, AniList's node for it says CONTAINER: the row is a show, which the run hangs off.
// Mutation: read an owned row's scope off its owner's answer alone, and the show joins the run as a run of its own.
test('another source\'s CONTAINER stamp makes an owned row a show', async () => {
  await land(row('nf:9', ['Show']), run(sameAs(row('nf:9', ['Show'], { scope: 'CONTAINER' }))))

  expect((await asked('anilist:1')).map(question => [question.origin, question.showId])).toEqual([['cr', 'X'], ['nf', '9']])
})

// A book's description says nothing of a row, and a claim whose node is a book joins nothing: the older store took
// neither (`legacyKept`).
// Mutation: drop the medium rule from `similarRows`, both halves, and the manga joins the run with its title.
test('a node describing a book joins no run', async () => {
  await land(run(sameAs(row('anilist:2', ['Show: The Manga'], { type: 'MANGA' }))))

  expect((await asked('anilist:1')).map(question => question.titles)).toEqual([['Show']])
})

// Mutation: drop the rule from the claims alone, and the row joins with its title.
test('a claim whose node is a book joins no row its own source answers as a video', async () => {
  await land(run(sameAs(row('mal:2', ['Show: The Manga'], { type: 'MANGA' }))), row('mal:2', ['Show: The Manga']))

  expect((await asked('anilist:1')).map(question => question.titles)).toEqual([['Show']])
})

// Mutation: drop the rule from the descriptions alone, and the row is read with the book's title.
test('a row its own source answers as a book is read off its other descriptions', async () => {
  await land(run(sameAs(row('anilist:3', ['Show: The Movie']))))
  await land(row('anilist:3', ['Show: The Manga'], { type: 'MANGA' }))

  expect((await asked('anilist:1')).map(question => question.titles)).toEqual([['Show', 'Show: The Movie']])
})

// A book answer's own claims join nothing, even where another source describes the book's uri as a video: the older
// store dropped the book row whole, with its handles. Each address asks what the older store's rows ask.
// Mutation: follow a claim whose own answer is a book, and Kitsu's run joins Simkl's, each asked with the other's titles.
test('a claim a book answer makes joins no rows', async () => {
  await land(
    row('anilist:901', ['Side Comic'], { type: 'MANGA', handles: [sameAs(bare('kitsu:77'))] }),
    row('kitsu:77', ['Side Story'], { type: 'TV', startDate: '2021-01-01', episodeCount: 12, handles: [partOf(row('cr:GSIDE', ['Side Story']))] }),
    row('simkl:55', ['Side Comic Anime'], { type: 'TV', startDate: '2021-01-01', handles: [sameAs(row('anilist:901', ['Side Comic'])), partOf(row('nf:99', ['Side Comic Anime']))] }),
  )
  const comic = [{ origin: 'nf', showId: '99', titles: ['Side Comic Anime', 'Side Comic'], episodeCount: undefined }]

  expect(await asked('anilist:901')).toMatchObject(comic)
  expect(await asked('simkl:55')).toMatchObject(comic)
  expect(await asked('ag:(anilist:901,kitsu:77)')).toMatchObject(comic)
  expect(await asked('kitsu:77')).toMatchObject([{ origin: 'cr', showId: 'GSIDE', titles: ['Side Story'], episodeCount: 12 }])
})

// IMDb is the one origin whose every id is a show; a Trakt row a source does not stamp is a run.
// Mutation: read Trakt, TheTVDB and Paramount as shows too (the graph's `SHOW_LEVEL_ORIGINS`), and its title is lost.
test('a Trakt row is a run unless its source says it is a show', async () => {
  await land(run(sameAs(row('trakt:show-1', ['Show (Trakt)']))))

  expect((await asked('anilist:1')).map(question => question.titles)).toEqual([['Show', 'Show (Trakt)']])
})

// The consumer's own `PART_OF` is a fact of the graph's alone: the rows it reads never took one.
// Mutation: follow it in `similarRows`, and Crunchyroll is asked about a show only the claim names.
test('the consumer\'s own PART_OF claim hangs the run off nothing', async () => {
  await land(RUN, row('cr:X-S1', ['Show'], { scope: 'CONTAINER' }))
  await writeAskClaim({
    fromUri: 'anilist:1',
    toUri: 'cr:X-S1',
    kind: 'PART_OF',
    claimer: 'cr',
    targetScope: 'CONTAINER',
    node: { uri: 'cr:X-S1', origin: 'cr', id: 'X-S1', scope: 'CONTAINER', titles: [{ title: 'Show' }] },
  })

  expect((await asked('anilist:1')).map(question => question.showId)).toEqual(['X'])
})

// A long series sends the first 200 of its episode titles as the older store listed them: the rows in the order they were
// described, each one's episodes by number, a number's titles together. Kitsu's row is described first, as the older
// store's union also lists it. The recorded season has no run with more than 200 episode titles.
// Mutation: sort the titles, and the 200 are Chapter 1, Chapter 10, Chapter 100 and on; list the rows one after the
// other, and the 200 are Kitsu's alone.
test('more than 200 episode titles send the first 200 by number', async () => {
  const numbers = Array.from({ length: 205 }, (_, index) => index + 1)
  await land(row('kitsu:7', ['Show'], { handles: [sameAs(bare('anilist:1'))], episodes: numbers.map(n => episode(`kitsu:7-${n}`, 'kitsu:7', `Chapter ${n}`, n)) }))
  await land({ ...RUN, episodes: numbers.map(n => episode(`anilist:1-${n}`, 'anilist:1', `Episode ${n}`, n)) })

  expect((await asked('anilist:1'))[0]?.episodeTitles).toEqual(numbers.slice(0, 100).flatMap(n => [`Chapter ${n}`, `Episode ${n}`]))
})

// A recording, or a plugin, can carry Netflix's echo of the address with no stamp: the graph reads the echo off the id
// space Netflix never publishes (`provenanceOf` in src/worker/graph/ingest.ts), so it vouches for nothing, as the stamped
// one does, and the season titled for another show stays out.
// Mutation: drop that reading from the ingest, and Netflix's season is kept and its show asked.
test('an unstamped echo reads as the stamped one', async () => {
  const season = (stamp: object) => row('nf:9-1', ['Unrelated'], {
    handles: [{ ...sameAs(bare('anilist:1')), ...stamp }, partOf(row('nf:9', ['Unrelated']))],
  })
  await land(RUN, season({ provenance: 'address' }))
  const stamped = await asked('anilist:1')
  await resetStores()
  resetSimilarAsks()
  await land(RUN, season({}))

  expect(stamped).toMatchObject([{ origin: 'cr', titles: ['Show'] }])
  expect(await asked('anilist:1')).toEqual(stamped)
})

// A show's address reads its earliest attached run, which is also the run the page draws for it.
// Mutation: take the latest run in `similarRows`, and the question carries season 3's title.
test('a show address reads its earliest run, the one its page draws', async () => {
  await land(
    row('anilist:1', ['Show Season 3'], { startDate: '2026-07-04', handles: [partOf(row('cr:X', ['Show']))] }),
    row('anilist:5', ['Show'], { startDate: '2020-01-04', handles: [partOf(row('cr:X', ['Show']))] }),
  )
  await joinInGraph()

  expect(await asked('cr:X')).toMatchObject([{ origin: 'cr', showId: 'X', titles: ['Show'] }])
  expect((await resolveMedia('cr:X'))?.uri).toBe('ag:(anilist:5)')
})
