import { css } from '@emotion/react'
import { useSubscription } from 'urql'
import { useState, useMemo, useRef } from 'preact/hooks'
import { useIntl } from 'react-intl'

import { gql } from '../../generated'
import { MediaCategory, MediaSort, type MediaPageInput } from '../../generated/graphql'
import HomeTheater from './theater'
import MediaSection from './media-section'
import NewEpisodes from './new-episodes-row'
import ContinueReading from './continue-reading-row'
import Recommended from './recommended-row'
import { useRoute } from 'wouter'
import { getRouterRoutePath, Route } from '../path'
import MediaModal from './media-modal'
import CategoryTabs, { type HomeTab } from '../../components/category-tabs'
import { orderKeys, settledOrder } from '../../utils/settled-order'
import { BOOK_FORMAT_OPTIONS, searchPath, seasonValue } from '../search/params'
import { mediaSeasonNow } from '../../sources/season'
import { layer } from '../../layers'
import { listsBooks, site, type Site } from '../../site'

const GET_RELEASING_MEDIA_PAGE = gql(`
  subscription GetReleasingMediaPage($input: MediaPageInput!, $shortDescriptionInput: MediaShortDescriptionInput!) {
    mediaPage(input: $input) {
      nodes {
        ...MediaFragment
        score
        type
        categories
        episodeCount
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
`

// The heading links into the search page with this season prefilled, so the row and the page it opens
// describe the same window. Read at module load rather than per render: a tab open across a quarter
// boundary would relabel the link under the user, and the listing itself does not move either.
const now = mediaSeasonNow()
const CURRENT_SEASON = { season: seasonValue(now.season)!, year: now.year }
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
// JustWatch alone fills these, so the banner has no better source to wait for once they answer (`TheaterListing`)
const FINAL: Row[] = ['movies', 'shows']

/** One row's listing, asked only on a site that shows the row. */
const useRow = (input: MediaPageInput, row: Row) => {
  const [{ data }] = useSubscription({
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
  const key = `${input.season ?? ''}:${input.seasonYear ?? ''}:${input.categories?.join(',') ?? ''}`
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
  return useMemo(() => {
    if (!resolved?.length || row !== 'season') return resolved || []
    const ordered = settledOrder(resolved, placed.current)
    placed.current = orderKeys(ordered, placed.current)
    return ordered
  }, [resolved, row])
}

const Index = () => {
  const intl = useIntl()
  const [matchMediaRoute] = useRoute(getRouterRoutePath(Route.MEDIA))
  const [category, setCategory] = useState<HomeTab>(null)
  const books = category === 'BOOKS'
  const nodes = {
    season: useRow({
      // THE SEASON, NAMED. This asked `status: RELEASING` until the search page arrived, and every
      // seasonal source read that as "the season the clock is in" rather than as a status, which is
      // what the row has always meant and what its heading says. Saying so directly frees `status`
      // to be a real filter the store can enforce, and it costs nothing here: with the pair set,
      // AniList, jikan, kitsu and the bundled catalogue each answer the same season they answered
      // for RELEASING, and a season listing keeps the runs that have not aired yet.
      season: CURRENT_SEASON.season,
      seasonYear: CURRENT_SEASON.year,
      sorts: [MediaSort.PopularityDesc],
      ...(category && !books ? { categories: [category] } : {})
    }, 'season'),
    // no sort: JustWatch answers most popular first and carries no popularity of its own to sort by
    movies: useRow(POPULAR_MOVIES, 'movies'),
    shows: useRow(POPULAR_SHOWS, 'shows'),
    books: useRow(POPULAR_BOOKS, 'books'),
  }
  const shown = rows.filter(row => SHOWN[row](category))

  return (
    <div css={style}>
      <HomeTheater listings={shown.map(row => ({ nodes: nodes[row], final: FINAL.includes(row) }))} tab={category}/>
      {
        site === 'stub'
          ? (
            <div className="category-bar">
              <CategoryTabs value={category} onChange={setCategory} />
            </div>
          )
          : undefined
      }
      {shown.includes('season') && <MediaSection name='season' title={intl.formatMessage({ id: 'Current season', defaultMessage: 'Current season' })} titleTo={CURRENT_SEASON_SEARCH} mediaNodes={nodes.season}/>}
      {/*
        the trackers keep anime alone; under the season, which they would push down when the lists answer. AniList's
        picks are anime of every format, so neither the Series nor the Movies tab's
      */}
      {(site === 'anime' || site === 'stub') && !books && <NewEpisodes/>}
      {listsBooks() && (!category || books) && <ContinueReading/>}
      {(site === 'anime' || site === 'stub') && (!category || category === MediaCategory.Anime) && <Recommended/>}
      {shown.includes('movies') && <MediaSection name='movies' title={intl.formatMessage({ id: 'Popular movies', defaultMessage: 'Popular movies' })} mediaNodes={nodes.movies}/>}
      {shown.includes('shows') && <MediaSection name='shows' title={intl.formatMessage({ id: 'Popular shows', defaultMessage: 'Popular shows' })} mediaNodes={nodes.shows}/>}
      {/* AniList alone lists books, so a books answer that failed or came back empty is no row at all, and a line alone on the Reads tab */}
      {shown.includes('books') && <MediaSection name='books' title={intl.formatMessage({ id: 'Popular reads', defaultMessage: 'Popular reads' })} mediaNodes={nodes.books} optional empty={books ? intl.formatMessage({ id: 'No results found.', defaultMessage: 'No results found.' }) : undefined}/>}
      {matchMediaRoute && <MediaModal mediaNodes={[...nodes.season, ...nodes.movies, ...nodes.shows, ...nodes.books]} />}
    </div>
  )
}

export default Index
