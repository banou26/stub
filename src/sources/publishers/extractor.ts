import type { ExtractorDefinition } from '../../worker/extractor'
import { providers } from './providers'

/** The page reads these sources from the book's AniList links, using its DOM to parse the public catalogue. */
export const sources: ExtractorDefinition[] = providers.map(({ origin, name, host }) => ({
  origin, name, originUrl: 'https://' + host, isApiOnly: false,
  categories: ['MANGA'],
  resolvers: {},
}))
