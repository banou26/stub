import type { GetReleasingMediaPageSubscription } from '../../generated/graphql'
import type { RowCard, RowCellProps } from './card-row'

import { css } from '@emotion/react'
import { useCallback, useContext, useEffect, useState } from 'preact/compat'
import { MotionCards } from './designs/motion-context'
import type { Face } from './designs/card-motion'
import { MotionFace } from './designs/motion-face'
import { useIntl } from 'react-intl'
import {
  autoUpdate, offset, useFloating, shift,
  useHover, useInteractions, safePolygon,
  FloatingPortal,
  useTransitionStyles
} from '@floating-ui/react'

import { getRoutePath, Route } from '../path'
import MediaTitle from '../../components/media-title'
import { MediaPreview } from '../../components/media-preview'
import KindTag from '../../components/kind-tag'
import RowTitle from './row-title'
import CardRow, { PHONE_ROW_CARD, ROW_CARD } from './card-row'
import Placeholder from '../../components/placeholder'
import { layer } from '../../layers'

const style = css`
display: flex;
flex-direction: column;
position: relative;
--card-gutter: 100px;

/* the cells' own size and spacing, from card-row.tsx */
& > .list-container > .pending {
  display: flex;
  gap: 10px;
  height: ${ROW_CARD.height + 5}px;
  padding-inline-start: var(--card-gutter);
  overflow: hidden;

  & > * { flex: 0 0 ${ROW_CARD.width}px; height: ${ROW_CARD.height}px; border-radius: 1rem; }
}

& > .empty {
  margin: 0;
  padding-inline: var(--card-gutter);
  font-size: 1.8rem;
  color: rgba(255, 255, 255, 0.5);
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
    height: ${PHONE_ROW_CARD.height + 5}px;

    & > * { flex-basis: ${PHONE_ROW_CARD.width}px; height: ${PHONE_ROW_CARD.height}px; }
  }
}
`

const CellComponent = (
  { style, mediaNodes, columnIndex, card }: RowCellProps<{ mediaNodes: GetReleasingMediaPageSubscription['mediaPage']['nodes'] }>
) => {
  const media = mediaNodes[columnIndex]
  return media ? <HomeMediaCard media={media} style={style} card={card}/> : null
}

/** The same poster, title link and hover preview for catalogue and list entries on Home. */
export const HomeMediaCard = ({ media, style, card, detail, episodeUri, progress }: {
  media: Parameters<typeof MediaPreview>[0]['media']
  style: React.CSSProperties
  card: RowCard
  detail?: React.ReactNode
  episodeUri?: string
  progress?: React.ReactNode
}) => {
  const destination = episodeUri ? getRoutePath(Route.WATCH, { mediaUri: media.uri, episodeUri })
    : getRoutePath(Route.MEDIA, { uri: media.uri, name: media.titles?.at(0)?.title })
  const [open, onOpenChange] = useState(false)
  const study = useContext(MotionCards)
  const [face, showFace] = useState<Face | null>(null)
  const register = useCallback((element: HTMLDivElement | null) => {
    if (element && study) study.set(element, showFace)
  }, [study])
  const { x, y, strategy, refs, context } = useFloating({
    open,
    onOpenChange,
    whileElementsMounted: autoUpdate,
    placement: 'top',
    middleware: [
      offset(({ rects }) => (-rects.reference.height / 2 - rects.floating.height / 2)),
      shift({ crossAxis: true, padding: 25 })
    ]
  })
  const hover = useHover(context, { enabled: !study, restMs: 400, handleClose: safePolygon() })
  const {styles} = useTransitionStyles(context, {
    initial: {
      opacity: 0,
      transform: 'scale(0.8)',
    },
    open: {
      opacity: 1,
      transform: 'scale(1)'
    },
    duration: 150
  })
  const {getReferenceProps, getFloatingProps} = useInteractions([hover])

  return (
    <>
      {
        open && (
          <FloatingPortal>
            <MediaPreview
              media={media}
              destination={destination}
              ref={refs.setFloating}
              style={{
                ...styles,
                position: strategy,
                top: y ?? 0,
                left: x ?? 0,
                zIndex: layer.hoverCard
              }}
              {...getFloatingProps()}
            />
          </FloatingPortal>
        )
      }
      <MediaTitle
        ref={register}
        data-motion-card={study ? '' : undefined}
        media={media}
        to={destination}
        standIn
        kind={detail}
        style={{
          ...style,
          width: card.width,
          height: card.height,
          marginInlineStart: 'var(--card-gutter, 100px)'
        }}
        onMouseEnter={(e) => {
          if (study || !(e.target instanceof HTMLElement)) return
          refs.setReference(e.target)
        }}
        {...getReferenceProps()}
      >
        <KindTag media={media}/>
        {progress}
        {face && <MotionFace face={face} media={media}/>}
      </MediaTitle>
    </>
  )
}

export const MediaSection = (
  { name, title, titleTo, mediaNodes, optional = false, empty, retry }: {
    name: string
    title: string
    titleTo?: string
    mediaNodes: GetReleasingMediaPageSubscription['mediaPage']['nodes']
    /** Draws nothing once it has waited with no card, rather than its title over an empty row, until a card lands. */
    optional?: boolean
    /** With `optional`, the line it draws in its place rather than nothing. */
    empty?: string
    retry?: () => void
  }
) => {
  const intl = useIntl()
  const [waited, setWaited] = useState(false)
  useEffect(() => {
    if (waited) return
    const timer = setTimeout(() => setWaited(true), 5_000)
    return () => clearTimeout(timer)
  }, [waited])

  if (optional && waited && !mediaNodes.length) return empty ? <div css={style} className='home-row'><p className='empty'>{empty}</p></div> : null

  return (
    <div css={style} className='home-row'>
      <RowTitle title={title} to={titleTo}/>
      {
        mediaNodes.length || (waited && !retry)
          ? <CardRow name={name} count={mediaNodes.length} cell={CellComponent} cellProps={{ mediaNodes }}/>
          : waited && retry
          ? <button type="button" className="retry" onClick={() => { setWaited(false); retry() }}>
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
