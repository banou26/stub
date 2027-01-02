import type { ListedWork, SeasonWork, StoredWork } from '../calendar/model'

import { css } from '@emotion/react'
import { useState } from 'preact/hooks'
import { useIntl } from 'react-intl'

import { joinFacts } from '../../i18n'
import { useSetting } from '../../utils/use-setting'
import { readCalendarFilter, watchCalendarFilter } from '../calendar/filter'
import { dayOf, releasesOf, shows, spanStart } from '../calendar/model'
import { DiscoveryPosters } from './discovery-posters'
import { DiscoveryTabs } from './discovery-tabs'
import { MOST } from './new-episodes'
import Recommended from './recommended-row'

const style = css`
  /* When there is nothing to resume, the buttons sit over the feature's bottom shadow. */
  position: relative;
  --card-gutter: 100px;
  .discovery-tabs { margin-inline: var(--card-gutter); }
  .status { padding-inline: var(--card-gutter); font-size: 1.6rem; color: var(--stub-muted, #bbb); }
  .status a, .status button {
    color: var(--stub-text, #fff); font: inherit; text-decoration: underline; text-underline-offset: 0.25em;
    cursor: pointer; background: none; border: 0; padding: 0.8rem 0;
  }
  @media (max-width: 768px) { --card-gutter: 1.5rem; }
`

type Schedule = {
  now: number
  season: readonly SeasonWork[]
  rows: readonly ListedWork[]
  stored: Readonly<Record<string, StoredWork>>
  reading: boolean
}

/** Reuse the season and list answers already on Home. Only future episodes in Calendar's next seven local days. */
const ComingUp = ({ now, season, rows, stored, reading }: Schedule) => {
  const intl = useIntl()
  const filter = useSetting(readCalendarFilter, watchCalendarFilter)
  const end = spanStart(now, 1)
  const scheduled = new Map(season.filter(work => work.nextAiringEpisode).map(work => [work.uri, work]))
  const upcoming = releasesOf([...scheduled.values()], rows, stored)
    .filter(release => release.at > now && release.at < end && (!rows.length || shows(filter, release)))
    .slice(0, MOST)
  if (!upcoming.length) return (
    <div className="status" role="status">
      {reading ? intl.formatMessage({ id: 'Loading...', defaultMessage: 'Loading...' }) : intl.formatMessage({ id: 'No releases', defaultMessage: 'No releases' })}
    </div>
  )
  return <DiscoveryPosters name="coming-up" posters={upcoming.map(({ uri, title, titles, cover, at, episode }) => ({
    media: {
      _id: uri, uri, covers: cover ? [{ url: cover }] : [],
      titles: titles?.map(item => ({ title: item.title, language: item.language ?? 'und' })) ?? [{ title, language: 'und' }],
      shortDescriptions: [], trailers: [],
    },
    detail: (
      <time dateTime={new Date(at).toISOString()} title={intl.formatMessage({ id: 'Episode {number}', defaultMessage: 'Episode {number}' }, { number: episode })}>
        {joinFacts([
          dayOf(at) === dayOf(now) ? intl.formatMessage({ id: 'Today', defaultMessage: 'Today' }) : intl.formatDate(at, { weekday: 'short' }),
          intl.formatTime(at, { timeStyle: 'short' }),
        ])}
      </time>
    ),
  }))}/>
}

/** The calendar and personal picks share one slot. Only an explicit visit to For you mounts its reader. */
export const DiscoveryRow = (schedule: Schedule) => {
  const [personal, choose] = useState(false)
  return (
    <section css={style} className="home-row" data-discovery>
      <DiscoveryTabs home personal={personal} choose={choose}/>
      {personal
        ? <Recommended renderRow={cards => <DiscoveryPosters name="for-you" posters={cards.map(media => ({ media }))}/>}/>
        : <ComingUp {...schedule}/>}
    </section>
  )
}
