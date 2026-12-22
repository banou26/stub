import type { HTMLAttributes, Ref } from 'react'

import type { Media } from '../generated/schema/types.generated'
import type { MediaType } from '../generated/graphql'
import type { CoverOwner } from '../utils/use-cover-url'

import { css } from '@emotion/react'
import { useIntl } from 'react-intl'
import { Link } from 'wouter'
import { useCallback, useMemo, useState } from 'preact/hooks'

import { getRoutePath, Route } from '../router/path'
import { isMovieMedia } from '../router/home/movie'
import { bookCount } from '../router/title/facts'
import { bookCategoryOf } from '../worker/graph/plugins/origins'
import YoutubeMinimalPlayer from './yt-minimal-player'
import { useCoverUrl } from '../utils/use-cover-url'
import TextEllipsis from '../components/text-ellipsis'
import ShareButton from './share-button'
import { MediaFriends } from './media-friends'
import KindTag, { type Kinded } from './kind-tag'

const style = css`
position: relative;
display: grid;
background-color: rgb(35, 35, 35);
border-radius: 1rem;
user-select: none;

width: 70rem;

a {
  color: #fff;
  text-decoration: none;
}

.content {
  padding: 2rem;
  width: 70rem;

  .title {
    margin-bottom: .5rem;
    font-size: 2rem;
    font-weight: 600;
  }

  /* as tall as the tag, so a tag a later source names moves nothing; the tag stays by the count, as the card runs
     past a narrow window */
  .top {
    display: flex;
    align-items: center;
    gap: 1rem;
    min-height: 2rem;
    margin-bottom: 1rem;
    font-size: 1.5rem;
    font-weight: 600;
  }

  .top > .kind-tag {
    position: static;
    background: rgba(255, 255, 255, 0.1);
  }

  .description {
    overflow: hidden;
    text-overflow: ellipsis;
    font-size: 1.25rem;
    font-weight: 500;
    max-height: 5rem;
  }
}

/* over the trailer, since the card's text is all one link */
& > .share {
  position: absolute;
  top: 1rem;
  inset-inline-end: 1rem;
  z-index: 1;
  background: rgba(0, 0, 0, 0.6);
}

.title-hovercard-player {
  position: relative;
  background-color: #000;
  overflow: hidden;
  border-top-left-radius: 1rem;
  border-top-right-radius: 1rem;
  user-select: none;
  height: 39.25rem;
  width: 70rem;
}

.trailer-fallback-cover {
  position: relative;
  display: grid;
  grid-template: "container";
  background-color: #000;
  overflow: hidden;
  border-top-left-radius: 1rem;
  border-top-right-radius: 1rem;
  user-select: none;
  overflow: hidden;
  height: 39.25rem;
  width: 70rem;
  background-size: cover;
  background-position: center;
}
`

/**
 * A listing card's hover card: the title's trailer or its cover, its title, its count and kind, and its description. A
 * book plays no trailer and counts its chapters, a novel its volumes, once AniList counts them.
 */
export const MediaPreview = ({ ref, media, destination, ...rest }: HTMLAttributes<HTMLDivElement> & { ref: Ref<HTMLDivElement>, destination?: string, media: Pick<Media, '_id' | 'uri' | 'titles' | 'shortDescriptions' | 'trailers' | 'covers' | 'episodeCount' | 'chapterCount' | 'volumeCount'> & CoverOwner & Kinded }) => {
  const intl = useIntl()
  const title = useMemo(() => media?.titles?.at(0)?.title, [media])
  const to = destination ?? getRoutePath(Route.MEDIA, { uri: media.uri, name: title })
  const shortDescription = useMemo(() => media?.shortDescriptions?.at(0)?.shortDescription, [media])
  const cover = useCoverUrl(media?.covers, media)
  const book = Boolean(bookCategoryOf(media.type))
  const count = book ? bookCount({ ...media, type: media.type as MediaType }) : undefined

  const [bannedTrailerUris, setBannedTrailerUris] = useState<string[]>([])
  const selectedTrailer = useMemo(() => book ? undefined : media?.trailers.filter((trailer) => !bannedTrailerUris.includes(trailer.uri)).at(0), [bannedTrailerUris, book])

  const onTrailerError = useCallback(() => {
    if (!selectedTrailer) return
    setBannedTrailerUris([...bannedTrailerUris, selectedTrailer.uri])
  }, [selectedTrailer, bannedTrailerUris])

  return (
    <div
      ref={ref}
      className="title-hovercard"
      css={style}
      {...rest}
    >
      {
        selectedTrailer?.url
          ? (
            <YoutubeMinimalPlayer
              volume={0}
              url={selectedTrailer?.url}
              onError={onTrailerError}
              redirectTo={to}
              className="title-hovercard-player"
            />
          )
          : (
            cover
              ? (
                <Link
                  className="trailer-fallback-cover"
                  style={{ backgroundImage: `url(${cover})` }}
                  to={to}
                />
              )
              : undefined
          )
      }
      <Link to={to}>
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
          <TextEllipsis className="description">
            {shortDescription}
          </TextEllipsis>
          <MediaFriends uri={media.uri} medium={book ? 'BOOK' : 'VIDEO'} view="preview"/>
        </div>
      </Link>
      <ShareButton className="share" path={getRoutePath(Route.TITLE, { uri: media.uri, name: title })} title={title}/>
    </div>
  )
}
