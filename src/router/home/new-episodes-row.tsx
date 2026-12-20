import type { ComponentChildren } from 'preact'
import type { CSSProperties } from 'react'
import type { HomeTab } from '../../components/category-tabs'
import type { Kinded } from '../../components/kind-tag'
import type { StoredWork } from './new-episodes'
import type { RowCard, RowCellProps } from './card-row'

import { css } from '@emotion/react'
import { useEffect, useMemo, useState } from 'preact/hooks'
import { useIntl } from 'react-intl'
import { useSubscription } from 'urql'
import { Link } from 'wouter'

import { ANIME_CATALOGUES, siteLists } from '../../site'
import { originsOfUri } from '../../utils/uri'
import { gql } from '../../generated'
import { getRoutePath, Route } from '../path'
import { VIEWER_LISTS } from '../../components/viewer-lists-query'
import KindTag, { kindOf } from '../../components/kind-tag'
import { HomeMediaCard } from './media-section'
import { useNow } from '../../utils/use-now'
import RowTitle from './row-title'
import CardRow from './card-row'
import { MOST, askedOfStore, newEpisodes, releasedOf } from './new-episodes'

/** What stub's merged data says is out of one work: the fields `unreleasedEpisodes` reads. */
const RELEASES = gql(`
  subscription NewEpisodesReleases($input: MediaInput!) {
    media(input: $input) {
      _id
      uri
      status
      settled
      type
      categories
      handles { node { _id origin } }
      episodeCount
      nextAiringEpisode { episodeNumber airingAt }
      episodes {
        _id
        episodeNumber
        releaseDate
        handles { node { _id origin releaseDate } }
      }
    }
  }
`)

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

type Answer = StoredWork & Kinded & { settled?: boolean | null }

/** Asks stub's merged data what is out of one work, and hands each answer to `onAnswer`. */
const StoreAsk = ({ uri, onAnswer }: { uri: string, onAnswer: (uri: string, media: Answer) => void }) => {
  const [{ data }] = useSubscription({ query: RELEASES, variables: { input: { uri } } })
  const media = data?.media
  useEffect(() => { if (media) onAnswer(uri, media) }, [media])
  return null
}

/**
 * The viewer's watched lists, and what stub's merged data said of each of their works the trackers leave unknown
 * (`askedOfStore`), by uri, with the asks of that data that fill it in, to render beside whatever reads them, and
 * whether the lists or those asks are still being read. Home's Continue watching and the release calendar read the
 * same, so neither asks what the other does not. `lists` is each tracker's list and its state once the lists answered,
 * `error` the lists' subscription error, and `asking` whether an asked work has not settled yet: a reader that must not
 * wait forever builds its own deadline from them, where `reading` waits for every one.
 */
export const useListedStore = (pause = false, include?: (row: { uri: string, type?: string | null }) => boolean) => {
  const now = new Date(useNow())
  const [{ data, error }] = useSubscription({ query: VIEWER_LISTS, pause })
  const [stored, setStored] = useState<Record<string, Answer>>({})
  const listed = data?.viewerLists?.rows
  const rows = useMemo(() => pause || !listed ? [] : include ? listed.filter(include) : listed, [pause, listed, include])
  const asked = useMemo(() => askedOfStore(rows, now), [rows])
  // settled once stays settled: a source joining later turns it false again (see useSettledOnce)
  const onAnswer = (uri: string, media: Answer) => setStored(held => ({ ...held, [uri]: { ...media, settled: media.settled || held[uri]?.settled } }))
  const lists = data?.viewerLists?.lists
  // a first answer can come before the sources that list the episodes, so an asked work is read until it settles
  const asking = asked.some(row => !stored[row.uri]?.settled)
  return {
    rows,
    stored,
    asks: asked.map(row => <StoreAsk key={row.uri} uri={row.uri} onAnswer={onAnswer}/>),
    lists,
    error,
    asking,
    reading: !data || Boolean(lists?.some(list => list.state === 'LOADING')) || asking,
  }
}

/**
 * Every new episode of the shows the viewer is watching, newest first (./new-episodes.ts), each with what stub's merged
 * data said of its work, the asks of that data that fill them in, to render beside whatever draws them, and whether the
 * viewer's lists or those asks are still being read.
 */
export const useNewEpisodes = () => {
  const now = new Date(useNow())
  const { rows, stored, asks, reading } = useListedStore()
  return {
    episodes: newEpisodes(rows, row => releasedOf(row, stored[row.uri], now), now).map(episode => ({ ...episode, stored: stored[episode.work.uri] })),
    asks,
    reading,
  }
}

type NewEpisode = ReturnType<typeof useNewEpisodes>['episodes'][number]

/**
 * A card of a work on the viewer's lists, which opens its preview: the cover, the title, `children` under it, and the
 * format its list names, else the one `stored` names.
 */
export const ListedCard = ({ work, stored, style, children }: { work: NewEpisode['work'], stored?: Kinded, style?: CSSProperties, children: ComponentChildren }) => (
  <Link to={getRoutePath(Route.MEDIA, { uri: work.uri, name: work.summary.title })} css={cardStyle} className="card" style={style}>
    {work.summary.cover ? <img src={work.summary.cover} alt="" loading="lazy"/> : undefined}
    <div className="about">
      <span className="title">{work.summary.title ?? work.uri}</span>
      <span className="facts">{children}</span>
    </div>
    {/* a device's own list names no format */}
    <KindTag media={work.type ? work : stored ?? work}/>
  </Link>
)

const EpisodeFacts = ({ next, count }: Pick<NewEpisode, 'next' | 'count'>) => {
  const intl = useIntl()
  return (
    <>
      <span>{intl.formatMessage({ id: 'Episode {number}', defaultMessage: 'Episode {number}' }, { number: next })}</span>
      <span className="new">{intl.formatMessage({ id: '{count, plural, one {{count} new} other {{count} new}}#episodes out and not watched', defaultMessage: '{count, plural, one {{count} new} other {{count} new}}', description: 'episodes out and not watched' }, { count })}</span>
    </>
  )
}

/** The full Continue watching page keeps its fluid grid of linked posters. */
export const NewEpisodeCard = ({ episode: { work, next, count, stored } }: { episode: NewEpisode }) => (
  <ListedCard work={work} stored={stored}>
    <EpisodeFacts next={next} count={count}/>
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
      detail={<span css={episodeStyle} className="facts"><EpisodeFacts next={next} count={count}/></span>}
    />
  )
}

/** Home's row of the newest MOST, under a heading that opens the page of all of them. Nothing at all while none. */
const NewEpisodes = ({ category }: { category?: HomeTab }) => {
  const intl = useIntl()
  const { episodes: all, asks } = useNewEpisodes()
  const episodes = all.filter(({ work, stored }) => {
    const categories = stored?.categories?.length ? stored.categories : [
      ...originsOfUri(work.uri).some(origin => ANIME_CATALOGUES.includes(origin)) ? ['ANIME'] : [],
      ...work.type ? [work.type === 'MOVIE' ? 'MOVIE' : 'SERIES'] : [],
    ]
    return siteLists(categories) && (!category || categories.includes(category))
  })
  return (
    <>
      {asks}
      {
        episodes.length
          ? (
            <section css={rowStyle} className='home-row' data-continue-watching>
              <RowTitle title={intl.formatMessage({ id: 'Continue watching', defaultMessage: 'Continue watching' })} to={getRoutePath(Route.CONTINUE)}/>
              <CardRow name='new-episodes' count={Math.min(episodes.length, MOST)} cell={Cell} cellProps={{ episodes }}/>
            </section>
          )
          : undefined
      }
    </>
  )
}

export default NewEpisodes
