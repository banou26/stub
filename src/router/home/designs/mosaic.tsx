import type { HomeItem, HomeLayoutProps } from './layout'

import { ArrowLeft, ArrowRight, ArrowUpRight, CalendarDays } from 'lucide-react'
import { useIntl } from 'react-intl'
import { Link } from 'wouter'

import { kindLabel } from '../../../components/kind-tag'
import { joinFacts } from '../../../i18n'
import { offersCalendar } from '../../../site'
import { isSameShow } from '../../../utils/theater'
import { headerImages, useCoverUrl } from '../../../utils/use-cover-url'
import { useMediaQuery } from '../../../utils/use-media-query'
import { useNow } from '../../../utils/use-now'
import { getRoutePath, Route } from '../../path'
import { bookCount, episodesLabel } from '../../title/facts'
import { mosaicStyle } from './mosaic-style'

const number = (value: number) => String(value).padStart(2, '0')

const IssueDate = () => {
  const intl = useIntl()
  const now = useNow()
  const date = intl.formatDate(now, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
  return (
    <Link className="issue-date" to={getRoutePath(Route.CALENDAR)}
      aria-label={joinFacts([intl.formatMessage({ id: 'Calendar', defaultMessage: 'Calendar' }), date])}>
      <CalendarDays size={16} aria-hidden="true"/>{date}
    </Link>
  )
}

const Poster = ({ media, position, landscape, select }: {
  media: HomeItem
  position: number
  landscape: boolean
  select: HomeLayoutProps['select']
}) => {
  const intl = useIntl()
  const title = media.titles[0]?.title || intl.formatMessage({ id: 'Unknown title', defaultMessage: 'Unknown title' })
  const image = useCoverUrl(landscape ? headerImages(media) : [...media.covers, ...media.banners], media)
  return (
    <button type="button" data-mosaic-pick onClick={() => select(media)} title={title}
      aria-label={joinFacts([intl.formatMessage({ id: 'Preview', defaultMessage: 'Preview' }), title])}>
      <span className="print" aria-hidden="true">
        <span className="imprint">{number(position)}</span>
        <span className="image" style={{ backgroundImage: image && `url("${image}")` }}/>
      </span>
      <span className="caption">
        <span className="folio">{number(position)}</span>
        <bdi>{title}</bdi>
        <ArrowUpRight size={16} aria-hidden="true"/>
      </span>
    </button>
  )
}

const Mosaic = ({ hero, tabs, personal, reading, shelves, picks, current, select }: HomeLayoutProps) => {
  const intl = useIntl()
  const stacked = useMediaQuery('(max-width: 800px)')
  const index = current ? picks.findIndex(media => isSameShow(media, current)) : -1
  const count = picks.length
  const companions = Math.min(3, index < 0 ? count : count - 1)
  const title = current?.titles[0]?.title
  const art = useCoverUrl(headerImages(current), current)
  const facts = current && joinFacts([kindLabel(current), bookCount(current) || episodesLabel(current)])
  const turn = (step: number) => select(picks[(index + step + count) % count]!)

  return (
    <div css={mosaicStyle} data-home-mosaic>
      <div className="edition">
        {tabs && <div className="masthead">
          <div className="category-bar">{tabs}</div>
          {offersCalendar() && <IssueDate/>}
        </div>}
        <div className="spread">
          <div className="lead">
            <div className="underlay" aria-hidden="true">
              {index >= 0 && <span className="imprint">{number(index + 1)}</span>}
              <span className="image" style={{ backgroundImage: art && `url("${art}")` }}/>
            </div>
            {hero}
            {current && <Link className="details-link" to={getRoutePath(Route.MEDIA, { uri: current.uri, name: title })}
              aria-label={joinFacts([intl.formatMessage({ id: 'More details', defaultMessage: 'More details' }), title])}>
              <ArrowUpRight size={24} aria-hidden="true"/>
            </Link>}
            {current && <div className="byline">
              <span className="facts">{facts}</span>
              {index >= 0 && count > 1 && <div className="turn">
                <button type="button" aria-label={intl.formatMessage({ id: 'Previous', defaultMessage: 'Previous' })}
                  onClick={() => turn(-1)}><ArrowLeft size={20} aria-hidden="true"/></button>
                <span dir="ltr" aria-live="polite" aria-atomic="true">
                  <b aria-hidden="true">{number(index + 1)}</b><span aria-hidden="true">{number(count)}</span>
                  <span className="announcement">{intl.formatMessage({ id: 'Page {page} of {pages}', defaultMessage: 'Page {page} of {pages}' }, { page: index + 1, pages: count })}</span>
                  <bdi className="announcement">{title}</bdi>
                </span>
                <button type="button" aria-label={intl.formatMessage({ id: 'Next', defaultMessage: 'Next' })}
                  onClick={() => turn(1)}><ArrowRight size={20} aria-hidden="true"/></button>
              </div>}
            </div>}
          </div>
          {companions > 0 && <div className="companions" data-count={companions}>
            {Array.from({ length: companions }, (_, slot) => {
              const at = (index + 1 + slot) % count
              return <Poster key={slot} media={picks[at]!} position={at + 1}
                landscape={stacked ? companions === 1 : slot === 2 || companions === 2} select={select}/>
            })}
          </div>}
        </div>
      </div>
      {personal}
      {reading}
      {shelves.map(shelf => shelf.content)}
    </div>
  )
}

export default Mosaic
