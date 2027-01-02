import { expect, test, vi } from 'vite-plus/test'
import { parse } from 'graphql'

import { askSequels, listsComplete, sequelLookup, unlistedSequels } from '../../../src/router/home/sequels'

const row = (uri: string, status = 'COMPLETED', updatedAt = '2026-10-30', aliases: string[] = []) => ({
  uri, summary: { status, updatedAt }, answers: aliases.map(mediaUri => ({ entry: { mediaUri } })),
})
const edge = (id: number, fields = {}, relationType = 'SEQUEL') => ({
  relationType, node: {
    id, title: { english: `Sequel ${id}` }, format: 'TV', type: 'ANIME', status: 'FINISHED', isAdult: false,
    coverImage: { large: 'https://s4.anilist.co/image.jpg' }, ...fields,
  },
})
const lookup = async (rows: ReturnType<typeof row>[], data: unknown) => {
  const { seeds, listed } = sequelLookup(rows)
  const fetch = vi.fn<typeof globalThis.fetch>(async () => Response.json({ data }))
  const result = await askSequels(seeds, fetch, new AbortController().signal)
  return { fetch, uris: unlistedSequels(result, listed).map(item => item.media.uri) }
}

test('one anonymous request uses numeric IDs for the 50 most recent watched runs, not scores, names or account details', async () => {
  const older = Array.from({ length: 80 }, (_, i) => row(`anilist:${i + 1}`, 'COMPLETED', new Date(i * 86_400_000).toISOString()))
  const { fetch } = await lookup([
    ...older, row('ag:(anilist:123,mal:7)', 'WATCHING', '2026-11-02'), row('mal:34', 'REWATCHING'),
    row('anilist:123'), row('anilist:555', 'DROPPED'), row('mal:777', 'PLANNING'), row('anilist:88', 'PAUSED'),
    row('anilist:0'), row('anilist:2147483648'), row('anilist:2-3'), row('malmanga:900'), row('trakt:999'),
    row('ag:(anilist:555,anilist:666)'), row('mal:22,anilist:12'),
  ], {})
  expect(fetch).toHaveBeenCalledOnce()
  const [url, init] = fetch.mock.calls[0]!
  expect(url).toBe('https://graphql.anilist.co/')
  expect(init).toMatchObject({ method: 'POST', credentials: 'omit', referrerPolicy: 'no-referrer' })
  if (typeof init?.body !== 'string') throw new Error('Expected a JSON body')
  const { query, variables } = JSON.parse(init.body)
  expect(parse(query).definitions).toHaveLength(2)
  expect(variables).toEqual({
    ids: [...Array.from({ length: 48 }, (_, index) => 33 + index), 123], mal: [34], byId: true, byMal: true,
  })
})

test('direct released sequels only, in viewer order, with duplicate, cyclic and listed aliases removed', async () => {
  const rows = [
    row('mal:20', 'WATCHING'), row('ag:(mal:10,anilist:1)', 'COMPLETED', '2026-11-01'),
    row('mal:40', 'PLANNING'), row('anilist:5', 'DROPPED'), row('other:100', 'PAUSED', undefined, ['ag:(mal:60,anilist:6)']),
  ]
  const { uris } = await lookup(rows, {
    Page: { media: [
      { id: 1, idMal: 10, relations: { edges: [
        edge(1), edge(2), edge(3, { idMal: 30, status: 'RELEASING' }), edge(4, { idMal: 40 }),
        edge(5), edge(6), edge(66, { idMal: 60 }), edge(7, { status: 'NOT_YET_RELEASED' }),
        edge(8, { type: 'MANGA' }), edge(9, { isAdult: true }), edge(10, { status: 'CANCELLED' }),
        edge(11, {}, 'PREQUEL'), edge(12, {}, 'SIDE_STORY'), edge(13, {}, 'ADAPTATION'),
      ] } },
      { id: 999, relations: { edges: [edge(9999)] } },
    ] },
    mal: { media: [{ id: 2, idMal: 20, relations: { edges: [edge(14), edge(3), edge(33, { idMal: 30 })] } }] },
  })
  expect(uris).toEqual(['ag:(anilist:3,mal:30)', 'ag:(anilist:14)'])
})

test('missing or malformed data is skipped alongside valid cards, and no usable seed sends nothing', async () => {
  const { uris } = await lookup([row('anilist:1')], { Page: { media: [
    null, { id: 1, relations: { edges: [
      null, {}, { relationType: 'SEQUEL', node: null }, edge(-1), edge(12, { title: {} }),
      edge(13, { isAdult: null }), edge(14, { coverImage: null }), edge(15, { title: { english: 42 } }), edge(16),
    ] } },
  ] } })
  expect(uris).toEqual(['ag:(anilist:16)'])
  expect((await lookup([row('anilist:1')], { Page: null })).uris).toEqual([])
  expect((await lookup([row('anilist:1', 'PLANNING')], {})).fetch).not.toHaveBeenCalled()
})

test('a refusal carrying a stale body cannot populate the shelf', async () => {
  const data = { Page: { media: [{ id: 1, relations: { edges: [edge(2)] } }] } }
  const response = async () => Response.json({ data }, { status: 429 })
  expect(await askSequels(['anilist:1'], response, new AbortController().signal)).toEqual([])
})

// Corrector Yui is one 52-episode entry on MyAnimeList and two 26-episode entries on AniList.
const yui = {
  id: 111, idMal: 111, episodes: 26,
  relations: { edges: [edge(146664, { idMal: null, episodes: 26 })] },
}

test.each(['mal:111', 'anilist:111'])('a combined 52/52 run never suggests the second half, even when normalized as %s', async uri => {
  const combined = {
    ...row(uri), episodeCount: 52, summary: { ...row(uri).summary, episodeCount: 52, progress: 52 },
    answers: [{ entry: { mediaUri: 'mal:111', episodeCount: 52, progress: 52 } }],
  }
  const { fetch, uris } = await lookup([combined], { [uri === 'mal:111' ? 'mal' : 'Page']: { media: [yui] } })
  expect(uris).toEqual([])
  const body = fetch.mock.calls[0]?.[1]?.body
  if (typeof body !== 'string') throw new Error('Expected a JSON body')
  const { query, variables } = JSON.parse(body)
  expect(query).toMatch(/fragment SequelParents on Media\s*\{\s*id idMal episodes/)
  expect(JSON.stringify(variables)).not.toContain('52')
})

test('a genuine 26/26 season gets the sequel until another tracker reveals a combined entry', async () => {
  const single = {
    ...row('anilist:111'), episodeCount: 26,
    summary: { ...row('anilist:111').summary, progress: 26, episodeCount: 26 },
  }
  const { seeds, listed } = sequelLookup([single])
  const fetch = vi.fn<typeof globalThis.fetch>(async () => Response.json({ data: { Page: { media: [yui] } } }))
  const cards = await askSequels(seeds, fetch, new AbortController().signal)
  expect(unlistedSequels(cards, listed).map(item => item.media.uri)).toEqual(['ag:(anilist:146664)'])
  for (const facts of [{ episodeCount: 52 }, { progress: 37 }]) {
    const mixed = { ...single, answers: [{ entry: { mediaUri: 'mal:111', ...facts } }] }
    expect(unlistedSequels(cards, sequelLookup([mixed]).listed)).toEqual([])
  }
  expect(fetch).toHaveBeenCalledOnce()
})

test.each(['mal', 'trakt'])('the %s tracker stays independent of its disabled catalogue', id => {
  const complete = ['stub', 'mal', 'anilist', 'trakt', 'simkl'].map(tracker => ({
    state: 'LISTED', tracker: { id: tracker, signedIn: true },
  }))
  expect(listsComplete(complete, [id])).toBe(true)
  expect(listsComplete(complete.filter(item => item.tracker.id !== id), [id])).toBe(false)
  expect(listsComplete(complete.map(item => item.tracker.id === id ? { ...item, state: 'ERROR' } : item), [id])).toBe(false)
  expect(listsComplete(complete, ['simkl'])).toBe(false)
  expect(listsComplete(complete.slice(0, -1), ['simkl'])).toBe(true)
  expect(listsComplete(complete.slice(0, -1), [])).toBe(false)
})
