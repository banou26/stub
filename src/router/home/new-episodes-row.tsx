import type { ComponentChildren } from 'preact'
import type { CSSProperties } from 'react'
import type { SeasonWork } from '../calendar/model'
import type { HomeTab } from '../../components/category-tabs'
import type { Kinded } from '../../components/kind-tag'
import type { RowCard, RowCellProps } from './card-row'

import { css } from '@emotion/react'
import { useContext } from 'preact/hooks'
import { useIntl } from 'react-intl'
import { Link } from 'wouter'

import { readAutoPause, watchAutoPause } from '../../tracking/auto-pause-setting'
import { useSetting } from '../../utils/use-setting'
import { usePositions } from '../../utils/watch-positions'
import { useWatchCards } from '../../utils/watch-cards'
import { WatchProgress } from '../../components/watch-progress'
import { continueWatching, listedIn } from './continue-watching'
import { followsSeries } from './episode-alerts'
import { EpisodeHeading, EpisodeOffer } from './episode-notifications'
import { getRoutePath, Route } from '../path'
import KindTag, { kindOf } from '../../components/kind-tag'
import { HomeMediaCard } from './media-section'
import RowTitle from './row-title'
import CardRow from './card-row'
import { DiscoveryRow } from './discovery-row'
import { useListedStore } from './listed-store'
import { MOST } from './new-episodes'

const cardStyle = css`
  position: relative;
  aspect-ratio: 5 / 7;
  border-radius: 1rem;
  overflow: hidden;
  background: #191919;
  color: #fff;

  img {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }

  .about {
    position: absolute;
    inset: auto 0 0;
    display: flex;
    flex-direction: column;
    gap: 0.4rem;
    padding: 2rem 1.4rem 1.2rem;
    background: linear-gradient(0deg, rgba(0, 0, 0, 0.85) 0%, rgba(0, 0, 0, 0.6) 70%, rgba(0, 0, 0, 0) 100%);
    text-shadow: rgb(0 0 0 / 80%) 1px 1px 0;
  }

  .title {
    font-size: 1.8rem;
    font-weight: bold;
    overflow: hidden;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
  }

  .facts {
    display: flex;
    gap: 0.8rem;
    font-size: 1.4rem;
    color: rgba(255, 255, 255, 0.8);
  }

  .new { color: #8fd18f; font-weight: 600; }
`

/** A home row of cards of the viewer's lists: its heading over its cards, at the gutter of home's other rows. */
export const rowStyle = css`
  display: flex;
  flex-direction: column;
  --card-gutter: 100px;

  @media (max-width: 768px) {
    --card-gutter: 1.5rem;
  }
`

const episodeStyle = css`
  display: flex;
  justify-content: center;
  flex-wrap: wrap;
  gap: 0 0.8rem;
  .new { color: #8fd18f; }
`

/**
 * Every new episode of the shows the viewer is watching, newest first (./new-episodes.ts), each with what stub's merged
 * data said of its work, the asks of that data that fill them in, to render beside whatever draws them, and whether the
 * viewer's lists or those asks are still being read.
 */
export const useNewEpisodes = (category: HomeTab = null) => {
  const includeOlder = useSetting(readAutoPause, watchAutoPause)
  const { rows, stored, asks, reading, listsReady, now } = useListedStore(false, undefined, includeOlder)
  const cards = useWatchCards()
  const points = usePositions()
  return {
    episodes: continueWatching(rows, stored, cards, points, new Date(now), category, listsReady, includeOlder),
    asks,
    reading,
    schedule: { rows, stored, reading, now },
  }
}

type NewEpisode = ReturnType<typeof useNewEpisodes>['episodes'][number]

/**
 * A card of a work on the viewer's lists, which opens its preview: the cover, the title, `children` under it, and the
 * format its list names, else the one `stored` names.
 */
export const ListedCard = ({ work, stored, style, children, episodeUri, share }: {
  work: NewEpisode['work'], stored?: Kinded, style?: CSSProperties, children: ComponentChildren, episodeUri?: string, share?: number
}) => (
  <Link to={episodeUri ? getRoutePath(Route.WATCH, { mediaUri: work.uri, episodeUri }) : getRoutePath(Route.MEDIA, { uri: work.uri, name: work.summary.title })} css={cardStyle} className="card" style={style}>
    {work.summary.cover ? <img src={work.summary.cover} alt="" loading="lazy"/> : undefined}
    <div className="about">
      <span className="title">{work.summary.title ?? work.uri}</span>
      <span className="facts">{children}</span>
    </div>
    {/* a device's own list names no format */}
    <KindTag media={work.type ? work : stored ?? work}/>
    <WatchProgress share={share}/>
  </Link>
)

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
  const { title, cover } = work.summary
  // A tracker supplies a single title and cover. Reuse its summary without requesting every title page.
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
        covers: cover ? [{ url: cover }] : [],
        trailers: [],
        shortDescriptions: [],
        type: work.type ?? stored?.type,
        categories: kind ? [kind] : [],
        episodeCount: work.episodeCount ?? work.summary.episodeCount ?? stored?.episodeCount,
      }}
      detail={<span css={episodeStyle} className="facts"><EpisodeFacts work={work} next={next} count={count}/></span>}
    />
  )
}

/** Home's row of the newest MOST, under a heading that opens the page of all of them. Nothing at all while none. */
const NewEpisodes = ({ category, season }: { category?: HomeTab, season?: readonly SeasonWork[] }) => {
  const intl = useIntl()
  const { episodes, asks, schedule } = useNewEpisodes(category)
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
    </>
  )
}

export default NewEpisodes
