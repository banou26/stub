import { css } from '@emotion/react'
import { useSubscription } from 'urql'
import { useEffect, useState, useMemo, useRef } from 'preact/hooks'
import { useIntl } from 'react-intl'

import { gql } from '../../generated'
import { BookShelf, MediaCategory, MediaSort, type MediaPageInput } from '../../generated/graphql'
import HomeTheater from './theater'
import MediaSection from './media-section'
import RankedSection from './ranked-section'
import NewEpisodes from './new-episodes-row'
import { useHomeRankings } from './rankings'
import ContinueReading from './continue-reading-row'
import { readHomeDiscovery, watchHomeDiscovery } from './discovery-setting'
import { useCatalogueFilter } from '../../utils/adult-titles'
import { readDisabledSources, watchDisabledSources } from '../../sources/disabled-sources'
import { joinFacts } from '../../i18n'
import { useSetting } from '../../utils/use-setting'
import { forgetKept } from './recommended'
import { Link, useRoute } from 'wouter'
import { getRoutePath, getRouterRoutePath, Route } from '../path'
import MediaModal from './media-modal'
import CategoryTabs, { type HomeTab } from '../../components/category-tabs'
import { orderKeys, settledOrder } from '../../utils/settled-order'
import { BOOK_FORMAT_OPTIONS, inReadingCategory, type ReadingCategory, searchPath } from '../search/params'
import { CURRENT_SEASON, CURRENT_SEASON_INPUT } from './current-season'
import { layer } from '../../layers'
import { listsBooks, offersCalendar, site, type Site } from '../../site'

const GET_RELEASING_MEDIA_PAGE = gql(`
  subscription GetReleasingMediaPage($input: MediaPageInput!, $shortDescriptionInput: MediaShortDescriptionInput!) {
    mediaPage(input: $input) {
      settled
      nodes {
        ...MediaFragment
        score
        type
        categories
        isAdult
        episodeCount
        duration
        startDate
        titleLogo
        studios
        genres
        ratings { source value scale }
        nextAiringEpisode { episodeNumber airingAt }
        titles {
          language
          title
          score
        }
        shortDescriptions(input: $shortDescriptionInput) {
          language
          shortDescription
          score
        }
        covers {
          language
          url
        }
        banners {
          language
          url
        }
        trailers {
          uri
          origin
          id
          url
          thumbnail
        }
        popularity
        followers
        countryOfOrigin
        chapterCount
        volumeCount
      }
    }
  }
`)

const style = css`
  & > .home-row + .home-row {
    margin-top: 4rem;
  }

  @media (max-width: 768px) {
    & > .home-row + .home-row {
      margin-top: 2.5rem;
    }
  }

  .category-bar {
    position: relative;
    z-index: ${layer.categoryBar};
    padding: 1.5rem 3rem 0.5rem;
  }
  .reading-status {
    margin: 3rem 10rem;
    font-size: 1.6rem;
    color: var(--stub-muted, #bbb);
    @media (max-width: 768px) { margin-inline: 1.5rem; }
    a, button {
      display: inline-flex;
      align-items: center;
      min-height: 4.4rem;
      padding: .8rem 1.6rem;
      font: inherit;
      color: var(--stub-text, #fff);
      background: var(--stub-control, #232326);
      border: 1px solid var(--stub-edge, #ffffff40);
      border-radius: .8rem;
      cursor: pointer;
      text-decoration: none;
      &:hover { background: var(--stub-hover, #333); }
      &:focus-visible { outline: 2px solid currentColor; outline-offset: .3rem; }
    }
  }
`

// The heading links into the search page with this season prefilled, so the row and the page it opens
// describe the same window.
const CURRENT_SEASON_SEARCH = searchPath(CURRENT_SEASON)

const POPULAR_MOVIES = { categories: [MediaCategory.Movie] }
const POPULAR_SHOWS = { categories: [MediaCategory.Series] }
// AniList's most followed books of the formats stub lists, the only source that lists them
const POPULAR_BOOKS = { formats: BOOK_FORMAT_OPTIONS.map(({ value }) => value), sorts: [MediaSort.PopularityDesc] }

type Row = 'season' | 'movies' | 'shows' | 'books'

// books on stub.fkn.app alone, as src/site.ts lists them
const ROWS: Record<Site, Row[]> = {
  anime: ['season'],
  movie: ['movies'],
  series: ['shows'],
  stub: ['season', 'movies', 'shows', 'books'],
}
const rows = ROWS[site]

// the rows a tab draws, which its banner draws on
const SHOWN: Record<Row, (tab: HomeTab) => boolean> = {
  season: tab => tab !== 'BOOKS',
  movies: tab => !tab || tab === MediaCategory.Movie,
  shows: tab => !tab || tab === MediaCategory.Series,
  books: tab => !tab || tab === 'BOOKS',
}
// The first usable ranking wins, so the banner can show it immediately.
const FINAL: Row[] = ['movies', 'shows']

/** One row's listing, asked only on a site that shows the row. */
const useRow = (input: MediaPageInput, row: Row, section?: ReadingCategory, pause = false) => {
  const [{ data, error }, reload] = useSubscription({
    query: GET_RELEASING_MEDIA_PAGE,
    variables: {
      input,
      shortDescriptionInput: {
        count: 1
      }
    },
    pause: pause || !rows.includes(row)
  })

  // The season row's placement is held still once a card is on screen with a popularity: the resolver
  // re-sorts it on popularity on every store change, so without the hold a show jumps whenever a live
  // source restates its count. Measured 2026-09-06: the top ten reordered at 9.0 s, well after it
  // looked settled at 2.0 s. The Popular rows keep the order JustWatch answered, which never moves, and
  // holding a partial first draw still would put the cards that arrive later at the end.
  // Reset placement and ignore stale urql data across variable changes (e.g. CategoryTabs switches).
  const key = `${input.bookShelf ?? ''}:${input.formats?.join(',') ?? ''}:${input.season ?? ''}:${input.seasonYear ?? ''}:${input.categories?.join(',') ?? ''}`
  const shownData = useRef(data)
  const shownKey = useRef(key)
  const placed = useRef<string[][]>([])
  if (key !== shownKey.current) {
    placed.current = []
    if (data !== shownData.current) {
      shownData.current = data
      shownKey.current = key
    }
  } else if (data !== shownData.current) {
    shownData.current = data
  }
  const page = !pause && shownKey.current === key ? data?.mediaPage : undefined
  const resolved = page?.nodes
  const all = useMemo(() => {
    if (section) return resolved?.filter(book => inReadingCategory(section, book)) ?? []
    if (!resolved?.length || row !== 'season') return resolved || []
    const ordered = settledOrder(resolved, placed.current)
    placed.current = orderKeys(ordered, placed.current)
    return ordered
  }, [resolved, row, section])
  const visible = useCatalogueFilter()
  const nodes = useMemo(() => all.filter(visible), [all, visible])
  return { nodes, all, settled: Boolean(error || page?.settled), retry: () => reload({ requestPolicy: 'network-only' }) }
}

const useShelf = (section: ReadingCategory, bookShelf: BookShelf, off: boolean) =>
  useRow({ formats: [...section.formats], bookShelf }, 'books', section, off)

/** A reading homepage has its own catalogue requests. No season or video row is mounted behind it. */
export const ReadingHome = ({ section }: { section: ReadingCategory }) => {
  const intl = useIntl()
  const off = useSetting(readDisabledSources, watchDisabledSources).includes('anilist')
  const trending = useShelf(section, BookShelf.Trending, off)
  const recent = useShelf(section, BookShelf.Recent, off)
  const popular = useShelf(section, BookShelf.Popular, off)
  const shelves = [trending, recent, popular]
  const listings = shelves.map(row => ({ nodes: row.all, final: true }))
  const empty = shelves.every(row => !row.nodes.length)
  const loading = !off && !shelves.every(row => row.settled)
  return (
    <div css={style}>
      <HomeTheater listings={listings} tab="BOOKS" readingHome/>
      <ContinueReading section={section}/>
      {empty && <div className="reading-status" role="status" aria-busy={loading}>
        {off ? <Link to={getRoutePath(Route.SETTINGS) + '?source=anilist'}>{joinFacts(['AniList', intl.formatMessage({ id: 'Sources', defaultMessage: 'Sources' })])}</Link>
          : loading ? intl.formatMessage({ id: 'Loading...', defaultMessage: 'Loading...' })
          : <button type="button" onClick={() => shelves.forEach(row => row.retry())}>{intl.formatMessage({ id: 'Retry', defaultMessage: 'Retry' })}</button>}
      </div>}
      {!!trending.nodes.length && <RankedSection name="trending" trending={section.value}
        title={intl.formatMessage({ id: 'Trending', defaultMessage: 'Trending' })} mediaNodes={trending.nodes}/>}
      {!!recent.nodes.length && <MediaSection name="recent" title={intl.formatMessage({ id: 'Recently released', defaultMessage: 'Recently released' })} mediaNodes={recent.nodes}/>}
      {!!popular.nodes.length && <MediaSection name="books" title={intl.formatMessage({ id: 'Popular reads', defaultMessage: 'Popular reads' })}
        titleTo={searchPath({ category: section.value })} mediaNodes={popular.nodes}/>}
    </div>
  )
}

const Index = () => {
  const intl = useIntl()
  // Clear the previous recommendations when returning to Home. Opening a preview keeps Home mounted.
  useEffect(forgetKept, [])
  const [matchMediaRoute] = useRoute(getRouterRoutePath(Route.MEDIA))
  const [category, setCategory] = useState<HomeTab>(null)
  const books = category === 'BOOKS'
  const discovery = useSetting(readHomeDiscovery, watchHomeDiscovery)
  const showDiscovery = discovery && offersCalendar() && (!category || category === MediaCategory.Anime)
  const listings = {
    season: useRow({
      // THE SEASON, NAMED. This asked `status: RELEASING` until the search page arrived, and every
      // seasonal source read that as "the season the clock is in" rather than as a status, which is
      // what the row has always meant and what its heading says. Saying so directly frees `status`
      // to be a real filter the store can enforce, and it costs nothing here: with the pair set,
      // AniList, jikan, kitsu and the bundled catalogue each answer the same season they answered
      // for RELEASING, and a season listing keeps the runs that have not aired yet.
      ...CURRENT_SEASON_INPUT,
      ...(category && !books ? { categories: [category] } : {})
    }, 'season'),
    // Keep the catalogue's ranking.
    movies: useRow(POPULAR_MOVIES, 'movies'),
    shows: useRow(POPULAR_SHOWS, 'shows'),
    books: useRow(POPULAR_BOOKS, 'books'),
  }
  const shown = rows.filter(row => SHOWN[row](category))
  const [personal, setPersonal] = useState<string[]>([])
  const elsewhere = useMemo(
    () => [
      ...personal.map(uri => ({ uri })), ...listings.season.nodes,
      ...category ? [] : [...listings.movies.nodes, ...listings.shows.nodes],
    ],
    [personal, category, listings.season.nodes, listings.movies.nodes, listings.shows.nodes],
  )
  const rankings = useHomeRankings({ category, shown: elsewhere })

  return (
    <div css={style}>
      <HomeTheater listings={shown.map(row => ({ nodes: listings[row].all, final: FINAL.includes(row) }))} tab={category}/>
      {
        site === 'stub'
          ? (
            <div className="category-bar">
              <CategoryTabs value={category} onChange={setCategory} />
            </div>
          )
          : undefined
      }
      {!books && <NewEpisodes category={category} onListed={setPersonal} season={showDiscovery
        ? shown.includes('shows') ? [...listings.season.nodes, ...listings.shows.nodes] : listings.season.nodes
        : undefined}/>}
      {shown.includes('season') && <MediaSection name='season' title={intl.formatMessage({ id: 'Current season', defaultMessage: 'Current season' })} titleTo={CURRENT_SEASON_SEARCH} mediaNodes={listings.season.nodes}/>}
      {listsBooks() && (!category || books) && <ContinueReading/>}
      {shown.includes('movies') && <RankedSection name="movies" trending={site === 'movie' || category === MediaCategory.Movie ? MediaCategory.Movie : undefined}
        title={intl.formatMessage({ id: 'Popular movies', defaultMessage: 'Popular movies' })} mediaNodes={listings.movies.nodes} retry={listings.movies.retry}/>}
      {shown.includes('shows') && <RankedSection name="shows" trending={site === 'series' || category === MediaCategory.Series ? MediaCategory.Series : undefined}
        title={intl.formatMessage({ id: 'Popular shows', defaultMessage: 'Popular shows' })} mediaNodes={listings.shows.nodes} retry={listings.shows.retry}/>}
      {/* AniList alone lists books, so a books answer that failed or came back empty is no row at all, and a line alone on the Reads tab */}
      {shown.includes('books') && <MediaSection name='books' title={intl.formatMessage({ id: 'Popular reads', defaultMessage: 'Popular reads' })} mediaNodes={listings.books.nodes} optional empty={books ? intl.formatMessage({ id: 'No results found.', defaultMessage: 'No results found.' }) : undefined}/>}
      {rankings.shelves}
      {matchMediaRoute && <MediaModal mediaNodes={[...listings.season.nodes, ...listings.movies.nodes, ...listings.shows.nodes, ...listings.books.nodes, ...rankings.cards]} />}
    </div>
  )
}

export default Index
