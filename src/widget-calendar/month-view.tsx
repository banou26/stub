import type { Release } from '../router/calendar/model'
import type { notesOf } from './agenda'
import type { MonthLayout } from './month'

import { css } from '@emotion/react'
import { ChevronLeft, ChevronRight, ListVideo } from 'lucide-react'
import { useLayoutEffect, useRef, useState } from 'preact/hooks'
import { useIntl } from 'react-intl'

import { addDays, dateOf, dayOf } from '../router/calendar/model'
import { dayName } from './agenda'
import { useOverflows, useRemSize } from './frame'
import { firstChoice, monthLayout, monthOf, moveDay, stepWeek, weeksOf, weekStart } from './month'
import { monthTitle, MonthGrid } from './month-grid'
import { hueOf } from './palette'
import { episodeText, Notes, rowsStyle } from './rows'

/** What Month draws until its room is measured, and where its room is smaller than the frame promised: one compact week. */
const SMALLEST: MonthLayout = { place: 'under', shape: 'week', row: 4.4, cell: 4.4, density: 'compact', lines: 0, list: 0 }

/** Which month Month draws, by a day in it, and the day the person chose, if any: in memory only. */
export type MonthState = { anchor: number, picked?: number }

const style = css`
  flex: 1;
  min-height: 0;
  min-width: 0;
  display: flex;
  flex-direction: column;

  /* one line at every width, its buttons at the end and 0.8 rem under the bar's switch */
  .head {
    flex: none;
    display: flex;
    align-items: center;
    gap: 0.2rem;
    height: 5.2rem;
    padding-block: 0.6rem 0.2rem;
    box-sizing: border-box;
  }

  h2 {
    flex: 1 1 auto;
    min-width: 0;
    margin: 0;
    margin-inline-end: 0.6rem;
    /* "January 2027" whole beside Today and the chevrons from a frame of 308 px */
    font-size: clamp(1.6rem, 6cqi, 2.4rem);
    font-weight: 700;
    line-height: 1.2;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .head button {
    flex: none;
    display: flex;
    align-items: center;
    justify-content: center;
    min-width: 4.4rem;
    min-height: 4.4rem;
    padding: 0;
    border: 0;
    border-radius: 0.8rem;
    background: transparent;
    color: inherit;
    font: inherit;
    cursor: pointer;

    &:hover { background: var(--cal-hover); }
  }

  .head svg { width: 2rem; height: 2rem; }
  .head svg:dir(rtl) { transform: scaleX(-1); }
  .head .today { padding-inline: 0.8rem; color: var(--cal-today); font-size: 1.4rem; font-weight: 600; white-space: nowrap; }

  /* the month spans the frame's whole width, so seven 44 px days fit a frame of 308 px */
  .month-body {
    flex: 1;
    min-height: 0;
    min-width: 0;
    display: flex;
    flex-direction: column;
    margin-inline: -0.8rem;
  }

  .month-body > .month-grid { flex: none; }
  .beside { flex-direction: row; gap: 2.4rem; }
  .beside > .month-grid { flex: 1; }

  .day-list {
    flex: 1;
    min-height: 0;
    min-width: 0;
    display: flex;
    flex-direction: column;
    border-block-start: 1px solid var(--cal-line);
    padding-inline: 0.8rem;
  }

  .beside .day-list {
    flex: none;
    width: var(--list);
    box-sizing: border-box;
    padding-inline: 0 0.8rem;
    border-block-start: 0;
  }

  h3 {
    flex: none;
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0 0.8rem;
    margin: 0;
    padding-block: 0.8rem 0.4rem;
    font-size: 1.4rem;
    font-weight: 700;
    line-height: 1.3;
    overflow-wrap: anywhere;
  }

  h3 .date { font-size: 1.3rem; font-weight: 500; color: var(--cal-dim); }
  h3.today .name { color: var(--cal-today); }

  .events { margin: 0; padding: 0; list-style: none; }

  .event {
    display: grid;
    grid-template-columns: 0.4rem minmax(0, 1fr) auto;
    align-items: start;
    column-gap: 1.2rem;
    padding-block: 0.8rem;
    border-block-start: 1px solid var(--cal-line);

    &:first-child { border-block-start: 0; }
    &.covered { grid-template-columns: 0.4rem 3.2rem minmax(0, 1fr) auto; }
  }

  .stripe { align-self: stretch; min-height: 3.2rem; border-radius: 0.2rem; background: var(--mark); }
  .event .cover { width: 3.2rem; }
  .event .text { gap: 0.2rem; }
  .event .title { -webkit-line-clamp: 1; }
  .beside .event .title { -webkit-line-clamp: 2; }
  .event .meta { display: flex; align-items: center; gap: 0.4rem; }
  .event .meta svg { flex: none; width: 1.2rem; height: 1.2rem; }

  .event .when {
    display: grid;
    justify-items: end;
    text-align: end;
    font-weight: 500;
    line-height: 1.6;
    overflow-wrap: normal;
    white-space: nowrap;
  }

  .scroll { scroll-padding-block: 0.4rem; }
  .scroll > .none { font-size: 1.3rem; font-weight: 500; color: var(--cal-dim); padding-block: 0.8rem; }
`

/**
 * A release of the chosen day's list: a stripe in its title's colour, its title and what it is, and at the end its time
 * and, once out, Aired, as a release of the list says it. A release of another day than `day` (the next one after an
 * empty month) says its day over its time. With `cover`, its cover between the stripe and the title.
 */
export const EventRow = ({ release, now, day, cover = false }: { release: Release, now: number, day?: number, cover?: boolean }) => {
  const intl = useIntl()
  const at = dayOf(release.at)
  const time = release.dateOnly ? undefined : intl.formatTime(release.at, { timeStyle: 'short' })
  const aired = release.at <= now && release.kind !== 'chapter'
    ? intl.formatMessage({ id: 'Aired#an episode already out', defaultMessage: 'Aired', description: 'an episode already out' })
    : undefined
  const [first, second] = day === undefined || at !== day ? [dayName(intl, at, now), time] : [time, aired]
  const mine = release.listed && intl.formatMessage({ id: 'On my list', defaultMessage: 'On my list' })
  return (
    <li className={`event hue-${hueOf(release.uri)}${cover ? ' covered' : ''}`} data-day={dateOf(at)}>
      <span className="stripe" aria-hidden="true"/>
      {cover && (
        <span className="cover" style={release.cover ? { backgroundImage: `url(${JSON.stringify(release.cover)})` } : undefined}>
          {mine && <span className="mine" role="img" aria-label={mine}><ListVideo size={12} aria-hidden="true"/></span>}
        </span>
      )}
      <span className="text">
        <span className="title">{release.title}</span>
        <span className="meta">{episodeText(intl, release)}{mine && !cover && <ListVideo role="img" aria-label={mine}/>}</span>
      </span>
      <span className="when">
        {first && <time dateTime={release.dateOnly ? dateOf(at) : new Date(release.at).toISOString()}>{first}</time>}
        {second && <span>{second}</span>}
      </span>
    </li>
  )
}

/**
 * The chosen day's list, named by its day: Today in stub's orange-red and its date, then its releases, else No
 * releases, and the notes of the month (Notes): Loading, the lists still loading or not read, the line that some may be
 * missing with Retry, and for a month with none, No releases and the next release after it. It alone scrolls.
 */
const DayList = ({ day, releases, now, notes, more, retry, cover }: {
  day: number, releases: readonly Release[], now: number, notes: ReturnType<typeof notesOf>, more?: () => void, retry: () => void, cover: boolean,
}) => {
  const intl = useIntl()
  const name = dayName(intl, day, now)
  const date = intl.formatDate(day, { weekday: 'short', day: 'numeric', month: 'short', year: new Date(day).getFullYear() === new Date(now).getFullYear() ? undefined : 'numeric' })
  const box = useRef<HTMLDivElement>(null)
  const overflows = useOverflows(box, `${day} ${releases.length} ${JSON.stringify(notes)}`)
  useLayoutEffect(() => { if (box.current) box.current.scrollTop = 0 }, [day])
  const quiet = notes.loading || notes.none || notes.waiting
  return (
    <section className="day-list" aria-labelledby="day-title">
      <h3 id="day-title" className={day === dayOf(now) ? 'today' : undefined}>
        <span className="name">{name}</span>{name !== date && <>{' '}<span className="date">{date}</span></>}
      </h3>
      <div className="scroll" css={rowsStyle} ref={box} tabIndex={overflows ? 0 : undefined} aria-busy={notes.loading ? 'true' : undefined}>
        {releases.length > 0 && (
          <ol className="events">
            {releases.map(release => <EventRow key={release.key ?? `${release.uri} ${release.episode}`} release={release} now={now} day={day} cover={cover}/>)}
          </ol>
        )}
        {releases.length === 0 && !quiet && <p className="none">{intl.formatMessage({ id: 'No releases', defaultMessage: 'No releases' })}</p>}
        <Notes notes={notes} now={now} more={more} retry={retry} Row={EventRow}/>
      </div>
    </section>
  )
}

/**
 * Month: the month of `state.anchor` under its name, with the buttons to the month before and after, and Today away from
 * today's month, and the chosen day's list beside or under it as monthLayout() measures the room. Where the whole month
 * does not fit, the week of the chosen day, and the buttons go a week at a time (stepWeek). The month is a grid a
 * keyboard walks (MonthGrid): the arrows go on into the next month, Page Up and Page Down to the month before and after.
 * `releases` are those of the month and after it; `notes` its notes (notesOf). With `cover`, the list's releases show
 * their covers.
 */
export const MonthView = ({ state, show, first, weekend, releases, now, settled, notes, more, retry, cover = false }: {
  state: MonthState, show: (state: MonthState) => void, first: number, weekend: readonly number[], releases: readonly Release[],
  now: number, settled: boolean, notes: ReturnType<typeof notesOf>, more?: () => void, retry: () => void, cover?: boolean,
}) => {
  const intl = useIntl()
  const { start, end } = monthOf(state.anchor)
  const today = dayOf(now)
  const body = useRef<HTMLDivElement>(null)
  const room = useRemSize(body)
  const weeks = weeksOf(start, end, first)
  const layout = (room.measured && monthLayout(room.width, room.height, weeks.length)) || SMALLEST
  const inMonth = (day?: number): day is number => day !== undefined && day >= start && day < end
  const chosen = inMonth(state.picked) ? state.picked : firstChoice(start, end, now, releases)
  const [focus, setFocus] = useState<number>()
  const tab = inMonth(focus) ? focus : chosen
  const week = weekStart(tab, first)
  const drawn = layout.shape === 'month' ? weeks : weeks.filter(days => days[0] === week)
  const away = layout.shape === 'month' ? !inMonth(today) : !(inMonth(today) && weekStart(today, first) === week)
  const travel = (forward: boolean) => {
    setFocus(undefined)
    if (layout.shape === 'month') show({ anchor: forward ? end : monthOf(addDays(start, -1)).start })
    else {
      const target = stepWeek(tab, forward, first)
      show({ anchor: target, picked: target })
    }
  }
  const words = layout.shape === 'month'
    ? [intl.formatMessage({ id: 'Previous month', defaultMessage: 'Previous month' }), intl.formatMessage({ id: 'Next month', defaultMessage: 'Next month' })]
    : [intl.formatMessage({ id: 'Previous week', defaultMessage: 'Previous week' }), intl.formatMessage({ id: 'Next week', defaultMessage: 'Next week' })]
  const next = addDays(chosen, 1)
  return (
    <div className="month-view" css={style}>
      <div className="head">
        <h2 id="month-title">{monthTitle(intl, start, end, now)}</h2>
        {away && (
          <button type="button" className="today" onClick={() => { setFocus(undefined); show({ anchor: today }) }}>
            {intl.formatMessage({ id: 'Today', defaultMessage: 'Today' })}
          </button>
        )}
        {([[false, ChevronLeft], [true, ChevronRight]] as const).map(([forward, Icon]) => (
          <button key={String(forward)} type="button" aria-label={words[Number(forward)]} title={words[Number(forward)]} onClick={() => travel(forward)}>
            <Icon aria-hidden="true"/>
          </button>
        ))}
      </div>
      <div className={`month-body ${layout.place}`} ref={body} data-shape={layout.shape} data-place={layout.place} style={{ '--list': `${layout.list}rem` }}>
        <MonthGrid
          weeks={drawn} start={start} end={end} releases={releases} now={now} chosen={chosen} focus={tab}
          density={layout.density} lines={layout.lines} row={layout.row} weekend={weekend} labelledBy="month-title" busy={!settled}
          short={layout.cell >= 7}
          choose={day => { setFocus(day); show({ anchor: day, picked: day }) }}
          step={(key, day, rightToLeft) => moveDay(key, day, { start, end, rightToLeft, first, travel: true })}
          focusOn={day => {
            setFocus(day)
            if (!inMonth(day)) show({ anchor: day, picked: state.picked })
          }}
        />
        <DayList
          day={chosen} releases={releases.filter(release => release.at >= chosen && release.at < next)} now={now}
          notes={notes} more={more} retry={retry} cover={cover}
        />
      </div>
    </div>
  )
}
