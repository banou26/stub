import type { ExtractorServerContext } from '../../worker/extractor'
import type { Resolvers, Media as GQLMedia, MediaTheme } from '../../generated/schema/types.generated'

import { youtubeVideoId } from '../../components/youtube-url'
import { extractAggregatedUriOrigin } from '../../utils/uri'
import { makeMedia } from '../utils'

export const icon = 'https://animethemes.moe/favicon-32x32.png'
export const originUrl = 'https://animethemes.moe'
export const categories = ['ANIME'] as const
export const name = 'AnimeThemes'
export const origin = 'animethemes'
export const official = false
export const metadataOnly = true
export const isApiOnly = false
export const supportedUris = ['mal', 'anilist']

// The aliases keep the source store's existing credit records readable.
const QUERY = `
  query ($site: ResourceSite!, $id: Int!) {
    findAnimeByExternalSite: filterAnimeByExternalSite(site: $site, id: [$id]) {
      id
      slug
      animethemes: themes {
        type
        sequence
        group { name }
        song {
          title { romaji native }
          performances: staff { role artist { name { main } } }
        }
        animethemeentries: entries {
          version
          episodes
          spoiler
          nsfw
          resources { site link }
        }
      }
    }
  }
`

export type AnimeThemesAnime = {
  id: number
  slug: string
  animethemes: {
    type: string
    sequence?: number | null
    group?: { name: string } | null
    song?: { title?: { romaji?: string | null, native?: string | null } | null, performances?: { role?: string, artist: { name: { main: string } } }[] | null } | null
    animethemeentries?: {
      version?: number | null
      episodes?: string | null
      spoiler?: boolean | null
      nsfw?: boolean | null
      resources?: { site: string, link: string }[] | null
    }[] | null
  }[]
}

const KINDS = ['OP', 'ED', 'IN']

const SITES: Record<string, string> = { mal: 'MAL', anilist: 'ANILIST' }

// Only the release linked to this precise version. Song and artist links can point to a different performance.
const versionsOf = ({ type, animethemeentries }: AnimeThemesAnime['animethemes'][number]) => {
  if ((type !== 'OP' && type !== 'ED') || !Array.isArray(animethemeentries)) return []
  return animethemeentries.flatMap(entry => {
    const version = entry?.version
    if (!version || !Number.isSafeInteger(version) || version < 1 || version > 2_147_483_647) return []
    const youtubeId = entry.nsfw === false && Array.isArray(entry.resources)
      ? entry.resources.map(resource => resource?.site === 'YOUTUBE' && resource.link?.startsWith('https://') ? youtubeVideoId(resource.link) : null)
        .find(id => id && /^[\w-]{11}$/.test(id))
      : null
    const episodes = typeof entry.episodes === 'string' ? entry.episodes.trim() : ''
    return [{ version, episodes: episodes || null, spoiler: entry.spoiler !== false, youtubeId: youtubeId ?? null }]
  }).sort((a, b) => a.version - b.version)
}

/** Openings, then endings, then inserts per group (ungrouped first, then groups in source order), an unnumbered one read as a first. */
export const normalizeThemes = (anime: AnimeThemesAnime): MediaTheme[] => {
  const groupOrder = new Map<string, number>()
  for (const theme of anime.animethemes) {
    const name = theme.group?.name
    if (name && !groupOrder.has(name)) groupOrder.set(name, groupOrder.size + 1)
  }
  const rankOf = (group: string | null | undefined) => group ? (groupOrder.get(group) ?? groupOrder.size + 1) : 0
  return anime.animethemes
    .map(theme => ({
      kind: theme.type,
      sequence: theme.sequence ?? null,
      group: theme.group?.name ?? null,
      title: theme.song?.title?.romaji ?? theme.song?.title?.native ?? null,
      // a group comes once per member it credits: Aqours nine times on Love Live! Sunshine!!'s opening (2026-10-12)
      artists: [...new Set(theme.song?.performances?.filter(person => !person.role || person.role === 'Performance').map(({ artist }) => artist.name.main))],
      versions: versionsOf(theme),
    }))
    .sort((a, b) => rankOf(a.group) - rankOf(b.group) || KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind) || (a.sequence ?? 1) - (b.sequence ?? 1))
}

/**
 * An enricher: asked with the MyAnimeList id the title already carries (AniList's when it has none),
 * it names back only that id and none of the other ids AnimeThemes lists, so it adds no id to a title.
 */
const fetchThemes = async (asked: { origin: string, id: string }, ctx: ExtractorServerContext): Promise<GQLMedia | null> => {
  try {
    const response = await ctx.fetch('https://graphql.animethemes.moe/', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ query: QUERY, variables: { site: SITES[asked.origin], id: Number(asked.id) } }),
    })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    const body = await response.json() as { data?: { findAnimeByExternalSite?: AnimeThemesAnime[] } }
    const shows = body.data?.findAnimeByExternalSite
    const anime = shows?.length === 1 ? shows[0] : undefined
    if (!anime || !Array.isArray(anime.animethemes)) return null
    return makeMedia({
      origin,
      id: String(anime.id),
      url: `https://animethemes.moe/anime/${anime.slug}`,
      handles: [makeMedia(asked)],
      themes: normalizeThemes(anime),
    })
  } catch (error) {
    console.error(`AnimeThemes ${asked.origin}:${asked.id} failed`, error)
    return null
  }
}

export const resolvers: Resolvers = {
  Subscription: {
    media: {
      // only the title page asks `details`, so the modal and the listing never wait on this
      subscribe: async function*(_, { input: { uri, details } }, ctx: ExtractorServerContext) {
        const asked = details && uri ? extractAggregatedUriOrigin(uri, 'mal') ?? extractAggregatedUriOrigin(uri, 'anilist') : undefined
        yield { media: asked ? await fetchThemes(asked, ctx) : null }
      }
    }
  }
}
