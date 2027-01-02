import type { ComponentChildren } from 'preact'
import type { GetReleasingMediaPageSubscription } from '../../generated/graphql'
import type { RowCard, RowCellProps } from './card-row'

import { css } from '@emotion/react'
import { useCallback, useEffect, useLayoutEffect, useState } from 'preact/compat'
import { useIntl } from 'react-intl'
import { useSubscription } from 'urql'
import { GetMediaDetailsDocument, MediaDescriptionContentType } from '../../generated/graphql'
import { getRoutePath, Route } from '../path'
import MediaTitle from '../../components/media-title'
import { MediaPreview } from '../../components/media-preview'
import KindTag from '../../components/kind-tag'
import { PosterLabel } from '../../components/poster'
import RowTitle from './row-title'
import CardRow, { LANDSCAPE_CARD, PHONE_LANDSCAPE_CARD, PHONE_ROW_CARD, ROW_CARD } from './card-row'
import FocusShelf from './focus-shelf'
import { currentMedia } from './modal-media'
import { bookCategoryOf } from '../../worker/graph/plugins/origins'
import { isMovieMedia } from './movie'
import { usePosterLift } from './poster-lift'
import { useCatalogueFilter } from '../../utils/adult-titles'
import Placeholder from '../../components/placeholder'

const style = css`
display: flex;
flex-direction: column;
position: relative;
--card-gutter: 100px;

/* the cells' own size and spacing, from card-row.tsx */
& > .list-container > .pending {
  display: flex;
  gap: 10px;
  height: calc(${ROW_CARD.height}px * var(--stub-size, 1) + 5px);
  padding-inline-start: var(--card-gutter);
  overflow: hidden;

  & > * { flex: 0 0 calc(${ROW_CARD.width}px * var(--stub-size, 1)); height: calc(${ROW_CARD.height}px * var(--stub-size, 1)); border-radius: 1rem; }
}

&[data-landscape] .pending {
  height: calc(${LANDSCAPE_CARD.height}px * var(--stub-size, 1) + 5px);
  & > * { flex-basis: calc(${LANDSCAPE_CARD.width}px * var(--stub-size, 1)); height: calc(${LANDSCAPE_CARD.height}px * var(--stub-size, 1)); }
}

& > .shelf-heading {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: .8rem 2rem;
  padding-inline: var(--card-gutter);
  padding-block-end: .8rem;
  h2.title { margin: 0; padding: 0; }
  h2.title > a { padding-bottom: 0; }
}

& > .empty {
  margin: 0;
  padding-inline: var(--card-gutter);
  font-size: 1.8rem;
  color: var(--stub-muted, rgba(255, 255, 255, 0.5));
}

& > .retry {
  align-self: flex-start;
  margin-inline-start: var(--card-gutter);
  padding: 0.8rem 1.6rem;
  border: 1px solid currentColor;
  border-radius: 0.6rem;
  background: transparent;
  color: inherit;
  font: inherit;
  cursor: pointer;
}

@media (max-width: 768px) {
  --card-gutter: 1.5rem;

  & > .list-container > .pending {
    height: calc(${PHONE_ROW_CARD.height}px * var(--stub-size, 1) + 5px);

    & > * { flex-basis: calc(${PHONE_ROW_CARD.width}px * var(--stub-size, 1)); height: calc(${PHONE_ROW_CARD.height}px * var(--stub-size, 1)); }
  }
  &[data-landscape] .pending {
    height: calc(${PHONE_LANDSCAPE_CARD.height}px * var(--stub-size, 1) + 5px);
    & > * { flex-basis: calc(${PHONE_LANDSCAPE_CARD.width}px * var(--stub-size, 1)); height: calc(${PHONE_LANDSCAPE_CARD.height}px * var(--stub-size, 1)); }
  }
}
`

const CellComponent = (
  { style, mediaNodes, columnIndex, card }: RowCellProps<{ mediaNodes: GetReleasingMediaPageSubscription['mediaPage']['nodes'] }>
) => {
  const media = mediaNodes[columnIndex]
  return media ? <HomeMediaCard media={media} style={style} card={card}/> : null
}

type PreviewItem = Parameters<typeof MediaPreview>[0]['media']

/** Ask only after expansion. The same subscription as the modal and theater shares their in-flight answers. */
const HoverPreview = ({ media, destination, ready, dismiss }: { media: PreviewItem, destination: string, ready: boolean, dismiss: () => void }) => {
  // Hold the address for this one lift. New sources can extend the URI without changing the work.
  const [input] = useState(() => ({ uri: media.uri }))
  const [incomplete, setIncomplete] = useState(() => !media.genres?.length || !bookCategoryOf(media.type)
    && (!media.trailers.some(clip => clip.url) || (!isMovieMedia(media) && !media.episodeCount)))
  const requestDetails = useCallback(() => setIncomplete(true), [])
  const [result] = useSubscription({
    query: GetMediaDetailsDocument,
    variables: { input, descriptionInput: { type: MediaDescriptionContentType.Html } },
    pause: !ready || !incomplete || !input.uri,
  })
  const visible = useCatalogueFilter()
  const details = currentMedia(result, input.uri)
  const hidden = details && !visible(details)
  useLayoutEffect(() => { if (hidden) dismiss() }, [hidden, dismiss])
  return hidden ? null : <MediaPreview media={media} destination={destination} details={details} play={ready}
    requestDetails={incomplete || bookCategoryOf(media.type) ? undefined : requestDetails}/>
}

/** The same poster, title link and hover preview for catalogue and list entries on Home. */
export const HomeMediaCard = ({ media, style, card, detail, episodeUri, progress }: {
  media: PreviewItem
  style: React.CSSProperties
  card: RowCard
  detail?: React.ReactNode
  episodeUri?: string
  progress?: React.ReactNode
}) => {
  const destination = episodeUri ? getRoutePath(Route.WATCH, { mediaUri: media.uri, episodeUri })
    : getRoutePath(Route.MEDIA, { uri: media.uri, name: media.titles?.at(0)?.title })
  const key = media._id ?? media.uri
  const { ref, open, ready, dismiss } = usePosterLift(key)
  return (
    <MediaTitle
      ref={ref}
      media={media}
      to={destination}
      standIn
      posterBox={card}
      layout={card.width > card.height ? 'landscape' : 'poster'}
      kind={detail}
      style={{
        ...style,
        width: card.width,
        height: card.height,
        marginInlineStart: 'var(--card-gutter, 100px)'
      }}
    >
      {card.width > card.height ? <KindTag media={media}/> : <PosterLabel media={media}/>}
      {progress}
      {open && <HoverPreview key={key} media={media} destination={destination} ready={ready} dismiss={dismiss}/>}
    </MediaTitle>
  )
}

export const MediaSection = (
  { name, title, titleTo, mediaNodes, optional = false, empty, retry, landscape = name === 'movies', controls, continuation }: {
    name: string
    title: string
    titleTo?: string
    landscape?: boolean
    controls?: ComponentChildren
    /** More cards under the same shelf heading. */
    continuation?: boolean
    mediaNodes: GetReleasingMediaPageSubscription['mediaPage']['nodes']
    /** Draws nothing once it has waited with no card, rather than its title over an empty row, until a card lands. */
    optional?: boolean
    /** A successful empty result. Optional rows can replace the heading too. */
    empty?: string
    retry?: () => void
  }
) => {
  const intl = useIntl()
  const listing = titleTo ?? name
  const [expired, setExpired] = useState<string>()
  const waited = expired === listing
  useEffect(() => {
    if (waited) return
    setExpired(undefined)
    const timer = setTimeout(() => setExpired(listing), 5_000)
    return () => clearTimeout(timer)
  }, [listing, waited])

  if (optional && waited && !mediaNodes.length) return empty ? <div css={style} className='home-row'><p className='empty'>{empty}</p></div> : null

  const heading = !continuation && <RowTitle title={title} to={titleTo}/>
  return (
    <div css={style} className="home-row" data-shelf={name} data-landscape={landscape || undefined}>
      {controls ? <div className="shelf-heading">{heading}{controls}</div> : heading}
      {
        !mediaNodes.length && empty && !optional
          ? <p className="empty" role="status">{empty}</p>
          : mediaNodes.length > 0 && name === 'shows'
          ? <FocusShelf name={name} mediaNodes={mediaNodes}/>
          : mediaNodes.length || (waited && !retry)
          ? <CardRow name={name} count={mediaNodes.length} landscape={landscape} cell={CellComponent} cellProps={{ mediaNodes }}/>
          : waited && retry
          ? <button type="button" className="retry" onClick={() => { setExpired(undefined); retry() }}>
            {intl.formatMessage({ id: 'Retry', defaultMessage: 'Retry' })}
          </button>
          : (
            <div className='list-container'>
              <div className="pending">{Array.from({ length: 8 }, (_, index) => <Placeholder key={index}/>)}</div>
            </div>
          )
      }
    </div>
  )
}

export default MediaSection
