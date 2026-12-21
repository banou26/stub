import type { MediaCategory } from '../../generated/schema/types.generated'

// `ani` is any animation, so the production countries say anime, and only when ALL of them are in the
// set: US shows animated in Korea (Avatar: The Last Airbender, KR, MY, SG, US) and Golden Axe (JP, US)
// are not anime. Co-produced anime such as Lazarus (JP, US) is lost here and kept by TVmaze and AniList.
const ANIME_COUNTRIES = ['JP', 'CN', 'KR']

type CategoryFields = { objectType?: string, content: {
  genres?: { shortName: string }[] | null
  productionCountries?: string[] | null
} }

const isAnime = ({ content }: CategoryFields) =>
  Boolean(content.genres?.some(genre => genre.shortName === 'ani')
    && content.productionCountries?.length
    && content.productionCountries.every(country => ANIME_COUNTRIES.includes(country)))

/** The categories Stub applies to JustWatch catalogue and detail rows for site filtering. */
export const categoriesOf = (node: CategoryFields): MediaCategory[] => {
  const format = node.objectType === 'MOVIE' ? 'MOVIE' : 'SERIES'
  return isAnime(node) ? ['ANIME', format] : [format]
}
