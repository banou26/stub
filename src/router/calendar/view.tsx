import type { IntlShape } from 'react-intl'
import type { Day, Release } from './model'

import { css } from '@emotion/react'
import { ListVideo } from 'lucide-react'
import { useLayoutEffect, useRef } from 'preact/hooks'
import { useIntl } from 'react-intl'
import { Link } from 'wouter'

import { getRoutePath, Route } from '../path'
import { dateOf, dayOf } from './model'

/**
 * How wide the view's own box must be for its seven columns: a 1200 px window less the page's padding. Narrower, the
 * same days are one list.
 */
export const COLUMNS_FROM = 1140

const timeOf = (intl: IntlShape, at: number) => intl.formatTime(at, { timeStyle: 'short' })

const columnStyle = css`
  .day {
    padding: 0.8rem;
    border-radius: 1.2rem;
    background: rgb(22, 22, 24);
  }

  .day.today {
    box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.35);
  }

  h2 {
    padding: 0.6rem 0.8rem;
    font-size: 1.5rem;
  }

  h2 .long { display: none; }
  h2 .short { display: inline; }

  ol { gap: 0.6rem; }

  .card {
    grid-template-areas: 'cover when' 'title title' 'episode episode';
    align-items: center;
    gap: 0.4rem 1rem;
    padding: 0.6rem;
    --cover: 3.2rem;
  }

  .title {
    margin-block-start: 0.2rem;
    font-size: 1.3rem;
    -webkit-line-clamp: 3;
  }

  .episode { font-size: 1.2rem; }

  .none {
    padding: 0.8rem;
    font-size: 1.3rem;
  }
`

// One list of the days, each day's heading held at --calendar-sticky-top while its releases scroll. From COLUMNS_FROM px
// of the view's own width the days stand side by side, each release its cover and time over its title; the columns
// stretch to the longest day's, so every day's heading stays in sight while it scrolls. The view reads its own width,
// not the window's, so it lays out the same in any box it is put in.
const style = css`
  container: calendar / inline-size;
  color: #fff;

  .days {
    display: flex;
    flex-direction: column;
    gap: 2.4rem;
    max-width: 84rem;
  }

  .day {
    display: flex;
    flex-direction: column;
    gap: 0.4rem;
    min-width: 0;
  }

  h2 {
    position: sticky;
    top: var(--calendar-sticky-top, 0px);
    z-index: 1;
    margin: 0;
    padding: 0.8rem 1.2rem;
    border-radius: 0.8rem;
    background: rgb(22, 22, 24);
    font-size: 1.6rem;
    font-weight: 700;
  }

  .today h2 {
    background: #fff;
    color: #000;
  }

  h2 .short {
    display: none;
  }

  ol {
    display: flex;
    flex-direction: column;
    gap: 0.2rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .none {
    margin: 0;
    padding: 0.8rem 1.2rem;
    font-size: 1.4rem;
    color: rgba(255, 255, 255, 0.65);
  }

  .card {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    grid-template-areas: 'cover when' 'cover title' 'cover episode';
    align-content: center;
    gap: 0.2rem 1.4rem;
    padding: 0.8rem 1.2rem;
    border-radius: 1rem;
    color: #fff;
    /* said here too: the view may be drawn where the app's own sheet is not, as in a widget's frame */
    text-decoration: none;
    --cover: 4.8rem;

    &:any-link:hover { background: rgba(255, 255, 255, 0.06); color: #fff; }
    &:focus-visible {
      outline: 2px solid rgba(255, 255, 255, 0.8);
      outline-offset: -2px;
    }
  }

  .cover {
    grid-area: cover;
    position: relative;
    width: var(--cover);
    aspect-ratio: 5 / 7;
    border-radius: 0.6rem;
    overflow: hidden;
    /* drawn as a background, as a card of home's rows draws its cover, so one that fails to load leaves the box */
    background: rgb(45, 45, 48) center / cover no-repeat;
  }

  /* on the viewer's list: My list's own icon on a dark chip in the cover's corner */
  .mine {
    position: absolute;
    inset-block-end: 0.3rem;
    inset-inline-end: 0.3rem;
    display: flex;
    padding: 0.3rem;
    border-radius: 0.5rem;
    background: rgba(0, 0, 0, 0.8);
    color: #fff;
  }

  .when {
    grid-area: when;
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0.2rem 0.8rem;
    font-size: 1.4rem;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }

  .aired {
    color: rgba(255, 255, 255, 0.7);
    font-size: 1.2rem;
    font-weight: 500;
    overflow-wrap: anywhere;
  }

  .title {
    grid-area: title;
    font-size: 1.5rem;
    font-weight: 600;
    line-height: 1.3;
    overflow-wrap: break-word;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }

  .episode {
    grid-area: episode;
    font-size: 1.3rem;
    color: rgba(255, 255, 255, 0.65);
    overflow-wrap: anywhere;
  }

  .now {
    display: flex;
    align-items: center;
    gap: 0.8rem;
    margin-block: 0.4rem;
    font-size: 1.2rem;
    font-weight: 700;
    font-variant-numeric: tabular-nums;

    &::after {
      content: '';
      flex: 1;
      height: 2px;
      border-radius: 1px;
      background: #fff;
    }
  }

  @container calendar (max-width: 479px) {
    .days { gap: 1.6rem; }

    .card {
      gap: 0.2rem 1rem;
      padding: 0.6rem 0.4rem;
    }
  }

  /* The fixed week stays in columns on a phone, with part of the next day in view. */
  @container calendar (max-width: ${COLUMNS_FROM - 1}px) {
    .days.week {
      display: grid;
      grid-template-columns: repeat(7, min(82%, 38rem));
      gap: 1.2rem;
      max-width: none;
      overflow-x: auto;
      scroll-snap-type: x proximity;
      scrollbar-width: thin;
    }

    .week .day {
      padding: 0.6rem;
      border-radius: 1.2rem;
      background: rgb(22, 22, 24);
      scroll-snap-align: start;
    }

    .week .day.today {
      box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.35);
    }

    .week h2 { top: 0; }
  }

  .days.columns {
    display: grid;
    grid-template-columns: repeat(var(--columns), minmax(min(75%, 16rem), 1fr));
    gap: 0.8rem;
    max-width: none;
    max-height: calc(100vh - var(--calendar-sticky-top) - 0.8rem);
    overflow: auto;
    scroll-snap-type: x proximity;
    scrollbar-width: thin;

    .day { scroll-snap-align: start; }
    h2 { top: 0; }
  }

  .days.rows { max-width: none; }

  @container calendar (min-width: ${COLUMNS_FROM}px) {
    .days:not(.rows, .columns) {
      display: grid;
      grid-template-columns: repeat(7, minmax(0, 1fr));
      gap: 1.2rem;
      max-width: none;
      ${columnStyle}
    }
  }

  .days.columns { ${columnStyle} }
`

/** The line between what is out today and what is still to come: the time now, on a rule. A mark, not content. */
const Now = ({ now }: { now: number }) => {
  const intl = useIntl()
  return <div className="now" aria-hidden="true">{timeOf(intl, now)}</div>
}

/** A release links to its preview on the page. The Home widget has no router and draws the same card as text. */
const Card = ({ release, aired, readOnly }: { release: Release, aired: boolean, readOnly: boolean }) => {
  const intl = useIntl()
  const content = (
    <>
      <span className="cover" style={release.cover ? { backgroundImage: `url(${JSON.stringify(release.cover)})` } : undefined}>
        {release.listed ? <span className="mine" role="img" aria-label={intl.formatMessage({ id: 'On my list', defaultMessage: 'On my list' })}><ListVideo size={14} aria-hidden="true"/></span> : undefined}
      </span>
      {!release.dateOnly && <span className="when">
        <time dateTime={new Date(release.at).toISOString()}>{timeOf(intl, release.at)}</time>
        {aired && <span className="aired">{intl.formatMessage({ id: 'Aired#an episode already out', defaultMessage: 'Aired', description: 'an episode already out' })}</span>}
      </span>}
      <span className="title">{release.title}</span>
      <span className="episode">{release.subtitle ?? (release.kind === 'movie'
        ? intl.formatMessage({ id: 'Movie', defaultMessage: 'Movie' })
        : release.kind === 'chapter'
          ? intl.formatMessage({ id: 'Chapter {number}', defaultMessage: 'Chapter {number}' }, { number: release.episode })
          : intl.formatMessage({ id: 'Episode {number}', defaultMessage: 'Episode {number}' }, { number: release.episode }))}</span>
    </>
  )
  return readOnly
    ? <div className="card">{content}</div>
    : <Link href={getRoutePath(Route.MEDIA, { uri: release.uri, name: release.title })} className="card">{content}</Link>
}

/**
 * Days of releases, each under its own heading and by time: seven columns in a wide box, one list in a narrow one. The
 * day holding `now` is marked, with a rule at the time now. Until `settled` says the days hold every release they will,
 * they read as busy and an empty one says nothing, so a listing still out never reads as a week with nothing to come.
 * It shows what it is handed and lays itself out by its own width, so it draws the same wherever it is put; a page sets
 * --calendar-sticky-top to hold the headings under its own bar.
 */
const View = ({ days, now, settled = true, incomplete, layout, readOnly = false }: {
  days: readonly Day[], now: number, settled?: boolean, incomplete?: boolean, layout?: 'week' | 'day' | 'rows' | 'columns', readOnly?: boolean
}) => {
  const intl = useIntl()
  const today = dayOf(now)
  const box = useRef<HTMLDivElement>(null)
  const first = days[0]?.day
  useLayoutEffect(() => {
    const row = box.current
    if ((layout !== 'week' && layout !== 'columns') || !row || row.scrollWidth <= row.clientWidth) return
    const current = row.querySelector<HTMLElement>('.today') ?? row.firstElementChild
    if (!current) return
    const side = getComputedStyle(row).direction === 'rtl' ? 'right' : 'left'
    row.scrollLeft += current.getBoundingClientRect()[side] - row.getBoundingClientRect()[side]
  }, [layout, first, today])
  return (
    <div css={style}>
      <div
        ref={box}
        className={layout && layout !== 'day' ? `days ${layout}` : 'days'}
        style={layout === 'columns' ? { '--columns': Math.min(7, days.length) } : undefined}
        tabIndex={layout === 'columns' ? 0 : undefined}
        aria-busy={settled ? undefined : 'true'}
      >
        {days.map(({ day, releases }) => {
          const isToday = day === today
          // the rule goes before the first release still to come, or after the last one when none is
          const ahead = isToday ? releases.findIndex(release => release.at > now) : -1
          const last = isToday && ahead === -1 ? releases.length - 1 : -1
          return (
            <section key={day} className={isToday ? 'day today' : 'day'} data-day={dateOf(day)}>
              <h2 aria-current={isToday ? 'date' : undefined}>
                <time dateTime={dateOf(day)}>
                  <span className="long">{intl.formatDate(day, { weekday: 'long', day: 'numeric', month: 'long' })}</span>
                  <span className="short">{intl.formatDate(day, { weekday: 'short', day: 'numeric', month: days.length > 7 ? 'short' : undefined })}</span>
                </time>
              </h2>
              {
                releases.length
                  ? (
                    <ol>
                      {releases.map((release, index) => (
                        <li key={release.key ?? `${release.uri} ${release.episode}`}>
                          {index === ahead ? <Now now={now}/> : undefined}
                          <Card release={release} readOnly={readOnly} aired={(layout === 'day' || layout === 'week') && release.at <= now}/>
                          {index === last ? <Now now={now}/> : undefined}
                        </li>
                      ))}
                    </ol>
                  )
                  : settled && !incomplete ? <p className="none">{intl.formatMessage({ id: 'No releases', defaultMessage: 'No releases' })}</p> : undefined
              }
            </section>
          )
        })}
      </div>
    </div>
  )
}

export default View
