import type { IntlShape } from 'react-intl'
import type { HomeItem, HomeLayoutProps, HomeShelf } from './layout'

import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Hash, Play } from 'lucide-react'
import { useEffect, useRef, useState } from 'preact/hooks'
import { useIntl } from 'react-intl'
import { Link } from 'wouter'

import { kindLabel } from '../../../components/kind-tag'
import Placeholder from '../../../components/placeholder'
import { joinFacts } from '../../../i18n'
import { isSameShow, theaterKey } from '../../../utils/theater'
import { useNow } from '../../../utils/use-now'
import { useCoverUrl } from '../../../utils/use-cover-url'
import { bookCategoryOf } from '../../../worker/graph/plugins/origins'
import { getRoutePath, Route } from '../../path'
import { formatLabel } from '../../search/params'
import { bookCount, bookFormatLabel, episodesLabel, secondTitle } from '../../title/facts'
import { isMovieMedia } from '../movie'
import { indexViewStyle } from './index-view-style'

const INITIAL_ROWS = 12
const PICK_LIMIT = 8
const LOAD_WAIT_MS = 5_000
const THUMB_BOX = { width: 84, height: 116 }
const PICK_BOX = { width: 150, height: 210 }

const isSameDay = (a: number, b: number) => {
  const left = new Date(a)
  const right = new Date(b)
  return left.getFullYear() === right.getFullYear()
    && left.getMonth() === right.getMonth()
    && left.getDate() === right.getDate()
}

const formatRank = (intl: IntlShape, rank: number) =>
  intl.formatNumber(rank, { minimumIntegerDigits: 2, useGrouping: false })

const itemFormat = (item: HomeItem): string | undefined =>
  bookCategoryOf(item.type) ? bookFormatLabel(item) : formatLabel(item.type) ?? kindLabel(item)

const itemCountShort = (intl: IntlShape, item: HomeItem): string | undefined => {
  if (bookCategoryOf(item.type)) return bookCount(item)
  if (!item.episodeCount || isMovieMedia(item)) return undefined
  return intl.formatMessage({ id: '{count} ep', defaultMessage: '{count} ep' }, { count: item.episodeCount })
}

const itemCountLong = (item: HomeItem): string | undefined =>
  bookCategoryOf(item.type) ? bookCount(item) : episodesLabel(item)

const nextAiring = (intl: IntlShape, item: HomeItem, now: number) => {
  const next = item.nextAiringEpisode
  if (!next) return undefined
  const at = Date.parse(next.airingAt)
  if (!Number.isFinite(at) || at <= now) return undefined
  const ep = intl.formatMessage({ id: 'Episode {number}', defaultMessage: 'Episode {number}' }, { number: next.episodeNumber })
  const day = isSameDay(at, now)
    ? intl.formatMessage({ id: 'Today', defaultMessage: 'Today' })
    : intl.formatDate(at, { weekday: 'short' })
  const time = intl.formatTime(at, { timeStyle: 'short' })
  return { ep, when: joinFacts([day, time]), at }
}

const PickTile = ({ item, rank, active, onSelect }: {
  item: HomeItem
  rank: number
  active: boolean
  onSelect: (media: HomeItem) => void
}) => {
  const intl = useIntl()
  const title = item.titles?.at(0)?.title ?? intl.formatMessage({ id: 'Unknown title', defaultMessage: 'Unknown title' })
  const coverUrl = useCoverUrl(item.covers, item, { standIn: true, box: PICK_BOX })
  return (
    <button
      type="button"
      className="pick-tile"
      aria-pressed={active}
      onClick={() => onSelect(item)}
    >
      <span className="pick-art">
        {coverUrl ? <img src={coverUrl} alt="" loading="lazy"/> : undefined}
        <span className="pick-index" aria-hidden="true">{formatRank(intl, rank)}</span>
      </span>
      <span className="pick-title">{title}</span>
    </button>
  )
}

const IndexRow = ({ item, rank, active, now, buttonRef, onSelect, onKeyDown }: {
  item: HomeItem
  rank: number
  active: boolean
  now: number
  buttonRef: (element: HTMLButtonElement | null) => void
  onSelect: (media: HomeItem) => void
  onKeyDown: (event: KeyboardEvent) => void
}) => {
  const intl = useIntl()
  const title = item.titles?.at(0)?.title ?? intl.formatMessage({ id: 'Unknown title', defaultMessage: 'Unknown title' })
  const altTitle = secondTitle(item.titles)?.title
  const blurb = item.shortDescriptions?.at(0)?.shortDescription
  const subtitle = altTitle ?? blurb
  const coverUrl = useCoverUrl(item.covers, item, { standIn: true, box: THUMB_BOX })
  const format = itemFormat(item)
  const count = itemCountShort(intl, item)
  const airing = nextAiring(intl, item, now)
  const compactMeta = joinFacts([format, airing ? airing.ep : count, airing?.when])
  const previewPath = getRoutePath(Route.MEDIA, { uri: item.uri, name: title })
  const previewLabel = intl.formatMessage({ id: 'Preview', defaultMessage: 'Preview' })
  const trailerLabel = intl.formatMessage({ id: 'Trailer', defaultMessage: 'Trailer' })
  const hasTrailer = (item.trailers?.length ?? 0) > 0

  return (
    <li className="index-row" data-active={active || undefined}>
      <button
        ref={buttonRef}
        type="button"
        className="row-select"
        aria-pressed={active}
        onClick={event => {
          onSelect(item)
          const feature = event.currentTarget.closest('.index-workbench')?.querySelector('.feature-column')
          if (feature && feature.getBoundingClientRect().bottom < 120) feature.scrollIntoView({ block: 'start' })
        }}
        onKeyDown={onKeyDown}
      >
        <span className="row-rank">{formatRank(intl, rank)}</span>
        <span className="row-thumb">
          {coverUrl ? <img src={coverUrl} alt="" loading="lazy"/> : undefined}
        </span>
        <span className="row-main">
          <span className="row-title">{title}</span>
          {subtitle ? <span className="row-subtitle">{subtitle}</span> : undefined}
          {compactMeta ? <span className="row-compact-meta">{compactMeta}</span> : undefined}
        </span>
        <span className="row-format">{format}</span>
        <span className="row-metric">
          {airing ? (
            <>
              <span className="airing-ep">{airing.ep}</span>
              <time className="airing-time" dateTime={new Date(airing.at).toISOString()}>{airing.when}</time>
            </>
          ) : count ? (
            <span>{count}</span>
          ) : hasTrailer ? (
            <span className="trailer-dot" title={trailerLabel} aria-label={trailerLabel}>
              <Play size={13} fill="currentColor" aria-hidden="true"/>
            </span>
          ) : undefined}
        </span>
      </button>
      <Link
        to={previewPath}
        className="row-open"
        aria-label={joinFacts([previewLabel, title])}
        title={previewLabel}
      >
        <ChevronRight size={18} aria-hidden="true"/>
      </Link>
    </li>
  )
}

const IndexView = ({ hero, tabs, personal, reading, shelves, picks, current, select }: HomeLayoutProps) => {
  const intl = useIntl()
  const [chosen, choose] = useState<HomeShelf['id']>()
  const [limit, setLimit] = useState(INITIAL_ROWS)
  const [waited, setWaited] = useState(false)
  const now = useNow()
  const rowButtons = useRef(new Map<string, HTMLButtonElement>())

  useEffect(() => {
    const timer = setTimeout(() => setWaited(true), LOAD_WAIT_MS)
    return () => clearTimeout(timer)
  }, [])

  const hasCurrent = (shelf: HomeShelf) => current && shelf.nodes.some(item => isSameShow(item, current))
  const activeShelf = shelves.find(shelf => shelf.id === chosen && hasCurrent(shelf))
    ?? shelves.find(hasCurrent) ?? shelves.find(shelf => shelf.nodes.length) ?? shelves[0]
  const activeSource = activeShelf?.id
  const activeItems = activeShelf?.nodes ?? []

  useEffect(() => {
    setLimit(INITIAL_ROWS)
  }, [activeSource])

  const visibleItems = activeItems.slice(0, limit)
  const complete = visibleItems.length === activeItems.length
  const activeIndex = current ? activeItems.findIndex(item => isSameShow(item, current)) : -1
  const canStep = activeItems.length > 1

  const stepSelection = (delta: -1 | 1) => {
    if (!canStep) return
    const nextIndex = activeIndex < 0
      ? (delta > 0 ? 0 : activeItems.length - 1)
      : (activeIndex + delta + activeItems.length) % activeItems.length
    const target = activeItems[nextIndex]
    if (!target) return
    if (nextIndex >= limit) setLimit(nextIndex + INITIAL_ROWS)
    select(target)
  }

  const moveFocus = (index: number) => {
    const target = activeItems[index]
    if (!target) return
    if (index >= limit) setLimit(index + INITIAL_ROWS)
    select(target)
    const key = theaterKey(target)
    requestAnimationFrame(() => {
      rowButtons.current.get(key)?.focus()
    })
  }

  const onRowKeyDown = (index: number) => (event: KeyboardEvent) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      moveFocus(Math.min(index + 1, activeItems.length - 1))
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      moveFocus(Math.max(index - 1, 0))
    } else if (event.key === 'Home') {
      event.preventDefault()
      moveFocus(0)
    } else if (event.key === 'End') {
      event.preventDefault()
      moveFocus(visibleItems.length - 1)
    }
  }

  const showSourceTabs = shelves.length > 1
  const metricColumnLabel = activeShelf?.id === 'books'
    ? intl.formatMessage({ id: 'Chapters', defaultMessage: 'Chapters' })
    : activeShelf?.id === 'movies'
    ? intl.formatMessage({ id: 'Trailer', defaultMessage: 'Trailer' })
    : intl.formatMessage({ id: 'Episodes', defaultMessage: 'Episodes' })
  const currentTitle = current?.titles?.at(0)?.title
  const currentFormat = current ? itemFormat(current) : undefined
  const currentCount = current ? itemCountLong(current) : undefined
  const currentAiring = current ? nextAiring(intl, current, now) : undefined
  const currentPreview = current
    ? getRoutePath(Route.MEDIA, { uri: current.uri, name: currentTitle })
    : undefined
  const featuredPicks = picks.slice(0, PICK_LIMIT)

  return (
    <div css={indexViewStyle} className="index-home">
      {tabs && <div className="index-toolbar">
        <div className="index-tabs">{tabs}</div>
      </div>}

      <section className="index-workbench">
        <div className="feature-column">
          <div className="feature-card">
            <div className="feature-stage">{hero}</div>
            {current && (
              <div className="feature-meta">
                <div className="feature-facts">
                  {activeIndex >= 0 && (
                    <span className="feature-rank">{formatRank(intl, activeIndex + 1)}</span>
                  )}
                  {currentFormat && <span className="feature-fact">{currentFormat}</span>}
                  {currentCount && <span className="feature-fact mono">{currentCount}</span>}
                  {currentAiring && (
                    <span className="feature-fact airing">
                      {joinFacts([currentAiring.ep, currentAiring.when])}
                    </span>
                  )}
                </div>
                <div className="feature-controls">
                  {currentPreview && (
                    <Link to={currentPreview} className="feature-preview-link">
                      {intl.formatMessage({ id: 'Preview', defaultMessage: 'Preview' })}
                    </Link>
                  )}
                  <button
                    type="button"
                    className="step-button"
                    disabled={!canStep}
                    aria-label={intl.formatMessage({ id: 'Previous', defaultMessage: 'Previous' })}
                    onClick={() => stepSelection(-1)}
                  >
                    <ChevronLeft size={16} aria-hidden="true"/>
                  </button>
                  <button
                    type="button"
                    className="step-button"
                    disabled={!canStep}
                    aria-label={intl.formatMessage({ id: 'Next', defaultMessage: 'Next' })}
                    onClick={() => stepSelection(1)}
                  >
                    <ChevronRight size={16} aria-hidden="true"/>
                  </button>
                </div>
              </div>
            )}
          </div>

          {featuredPicks.length > 0 && (
            <div className="picks-rail">
              {featuredPicks.map((pick, index) => (
                <PickTile
                  key={theaterKey(pick) || pick.uri}
                  item={pick}
                  rank={index + 1}
                  active={Boolean(current && isSameShow(pick, current))}
                  onSelect={select}
                />
              ))}
            </div>
          )}
        </div>

        <div className="index-column">
          <div className="index-header">
            {showSourceTabs ? (
              <div className="shelf-tabs">
                {shelves.map(shelf => (
                  <button
                    key={shelf.id}
                    type="button"
                    className="shelf-tab"
                    aria-pressed={activeSource === shelf.id}
                    disabled={!shelf.nodes.length}
                    onClick={() => {
                      const first = shelf.nodes[0]
                      if (first) {
                        choose(shelf.id)
                        select(first)
                      }
                    }}
                  >
                    <span>{shelf.title}</span>
                    {shelf.nodes.length > 0 && (
                      <span className="shelf-count">{intl.formatNumber(shelf.nodes.length)}</span>
                    )}
                  </button>
                ))}
              </div>
            ) : (
              <h2 className="shelf-heading">
                <span>{activeShelf?.title ?? intl.formatMessage({ id: 'List', defaultMessage: 'List' })}</span>
                {activeItems.length > 0 && (
                  <span className="shelf-count">{intl.formatNumber(activeItems.length)}</span>
                )}
              </h2>
            )}
          </div>

          <div className="index-columns-head" aria-hidden="true">
            <span className="col-rank"><Hash size={13} aria-hidden="true"/></span>
            <span/>
            <span>{intl.formatMessage({ id: 'Title', defaultMessage: 'Title' })}</span>
            <span className="col-format">{intl.formatMessage({ id: 'Format', defaultMessage: 'Format' })}</span>
            <span className="col-metric">{metricColumnLabel}</span>
            <span/>
          </div>

          {visibleItems.length > 0 ? (
            <ol className="index-list">
              {visibleItems.map((item, index) => {
                const key = theaterKey(item) || item.uri
                return (
                  <IndexRow
                    key={key}
                    item={item}
                    rank={index + 1}
                    active={Boolean(current && isSameShow(item, current))}
                    now={now}
                    buttonRef={element => {
                      if (element) rowButtons.current.set(key, element)
                      else rowButtons.current.delete(key)
                    }}
                    onSelect={select}
                    onKeyDown={onRowKeyDown(index)}
                  />
                )
              })}
            </ol>
          ) : waited ? (
            <p className="index-empty">
              {intl.formatMessage({ id: 'No results found.', defaultMessage: 'No results found.' })}
            </p>
          ) : (
            <div className="index-list" aria-busy="true" aria-label={intl.formatMessage({ id: 'Loading...', defaultMessage: 'Loading...' })}>
              {Array.from({ length: 8 }, (_, index) => (
                <div key={index} className="index-skeleton-row">
                  <Placeholder className="sk-rank"/>
                  <Placeholder className="sk-thumb"/>
                  <div className="sk-text">
                    <Placeholder className="sk-line-lg"/>
                    <Placeholder className="sk-line-sm"/>
                  </div>
                  <Placeholder className="sk-meta"/>
                  <Placeholder className="sk-meta"/>
                </div>
              ))}
            </div>
          )}

          {activeItems.length > INITIAL_ROWS && (
            <div className="index-footer">
              <button
                type="button"
                className="index-expand"
                aria-expanded={limit > INITIAL_ROWS}
                onClick={() => setLimit(complete ? INITIAL_ROWS : limit + INITIAL_ROWS)}
              >
                {complete ? (
                  <>
                    {intl.formatMessage({ id: 'Show less', defaultMessage: 'Show less' })}
                    <ChevronUp size={16} aria-hidden="true"/>
                  </>
                ) : (
                  <>
                    {intl.formatMessage({ id: 'Show more', defaultMessage: 'Show more' })}
                    <ChevronDown size={16} aria-hidden="true"/>
                  </>
                )}
              </button>
            </div>
          )}
        </div>
      </section>

      {personal ? <div className="index-personal">{personal}</div> : undefined}
      {reading ? <div className="index-reading">{reading}</div> : undefined}

      {shelves.length > 0 && (
        <div className="index-shelves">
          {shelves.map(shelf => (
            <div key={shelf.id} className="shelf-block">
              {shelf.content}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

export default IndexView
