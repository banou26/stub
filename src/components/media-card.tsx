import type { Path } from 'wouter'
import type { ListedMedia } from './listed-media'

import { css } from '@emotion/react'
import { useIntl } from 'react-intl'
import { Link } from 'wouter'

import { airsIn, episodesLabel, listedFormat, listedStatus } from './listed-media'
import { joinFacts } from '../i18n'
import { seasonLabel } from '../router/search/params'
import { accentVars } from '../utils/color'
import { formatCountdown } from '../utils/countdown'
import { releaseDateLabel } from '../utils/release-date'
import { useCoverUrl } from '../utils/use-cover-url'
import { useNow } from '../utils/use-now'
import { useDisplayTitle } from '../utils/use-title-preference'
import KindTag, { kindLabel } from './kind-tag'
import MediaCategories, { categoriesStyle } from './media-categories'
import { MediaFriends } from './media-friends'
import { bookCategoryOf } from '../worker/graph/plugins/origins'
import { StarScore, starScoreStyle } from './media-score'
import { CARD_COVER } from './media-title'

const style = css`
  display: grid;
  grid-template-columns: 15rem minmax(0, 1fr);
  height: 23rem;
  border-radius: 0.8rem;
  overflow: hidden;
  background: var(--stub-control, rgba(255, 255, 255, 0.04));
  color: var(--stub-text, rgba(255, 255, 255, 0.85));

  &:hover { color: var(--stub-text, rgba(255, 255, 255, 0.85)); }
  &:hover .title { color: #fff; }

  .cover {
    position: relative;
    background-color: #191919;
    background-size: cover;
    background-position: center;
    display: flex;
    flex-direction: column;
    justify-content: flex-end;
  }

  .cover-text {
    padding: 1rem;
    background: linear-gradient(0deg, rgba(0, 0, 0, 0.9) 0%, rgba(0, 0, 0, 0.75) 60%, rgba(0, 0, 0, 0) 100%);
    text-shadow: rgb(0 0 0 / 80%) 1px 1px 0;
  }

  .title {
    font-size: 1.5rem;
    font-weight: 600;
    line-height: 1.3;
    color: #fff;
    display: -webkit-box;
    -webkit-line-clamp: 3;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }

  .season {
    margin-top: 0.4rem;
    font-size: 1.3rem;
    font-weight: 600;
    color: var(--accent);
  }

  .detail {
    display: flex;
    flex-direction: column;
    gap: 0.8rem;
    padding: 1.4rem 1.6rem;
    background: var(--accent-wash);
    min-width: 0;
  }

  .detail-top {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 1rem;
    font-size: 1.4rem;
  }

  .detail-top > .score {
    ${starScoreStyle}
  }

  .airing-label {
    color: var(--stub-muted, rgba(255, 255, 255, 0.5));
    font-size: 1.3rem;
  }

  .airing-value {
    font-size: 1.8rem;
    font-weight: 500;
    color: var(--stub-text, #fff);
  }

  .meta {
    font-size: 1.3rem;
    color: var(--stub-muted, rgba(255, 255, 255, 0.5));
  }

  /* NOT flex: 1. A line clamp puts the ellipsis on the clamp line but leaves the lines after it in
     the box, and only a hidden overflow over a box the clamped text exactly fills keeps them out of
     sight. Stretched to fill the column, the card showed three clamped lines and then two more below
     the ellipsis. The chips carry the spare space instead. */
  .description {
    font-size: 1.3rem;
    line-height: 1.5;
    color: var(--stub-muted, rgba(255, 255, 255, 0.6));
    display: -webkit-box;
    -webkit-line-clamp: 5;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }
  .detail:has([data-friends]) .description { -webkit-line-clamp: 3; }

  /* one row, two pills too wide for it each cut short, where a second row would fall past the card's bottom */
  .chips {
    ${categoriesStyle}
    flex-wrap: nowrap;
    justify-content: flex-end;
    margin-top: auto;
  }

  @media (max-width: 768px) {
    grid-template-columns: 11rem minmax(0, 1fr);
    height: 17rem;

    .detail { padding: 1rem; gap: 0.5rem; }
    .airing-value { font-size: 1.5rem; }
    .description { -webkit-line-clamp: 3; }
    .detail:has([data-friends]) .description { -webkit-line-clamp: 2; }
    .chips { display: none; }
  }
`

/**
 * One media as a cover beside the facts that fit in a paragraph.
 *
 * The top line is the run's next airing when a source has one scheduled, its status otherwise, and the
 * year it started when no source gives a status (no live-action one does), so two films of one name
 * read apart. A year the cover's season line already names is not repeated, and with none it is empty.
 */
const MediaCard = ({ media, to }: { media: ListedMedia, to: Path }) => {
  const intl = useIntl()
  const now = useNow()
  const title = useDisplayTitle(media.titles)
  const coverUrl = useCoverUrl(media.covers, media, CARD_COVER)
  const accent = media.covers?.find(cover => cover.color)?.color

  const countdown = formatCountdown(airsIn(media, now) ?? 0)
  const episode = media.nextAiringEpisode?.episodeNumber
  const format = listedFormat(media)
  const season = seasonLabel(media.season, media.seasonYear)
  // the tag on the picture names the kind, so the line leaves out a format that only says it again (a film's Movie)
  const meta = joinFacts([format === kindLabel(media) ? undefined : format, episodesLabel(media)], ' • ')
  const state = listedStatus(media) ?? (season ? undefined : releaseDateLabel(media.startDate?.slice(0, 4), { locale: intl.locale }))

  return (
    <Link to={to} css={style} style={accentVars(accent)}>
      <div className="cover" style={coverUrl ? { backgroundImage: `url(${coverUrl})` } : undefined}>
        <KindTag media={media}/>
        <div className="cover-text">
          <div className="title" dir="auto">{title?.title}</div>
          {season && <div className="season">{season}</div>}
        </div>
      </div>
      <div className="detail">
        <div className="detail-top">
          <div>
            {
              countdown && episode != null
                ? (
                  <>
                    <div className="airing-label">{intl.formatMessage({ id: 'Ep {episode} airing in', defaultMessage: 'Ep {episode} airing in' }, { episode })}</div>
                    <div className="airing-value airing">{countdown}</div>
                  </>
                )
                : state && <div className="airing-value">{state}</div>
            }
          </div>
          {media.averageScore != null && <StarScore percent={media.averageScore}/>}
        </div>
        {meta && <div className="meta">{meta}</div>}
        <div className="description" dir="auto">{media.shortDescriptions?.at(0)?.shortDescription}</div>
        <MediaFriends uri={media.uri} medium={bookCategoryOf(media.type) ? 'BOOK' : 'VIDEO'} view="card"/>
        <MediaCategories genres={media.genres?.slice(0, 2)}/>
      </div>
    </Link>
  )
}

export default MediaCard
