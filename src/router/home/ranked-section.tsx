import type { ComponentProps } from 'preact'
import type { FrameSize } from './trending-art'
import type { SearchFilters } from '../search/params'

import { css } from '@emotion/react'
import { lazy, Suspense } from 'preact/compat'
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { useIntl } from 'react-intl'

import MediaSection from './media-section'
import RowTitle from './row-title'
import { searchPath } from '../search/params'
import { MediaCategory } from '../../generated/graphql'
import Placeholder from '../../components/placeholder'
import { artUrls, featuredArt, fillsFrame } from './trending-art'
import { bandHeight, trendingStyle } from './trending-style'
import { panel, panelSides } from './trending-motion'
import { loadedSize } from '../../utils/use-cover-url'

const TrendingShelf = lazy(() => import('./trending-shelf'))

const layout = css`
  position: relative;
  container-type: inline-size;
  &[data-anilist] { --trending-height: 400px; }
  > .measure { position: absolute; inset: 0; overflow: clip; visibility: hidden; pointer-events: none; }
  > .home-row + .home-row { margin-top: 4rem; }
  @media (max-width: 768px) { > .home-row + .home-row { margin-top: 2.5rem; } }
`

type Section = ComponentProps<typeof MediaSection>
type Category = NonNullable<SearchFilters['category']>

/** Check the same full-sized frame for every position so that selecting a
 * neighbour can never substitute a small cover for the featured picture. */
const WithArtwork = ({ section, category }: { section: Section, category: Category }) => {
  const intl = useIntl()
  const { name, title, mediaNodes } = section
  const ranked = category === MediaCategory.Movie || category === MediaCategory.Series
  const titleTo = searchPath({ category, trending: true })
  const heading = ranked ? intl.formatMessage({ id: 'Trending', defaultMessage: 'Trending' }) : title
  const shelf = ranked ? 'trending-' + name : name
  const measure = useRef<HTMLDivElement>(null)
  const [band, setBand] = useState<FrameSize>()
  const [failed, fail] = useState(new Set<string>())
  const [ready, setReady] = useState<Map<string, string>>()
  const candidates = mediaNodes.flatMap(media => media.titles[0]?.title
    ? [{ id: media._id, urls: artUrls(media).filter(url => !failed.has(url)) }] : [])
  const key = JSON.stringify(candidates)
  useLayoutEffect(() => {
    const box = measure.current!
    const resize = new ResizeObserver(() => setBand({ width: box.clientWidth, height: box.clientHeight }))
    const approach = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return
      approach.disconnect()
      resize.observe(box)
    }, { rootMargin: '600px 0px' })
    approach.observe(box)
    return () => { approach.disconnect(); resize.disconnect() }
  }, [])
  useEffect(() => {
    if (!band?.width || !band.height) return
    const controller = new AbortController()
    void featuredArt(candidates, band, controller.signal).then(next => {
      if (!controller.signal.aborted) setReady(next)
    })
    return () => controller.abort()
  }, [band, key])

  const approved = mediaNodes.flatMap(media => {
    const artwork = ready?.get(media._id)
    return artwork && !failed.has(artwork) && artUrls(media).includes(artwork) ? [{ ...media, artwork }] : []
  })
  const sides = panelSides(band?.width ?? 0, approved.length)
  const frame = band && { width: panel(band.width, sides, 0).width, height: band.height }
  const show = band && frame && approved.length > 0 && approved.every(card => fillsFrame(loadedSize(card.artwork), frame))
  const popular = ranked && show ? mediaNodes.filter(media => !approved.some(item => item._id === media._id)) : mediaNodes
  const pending = <Placeholder className="pending-art"/>
  return (
    <div className="home-row" css={layout} data-anilist={!ranked || undefined}>
      <div className="measure" aria-hidden="true"><div ref={measure} css={bandHeight}/></div>
      {ranked && !!popular.length && <MediaSection {...section} mediaNodes={popular}/>}
      {(!ranked || show) && <section className="home-row" css={trendingStyle} aria-label={heading}
        data-shelf={shelf} data-trending={show ? '' : undefined} data-sides={sides} aria-busy={!ready}>
        <div className="trend-heading"><RowTitle title={heading} to={titleTo}/></div>
        {show ? <Suspense fallback={pending}>
          <TrendingShelf name={shelf} anime={category === MediaCategory.Anime} cards={approved} frame={frame} width={band.width}
            sides={sides} failed={failed} reject={url => fail(held => new Set(held).add(url))}/>
        </Suspense> : !ready && pending}
      </section>}
    </div>
  )
}

/** A dedicated Trending row, or highlights from a site's single popularity ranking. */
export default function RankedSection({ trending, ...section }: Section & { trending?: Category }) {
  if (!trending || !section.mediaNodes.length) return <MediaSection {...section}/>
  return <WithArtwork section={section} category={trending}/>
}
