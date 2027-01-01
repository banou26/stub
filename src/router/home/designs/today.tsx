import type { HomeItem, HomeLayoutProps, HomeShelf } from './layout'

import { CalendarDays, ChevronLeft, ChevronRight, Clock3, Info } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { useIntl } from 'react-intl'
import { Link } from 'wouter'

import { kindLabel } from '../../../components/kind-tag'
import { joinFacts } from '../../../i18n'
import { offersCalendar } from '../../../site'
import { headerImages, useCoverUrl } from '../../../utils/use-cover-url'
import { useMediaQuery } from '../../../utils/use-media-query'
import { useNow } from '../../../utils/use-now'
import { dateOf, dayOf, daysFrom, releasesOf } from '../../calendar/model'
import { getRoutePath, Route } from '../../path'
import { rowLeft, showRow } from '../../scroll-reset'
import { bookCount, episodesLabel } from '../../title/facts'
import { todayStyle } from './today-style'

const preview = (uri: string, name: string) => getRoutePath(Route.MEDIA, { uri, name })

const Still = ({ media, select }: { media: HomeItem, select: HomeLayoutProps['select'] }) => {
  const title = media.titles[0]!.title
  const art = useCoverUrl(headerImages(media), media, { standIn: true })
  const facts = joinFacts([kindLabel(media), bookCount(media) || episodesLabel(media)])
  return (
    <Link data-today-pick className="still" to={preview(media.uri, title)} title={title} onClick={() => select(media)}>
      <span className="monogram" aria-hidden="true">{Array.from(title)[0]}</span>
      <span className="art" style={{ backgroundImage: art && `url("${art}")` }} aria-hidden="true"/>
      <div className="caption">
        <div>
          <strong dir="auto">{title}</strong>
          {facts && <span>{facts}</span>}
        </div>
        <Info size={22} aria-hidden="true"/>
      </div>
    </Link>
  )
}

const Highlights = ({ picks, select, tabs, now, group }: Pick<HomeLayoutProps, 'picks' | 'select' | 'tabs'> & {
  now: number
  group: string
}) => {
  const intl = useIntl()
  const narrow = useMediaQuery('(max-width: 840px)')
  const rail = useRef<HTMLDivElement>(null)
  const [edges, setEdges] = useState({ first: true, last: true })
  const initial = useRef<number | undefined>(undefined)
  const update = () => {
    const el = rail.current
    if (!el) return
    const x = Math.abs(el.scrollLeft)
    const first = x < 1
    const last = el.scrollWidth - el.clientWidth - x < 1
    setEdges(previous => previous.first === first && previous.last === last ? previous : { first, last })
  }
  useLayoutEffect(() => { initial.current = rowLeft(group) }, [group])
  useLayoutEffect(() => {
    const el = rail.current
    if (!el) return
    if (initial.current != null && picks.length) el.scrollTo({ left: initial.current, behavior: 'instant' })
    const observer = new ResizeObserver(update)
    observer.observe(el)
    update()
    return () => observer.disconnect()
  }, [group, picks.length])
  useEffect(() => showRow(group, () => rail.current?.scrollLeft ?? 0), [group])
  const step = (direction: number) => {
    const el = rail.current
    if (!el || el.childElementCount < 2) return
    const stride = el.children[1]!.getBoundingClientRect().x - el.children[0]!.getBoundingClientRect().x
    el.scrollBy({ left: direction * stride })
  }
  const categories = tabs && <div className="category-bar">{tabs}</div>
  return (
    <>
      <div className="guide-head">
        <div className="dateline">
          <h1>{intl.formatMessage({ id: 'Today', defaultMessage: 'Today' })}</h1>
          <time dateTime={dateOf(now)}>{intl.formatDate(now, { weekday: 'short', month: 'short', day: 'numeric' })}</time>
        </div>
        {!narrow && categories}
        {picks.length > 1 && !(edges.first && edges.last) && <div className="today-arrows">
          <button type="button" className="today-step" aria-label={intl.formatMessage({ id: 'Previous', defaultMessage: 'Previous' })}
            aria-disabled={edges.first} onClick={() => !edges.first && step(-1)}><ChevronLeft aria-hidden="true" size={21}/></button>
          <button type="button" className="today-step" aria-label={intl.formatMessage({ id: 'Next', defaultMessage: 'Next' })}
            aria-disabled={edges.last} onClick={() => !edges.last && step(1)}><ChevronRight aria-hidden="true" size={21}/></button>
        </div>}
        {narrow && categories}
      </div>
      <div className="highlights" key={group} ref={rail} onScroll={() => { initial.current = undefined; update() }}>
        {picks.map(media => <Still key={media._id} media={media} select={select}/>)}
      </div>
    </>
  )
}

const Schedule = ({ shelves, now }: { shelves: HomeShelf[], now: number }) => {
  const intl = useIntl()
  const [chosen, choose] = useState<number>()
  const shows = new Map<string, HomeItem>()
  for (const { nodes } of shelves) for (const media of nodes) {
    if (media.nextAiringEpisode && media.titles[0]?.title) shows.set(media.uri, media)
  }
  const today = dayOf(now)
  const upcoming = releasesOf([...shows.values()], []).filter(release => release.at > now)
  const days = daysFrom(today, upcoming).filter(day => day.releases.length)
  const active = days.find(day => day.day === chosen) ?? days[0]
  if (!active) return null
  return (
    <section className="schedule">
      <div className="schedule-head">
        <h2>
          <Link to={getRoutePath(Route.CALENDAR)}>
            <CalendarDays size={20} aria-hidden="true"/>
            {intl.formatMessage({ id: 'Calendar', defaultMessage: 'Calendar' })}
            <ChevronRight size={18} aria-hidden="true"/>
          </Link>
        </h2>
        <div className="days">
          {days.map(({ day }) => {
            const date = intl.formatDate(day, { weekday: 'long', month: 'short', day: 'numeric' })
            return days.length === 1 ? <time key={day} dateTime={dateOf(day)}>{date}</time> : (
              <button type="button" key={day} data-today-day={dateOf(day)} aria-pressed={day === active.day}
                title={date} onClick={() => choose(day)}>
                {day === today ? intl.formatMessage({ id: 'Today', defaultMessage: 'Today' }) : intl.formatDate(day, { weekday: 'short' })}
              </button>
            )
          })}
        </div>
      </div>
      <div className="airtimes" key={active.day}>
        {active.releases.map(({ at, uri, title, episode }) => (
          <Link key={uri} to={preview(uri, title)} title={title}>
            <time dateTime={new Date(at).toISOString()}><Clock3 size={14} aria-hidden="true"/>{intl.formatTime(at, { timeStyle: 'short' })}</time>
            <bdi>{title}</bdi>
            <span>{intl.formatMessage({ id: 'Episode {number}', defaultMessage: 'Episode {number}' }, { number: episode })}</span>
          </Link>
        ))}
      </div>
    </section>
  )
}

const Today = ({ picks, select, tabs, shelves, personal, reading }: HomeLayoutProps) => {
  const now = useNow()
  const stills = [...picks.filter(item => item.banners.length), ...picks.filter(item => !item.banners.length)]
  return (
    <div data-home-today css={todayStyle}>
      <Highlights group={'today-' + shelves.map(shelf => shelf.id).join()} picks={stills} select={select} tabs={tabs} now={now}/>
      {personal}
      {reading}
      {offersCalendar() && <Schedule shelves={shelves} now={now}/>}
      {shelves.map(shelf => shelf.content)}
    </div>
  )
}

export default Today
