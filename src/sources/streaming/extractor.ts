import type { ExtractorDefinition, ExtractorServerContext } from '../../worker/extractor'
import type { Media } from '../../generated/schema/types.generated'

import { fromAggregatedUri, fromUri, isAggregatedUri, isUri } from '../../utils/uri'
import { makeMedia, makeMovieEpisode } from '../utils'
import { films, newSites } from './services'

/** Resolve only films with a confirmed movie identity. The index stays off the initial loading path. */
export const publicMovie = async (origin: string, uri: string, ctx: Pick<ExtractorServerContext, 'fetch' | 'language'>): Promise<Media | null> => {
  const ids = isAggregatedUri(uri) ? fromAggregatedUri(uri)?.handleUrisValues ?? [] : isUri(uri) ? [fromUri(uri)] : []
  const known = ids.filter(key => ['tmdb', 'omdb', 'imdb', 'wikicommons', 'nfb'].includes(key.origin))
  if (!known.length || !known.some(key => key.id.startsWith('tt') || key.id.startsWith('movie-'))) return null
  const { matchFilm, filmEdition } = await import('./commons')
  const film = matchFilm(known)
  if (!film) return null
  const edition = await filmEdition(origin, film, ctx.fetch, ctx.language)
  if (!edition) return null
  const media = makeMedia({
    origin, id: film[0], categories: ['MOVIE'], episodeCount: 1, url: edition.creditUrl,
    handles: known.filter(key => key.origin !== origin).map(key => makeMedia(key)),
  })
  media.episodes = [makeMovieEpisode(media, {
    id: media.id + '.' + edition.key, url: 'attribution' in edition ? edition.creditUrl : edition.url,
    videoQualities: 'height' in edition ? [edition.height + 'p'] : undefined,
  })]
  return media
}

/** Regional sources share the existing JustWatch response and do not run individual catalogue searches. */
export const sources: ExtractorDefinition[] = newSites.map(({ origin, name, url }) => {
  const site = { origin, name, originUrl: url, isApiOnly: false }
  if (!films.some(source => source.origin === origin)) return { ...site, categories: ['MOVIE', 'SERIES'], resolvers: {} }
  return {
    ...site, categories: ['MOVIE'], supportedUris: ['imdb', 'omdb', 'tmdb'],
    resolvers: { Subscription: { media: {
      subscribe: async function* (_, { input }, ctx: ExtractorServerContext) {
        yield { media: input?.uri ? await publicMovie(origin, input.uri, ctx).catch(() => null) : null }
      },
    } } },
  }
})
