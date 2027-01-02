import type { Media } from '../generated/schema/types.generated'
import type { MediaType } from '../generated/graphql'
import type { CoverOwner } from '../utils/use-cover-url'
import type { AllCSSProperties } from 'preact'
import type { HTMLAttributes, ReactNode, Ref } from 'react'
import type { Path } from 'wouter'

import { css } from '@emotion/react'
import { useMemo } from 'preact/hooks'
import { Link } from 'wouter'

import { intl } from '../i18n'
import { bookCount } from '../router/title/facts'
import { isMovieMedia, runtimeText } from '../router/home/movie'
import { isAniListCover } from '../sources/cover'
import { bookCategoryOf } from '../worker/graph/plugins/origins'
import { MediaFriends } from './media-friends'
import { PosterCaption, posterStyle } from './poster'
import TextEllipsis from './text-ellipsis'
import { headerImages, useCoverUrl } from '../utils/use-cover-url'
import { useDisplayTitle } from '../utils/use-title-preference'

/** All listing layouts judge sharpness at grid size. A cached fallback gives way to the merged AniList portrait. */
export const CARD_COVER = { box: { width: 250, height: 350 }, preferred: isAniListCover }
export const LANDSCAPE_BOX = { width: 370, height: 212 }

const style = css`
&.card {
  background-color: #191919;
  background-size: cover;
}

&.card, .card {
  position: relative;
  display: flex;
  flex-direction: column;
  justify-content: flex-end;
  font-size: 2.5rem;
  overflow: hidden;
  border-radius: 1rem;

  height: 35rem;
  width: 25rem;

  &.link {
    position: absolute;
    inset: 0;
  }

  > [data-friends] {
    position: absolute;
    top: 0.8rem;
    inset-inline-start: 0.8rem;
    background: rgba(0, 0, 0, 0.75);
    padding: 0.3rem 0.8rem;
    border-radius: 1rem;
    pointer-events: none;
  }
  > .kind-tag ~ [data-friends] { top: 3.4rem; }

  .information {
    width: 100%;
    text-shadow: rgb(0 0 0 / 80%) 1px 1px 0;
    background:
      linear-gradient(
        0deg,
        rgba(0,0,0,0.5) 0%,
        rgba(0,0,0,0.5) calc(100% - 1rem),
        rgba(0,0,0,0) 100%
      );

    display: flex;
    flex-direction: column;
    justify-content: center;
    align-items: center;
    text-align: center;
    padding: 1rem 2rem 0rem 2rem;
    color: white;
    font-size: 2.5rem;
    overflow: hidden;
    pointer-events: none;
    max-height: 10rem;

    .title {
      width: 100%;
      max-height: 10rem;

      font-size: 2.2rem;
      font-weight: bold;
      margin: .5rem 0;
    }

    .title-text {
      color: white;
      position: relative;
    }

    .kind-line {
      flex: none;
      margin: -0.2rem 0 0.9rem;
      font-size: 1.3rem;
      font-weight: 600;
      line-height: 1.6rem;
    }
  }

  /* a band a tenth darker under a kind line: a word this small over a white cover reads at 3.98 to 1 on 50% black, and
     at 5.74 to 1 on 60% */
  &.kinded .information {
    background:
      linear-gradient(
        0deg,
        rgba(0,0,0,0.6) 0%,
        rgba(0,0,0,0.6) calc(100% - 1rem),
        rgba(0,0,0,0) 100%
      );
  }

  /* a title taller than the card is cut at its end, so the kind line keeps its place under it; the clip reaches 2 px past
     the box, so a glyph's outline still draws whole */
  &.kinded .information .title {
    min-height: 0;
    overflow: clip;
    overflow-clip-margin: 0.2rem;
  }

  &.full-title .information,
  &.full-title .information .title {
    max-height: none;
  }
}

@media (max-width: 768px) {
  &.card {
    width: 100%;
    height: auto;
    aspect-ratio: 5 / 7;
  }
}
`

type Props = Omit<HTMLAttributes<HTMLDivElement>, 'style'> & {
  ref?: Ref<HTMLDivElement>
  style?: AllCSSProperties
  media: Pick<Media, 'titles' | 'covers' | 'episodeCount' | 'chapterCount' | 'volumeCount'> & CoverOwner & {
    banners?: Media['banners']
    ratings?: Media['ratings']
    duration?: number | null
    type?: string | null
    categories?: readonly string[] | null
  }
  to: Path
  layout?: 'poster' | 'landscape'
  posterBox?: { width: number, height: number }
  ellipsis?: boolean
  standIn?: boolean
  kind?: ReactNode
}

/** Keep the viewer's merge order, using a cropped banner only if no portrait loads. */
export const posterImages = (covers: Media['covers'] = [], banners: Media['banners'] = []) => [...covers, ...banners]

const countOf = (media: Props['media']) => {
  const work = { ...media, type: media.type as MediaType }
  if (bookCategoryOf(media.type)) return bookCount(work)
  if (isMovieMedia(media)) return runtimeText(media.duration)
  return media.episodeCount ? intl.formatMessage({
    id: '{count, plural, one {{count} EP} other {{count} EPS}}',
    defaultMessage: '{count, plural, one {{count} EP} other {{count} EPS}}',
  }, { count: media.episodeCount }) : undefined
}

/** Home supplies a layout and optional progress. The search grid supplies its kind as a line below the title. */
const MediaTitle = ({ media, to, layout, posterBox, ellipsis = true, standIn = false, kind, children, ...rest }: Props) => {
  const title = useDisplayTitle(media.titles)?.title
  const { covers, banners } = media
  const images = useMemo(() => layout === 'landscape' ? headerImages({ covers, banners })
    : layout === 'poster' ? posterImages(covers, banners) : covers, [layout, covers, banners])
  // A cached portrait, however sharp, must give way to the landscape still when it loads.
  const coverUrl = useCoverUrl(images, media, layout === 'landscape'
    ? { standIn, box: banners?.length ? undefined : LANDSCAPE_BOX }
    : { standIn, ...CARD_COVER, box: posterBox ?? CARD_COVER.box, portraitCount: covers.length })
  const mal = layout === 'poster' && !kind && media.ratings?.find(rating => rating.source === 'MAL' && rating.scale === 10 && rating.value > 0 && rating.value <= 10)

  return (
    <div
      {...rest}
      css={layout ? posterStyle : style}
      data-layout={layout}
      className={`card category-item${ellipsis ? '' : ' full-title'}${kind ? ' kinded' : ''}`}
      style={{ ...rest.style, backgroundImage: coverUrl && `url(${coverUrl})` }}
    >
      <Link
        tabIndex={-1}
        aria-hidden={layout ? true : undefined}
        to={to}
        className="card link"
      />
      {layout
        ? <PosterCaption to={to} title={title || intl.formatMessage({ id: 'Unknown title', defaultMessage: 'Unknown title' })}
            progress={kind} count={kind || layout === 'landscape' ? undefined : countOf(media)}
            rating={mal ? `${mal.source} ${mal.value.toFixed(2)}` : undefined}/>
        : <div className="information">
          <div className="title">
            <Link to={to} className="title-text">
              {ellipsis ? <TextEllipsis key={title}>{title}</TextEllipsis> : title}
            </Link>
          </div>
          {kind ? <div className="kind-line">{kind}</div> : undefined}
        </div>}
      {children}
      {media.uri && <MediaFriends uri={media.uri} medium={bookCategoryOf(media.type) ? 'BOOK' : 'VIDEO'} view="compact"/>}
    </div>
  )
}

export default MediaTitle
