// AnimeThemes, on its GraphQL answer for Frieren (MyAnimeList 52991) as graphql.animethemes.moe gave it
// on 2026-10-12.
import { expect, test } from 'vite-plus/test'

import { normalizeThemes, resolvers, type AnimeThemesAnime } from '../../../../src/sources/animethemes/extractor'
import FRIEREN from '../../../fixtures/themes/animethemes-frieren.json'

const anime = FRIEREN.data.findAnimeByExternalSite[0] as AnimeThemesAnime

test('themes keep song credits in order and drop video links from older answers', () => {
  const themes = normalizeThemes(anime)
  expect(themes.map(theme => `${theme.kind}${theme.sequence ?? ''} ${theme.title} / ${theme.artists.join(', ')}`)).toEqual([
    'OP1 Yuusha / YOASOBI',
    'OP2 Haru / Yorushika',
    'ED1 Anytime Anywhere / milet',
    'ED bliss / milet',
  ])
  expect(JSON.stringify(anime)).toContain('v.animethemes.moe')
  for (const theme of themes) expect(theme).not.toHaveProperty('video')
  expect(themes.flatMap(theme => theme.versions ?? [])).toEqual([])
})

test('a version keeps its episodes and only its own linked YouTube preview, never an archive copy or song resource', () => {
  const link = { site: 'YOUTUBE', link: 'https://www.youtube.com/watch?v=specTheme01&list=unrelated' }
  const entry = { version: 1, episodes: '1-14, 16', nsfw: false, spoiler: false, resources: [link] }
  const ending = {
    type: 'ED',
    song: { resources: [link], performances: [{ role: 'Performance', artist: { name: { main: 'Singer' } } }, { role: 'Lyrics', artist: { name: { main: 'Writer' } } }] },
    animethemeentries: [
      { ...entry, version: 2, episodes: '17-27', resources: [] },
      entry,
      { ...entry, version: 3, episodes: '28', spoiler: true, resources: [{ ...link, link: 'https://youtu.be/specTheme03' }] },
    ],
  }
  const [theme] = normalizeThemes({ ...anime, animethemes: [ending] })
  expect(theme?.artists).toEqual(['Singer'])
  expect(theme?.versions).toEqual([
    { version: 1, episodes: '1-14, 16', spoiler: false, youtubeId: 'specTheme01' },
    { version: 2, episodes: '17-27', spoiler: false, youtubeId: null },
    { version: 3, episodes: '28', spoiler: true, youtubeId: 'specTheme03' },
  ])
  const [insert] = normalizeThemes({ ...anime, animethemes: [{ ...ending, type: 'IN' }] })
  expect(insert?.versions).toEqual([])
})

test('unsupported or missing clip information does not take down the song credits', () => {
  const link = { site: 'YOUTUBE', link: 'https://www.youtube.com/watch?v=specTheme01' }
  const entry = { version: 1, nsfw: false, spoiler: false, resources: [link] }
  for (const variant of [
    { nsfw: true }, { nsfw: null }, { resources: null }, { resources: [{ ...link, site: 'OFFICIAL_SITE' }] },
    { resources: [{ ...link, link: 'https://www.youtube.com.example/watch?v=specTheme01' }] },
    { resources: [{ ...link, link: 'https://youtu.be/not-an-id' }] },
    { resources: [{ ...link, link: 'https://v.animethemes.moe/Test.webm' }] },
  ]) {
    const [credit] = normalizeThemes({ ...anime, animethemes: [{ ...anime.animethemes[0]!, animethemeentries: [{ ...entry, ...variant }] }] })
    expect(credit?.title).toBe('Yuusha')
    expect(credit?.versions?.[0]?.youtubeId).toBeNull()
  }
})

test('a later opening listed first still comes second', () => {
  const [op1, , , op2] = anime.animethemes
  expect(normalizeThemes({ ...anime, animethemes: [op2!, op1!] }).map(theme => theme.title)).toEqual(['Yuusha', 'Haru'])
})

test('the romaji title is read before the native one', () => {
  const [theme] = anime.animethemes
  const song = { ...theme!.song, title: { romaji: 'Yuusha', native: '勇者' } }
  expect(normalizeThemes({ ...anime, animethemes: [{ ...theme!, song }] })[0]!.title).toBe('Yuusha')
})

test('a group credited once per member is one artist', () => {
  const [theme] = anime.animethemes
  const group = { artist: { name: { main: 'Aqours' } } }
  const themes = normalizeThemes({ ...anime, animethemes: [{ ...theme!, song: { ...theme!.song, performances: [group, group, group] } }] })
  expect(themes[0]!.artists).toEqual(['Aqours'])
})

test('grouped variants carry their label and follow ungrouped themes in source group order', () => {
  const [op1, ed1, , op2] = anime.animethemes
  const dub = { ...op1!, group: { name: 'English Version' } }
  const fourKids = { ...op1!, group: { name: 'English Version - 4Kids' }, song: { ...op1!.song, title: { romaji: 'One Piece Theme', native: null } } }
  const themes = normalizeThemes({ ...anime, animethemes: [dub, op2!, fourKids, ed1!, op1!] })
  expect(themes.map(theme => [theme.kind, theme.sequence, theme.group, theme.title])).toEqual([
    ['OP', 1, null, 'Yuusha'],
    ['OP', 2, null, 'Haru'],
    ['ED', 1, null, 'Anytime Anywhere'],
    ['OP', 1, 'English Version', 'Yuusha'],
    ['OP', 1, 'English Version - 4Kids', 'One Piece Theme'],
  ])
})

const rig = () => {
  const bodies: { query: string, variables: Record<string, unknown> }[] = []
  const ctx = {
    fetch: async (url: string, init?: { body?: string }) => {
      if (url !== 'https://graphql.animethemes.moe/') throw new Error(`fixture has no route for ${url}`)
      bodies.push(JSON.parse(init?.body ?? '{}'))
      return { ok: true, status: 200, json: async () => FRIEREN }
    },
  } as never
  return { bodies, ctx }
}

const open = async (ctx: never, uri: string, details?: boolean) => {
  const subscribe = (resolvers.Subscription as any).media.subscribe
  const { value } = await subscribe(undefined, { input: { uri, details } }, ctx).next()
  return value.media
}

test('only the title page asks, once, and the answer names back only the id it was asked with', async () => {
  const { bodies, ctx } = rig()
  expect(await open(ctx, 'ag:(anilist:154587,mal:52991)')).toBeNull()
  expect(bodies, 'the modal and the listing send nothing').toHaveLength(0)

  const media = await open(ctx, 'ag:(anilist:154587,mal:52991)', true)
  expect(bodies.map(body => body.variables)).toEqual([{ site: 'MAL', id: 52991 }])
  expect(bodies[0]!.query).toContain('filterAnimeByExternalSite(')
  expect(bodies[0]!.query).toMatch(/\bentries\s*\{[^}]*version[^}]*episodes[^}]*resources\s*\{\s*site\s+link\s*\}/)
  expect(bodies[0]!.query).not.toMatch(/\bvideos\b/)
  expect(media.uri).toBe('animethemes:4136')
  expect(media.url).toBe('https://animethemes.moe/anime/sousou_no_frieren')
  expect(media.handles.map((handle: { node: { uri: string } }) => handle.node.uri)).toEqual(['mal:52991'])
  expect(media.themes).toHaveLength(4)
})

test('a title with no MyAnimeList id is asked by its AniList id', async () => {
  const { bodies, ctx } = rig()
  const media = await open(ctx, 'ag:(anilist:154587)', true)
  expect(bodies.map(body => body.variables)).toEqual([{ site: 'ANILIST', id: 154587 }])
  expect(media.handles.map((handle: { node: { uri: string } }) => handle.node.uri)).toEqual(['anilist:154587'])
})
