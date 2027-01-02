import type { IntlShape, MessageDescriptor } from 'react-intl'
import type { ViewerListsSubscription } from '../../generated/graphql'
import type { Fields, TrackerOutcome } from '../../tracking/compact'
import type { ListedRow, Shown, Sort } from './model'

import { css } from '@emotion/react'
import { Check, Plus, Rewind, Search as SearchIcon, Star } from 'lucide-react'
import { useEffect, useMemo, useState } from 'preact/hooks'
import { defineMessages, useIntl } from 'react-intl'
import { useSubscription } from 'urql'
import { Link, useLocation, useRouter } from 'wouter'

import { Medium } from '../../generated/graphql'
import { getRoutePath, Route } from '../path'
import { CachedCover, rememberCovers } from '../rewind/cached-cover'
import { useCatalogueFilter } from '../../utils/adult-titles'
import { recentTitles, useOffline } from '../offline/store'
import { useOfflineRows } from '../offline/use-rows'
import DisplayModeToggle, { segmented } from '../../components/display-mode-toggle'
import FilterSelect, { FilterField } from '../../components/filter-select'
import { listedFormat } from '../../components/listed-media'
import Paged from '../../components/paged'
import Placeholder from '../../components/placeholder'
import { statusTabs } from '../../components/status-tabs'
import { useSaveEntry } from '../../components/media-tracking-query'
import { VIEWER_LISTS } from '../../components/viewer-lists-query'
import { NAME_LIST, wordsOf } from '../../i18n'
import { listsBooks } from '../../site'
import { singleToggle } from '../../tracking/compact'
import { viewerPrefs } from '../../tracking/compact-prefs'
import { EITHER, TERMS } from '../../tracking/terms'
import { MEDIA, SORTS, TABS, countOfRow, mediumCounts, offersOneMore, oneMore, patchesOf, rowsOf, shownRows, tabCounts } from './model'
import { listSearch, listView, MODES } from './params'

type Row = NonNullable<ViewerListsSubscription['viewerLists']>['rows'][number] & Pick<ListedRow, 'book'>

const MEDIUM_LABELS: Record<Shown, MessageDescriptor> = defineMessages({
  ALL: { id: 'All#list status', defaultMessage: 'All', description: 'list status' },
  VIDEO: { id: 'Watch list#works watched', defaultMessage: 'Watch list', description: 'works watched' },
  BOOK: { id: 'Read list#works read', defaultMessage: 'Read list', description: 'works read' },
})

const SORT_LABELS = defineMessages({
  updated: { id: 'Last updated', defaultMessage: 'Last updated' },
  title: { id: 'Title', defaultMessage: 'Title' },
  score: { id: 'Score', defaultMessage: 'Score' },
  progress: { id: 'Progress', defaultMessage: 'Progress' },
})

const PAGE_SIZE = 48

const style = css`
  padding: calc(var(--stub-header-height) + 3rem) 3rem 4rem;
  min-height: 100vh;

  .heading-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1.6rem;
    margin-bottom: 2rem;
  }

  .heading {
    margin: 0;
    font-size: 2.4rem;
    font-weight: 600;
    color: var(--stub-text, rgba(255, 255, 255, 0.85));
  }

  .tabs {
    margin-bottom: 1.6rem;
  }

  .filters {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(20rem, 1fr));
    gap: 1.4rem 1.6rem;
    max-width: 84rem;
    margin-bottom: 2rem;
  }

  .rewind {
    display: inline-flex;
    gap: .8rem;
    align-items: center;
    align-self: end;
    justify-self: start;
    min-height: 4.2rem;
    max-width: 100%;
    overflow-wrap: anywhere;
    color: var(--stub-text, #eee);
    font-size: 1.5rem;
    font-weight: 600;
  }
  .rewind svg { flex-shrink: 0; color: var(--stub-accent, #ff805c); }
  .rewind:hover { text-decoration: underline; }
  .rewind:focus-visible { outline: 2px solid var(--stub-text, white); outline-offset: 3px; }

  .text-field {
    display: flex;
    align-items: center;
    gap: 0.8rem;
    height: 4.2rem;
    padding: 0 1.2rem;
    border-radius: 0.6rem;
    border: 1px solid var(--stub-line, rgba(255, 255, 255, 0.15));
    background: var(--stub-control, rgba(255, 255, 255, 0.04));
    color: var(--stub-muted, rgba(255, 255, 255, 0.4));
  }

  .text-field:focus-within { border-color: var(--stub-muted, rgba(255, 255, 255, 0.5)); }

  .text-field input {
    flex: 1;
    min-width: 0;
    border: none;
    outline: none;
    background: transparent;
    color: var(--stub-text, #fff);
    font-size: 1.5rem;
    font-family: inherit;
  }

  .unread, .status {
    margin-bottom: 1.2rem;
    color: var(--stub-muted, rgba(255, 255, 255, 0.5));
  }

  .unread { font-size: 1.4rem; }
  .status { font-size: 1.8rem; }

  .grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(17rem, 1fr));
    gap: 2rem 1.6rem;
  }

  .rows {
    display: flex;
    flex-direction: column;
    gap: 0.8rem;
  }

  .grid > .pending { aspect-ratio: 5 / 7; border-radius: 0.8rem; }
  .rows > .pending { height: 8rem; border-radius: 0.6rem; }

  .item {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: 0.6rem;
    min-width: 0;
    color: var(--stub-text, rgba(255, 255, 255, 0.85));
  }

  .cover {
    display: block;
    aspect-ratio: 5 / 7;
    border-radius: 0.8rem;
    background: var(--stub-control, #191919);
    overflow: hidden;
  }

  .cover span.cover {
    display: grid;
    place-items: center;
    font-size: 2em;
    color: var(--stub-text, #eee);
    background: var(--stub-surface, #202024);
  }

  .recent { margin-block: 1.6rem 2.4rem; }
  .recent h2 { color: var(--stub-text, #eee); font-size: 1.6rem; }
  .recent ul { display: flex; gap: 1.2rem; overflow-x: auto; padding: .4rem; }
  .recent li { flex: none; }
  .recent a {
    display: block;
    color: var(--stub-accent, #ff9554);
    text-decoration: underline;
    text-underline-offset: .3rem;
    font-size: 1.4rem;
    padding: 1rem .3rem;
  }
  .recent a:focus-visible { outline: 2px solid currentColor; }

  .cover img, .cover canvas {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }

  .title {
    font-size: 1.5rem;
    font-weight: 500;
    color: var(--stub-text, rgba(255, 255, 255, 0.9));
    overflow: hidden;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
  }

  .title:hover { color: var(--stub-text, #fff); }

  .facts {
    display: flex;
    align-items: center;
    gap: 1rem;
    min-height: 2.6rem;
    font-size: 1.3rem;
    color: var(--stub-muted, rgba(255, 255, 255, 0.55));
    font-variant-numeric: tabular-nums;
  }

  .progress { display: flex; gap: 0.3rem; color: var(--stub-text, rgba(255, 255, 255, 0.85)); }
  .score { display: flex; align-items: center; gap: 0.3rem; }

  .differs {
    width: 0.8rem;
    height: 0.8rem;
    border-radius: 50%;
    background: #f5b942;
    cursor: help;
  }

  .more {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 2.6rem;
    height: 2.6rem;
    margin-inline-start: auto;
    border: 1px solid var(--stub-edge, rgba(255, 255, 255, 0.2));
    border-radius: 50%;
    background: transparent;
    color: var(--stub-text, rgba(255, 255, 255, 0.8));
    cursor: pointer;
  }

  .more:hover:not(:disabled) { color: var(--stub-text, #fff); border-color: var(--stub-muted, rgba(255, 255, 255, 0.5)); }
  .more:disabled { opacity: 0.4; cursor: default; }

  .bar {
    height: 0.3rem;
    border-radius: 0.2rem;
    background: var(--stub-hover, rgba(255, 255, 255, 0.1));
    overflow: hidden;
  }

  .bar > span {
    display: block;
    height: 100%;
    background: var(--stub-text, rgba(255, 255, 255, 0.7));
  }

  .missed { font-size: 1.2rem; color: var(--stub-error, #ff8a80); }

  /* one line per work: cover, title, how far, score, format, the + */
  .rows > .item {
    display: grid;
    grid-template-columns: 4.5rem minmax(0, 1fr) minmax(0, 28rem);
    align-items: center;
    gap: 0.4rem 1.6rem;
    padding: 0.8rem 1.2rem;
    border-radius: 0.6rem;
    background: var(--stub-control, rgba(255, 255, 255, 0.03));
  }

  .rows > .item > .cover, .rows > .item > .title { grid-row: span 2; }
  .rows > .item > .cover { border-radius: 0.4rem; }
  .rows > .item > .facts { grid-column: 3; grid-row: 1; }
  .rows > .item > .bar { grid-column: 3; grid-row: 2; }
  .rows > .item > .missed { grid-column: 2 / -1; }

  @media (max-width: 768px) {
    padding: calc(var(--stub-header-height) + 1rem) 1.5rem 3rem;

    .heading { font-size: 2rem; }
    .grid { grid-template-columns: repeat(auto-fill, minmax(14rem, 1fr)); gap: 1.6rem 1.2rem; }
    .rows > .item { grid-template-columns: 4.5rem minmax(0, 1fr); }
    .rows > .item > .title, .rows > .item > .facts, .rows > .item > .bar { grid-column: 2; grid-row: auto; }
  }
`

// what a list holding books adds, apart from `style` so that a list holding none is drawn as it was: the medium control
// beside the heading, and a one-shot's Read toggle, which reads as the title row's Watched does
const withBooks = css`
  .heading-row { align-items: flex-start; }
  /* the control goes under the heading only where a language's words leave it no room beside it */
  .titled { display: flex; flex-wrap: wrap; align-items: center; gap: 1rem 1.6rem; min-width: 0; }
  .heading { white-space: nowrap; }
  /* words, unlike the layout toggle's icons, so lighter where not pressed: 6:1 for the count over the control */
  .medium button { width: auto; gap: 0.6rem; padding: 0 1.2rem; color: var(--stub-text, rgba(255, 255, 255, 0.75)); font: inherit; font-size: 1.4rem; }
  .medium button:hover, .medium button[aria-pressed='true'] { color: var(--stub-text, #fff); }
  .medium .count { font-variant-numeric: tabular-nums; opacity: 0.75; }

  /* the heading and the layout toggle on one line, the control on a whole line under them: there every catalogue's
     words with three-digit counts fit at 360 px, and beside the toggle the widest need 363 px, which only a window of
     489 px or more leaves them (measured 2026-12-10) */
  @media (max-width: 560px) {
    .heading-row { flex-wrap: wrap; align-items: center; row-gap: 1.2rem; }
    .titled { display: contents; }
    .medium { order: 1; flex: 1 0 100%; padding: 0.3rem; gap: 0.2rem; }
    .medium button { flex: 1 1 auto; white-space: nowrap; gap: 0.3rem; padding: 0 0.7rem; font-size: 1.3rem; }
  }

  .read {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    height: 2.6rem;
    padding: 0 0.9rem;
    border: 1px solid var(--stub-edge, rgba(255, 255, 255, 0.2));
    border-radius: 1.3rem;
    background: transparent;
    color: var(--stub-text, rgba(255, 255, 255, 0.8));
    font: inherit;
    cursor: pointer;
  }

  .read svg { opacity: 0.35; }
  .read[aria-pressed='true'] { border-color: rgba(74, 222, 128, 0.5); background: rgba(74, 222, 128, 0.12); color: var(--stub-ok, #4ade80); }
  .read[aria-pressed='true'] svg { opacity: 1; }
  .read:disabled { opacity: 0.4; cursor: default; }
`

/** Each tracker's own value of each field the row's trackers differ on, a line per field, and none where it holds none. */
const differences = (intl: IntlShape, row: Row) => {
  const valueOf = (field: string, entry: Row['answers'][number]['entry']) => {
    const status = entry?.status && TERMS[row.book ? 'BOOK' : 'VIDEO'].statuses[entry.status]
    return field === 'STATUS' ? (status ? intl.formatMessage(status) : undefined)
      : field === 'PROGRESS' ? (entry?.progress == null ? undefined : row.book
        ? intl.formatMessage({ id: '{progress, plural, one {{progress} chapter} other {{progress} chapters}}', defaultMessage: '{progress, plural, one {{progress} chapter} other {{progress} chapters}}' }, { progress: entry.progress })
        : intl.formatMessage({ id: 'Episode {number}', defaultMessage: 'Episode {number}' }, { number: entry.progress }))
      : entry?.score != null ? intl.formatMessage({ id: '{score, number} / {max, number}', defaultMessage: '{score, number} / {max, number}' }, { score: entry.score / 10, max: 10 })
      : undefined
  }
  return row.disagreements.map(field => intl.formatList(row.answers.map(({ tracker: { name }, entry }) => {
    const value = valueOf(field, entry)
    return value === undefined
      ? intl.formatMessage({ id: '{name} none', defaultMessage: '{name} none' }, { name })
      : intl.formatMessage({ id: '{name} {value}', defaultMessage: '{name} {value}' }, { name, value })
  }), NAME_LIST)).join('\n')
}

/** The trackers that take the same fields, together, so one save goes for each set of fields. */
const byFields = (patches: Record<string, Fields>) => {
  const groups = new Map<string, { fields: Fields, trackers: string[] }>()
  for (const [tracker, fields] of Object.entries(patches)) {
    const key = JSON.stringify(fields)
    groups.set(key, { fields, trackers: [...groups.get(key)?.trackers ?? [], tracker] })
  }
  return [...groups.values()]
}

const Item = ({ row, offline }: { row: Row, offline: boolean }) => {
  const intl = useIntl()
  const counted = countOfRow(row)
  const book = row.book ? { countryOfOrigin: row.countryOfOrigin, volumeCount: row.volumeCount, medium: Medium.Book } : {}
  const save = useSaveEntry({ uri: row.uri, title: row.summary.title, cover: row.summary.cover, episodeCount: row.episodeCount, type: row.type, ...book })
  const own = counted.value
  // the + shows from the click, until the lists hold it or a tracker did not take it
  const [pending, setPending] = useState<number>()
  const [missed, setMissed] = useState<(TrackerOutcome & { name: string })[]>([])
  const progress = pending ?? own
  // a video's episodes, a book's chapters and a light novel's volumes run to the count the lists give the row
  const total = counted.row.total === 'total' ? row.episodeCount : row.volumeCount
  // a work in one part shows no count: a film nothing in its place, a one-shot its Read toggle
  const single = counted.single
  const toggle = row.book && single ? singleToggle(counted.current) : undefined
  const to = getRoutePath(offline ? Route.TITLE : Route.MEDIA, { uri: row.uri, name: row.summary.title })
  const title = row.summary.title ?? row.uri
  const score = row.summary.score
  const targets = viewerPrefs.read().targets
  const patches = toggle ? patchesOf(row, targets, toggle.change) : oneMore(row, targets, progress)
  // a toggle's shows until the lists hold it exactly, since turning it off goes down
  useEffect(() => { if (pending !== undefined && (toggle ? own === pending : own >= pending)) setPending(undefined) }, [own, pending])

  const write = async (shows?: number) => {
    setPending(shows)
    setMissed([])
    // a write that reached no tracker answers one outcome naming none, for every tracker it went to
    const outcomes = (await Promise.all(byFields(patches).map(async ({ fields, trackers }) => {
      const answered = await save(trackers, fields)
      return trackers.map(tracker => ({ outcome: 'FAILED', ...answered.find(outcome => outcome.tracker === tracker || !outcome.tracker), tracker }))
    }))).flat()
    const failed = outcomes.filter(({ outcome }) => outcome !== 'SAVED' && outcome !== 'QUEUED')
    if (!failed.length) return
    setPending(undefined)
    setMissed(failed.map(outcome => ({ ...outcome, name: row.answers.find(answer => answer.tracker.id === outcome.tracker)?.tracker.name ?? outcome.tracker })))
  }

  return (
    <div className="item">
      <Link to={to} className="cover" tabIndex={-1}>
        {offline ? <CachedCover title={title} url={row.summary.cover ?? undefined}/>
          : row.summary.cover ? <img src={row.summary.cover} alt="" loading="lazy"/> : undefined}
      </Link>
      <Link to={to} className="title">{title}</Link>
      <div className="facts">
        {
          toggle && !offline ? (
            <button
              type="button"
              className="read"
              aria-pressed={pending === undefined ? toggle.done : !toggle.done}
              disabled={pending !== undefined || !Object.keys(patches).length}
              onClick={() => write(toggle.change.progress)}
            >
              <Check size={12} aria-hidden="true"/>{intl.formatMessage(counted.terms.single)}
            </button>
          ) : single ? undefined : (
            <span className="progress">
              <span>{progress}</span>
              {total != null ? <span>{intl.formatMessage({ id: '/ {total}', defaultMessage: '/ {total}' }, { total })}</span> : undefined}
            </span>
          )
        }
        {score != null ? <span className="score"><Star size={12} aria-hidden="true"/>{intl.formatNumber(score / 10, { maximumFractionDigits: 1 })}</span> : undefined}
        {row.type ? <span>{listedFormat(row)}</span> : undefined}
        {row.disagreements.length ? <span className="differs" role="img" title={differences(intl, row)} aria-label={differences(intl, row)}/> : undefined}
        {
          !offline && !single && offersOneMore(row, progress)
            ? (
              <button
                type="button"
                className="more"
                aria-label={intl.formatMessage(counted.row.more)}
                disabled={pending !== undefined || !Object.keys(patches).length}
                onClick={() => write(progress + 1)}
              >
                <Plus size={14} aria-hidden="true"/>
              </button>
            )
            : undefined
        }
      </div>
      {total && !single ? <div className="bar"><span style={{ width: `${Math.min(100, (progress / total) * 100)}%` }}/></div> : undefined}
      {missed.map(({ name, outcome, error }) => (
        <div key={name} className="missed">
          {
            error
              ? intl.formatMessage({ id: '{name} did not save: {error}', defaultMessage: '{name} did not save: {error}' }, { name, error: wordsOf(error) })
              : intl.formatMessage({ id: '{name} did not save: {outcome, select, REFUSED {refused} other {failed}}', defaultMessage: '{name} did not save: {outcome, select, REFUSED {refused} other {failed}}' }, { name, outcome })
          }
        </div>
      ))}
    </div>
  )
}

/** The lists' rows, a book's marked as one, and each list as it stands. */
const useLists = (offline: boolean) => {
  const [{ data: watched }] = useSubscription({ query: VIEWER_LISTS, pause: offline })
  const [{ data: read }] = useSubscription({ query: VIEWER_LISTS, variables: { medium: Medium.Book }, pause: offline || !listsBooks() })
  const books = useMemo(() => (read?.viewerLists?.rows ?? []).map((row): Row => ({ ...row, book: true })), [read])
  const rows = useMemo(() => books.length ? [...watched?.viewerLists?.rows ?? [], ...books] : watched?.viewerLists?.rows ?? [], [watched, books])
  const local = useOfflineRows()
  if (offline) return { rows: local ?? [], books: !!local?.some(row => row.book), missing: local === null, loading: local === undefined }
  return { rows, books: books.length > 0, video: watched, read, loading: !watched }
}

const List = () => {
  const intl = useIntl()
  const { offline } = useOffline()
  const { rows: listed, books, video, read, missing, loading } = useLists(offline)
  const visible = useCatalogueFilter()
  const recent = offline ? recentTitles().filter(visible) : []
  const [path, navigate] = useLocation()
  // Use the router's search hook so a preview reads the page underneath. useSearch would
  // decode a literal percent escape in a title a second time before URLSearchParams reads it.
  const router = useRouter()
  const search = router.searchHook(router)
  const { medium, tab, term, sort, mode, page } = listView(search)
  const change = (values: Partial<ReturnType<typeof listView>>) =>
    navigate(path + listSearch(search, values), { replace: true })

  // with no book on the lists, the page is the watched lists' alone, as it was before books
  const showing = books ? medium : 'VIDEO'
  const rows = useMemo(() => rowsOf(listed, showing), [listed, showing])
  const media = useMemo(() => mediumCounts(listed), [listed])
  const lists = [
    ...showing === 'BOOK' ? [] : video?.viewerLists?.lists ?? [],
    ...showing === 'VIDEO' ? [] : read?.viewerLists?.lists ?? [],
  ]
  const words = showing === 'ALL' ? EITHER : TERMS[showing].statuses
  const counts = useMemo(() => tabCounts(rows), [rows])
  const shown = useMemo(() => shownRows(rows, { tab, term, sort, locale: intl.locale }), [rows, tab, term, sort, intl.locale])
  const reading = loading || lists.some(list => list.state === 'LOADING')
  const layout = mode === 'list' ? 'rows' : 'grid'
  const label = intl.formatMessage({ id: 'My list', defaultMessage: 'My list' })
  // a tracker that could not read its watched list nor its reading one is named once
  const unread = [...new Map(lists.filter(list => list.state === 'ERROR' || list.state === 'PAUSED').map(list => [list.tracker.id, list])).values()]

  return (
    <div css={books ? [style, withBooks] : style}>
      <div className="heading-row">
        {
          books ? (
            <div className="titled">
              <h1 className="heading">{label}</h1>
              <div css={segmented} className="medium" role="group" aria-label={intl.formatMessage({ id: 'Category', defaultMessage: 'Category' })}>
                {MEDIA.map(value => (
                  <button key={value} type="button" aria-pressed={medium === value} onClick={() => change({ medium: value })}>
                    <span>{intl.formatMessage(MEDIUM_LABELS[value])}</span>
                    <span className="count">{media[value]}</span>
                  </button>
                ))}
              </div>
            </div>
          ) : <h1 className="heading">{label}</h1>
        }
        <DisplayModeToggle mode={mode} modes={MODES} onChange={mode => { if (mode !== 'card') change({ mode }) }}/>
      </div>
      <div css={statusTabs} className="tabs">
        {TABS.map(value => (
          <button key={value} type="button" className="tab" aria-pressed={tab === value} onClick={() => change({ tab: value })}>
            <span>{intl.formatMessage(value === 'ALL' ? MEDIUM_LABELS.ALL : words[value]!)}</span>
            <span className="count">{counts[value]}</span>
          </button>
        ))}
      </div>
      <div className="filters">
        <FilterField label={intl.formatMessage({ id: 'Search', defaultMessage: 'Search' })}>
          <div className="text-field">
            <SearchIcon size={17}/>
            <input
              type="text"
              value={term}
              placeholder={intl.formatMessage({ id: 'Any title', defaultMessage: 'Any title' })}
              aria-label={intl.formatMessage({ id: 'Search by title', defaultMessage: 'Search by title' })}
              onInput={event => change({ term: event.currentTarget.value })}
            />
          </div>
        </FilterField>
        <FilterSelect
          label={intl.formatMessage({ id: 'Sort by', defaultMessage: 'Sort by' })}
          options={SORTS.map(value => ({ value, label: intl.formatMessage(SORT_LABELS[value]) }))}
          selected={[sort]}
          onChange={([picked]) => change({ sort: (picked as Sort | undefined) ?? 'updated' })}
        />
        {!offline && <Link to={getRoutePath(Route.REWIND)} state={{ fromStubList: true }} className="rewind"
          onClick={event => rememberCovers(event.currentTarget.closest('main'))}>
          <Rewind aria-hidden="true" size={19} fill="currentColor"/>
          {intl.formatMessage({ id: 'Rewind', defaultMessage: 'Rewind' })}
        </Link>}
      </div>
      {recent.length > 0 && <div className="recent" data-recent>
        <h2>{intl.formatMessage({ id: 'Recently viewed', defaultMessage: 'Recently viewed' })}</h2>
        <ul>{recent.map(({ uri, title }) => <li key={uri}>
          <Link to={getRoutePath(Route.TITLE, { uri, name: title })}><bdi>{title}</bdi></Link>
        </li>)}</ul>
      </div>}
      {unread.map(list => (
        <div key={list._id} className="unread">
          {intl.formatMessage({ id: 'Could not read the list on {name}', defaultMessage: 'Could not read the list on {name}' }, { name: list.tracker.name })}
        </div>
      ))}
      {
        shown.length
          ? (
            <Paged
              key={`${showing} ${tab} ${sort} ${term}`} items={shown} size={PAGE_SIZE} label={label}
              pagination={{ page: page - 1, onChange: index => change({ page: index + 1 }) }}
            >
              {page => <div className={layout}>{page.map(row => <Item key={row._id} row={row} offline={offline}/>)}</div>}
            </Paged>
          )
          : reading
            ? <div className={layout}>{Array.from({ length: 12 }, (_, index) => <Placeholder key={index} className="pending"/>)}</div>
            : <div className="status">{missing
              ? intl.formatMessage({ id: 'Not available offline', defaultMessage: 'Not available offline' })
              : intl.formatMessage({ id: 'No results found.', defaultMessage: 'No results found.' })}</div>
      }
    </div>
  )
}

export default function ListPage() {
  const { offline, generation } = useOffline()
  return <List key={`${generation}:${offline}`}/>
}
