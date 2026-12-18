// Breaking Bad as TVmaze and Watchmode answered its search on 2026-10-13, each cut to the show and its
// minisodes, and The Last of Us cut to the show. Watchmode's series record names the whole show, as
// TVmaze's does, and both carry its IMDb id, so each show is one card; series.fkn.app listed a second,
// thinner `ag:(watchmode:03173903)` beside Breaking Bad's.
import { afterAll, beforeAll, expect, test } from 'vite-plus/test'

import * as tvmaze from '../../../../src/sources/tvmaze/extractor'
import { makeMedia, makeMovieEpisode, sameAs } from '../../../../src/sources/utils'
import * as watchmode from '../../../../src/sources/watchmode/extractor'
import { startGraph } from '../../../../src/worker/graph'
import { closeGraph } from '../../../../src/worker/graph/engine'
import { ingestAnswers } from '../../../../src/worker/graph/ingest'
import { episodesOf, resolveMedia } from '../../../../src/worker/graph/read'
import { resetPassState, runPlugins } from '../../../../src/worker/graph/plugins/runner'
import { DEFAULT_PLUGINS } from '../../../../src/worker/graph/scheduler'
import TVMAZE from '../../../fixtures/tvmaze/search-breaking-bad.json'
import TVMAZE_TLOU from '../../../fixtures/tvmaze/search-the-last-of-us.json'
import WATCHMODE from '../../../fixtures/watchmode/search-breaking-bad.json'
import WATCHMODE_TLOU from '../../../fixtures/watchmode/search-the-last-of-us.json'
import INCEPTION_DETAILS from '../../sources/watchmode/__fixtures__/title-details-01182444.json'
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

type Named = { title: string, score: number }
type Drawn = { url: string, score: number }
const card = async (uri: string) => {
  const page = await resolveMedia(uri) as unknown as { titles: Named[], covers: Drawn[], startDate?: string | null }
  return { members: await members(uri), titles: page.titles, covers: page.covers, startDate: page.startDate }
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
  const before = await Promise.all(cards.map(card))
  expect(before.map(each => [each.titles.length > 0, each.covers.length > 0, Boolean(each.startDate)]), 'control: every field compared is there')
    .toEqual(cards.map(() => [true, true, true]))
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
  expect(await Promise.all(cards.map(card))).toEqual(before)
})

// Inception (2010) opened by its address where nobody searched for it: Netflix and JustWatch (0.2 each) build their rows
// as their sources do, beside Watchmode's details, recorded 2026-10-13 before posters were read and given the poster the
// 2026-12-18 answers name, 342 px wide. Watchmode's name and poster lead at its 0.25, as its search hit's do once seen, so
// an address opens as a search shows it. A film's one episode holds the watch page's picture.
test('Inception opened by its address alone leads with Watchmode\'s name and poster, and its episode keeps its pictures', async () => {
  const netflixTitle = makeMedia({ origin: 'nf', id: '70131314', url: 'https://www.netflix.com/title/70131314' })
  const netflix = makeMedia({
    origin: 'nf', id: '70131314', url: netflixTitle.url, score: 0.2, type: 'MOVIE', categories: ['MOVIE'],
    titles: [{ language: 'en', title: 'Inception, as Netflix names it', score: 0.2 }],
    covers: [{ url: 'https://occ.nflxso.net/inception.jpg', score: 0.2 }],
  })
  netflix.episodes = [makeMovieEpisode(netflix, { url: 'https://www.netflix.com/watch/70131314', score: 0.2 })]
  const justWatch = makeMedia({
    origin: 'jw', id: '99001', url: 'https://www.justwatch.com/us/movie/inception', score: 0.2, type: 'MOVIE', categories: ['MOVIE'],
    handles: [sameAs(netflixTitle)],
    titles: [{ language: 'en', title: 'Inception, as JustWatch names it', score: 0.2 }],
    covers: [{ url: 'https://images.justwatch.com/poster/1/s592/inception.jpg', score: 0.2 }],
    startDate: '2010-07-16',
  })
  justWatch.episodes = [makeMovieEpisode(justWatch, { score: 0.2 })]
  const poster = 'https://cdn.watchmode.com/posters/01182444_poster_w342.jpg'
  const details = { result: { data: { json: { title: { ...INCEPTION_DETAILS.result.data.json.title, poster } } } } }
  const context = { fetch: async () => ({ json: async () => [details] }) }
  const { value } = await (watchmode.resolvers as any).Subscription.media.subscribe(undefined, { input: { uri: 'watchmode:01182444' } }, context).next()
  expect([value.media.titles[0]?.title, value.media.covers[0]?.url], 'control: the answer names the film and its poster').toEqual(['Inception', poster])

  await ingestAnswers(await Promise.all([netflix, justWatch, value.media].map(row => answer('media', JSON.parse(JSON.stringify(row))))))
  resetPassState()
  const report = await runPlugins(DEFAULT_PLUGINS, { reason: 'manual' }, { audit: true })
  expect(report.runs.filter(run => run.failed).map(run => `${run.id}: ${run.failed}`)).toEqual([])

  const page = await resolveMedia('nf:70131314') as unknown as { _id: string }
  const film = await card('nf:70131314')
  expect(film.members, 'control: one card').toEqual(['jw:99001', 'nf:70131314', 'watchmode:01182444'])
  expect([
    film.titles.map(({ title, score }) => `${title} ${score}`),
    film.covers.map(({ url, score }) => `${url} ${score}`),
    film.startDate,
  ]).toEqual([
    ['Inception 0.25', 'Inception, as JustWatch names it 0.2', 'Inception, as Netflix names it 0.2'],
    [`${poster} 0.25`, 'https://images.justwatch.com/poster/1/s592/inception.jpg 0.2', 'https://occ.nflxso.net/inception.jpg 0.2'],
    '2010-07-16',
  ])
  const episodes = await episodesOf(page._id) as unknown as { thumbnails: { url: string }[], titles: { title: string }[] }[]
  expect(episodes.map(episode => [episode.thumbnails.map(thumbnail => thumbnail.url), episode.titles.map(title => title.title)])).toEqual([[
    ['https://images.justwatch.com/poster/1/s592/inception.jpg', 'https://occ.nflxso.net/inception.jpg'],
    ['Inception, as JustWatch names it', 'Inception, as Netflix names it'],
  ]])
})
