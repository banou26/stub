// A tvmaze id is a SHOW id: '52279' is every season of Mushoku Tensei at once, and it was fuzzy merged
// into season 1's cluster on the live site while season 3 asserted sameness through it. Only the
// '-s<n>' form names one run. So the bare row, the search row and the show's imdb handle all go out
// scoped CONTAINER, and the store keeps them out of every run's identity space.
//
// Which season a media or a `similarMedia` caller means is decided by the shared picker over what the
// embedded episode list says about every season: its size, its earliest airdate, its episode titles.
import { expect, test } from 'vite-plus/test'

import { resolvers } from '../../../../src/sources/tvmaze/extractor'

const API = 'https://api.tvmaze.com'

// season 1 aired 2021-01-01 and 02, season 2 2022-01-01 to 03, season 3 2023-01-01
const episode = (season: number, number: number) => ({ id: season * 100 + number, name: `S${season}E${number}`, season, number, airdate: `20${20 + season}-01-${String(number).padStart(2, '0')}` })

const SHOW = {
  id: 52279,
  url: 'https://www.tvmaze.com/shows/52279/mushoku-tensei-jobless-reincarnation',
  name: 'Mushoku Tensei: Jobless Reincarnation',
  premiered: '2021-01-11',
  externals: { imdb: 'tt13303712' },
  rating: { average: 7.7 },
  _embedded: { episodes: [episode(1, 1), episode(1, 2), episode(2, 1), episode(2, 2), episode(2, 3), episode(3, 1)] },
}

// seasons 2 and 3 both premiere in 2023, so a year cannot name either
const SHARED_YEAR_SHOW = {
  ...SHOW,
  id: 52281,
  _embedded: { episodes: SHOW._embedded.episodes.map(episode => ({ ...episode, airdate: episode.airdate.replace('2022', '2023') })) },
}

// a show tvmaze lists with NO episodes yet, so no season can be named for it
const EMPTY_SHOW = { id: 99, name: 'Announced Show', premiered: null, externals: { imdb: null }, _embedded: { episodes: [] } }
const ANIME_SHOW = { ...SHOW, id: 52280, genres: ['Anime'] }

// The Simpsons Specials, whose seasons TVmaze numbers by the year they aired (2021 to 2026, read 2026-11-10)
const YEAR_SHOW = {
  id: 56220,
  name: 'The Simpsons Specials',
  premiered: '2021-05-04',
  externals: { imdb: null },
  _embedded: {
    episodes: [
      { id: 1, name: 'Maggie Simpson in The Force Awakens from Its Nap', season: 2021, number: 1, airdate: '2021-05-04' },
      { id: 2, name: 'The Good, the Bart, and the Loki', season: 2021, number: 2, airdate: '2021-07-07' },
      { id: 3, name: 'When Billie Met Lisa', season: 2022, number: 1, airdate: '2022-04-22' },
    ],
  },
}

// the address once another source has answered, which is when the aggregated media has a run to pick by
const LINKED = 'ag:(anilist:108465,tvmaze:52279)'

// One season carrying each shape tvmaze publishes: an `airdate` naming a DAY, an `airstamp` naming an
// INSTANT beside it, an episode with neither, and one with no `airtime` whose `airstamp` is a made-up
// noon. A day and an instant render differently on purpose (utils/release-date.ts formats a bare
// YYYY-MM-DD in UTC and a timestamp where the viewer is), so the shape tvmaze meant is the shape that
// has to come out.
const DATED_SHOW = {
  id: 77,
  name: 'Dated Show',
  premiered: '2021-01-11',
  externals: { imdb: null },
  _embedded: {
    episodes: [
      { id: 771, name: 'a day', season: 1, number: 1, airdate: '2021-01-11' },
      { id: 772, name: 'a day and an instant', season: 1, number: 2, airdate: '2021-01-18', airtime: '15:30', airstamp: '2021-01-18T15:30:00+09:00' },
      { id: 773, name: 'no date at all', season: 1, number: 3, airdate: null },
      { id: 774, name: 'TBA', season: 1, number: 4, airdate: '2021-02-01' },
      // The Diplomat 4x1 on Netflix, measured 2026-10-18
      { id: 775, name: 'a day with no time', season: 1, number: 5, airdate: '2026-10-15', airtime: '', airstamp: '2026-10-15T12:00:00+00:00' },
    ],
  },
}

// misses are COLLECTED rather than thrown: `api` swallows a rejection with `.catch(() => undefined)`,
// so a drifted fixture would return no media and fail on a line that says nothing about the fixture.
const context = (misses: string[], known?: unknown) => ({
  key: () => undefined,
  fetch: async (url: string) => {
    if (url.startsWith(`${API}/shows/52279?embed=episodes`)) return { ok: true, status: 200, json: async () => SHOW }
    if (url.startsWith(`${API}/shows/52281?embed=episodes`)) return { ok: true, status: 200, json: async () => SHARED_YEAR_SHOW }
    if (url.startsWith(`${API}/shows/99?embed=episodes`)) return { ok: true, status: 200, json: async () => EMPTY_SHOW }
    if (url.startsWith(`${API}/shows/52280?embed=episodes`)) return { ok: true, status: 200, json: async () => ANIME_SHOW }
    if (url.startsWith(`${API}/shows/77?embed=episodes`)) return { ok: true, status: 200, json: async () => DATED_SHOW }
    if (url.startsWith(`${API}/shows/56220?embed=episodes`)) return { ok: true, status: 200, json: async () => YEAR_SHOW }
    // TVmaze's own answer for a show it does not have
    if (url.startsWith(`${API}/shows/404?embed=episodes`)) return { ok: false, status: 404, json: async () => ({ name: 'Not Found', message: '', code: 0, status: 404 }) }
    if (url.startsWith(`${API}/search/shows?q=`)) return { ok: true, status: 200, json: async () => [{ show: SHOW }] }
    misses.push(url)
    return { ok: false, status: 404, json: async () => ({}) }
  },
  // what the aggregated media already knows, if anything; the listener ends at once so nothing waits
  findAggregatedMedia: async () => known,
  listenForMediaChanges: async function* () {},
}) as never

type Row = {
  uri: string
  scope?: string
  titles: { title: string }[]
  episodes: unknown[]
  seasons?: { number: number, uri: string }[]
  handles: { relation: string, node: { uri: string, scope?: string } }[]
}

const mediaOrNull = async (uri: string, known?: unknown): Promise<Row | null> => {
  const misses: string[] = []
  const subscribe = (resolvers.Subscription as any).media.subscribe
  const { value } = await subscribe(undefined, { input: { uri } }, context(misses, known)).next()
  expect(misses, 'the fixture has drifted: these urls had no route').toEqual([])
  return value?.media ?? null
}

const mediaFor = async (uri: string, known?: unknown): Promise<Row> => {
  const media = await mediaOrNull(uri, known)
  expect(media, 'the media itself must exist for its scope to mean anything').not.toBeNull()
  return media!
}

const searchRows = async (): Promise<Row[]> => {
  const misses: string[] = []
  const subscribe = (resolvers.Subscription as any).mediaPage.subscribe
  const { value } = await subscribe(undefined, { input: { search: 'mushoku' } }, context(misses)).next()
  expect(misses, 'the fixture has drifted: these urls had no route').toEqual([])
  return value.mediaPage.nodes
}

type Ask = { showId: string, startDate?: string, titles?: string[], episodeCount?: number, episodeTitles?: string[] }

const askSeason = async (input: Ask): Promise<Row | null> => {
  const misses: string[] = []
  const subscribe = (resolvers.Subscription as any).similarMedia.subscribe
  const { value } = await subscribe(undefined, { input }, context(misses)).next()
  expect(misses, 'the fixture has drifted: these urls had no route').toEqual([])
  return value?.similarMedia ?? null
}

test('a season-scoped media is a RUN', async () => {
  const media = await mediaFor('tvmaze:52279-s3')

  expect(media.uri).toBe('tvmaze:52279-s3')
  expect(media.scope).toBe('RUN')
})

test('the imdb handle is the SHOW\'s id, so it is a CONTAINER even on a run', async () => {
  const media = await mediaFor('tvmaze:52279-s3')

  const imdb = media.handles.find(handle => handle.node.uri === 'imdb:tt13303712')
  expect(imdb, 'the fixture carries an imdb external, so the handle must be minted').toBeDefined()
  expect(imdb!.node.scope).toBe('CONTAINER')
})

test('a search row carries the bare show id and is a CONTAINER', async () => {
  const rows = await searchRows()

  expect(rows.map(row => row.uri)).toEqual(['tvmaze:52279'])
  expect(rows[0]!.scope).toBe('CONTAINER')
  expect(rows[0]!.handles.map(handle => handle.node.scope)).toEqual(['CONTAINER'])
})

// tvmaze rates out of ten (7.7) and averageScore is a whole percent, an Int: the unscaled 7.7 failed the
// whole answer with "Int cannot represent non-integer value" on a live "frieren" search (2026-10-10)
test('a rating out of ten becomes a whole percent, on a search row and on a media', async () => {
  const [row] = await searchRows() as (Row & { averageScore?: number })[]
  const media = await mediaFor('tvmaze:52279-s3') as Row & { averageScore?: number }

  expect(row!.averageScore).toBe(77)
  expect(media.averageScore).toBe(77)
})

// getMedia hands back the bare id when the show has no season to pick (no episodes at all), so the
// media path can mint a show-level row too, and it has to say so.
test('a media-path row that falls back to the bare show id is a CONTAINER', async () => {
  const media = await mediaFor('tvmaze:99')

  expect(media.uri).toBe('tvmaze:99')
  expect(media.scope).toBe('CONTAINER')
})

// asked with a listener that never ends, so a source that waits for another's evidence is caught waiting
const askOwn = async (uri: string) => {
  const misses: string[] = []
  let listened = false
  const waiting = Object.assign(context(misses) as object, {
    listenForMediaChanges: async function* (_: unknown, options?: { abortSignal?: AbortSignal }) {
      listened = true
      await new Promise(resolve => options?.abortSignal?.addEventListener('abort', resolve))
      yield
    },
  })
  const { value } = await (resolvers.Subscription as any).media.subscribe(undefined, { input: { uri } }, waiting).next()
  expect(misses).toEqual([])
  return { listened, media: (value?.media ?? null) as Row | null }
}

// HOR-1003. A TVmaze search card or a shared link opens an address naming TVmaze alone. Nothing else in it can name a
// run, yet the source waited for one and then refused the show, so Game of Thrones, Breaking Bad and The Simpsons drew
// an empty page on series.fkn.app (`ag:(tvmaze:82)`, 2026-10-25). The show answers at once, as TMDB's does.
test('an address naming TVmaze alone is the show, at once, linking each of its seasons', async () => {
  const { listened, media } = await askOwn('ag:(tvmaze:52279)')

  expect(listened, 'no other source can answer, so nothing is waited for').toBe(false)
  expect(media && { uri: media.uri, scope: media.scope, title: media.titles[0]?.title, seasons: media.seasons }).toEqual({
    uri: 'tvmaze:52279',
    scope: 'CONTAINER',
    title: 'Mushoku Tensei: Jobless Reincarnation',
    seasons: [1, 2, 3].map(number => ({ number, uri: `tvmaze:52279-s${number}` })),
  })
})

// The show's answer carries its IMDb id, so its address grows to `ag:(imdb:tt0944947,tvmaze:82)`, and that address drew
// nothing either: an IMDb id names the show and answers nothing (src/sources/imdb/extractor.ts).
test('the show\'s IMDb id beside TVmaze\'s still names the show, while another source\'s is waited for', async () => {
  const { listened, media } = await askOwn('ag:(imdb:tt13303712,tvmaze:52279)')

  expect(listened, 'IMDb can name no run, so nothing is waited for').toBe(false)
  expect(media && { uri: media.uri, scope: media.scope }).toEqual({ uri: 'tvmaze:52279', scope: 'CONTAINER' })
  expect(await mediaOrNull(LINKED), 'AniList can name a run, so with no evidence the show is still refused').toBeNull()
})

test('a season links every season of its show, and an anime links none', async () => {
  expect((await mediaFor('tvmaze:52279-s2')).seasons?.map(season => season.uri)).toEqual(['tvmaze:52279-s1', 'tvmaze:52279-s2', 'tvmaze:52279-s3'])
  expect((await mediaFor('ag:(tvmaze:52280)')).seasons, 'its runs are its cours, not TVmaze\'s seasons').toBeUndefined()
})

test('a season numbered by year is that season, as its show links it', async () => {
  expect((await mediaFor('ag:(tvmaze:56220)')).seasons?.map(season => season.uri)).toEqual(['tvmaze:56220-s2021', 'tvmaze:56220-s2022'])

  const media = await mediaFor('ag:(tvmaze:56220-s2021)')
  expect({ uri: media.uri, scope: media.scope, episodes: media.episodes.length }).toEqual({ uri: 'tvmaze:56220-s2021', scope: 'RUN', episodes: 2 })
})

// TVmaze answers a show it does not have with a body of its own, which made a media titled "Not Found" under
// `tvmaze:undefined`, one id for every such show
test('a show TVmaze does not have is no media', async () => {
  expect(await mediaOrNull('ag:(tvmaze:404)')).toBeNull()
})

// THE MEDIA PATH. A count with no ordinal is tried against the FIRST season only, and with several
// seasons only an exact count is accepted. The unique-count pick this replaces would have taken
// season 3 for a run of 1 (the only season holding exactly 1), which is the Mushoku coincidence.
// TVmaze dates every season, so only a year two seasons share leaves a run to that rule.
test('the media path takes the first season for a run of its day, and never another season by unique count', async () => {
  const first = await mediaFor(LINKED, { titles: [{ title: 'Mushoku Tensei: Jobless Reincarnation' }], episodeCount: 2, startDate: '2021-01-11' })
  expect(first.uri).toBe('tvmaze:52279-s1')

  expect(
    await mediaOrNull('ag:(anilist:108465,tvmaze:52281)', { titles: [{ title: 'Mushoku Tensei: Jobless Reincarnation' }], episodeCount: 1, startDate: '2023-01-01' }),
    'season 3 holds exactly 1 episode, and it is never reached by count'
  ).toBeNull()
})

// SIMILAR MEDIA, rule by rule. The answer is a RUN with the season's own episodes and the show's imdb
// handle only, which is a CONTAINER and derives to an edge.
test('similarMedia answers the season whose premiere is within the window', async () => {
  const media = await askSeason({ showId: '52279', startDate: '2022-01-03' })

  expect(media?.uri).toBe('tvmaze:52279-s2')
  expect(media?.scope).toBe('RUN')
  expect(media?.episodes).toHaveLength(3)
  expect(media?.handles.map(handle => [handle.node.uri, handle.relation, handle.node.scope])).toEqual([['imdb:tt13303712', 'SAME_AS', 'CONTAINER']])
})

test('a day outside every window refuses, whatever the ordinal would have said', async () => {
  expect(await askSeason({ showId: '52279', startDate: '2022-06-15', titles: ['Show Season 2'], episodeCount: 3 })).toBeNull()
})

// Three real episode titles that are season 2's establish it where the year and the count would not
// (2023 holds two seasons, and the first season holds 2, not 3, so the first-season rule refuses).
test('episode titles pick the season', async () => {
  expect(await askSeason({ showId: '52281', startDate: '2023-01-01', episodeCount: 3 }), 'the control: count alone refuses').toBeNull()

  const media = await askSeason({ showId: '52281', startDate: '2023-01-01', episodeCount: 3, episodeTitles: ['S2E1', 'S2E2', 'S2E3'] })
  expect(media?.uri).toBe('tvmaze:52281-s2')
})

// And decisively the other way: titles no season carries refuse the season the ordinal would take.
test('episode titles sharing none with any season refuse, whatever the ordinal says', async () => {
  expect(await askSeason({ showId: '52279', titles: ['Show Season 2'], episodeCount: 3, episodeTitles: ['Alpha', 'Beta', 'Gamma'] })).toBeNull()
})

test('an ordinal the titles agree on picks its season when the count fits', async () => {
  const media = await askSeason({ showId: '52279', titles: ['Show Season 2'], episodeCount: 3 })

  expect(media?.uri).toBe('tvmaze:52279-s2')
})

// Season 2 holds 3 against a caller's 2: a season holding more episodes than the run holds other runs
// too. The year (2022, season 2 alone) would otherwise have named it.
test('a fold is refused', async () => {
  expect(await askSeason({ showId: '52279', startDate: '2022-01-01', titles: ['Show Season 2'], episodeCount: 2 })).toBeNull()
})

test('the one season dated our year answers a year-only date with a count; a count alone takes no season', async () => {
  expect((await askSeason({ showId: '52279', startDate: '2023-01-01', episodeCount: 1 }))?.uri).toBe('tvmaze:52279-s3')
  expect(await askSeason({ showId: '52279', startDate: '2023-01-01' }), 'a year with no count cannot show season 3 is not a fold').toBeNull()

  expect(await askSeason({ showId: '52279', titles: ['Mushoku Tensei'], episodeCount: 2 }), 'not even the first season, with no year').toBeNull()
  expect(await askSeason({ showId: '52281', startDate: '2023-01-01', titles: ['Mushoku Tensei'], episodeCount: 1 }), 'never season 3 by count').toBeNull()
})

// THE EPISODE DATE. tvmaze fetched `airdate` and dropped it, so this source contributed nothing to
// the date alignment `store/consensus.ts` pairs episodes by. Both shapes go out as themselves: the day
// stays a day, and the instant is normalised to ISO rather than truncated to the day it falls on,
// which is not the same day in every zone (15:30 on the 18th in Tokyo is 06:30 on the 18th in UTC).
test('an episode carries the date tvmaze published, a day as a day and an instant as an instant', async () => {
  const media = await mediaFor('tvmaze:77')
  const dates = (media.episodes as { releaseDate?: string }[]).map(episode => episode.releaseDate)

  expect(dates).toEqual(['2021-01-11', '2021-01-18T06:30:00.000Z', undefined, '2021-02-01', '2026-10-15'])
})

test('an episode tvmaze has no date for carries none', async () => {
  const media = await mediaFor('tvmaze:77')
  const undated = (media.episodes as { releaseDate?: string }[])[2]

  expect(undated!.releaseDate, 'a missing date is left missing, never invented').toBeUndefined()
})

// tvmaze names an episode not yet titled "TBA" (The Simpsons episode 5 of its 2026 season, measured 2026-10-11)
test('an episode named TBA carries no title', async () => {
  const media = await mediaFor('tvmaze:77')
  const titles = (media.episodes as { titles: { title: string }[] }[]).map(episode => episode.titles.map(({ title }) => title))

  expect(titles).toEqual([['a day'], ['a day and an instant'], ['no date at all'], [], ['a day with no time']])
})

// THE NO-COUNT SITE. `aggregateMedia` always emits `episodes: []`, so reading a count off that list
// turned "no count" into ZERO, and zero vetoes every candidate through `foldVetoed` (`theirs > 0` is
// true of every season), so every season of every show was refused and the refusal looked exactly like
// tvmaze having nothing to say. Absent and zero are two different states here (01 edge cases, case 23).
const AGGREGATE = { titles: [{ title: 'Mushoku Tensei: Jobless Reincarnation' }], startDate: '2022-01-03', episodes: [] }

test('an aggregated media with no count asks with no count rather than with zero', async () => {
  const media = await mediaFor(LINKED, { ...AGGREGATE, episodeCount: null })

  expect(media.uri).toBe('tvmaze:52279-s2')
})

// The control, and the reason this is not "stop reading episodeCount": a count the aggregate really
// declares still vetoes a season holding more episodes than the run.
test('a count the aggregate really declares is still read', async () => {
  expect(
    await mediaOrNull(LINKED, { ...AGGREGATE, episodeCount: 2 }),
    'season 2 holds 3 against a run of 2, which is a fold'
  ).toBeNull()
})

test('similarMedia is null for a show with no episodes and an unknown show, and yields exactly once', async () => {
  expect(await askSeason({ showId: '99', startDate: '2022-01-03', titles: ['Announced Show'], episodeCount: 12 })).toBeNull()

  const subscribe = (resolvers.Subscription as any).similarMedia.subscribe
  const unknown = subscribe(undefined, { input: { showId: '404', startDate: '2022-01-03' } }, context([]))
  expect((await unknown.next()).value?.similarMedia ?? null).toBeNull()
  expect((await unknown.next()).done).toBe(true)

  const answered = subscribe(undefined, { input: { showId: '52279', startDate: '2022-01-03' } }, context([]))
  expect((await answered.next()).done).toBe(false)
  expect((await answered.next()).done).toBe(true)
})

test('maps episode rating onto averageScore (0-100) when present', async () => {
  const custom = {
    id: 88,
    name: 'Scored Show',
    premiered: '2024-01-01',
    externals: { imdb: null },
    _embedded: {
      episodes: [
        { id: 881, name: 'Ep 1', season: 1, number: 1, airdate: '2024-01-01', rating: { average: 8.6 } },
        { id: 882, name: 'Ep 2', season: 1, number: 2, airdate: '2024-01-08', rating: { average: null } },
      ],
    },
  }
  const ctx = {
    key: () => undefined,
    fetch: async () => ({ ok: true, status: 200, json: async () => custom }),
    findAggregatedMedia: async () => undefined,
    listenForMediaChanges: async function* () {},
  } as never
  const { value } = await (resolvers.Subscription as any).media.subscribe(undefined, { input: { uri: 'tvmaze:88' } }, ctx).next()
  expect(value.media.episodes.map((ep: { averageScore?: number }) => ep.averageScore)).toEqual([86, undefined])
})
