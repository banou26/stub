import type { Release } from '../router/calendar/model'
import type { notesOf } from './agenda'
import type { MonthLayout } from './month'

import { css } from '@emotion/react'
import { ChevronLeft, ChevronRight, ListVideo } from 'lucide-react'
import { useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks'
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

type Notes = ReturnType<typeof notesOf>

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
    padding-block: 0.7rem 0.1rem;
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
    --edge: 1px;
    border-block-start: var(--edge) solid var(--cal-line);
    padding-inline: 0.8rem;
  }

  .beside .day-list {
    --edge: 0px;
    flex: none;
    width: var(--list);
    box-sizing: border-box;
    padding-inline: 0 0.8rem;
  }

  /* each day's line stays at the top on the tile's own ground while its releases scroll under it, until the next
     day's pushes it out: each day is a box of its own. A z-index keeps it over a release's cover, which is positioned */
  h3 {
    position: sticky;
    inset-block-start: 0;
    z-index: 1;
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0 0.8rem;
    margin: 0;
    padding-block: 0.8rem 0.4rem;
    background: var(--cal-ground);
    font-size: 1.4rem;
    font-weight: 700;
    line-height: 1.3;
    overflow-wrap: anywhere;
  }

  /* the list's own ring is drawn over its outer 2 px (surface.ts), and a stuck line paints over a ring: it sticks
     under the ring while the list has the focus */
  .day-list:focus-visible h3 { inset-block-start: calc(2px - var(--edge)); }

  h3 .date { font-size: 1.3rem; font-weight: 500; color: var(--cal-dim); }
  h3.today .name { color: var(--cal-today); }
  .day + .day { border-block-start: 1px solid var(--cal-line); }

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
  /* one line under the month, with an ellipsis, which a right to left page keeps where a line clamp drops it */
  .event .title { display: block; white-space: nowrap; text-overflow: ellipsis; }
  .beside .event .title { display: -webkit-box; white-space: normal; -webkit-line-clamp: 2; }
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

  .day > .none { font-size: 1.3rem; font-weight: 500; color: var(--cal-dim); padding-block: 0.8rem; }
`

/**
 * A release of the list: a stripe in its title's colour, its title and what it is, and at the end its time and, once
 * out, Aired, as a release of the list says it. A release of another day than `day` (the next one after an empty month)
 * says its day over its time. With `cover`, its cover between the stripe and the title.
 */
export const EventRow = ({ release, now, day, cover = false }: { release: Release, now: number, day?: number, cover?: boolean }) => {
  const intl = useIntl()
  const at = dayOf(release.at)
  const time = release.dateOnly ? undefined : intl.formatTime(release.at, { timeStyle: 'short' })
  const out = release.at <= now
  const aired = out && release.kind !== 'chapter'
    ? intl.formatMessage({ id: 'Aired#an episode already out', defaultMessage: 'Aired', description: 'an episode already out' })
    : undefined
  const [first, second] = day === undefined || at !== day ? [dayName(intl, at, now), time] : [time, aired]
  const mine = release.listed && intl.formatMessage({ id: 'On my list', defaultMessage: 'On my list' })
  return (
    <li className={`event hue-${hueOf(release.uri)}${cover ? ' covered' : ''}`} data-day={dateOf(at)} data-out={out ? '' : undefined}>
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
 * A day's line in the list: its name in stub's words and, where that is not its date, its date; today's in orange-red.
 * With `id` it is the chosen day's, which names the list, else a later day's.
 */
const DayLine = ({ day, now, id }: { day: number, now: number, id?: string }) => {
  const intl = useIntl()
  const name = dayName(intl, day, now)
  const date = intl.formatDate(day, { weekday: 'short', day: 'numeric', month: 'short', year: new Date(day).getFullYear() === new Date(now).getFullYear() ? undefined : 'numeric' })
  return (
    <h3 id={id} className={day === dayOf(now) ? 'today' : undefined} data-day={dateOf(day)}>
      <span className="name">{name}</span>{name !== date && <>{' '}<span className="date">{date}</span></>}
    </h3>
  )
}

/** How far down from `top` the day's line stuck at the top of a list reaches, 0 with none there. */
const stuckUnder = (box: HTMLElement, top: number) => Math.max(0, ...[...box.querySelectorAll('h3')].map(line => {
  const { top: from, bottom } = line.getBoundingClientRect()
  return from <= top + 1 ? bottom - top : 0
}))

/**
 * Opens the list `box` at its top, or with `ahead` on the first release of its first day still to come, right under
 * that day's line stuck at the top, else at its next day's line. Then, where the list goes on below, it ends through a
 * line of a release's title or of what it is, so a person sees that more follows: an end in the air between two lines,
 * or between two releases, shortens the list to the middle of the line above it. Only lines in view under the stuck
 * line count.
 */
const place = (box: HTMLElement, ahead: boolean) => {
  box.style.maxBlockSize = ''
  const own = box.querySelector('#day-title + .events')
  const first = ahead && own ? own.querySelector<HTMLElement>(':scope > :not([data-out])') : undefined
  const target = first ?? (ahead && own ? box.querySelector<HTMLElement>('.day + .day') : undefined)
  const outer = box.getBoundingClientRect()
  const top = outer.top + box.clientTop
  const line = first ? box.querySelector<HTMLElement>('#day-title')!.getBoundingClientRect().height : 0
  box.scrollTop = target ? target.getBoundingClientRect().top - top + box.scrollTop + target.clientTop - line : 0
  if (box.scrollHeight - box.scrollTop - box.clientHeight < 1) return
  const end = top + box.clientHeight
  const shown = top + stuckUnder(box, top)
  // each line of text of the releases in view, a title of two lines as two
  const lines = [...box.querySelectorAll<HTMLElement>('.event .title, .event .meta')].flatMap(text => {
    const { top: from, height } = text.getBoundingClientRect()
    const count = Math.max(1, Math.round(height / (parseFloat(getComputedStyle(text).lineHeight) || height)))
    return Array.from({ length: count }, (_, index) => ({ from: from + index * height / count, height: height / count }))
  }).filter(({ from }) => from >= shown)
  if (lines.some(({ from, height }) => end > from + height * 0.3 && end < from + height * 0.7)) return
  const above = lines.findLast(({ from, height }) => from + height / 2 <= end)
  if (above) box.style.maxBlockSize = `${above.from + above.height / 2 - outer.top}px`
}

/**
 * The list under or beside the month, from the chosen day to the month's end: the chosen day's line and its releases,
 * else No releases, then the notes of those days (Notes), then each later day with a release under its own line, which
 * stays at the top while the day's releases scroll under it. A month with none from the chosen day on says No releases
 * and the next release after it. It is a region named by the
 * chosen day, and alone scrolls; until the person scrolls it, it opens as place() says, today at what is still to come.
 */
const Agenda = ({ day, end, releases, now, notes, more, retry, connect, cover, room }: {
  day: number, end: number, releases: readonly Release[], now: number, notes: Notes, more?: () => void, retry: () => void,
  connect?: () => void, cover: boolean, room: string,
}) => {
  const intl = useIntl()
  const today = dayOf(now)
  const { own, later } = useMemo(() => {
    const held = new Map<number, Release[]>()
    for (const release of releases) {
      if (release.at < day || release.at >= end) continue
      const at = dayOf(release.at)
      held.set(at, [...held.get(at) ?? [], release])
    }
    return { own: held.get(day) ?? [], later: [...held].filter(([at]) => at !== day) }
  }, [releases, day, end])
  const box = useRef<HTMLDivElement>(null)
  const drawn = `${day} ${own.length} ${later.map(([, held]) => held.length).join(' ')} ${JSON.stringify(notes)}`
  const overflows = useOverflows(box, drawn)
  const moved = useRef(false)
  useLayoutEffect(() => { moved.current = false }, [day])
  useLayoutEffect(() => {
    const element = box.current
    if (!element) return
    const settle = () => {
      // a control the focus moves to scrolls into view under the tallest day's line, its ring whole
      const line = Math.max(0, ...[...element.querySelectorAll('h3')].map(each => each.getBoundingClientRect().height))
      element.style.scrollPaddingBlockStart = `calc(${line}px + 0.6rem)`
      if (moved.current) element.style.maxBlockSize = ''
      else place(element, day === today)
    }
    settle()
    const observer = new ResizeObserver(settle)
    for (const child of element.children) observer.observe(child)
    return () => observer.disconnect()
  }, [drawn, today, room, cover])
  const leave = () => { moved.current = true }
  const rows = (held: readonly Release[]) => (
    <ol className="events">
      {held.map(release => <EventRow key={release.key ?? `${release.uri} ${release.episode}`} release={release} now={now} day={dayOf(release.at)} cover={cover}/>)}
    </ol>
  )
  const quiet = notes.loading || notes.none || notes.waiting
  return (
    <div
      className="day-list scroll" css={rowsStyle} ref={box} role="region" aria-labelledby="day-title" tabIndex={overflows ? 0 : undefined}
      aria-busy={notes.loading ? 'true' : undefined} onWheel={leave} onTouchStart={leave} onPointerDown={leave} onKeyDown={leave}
    >
      <div className="day">
        <DayLine id="day-title" day={day} now={now}/>
        {own.length > 0 && rows(own)}
        {own.length === 0 && !quiet && <p className="none">{intl.formatMessage({ id: 'No releases', defaultMessage: 'No releases' })}</p>}
        <Notes notes={notes} now={now} more={more} retry={retry} connect={connect} Row={EventRow}/>
      </div>
      {later.map(([at, held]) => <div key={at} className="day"><DayLine day={at} now={now}/>{rows(held)}</div>)}
    </div>
  )
}

/**
 * Month: the month of `state.anchor` under its name, with the buttons to the month before and after, and Today away from
 * today's month, and the list from the chosen day (Agenda) beside or under it as monthLayout() measures the room. Where
 * the whole month does not fit, the week of the chosen day, and the buttons go a week at a time (stepWeek). The month is
 * a grid a keyboard walks (MonthGrid): the arrows go on into the next month, Page Up and Page Down to the month before
 * and after. `releases` are those of the month and after it; `notes` says the notes of the list from a day to the
 * month's end (notesOf). With `cover`, the list's releases show their covers; `connect` opens the trackers from under
 * No releases.
 */
export const MonthView = ({ state, show, first, weekend, releases, now, settled, notes, more, retry, connect, cover = false }: {
  state: MonthState, show: (state: MonthState) => void, first: number, weekend: readonly number[], releases: readonly Release[],
  now: number, settled: boolean, notes: (from: number) => Notes, more?: () => void, retry: () => void, connect?: () => void, cover?: boolean,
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
        <Agenda
          day={chosen} end={end} releases={releases} now={now} notes={notes(chosen)} more={more} retry={retry} connect={connect} cover={cover}
          room={`${room.width} ${room.height}`}
        />
      </div>
    </div>
  )
}
