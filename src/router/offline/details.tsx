import type { MediaParams } from '../path'

import { css } from '@emotion/react'
import { useIntl } from 'react-intl'
import { Link, useParams } from 'wouter'

import { episodesLabel, listedFormat } from '../../components/listed-media'
import { joinFacts, NAME_LIST } from '../../i18n'
import { useCatalogueFilter } from '../../utils/adult-titles'
import { useDocumentTitle } from '../../utils/use-document-title'
import { routeMediaUri } from '../../utils/uri'
import { countOfRow } from '../list/model'
import { getRoutePath, Route } from '../path'
import { recentTitles, sameTitle } from './store'
import { useOfflineRows } from './use-rows'

const style = css`
  width: min(72rem, 100%);
  margin: auto;
  color: var(--stub-text, white);
  padding: calc(var(--stub-header-height) + 4rem) clamp(1.6rem, 5vw, 4rem) 9rem;
  font-size: 1.6rem;
  line-height: 1.6;
  overflow-wrap: anywhere;
  display: grid;
  gap: 1.4rem;
  h1 { font-size: clamp(2.2rem, 4vw, 3.6rem); line-height: 1.25; }
  .facts { font-size: 1.4rem; color: var(--stub-muted, #aaaab0); }
  a { color: var(--stub-accent, #ff9554); text-decoration: underline; }
  a:focus-visible { outline: 2px solid currentColor; outline-offset: 2px; }
  &[data-preview] { padding: 2rem; }
`

export default function OfflineDetails({ preview = false }: { preview?: boolean }) {
  const intl = useIntl()
  const params = useParams<MediaParams>()
  const uri = routeMediaUri(params.uri)
  const visible = useCatalogueFilter()
  const rows = useOfflineRows()
  const item = uri ? recentTitles().find(title => visible(title) && sameTitle(title.uri, uri)) : undefined
  const saved = uri ? rows?.find(row => sameTitle(row.uri, uri) && (!item || row.book === item.book)) : undefined
  const title = item?.title ?? saved?.summary.title
  useDocumentTitle(title ?? undefined)
  const information = item ?? saved
  const count = saved && countOfRow(saved)
  const status = saved?.summary.status && count?.terms.statuses[saved.summary.status]
  const progress = count && joinFacts([
    status && intl.formatMessage(status),
    !count.single && count.value > 0 ? (saved?.book
      ? intl.formatMessage({ id: 'Chapter {number}', defaultMessage: 'Chapter {number}' }, { number: count.value })
      : intl.formatMessage({ id: 'Episode {number}', defaultMessage: 'Episode {number}' }, { number: count.value })) : undefined,
  ])
  const chapters = item?.chapterCount ?? (saved?.book ? saved.episodeCount : undefined)
  const facts = information && joinFacts([
    listedFormat(information), item?.startDate?.slice(0, 4),
    information.book
      ? chapters ? intl.formatMessage({ id: '{progress, plural, one {{progress} chapter} other {{progress} chapters}}', defaultMessage: '{progress, plural, one {{progress} chapter} other {{progress} chapters}}' }, { progress: chapters }) : undefined
      : episodesLabel(information),
    item?.genres?.length ? intl.formatList(item.genres, NAME_LIST) : undefined,
  ])
  return <article css={style} data-offline-title data-preview={preview || undefined}>
    {preview && <div className="facts">{intl.formatMessage({ id: 'Offline', defaultMessage: 'Offline' })}</div>}
    <h1 dir="auto">{title || (rows === undefined
      ? intl.formatMessage({ id: 'Loading...', defaultMessage: 'Loading...' })
      : intl.formatMessage({ id: 'Not available offline', defaultMessage: 'Not available offline' }))}</h1>
    {facts && <div className="facts">{facts}</div>}
    {progress && <strong>{progress}</strong>}
    {item?.description && <p dir="auto">{item.description}</p>}
    <Link to={getRoutePath(Route.LIST)}>{intl.formatMessage({ id: 'My list', defaultMessage: 'My list' })}</Link>
  </article>
}
