import type { ComponentProps } from 'preact'

import { lazy, Suspense } from 'preact/compat'
import { useIntl } from 'react-intl'

import MediaSection from './media-section'

const TrendingShelf = lazy(() => import('./trending-shelf'))

/** A dedicated Trending row, or highlights from a site's single popularity ranking. */
export default function RankedSection({ feature, ...section }: ComponentProps<typeof MediaSection> & {
  feature?: 'trending' | 'ranked'
}) {
  const intl = useIntl()
  const { name, title, mediaNodes } = section
  if (!feature) return <MediaSection {...section}/>
  const picks = mediaNodes.filter(media => media.titles[0]?.title && (media.banners?.length || media.covers.length))
  if (picks.length < 3) return <MediaSection {...section}/>

  const ranked = feature === 'ranked'
  const featured = ranked ? picks.slice(0, 7) : picks
  // Keep the ordinary first row in view below the theater. With a full
  // ranking, the two rows can feature distinct titles without another fetch.
  const entries = mediaNodes.length >= featured.length + 3
    ? mediaNodes.filter(media => !featured.includes(media)) : mediaNodes
  return <>
    {ranked && <MediaSection {...section} mediaNodes={entries}/>}
    <Suspense fallback={null}>
      <TrendingShelf name={ranked ? 'trending-' + name : name} cards={featured}
        title={ranked ? intl.formatMessage({ id: 'Trending', defaultMessage: 'Trending' }) : title}/>
    </Suspense>
  </>
}
