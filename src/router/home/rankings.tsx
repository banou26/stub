import type { GetReleasingMediaPageSubscription } from '../../generated/graphql'
import type { HomeTab } from '../../components/category-tabs'

import { css } from '@emotion/react'
import { useEffect, useMemo, useRef, useState } from 'preact/hooks'
import { useIntl } from 'react-intl'
import { useSubscription } from 'urql'

import { AnimeShelf, GetReleasingMediaPageDocument, MediaCategory } from '../../generated/graphql'
import { site, siteAsks } from '../../site'
import { readDisabledSources, watchDisabledSources } from '../../sources/disabled-sources'
import { useCatalogueFilter } from '../../utils/adult-titles'
import { handleUrisOf } from '../../utils/uri'
import { useSetting } from '../../utils/use-setting'
import { genreLabel, searchPath, SITE_GENRES } from '../search/params'
import MediaSection from './media-section'
import RankedSection from './ranked-section'

type Cards = GetReleasingMediaPageSubscription['mediaPage']['nodes']
type Shown = readonly Pick<Cards[number], 'uri'>[]

const selectStyle = css`
  max-width: 100%;
  min-height: 4.4rem;
  border-radius: .8rem;
  border: 1px solid var(--stub-edge, #ffffff40);
  background: var(--stub-control, #232326);
  color: var(--stub-text, #fff);
  padding-inline: 1.2rem;
  cursor: pointer;
  font: inherit;
  font-size: 1.5rem;
  font-weight: 600;
  &:hover { border-color: var(--stub-edge, #ffffff90); }
  &:focus-visible { outline: 2px solid var(--stub-text, #fff); outline-offset: 3px; }
`

const useRanking = (active: boolean, animeShelf: AnimeShelf, genre?: string) => {
  const [result, retry] = useSubscription({
    query: GetReleasingMediaPageDocument,
    pause: !active,
    variables: {
      input: { animeShelf, categories: [MediaCategory.Anime], genres: genre ? [genre] : undefined },
      shortDescriptionInput: { count: 1 },
    },
  })
  // urql keeps the previous result until the newly selected genre answers.
  const input = result.operation?.variables.input
  const cards = active && input?.animeShelf === animeShelf && input.genres?.[0] === genre ? result.data?.mediaPage?.nodes : undefined
  return { cards, retry: () => retry({ requestPolicy: 'network-only' }) }
}

// An address grows as sources arrive. Sharing any catalogue ID identifies a repeat.
const distinct = (shown: Shown, rows: (Cards | undefined)[], visible: (card: Cards[number]) => boolean) => {
  const seen = new Set(shown.flatMap(item => handleUrisOf(item.uri)))
  return rows.map(row => {
    const cards: Cards = []
    for (const item of row ?? []) {
      if (!visible(item) || !item.titles?.[0]?.title || (!item.covers.length && !item.banners?.length)) continue
      const ids = handleUrisOf(item.uri)
      const duplicate = ids.some(id => seen.has(id))
      for (const id of ids) seen.add(id)
      if (!duplicate) cards.push(item)
      if (cards.length === 20) break
    }
    return cards
  })
}

/** Wait for the existing shelves to approach the viewport before spending a catalogue request. */
export const useHomeRankings = ({ category, shown }: { category: HomeTab, shown: Shown }) => {
  const disabled = useSetting(readDisabledSources, watchDisabledSources)
  const eligible = siteAsks('anilist') && !disabled.includes('anilist') && (!category || category === MediaCategory.Anime)
  const [near, setNear] = useState(false)
  const anchor = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!eligible || near || !anchor.current) return
    if (typeof IntersectionObserver === 'undefined') { setNear(true); return }
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) setNear(true)
    }, { rootMargin: '480px 0px' })
    observer.observe(anchor.current)
    return () => observer.disconnect()
  }, [eligible, near])
  const active = eligible && near
  const intl = useIntl()
  const [genre, select] = useState('Action')
  const trending = useRanking(active, AnimeShelf.Trending)
  const popular = useRanking(active, AnimeShelf.Popular)
  const byGenre = useRanking(active, AnimeShelf.Popular, genre)
  const visible = useCatalogueFilter()
  const cards = useMemo(() => distinct(shown, [trending.cards, popular.cards, byGenre.cards], visible),
    [shown, trending.cards, popular.cards, byGenre.cards, visible])
  if (!active) return { cards: [], shelves: eligible ? <div ref={anchor} aria-hidden="true" data-rankings-start/> : null }
  const [now = [], top = [], matching = []] = cards
  const shelves = (
    <>
      <RankedSection name="trending-anime" landscape optional mediaNodes={now} feature={site === 'anime' ? 'trending' : undefined}
        title={intl.formatMessage({ id: 'Trending anime', defaultMessage: 'Trending anime' })}/>
      <MediaSection name="popular-anime" optional mediaNodes={top}
        title={intl.formatMessage({ id: 'Most popular anime of all time', defaultMessage: 'Most popular anime of all time' })}/>
      <MediaSection name="anime-genre" mediaNodes={matching} retry={byGenre.retry}
        empty={byGenre.cards?.length ? intl.formatMessage({ id: 'Try another genre', defaultMessage: 'Try another genre' }) : undefined}
        title={intl.formatMessage({ id: 'Anime by genre', defaultMessage: 'Anime by genre' })}
        titleTo={searchPath({ category: MediaCategory.Anime, genres: [genre] })}
        controls={(
          <select css={selectStyle} value={genre} aria-label={intl.formatMessage({ id: 'Genres', defaultMessage: 'Genres' })}
            onChange={event => select(event.currentTarget.value)}>
            {SITE_GENRES.anime.map(value => <option key={value} value={value}>{genreLabel(value)}</option>)}
          </select>
        )}/>
    </>
  )
  return { cards: cards.flat(), shelves }
}
