import type { Medium } from '../generated/schema/types.generated'
import type { FriendMatch } from './friend-lists'

import { social } from '@banou/social'
import { onChange } from '@fkn/lib/account'
import { fetch as relay } from '@fkn/lib/cloud/fetch'
import { useLayoutEffect, useReducer } from 'preact/hooks'

import { site } from '../site'
import { readDisabledSources, watchDisabledSources } from '../sources/disabled-sources'
import { friendFeed } from './friend-access'

const disabledForFriends = () => {
  const disabled = readDisabledSources()
  return ['anilist', 'mal', 'trakt', 'offline'].filter(source => disabled.includes(source)).join(',')
}

const feed = friendFeed(social, async (people, signal) => {
  const { readFriendLists } = await import('./friend-lists')
  return readFriendLists(people, site === 'movie' ? ['movies'] : site === 'series' ? ['shows']
    : site === 'anime' ? ['anime', 'manga'] : ['anime', 'manga', 'movies', 'shows'], {
    signal, relay, direct: (url, init) => fetch(url, init),
  })
}, refresh => {
  const account = onChange(refresh).catch(() => undefined)
  // An account setting changed in another tab wakes every watcher of the shared settings file.
  let previous = disabledForFriends()
  const unwatch = watchDisabledSources(() => {
    const next = disabledForFriends()
    if (next === previous) return
    previous = next
    refresh()
  })
  const controller = new AbortController()
  document.addEventListener('visibilitychange', refresh, { signal: controller.signal })
  return () => {
    unwatch()
    controller.abort()
    void account.then(stop => stop?.())
  }
}, () => !document.hidden)

export const friendName = (person: FriendMatch) => person.displayName || person.name

/** Subscribe once for an entire list of episodes, even when the viewer switches pages. */
export const useMediaFriends = (uri: string | undefined, medium: Medium) => {
  const [, update] = useReducer((n: number) => n + 1, 0)
  const enabled = !!uri
  useLayoutEffect(() => enabled ? feed.subscribe(() => update(0)) : undefined, [enabled])
  return uri ? feed.matches(uri, medium) : []
}
