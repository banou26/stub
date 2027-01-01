import type { IntlShape } from 'react-intl'
import type { HomeItem, HomeLayoutProps, HomeShelf } from './layout'

import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useEffect, useMemo, useState } from 'preact/hooks'
import { useIntl } from 'react-intl'
import { Link } from 'wouter'

import { kindLabel } from '../../../components/kind-tag'
import Placeholder from '../../../components/placeholder'
import { MediaCategory } from '../../../generated/graphql'
import { joinFacts } from '../../../i18n'
import { civilDay, parseReleaseDate } from '../../../utils/release-date'
import { isSameShow, theaterKey } from '../../../utils/theater'
import { useCoverUrl } from '../../../utils/use-cover-url'
import { useMediaQuery } from '../../../utils/use-media-query'
import { bookCategoryOf } from '../../../worker/graph/plugins/origins'
import { getRoutePath, Route } from '../../path'
import { formatLabel, seasonLabel } from '../../search/params'
import { bookCount, bookFormatLabel } from '../../title/facts'
import { CURRENT_SEASON } from '../current-season'
import { namesSameWork } from '../modal-media'
import { isMovieMedia } from '../movie'
import { homePicks } from './picks'
import { GALLERY_DESKTOP, GALLERY_TABLET, GALLERY_WIDE, galleryStyle, posterCardStyle } from './gallery-style'

const MAX_DECK = 30
const WAIT_MS = 5_000

const sameWork = (a: HomeItem, b: HomeItem) => isSameShow(a, b) || namesSameWork(a.uri, b.uri)

const isAniListCover = (url: string) => {
  try {
    const { hostname } = new URL(url)
    return hostname === 'anilist.co' || hostname.endsWith('.anilist.co')
  } catch {
    return false
  }
}

// The print on many catalogue posters would repeat the new title. Prefer a clean
// portrait or a crop of the wide still, keeping every original URL as a fallback.
const preferredCovers = (item: HomeItem) => {
  const { covers, banners } = item
  if (bookCategoryOf(item.type)) return [...banners, ...covers]
  if (item.categories.includes(MediaCategory.Anime)) return [
    ...covers.filter(cover => isAniListCover(cover.url)),
    ...covers.filter(cover => !isAniListCover(cover.url)), ...banners,
  ]
  return [...banners, ...covers]
}

const galleryDeck = (shelves: readonly HomeShelf[]) => {
  const rows = shelves.map(({ nodes }) => {
    const art: HomeItem[] = [], long: HomeItem[] = [], rest: HomeItem[] = []
    for (const item of nodes) {
      const portrait = item.covers.some(c => isAniListCover(c.url))
      if (!portrait && (item.categories.includes(MediaCategory.Anime) || !item.banners.length)) rest.push(item)
      else if ((item.titles[0]?.title.length ?? 0) > 42) long.push(item)
      else art.push(item)
    }
    return { nodes: [...art, ...long, ...rest] }
  })
  return homePicks(rows, undefined, MAX_DECK).picks
}

const titleScale = (title: string) =>
  title.length > 46 ? 'poster-title long'
  : title.length > 28 ? 'poster-title medium'
  : 'poster-title'

type PosterBadge = { key: string, text: string, dateTime?: string }

const posterFacts = (item: HomeItem, inSeason: boolean, intl: IntlShape): { kicker?: string, badges: PosterBadge[] } => {
  const book = Boolean(bookCategoryOf(item.type))
  const format = book ? bookFormatLabel(item) : (formatLabel(item.type) ?? kindLabel(item))
  const window = inSeason && !book ? seasonLabel(CURRENT_SEASON.season, CURRENT_SEASON.year) : undefined
  const kicker = joinFacts([format, window]) || undefined

  const badges: PosterBadge[] = []
  if (book) {
    const count = bookCount(item)
    if (count) badges.push({ key: 'count', text: count })
  } else if (!isMovieMedia(item)) {
    if (item.episodeCount) {
      badges.push({
        key: 'count',
        text: intl.formatMessage({ id: '{count} ep', defaultMessage: '{count} ep' }, { count: item.episodeCount }),
      })
    } else if (item.nextAiringEpisode?.episodeNumber != null) {
      badges.push({
        key: 'next-ep',
        text: intl.formatMessage({ id: 'Episode {number}', defaultMessage: 'Episode {number}' }, { number: item.nextAiringEpisode.episodeNumber }),
      })
    }
  }

  const airingDate = parseReleaseDate(item.nextAiringEpisode?.airingAt)
  if (airingDate) {
    const isToday = civilDay(airingDate, false) === civilDay(new Date(), false)
    badges.push({
      key: 'airing',
      dateTime: airingDate.toISOString(),
      text: isToday
        ? intl.formatMessage({ id: 'Today', defaultMessage: 'Today' })
        : intl.formatDate(airingDate, { month: 'short', day: 'numeric' }),
    })
  }

  return { kicker, badges }
}

const PosterCard = ({ item, inSeason, eager, onOpen }: {
  item: HomeItem
  inSeason: boolean
  eager: boolean
  onOpen: (media: HomeItem) => void
}) => {
  const intl = useIntl()
  const title = item.titles[0]?.title ?? ''
  const orderedCovers = useMemo(() => preferredCovers(item), [item.covers, item.banners, item.categories, item.type])
  const coverUrl = useCoverUrl(orderedCovers, item, { standIn: true })
  const { kicker, badges } = posterFacts(item, inSeason, intl)
  const to = getRoutePath(Route.MEDIA, { uri: item.uri, name: title })

  return (
    <Link to={to} css={posterCardStyle} className="poster-card" onClick={() => onOpen(item)}>
      {coverUrl && (
        <img
          className="poster-art"
          src={coverUrl}
          alt=""
          loading={eager ? 'eager' : 'lazy'}
          decoding="async"
        />
      )}
      <span className="poster-scrim" aria-hidden="true"/>
      <div className="poster-header">
        {kicker && <span className="poster-kicker">{kicker}</span>}
        <span className={titleScale(title)} dir="auto">{title}</span>
        {badges.length > 0 && (
          <div className="poster-badges">
            {badges.map(badge => (
              <span key={badge.key} className="poster-chip">
                {badge.dateTime ? <time dateTime={badge.dateTime}>{badge.text}</time> : badge.text}
              </span>
            ))}
          </div>
        )}
      </div>
    </Link>
  )
}

const Gallery = ({ tabs, personal, reading, shelves, select }: HomeLayoutProps) => {
  const intl = useIntl()
  const wide = useMediaQuery(GALLERY_WIDE)
  const desktop = useMediaQuery(GALLERY_DESKTOP)
  const tablet = useMediaQuery(GALLERY_TABLET)
  const pageSize = wide ? 6 : desktop ? 5 : tablet ? 6 : 4

  const shelfKey = shelves.map(shelf => shelf.id).join(',')
  const [page, setPage] = useState(0)
  const [announced, setAnnounced] = useState(false)
  const [waited, setWaited] = useState(false)

  useEffect(() => {
    setPage(0)
    setAnnounced(false)
  }, [shelfKey])

  useEffect(() => {
    if (waited) return
    const timer = setTimeout(() => setWaited(true), WAIT_MS)
    return () => clearTimeout(timer)
  }, [waited])

  const deck = useMemo(() => galleryDeck(shelves), [shelves])
  const seasonShelf = shelves.find(shelf => shelf.id === 'season')
  const otherShelves = shelves.filter(shelf => shelf.id !== 'season')
  const seasonNodes = seasonShelf?.nodes ?? []

  const pages = Math.max(1, Math.ceil(deck.length / pageSize))
  const safePage = Math.min(page, pages - 1)
  const visible = deck.slice(safePage * pageSize, (safePage + 1) * pageSize)

  const go = (next: number) => {
    if (next < 0 || next >= pages || next === safePage) return
    setPage(next)
    setAnnounced(true)
  }

  const showBar = Boolean(tabs) || pages > 1
  const showSkeleton = deck.length === 0 && shelves.length > 0 && !waited
  const pagerLabel = intl.formatMessage(
    { id: '{list} pages', defaultMessage: '{list} pages' },
    { list: intl.formatMessage({ id: 'Covers#result layout', defaultMessage: 'Covers', description: 'result layout' }) },
  )

  return (
    <div css={galleryStyle} className="gallery-home">
      <section className="gallery-stage">
        {showBar && (
          <div className={tabs ? 'gallery-bar' : 'gallery-bar pager-only'}>
            {tabs && <div className="gallery-tabs">{tabs}</div>}
            {pages > 1 && (
              <nav className="gallery-pager" aria-label={pagerLabel}>
                <button
                  type="button"
                  className="pager-step"
                  aria-label={intl.formatMessage({ id: 'Previous page', defaultMessage: 'Previous page' })}
                  aria-disabled={safePage === 0}
                  onClick={() => go(safePage - 1)}
                >
                  <ChevronLeft size={16} aria-hidden="true"/>
                </button>
                <div className="pager-dots">
                  {Array.from({ length: pages }, (_, index) => (
                    <button
                      key={index}
                      type="button"
                      className="pager-dot"
                      aria-label={intl.formatMessage({ id: 'Page {page}', defaultMessage: 'Page {page}' }, { page: index + 1 })}
                      aria-current={index === safePage ? 'page' : undefined}
                      onClick={() => go(index)}
                    />
                  ))}
                </div>
                <span className="pager-count" aria-hidden="true">
                  <span className="pager-current">{intl.formatNumber(safePage + 1)}</span>
                  <span>{intl.formatMessage({ id: '/ {total}', defaultMessage: '/ {total}' }, { total: intl.formatNumber(pages) })}</span>
                </span>
                <button
                  type="button"
                  className="pager-step"
                  aria-label={intl.formatMessage({ id: 'Next page', defaultMessage: 'Next page' })}
                  aria-disabled={safePage >= pages - 1}
                  onClick={() => go(safePage + 1)}
                >
                  <ChevronRight size={16} aria-hidden="true"/>
                </button>
                <span className="sr-only" role="status">
                  {announced
                    ? intl.formatMessage({ id: 'Page {page} of {pages}', defaultMessage: 'Page {page} of {pages}' }, { page: safePage + 1, pages })
                    : ''}
                </span>
              </nav>
            )}
          </div>
        )}
        {(visible.length > 0 || showSkeleton) && (
          <div className="gallery-grid">
            {visible.length > 0
              ? visible.map((item, index) => (
                <PosterCard
                  key={theaterKey(item)}
                  item={item}
                  inSeason={seasonNodes.some(node => sameWork(node, item))}
                  eager={safePage === 0 && index < 6}
                  onOpen={select}
                />
              ))
              : Array.from({ length: pageSize }, (_, index) => (
                <Placeholder key={index} className="poster-skeleton"/>
              ))}
          </div>
        )}
      </section>
      <div className="gallery-shelves">
        {personal}
        {seasonShelf?.content}
        {reading}
        {otherShelves.map(shelf => shelf.content)}
      </div>
    </div>
  )
}

export default Gallery
