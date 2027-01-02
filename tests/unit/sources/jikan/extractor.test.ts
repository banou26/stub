// The `mal` source's two resolvers, driven against a routed `ctx.fetch` that records every url it is
// asked for and answers with pages saved from myanimelist.net. Which url is asked is half of what a
// page is: a season the source cannot answer must ask for nothing, and nothing may ask api.jikan.moe,
// which shut down on 2026-10-01 and leaves every request waiting until it times out.
import { readFileSync } from 'node:fs'
import { expect, test, vi } from 'vite-plus/test'

import { anidbIdFromUrl, resolvers } from '../../../../src/sources/jikan/extractor'
import { animeSeasonOf, mediaSeasonNow } from '../../../../src/sources/season'
import SAMPLES from '../../../fixtures/descriptions/samples.json'

const fixture = (name: string) => readFileSync(new URL(`./__fixtures__/${name}`, import.meta.url), 'utf8')

const routed = (route: (url: string) => unknown, language?: string) => {
  const urls: string[] = []
  return {
    urls,
    ctx: {
      language,
      fetch: async (url: string) => {
        urls.push(url)
        const answer = route(url)
        if (answer instanceof Error) throw answer
        return answer
      },
    } as never,
  }
}

const html = (body: string, ok = true) => ({ ok, status: ok ? 200 : 404, text: async () => body })
const json = (body: unknown) => ({ ok: true, status: 200, json: async () => body })

// every answer the subscription yields, and the last one's media
const mediaFor = async (asked: string, route: (url: string) => unknown, details?: boolean, language?: string, episodeGuide?: boolean) => {
  const { ctx, urls } = routed(route, language)
  const subscribe = (resolvers.Subscription as any).media.subscribe
  const answers: any[] = []
  for await (const { media } of subscribe(undefined, { input: { uri: asked, details, episodeGuide } }, ctx)) answers.push(media)
  return { media: answers.at(-1), answers, urls }
}

const pageFor = async (input: Record<string, unknown>, ctx: never) => {
  const subscribe = (resolvers.Subscription as any).mediaPage.subscribe
  const { value } = await subscribe(undefined, { input }, ctx).next()
  return (value?.mediaPage?.nodes ?? []) as any[]
}

test('a title is read off its myanimelist.net page, with every field Jikan answered', async () => {
  const { media, urls } = await mediaFor('mal:1', () => html(fixture('mal-anime-1.html')))

  expect(urls).toEqual(['https://myanimelist.net/anime/1'])
  expect(media).toMatchObject({
    uri: 'mal:1',
    url: 'https://myanimelist.net/anime/1',
    type: 'TV',
    categories: ['ANIME', 'SERIES'],
    status: 'FINISHED',
    season: 'SPRING',
    seasonYear: 1998,
    startDate: '1998-04-03',
    endDate: '1999-04-24',
    episodeCount: 26,
    followers: 2091002,
    popularityRank: 41,
    averageScore: 88,
    ratings: [{ source: 'MAL', value: 8.75, scale: 10 }],
    genres: ['Action', 'Award Winning', 'Sci-Fi', 'Adult Cast', 'Space'],
    titles: [
      { language: 'en', title: 'Cowboy Bebop', score: 0.9 },
      { language: 'jp-en', title: 'Cowboy Bebop', score: 0.4 },
      { language: 'jp', title: 'カウボーイビバップ', score: 0.4 },
    ],
    covers: [{ language: 'en', url: 'https://cdn.myanimelist.net/images/anime/4/19644l.webp', score: 0.9 }],
    trailers: [{ uri: 'yt:gY5nDXOtv_o', origin: 'yt', id: 'gY5nDXOtv_o', url: 'https://www.youtube.com/watch?v=gY5nDXOtv_o' }],
  })
  // both handles are minted off the page's AniDB link, whose `&amp;` has to be read first
  expect(media.handles.map((handle: any) => [handle.relation, handle.node.uri])).toEqual([
    ['SAME_AS', 'anidb:23'],
    ['SAME_AS', 'anizip:23'],
  ])
  // the credit goes and the paragraphs stay
  expect(media.descriptions[0].description).toMatch(/revenge for his old wounds\.$/)
  expect(media.descriptions[0].description).toContain('corgi.\n\nWhile')
  // every platform the page lists to watch on, whatever country, which a view picks from
  expect(media.streamingLinks).toHaveLength(8)
  expect(media.streamingLinks[0]).toEqual({ site: 'Netflix', url: 'https://www.netflix.com/title/80001305', icon: 'https://images.justwatch.com/icon/207360008/s100', country: 'JP' })
  // a title page is one show, with no season beside it to take a share of
  expect(media.popularity).toBeUndefined()
})

test('a film is a movie with no season, and a show not yet aired keeps its partial start', async () => {
  const { media: film } = await mediaFor('mal:199', () => html(fixture('mal-anime-199.html')))
  expect(film).toMatchObject({ type: 'MOVIE', categories: ['ANIME', 'MOVIE'], startDate: '2001-07-20' })
  expect(film.season).toBeUndefined()
  expect(film.seasonYear).toBeUndefined()

  const { media: upcoming } = await mediaFor('mal:63816', () => html(fixture('mal-anime-63816.html')))
  expect(upcoming).toMatchObject({ status: 'NOT_YET_RELEASED', season: 'FALL', seasonYear: 2027, startDate: '2027-10' })
  expect(upcoming.averageScore).toBeUndefined()
  expect(upcoming.trailers).toEqual([])
})

// Mutation: leave `translationOf` out of `pageMedia`'s titles, and a French viewer's page stays English; drop
// its comparison with the page's own titles, and the made up page's French row, its English title, comes twice.
test('a viewer reading German, Spanish or French gets the page\'s title in it, from the page already read', async () => {
  const titlesIn = async (language: string | undefined, page = fixture('mal-anime-199.html')) => {
    const { media, urls } = await mediaFor('mal:199', () => html(page), undefined, language)
    expect(urls).toEqual(['https://myanimelist.net/anime/199'])
    return media.titles.slice(3)
  }
  expect(await titlesIn('fr-FR')).toEqual([{ language: 'fr', title: 'Le Voyage de Chihiro', score: 0.09, class: 'TRANSLATED' }])
  expect(await titlesIn('es-MX')).toEqual([{ language: 'es', title: 'El viaje de Chihiro', score: 0.09, class: 'TRANSLATED' }])
  expect(await titlesIn('de')).toEqual([{ language: 'de', title: 'Chihiros Reise ins Zauberland', score: 0.09, class: 'TRANSLATED' }])
  for (const language of [undefined, 'en-US', 'ja-JP', 'it-IT']) expect(await titlesIn(language), language).toEqual([])
  const english = fixture('mal-anime-199.html').replace('Le Voyage de Chihiro', 'Spirited Away')
  expect(await titlesIn('fr-FR', english), 'a French row that is the English title').toEqual([])
})

// The page's placeholder would otherwise win the description over AniList's real one, at 0.9.
test('a title with no synopsis carries no description', async () => {
  const { media } = await mediaFor('mal:64028', () => html(fixture('mal-anime-64028.html')))
  expect(media.descriptions).toEqual([])
})

// a season card's type 9 is SPECIAL too, so both of the source's paths agree
test('a TV Special is a special, and a type MAL adds later is no type', async () => {
  const typed = (type: string) => mediaFor('mal:1', () => html(
    '<h1 class="title-name h1_bold_none"><strong>X</strong></h1>'
    + `<div class="spaceit_pad"><span class="dark_text">Type:</span> ${type} </div>`
  ))
  expect((await typed('TV Special')).media.type).toBe('SPECIAL')
  expect((await typed('<a href="https://myanimelist.net/topanime.php?type=ova">OVA</a>')).media.type).toBe('OVA')
  expect((await typed('CM')).media.type).toBeUndefined()
})

test('a page that is not a title answers no media, not a half-built one', async () => {
  for (const answer of [html('Not Found', false), html('<html><body>Too many requests</body></html>')]) {
    const { media } = await mediaFor('mal:999999', () => answer)
    expect(media).toBeUndefined()
  }
})

const CREDITS = readFileSync(new URL('../../../fixtures/credits/mal-bebop.html', import.meta.url), 'utf8')

const guideRow = (number: number, badge = '', id = 20, linked = number) => `
  <tr class="episode-list-data">
    <td class="episode-number nowrap" data-raw="${number}">${number}</td>
    <td class="episode-title fs12">${badge && `<span class="fl-r di-ib pr4 icon-episode-type-bg">${badge}</span>`}
      <a href="https://myanimelist.net/anime/${id}/Naruto/episode/${linked}" class="fl-l fw-b ">Filler and Recap</a>
    </td></tr>`
const runPage = '<h1 class="title-name h1_bold_none"><strong>Naruto</strong></h1>'
  + '<div class="spaceit_pad"><span class="dark_text">Episodes:</span> 220 </div>'
const nextPage = '<a class="link" href="https://myanimelist.net/anime/20/Naruto/episode?offset=100">101 - 200</a>'
const guideFor = (route: (url: string) => unknown, details = false) =>
  mediaFor('ag:(anilist:20,mal:20)', route, details, undefined, true)

test('a requested episode guide reads only explicit badges for the right title, number and page', async () => {
  const first = guideRow(1) + guideRow(26, 'Recap') + guideRow(97, 'Filler') + guideRow(3, 'Special')
    + guideRow(4, 'Filler', 21) + guideRow(5, 'Filler', 20, 6) + guideRow(0, 'Filler') + nextPage
  const second = guideRow(101, 'Filler') + guideRow(1, 'Filler') + nextPage
  const { media, answers, urls } = await guideFor(url =>
    html(url.endsWith('offset=100') ? second : url.endsWith('/episode') ? first : runPage))
  expect(urls).toEqual([
    'https://myanimelist.net/anime/20',
    'https://myanimelist.net/anime/20/_/episode',
    'https://myanimelist.net/anime/20/_/episode?offset=100',
  ])
  expect(answers[0]).not.toHaveProperty('episodeGuide')
  expect(answers[1].episodeGuide).toEqual({ 26: 'recap', 97: 'filler' })
  expect(media.episodeGuide).toEqual({ 26: 'recap', 97: 'filler', 101: 'filler' })
  expect(media.episodes).toEqual([])
})

test('mixed badges and conflicting duplicates never mark an episode, regardless of row order', async () => {
  const mixed = (number: number, first: string, second: string) => guideRow(number, first)
    .replace('</span>', `</span><span class="icon-episode-type-bg">${second}</span>`)
  const rows = [
    mixed(1, 'Filler', 'Recap'), mixed(2, 'Recap', 'Filler'), mixed(3, 'Filler', 'Special'),
    guideRow(4, 'Filler'), guideRow(4, 'Recap'), guideRow(4, 'Filler'),
    guideRow(5, 'Filler'), guideRow(5), guideRow(6), guideRow(6, 'Recap'),
    guideRow(7, 'Recap'), guideRow(7, 'Recap'), guideRow(8, 'Filler'),
  ]
  for (const page of [rows, rows.toReversed()]) {
    const { media } = await guideFor(url => html(url.endsWith('/episode') ? page.join('') : runPage))
    expect(media.episodeGuide).toEqual({ 7: 'recap', 8: 'filler' })
  }
})

test('a valid page can clear a previous label but an unreadable or unrelated page cannot', async () => {
  const read = async (page: string) => (await guideFor(url => html(url.endsWith('/episode') ? page : runPage))).media
  const marked = await read(guideRow(26, 'Filler'))
  expect(marked.episodeGuide).toEqual({ 26: 'filler' })
  for (const invalid of ['<html>Unavailable</html>', guideRow(26, '', 21), guideRow(26, '', 20, 27)]) {
    expect(await read(invalid)).not.toHaveProperty('episodeGuide')
  }
  const refreshed = await read(guideRow(26))
  expect({ ...marked, ...refreshed }.episodeGuide).toEqual({})
})

test('a guide failure keeps the title, earlier labels and credits', async () => {
  const { media } = await guideFor(url => {
    if (url.endsWith('/characters')) return html(CREDITS)
    if (url.endsWith('offset=100')) return new Error('offline')
    return html(url.endsWith('/episode') ? guideRow(26, 'Recap') + nextPage : runPage)
  }, true)
  expect(media.credits.characters).toHaveLength(6)
  expect(media.episodeGuide).toEqual({ 26: 'recap' })
  const blank = await guideFor(url => url.endsWith('/episode') ? html(guideRow(26, 'Recap'), false) : html(runPage))
  expect(blank.media.uri).toBe('mal:20')
  expect(blank.media).not.toHaveProperty('episodeGuide')
})

test('a film, single episode or upcoming title needs no guide', async () => {
  expect((await guideFor(() => html(runPage.replace('220', '1')))).urls).toEqual(['https://myanimelist.net/anime/20'])
  for (const id of ['199', '63816']) {
    const result = await mediaFor(`mal:${id}`, () => html(fixture(`mal-anime-${id}.html`)), false, undefined, true)
    expect(result.urls).toEqual([`https://myanimelist.net/anime/${id}`])
  }
})

test('a slow cast page cannot hold a guide back, and a later cast carries the guide forward', async () => {
  const cast = Promise.withResolvers<ReturnType<typeof html>>()
  const { ctx } = routed(url => url.endsWith('/characters') ? cast.promise : html(url.endsWith('/episode') ? guideRow(26, 'Recap') : runPage))
  const input = { uri: 'mal:20', details: true, episodeGuide: true }
  const answers = (resolvers.Subscription as any).media.subscribe(undefined, { input }, ctx)
  expect((await answers.next()).value.media.uri).toBe('mal:20')
  const label = await Promise.race([answers.next(), new Promise(resolve => setTimeout(() => resolve('held'), 200))])
  cast.resolve(html(CREDITS))
  expect(label).toMatchObject({ value: { media: { episodeGuide: { 26: 'recap' } } } })
  const { value } = await answers.next()
  expect(value.media.credits.characters).toHaveLength(6)
  expect(value.media.episodeGuide).toEqual({ 26: 'recap' })
})

// Mutation: ask the credits page without `details` and the modal's answer reads it too; drop the `_`
// slug and the site answers the title page, which names nobody.
test('only the title page asks the credits page, and its characters and staff ride on the title', async () => {
  const route = (url: string) =>
    url === 'https://myanimelist.net/anime/1' ? html(fixture('mal-anime-1.html'))
    : url === 'https://myanimelist.net/anime/1/_/characters' ? html(CREDITS)
    : html(fixture('mal-anime-1.html'))

  const modal = await mediaFor('mal:1', route)
  expect(modal.urls).toEqual(['https://myanimelist.net/anime/1'])
  expect(modal.answers).toHaveLength(1)
  expect(modal.media).not.toHaveProperty('credits')

  const { media, answers, urls } = await mediaFor('ag:(anilist:1,mal:1)', route, true)
  expect(urls).toEqual(['https://myanimelist.net/anime/1/_/characters', 'https://myanimelist.net/anime/1'])
  expect(answers).toHaveLength(2)
  expect(answers[0]).not.toHaveProperty('credits')
  expect(media.uri).toBe('mal:1')
  expect(media.credits.score).toBe(0.7)
  expect(media.credits.characters.map(({ names }: { names: string[] }) => names[0])).toEqual([
    'Spike Spiegel', 'Faye Valentine', 'Edward Wong Hau Pepelu Tivrusky IV', 'Jet Black', 'Alisa', 'Actress',
  ])
  expect(media.credits.staff).toHaveLength(13)
})

// Mutation: attach whatever parsed, and a page naming nobody answers credits naming nobody, which
// replace an earlier answer's; read a refused page as a page, and it is dropped with no log line.
test('a credits page that fails or names nobody adds no credits, and the title still answers', async () => {
  const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
  const answers = [
    [html(fixture('mal-anime-1.html')), []],
    [html('<html><body>Too many requests</body></html>', false), ['MyAnimeList credits 1 failed']],
    [new TypeError('Failed to fetch'), ['MyAnimeList credits 1 failed']],
  ] as const
  for (const [answer, logged] of answers) {
    errors.mockClear()
    const { media, answers } = await mediaFor('mal:1', url => url.endsWith('/characters') ? answer : html(fixture('mal-anime-1.html')), true)
    expect(answers).toHaveLength(1)
    expect(media.uri).toBe('mal:1')
    expect(media).not.toHaveProperty('credits')
    expect(errors.mock.calls.map(([line]) => line)).toEqual(logged)
  }
  errors.mockRestore()
})

// One Piece's credits page is 10 MB and took 6.6 to 8.8 s against its title page's 4.1 to 4.3 s
// (2026-10-15). Mutation: await the credits page before the first answer, and the row waits on it.
test('the title page\'s row answers before its credits page, and again with its credits once that lands', async () => {
  let release!: () => void
  const held = new Promise<void>(resolve => { release = resolve })
  const { ctx } = routed(url => url.endsWith('/_/characters') ? held.then(() => html(CREDITS)) : html(fixture('mal-anime-1.html')))
  const answers = (resolvers.Subscription as any).media.subscribe(undefined, { input: { uri: 'mal:1', details: true } }, ctx)
  const first = await Promise.race([answers.next(), new Promise(resolve => setTimeout(() => resolve('held'), 200))])
  expect(first, 'the row does not wait on the credits page').not.toBe('held')
  expect((first as any).value.media.uri).toBe('mal:1')
  expect((first as any).value.media).not.toHaveProperty('credits')
  release()
  const { value } = await answers.next()
  expect(value.media.uri).toBe('mal:1')
  expect(value.media.credits.characters).toHaveLength(6)
  expect((await answers.next()).done).toBe(true)
})

/**
 * A REAL PAGE ASKS WITH THE CLUSTER'S ADDRESS, never with a bare `mal:` uri.
 *
 * This resolver took `isUri` alone until 2026-09-14, so every ask from a media page was refused on its
 * first line, `mal:61316` stayed a row other sources had named and nobody had described, and the modal
 * drew the MyAnimeList badge as a dead icon while every other origin was a link.
 *
 * Mutation: put back `if (!uri || !isUri(uri))` with `fromUri`, and the aggregated case answers null.
 */
test('it answers when asked with an AGGREGATED uri, which is what a media page sends', async () => {
  const asked = 'ag:(anilist:189046,kitsu:49746,mal:1,offline:mal-1)'
  const { media, urls } = await mediaFor(asked, () => html(fixture('mal-anime-1.html')))

  expect(media?.uri, `asked with ${asked}`).toBe('mal:1')
  expect(urls).toEqual(['https://myanimelist.net/anime/1'])
  // the url is the whole point: it is what makes the badge a link rather than a grey icon
  expect(media?.url).toBeTruthy()
})

test('the control: an aggregated uri naming no mal handle is still refused', async () => {
  const { media, urls } = await mediaFor('ag:(anilist:189046,kitsu:49746)', () => html(fixture('mal-anime-1.html')))

  expect(media, 'this source is not in that address and must not answer for it').toBeNull()
  expect(urls).toEqual([])
})

// MyAnimeList publishes its AniDB link in two shapes, and only one of them puts the id in the path:
//
//   https://anidb.net/perl-bin/animedb.pl?show=anime&aid=23   the common one, measured 2026-09-04 on
//                                                             mal:1, mal:30 and mal:5114
//   https://anidb.net/anime/23                                the modern one
//
// The id read was `searchParams.get('aid') ?? pathname.split('/')[2]`, an unguarded positional
// fallback, and the anizip handle beside it gated on the LINK rather than on the id. So a link the
// first half could not read minted `anizip:undefined`, or `anidb:animedb.pl` off the common shape,
// and every record that produced one claimed the same id for otherwise unrelated titles.
const withAnidb = (url: string) =>
  '<h1 class="title-name h1_bold_none"><strong>Cowboy Bebop</strong></h1>'
  + `<a href="${url.replace(/&/g, '&amp;')}" target="_blank" class="link ga-click" data-ga-click-type="external-links-anime-pc-anidb">`

const handlesFor = async (url: string) => {
  const { media } = await mediaFor('mal:1', () => html(withAnidb(url)))
  return ((media?.handles ?? []) as { node: { uri: string, origin: string } }[]).map(handle => handle.node)
}

test('a link on either real shape yields the anidb id, and both handles carry it', async () => {
  for (const url of [
    'https://anidb.net/perl-bin/animedb.pl?show=anime&aid=23',
    'https://anidb.net/anime/23',
  ]) {
    const uris = (await handlesFor(url)).map(handle => handle.uri)
    expect(uris, url).toEqual(['anidb:23', 'anizip:23'])
  }
})

// The weld. Before the fix this record minted `anidb:animedb.pl` and `anizip:animedb.pl`, and so did
// every other record whose `aid` was missing from the same url shape.
test('a link with no readable id leaves BOTH handles unminted, never the script name', async () => {
  for (const url of [
    'https://anidb.net/perl-bin/animedb.pl?show=anime',
    'https://anidb.net/',
    'https://anidb.net/anime/',
    'https://anidb.net/perl-bin/animedb.pl?show=anime&aid=',
    'https://anidb.net/perl-bin/animedb.pl?show=anime&aid=not-a-number',
    'not a url at all',
  ]) {
    expect(await handlesFor(url), url).toEqual([])
  }
})

test('no AniDB link at all is simply no handle, and the record still resolves', async () => {
  const { media } = await mediaFor('mal:1', () => html('<h1 class="title-name h1_bold_none"><strong>Cowboy Bebop</strong></h1>'))

  expect(media.uri).toBe('mal:1')
  expect(media.handles).toEqual([])
})

test('anidbIdFromUrl reads the id, or refuses', () => {
  expect(anidbIdFromUrl('https://anidb.net/perl-bin/animedb.pl?show=anime&aid=6107')).toBe('6107')
  expect(anidbIdFromUrl('https://anidb.net/anime/22')).toBe('22')
  expect(anidbIdFromUrl('https://anidb.net/anime/22?highlight=1')).toBe('22')

  expect(anidbIdFromUrl('https://anidb.net/perl-bin/animedb.pl?show=anime')).toBeUndefined()
  expect(anidbIdFromUrl('https://anidb.net/creator/1234')).toBeUndefined()
  expect(anidbIdFromUrl('not a url at all')).toBeUndefined()
  expect(anidbIdFromUrl(undefined)).toBeUndefined()
  expect(anidbIdFromUrl(null)).toBeUndefined()
  expect(anidbIdFromUrl('')).toBeUndefined()
})

const FALL_2026 = fixture('mal-season-fall-2026.html')

// The fixture holds two new shows, a carried-over one and an R18+ card. Jikan answered a season with
// `sfw` and without `continuing`, so the last two were never part of this source's season. Asked as a
// past season, so the stamp has to be the season asked for rather than the clock's.
test('a named season reads that season\'s page, and keeps only its new, non-adult shows', async () => {
  const { ctx, urls } = routed(() => html(FALL_2026))

  const nodes = await pageFor({ season: 'WINTER', seasonYear: 2024, status: 'RELEASING' }, ctx)

  expect(urls).toEqual(['https://myanimelist.net/anime/season/2024/winter'])
  expect(nodes.map(node => node.uri)).toEqual(['mal:54344', 'mal:64028'])
  expect(nodes.map(node => [node.season, node.seasonYear])).toEqual([['WINTER', 2024], ['WINTER', 2024]])
})

test('a season card carries its type, title, cover, genres, members and start', async () => {
  const { ctx } = routed(() => html(FALL_2026))

  const [first, unrated] = await pageFor({ season: 'FALL', seasonYear: 2026 }, ctx)

  expect(first).toMatchObject({
    uri: 'mal:54344',
    type: 'TV',
    categories: ['ANIME', 'SERIES'],
    titles: [{ language: 'jp-en', title: 'Mahou Shoujo Ikusei Keikaku: Restart', score: 0.4 }],
    covers: [{ language: 'en', url: 'https://cdn.myanimelist.net/images/anime/1518/160127l.webp', score: 0.9 }],
    genres: ['Action', 'Suspense', 'Gore', 'High Stakes Game', 'Mahou Shoujo', 'Survival'],
    studios: ['SynergySP'],
    duration: 24,
    ratings: [{ source: 'MAL', value: 6.66, scale: 10 }],
    followers: 13337,
    startDate: '2026-10-06',
  })
  expect(unrated.ratings?.length ?? 0).toBe(0)
})

// Fall 2026's page holds Mahou Shoujo Ikusei Keikaku: Restart at 13,337 members and Tanuki to Kitsune at 325, beside
// a carried-over show at 3,285 and an R18+ card at 8,068 that this source leaves out
test('a season card\'s popularity is its members over the most any show of the season has', async () => {
  const { ctx } = routed(() => html(FALL_2026))

  const nodes = await pageFor({ season: 'FALL', seasonYear: 2026 }, ctx)

  expect(nodes.map(node => [node.uri, node.followers, node.popularity])).toEqual([['mal:54344', 13337, 1], ['mal:64028', 325, 325 / 13337]])
})

test('a season card keeps its synopsis paragraphs, and the no-synopsis line is no description', async () => {
  const { ctx } = routed(() => html(FALL_2026))

  const [withSynopsis, without] = await pageFor({ season: 'FALL', seasonYear: 2026 }, ctx)

  expect(withSynopsis.descriptions[0].description).toMatch(/^The deadly game is back!\n\nOn/)
  expect(without.descriptions).toEqual([])
})

test('the season the clock is in reads that season\'s own page', async () => {
  const now = animeSeasonOf()
  const { season, year } = mediaSeasonNow()
  for (const input of [{ status: 'RELEASING' }, { season, seasonYear: year }]) {
    const { ctx, urls } = routed(() => html(FALL_2026))

    const nodes = await pageFor(input, ctx)

    expect(urls, JSON.stringify(input)).toEqual([`https://myanimelist.net/anime/season/${now.year}/${now.season}`])
    expect(nodes.map(node => [node.season, node.seasonYear])).toEqual([[season, year], [season, year]])
  }
})

test('a season page that fails is an empty season, not a throw and not another season', async () => {
  for (const answer of [
    () => new Error('connect ETIMEDOUT'),
    () => html('<html><body>Too many requests</body></html>', false),
    () => html(''),
  ]) {
    const { ctx, urls } = routed(answer)

    await expect(pageFor({ season: 'SPRING', seasonYear: 2019 }, ctx)).resolves.toEqual([])
    expect(urls).toEqual(['https://myanimelist.net/anime/season/2019/spring'])
  }
})

// Half a season is not a season: without the year this would have to guess one.
test('a season with no year, or a year with no season, asks for nothing at all', async () => {
  for (const input of [{ season: 'WINTER' }, { seasonYear: 2024 }]) {
    const { ctx, urls } = routed(() => html(FALL_2026))

    await expect(pageFor({ ...input, status: 'RELEASING' }, ctx)).resolves.toEqual([])
    expect(urls, JSON.stringify(input)).toEqual([])
  }
})

// MAL rates out of ten and `Media.averageScore` is a 0 to 100 percentage. This source scores 0.9 and
// AniList 0.8, so wherever both answered the cluster took MAL's number: a 8.34 show read as 8%.
test('a MAL rating out of ten arrives as a percentage, from the season page', async () => {
  const card =
    '<div class="js-anime-category-producer js-anime-type-1">'
    + '<a href="https://myanimelist.net/anime/12345/Some_Show" class="link-title">Some Show</a>'
    + '<span class="js-score">6.71</span>'
    + '</div>'
  const { ctx } = routed(() => html(card))

  const nodes = await pageFor({ status: 'RELEASING' }, ctx)

  expect(nodes[0].averageScore).toBe(67)
})

test('a synopsis arrives without the credit ending it, from the season page', async () => {
  const card =
    '<div class="js-anime-category-producer js-anime-type-1">'
    + '<a href="https://myanimelist.net/anime/59027/Spy_x_Family_Season_3" class="link-title">Spy x Family Season 3</a>'
    + `<p class="preline">${SAMPLES.malSpyFamily.description}</p>`
    + '</div>'
  const { ctx } = routed(() => html(card))

  const nodes = await pageFor({ status: 'RELEASING' }, ctx)

  expect(nodes[0].descriptions[0].description).toMatch(/family life\.$/)
})

const SEARCH = JSON.parse(fixture('mal-search-frieren.json'))

// `&` ends a query parameter, so an unescaped term silently searched for its own first word.
test('a search asks the site\'s own search box, with the term percent-encoded', async () => {
  const { ctx, urls } = routed(() => json(SEARCH))

  await pageFor({ search: 'fate & zero' }, ctx)

  expect(urls).toEqual(['https://myanimelist.net/search/prefix.json?type=anime&keyword=fate%20%26%20zero'])
})

test('a search answer carries the id, title, type, status, dates, rating and large cover', async () => {
  const { ctx } = routed(() => json(SEARCH))

  const nodes = await pageFor({ search: 'frieren' }, ctx)

  expect(nodes.map(node => node.uri)).toEqual(['mal:59978', 'mal:52991', 'mal:63816', 'mal:56885'])
  expect(nodes[0]).toMatchObject({
    url: 'https://myanimelist.net/anime/59978',
    type: 'TV',
    status: 'FINISHED',
    startDate: '2026-01-16',
    endDate: '2026-03-27',
    averageScore: 88,
    ratings: [{ source: 'MAL', value: 8.84, scale: 10 }],
    titles: [{ language: 'jp-en', title: 'Sousou no Frieren 2nd Season', score: 0.4 }],
    covers: [{ language: 'en', url: 'https://cdn.myanimelist.net/images/anime/1921/154528l.webp', score: 0.9 }],
  })
  // `Oct ??, 2027 to ?` and an `N/A` rating
  expect(nodes[2]).toMatchObject({ status: 'NOT_YET_RELEASED', startDate: '2027-10' })
  expect(nodes[2].averageScore).toBeUndefined()
  expect(nodes[3].type).toBe('ONA')
})

// A title with no picture answers MAL's question mark (`/images/qm_50.gif`, 452 bytes), which at 0.9
// would sort above AniList's real cover. mal:35490 is that title.
test('a search answer with no picture carries no cover, not MAL\'s placeholder', async () => {
  const { ctx } = routed(() => json(JSON.parse(fixture('mal-search-tanuki.json'))))

  const nodes = await pageFor({ search: 'tanuki' }, ctx)

  expect(nodes).toHaveLength(10)
  for (const node of nodes) {
    expect(node.covers, node.uri).toEqual(node.uri === 'mal:35490' ? [] : [expect.objectContaining({ url: expect.stringMatching(/^https:\/\/cdn\.myanimelist\.net\/images\/anime\/\d+\/\d+l\.webp$/) })])
  }
})

test('a search that fails or finds nothing is an empty page', async () => {
  for (const answer of [
    () => new Error('connect ETIMEDOUT'),
    () => ({ ok: false, status: 429, json: async () => { throw new SyntaxError('not json') } }),
    () => json({ categories: [{ type: 'anime', items: [] }] }),
  ]) {
    const { ctx } = routed(answer)
    await expect(pageFor({ search: 'fz' }, ctx)).resolves.toEqual([])
  }
})

test('nothing this source does asks anything but myanimelist.net', async () => {
  const { ctx, urls } = routed(url =>
    url.includes('/search/') ? json(SEARCH)
    : url.includes('/season/') ? html(FALL_2026)
    : html(fixture('mal-anime-1.html'))
  )
  const subscribe = (resolvers.Subscription as any).media.subscribe
  await subscribe(undefined, { input: { uri: 'mal:1' } }, ctx).next()
  await pageFor({ status: 'RELEASING' }, ctx)
  await pageFor({ season: 'WINTER', seasonYear: 2024 }, ctx)
  await pageFor({ search: 'frieren' }, ctx)

  expect(urls).toHaveLength(4)
  for (const url of urls) expect(url).toMatch(/^https:\/\/myanimelist\.net\//)
})

test('a MyAnimeList page alone supplies relation cards and a story graph without more requests', async () => {
  const { media, urls } = await mediaFor('ag:(anilist:195448,anizip:19436,kitsu:50013,mal:61968,offline:mal-61968)', () => html(fixture('mal-anime-61968.html')))
  expect(urls).toEqual(['https://myanimelist.net/anime/61968'])
  expect(media.handles).toEqual([])
  expect(media.relations).toMatchObject([
    { relation: 'PREQUEL', format: 'ONA', node: {
      uri: 'mal:57864', titles: [{ title: 'Monogatari Series: Off & Monster Season' }],
      covers: [{ url: 'https://cdn.myanimelist.net/images/anime/1142/146776l.webp' }],
    } },
    { relation: 'SOURCE', format: 'NOVEL', node: { uri: 'malmanga:93097', url: 'https://myanimelist.net/manga/93097' } },
  ])
  expect(media.franchise.nodes).toMatchObject([
    { uri: 'mal:61968', format: 'SPECIAL' }, { uri: 'mal:57864', format: 'ONA' }, { uri: 'malmanga:93097', format: 'NOVEL' },
  ])
  expect(media.franchise.edges).toEqual([
    { from: 'mal:61968', to: 'mal:57864', relation: 'PREQUEL' },
    { from: 'mal:61968', to: 'malmanga:93097', relation: 'SOURCE' },
  ])
})

test('the additional MAL table includes collapsed entries, with one node per work and no unrelated graph edges', async () => {
  const link = (path: string, kind: string) => `<li class=" hide-entry"><a href="https://myanimelist.net/${path}/_">Example</a> (${kind})</li>`
  const row = (name: string, links: string) => `<tr class=""><td>${name}:</td><td><ul class="entries">${links}</ul></td></tr>`
  const table = (rows: string) => `<table class="entries-table">${rows}</table>`
  const page = fixture('mal-anime-61968.html') + table(
    row('Prequel', link('anime/57864', 'ONA')) +
    row('Side Story', link('anime/12', 'TV Special') + link('anime/13', 'Movie') + link('anime/61968', 'TV')) +
    row('Summary', link('anime/13', 'Movie')) +
    row('Character', link('anime/14', 'TV')) +
    row('Other', link('manga/12', 'One-shot')) +
    row('Sequel', link('anime/wrong', 'TV') + link('manga/11', 'Unknown')),
  ) + '<h2>Recommendations</h2>' + table(row('Sequel', link('anime/88', 'TV')))
  const { media } = await mediaFor('mal:61968', () => html(page))
  expect(media.relations.map(({ relation, format, node }: any) => [relation, format, node.uri])).toEqual([
    ['PREQUEL', 'ONA', 'mal:57864'], ['SOURCE', 'NOVEL', 'malmanga:93097'],
    ['SIDE_STORY', 'SPECIAL', 'mal:12'], ['SIDE_STORY', 'MOVIE', 'mal:13'], ['SUMMARY', 'MOVIE', 'mal:13'],
    ['CHARACTER', 'TV', 'mal:14'], ['OTHER', 'ONE_SHOT', 'malmanga:12'],
  ])
  expect(media.franchise.nodes.map(({ uri }: any) => uri)).toEqual(['mal:61968', 'mal:57864', 'malmanga:93097', 'mal:12', 'mal:13'])
  expect(media.franchise.edges).toHaveLength(5)
})
