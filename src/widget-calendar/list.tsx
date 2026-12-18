import type { RefObject } from 'preact'
import type { Release } from '../router/calendar/model'

import { css } from '@emotion/react'
import { useLayoutEffect, useState } from 'preact/hooks'
import { useIntl } from 'react-intl'

import { dateOf } from '../router/calendar/model'
import { agendaOf, notesOf, sizeFor } from './agenda'
import { useRemSize } from './frame'
import { Item, Notes, rowsStyle } from './rows'

// the rem the size rule leaves to the line at the time now, to the notes under the releases and to the list's foot
const LINE = 2.6
const NOTES = 5.2
const FOOT = 0.8

const style = css`
  padding-block-end: ${FOOT}rem;
  /* the list keeps its own place at the line (List), which the browser's own anchoring would move */
  overflow-anchor: none;

  .releases {
    display: grid;
    gap: 0.2rem 2.4rem;
    grid-template-columns: repeat(auto-fill, minmax(min(100%, 26rem), 1fr));
  }

  .ahead { grid-template-columns: repeat(var(--columns), minmax(0, 1fr)); }

  /* at least the list's height from the line down, so the list can always open at the line */
  .later { min-height: 100%; }

  .ahead[data-step='m'], .ahead[data-step='l'] {
    gap: 1.2rem;

    .item {
      --cover-width: calc(var(--cover) * 5 / 7);
      column-gap: 1.4rem;
      padding: 0.8rem;
      border-radius: 1.2rem;
      background: var(--cal-well);
    }

    .cover { border-radius: 0.6rem; }
    .title { font-size: 1.6rem; font-weight: 700; -webkit-line-clamp: 3; }
    .when, .meta { font-size: 1.3rem; }
  }

  .ahead[data-step='l'] {
    .text { gap: 0.4rem; }
    .title { font-size: 2.2rem; line-height: 1.25; }
    .when, .meta { font-size: 1.5rem; }
  }

  .now {
    display: flex;
    align-items: center;
    gap: 0.8rem;
    padding-block: 0.4rem;
    font-size: 1.1rem;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
    color: var(--cal-today);

    &::after { content: ''; flex: 1; height: 1px; background: currentColor; }
  }

  .empty {
    min-height: 100%;
    display: grid;
    place-content: center;
    justify-items: start;
    gap: 0.4rem;
    max-width: 48rem;
    margin-inline: auto;
  }
`

// lists the person scrolled or brought to a day: they stay where the person put them until the range changes
const placed = new WeakSet<HTMLElement>()

/**
 * Brings the list in `box` to `day`: its first release on that day or after it, else its last. Smoothly, unless the
 * person asks for reduced motion.
 */
export const bringTo = (box: HTMLElement, day: number) => {
  placed.add(box)
  const items = [...box.querySelectorAll<HTMLElement>('.releases [data-day]')]
  const target = items.find(item => item.dataset.day! >= dateOf(day)) ?? items.at(-1)
  if (!target) return
  const top = target.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop
  box.scrollTo({ top, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' })
}

/**
 * The releases of the range from the time now. Those already out sit above a line at the time now, as compact rows,
 * and the list opens at that line, so the first thing in view is the next release on every size; it stays there as
 * the tile is resized until the person scrolls. The releases to come fill the list by their number (sizeFor). A range
 * with none says so in the middle of the list, with the next release after it. The list is named by the bar's range
 * and filters (`#selection`), and is a Tab stop whenever it scrolls, as Safari scrolls by keys only a focused box.
 */
export const List = ({ box, start, end, releases, now, settled, incomplete, waiting, unread, more, retry }: {
  box: RefObject<HTMLDivElement | null>, start: number, end: number, releases: readonly Release[], now: number,
  settled: boolean, incomplete: boolean, waiting: boolean, unread: readonly string[], more?: () => void, retry: () => void,
}) => {
  const intl = useIntl()
  const { width, height } = useRemSize(box)
  const { earlier, ahead, next } = agendaOf(start, end, releases, now)
  const lead = ahead.length ? ahead : earlier
  const line = earlier.length > 0 && ahead.length > 0
  const count = earlier.length + ahead.length
  const notes = notesOf({ count, settled, incomplete, more: Boolean(more), next, waiting, unread })
  const noted = notes.more || notes.missing || notes.waiting || notes.unread.length > 0
  const size = sizeFor(width, height - (line ? LINE : 0) - (noted ? NOTES : 0) - FOOT, lead.length)

  // at the line, again whenever what is above it changes size (a resize, a late answer, the font), until the person
  // scrolls: a scroll event cannot tell the person's scroll from the browser's own
  useLayoutEffect(() => { if (box.current) placed.delete(box.current) }, [start, end])
  useLayoutEffect(() => {
    const element = box.current
    if (!element) return
    const anchor = () => {
      if (placed.has(element)) return
      const mark = element.querySelector<HTMLElement>('.now')
      element.scrollTop = mark ? mark.getBoundingClientRect().top - element.getBoundingClientRect().top + element.scrollTop : 0
    }
    anchor()
    const above = element.querySelector('.earlier')
    if (!above) return
    const observer = new ResizeObserver(anchor)
    observer.observe(above)
    return () => observer.disconnect()
  }, [start, end, line, earlier.length, width, height, size.step, size.columns])
  const leave = () => { if (box.current) placed.add(box.current) }

  const [overflows, setOverflows] = useState(false)
  useLayoutEffect(() => {
    const element = box.current
    if (!element) return
    const read = () => setOverflows(element.scrollHeight > element.clientHeight)
    const observer = new ResizeObserver(read)
    observer.observe(element)
    for (const child of element.children) observer.observe(child)
    read()
    return () => observer.disconnect()
  }, [count > 0, line])

  const drawn = <Notes notes={notes} now={now} more={more} retry={retry}/>
  return (
    <div
      className="scroll list" ref={box} css={[rowsStyle, style]} role="region" aria-labelledby="selection" tabIndex={overflows ? 0 : undefined}
      aria-busy={settled ? undefined : 'true'}
      onWheel={leave} onTouchStart={leave} onPointerDown={leave} onKeyDown={leave}
    >
      {count
        ? (
          <>
            {line && <ol className="releases earlier">{earlier.map(release => <Item key={release.key ?? `${release.uri} ${release.episode}`} release={release} now={now}/>)}</ol>}
            <div className="later">
              {line && <div className="now" aria-hidden="true">{intl.formatTime(now, { timeStyle: 'short' })}</div>}
              <ol className="releases ahead" data-step={size.step} style={{ '--columns': size.columns, '--cover': `${size.cover}rem` }}>
                {lead.map(release => <Item key={release.key ?? `${release.uri} ${release.episode}`} release={release} now={now}/>)}
              </ol>
              {drawn}
            </div>
          </>
        )
        : <div className="empty">{drawn}</div>}
    </div>
  )
}
