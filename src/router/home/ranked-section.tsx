import type { ComponentProps } from 'preact'
import type { FrameSize } from './trending-art'

import { css } from '@emotion/react'
import { lazy, Suspense } from 'preact/compat'
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { useIntl } from 'react-intl'

import MediaSection from './media-section'
import { artUrls, featuredArt, fillsFrame } from './trending-art'
import { bandHeight } from './trending-style'
import { panel } from './trending-motion'
import { loadedSize } from '../../utils/use-cover-url'

const TrendingShelf = lazy(() => import('./trending-shelf'))

const layout = css`
  position: relative;
  container-type: inline-size;
  &[data-anilist] { --trending-height: 400px; }
  > .measure { position: absolute; inset: 0; overflow: clip; visibility: hidden; pointer-events: none; }
  > .home-row + .home-row { margin-top: 4rem; }
  > .home-row + [data-continuation] { margin-top: 1rem; }
  @media (max-width: 768px) { > .home-row + .home-row { margin-top: 2.5rem; } }
`

type Section = ComponentProps<typeof MediaSection>

/** Check the same full-sized frame for every position so that selecting a
 * neighbour can never substitute a small cover for the featured picture. */
const WithArtwork = ({ section, ranked }: { section: Section, ranked: boolean }) => {
  const intl = useIntl()
  const { name, title, mediaNodes } = section
  const measure = useRef<HTMLDivElement>(null)
  const [band, setBand] = useState<FrameSize>()
  const [failed, fail] = useState(new Set<string>())
  const [ready, setReady] = useState(new Map<string, string>())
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
    const artwork = ready.get(media._id)
    return artwork && !failed.has(artwork) && artUrls(media).includes(artwork) ? [{ ...media, artwork }] : []
  })
  const sides = band && band.width > 650 && approved.length >= 5 ? 2 : 1
  const frame = band && { width: panel(band.width, sides, 0).width, height: band.height }
  const show = frame && approved.length >= 3 && approved.every(card => fillsFrame(loadedSize(card.artwork), frame))
  const remaining = mediaNodes.filter(media => !approved.some(item => item._id === media._id))
  const original = <MediaSection {...section}/>
  return (
    <div className="home-row" css={layout} data-anilist={!ranked || undefined}>
      <div className="measure" aria-hidden="true"><div ref={measure} css={bandHeight}/></div>
      {!show ? original : <Suspense fallback={original}>
        {ranked && <MediaSection {...section} mediaNodes={remaining.length >= 3 ? remaining : mediaNodes}/>}
        <TrendingShelf name={ranked ? 'trending-' + name : name} cards={approved} frame={frame} failed={failed}
          reject={url => fail(held => new Set(held).add(url))}
          title={ranked ? intl.formatMessage({ id: 'Trending', defaultMessage: 'Trending' }) : title}/>
        {!ranked && remaining.length > 0 && <div data-continuation="">
          <MediaSection {...section} name={name + '-cards'} mediaNodes={remaining} continuation/>
        </div>}
      </Suspense>}
    </div>
  )
}

/** A dedicated Trending row, or highlights from a site's single popularity ranking. */
export default function RankedSection({ feature, ...section }: Section & { feature?: 'trending' | 'ranked' }) {
  if (!feature || section.mediaNodes.length < 3) return <MediaSection {...section}/>
  return <WithArtwork section={section} ranked={feature === 'ranked'}/>
}
