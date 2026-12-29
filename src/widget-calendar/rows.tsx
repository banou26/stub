import type { ComponentChildren, ComponentType } from 'preact'
import type { IntlShape } from 'react-intl'
import type { Release } from '../router/calendar/model'
import type { notesOf } from './agenda'

import { css } from '@emotion/react'
import { ListVideo } from 'lucide-react'
import { useContext } from 'preact/hooks'
import { useIntl } from 'react-intl'

import { joinFacts } from '../i18n'
import { dateOf, dayOf } from '../router/calendar/model'
import { getRoutePath, Route } from '../router/path'
import { asAggregatedUri } from '../utils/uri'
import { dayName } from './agenda'
import { OpensLinks } from './frame'

/** What a release is, in stub's words: its own subtitle, Movie, Chapter n or Episode n. */
const episodeText = (intl: IntlShape, release: Release) => release.subtitle ?? (release.kind === 'movie'
  ? intl.formatMessage({ id: 'Movie', defaultMessage: 'Movie' })
  : release.kind === 'chapter'
    ? intl.formatMessage({ id: 'Chapter {number}', defaultMessage: 'Chapter {number}' }, { number: release.episode })
    : intl.formatMessage({ id: 'Episode {number}', defaultMessage: 'Episode {number}' }, { number: release.episode }))

export const ReleaseText = ({ release, aired, children }: { release: Release, aired?: boolean, children?: ComponentChildren }) => {
  const intl = useIntl()
  const links = useContext(OpensLinks)
  const label = episodeText(intl, release)
  const title = <span className="title">{release.title}</span>
  const meta = <span className="meta">{joinFacts([
    label,
    aired && release.kind !== 'chapter' ? intl.formatMessage({ id: 'Aired#an episode already out', defaultMessage: 'Aired', description: 'an episode already out' }) : undefined,
  ])}</span>
  if (!links) return <span className="text">{children}{title}{meta}</span>

  const mediaUri = asAggregatedUri(release.uri)
  const details = getRoutePath(Route.TITLE, { uri: mediaUri, name: release.title })
  const numbered = Number.isSafeInteger(release.episode) && release.episode > 0
  const watch = release.kind !== 'movie' && release.kind !== 'chapter' && numbered
    ? getRoutePath(Route.WATCH, { mediaUri, episodeUri: release.episodeUri || String(release.episode) })
    : undefined
  return (
    <span className="text linked">
      <a className="details" href={details} target="_blank" rel="noreferrer" aria-label={release.title}>
        {children}{title}{!watch && meta}
      </a>
      {watch && <a className="watch" href={watch} target="_blank" rel="noreferrer" aria-label={joinFacts([label, release.title])}>{meta}</a>}
    </span>
  )
}

/**
 * One release: its cover with the list's mark when it is on the viewer's list, when it comes (its day, and its time
 * unless it has only a date), its title and what it is. One already out says so, except a chapter, which stub has no
 * word for. `data-day` is its local date, which the small month brings the list to.
 */
export const Item = ({ release, now }: { release: Release, now: number }) => {
  const intl = useIntl()
  const day = dayOf(release.at)
  const aired = release.at <= now
  return (
    <li className={aired ? 'item aired' : 'item'} data-day={dateOf(day)}>
      <span className="cover" style={release.cover ? { backgroundImage: `url(${JSON.stringify(release.cover)})` } : undefined}>
        {release.listed && <span className="mine" role="img" aria-label={intl.formatMessage({ id: 'On my list', defaultMessage: 'On my list' })}><ListVideo size={12} aria-hidden="true"/></span>}
      </span>
      <ReleaseText release={release} aired={aired}>
        <time className={day === dayOf(now) ? 'when today' : 'when'} dateTime={release.dateOnly ? dateOf(day) : new Date(release.at).toISOString()}>
          {joinFacts([dayName(intl, day, now), release.dateOnly ? undefined : intl.formatTime(release.at, { timeStyle: 'short' })])}
        </time>
      </ReleaseText>
    </li>
  )
}

/** The rows and notes of the list, and the cards `size` turns them into (list.tsx). */
export const rowsStyle = css`
  ol { margin: 0; padding: 0; list-style: none; }

  .item {
    display: grid;
    grid-template-columns: var(--cover-width) minmax(0, 1fr);
    align-items: center;
    column-gap: 1rem;
    padding-block: 0.5rem;
    --cover-width: 3.6rem;
  }

  .cover {
    position: relative;
    width: var(--cover-width);
    aspect-ratio: 5 / 7;
    border-radius: 0.4rem;
    background: var(--cal-cover) center / cover no-repeat;
  }

  .mine {
    position: absolute;
    inset-block-end: 0.2rem;
    inset-inline-end: 0.2rem;
    display: flex;
    padding: 0.2rem;
    border-radius: 0.4rem;
    background: rgb(0 0 0 / 0.75);
    color: #fff;
  }

  .mine svg { width: 1.2rem; height: 1.2rem; }

  .text { min-width: 0; display: grid; gap: 0.1rem; }

  .item, .event { position: relative; }
  .text.linked { display: flex; flex-wrap: wrap; column-gap: 0.6rem; }
  .linked a {
    display: grid;
    align-content: center;
    min-height: 44px;
    min-width: 44px;
    color: inherit;
    text-decoration: none;
    border-radius: 0.6rem;
    &:focus-visible { outline-offset: -2px; }
    &:hover { text-decoration: underline; }
  }

  .details { flex: 1 1 11rem; grid-template-columns: minmax(0, 1fr); }
  .details::after { content: ''; position: absolute; inset: 0; }
  .watch {
    position: relative;
    max-width: 100%;
    text-align: center;
    .meta {
      padding: 0.4rem 0.6rem;
      border: 1px solid var(--cal-line);
      border-radius: 0.6rem;
    }
    &:hover .meta { background: var(--cal-hover); color: var(--cal-ink); }
  }

  @container frame (max-width: 16rem) {
    .item:has(.linked) {
      --cover-width: 0px;
      column-gap: 0;
      .cover { visibility: hidden; }
      .title { grid-row: 1; }
    }
  }

  .title {
    font-size: 1.4rem;
    font-weight: 600;
    line-height: 1.3;
    overflow-wrap: break-word;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }

  .when, .meta {
    font-size: 1.2rem;
    font-weight: 500;
    color: var(--cal-dim);
    overflow-wrap: anywhere;
    font-variant-numeric: tabular-nums;
  }

  .when { font-weight: 600; }
  .when.today { color: var(--cal-today); }
  .aired .title { color: var(--cal-dim); }

  .note {
    margin: 0;
    padding-block: 0.8rem;
    font-size: 1.3rem;
    font-weight: 500;
    color: var(--cal-dim);
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.4rem 1.2rem;
  }

  .note button, .more {
    font: inherit;
    font-size: 1.3rem;
    font-weight: 600;
    color: var(--cal-ink);
    background: transparent;
    border: 1px solid var(--cal-line);
    border-radius: 0.8rem;
    min-height: 4.4rem;
    min-width: 4.4rem;
    padding-inline: 1.4rem;
    cursor: pointer;
    overflow-wrap: anywhere;

    &:hover { background: var(--cal-hover); }
  }

  .none { margin: 0; padding-block: 0.4rem; font-size: 1.5rem; font-weight: 600; }
  .next { display: grid; gap: 0.2rem; padding-block-start: 0.4rem; }
  .next .label { font-size: 1.2rem; font-weight: 600; color: var(--cal-dim); }
`

/**
 * What follows the releases or stands in for them, as notesOf() decides: Loading, No releases and the next release
 * after the range, Show more, and one line of what is known of the rest: the trackers still loading, each list that
 * could not be read and that some releases may be missing, with Retry. With No releases that line comes right under
 * it, so that a block taller than the list opens with the line and Retry in view and only the next release below. With
 * `connect`, No releases is followed by Not connected and Trackers, which calls it.
 */
export const Notes = ({ notes, now, more, retry, connect, Row = Item }: {
  notes: ReturnType<typeof notesOf>, now: number, more?: () => void, retry: () => void, connect?: () => void,
  /** How the next release after the range is drawn: as a release of the list by default. */
  Row?: ComponentType<{ release: Release, now: number }>,
}) => {
  const intl = useIntl()
  if (notes.loading) return <p className="note" role="status">{intl.formatMessage({ id: 'Loading', defaultMessage: 'Loading' })}</p>
  // stub has no word for a next film, and its "Next" is a button's, so a film comes with no heading: its row says Movie
  const label = notes.next?.kind === 'chapter'
    ? intl.formatMessage({ id: 'Next chapter', defaultMessage: 'Next chapter' })
    : notes.next?.kind === 'movie' ? undefined : intl.formatMessage({ id: 'Next episode', defaultMessage: 'Next episode' })
  const line = (notes.waiting || notes.unread.length > 0 || notes.missing) && (
    <div className="note">
      {notes.waiting && <span role="status">{intl.formatMessage({ id: 'Trackers loading', defaultMessage: 'Trackers loading' })}</span>}
      {notes.unread.map(name => (
        <span key={name} role="status">{intl.formatMessage({ id: 'Could not read the list on {name}', defaultMessage: 'Could not read the list on {name}' }, { name })}</span>
      ))}
      {notes.missing && <span role="status">{intl.formatMessage({ id: 'Some releases may be missing.', defaultMessage: 'Some releases may be missing.' })}</span>}
      {/* stub's pages' own Retry: the app's catalogues leave out Try again, a word of the picks widget alone */}
      {notes.retry && <button type="button" onClick={retry}>{intl.formatMessage({ id: 'Retry', defaultMessage: 'Retry' })}</button>}
    </div>
  )
  return (
    <>
      {notes.none && <p className="none" role="status">{intl.formatMessage({ id: 'No releases', defaultMessage: 'No releases' })}</p>}
      {notes.none && connect && (
        <div className="note">
          <span role="status">{intl.formatMessage({ id: 'Not connected', defaultMessage: 'Not connected' })}</span>
          <button type="button" onClick={connect}>{intl.formatMessage({ id: 'Trackers', defaultMessage: 'Trackers' })}</button>
        </div>
      )}
      {notes.none && line}
      {notes.next && <div className="next">{label && <span className="label">{label}</span>}<ol><Row release={notes.next} now={now}/></ol></div>}
      {notes.more && more && <button className="more" type="button" onClick={more}>{intl.formatMessage({ id: 'Show more', defaultMessage: 'Show more' })}</button>}
      {!notes.none && line}
    </>
  )
}
