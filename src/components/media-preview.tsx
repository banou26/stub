import type { HTMLAttributes, Ref } from 'react'

import type { Media } from '../generated/schema/types.generated'
import type { MediaType } from '../generated/graphql'
import type { DetailsMedia } from '../router/home/media-details'
import type { CoverOwner } from '../utils/use-cover-url'

import { css } from '@emotion/react'
import { useIntl } from 'react-intl'
import { Link } from 'wouter'
import { useEffect, useState } from 'preact/hooks'

import { getRoutePath, Route } from '../router/path'
import { joinFacts } from '../i18n'
import { categories } from '../router/home/preview-facts'
import { genreLabel } from '../router/search/params'
import { bookCount, episodesLabel } from '../router/title/facts'
import { bookCategoryOf } from '../worker/graph/plugins/origins'
import YoutubeMinimalPlayer from './yt-minimal-player'
import { PreviewArt } from './preview-art'
import { slowConnection, type ConnectionReading } from '../utils/theater'
import { useMediaQuery } from '../utils/use-media-query'
import { useDisplayTitle } from '../utils/use-title-preference'
import ShareButton from './share-button'
import { MediaFriends } from './media-friends'
import KindTag, { type Kinded } from './kind-tag'

const style = css`
  position: absolute;
  inset: 0;
  &:has([data-preview-art]) { background: #08080a; }
  opacity: var(--lift-art, 1);
  color: #fff;

  > a {
    position: absolute;
    inset: 0;
    color: inherit;
    text-decoration: none;
    cursor: pointer;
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
    min-height: 2.2rem;
    margin: .65rem 0 .5rem;
    font-size: 1.25rem;
    font-weight: 550;
  }
  .top > .kind-tag {
    position: static;
    background: none;
    border: 1px solid #ffffff9c;
  }
  .genres {
    font-size: 1.3rem;
    font-weight: 550;
    line-height: 1.45;
    margin-bottom: .45rem;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  .title-hovercard-player {
    position: absolute;
    inset: 0;
    pointer-events: none;
    iframe { transition: opacity .25s ease; }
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

type PreviewProps = HTMLAttributes<HTMLDivElement> & {
  ref?: Ref<HTMLDivElement>
  destination?: string
  media: Pick<Media, '_id' | 'uri' | 'titles' | 'shortDescriptions' | 'trailers' | 'covers' | 'episodeCount' | 'chapterCount' | 'volumeCount'>
    & CoverOwner & Kinded & Partial<Pick<Media, 'banners' | 'genres' | 'studios' | 'ratings' | 'duration'>>
  details?: DetailsMedia
  play?: boolean
  requestDetails?: () => void
}

/** Keep the shelf's link and artwork while a sparse entry gains its title details. */
export const MediaPreview = ({ ref, media, destination, details, play = true, requestDetails, ...rest }: PreviewProps) => {
  const intl = useIntl()
  const title = useDisplayTitle(media.titles, details?.titles)?.title || intl.formatMessage({ id: 'Unknown title', defaultMessage: 'Unknown title' })
  const name = media.titles[0]?.title || details?.titles[0]?.title || title
  const to = destination ?? getRoutePath(Route.MEDIA, { uri: media.uri, name })
  const shortDescription = media.shortDescriptions[0]?.shortDescription
  const work = {
    type: (details?.type ?? media.type) as MediaType,
    categories: details?.categories?.length ? details.categories : media.categories,
    episodeCount: details?.episodeCount ?? media.episodeCount,
    chapterCount: details?.chapterCount ?? media.chapterCount,
    volumeCount: details?.volumeCount ?? media.volumeCount,
  }
  const book = Boolean(bookCategoryOf(work.type))
  const count = book ? bookCount(work) : episodesLabel(work)
  const genres = categories(details?.genres?.length ? details.genres : media.genres ?? []).genres
  const [failed, setFailed] = useState<string[]>([])
  const [playing, pin] = useState<string>()
  const reduced = useMediaQuery('(prefers-reduced-motion: reduce)')
  const slow = slowConnection((globalThis.navigator as { connection?: ConnectionReading })?.connection)
  const clips = book || slow || reduced || !play ? [] : [...media.trailers, ...(details?.trailers ?? [])]
    .filter(clip => clip.url && !failed.includes(clip.url))
  // A later catalogue can reorder trailers while one is already playing.
  const trailer = clips.find(clip => clip.url === playing)?.url ?? clips[0]?.url
  useEffect(() => { if (trailer) pin(trailer) }, [trailer])
  return (
    <div ref={ref} className="title-hovercard" css={style} {...rest}>
      <PreviewArt key={media._id ?? media.uri} media={media} details={details} ready={play} slow={slow} requestDetails={requestDetails}/>
      {trailer && (
        <div className="title-hovercard-player">
          <YoutubeMinimalPlayer key={trailer} url={trailer} volume={0} waitForPlayback
            onError={() => setFailed(list => [...list, trailer])}/>
        </div>
      )}
      <Link to={to} tabIndex={-1}>
        <div className="content">
          <div className='title'>
            {title}
          </div>
          <div className="top">
            {count && <span className="episodes">{count}</span>}
            <KindTag media={{ ...media, ...work }}/>
          </div>
          {genres.length > 0 && <div className="genres">{joinFacts(genres.map(genreLabel))}</div>}
          {shortDescription && <div className="description">{shortDescription}</div>}
          <MediaFriends uri={media.uri} medium={book ? 'BOOK' : 'VIDEO'} view="preview"/>
        </div>
      </Link>
      <ShareButton className="share" path={getRoutePath(Route.TITLE, { uri: media.uri, name })} title={title}/>
    </div>
  )
}
