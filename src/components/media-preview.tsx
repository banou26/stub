import type { HTMLAttributes, Ref } from 'react'

import type { Media } from '../generated/schema/types.generated'
import type { MediaType } from '../generated/graphql'
import type { CoverOwner } from '../utils/use-cover-url'

import { css } from '@emotion/react'
import { useIntl } from 'react-intl'
import { Link } from 'wouter'
import { useEffect, useState } from 'preact/hooks'

import { getRoutePath, Route } from '../router/path'
import { isMovieMedia } from '../router/home/movie'
import { bookCount } from '../router/title/facts'
import { bookCategoryOf } from '../worker/graph/plugins/origins'
import YoutubeMinimalPlayer from './yt-minimal-player'
import { useCoverUrl } from '../utils/use-cover-url'
import { slowConnection, type ConnectionReading } from '../utils/theater'
import { useMediaQuery } from '../utils/use-media-query'
import ShareButton from './share-button'
import { MediaFriends } from './media-friends'
import KindTag, { type Kinded } from './kind-tag'

const style = css`
  position: absolute;
  inset: 0;
  background-size: cover;
  background-position: center 32%;
  opacity: var(--lift-art, 1);
  color: #fff;

  > a {
    position: absolute;
    inset: 0;
    color: inherit;
    text-decoration: none;
    cursor: grab;
  }

  .content {
    position: absolute;
    bottom: 0;
    left: 50%;
    width: var(--lift-panel, 100%);
    padding: 9rem 2.3rem 2rem;
    background: linear-gradient(transparent, rgb(8 8 10 / 85%) 48%, rgb(8 8 10 / 96%));
    opacity: var(--lift-copy, 1);
    transform: translate(-50%, calc(1.1rem * (1 - var(--lift-copy, 1))));
  }
  .title, .description {
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    overflow: hidden;
    overflow-wrap: anywhere;
  }
  .title {
    font-size: 2.55rem;
    font-weight: 650;
    line-height: 1.08;
    letter-spacing: -.025em;
  }
  .top {
    display: flex;
    align-items: center;
    gap: .8rem;
    min-height: 2rem;
    margin: .65rem 0 .5rem;
    font-size: 1.25rem;
    font-weight: 550;
  }
  .top > .kind-tag {
    position: static;
    background: rgba(255, 255, 255, .13);
  }
  .description { font-size: 1.3rem; color: #e5e5e8; line-height: 1.42; }

  & > .share {
    position: absolute;
    top: 1.2rem;
    inset-inline-end: 1.2rem;
    z-index: 1;
    color: #fff;
    background: rgb(15 15 16 / 70%);
    border: 1px solid #ffffff40;
    border-radius: 50%;
    opacity: var(--lift-copy, 1);
  }
  & > .share:hover { background: #29292c; }
  @media (max-width: 520px), (max-height: 460px) {
    .content { padding: 6rem 1.5rem 1.3rem; }
    .title { font-size: 1.8rem; }
    .description { -webkit-line-clamp: 1; }
  }
`

function Trailer({ url, failed }: { url: string, failed: () => void }) {
  const [ready, setReady] = useState(false)
  useEffect(() => {
    // Wait for the artwork to expand before loading a player for a passing pointer.
    const timer = setTimeout(() => setReady(true), 320)
    return () => clearTimeout(timer)
  }, [])
  return ready ? <YoutubeMinimalPlayer volume={0} waitForPlayback url={url} onError={failed}/> : null
}

/**
 * A listing card's hover card: the title's trailer or its cover, its title, its count and kind, and its description. A
 * book plays no trailer and counts its chapters, a novel its volumes, once AniList counts them.
 */
export const MediaPreview = ({ ref, media, destination, ...rest }: HTMLAttributes<HTMLDivElement> & { ref?: Ref<HTMLDivElement>, destination?: string, media: Pick<Media, '_id' | 'uri' | 'titles' | 'shortDescriptions' | 'trailers' | 'covers' | 'episodeCount' | 'chapterCount' | 'volumeCount'> & CoverOwner & Kinded & { banners?: Media['banners'] } }) => {
  const intl = useIntl()
  const title = media.titles[0]?.title || intl.formatMessage({ id: 'Unknown title', defaultMessage: 'Unknown title' })
  const to = destination ?? getRoutePath(Route.MEDIA, { uri: media.uri, name: title })
  const shortDescription = media.shortDescriptions[0]?.shortDescription
  const banner = useCoverUrl(media.banners, media)
  const book = Boolean(bookCategoryOf(media.type))
  const count = book ? bookCount({ ...media, type: media.type as MediaType }) : undefined

  const [failed, setFailed] = useState<string[]>([])
  const reduced = useMediaQuery('(prefers-reduced-motion: reduce)')
  const slow = slowConnection((globalThis.navigator as { connection?: ConnectionReading })?.connection)
  const trailer = book || slow || reduced ? undefined : media.trailers.find(item => item.url && !failed.includes(item.uri))
  return (
    <div ref={ref} className="title-hovercard" css={style}
      style={{ backgroundImage: banner && `url("${banner}")` }} {...rest}>
      {trailer?.url && (
        <div className="title-hovercard-player">
          <Trailer key={trailer.uri} url={trailer.url} failed={() => setFailed(list => [...list, trailer.uri])}/>
        </div>
      )}
      <Link to={to} tabIndex={-1}>
        <div className="content">
          <div className='title'>
            {title}
          </div>
          <div className="top">
            {
              book ? count && <span className="episodes">{count}</span>
              : isMovieMedia(media) ? undefined : (
                <span className="episodes">
                  {
                    media.episodeCount != null
                      ? intl.formatMessage({ id: '{count, plural, one {{count} Episode} other {{count} Episodes}}', defaultMessage: '{count, plural, one {{count} Episode} other {{count} Episodes}}' }, { count: media.episodeCount })
                      : intl.formatMessage({ id: '? Episodes', defaultMessage: '? Episodes' })
                  }
                </span>
              )
            }
            <KindTag media={media}/>
          </div>
          {shortDescription && <div className="description">{shortDescription}</div>}
          <MediaFriends uri={media.uri} medium={book ? 'BOOK' : 'VIDEO'} view="preview"/>
        </div>
      </Link>
      <ShareButton className="share" path={getRoutePath(Route.TITLE, { uri: media.uri, name: title })} title={title}/>
    </div>
  )
}
