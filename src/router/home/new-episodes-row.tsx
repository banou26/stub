import type { ComponentChildren } from 'preact'
import type { CSSProperties } from 'react'
import type { SeasonWork } from '../calendar/model'
import type { HomeTab } from '../../components/category-tabs'
import type { Kinded } from '../../components/kind-tag'
import type { RowCard, RowCellProps } from './card-row'

import { css } from '@emotion/react'
import { useContext, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { useIntl } from 'react-intl'
import { Link } from 'wouter'

import { readAutoPause, watchAutoPause } from '../../tracking/auto-pause-setting'
import { useSetting } from '../../utils/use-setting'
import { usePositions } from '../../utils/watch-positions'
import { useWatchCards } from '../../utils/watch-cards'
import { CARD_COVER } from '../../components/media-title'
import { useCoverUrl } from '../../utils/use-cover-url'
import { malLargeImage } from '../../sources/mal-image'
import { PosterCaption, PosterLabel, posterStyle } from '../../components/poster'
import { WatchProgress } from '../../components/watch-progress'
import { continueWatching, listedIn } from './continue-watching'
import { followsSeries } from './episode-alerts'
import { EpisodeHeading, EpisodeOffer } from './episode-notifications'
import { getRoutePath, Route } from '../path'
import { kindOf } from '../../components/kind-tag'
import { HomeMediaCard } from './media-section'
import RowTitle from './row-title'
import CardRow from './card-row'
import { DiscoveryPosters } from './discovery-posters'
import { DiscoveryRow } from './discovery-row'
import { useListedStore } from './listed-store'
import { useSequels } from './use-sequels'
import { MOST } from './new-episodes'

/** A home row of cards of the viewer's lists: its heading over its cards, at the gutter of home's other rows. */
export const rowStyle = css`
  display: flex;
  flex-direction: column;
  --card-gutter: 100px;

  @media (max-width: 768px) {
    --card-gutter: 1.5rem;
  }
`

/**
 * Every new episode of the shows the viewer is watching, newest first (./new-episodes.ts), each with what stub's merged
 * data said of its work, the asks of that data that fill them in, to render beside whatever draws them, and whether the
 * viewer's lists or those asks are still being read.
 */
export const useNewEpisodes = (category: HomeTab = null) => {
  const includeOlder = useSetting(readAutoPause, watchAutoPause)
  const { rows, stored, asks, reading, listsReady, now, lists, error } = useListedStore(false, undefined, includeOlder)
  const cards = useWatchCards()
  const points = usePositions()
  return {
    episodes: continueWatching(rows, stored, cards, points, new Date(now), category, listsReady, includeOlder),
    asks,
    reading,
    schedule: { rows, stored, reading, now, lists: error ? undefined : lists },
  }
}

type NewEpisode = ReturnType<typeof useNewEpisodes>['episodes'][number]

const portraits = (work: NewEpisode['work'], stored?: NewEpisode['stored']) => {
  const urls = work.covers?.length ? work.covers : work.summary.cover ? [work.summary.cover] : []
  const covers = urls.flatMap(url => {
    const large = malLargeImage(url)
    return large === url ? [{ url }] : [{ url: large }, { url }]
  })
  return [...covers, ...(stored?.covers ?? [])]
}

/** A linked poster on the full list or the Continue reading shelf. */
export const ListedCard = ({ work, stored, style, children, episodeUri, share }: {
  work: NewEpisode['work'], stored?: Kinded, style?: CSSProperties, children: ComponentChildren, episodeUri?: string, share?: number
}) => {
  const covers = portraits(work)
  // Keep the full list lazy. Check alternatives only when the browser has tried the first image.
  const [seen, setSeen] = useState(false)
  const cover = useCoverUrl(seen && covers.length > 1 ? covers : undefined, { _id: work._id, uri: work.uri }, CARD_COVER) ?? covers[0]?.url
  return (
    <Link to={episodeUri ? getRoutePath(Route.WATCH, { mediaUri: work.uri, episodeUri }) : getRoutePath(Route.MEDIA, { uri: work.uri, name: work.summary.title })}
      css={posterStyle} data-layout="poster" className="card" style={style}>
      {cover && <img src={cover} alt="" loading="lazy" onLoad={() => setSeen(true)} onError={() => setSeen(true)}/>}
      <PosterCaption title={work.summary.title ?? work.uri} progress={<span className="facts">{children}</span>}/>
      <PosterLabel media={work.type || work.studios?.length ? work : stored ?? work}/>
      <WatchProgress share={share}/>
    </Link>
  )
}

const EpisodeFacts = ({ work, next, count }: Pick<NewEpisode, 'work' | 'next' | 'count'>) => {
  const intl = useIntl()
  if (work.type === 'MOVIE' && count == null) return <span>{intl.formatMessage({ id: 'Continue#resume watching', defaultMessage: 'Continue', description: 'resume watching' })}</span>
  return (
    <>
      <span>{intl.formatMessage({ id: 'Episode {number}', defaultMessage: 'Episode {number}' }, { number: next })}</span>
      {count !== undefined && <span className="new">{intl.formatMessage({ id: '{count, plural, one {{count} new} other {{count} new}}#episodes out and not watched', defaultMessage: '{count, plural, one {{count} new} other {{count} new}}', description: 'episodes out and not watched' }, { count })}</span>}
    </>
  )
}

/** The full Continue watching page keeps its fluid grid of linked posters. */
export const NewEpisodeCard = ({ episode: { work, next, count, stored, share, episodeUri } }: { episode: NewEpisode }) => (
  <ListedCard work={work} stored={stored} share={share} episodeUri={episodeUri}>
    <EpisodeFacts work={work} next={next} count={count}/>
  </ListedCard>
)

/** A row cell's style for a card of the viewer's lists: the cell's place, the card's size and the row's gutter. */
export const cellStyle = (style: CSSProperties, { width, height }: RowCard): CSSProperties =>
  ({ ...style, width, height, marginInlineStart: 'var(--card-gutter, 100px)' })

const Cell = ({ style, columnIndex, card, episodes }: RowCellProps<{ episodes: NewEpisode[] }>) => {
  const episode = episodes[columnIndex]
  if (!episode) return null
  const { work, stored, next, count } = episode
  const { title } = work.summary
  const kind = kindOf(work.type ? work : stored ?? work)
  return (
    <HomeMediaCard
      card={card}
      episodeUri={episode.episodeUri}
      progress={<WatchProgress share={episode.share}/>}
      style={style}
      media={{
        _id: work._id,
        uri: work.uri,
        titles: [{ title: title ?? work.uri, language: 'und' }],
        covers: portraits(work, stored),
        studios: work.studios?.length ? work.studios : stored?.studios,
        trailers: [],
        shortDescriptions: [],
        type: work.type ?? stored?.type,
        categories: kind ? [kind] : [],
        episodeCount: work.episodeCount ?? work.summary.episodeCount ?? stored?.episodeCount,
      }}
      detail={<span className="facts"><EpisodeFacts work={work} next={next} count={count}/></span>}
    />
  )
}

/** Home's row of the newest MOST, under a heading that opens the page of all of them. Nothing at all while none. */
const NewEpisodes = ({ category, season, onListed }: {
  category?: HomeTab
  season?: readonly SeasonWork[]
  onListed?: (uris: string[]) => void
}) => {
  const intl = useIntl()
  const { episodes, asks, schedule } = useNewEpisodes(category)
  const sequels = useSequels(category ?? null, schedule)
  // Only the cards actually shown preempt a place in the public rankings.
  const listed = useRef<string[] | undefined>(undefined)
  useLayoutEffect(() => {
    if (!onListed) return
    const uris = [...episodes.slice(0, MOST).map(({ work }) => work.uri), ...sequels.map(({ media }) => media.uri)]
    const last = listed.current
    if (last && last.length === uris.length && last.every((uri, i) => uri === uris[i])) return
    listed.current = uris
    onListed(uris)
  }, [episodes, sequels, onListed])
  const ask = useContext(EpisodeOffer)
  const offer = ask && schedule.rows.some(row => followsSeries(row) && listedIn(row, schedule.stored[row.uri], category ?? null))
    ? ask : undefined
  return (
    <>
      {asks}
      {
        episodes.length || offer
          ? (
            <section css={rowStyle} className='home-row' data-continue-watching>
              <EpisodeHeading offer={offer}>
                {episodes.length ? <RowTitle title={intl.formatMessage({ id: 'Continue watching', defaultMessage: 'Continue watching' })} to={getRoutePath(Route.CONTINUE)}/> : undefined}
              </EpisodeHeading>
              {episodes.length ? <CardRow name='new-episodes' count={Math.min(episodes.length, MOST)} cell={Cell} cellProps={{ episodes }}/> : undefined}
            </section>
          )
          : undefined
      }
      {season && <DiscoveryRow season={season} {...schedule}/>}
      {sequels.length > 0 && (
        <section css={rowStyle} className="home-row" data-missed-sequels>
          <RowTitle title={intl.formatMessage({ id: 'Sequels You Missed', defaultMessage: 'Sequels You Missed' })}/>
          <DiscoveryPosters name="missed-sequels" posters={sequels}/>
        </section>
      )}
    </>
  )
}

export default NewEpisodes
