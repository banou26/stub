import type { Pick, Summed } from './recommended'

import { useEffect, useMemo, useState } from 'preact/hooks'
import { useIntl } from 'react-intl'
import { useSubscription } from 'urql'
import { Link } from 'wouter'

import { getRoutePath, Route } from '../path'
import MediaTitle from '../../components/media-title'
import { kindLabel } from '../../components/kind-tag'
import { VIEWER_LISTS } from '../../components/viewer-lists-query'
import { anilistTitles } from '../../sources/anilist/titles'
import { readDisabledSources, watchDisabledSources } from '../../sources/disabled-sources'
import { useSetting } from '../../utils/use-setting'
import { toAggregatedUri } from '../../utils/uri'
import { browserFetch } from '../../worker/browser-fetch'
import { joinFacts } from '../../i18n'
import { askRecommended, forgetKept, keep, readKept, seedsOf, shownPicks } from './recommended'

const cardOf = (pick: Pick) => {
  const uri = toAggregatedUri([`anilist:${pick.id}`, ...pick.idMal ? [`mal:${pick.idMal}` as const] : []])
  const titles = anilistTitles(pick.title)
  return {
    _id: uri,
    uri,
    type: pick.format,
    titles: titles.length ? titles : [{ title: uri, language: 'und' }],
    covers: pick.coverImage?.large ? [{ url: pick.coverImage.large, color: pick.coverImage.color }] : [],
    shortDescriptions: [],
    trailers: [],
  }
}

const disabled = () => readDisabledSources().includes('anilist')

/** Mounted only while For you is open. Keep a response tied to its own shows, even during account changes. */
const useRecommended = () => {
  const off = useSetting(disabled, watchDisabledSources)
  const [{ data, error }, reload] = useSubscription({ query: VIEWER_LISTS, pause: off })
  const lists = data?.viewerLists
  const works = lists && !lists.lists.some(list => list.state === 'LOADING') ? lists.rows : undefined
  const seeds = useMemo(() => works && !off ? seedsOf(works) : [], [works, off])
  const key = seeds.join()
  const [answer, setAnswer] = useState<{ key: string, picks?: Summed }>()
  const [attempt, retry] = useState(0)
  useEffect(() => {
    if (off || (works && !key)) {
      setAnswer(undefined)
      forgetKept()
      return
    }
    if (!works || !key) return
    const kept = readKept(seeds, Date.now())
    if (kept) return setAnswer({ key, picks: kept })
    const controller = new AbortController()
    setAnswer(undefined)
    void askRecommended(seeds, works, browserFetch, controller.signal).then(picks => {
      if (controller.signal.aborted) return
      keep(seeds, picks, Date.now())
      setAnswer({ key, picks })
    }, () => {
      if (!controller.signal.aborted) setAnswer({ key })
    })
    return () => controller.abort()
  }, [key, off, Boolean(works), attempt])
  const current = answer?.key === key ? answer : undefined
  const cards = useMemo(() => current?.picks && works ? shownPicks(current.picks, works).map(({ pick }) => cardOf(pick)) : [], [current, works])
  return {
    cards, off,
    failed: Boolean(error || (current && !current.picks)),
    loading: !works || Boolean(key && !current),
    again: () => error ? reload() : retry(value => value + 1),
  }
}

/** One set of picks for the optional poster row and the full Search grid. */
const Recommended = ({ renderRow }: { renderRow?: (cards: ReturnType<typeof cardOf>[]) => JSX.Element }) => {
  const intl = useIntl()
  const { cards, off, failed, loading, again } = useRecommended()
  if (!cards.length) return (
    <div className="status" role="status">
      {off ? <Link to={getRoutePath(Route.SETTINGS) + '#sources'}>{joinFacts(['AniList', intl.formatMessage({ id: 'Sources', defaultMessage: 'Sources' })])}</Link>
        : failed ? <button type="button" onClick={again}>{intl.formatMessage({ id: 'Retry', defaultMessage: 'Retry' })}</button>
        : loading ? intl.formatMessage({ id: 'Loading...', defaultMessage: 'Loading...' })
        : intl.formatMessage({ id: 'No results found.', defaultMessage: 'No results found.' })}
    </div>
  )
  if (renderRow) return renderRow(cards)
  return (
    <div className="grid">
      {cards.map(media => (
        <MediaTitle key={media.uri} media={media} kind={kindLabel(media)} ellipsis={false}
          to={getRoutePath(Route.MEDIA, { uri: media.uri, name: media.titles[0]?.title })}/>
      ))}
    </div>
  )
}

export default Recommended
