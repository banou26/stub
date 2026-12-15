import type { SeasonWork } from '../calendar/model'

import { css } from '@emotion/react'
import { useMemo, useState } from 'preact/hooks'
import { useIntl } from 'react-intl'
import { Link } from 'wouter'

import { offersCalendar } from '../../site'
import { useNow } from '../../utils/use-now'
import { dateOf, dayOf, daysFrom, releasesOf } from '../calendar/model'
import { getRoutePath, Route } from '../path'
import RowTitle from './row-title'

const style = css`
  position: relative;
  display: flex;
  flex-direction: column;
  margin-inline: 10rem;
  gap: 1rem;
  & > h2 { margin-inline-start: 0; }
  .dates {
    display: grid;
    grid-template-columns: repeat(7, minmax(0, 1fr));
    gap: 0.6rem;
  }
  button {
    background: #222;
    color: inherit;
    border: none;
    border-radius: 0.6rem;
    min-height: 4.4rem;
    font-size: 1.4rem;
    font-weight: 600;
    cursor: pointer;
    &:disabled { color: #999; cursor: default; }
    &[aria-pressed="true"] { background: #fff; color: #111; }
  }
  ol {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 1rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  li a {
    display: grid;
    grid-template-columns: auto 3.2rem minmax(0, 1fr);
    align-items: center;
    gap: 1rem;
    padding: 0.6rem;
    background: #191919;
    border-radius: 0.6rem;
    color: inherit;
    font-size: 1.4rem;
  }
  button:not(:disabled):not([aria-pressed="true"]):hover, li a:hover { background: #333; }
  time { font-weight: 600; font-variant-numeric: tabular-nums; }
  img { display: block; inline-size: 100%; height: 4.4rem; object-fit: cover; border-radius: 0.3rem; }
  .words { min-width: 0; }
  b, small { display: block; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
  small { margin-top: 0.3rem; color: #ccc; font-size: 1.3rem; }
  @media (max-width: 1100px) {
    ol { grid-template-columns: minmax(0, 1fr); gap: 0.4rem; }
  }
  @media (min-width: 769px) { .weekday { margin-inline-end: 0.4rem; } }
  @media (max-width: 768px) {
    margin-inline: 1.5rem;
    .dates { gap: 0.3rem; }
    button { padding-inline: 0; font-size: 1.2rem; }
    .weekday { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  }
`

/** The first three broadcasts on a selected day, using the release data already requested by Home. */
export const HomeCalendar = ({ season, series }: { season: readonly SeasonWork[], series: readonly SeasonWork[] }) => {
  const intl = useIntl()
  const today = dayOf(useNow())
  const [picked, setPicked] = useState<number>()
  const days = useMemo(() => {
    const scheduled = new Map([...season, ...series].filter(work => work.nextAiringEpisode).map(work => [work.uri, work]))
    return daysFrom(today, releasesOf([...scheduled.values()], []))
  }, [season, series, today])
  const active = days.find(day => day.day === picked && day.releases.length) ?? days.find(day => day.releases.length)
  if (!active) return null
  const title = intl.formatMessage({ id: 'Calendar', defaultMessage: 'Calendar' })
  return (
    <section className="home-row" data-home-calendar css={style}>
      <RowTitle title={title} to={offersCalendar() ? getRoutePath(Route.CALENDAR) : undefined}/>
      <div className="dates" role="group" aria-label={title}>
        {days.map(({ day, releases }) => (
          <button key={day} type="button" data-date={dateOf(day)} disabled={!releases.length}
            aria-label={intl.formatDate(day, { dateStyle: 'full' })} aria-pressed={day === active.day} onClick={() => setPicked(day)}>
            <span className="weekday">{intl.formatDate(day, { weekday: 'short' })}</span>{intl.formatDate(day, { day: 'numeric' })}
          </button>
        ))}
      </div>
      <ol>
        {active.releases.slice(0, 3).map(release => (
          <li key={release.uri}>
            <Link href={getRoutePath(Route.MEDIA, { uri: release.uri, name: release.title })}>
              <time dateTime={new Date(release.at).toISOString()}>{intl.formatTime(release.at, { timeStyle: 'short' })}</time>
              <span>{release.cover && <img loading="lazy" src={release.cover} alt=""/>}</span>
              <span className="words">
                <b dir="auto">{release.title}</b>
                <small>{intl.formatMessage({ id: 'Episode {number}', defaultMessage: 'Episode {number}' }, { number: release.episode })}</small>
              </span>
            </Link>
          </li>
        ))}
      </ol>
    </section>
  )
}
