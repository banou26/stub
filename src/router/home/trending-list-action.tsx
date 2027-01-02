import type { GetReleasingMediaPageSubscription } from '../../generated/graphql'

import { css } from '@emotion/react'
import { Check, Plus, X } from 'lucide-react'
import { useCallback, useLayoutEffect, useMemo, useState } from 'preact/hooks'
import { useIntl } from 'react-intl'
import { useSubscription } from 'urql'

import { firstSeasonRedirect } from '../../components/media-seasons'
import MediaTracking from '../../components/media-tracking'
import ModalBackdrop from '../../components/modal-backdrop'
import { VIEWER_LISTS } from '../../components/viewer-lists-query'
import { GetMediaDetailsDocument, MediaCategory, MediaDescriptionContentType, Medium } from '../../generated/graphql'
import { joinFacts } from '../../i18n'
import { layer } from '../../layers'
import { labelsOf } from '../../social/choices'
import { splitJwId } from '../../sources/justwatch/id'
import { useCatalogueFilter } from '../../utils/adult-titles'
import { asAggregatedUri, extractAggregatedUriOrigin } from '../../utils/uri'
import { useDisplayTitle } from '../../utils/use-title-preference'
import { sameTitle, useOffline } from '../offline/store'
import { currentMedia, notKept, pageMedium } from './modal-media'
import { isMovieMedia } from './movie'

type Card = GetReleasingMediaPageSubscription['mediaPage']['nodes'][number]
type CardMedium = NonNullable<ReturnType<typeof pageMedium>>

const style = css`
  z-index: ${layer.mediaModal};
  display: flex;
  padding: max(1rem, var(--stub-header-height, 6rem)) 1rem 1rem;
  background: rgb(0 0 0 / 65%);

  .modal {
    width: min(100%, 68rem);
    margin: auto;
    padding: clamp(1.2rem, 3vw, 2.4rem);
    border-radius: 1.4rem;
    background: var(--stub-surface, #181818);
    color: var(--stub-text, #fff);
    outline: none;
  }
  .heading { display: flex; align-items: center; justify-content: space-between; gap: 1rem; }
  h2 { margin: 0; font-size: 2rem; overflow-wrap: anywhere; }
  .close, .retry {
    background: var(--stub-control, #282828);
    color: inherit;
    border-radius: 3rem;
    border: none;
    display: grid;
    place-items: center;
    font: inherit;
    cursor: pointer;
    min-height: 4.4rem;
  }
  .close { flex: 0 0 4.4rem; }
  .retry { padding-inline: 1.5rem; }
  .close:hover, .retry:hover { background: var(--stub-hover, #383838); }
  button:focus-visible { outline: 2px solid currentColor; outline-offset: .2rem; }
  .tracking-compact .row, .tracking-compact .platforms { justify-content: flex-start; }
`

// A show's listing can be a container. As on its title page, track the first season, never the container.
const Tracking = ({ uri, medium, resolved, season = false }: {
  uri: string, medium: CardMedium, resolved: (uri: string) => void, season?: boolean
}) => {
  const intl = useIntl()
  const visible = useCatalogueFilter()
  const [result, retry] = useSubscription({
    query: GetMediaDetailsDocument,
    variables: { input: { uri }, descriptionInput: { type: MediaDescriptionContentType.Html } },
  })
  const media = currentMedia(result, uri)
  const title = useDisplayTitle(media?.titles)?.title
  const usable = media && visible(media) && pageMedium(media.categories, media.uri) === medium
  const show = usable && medium === 'VIDEO' && !season
  const first = show && firstSeasonRedirect(media.seasons, [media.uri, ...media.handles.map(handle => handle.node.uri)])
  // The listing can answer before JustWatch supplies the season links. A bare show ID is not a season.
  const pending = show && media.settled === false && !media.seasons?.length
    && media.categories.includes(MediaCategory.Series) && !isMovieMedia(media) && extractAggregatedUriOrigin(media.uri, 'jw')
  const waiting = pending && splitJwId(pending.id).seasonObjectId == null
  const target = usable && !waiting && !first && !result.error && media.uri
  useLayoutEffect(() => { if (target) resolved(target) }, [target, resolved])
  if (result.error || notKept(result, uri)) {
    return <button className="retry" type="button" onClick={() => retry({ requestPolicy: 'network-only' })}>
      {intl.formatMessage({ id: 'Retry', defaultMessage: 'Retry' })}
    </button>
  }
  if (!media || waiting) return <span role="status">{intl.formatMessage({ id: 'Loading', defaultMessage: 'Loading' })}</span>
  if (!usable) {
    return <span role="status">{intl.formatMessage({ id: 'No results found.', defaultMessage: 'No results found.' })}</span>
  }
  if (first) return <Tracking key={first} uri={asAggregatedUri(first)} medium={medium} resolved={resolved} season/>
  return <MediaTracking work={uri} address={uri} uri={media.uri} categories={media.categories} labels={labelsOf(media)}
    title={title} cover={media.covers[0]?.url} episodeCount={media.episodeCount} movie={isMovieMedia(media)}
    chapterCount={media.chapterCount} volumeCount={media.volumeCount} countryOfOrigin={media.countryOfOrigin} type={media.type}/>
}

const Action = ({ media, medium, offline }: { media: Card, medium: CardMedium, offline: boolean }) => {
  const intl = useIntl()
  const title = useDisplayTitle(media.titles)?.title
  // Share Continue reading's or Continue watching's list read. Only a press asks for title details.
  const [{ data }] = useSubscription({ query: VIEWER_LISTS, variables: medium === 'BOOK' ? { medium: Medium.Book } : undefined, pause: offline })
  const rows = data?.viewerLists?.rows
  const [work, open] = useState<string>()
  const [target, setTarget] = useState<{ work: string, uri: string }>()
  const resolved = useCallback((uri: string) => { if (work) setTarget({ work, uri }) }, [work])
  const address = target && sameTitle(target.work, media.uri) ? target.uri : media.uri
  const listed = useMemo(() => rows?.some(row => sameTitle(address, row.uri)), [rows, address])
  const showing = work && sameTitle(work, media.uri)
  useLayoutEffect(() => { if (!showing) open(undefined) }, [showing])
  const close = () => open(undefined)
  const tracking = intl.formatMessage({ id: 'Quick tracking', defaultMessage: 'Quick tracking' })
  const label = offline ? intl.formatMessage({ id: 'Not available offline', defaultMessage: 'Not available offline' })
    : listed ? tracking : intl.formatMessage({ id: 'Add to list', defaultMessage: 'Add to list' })
  const Icon = listed ? Check : Plus
  return <>
    <button type="button" className="trending-list" aria-label={joinFacts([label, title])} title={label}
      aria-haspopup="dialog" disabled={offline} onClick={() => open(media.uri)}>
      <Icon size={20} aria-hidden="true"/>
    </button>
    {showing && <ModalBackdrop css={style} label={joinFacts([tracking, title])} onClose={close}>
      <div className="heading">
        <h2 dir="auto">{title ?? tracking}</h2>
        <button type="button" className="close" aria-label={intl.formatMessage({ id: 'Close', defaultMessage: 'Close' })} onClick={close}>
          <X size={20} aria-hidden="true"/>
        </button>
      </div>
      <Tracking uri={work} medium={medium} resolved={resolved}/>
    </ModalBackdrop>}
  </>
}

export default function TrendingListAction({ media }: { media: Card }) {
  const { generation, offline } = useOffline()
  const medium = pageMedium(media.categories, media.uri)
  return medium ? <Action key={`${generation}:${offline}:${medium}`} media={media} medium={medium} offline={offline}/> : null
}
