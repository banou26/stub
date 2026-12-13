// APP-1339 (searching "VisionQuest" shows the same show twice). JustWatch's answer to stub's own search body for
// "VisionQuest" on 2026-12-13, its US catalogue's five hits cut to the fields read and each offer list to its first
// offer: the series ts369641, the film tm2994954 JustWatch keeps beside it and never merged (no IMDb id, no offer, and
// the series' title, year and description word for word), and three other works named Vision Quest, of 1985, of 2026
// with an IMDb id and of 2020 with none. Japan's catalogue answered the series and the 1985 film again, and is left out.
import { expect, test } from 'vite-plus/test'

import { resolvers } from '../../../../src/sources/justwatch/extractor'
import { applyMediaFilters } from '../../../../src/worker/store/filter'
import VISIONQUEST from '../../../fixtures/justwatch/visionquest-search.json'

const context = (answer: unknown) => ({
  findAggregatedMedia: async () => null,
  listenForMediaChanges: async function* () {},
  fetch: async (url: string) => {
    if (url !== 'https://apis.justwatch.com/graphql') throw new Error(`fixture has no route for ${url}`)
    return { json: async () => answer }
  },
})

// the cards stub.fkn.app draws from JustWatch's answer, as uri and title
const cards = async (input: Record<string, unknown>, answer: unknown) => {
  const { value } = await (resolvers.Subscription as any).mediaPage.subscribe(undefined, { input }, context(answer)).next()
  return applyMediaFilters(value.mediaPage.nodes, input, 'stub').map((media: any) => [media.uri, media.titles[0]?.title])
}

const search = (answer: unknown = VISIONQUEST) => cards({ search: 'VisionQuest' }, answer)
// the titles of 2026, films and shows alike, which a home row or a genre answers the same way
const ofTheYear = (answer: unknown = VISIONQUEST) => cards({ seasonYear: 2026 }, answer)

// the recorded answer with the series' hit, the film's, or both changed
const made = (change: (series: any, film: any) => void) => {
  const answer = structuredClone(VISIONQUEST)
  const [series, film] = answer.data.popularTitles.edges.map(edge => edge.node)
  change(series, film)
  return answer
}

const keepsTheFilm = async (answer: unknown) => {
  expect(await search(answer)).toContainEqual(['jw:2994954', 'VisionQuest'])
  expect(await ofTheYear(answer)).toEqual([['jw:369641', 'VisionQuest'], ['jw:2994954', 'VisionQuest'], ['jw:1640345', 'Vision Quest']])
}

// JustWatch's search draws no show, which has no season to be, so the series' one card is the one the catalogues listing
// its seasons draw
test('a search for VisionQuest leaves out the film JustWatch keeps beside the series, and keeps each Vision Quest film', async () => {
  expect(await search()).toEqual([
    ['jw:127962', 'Vision Quest'],
    ['jw:1640345', 'Vision Quest'],
    ['jw:1300422', 'Vision Quest'],
  ])
})

test('the titles of 2026 draw VisionQuest once, as the series, beside the 2026 Vision Quest', async () => {
  expect(await ofTheYear()).toEqual([['jw:369641', 'VisionQuest'], ['jw:1640345', 'Vision Quest']])
})

test('a film of the series\' name and year with a description of its own keeps its card', async () => {
  await keepsTheFilm(made((_, film) => { film.content.shortDescription = 'Another work of the same name.' }))
})

test('a film naming an IMDb id keeps its card, whatever it shares with the series', async () => {
  await keepsTheFilm(made((_, film) => { film.content.externalIds.imdbId = 'tt0000001' }))
})

test('a film with an offer in either country keeps its card, whatever it shares with the series', async () => {
  for (const list of ['offers', 'extraOffers']) {
    await keepsTheFilm(made((_, film) => { film[list] = [{ monetizationType: 'FLATRATE', package: { shortName: 'dnp' } }] }))
  }
})

test('a film and a series sharing no description keep their two cards', async () => {
  for (const none of ['', ' ', null]) {
    await keepsTheFilm(made((series, film) => { series.content.shortDescription = none; film.content.shortDescription = none }))
  }
})

test('a series naming no IMDb id leaves the film its card', async () => {
  await keepsTheFilm(made(series => { series.content.externalIds.imdbId = null }))
})

test('a film of another year keeps its card', async () => {
  const answer = made((_, film) => { film.content.originalReleaseYear = 2027 })
  expect(await search(answer)).toContainEqual(['jw:2994954', 'VisionQuest'])
})

test('a film and a series of no year keep their two cards', async () => {
  const answer = made((series, film) => { series.content.originalReleaseYear = null; film.content.originalReleaseYear = null })
  expect(await search(answer)).toContainEqual(['jw:2994954', 'VisionQuest'])
})

const uris = async (cards: Promise<unknown[][]>) => (await cards).map(([uri]) => uri)

test('a show repeating the series keeps its card, only a film being left out', async () => {
  expect(await uris(ofTheYear(made((_, film) => { film.objectType = 'SHOW' })))).toContain('jw:2994954')
})

test('a film repeating a film naming an IMDb id keeps its card, only a series leaving it out', async () => {
  expect(await uris(search(made(series => { series.objectType = 'MOVIE' })))).toEqual(expect.arrayContaining(['jw:369641', 'jw:2994954']))
})

// a viewer may hold the film's own address, which still opens its page: JustWatch answers the film's node with the
// fields of its hit, and the show of its number, which there is none of, with null (2026-12-13)
test('the film\'s own address still opens the film', async () => {
  const film = VISIONQUEST.data.popularTitles.edges[1]!.node
  const nodes = {
    ...context(undefined),
    fetch: async (_url: string, init: { body: string }) =>
      ({ json: async () => ({ data: { node: JSON.parse(init.body).variables.nodeId === film.id ? film : null } }) }),
  }
  const { value } = await (resolvers.Subscription as any).media.subscribe(undefined, { input: { uri: 'ag:(jw:2994954)', slug: 'visionquest' } }, nodes).next()
  expect([value.media.uri, value.media.type, value.media.titles[0].title]).toEqual(['jw:2994954', 'MOVIE', 'VisionQuest'])
})

// JustWatch's schema calls a title a string, and a hit with none must not cost the answer its other cards
test('a hit with no title leaves the answer drawn as before', async () => {
  const uris = (cards: unknown[][]) => cards.map(([uri]) => uri)
  const noSeriesTitle = made(series => { series.content.title = null })
  expect(uris(await search(noSeriesTitle))).toEqual(['jw:2994954', 'jw:127962', 'jw:1640345', 'jw:1300422'])
  expect(uris(await ofTheYear(noSeriesTitle))).toEqual(['jw:369641', 'jw:2994954', 'jw:1640345'])
  const noFilmTitle = made((_, film) => { film.content.title = null })
  expect(uris(await search(noFilmTitle))).toEqual(['jw:2994954', 'jw:127962', 'jw:1640345', 'jw:1300422'])
  expect(uris(await ofTheYear(noFilmTitle))).toEqual(['jw:369641', 'jw:2994954', 'jw:1640345'])
})

test('the titles are compared whole, after trimming and case folding', async () => {
  const uris = async (title: string) => (await search(made((_, film) => { film.content.title = title }))).map(([uri]) => uri)
  expect(await uris(' visionquest ')).not.toContain('jw:2994954')
  expect(await uris('Vision Quest')).toContain('jw:2994954')
})
