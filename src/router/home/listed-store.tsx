import type { NewEpisodesReleasesSubscription, ViewerListsSubscription } from '../../generated/graphql'

import { useEffect, useMemo, useState } from 'preact/hooks'
import { useSubscription } from 'urql'

import { VIEWER_LISTS } from '../../components/viewer-lists-query'
import { gql } from '../../generated'
import { useNow } from '../../utils/use-now'
import { askedOfStore } from './new-episodes'

/** What stub's merged data says is out of one work: the fields `unreleasedEpisodes` reads. */
export const RELEASES = gql(`
  subscription NewEpisodesReleases($input: MediaInput!) {
    media(input: $input) {
      _id
      uri
      status
      settled
      type
      categories
      covers { url }
      studios
      handles { node { _id origin } }
      episodeCount
      nextAiringEpisode { episodeNumber airingAt }
      episodes {
        _id
        episodeNumber
        runtime
        releaseDate
        handles { relation node { _id uri origin releaseDate } }
      }
    }
  }
`)

type Answer = NonNullable<NewEpisodesReleasesSubscription['media']>
type Row = NonNullable<ViewerListsSubscription['viewerLists']>['rows'][number]

/** Asks stub's merged data what is out of one work, and hands each answer to `onAnswer`. */
const StoreAsk = ({ uri, onAnswer, skip }: {
  uri: string, onAnswer: (uri: string, media: Answer) => void, skip?: (uri: string) => void
}) => {
  const [{ data, error }] = useSubscription({ query: RELEASES, variables: { input: { uri } } })
  const media = data?.media
  useEffect(() => {
    if (media) onAnswer(uri, media)
    else if (error || media === null) skip?.(uri)
  }, [media, error])
  useEffect(() => {
    if (!skip) return
    const timer = setTimeout(() => skip(uri), 45_000)
    return () => clearTimeout(timer)
  }, [uri, !!skip])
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
export const useListedStore = (pause = false, include?: (row: Row) => boolean, includeOlder = false) => {
  const now = new Date(useNow())
  const [{ data, error }] = useSubscription({ query: VIEWER_LISTS, pause })
  const [stored, setStored] = useState<Record<string, Answer>>({})
  const listed = data?.viewerLists?.rows
  const rows = useMemo(() => pause || !listed ? [] : include ? listed.filter(include) : listed, [pause, listed, include])
  const recent = useMemo(() => askedOfStore(rows, now), [rows])
  // With auto-pause on, Continue also shows older Watching titles. Look up missing
  // release dates one at a time, without starting those requests for the calendar.
  const [skipped, setSkipped] = useState(new Set<string>())
  const skip = (uri: string) => setSkipped(previous => new Set(previous).add(uri))
  const older = useMemo(() => {
    if (!includeOlder) return []
    const known = new Set(recent)
    return askedOfStore(rows, now, true).filter(row => !known.has(row))
  }, [rows, recent, includeOlder])
  const next = older.find(row => !skipped.has(row.uri) && !stored[row.uri]?.settled)
  const asked = next ? [...recent, next] : recent
  // settled once stays settled: a source joining later turns it false again (see useSettledOnce)
  const onAnswer = (uri: string, media: Answer) => setStored(held => ({ ...held, [uri]: { ...media, settled: media.settled || held[uri]?.settled } }))
  const lists = data?.viewerLists?.lists
  const listsReady = !!data && !lists?.some(list => list.state === 'LOADING')
  // a first answer can come before the sources that list the episodes, so an asked work is read until it settles
  const asking = asked.some(row => !stored[row.uri]?.settled)
  return {
    now: now.getTime(),
    rows,
    stored,
    asks: asked.map(row => <StoreAsk key={row.uri} uri={row.uri} onAnswer={onAnswer} skip={row === next ? skip : undefined}/>),
    lists,
    error,
    asking,
    listsReady,
    reading: !listsReady || asking,
  }
}
