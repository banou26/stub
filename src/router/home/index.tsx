import { css } from '@emotion/react'
import { useSubscription } from 'urql'
import { useEffect, useState, useMemo, useRef } from 'preact/hooks'
import { useIntl } from 'react-intl'

import { gql } from '../../generated'
import { BookShelf, MediaCategory, MediaSort, type MediaPageInput } from '../../generated/graphql'
import HomeTheater from './theater'
import MediaSection from './media-section'
import NewEpisodes from './new-episodes-row'
import ContinueReading from './continue-reading-row'
import { readHomeDiscovery, watchHomeDiscovery } from './discovery-setting'
import { useSetting } from '../../utils/use-setting'
import { forgetKept } from './recommended'
import { useRoute, useSearch } from 'wouter'
import { lazy, Suspense } from 'preact/compat'
import { layoutOf } from './theaters/types'
import { getRouterRoutePath, Route } from '../path'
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
      nodes {
        ...MediaFragment
        score
        type
        categories
        episodeCount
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

  [data-theater] + .category-bar {
    padding: 1.6rem 10rem 1.2rem;
    @media (max-width: 768px) {
      padding-inline: 1.5rem;
      & > div { gap: .4rem; }
      .tab { flex: 1 0 auto; padding-inline: .6rem; min-height: 3.4rem; }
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
const useRow = (input: MediaPageInput, row: Row) => {
  const [{ data }, reload] = useSubscription({
    query: GET_RELEASING_MEDIA_PAGE,
    variables: {
      input,
      shortDescriptionInput: {
        count: 1
      }
    },
    pause: !rows.includes(row)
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
  const resolved = shownKey.current === key ? data?.mediaPage?.nodes : undefined
  const nodes = useMemo(() => {
    if (!resolved?.length || row !== 'season') return resolved || []
    const ordered = settledOrder(resolved, placed.current)
    placed.current = orderKeys(ordered, placed.current)
    return ordered
  }, [resolved, row])
  return { nodes, retry: () => reload({ requestPolicy: 'network-only' }) }
}

const useShelf = (section: ReadingCategory, bookShelf: BookShelf) => {
  const { nodes: books } = useRow({ formats: [...section.formats], bookShelf }, 'books')
  return useMemo(() => books.filter(book => inReadingCategory(section, book)), [books, section])
}

/** A reading homepage has its own catalogue requests. No season or video row is mounted behind it. */
export const ReadingHome = ({ section }: { section: ReadingCategory }) => {
  const intl = useIntl()
  const trending = useShelf(section, BookShelf.Trending)
  const recent = useShelf(section, BookShelf.Recent)
  const popular = useShelf(section, BookShelf.Popular)
  const listings = [trending, recent, popular].map(nodes => ({ nodes, final: true }))
  return (
    <div css={style}>
      <HomeTheater listings={listings} tab="BOOKS" readingHome/>
      <ContinueReading section={section}/>
      <MediaSection name="trending" title={intl.formatMessage({ id: 'Trending', defaultMessage: 'Trending' })} mediaNodes={trending} optional/>
      <MediaSection name="recent" title={intl.formatMessage({ id: 'Recently released', defaultMessage: 'Recently released' })} mediaNodes={recent} optional/>
      <MediaSection name="books" title={intl.formatMessage({ id: 'Popular reads', defaultMessage: 'Popular reads' })}
        titleTo={searchPath({ category: section.value })} mediaNodes={popular} optional
        empty={!trending.length && !recent.length ? intl.formatMessage({ id: 'No results found.', defaultMessage: 'No results found.' }) : undefined}/>
    </div>
  )
}

const TheaterStudy = lazy(() => import('./theaters/study'))

const Index = () => {
  const intl = useIntl()
  // Clear the previous recommendations when returning to Home. Opening a preview keeps Home mounted.
  useEffect(forgetKept, [])
  const [matchMediaRoute] = useRoute(getRouterRoutePath(Route.MEDIA))
  const query = useSearch()
  const home = useRef(query)
  if (!matchMediaRoute) home.current = query
  const layout = layoutOf(home.current)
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
  const visible = shown.map(row => ({ nodes: listings[row].nodes, final: FINAL.includes(row) }))

  return (
    <div css={style}>
      {layout && layout !== 'original'
        ? <Suspense fallback={null}>
            <TheaterStudy key={category ?? 'all'} layout={layout} listings={visible} tab={category}/>
          </Suspense>
        : <HomeTheater listings={visible} tab={category}/>}
      {
        site === 'stub'
          ? (
            <div className="category-bar">
              <CategoryTabs value={category} onChange={setCategory} />
            </div>
          )
          : undefined
      }
      {!books && <NewEpisodes category={category} season={showDiscovery
        ? shown.includes('shows') ? [...listings.season.nodes, ...listings.shows.nodes] : listings.season.nodes
        : undefined}/>}
      {shown.includes('season') && <MediaSection name='season' title={intl.formatMessage({ id: 'Current season', defaultMessage: 'Current season' })} titleTo={CURRENT_SEASON_SEARCH} mediaNodes={listings.season.nodes}/>}
      {listsBooks() && (!category || books) && <ContinueReading/>}
      {shown.includes('movies') && <MediaSection name='movies' title={intl.formatMessage({ id: 'Popular movies', defaultMessage: 'Popular movies' })} mediaNodes={listings.movies.nodes} retry={listings.movies.retry}/>}
      {shown.includes('shows') && <MediaSection name='shows' title={intl.formatMessage({ id: 'Popular shows', defaultMessage: 'Popular shows' })} mediaNodes={listings.shows.nodes} retry={listings.shows.retry}/>}
      {/* AniList alone lists books, so a books answer that failed or came back empty is no row at all, and a line alone on the Reads tab */}
      {shown.includes('books') && <MediaSection name='books' title={intl.formatMessage({ id: 'Popular reads', defaultMessage: 'Popular reads' })} mediaNodes={listings.books.nodes} optional empty={books ? intl.formatMessage({ id: 'No results found.', defaultMessage: 'No results found.' }) : undefined}/>}
      {matchMediaRoute && <MediaModal closeTo={layout ? `/?${home.current}` : undefined} mediaNodes={[...listings.season.nodes, ...listings.movies.nodes, ...listings.shows.nodes, ...listings.books.nodes]} />}
    </div>
  )
}

export default Index
