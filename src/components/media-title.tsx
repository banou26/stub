import type { Media } from '../generated/schema/types.generated'
import type { CoverOwner } from '../utils/use-cover-url'
import type { AllCSSProperties } from 'preact'
import type { HTMLAttributes, ReactNode, Ref } from 'react'
import type { Path } from 'wouter'

import { css } from '@emotion/react'
import { Link } from 'wouter'
import { bookCategoryOf } from '../worker/graph/plugins/origins'
import { MediaFriends } from './media-friends'
import TextEllipsis from './text-ellipsis'
import { useCoverUrl } from '../utils/use-cover-url'

/**
 * The size of the grid's card in CSS px (25rem x 35rem at the 62.5% root font size), the largest image
 * of the listing's three layouts, which every listing card judges a cover's sharpness by.
 */
export const CARD_BOX = { width: 250, height: 350 }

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

/* On mobile the search grid wants fluid cards (it sets no inline size); the home
   carousel pins each cell with an inline width+height from react-window, which wins
   over these, so it's unaffected. */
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
  media: Pick<Media, 'titles' | 'covers'> & CoverOwner & { type?: string | null }
  to: Path
  ellipsis?: boolean
  standIn?: boolean
  kind?: ReactNode
}

/** A cover card with its title over the picture, and `kind`, when given, as a line of its own under the title. */
const MediaTitle = ({ media, to, ellipsis = true, standIn = false, kind, children, ...rest }: Props) => {
  const title = media.titles?.at(0)?.title
  const coverUrl = useCoverUrl(media.covers, media, { standIn, box: CARD_BOX })

  return (
    <div
      {...rest}
      css={style}
      className={`card category-item${ellipsis ? '' : ' full-title'}${kind ? ' kinded' : ''}`}
      style={{ ...rest.style, backgroundImage: coverUrl && `url(${coverUrl})` }}
    >
      <Link
        tabIndex={-1}
        to={to}
        className="card link"
      />
      <div className="information">
          <div className="title">
            <Link to={to} className="title-text">
              {ellipsis ? <TextEllipsis key={title}>{title}</TextEllipsis> : title}
            </Link>
          </div>
          {kind ? <div className="kind-line">{kind}</div> : undefined}
      </div>
      {children}
      {media.uri && <MediaFriends uri={media.uri} medium={bookCategoryOf(media.type) ? 'BOOK' : 'VIDEO'} view="compact"/>}
    </div>
  )
}

export default MediaTitle
