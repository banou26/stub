import type { Path } from 'wouter'
import type { ListedMedia } from './listed-media'

import { css } from '@emotion/react'
import { useIntl } from 'react-intl'
import { Link } from 'wouter'

import { airsIn, episodesLabel, listedFormat, listedStatus } from './listed-media'
import { accentVars } from '../utils/color'
import { formatCountdown } from '../utils/countdown'
import { useCoverUrl } from '../utils/use-cover-url'
import { useNow } from '../utils/use-now'
import { useDisplayTitle } from '../utils/use-title-preference'
import { bookCategoryOf } from '../worker/graph/plugins/origins'
import { kindLabel } from './kind-tag'
import { MediaFriends } from './media-friends'
import MediaCategories, { categoriesStyle } from './media-categories'
import { StarScore, starScoreStyle } from './media-score'
import { CARD_COVER } from './media-title'

const style = css`
  display: grid;
  grid-template-columns: 5rem minmax(0, 1fr) 11rem 11rem 17rem;
  align-items: center;
  gap: 1.6rem;
  padding: 1rem 1.6rem;
  border-radius: 0.6rem;
  background: var(--stub-control, rgba(255, 255, 255, 0.03));
  color: var(--stub-text, rgba(255, 255, 255, 0.85));

  &:hover {
    color: var(--stub-text, rgba(255, 255, 255, 0.85));
    background: var(--accent-wash);
  }

  &:hover .title { color: var(--stub-text, #fff); }

  .cover {
    height: 7rem;
    border-radius: 0.4rem;
    background-color: var(--stub-control, #191919);
    background-size: cover;
    background-position: center;
  }

  .heading { min-width: 0; }
  .heading:has([data-friends]) {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: center;
    column-gap: 0.8rem;
    .kind, .chips { grid-column: 1 / -1; }
  }

  .title {
    font-size: 1.6rem;
    font-weight: 500;
    color: var(--stub-text, rgba(255, 255, 255, 0.9));
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  /* the kind, under the title where the Format column has no room */
  .kind {
    display: none;
    margin-top: 0.4rem;
    font-size: 1.3rem;
    color: var(--stub-muted, rgba(255, 255, 255, 0.7));
  }

  .chips {
    ${categoriesStyle}
    margin-top: 0.6rem;
  }

  .column {
    display: flex;
    flex-direction: column;
    gap: 0.4rem;
    font-size: 1.4rem;
  }

  .column > .score {
    ${starScoreStyle}
  }

  .secondary {
    font-size: 1.3rem;
    color: var(--stub-muted, rgba(255, 255, 255, 0.45));
  }

  /* one place the numbers can differ in width without the column moving under them */
  .column .secondary { font-variant-numeric: tabular-nums; }

  @media (max-width: 900px) {
    grid-template-columns: 5rem minmax(0, 1fr) 11rem;
    .format { display: none; }
    .kind { display: block; }
  }

  @media (max-width: 640px) {
    grid-template-columns: 5rem minmax(0, 1fr);
    gap: 1.2rem;
    .score { display: none; }
    .chips { display: none; }
  }
`

/**
 * One media as a row, with every column aligned down the page.
 *
 * The densest of the three modes and the only one that shows followers: a reader comparing twenty
 * results down a column is the reader for whom "82%, 115,797 users" says more than either half does.
 */
const MediaRow = ({ media, to }: { media: ListedMedia, to: Path }) => {
  const intl = useIntl()
  const now = useNow()
  const title = useDisplayTitle(media.titles)
  const coverUrl = useCoverUrl(media.covers, media, CARD_COVER)
  const accent = media.covers?.find(cover => cover.color)?.color

  const countdown = formatCountdown(airsIn(media, now) ?? 0, 1)
  const episode = media.nextAiringEpisode?.episodeNumber
  const episodes = episodesLabel(media)
  const kind = kindLabel(media)

  return (
    <Link to={to} css={style} style={accentVars(accent)}>
      <div className="cover" style={coverUrl ? { backgroundImage: `url(${coverUrl})` } : undefined}/>
      <div className="heading">
        <div className="title">{title?.title}</div>
        <MediaFriends uri={media.uri} medium={bookCategoryOf(media.type) ? 'BOOK' : 'VIDEO'} view="compact"/>
        {kind ? <div className="kind">{kind}</div> : undefined}
        <MediaCategories genres={media.genres?.slice(0, 5)}/>
      </div>
      <div className="column score">
        {media.averageScore != null && <StarScore percent={media.averageScore}/>}
        {
          media.followers != null
            && <span className="secondary">{intl.formatMessage({ id: '{count, plural, one {# user} other {# users}}', defaultMessage: '{count, plural, one {# user} other {# users}}' }, { count: media.followers })}</span>
        }
      </div>
      <div className="column format">
        <span>{listedFormat(media)}</span>
        {episodes && <span className="secondary">{episodes}</span>}
      </div>
      <div className="column">
        <span>{listedStatus(media)}</span>
        {
          countdown && episode != null &&
            <span className="secondary airing">{intl.formatMessage({ id: 'Ep {episode} airing in {countdown}', defaultMessage: 'Ep {episode} airing in {countdown}' }, { episode, countdown })}</span>
        }
      </div>
    </Link>
  )
}

export default MediaRow
