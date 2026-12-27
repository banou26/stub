import type { Medium } from '../generated/schema/types.generated'
import type { FriendMatch } from '../social/friend-lists'

import { social } from '@banou/social'
import { css } from '@emotion/react'
import { onChange } from '@fkn/lib/account'
import { fetch as relay } from '@fkn/lib/cloud/fetch'
import { Users } from 'lucide-react'
import { useLayoutEffect, useReducer } from 'preact/hooks'
import { useIntl } from 'react-intl'

import { NAME_LIST } from '../i18n'
import { site } from '../site'
import { friendFeed } from '../social/friend-access'
import { TERMS } from '../tracking/terms'

const sources = { anilist: 'AniList', mal: 'MyAnimeList', trakt: 'Trakt' }
const feed = friendFeed(social, async (people, signal) => {
  const { readFriendLists } = await import('../social/friend-lists')
  return readFriendLists(people, site === 'movie' ? ['movies'] : site === 'series' ? ['shows']
    : site === 'anime' ? ['anime', 'manga'] : ['anime', 'manga', 'movies', 'shows'], {
    signal, relay, direct: (url, init) => fetch(url, init),
  })
}, refresh => {
  const account = onChange(refresh).catch(() => undefined)
  const controller = new AbortController()
  document.addEventListener('visibilitychange', refresh, { signal: controller.signal })
  return () => {
    controller.abort()
    void account.then(stop => stop?.())
  }
}, () => !document.hidden)

const line = css`
  display: flex;
  flex: none;
  align-items: center;
  gap: .65rem;
  font-size: 1.3rem;
  font-weight: 600;
  color: #f2f2f2;
  min-width: 0;
  svg { flex: none; width: 1.6rem; height: 1.6rem; color: var(--accent, currentColor); }
  span { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
`
const detail = css`
  margin-block: 1.6rem;
  font-size: 1.4rem;
  text-align: start;
  ul { list-style: none; max-height: 24rem; margin: .5rem 0 0; padding: 0; overflow-y: auto; }
  li { display: flex; align-items: center; gap: 1rem; border-top: 1px solid #ffffff20; padding-block: .9rem; overflow-wrap: anywhere; }
  li > span { flex: 1; min-width: 0; }
  small { display: block; color: #c4c4c4; font-size: 1.2rem; }
  .initial { border-radius: 50%; width: 3.2rem; height: 3.2rem; display: grid; place-items: center; background: #333; }
  .state { max-width: 45%; }
`

const nameOf = (person: FriendMatch) => person.displayName || person.name

/** All views share one permission-scoped index. Empty or unavailable results occupy no space. */
export const MediaFriends = ({ uri, medium, view }: {
  uri: string, medium: Medium, view: 'compact' | 'card' | 'preview' | 'title'
}) => {
  const intl = useIntl()
  const [, update] = useReducer((n: number) => n + 1, 0)
  useLayoutEffect(() => feed.subscribe(() => update(0)), [])
  const friends = feed.matches(uri, medium)
  if (!friends.length) return null
  if (view === 'compact' || view === 'card') {
    const label = intl.formatMessage({ id: '{count, plural, one {# friend} other {# friends}}', defaultMessage: '{count, plural, one {# friend} other {# friends}}' }, { count: friends.length })
    const compact = view === 'compact'
    return (
      <div css={line} data-friends={view} role={compact ? 'img' : undefined} aria-label={compact ? label : undefined}>
        <Users aria-hidden="true"/>
        {compact ? <bdi>{intl.formatNumber(friends.length)}</bdi> : <span>{label}</span>}
      </div>
    )
  }
  if (view === 'preview') {
    return (
      <div css={line} data-friends={view}>
        <Users aria-hidden="true"/><span>{intl.formatList(friends.slice(0, 3).map(nameOf), NAME_LIST)}</span>
        {friends.length > 3 && <bdi>{intl.formatNumber(friends.length - 3, { signDisplay: 'always' })}</bdi>}
      </div>
    )
  }
  const heading = intl.formatMessage({ id: 'Friends', defaultMessage: 'Friends' })
  return (
    <section data-friends={view} css={detail} aria-label={heading}>
      <strong>{heading}</strong>
      <ul>
        {friends.map(person => (
          <li key={person.name}>
            <bdi className="initial" aria-hidden="true">{Array.from(nameOf(person))[0]}</bdi>
            <span>
              <bdi>{nameOf(person)}</bdi>
              <small><bdi>{person.sources.map(source => sources[source]).join(' · ')}</bdi></small>
            </span>
            <b className="state">{person.status === 'series'
              ? intl.formatMessage({ id: 'Watched episodes', defaultMessage: 'Watched episodes' })
              : intl.formatMessage(TERMS[medium].statuses[person.status === 'finished' ? 'COMPLETED' : 'WATCHING']!)}</b>
          </li>
        ))}
      </ul>
    </section>
  )
}
