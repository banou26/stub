import type { SearchCardFragment } from '../../generated/graphql'
import type { FilterChoice, SearchFilters } from './params'

import { css, keyframes } from '@emotion/react'
import { useIntl } from 'react-intl'
import { useSubscription } from 'urql'
import { useLocation, useSearch } from 'wouter'
import { useEffect, useMemo, useRef, useState } from 'preact/hooks'
import { LoaderCircle, Search as SearchIcon } from 'lucide-react'

import { gql } from '../../generated'
import { getRoutePath, Route } from '../path'
import {
  BOOK_FORMAT_OPTIONS, CATEGORY_OPTIONS, EMPTY_SEARCH_FILTERS, SEASON_OPTIONS, SITE_GENRES,
  YEAR_MIN, choiceLabel, formatOptions, genreLabel, hasSearchFilters, inReadingCategory, namesAQuery, parseSearchFilters, pickFormats, readingCategory, readsBooks, sceneOf,
  searchHeading, searchInput, searchPath, statusOptions, yearMax,
} from './params'
import { SAUCENAO_ORIGIN } from '../../scene/saucenao'
import { useCatalogueFilter } from '../../utils/adult-titles'
import { sceneMatchUri } from '../../scene/search'
import { SceneItem, sceneErrorDescriptor, useScene } from './scene'
import { PictureButton, usePictureInput, usePictureSearch } from './picture'
import { kindLabel } from '../../components/kind-tag'
import MediaTitle from '../../components/media-title'
import MediaCard from '../../components/media-card'
import MediaRow from '../../components/media-row'
import Placeholder from '../../components/placeholder'
import DisplayModeToggle from '../../components/display-mode-toggle'
import FilterSelect, { chipsStyle, FilterChip, FilterField } from '../../components/filter-select'
import { readDisplayMode, writeDisplayMode, type DisplayMode } from './display'
import { offersCalendar, site } from '../../site'
import { DiscoveryTabs } from '../home/discovery-tabs'
import { DiscoverySwitch } from '../home/discovery-switch'
import Recommended from '../home/recommended-row'
import { genreKey } from '../../sources/justwatch/genres'

const LIVE_ACTION_SITE = site === 'movie' || site === 'series'
// the site's own, read once as LIVE_ACTION_SITE is
const FORMATS = formatOptions()

/** What each of the page's three layouts draws of a media, for a text search and a scene search (./scene.tsx) alike. */
export const SEARCH_CARD_FRAGMENT = gql(`
  fragment SearchCard on Media {
    ...MediaFragment
    score
    episodeCount
    titles {
      language
      title
      score
    }
    shortDescriptions(input: $shortDescriptionInput) {
      language
      shortDescription
    }
    covers {
      language
      url
      color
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
    genres
    tags
    isAdult
    averageScore
    status
    type
    categories
    countryOfOrigin
    season
    seasonYear
    startDate
    nextAiringEpisode {
      episodeNumber
      airingAt
    }
  }
`)

const SEARCH_MEDIA_PAGE = gql(`
  subscription SearchMediaPage($input: MediaPageInput!, $shortDescriptionInput: MediaShortDescriptionInput!) {
    mediaPage(input: $input) {
      settled
      searchUnavailable
      nodes {
        ...SearchCard
      }
    }
  }
`)

const spin = keyframes`
  to { transform: rotate(360deg); }
`

const style = css`
  padding: calc(var(--stub-header-height) + 3rem) 3rem 4rem;
  min-height: 100vh;

  [data-for-you] {
    .status { padding-block: 1rem; }
    [data-setting] { margin-bottom: 2rem; }
  }

  .heading-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1.6rem;
    margin-bottom: 2rem;
  }

  .heading-group {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.4rem 1.2rem;
    min-width: 0;
  }

  .heading {
    margin: 0;
    font-size: 2.4rem;
    font-weight: 600;
    color: var(--stub-text, rgba(255, 255, 255, 0.85));
  }

  .searching {
    display: inline-flex;
    align-items: center;
    gap: 0.6rem;
    font-size: 1.4rem;
    font-weight: 500;
    color: var(--stub-muted, rgba(255, 255, 255, 0.65));
    white-space: nowrap;

    & > svg {
      flex-shrink: 0;
      animation: ${spin} 1s linear infinite;
    }

    @media (prefers-reduced-motion: reduce) {
      & > svg { animation: none; }
    }
  }

  /* one track per control, wrapping to as many rows as the viewport needs */
  .filters {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(20rem, 1fr));
    gap: 1.4rem 1.6rem;
    margin-bottom: 1.6rem;
  }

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
    transition: border-color 0.15s;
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

  .text-field .picture {
    display: flex;
    padding: 0.4rem;
    border: none;
    border-radius: 0.4rem;
    background: transparent;
    color: inherit;
    cursor: pointer;
  }

  .text-field .picture:hover { color: var(--stub-text, #fff); }

  .credit {
    margin: -1.2rem 0 2rem;
    font-size: 1.3rem;
    color: var(--stub-muted, rgba(255, 255, 255, 0.5));
  }

  .credit a { color: var(--stub-text, rgba(255, 255, 255, 0.75)); }

  .scene {
    display: flex;
    flex-direction: column;
    gap: 0.8rem;
    min-width: 0;
  }

  .moments {
    display: flex;
    flex-wrap: wrap;
    gap: 0.6rem;
  }

  .moment {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0.4rem 1rem;
    border-radius: 2rem;
    background: var(--stub-hover, rgba(255, 255, 255, 0.08));
    color: var(--stub-text, rgba(255, 255, 255, 0.85));
    font-size: 1.3rem;
  }

  a.moment:hover { background: var(--stub-hover, rgba(255, 255, 255, 0.16)); color: var(--stub-text, #fff); }

  /* the filters' own row, not the genre pills a card or row draws below it */
  & > .chips {
    margin-bottom: 2.5rem;
    min-height: 3rem;
  }

  .chip-clear {
    padding: 0.4rem 1.1rem;
    border-radius: 2rem;
    border: 1px solid transparent;
    background: transparent;
    color: var(--stub-muted, rgba(255, 255, 255, 0.5));
    font-size: 1.4rem;
    font-family: inherit;
    cursor: pointer;
  }

  .chip-clear:hover { color: var(--stub-text, #fff); }

  .grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(25rem, 1fr));
    gap: 2rem;
    justify-items: center;
  }

  /* 42rem is the narrowest a card stays readable at: below it the description loses its last line
     before the cover gives up any width. */
  .cards {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(42rem, 1fr));
    gap: 1.6rem;
  }

  .rows {
    display: flex;
    flex-direction: column;
    gap: 0.8rem;
  }

  /* each layout's own item size, while the search is out */
  .grid > .pending { width: 25rem; height: 35rem; border-radius: 1rem; }
  .cards > .pending { height: 23rem; border-radius: 0.8rem; }
  .rows > .pending { height: 9rem; border-radius: 0.6rem; }

  .scene-results:not(:empty) + .scene-empty { display: none; }
  .status, .scene-empty {
    font-size: 1.8rem;
    color: var(--stub-muted, rgba(255, 255, 255, 0.5));
    button, a {
      cursor: pointer; color: var(--stub-text, #fff); background: none; border: 0; font: inherit;
      text-decoration: underline; text-underline-offset: 0.25em;
    }
  }

  @media (max-width: 768px) {
    padding: calc(var(--stub-header-height) + 1rem) 1.5rem 3rem;

    .heading {
      font-size: 2rem;
    }

    .filters {
      grid-template-columns: repeat(auto-fit, minmax(14rem, 1fr));
    }

    .grid {
      grid-template-columns: repeat(auto-fill, minmax(14rem, 1fr));
      gap: 1.2rem;
    }

    .cards {
      grid-template-columns: 1fr;
      gap: 1.2rem;
    }

    .grid > .pending { width: 100%; height: auto; aspect-ratio: 5 / 7; }
    .cards > .pending { height: 17rem; }
  }
`

// Newest first, built once: the list is ~115 entries and rebuilding it per render would rebuild it on
// every keystroke in the picker's own filter box.
const YEAR_OPTIONS = (() => {
  const options: { value: string, label: string }[] = []
  for (let year = yearMax(); year >= YEAR_MIN; year--) options.push({ value: String(year), label: String(year) })
  return options
})()

/** The search page. `covered` while a preview is drawn over it: it then takes no pasted or dropped picture, the header's bar does. */
const Search = ({ covered = false }: { covered?: boolean }) => {
  const intl = useIntl()
  const search = useSearch()
  const [, navigate] = useLocation()
  const filters = useMemo(() => parseSearchFilters(search), [search])
  const reading = readingCategory(filters.category)
  const books = Boolean(reading) || readsBooks(filters.formats)
  const statuses = statusOptions(reading?.formats ?? filters.formats)
  const liveAction = site === 'movie' || site === 'series'
  const scene = sceneOf(search)
  const { answer: sceneAnswer, retry: retryScene } = useScene(scene)
  const retryButton = useRef<HTMLButtonElement>(null)
  const retryFocus = useRef<string | undefined>(undefined)
  useEffect(() => {
    if (!sceneAnswer && retryFocus.current === scene) return
    if (scene && retryFocus.current === scene && document.activeElement === document.body) retryButton.current?.focus({ preventScroll: true })
    retryFocus.current = undefined
  }, [scene, sceneAnswer])
  const tabs = offersCalendar() && !scene
  const personal = tabs && new URLSearchParams(search).get('view') === 'for-you'
  const choose = (value: boolean) => {
    if (personal === value) return
    // Keep the viewer's original query and filters for Browse and for Back from a preview.
    const params = new URLSearchParams(search)
    if (value) params.set('view', 'for-you')
    else params.delete('view')
    navigate(getRoutePath(Route.SEARCH) + (params.size ? `?${params}` : ''), { replace: true })
  }
  const asked = !personal && !scene && namesAQuery(filters)
  const sceneEngines = sceneAnswer?.engines ?? (liveAction ? ['saucenao'] : ['trace.moe'])

  const { searchPicture, unreadable } = usePictureSearch()
  usePictureInput(searchPicture, !covered)

  // The url is the state, so a control writes to it and re-renders from it. `replace` keeps the back
  // button pointing at wherever the user came from rather than at every intermediate filter set.
  const setFilters = (next: Partial<SearchFilters>) => navigate(searchPath({ ...filters, ...next }), { replace: true })

  // The url writes the field back only when it changed from somewhere else (the header's box, a chip,
  // a link, Back), and never while the field has focus, so a keystroke is not overwritten mid-word.
  const [term, setTerm] = useState(filters.query)
  const termRef = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (document.activeElement === termRef.current) return
    setTerm(current => current.trim() === filters.query ? current : filters.query)
  }, [filters.query])

  // The url follows every keystroke, the fetch only the query that has held for 350 ms, so a half-typed
  // word never starts a subscription. A link, a reload or Back fetches at once; arriving from the
  // header's first keystroke (its box still focused) does not fetch that one letter.
  const [fetchedQuery, setFetchedQuery] = useState(() => document.activeElement?.matches('header input') ? '' : filters.query)
  useEffect(() => {
    const timer = setTimeout(() => setFetchedQuery(filters.query), 350)
    return () => clearTimeout(timer)
  }, [filters.query])
  const pending = fetchedQuery !== filters.query

  // A title replaces Trending immediately in the URL. Keep the whole prior request
  // until it settles, or that first keystroke also starts a popularity browse.
  const fetched = useRef(EMPTY_SEARCH_FILTERS)
  if (!pending) fetched.current = filters
  // A Webtoons browse and a Manga format search can share a subscription. Changing only the
  // local split must not hide its answer while waiting for data that will never change.
  const variables = searchInput(fetched.current)
  const input = useMemo(() => variables, [JSON.stringify(variables)])
  const [{ data }, retrySearch] = useSubscription({
    query: SEARCH_MEDIA_PAGE,
    variables: { input, shortDescriptionInput: { count: 1 } },
    pause: personal || Boolean(scene) || !namesAQuery(fetched.current),
  })

  // Read from storage once rather than kept in the url: see ./display.ts for why a layout is not part
  // of what was searched for.
  const [displayMode, setDisplayMode] = useState<DisplayMode>(readDisplayMode)
  const pickDisplayMode = (mode: DisplayMode) => {
    setDisplayMode(mode)
    writeDisplayMode(mode)
  }

  const [graceElapsed, setGraceElapsed] = useState(false)
  useEffect(() => {
    setGraceElapsed(false)
    const timer = setTimeout(() => setGraceElapsed(true), 5_000)
    return () => clearTimeout(timer)
  }, [search, input])

  // Only the rows this filter set actually asked for.
  //
  // urql preserves the previous result across a change of variables, deliberately, and a paused
  // subscription keeps its last one too, so the page can hold the cards of the filters the reader just
  // left under a heading and a chip row describing different ones.
  //
  // MEASURED, because it was first reported as lasting tens of seconds and does not: instrumenting the
  // render showed the old page surviving exactly THREE renders after a season pick, holding its 215
  // nodes while the url already read WINTER, before urql emits the new subscription's first result.
  // So this is a brief flash of the wrong season, not a stuck page. It is guarded because the guard is
  // free, and NOT covered by scripts/check-search-filters.mjs, which cannot sample a window that
  // short: a check there passed identically with the guard deleted, which makes it decoration.
  //
  // `result.operation` is NOT the test it looks like. It becomes the new operation the moment the
  // subscription restarts, while `data` is still the old page, so comparing it passes in exactly the
  // window the cards are stale. What identifies the data is the input that was current when `data`
  // last CHANGED, which is what these refs hold. `input` is memoized on the fetched filters, so
  // identity is the comparison, and `pending` covers the window where the url is already ahead of it.
  const shownData = useRef(data)
  const shownInput = useRef(input)
  if (data !== shownData.current) {
    shownData.current = data
    shownInput.current = input
  }
  const currentPage = asked && !pending && shownInput.current === input ? data?.mediaPage : undefined
  const visible = useCatalogueFilter()
  const nodes = useMemo(() => (currentPage?.nodes ?? []).filter(row => visible(row) && (!reading || inReadingCategory(reading, row))),
    [currentPage, reading, visible])
  const pageSettled = currentPage?.settled
  const searching = !unreadable && (scene
    ? !sceneAnswer
    : asked && (pending || !currentPage || pageSettled === false || (pageSettled == null && !nodes.length && !graceElapsed)))
  const emptySettled = asked && !pending && !nodes.length && (pageSettled === true || (pageSettled == null && graceElapsed))

  /**
   * The two label vocabularies the picker offers, and which url key each one writes to.
   *
   * Genres are the site's own list, those its sources list by (./params.ts `SITE_GENRES`), and inside a season the
   * ones its results carry too: MyAnimeList's season page gives its titles their themes and demographics as genres, so
   * there "Suspense" lists titles, where outside a season no source lists by it. Tags are a pure facet: there are
   * hundreds, they change, and the honest offer is the ones the current results carry. Both keep whatever the url
   * already names, so a picked label never vanishes from its own picker or changes key while the page reloads under it.
   */
  const seasonal = Boolean(filters.season && filters.year)
  const { genreOptions, tagOptions, genreKeys } = useMemo(() => {
    const genres = new Map<string, string>(SITE_GENRES[site].map(genre => [genreKey(genre), genre]))
    const tags = new Map<string, string>()
    for (const genre of filters.genres) genres.set(genreKey(genre), genre)
    for (const tag of filters.tags) tags.set(genreKey(tag), tag)
    const offer = (labels: Map<string, string>, label: string) => {
      const key = genreKey(label)
      if (!genres.has(key) && !tags.has(key)) labels.set(key, label)
    }
    if (seasonal) for (const node of nodes) for (const genre of node.genres ?? []) offer(genres, genre)
    for (const node of nodes) for (const tag of node.tags ?? []) offer(tags, tag)
    const byLabel = (a: { label: string }, b: { label: string }) => a.label.localeCompare(b.label, intl.locale)
    return {
      genreKeys: new Set(genres.keys()),
      genreOptions: [...genres.values()].map(genre => ({ value: genre, label: genreLabel(genre) })).sort(byLabel),
      tagOptions: [...tags.values()].map(tag => ({ value: tag, label: tag })).sort(byLabel),
    }
  }, [nodes, filters.genres, filters.tags, seasonal])

  const labels = [...filters.genres, ...filters.tags]
  const isGenre = (label: string) => genreKeys.has(genreKey(label))
  const setLabels = (next: string[]) => setFilters({
    genres: next.filter(isGenre),
    tags: next.filter(label => !isGenre(label)),
  })

  // The container and the item, together: they have to agree, and a mode is told apart in the DOM by
  // its container's class, which is what scripts/check-display-modes.mjs asserts against.
  //
  // The items have no key, so each is kept by its place in the list, as a home row's cells are: a merge
  // gives a title a new `_id`, and a card keyed by it would be drawn again without the poster it held.
  const layout = {
    grid: {
      className: 'grid',
      item: (node: SearchCardFragment) =>
        <MediaTitle media={node} to={getRoutePath(Route.MEDIA, { uri: node.uri, name: node.titles?.at(0)?.title })} ellipsis={false} kind={kindLabel(node)}/>,
    },
    card: {
      className: 'cards',
      item: (node: SearchCardFragment) =>
        <MediaCard media={node} to={getRoutePath(Route.MEDIA, { uri: node.uri, name: node.titles?.at(0)?.title })}/>,
    },
    list: {
      className: 'rows',
      item: (node: SearchCardFragment) =>
        <MediaRow media={node} to={getRoutePath(Route.MEDIA, { uri: node.uri, name: node.titles?.at(0)?.title })}/>,
    },
  }[displayMode]
  const pendingItems = <div className={layout.className}>{Array.from({ length: 12 }, (_, index) => <Placeholder key={index} className="pending"/>)}</div>

  const chips: { key: string, label: string, clear: Partial<SearchFilters> }[] = [
    ...filters.trending ? [{ key: 'trending', label: intl.formatMessage({ id: 'Trending', defaultMessage: 'Trending' }), clear: { trending: false } }] : [],
    ...filters.year ? [{ key: 'year', label: String(filters.year), clear: { year: null } }] : [],
    ...filters.season ? [{ key: 'season', label: choiceLabel(SEASON_OPTIONS, filters.season)!, clear: { season: null } }] : [],
    ...filters.status ? [{ key: 'status', label: choiceLabel(statuses, filters.status)!, clear: { status: null } }] : [],
    ...filters.category ? [{ key: 'category', label: choiceLabel(CATEGORY_OPTIONS, filters.category)!, clear: { category: null } }] : [],
    ...filters.formats.map(format => ({
      key: `format:${format}`,
      label: choiceLabel(FORMATS, format)!,
      clear: { formats: filters.formats.filter(entry => entry !== format) },
    })),
    ...filters.genres.map(genre => ({ key: `genre:${genre}`, label: genreLabel(genre), clear: { genres: filters.genres.filter(entry => entry !== genre) } })),
    ...filters.tags.map(tag => ({ key: `tag:${tag}`, label: tag, clear: { tags: filters.tags.filter(entry => entry !== tag) } })),
  ]
  const choices = <T extends string>(options: readonly FilterChoice<T>[]) =>
    options.map(({ value, label }) => ({ value, label: intl.formatMessage(label) }))
  const nothing = intl.formatMessage({ id: 'No results found.', defaultMessage: 'No results found.' })
  const noResults = <div className="status">
    {nothing}
    {filters.trending && !scene && <>{' '}<button type="button" onClick={() => retrySearch({ requestPolicy: 'network-only' })}>
      {intl.formatMessage({ id: 'Retry', defaultMessage: 'Retry' })}
    </button></>}
  </div>

  return (
    <div css={style}>
      <div className="heading-row">
        <div className="heading-group">
          <h1 className="heading">{scene ? intl.formatMessage({ id: 'Scene search', defaultMessage: 'Scene search' }) : personal ? intl.formatMessage({ id: 'Search', defaultMessage: 'Search' }) : searchHeading(filters)}</h1>
          {searching && (
            <span className="searching" role="status" aria-live="polite">
              <LoaderCircle size={16} aria-hidden="true"/>
              {intl.formatMessage({ id: 'Searching...', defaultMessage: 'Searching...' })}
            </span>
          )}
        </div>
        {!personal && <DisplayModeToggle mode={displayMode} onChange={pickDisplayMode}/>}
      </div>
      {
        scene
          ? (
            <div className="credit">
              {sceneEngines.includes('trace.moe') && sceneEngines.includes('saucenao')
                ? intl.formatMessage(
                    {
                      id: 'Scenes found by <trace>trace.moe</trace> and <saucenao>SauceNAO</saucenao>',
                      defaultMessage: 'Scenes found by <trace>trace.moe</trace> and <saucenao>SauceNAO</saucenao>',
                    },
                    {
                      trace: chunks => <a href="https://trace.moe" target="_blank" rel="noreferrer noopener">{chunks}</a>,
                      saucenao: chunks => <a href={SAUCENAO_ORIGIN} target="_blank" rel="noreferrer noopener">{chunks}</a>,
                    },
                  )
                : sceneEngines[0] === 'saucenao'
                  ? intl.formatMessage(
                      { id: 'Scenes found by <link>SauceNAO</link>', defaultMessage: 'Scenes found by <link>SauceNAO</link>' },
                      { link: chunks => <a href={SAUCENAO_ORIGIN} target="_blank" rel="noreferrer noopener">{chunks}</a> },
                    )
                  : intl.formatMessage(
                      { id: 'Scenes found by <link>trace.moe</link>', defaultMessage: 'Scenes found by <link>trace.moe</link>' },
                      { link: chunks => <a href="https://trace.moe" target="_blank" rel="noreferrer noopener">{chunks}</a> },
                    )}
            </div>
          )
          : undefined
      }

      {tabs && <DiscoveryTabs personal={personal} choose={choose}/>}
      <div className="filters">
        <FilterField label={intl.formatMessage({ id: 'Search', defaultMessage: 'Search' })}>
          <div className="text-field">
            <SearchIcon size={17}/>
            <input
              ref={termRef}
              type="text"
              value={term}
              placeholder={intl.formatMessage({ id: 'Any title', defaultMessage: 'Any title' })}
              aria-label={intl.formatMessage({ id: 'Search by title', defaultMessage: 'Search by title' })}
              onInput={event => {
                const value = event.currentTarget.value
                setTerm(value)
                setFilters({ query: value })
              }}
            />
            <PictureButton onPicture={searchPicture} size={17}/>
          </div>
        </FilterField>
        {!personal && <>
          <FilterSelect
            label={LIVE_ACTION_SITE ? intl.formatMessage({ id: 'Genres', defaultMessage: 'Genres' }) : intl.formatMessage({ id: 'Genres & Tags', defaultMessage: 'Genres & Tags' })}
            options={[...genreOptions, ...tagOptions]}
            selected={labels}
            onChange={setLabels}
            multiple
            searchable={
              LIVE_ACTION_SITE
                ? intl.formatMessage({ id: 'Filter genres', defaultMessage: 'Filter genres' })
                : intl.formatMessage({ id: 'Filter genres & tags', defaultMessage: 'Filter genres & tags' })
            }
            allowCustom={!LIVE_ACTION_SITE}
          />
          <FilterSelect
            label={intl.formatMessage({ id: 'Year', defaultMessage: 'Year' })}
            options={YEAR_OPTIONS}
            selected={filters.year ? [String(filters.year)] : []}
            onChange={picked => setFilters({ year: picked.length ? Number(picked[0]) : null })}
            searchable={intl.formatMessage({ id: 'Filter year', defaultMessage: 'Filter year' })}
          />
          {LIVE_ACTION_SITE ? undefined : (
            <>
              {books ? undefined : (
                <FilterSelect
                  label={intl.formatMessage({ id: 'Season#broadcast season', defaultMessage: 'Season', description: 'broadcast season' })}
                  options={choices(SEASON_OPTIONS)}
                  selected={filters.season ? [filters.season] : []}
                  onChange={picked => setFilters({ season: (picked[0] as SearchFilters['season']) ?? null })}
                />
              )}
              {reading?.value !== 'WEBTOONS' && (
                <FilterSelect
                  label={intl.formatMessage({ id: 'Format', defaultMessage: 'Format' })}
                  options={choices(reading ? BOOK_FORMAT_OPTIONS : FORMATS)}
                  selected={filters.formats}
                  onChange={picked => {
                    const formats = pickFormats(filters.formats, picked as SearchFilters['formats'])
                    setFilters({ formats, ...readsBooks(formats) ? { season: null } : {} })
                  }}
                  multiple
                />
              )}
              <FilterSelect
                label={books ? intl.formatMessage({ id: 'Status', defaultMessage: 'Status' }) : intl.formatMessage({ id: 'Airing Status', defaultMessage: 'Airing Status' })}
                options={choices(statuses)}
                selected={filters.status ? [filters.status] : []}
                onChange={picked => setFilters({ status: (picked[0] as SearchFilters['status']) ?? null })}
              />
            </>
          )}
          {site === 'stub' ? (
            <FilterSelect
              label={intl.formatMessage({ id: 'Category', defaultMessage: 'Category' })}
              options={choices(CATEGORY_OPTIONS)}
              selected={filters.category ? [filters.category] : []}
              onChange={picked => {
                const category = (picked[0] as SearchFilters['category']) ?? null
                const toBooks = readingCategory(category)
                const clearFormats = category && (category === 'WEBTOONS' || Boolean(toBooks) !== books)
                setFilters({ category, ...toBooks ? { season: null } : {}, ...clearFormats ? { formats: [] } : {} })
              }}
            />
          ) : undefined}
        </>}
      </div>

      {!personal && <div className="chips" css={chipsStyle}>
        {chips.map(chip => <FilterChip key={chip.key} label={chip.label} onRemove={() => setFilters(chip.clear)}/>)}
        {chips.length > 1 && (
          <button
            type="button"
            className="chip-clear"
            onClick={() => setFilters({ ...EMPTY_SEARCH_FILTERS, query: filters.query })}
          >
            {intl.formatMessage({ id: 'Clear filters', defaultMessage: 'Clear filters' })}
          </button>
        )}
      </div>}

      {
        personal ? (
          <section data-for-you>
            <DiscoverySwitch/>
            <Recommended/>
          </section>
        ) : unreadable
          ? <div className="status">{intl.formatMessage({ id: 'This picture could not be read.', defaultMessage: 'This picture could not be read.' })}</div>
          : scene
            ? !sceneAnswer
              ? pendingItems
              : 'error' in sceneAnswer
                ? (
                  <div className="status" role="status">
                    {intl.formatMessage(sceneErrorDescriptor(sceneAnswer.error, sceneAnswer.engines))}
                    {(sceneAnswer.error === 'busy' || sceneAnswer.error === 'failed') && (
                      <>{' '}<button type="button" ref={retryButton} onClick={event => {
                        if (event.detail === 0) retryFocus.current = scene
                        retryScene()
                      }}>{intl.formatMessage({ id: 'Retry', defaultMessage: 'Retry' })}</button></>
                    )}
                  </div>
                )
                : sceneAnswer.matches.length
                  ? <>
                    <div className={`scene-results ${layout.className}`}>
                      {sceneAnswer.matches.map(match => <SceneItem key={sceneMatchUri(match)} match={match} item={layout.item} visible={visible}/>)}
                    </div>
                    <div className="scene-empty" role="status">{nothing}</div>
                  </>
                  : noResults
            : nodes.length
              ? (
                <div className={layout.className}>
                  {nodes.map(layout.item)}
                  {pageSettled === false ? Array.from({ length: 3 }, (_, index) => <Placeholder key={`more-${index}`} className="pending"/>) : undefined}
                </div>
              )
              : asked
                ? emptySettled
                  ? noResults
                  : pendingItems
                : (
                  <div className="status">
                    {
                      hasSearchFilters(filters)
                        ? intl.formatMessage({ id: 'Add a title or another filter.', defaultMessage: 'Add a title or another filter.' })
                        : intl.formatMessage({ id: 'Search by title, or pick a filter.', defaultMessage: 'Search by title, or pick a filter.' })
                    }
                  </div>
                )
      }
    </div>
  )
}

export default Search
