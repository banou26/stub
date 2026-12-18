import type { ComponentChildren } from 'preact'
import type { WidgetListedReleasesSubscription } from '../generated/graphql'
import type { Release } from '../router/calendar/model'
import type { ListedWindow } from './listed-data'

import { useEffect, useMemo, useState } from 'preact/hooks'
import { useIntl } from 'react-intl'
import { useSubscription } from 'urql'

import { VIEWER_LISTS } from '../components/viewer-lists-query'
import { gql } from '../generated'
import { Medium } from '../generated/graphql'
import { asksReading } from '../site'
import { readDisabledSources, watchDisabledSources } from '../sources/disabled-sources'
import { useSetting } from '../utils/use-setting'
import { listedDates, listedWorks, unreadOf } from './listed-data'

const LISTED_RELEASES = gql(`
  subscription WidgetListedReleases($input: MediaInput!) {
    media(input: $input) {
      _id
      uri
      settled
      categories
      type
      countryOfOrigin
      startDate
      titles { title }
      covers { url }
      nextAiringEpisode { episodeNumber airingAt }
      episodes {
        _id
        uri
        episodeNumber
        releaseDate
        unit
        unitNumber
        unitSequence
        handles {
          relation
          node {
            _id
            origin
            url
            language
            access
            releaseDate
            titles { title }
          }
        }
      }
    }
  }
`)

const AT_ONCE = 2
const PAGE = 8
const TRACKER_WAIT = 5_000
const TITLE_WAIT = 12_000
type Answer = { media?: WidgetListedReleasesSubscription['media'], settled: boolean, incomplete: boolean }

const useExpired = (ms: number, active = true) => {
  const [expired, setExpired] = useState(false)
  useEffect(() => {
    setExpired(false)
    if (!active) return
    const timer = setTimeout(() => setExpired(true), ms)
    return () => clearTimeout(timer)
  }, [active])
  return expired
}

const useLists = (enabled: boolean, medium?: Medium) => {
  const [{ data, error }] = useSubscription({ query: VIEWER_LISTS, variables: medium ? { medium } : undefined, pause: !enabled })
  const lists = enabled ? data?.viewerLists : undefined
  const loading = !lists || lists.lists.some(list => list.state === 'LOADING')
  const expired = useExpired(TRACKER_WAIT, enabled && loading)
  const settled = !enabled || !loading || expired || Boolean(error)
  return {
    rows: settled ? lists?.rows : undefined,
    settled,
    waiting: enabled && loading && expired && !error,
    unread: unreadOf(lists?.lists),
    incomplete: enabled && Boolean(error),
  }
}

const Ask = ({ uri, book, answer }: { uri: string, book: boolean, answer: (value: Answer) => void }) => {
  const input = book ? { uri, units: true } : { uri }
  const [{ data, error }] = useSubscription({ query: LISTED_RELEASES, variables: { input } })
  const expired = useExpired(TITLE_WAIT)
  const media = data?.media
  useEffect(() => {
    const incomplete = Boolean(error) || expired || media === null
    if (media || incomplete) answer({ media, settled: incomplete || Boolean(media?.settled), incomplete })
  }, [media, error, expired])
  return null
}

/**
 * Dated chapters, episodes and films from My list in the window, and `next`, the first one after it. Render `asks`
 * alongside the widget to read the selected titles. Only catalogue addresses go to the worker. The viewer's statuses,
 * progress and date filtering stay here. Call `more` to include another page of titles after the current one has
 * finished. `waiting` says a list is still read after the wait for it, `unread` names the trackers whose list could
 * not be read, and `failed` says a list or a title did not answer, which reading them afresh may change. `held` says
 * the lists hold a title of the window's categories.
 */
export const useListedReleases = (window: ListedWindow): {
  releases: Release[], next?: Release, settled: boolean, incomplete: boolean, failed: boolean, waiting: boolean, unread: string[],
  asks: ComponentChildren, more?: () => void, held: boolean,
} => {
  const { categories, statuses, start, end } = window
  const intl = useIntl()
  const disabled = useSetting(readDisabledSources, watchDisabledSources)
  const books = useLists(asksReading() && (categories.includes('MANGA') || categories.includes('WEBTOONS')), Medium.Book)
  const videos = useLists(categories.includes('SERIES') || categories.includes('MOVIE'))
  const ready = books.settled && videos.settled
  const scope = JSON.stringify([categories, statuses, disabled])
  const [page, setPage] = useState({ scope, limit: PAGE })
  const limit = page.scope === scope ? page.limit : PAGE
  useEffect(() => {
    if (page.scope !== scope) setPage({ scope, limit: PAGE })
  }, [scope])
  const { works, incomplete, more } = useMemo(() => {
    const selection = listedWorks(ready ? books.rows ?? [] : [], ready ? videos.rows ?? [] : [], window, disabled, limit)
    return {
      ...selection,
      works: selection.works.map(work => ({ ...work, key: JSON.stringify([work.book, work.row.uri, disabled]) })),
    }
  }, [ready, books.rows, videos.rows, categories, statuses, disabled, limit])

  const [answers, setAnswers] = useState(new Map<string, Answer>())
  useEffect(() => {
    const keys = new Set(works.map(work => work.key))
    setAnswers(held => [...held.keys()].every(key => keys.has(key)) ? held : new Map([...held].filter(([key]) => keys.has(key))))
  }, [works])

  const pending = works.filter(work => !answers.get(work.key)?.settled)
  const asks = pending.slice(0, AT_ONCE).map(({ book, row, key }) => (
    <Ask key={key} uri={row.uri} book={book} answer={value => setAnswers(held => new Map(held).set(key, value))}/>
  ))
  const { releases, next } = useMemo(() => {
    const languages = [intl.locale, ...navigator.languages]
    const special = intl.formatMessage({ id: 'Special#a chapter with no number', defaultMessage: 'Special', description: 'a chapter with no number' })
    const dates = works.flatMap(work => {
      const media = answers.get(work.key)?.media
      return media ? listedDates(work, media, window, disabled, languages, special) : []
    })
    const sorted = [...new Map(dates.map(date => [date.key, date])).values()].sort((a, b) => a.at - b.at || a.title.localeCompare(b.title))
    return { releases: sorted.filter(release => release.at < end), next: sorted.find(release => release.at >= end) }
  }, [works, answers, start, end, disabled, intl])
  const unread = [...new Set([...books.unread, ...videos.unread])]
  const unanswered = books.incomplete || videos.incomplete || works.some(work => answers.get(work.key)?.incomplete)
  return {
    releases, next, asks, settled: ready && pending.length === 0,
    incomplete: incomplete || unanswered,
    failed: unanswered || unread.length > 0,
    waiting: books.waiting || videos.waiting,
    unread,
    more: more && !pending.length ? () => setPage({ scope, limit: limit + PAGE }) : undefined,
    held: works.length > 0,
  }
}
