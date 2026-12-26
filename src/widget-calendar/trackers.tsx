import type { IntlShape } from 'react-intl'
import type { FknBackend } from '../utils/fkn-backend'
import type { TrackerId, TrackerRow } from './trackers-data'

import { shell } from '@fkn/lib'
import { ChevronLeft, ExternalLink } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { useIntl } from 'react-intl'

import OriginIcon from '../components/origin-icon'
import { wordsOf } from '../i18n'
import { siteAsks } from '../site'
import { readDisabledSources, watchDisabledSources } from '../sources/disabled-sources'
import { firstPermissions } from '../tracking/permission-batch'
import { isSiteConnected, retryTrackerPermission, usesAccountSession, watchSite } from '../tracking/site-sessions'
import { detectBackend, hasNativeWindow } from '../utils/fkn-backend'
import { useSetting } from '../utils/use-setting'
import { useTrackerLists } from './tracker-lists'
import { booksAlone, TRACKERS, trackerRows } from './trackers-data'

const watchConnections = (listener: () => void) => {
  const stop = TRACKERS.map(id => watchSite(id, listener))
  return () => stop.forEach(unsubscribe => unsubscribe())
}

/** Follow the same connections as the list reader. Only the tracker response establishes a signed-in state. */
export const useConnected = (): (id: TrackerId) => boolean => {
  const sites = useSetting(() => TRACKERS.filter(isSiteConnected), watchConnections)
  return id => sites.includes(id)
}

// Older Home versions do not advertise support for opening links into Stub.
let opens: Promise<boolean> | undefined
const opensLink = () => opens ??= shell.widget()
  .then(info => Boolean(info?.opens?.includes('link')), () => false)

let backend: Promise<FknBackend> | undefined

/** What the app's Settings offers here, and whether Home opens a link to it: until both are known, no control is drawn. */
const useReach = () => {
  const [reach, setReach] = useState<{ backend?: FknBackend, link: boolean }>({ link: false })
  useEffect(() => {
    let live = true
    void Promise.all([backend ??= detectBackend(), opensLink()]).then(([found, link]) => { if (live) setReach({ backend: found, link }) })
    return () => { live = false }
  }, [])
  return reach
}

/** The page's rows (trackerRows), from the lists a calendar of `categories` reads and the sessions on this device. */
const useTrackerRows = (categories: readonly string[], found?: FknBackend) => {
  const books = booksAlone(categories)
  const lists = useTrackerLists(books)
  const connected = useConnected()
  const disabled = useSetting(readDisabledSources, watchDisabledSources)
  return trackerRows({
    lists, connected, simkl: !disabled.includes('simkl'), books, asks: siteAsks, backend: found,
    nativeWindow: found === 'extension' && hasNativeWindow(), usesAccount: usesAccountSession,
  })
}

const stateWords = (intl: IntlShape, row: TrackerRow) => {
  switch (row.state) {
    case 'not-connected': return intl.formatMessage({ id: 'Not connected', defaultMessage: 'Not connected' })
    case 'loading': return intl.formatMessage({ id: 'Trackers loading', defaultMessage: 'Trackers loading' })
    case 'signed-out': return intl.formatMessage({ id: 'Signed out', defaultMessage: 'Signed out' })
    case 'signed-in': return intl.formatMessage({ id: 'Signed in', defaultMessage: 'Signed in' })
    case 'unread': return intl.formatMessage({ id: 'Could not read the list on {name}', defaultMessage: 'Could not read the list on {name}' }, { name: row.name })
    case 'account': return <bdi>{wordsOf(row.account!)}</bdi>
  }
}

const controlWords = (intl: IntlShape, control: NonNullable<TrackerRow['control']>) =>
  control === 'connect' ? intl.formatMessage({ id: 'Connect', defaultMessage: 'Connect' })
  : intl.formatMessage({ id: 'Sign in', defaultMessage: 'Sign in' })

/**
 * A tracker: its mark, its name and where it stands, and where Home opens a link, the app card's own control: a real
 * link, relative to the widget's own origin, to that tracker's card in the app's Settings, in a new tab, named by its
 * word and the tracker's name. It opens nothing by itself: the sign-in stays the app's.
 */
const Tracker = ({ row, link }: { row: TrackerRow, link: boolean }) => {
  const intl = useIntl()
  const name = `tracker-${row.id}`
  const [asking, setAsking] = useState(false)
  const deferred = useSetting(() => firstPermissions.deferred(row.id), listener => firstPermissions.watch(row.id, listener))
  const retry = row.id !== 'stub' && row.state !== 'not-connected' && deferred ? row.id : undefined
  return (
    <li className="tracker" data-tracker={row.id}>
      <div className="row">
        <span className="mark"><OriginIcon icon={row.icon} name={row.name}/></span>
        <span className="rest">
          <span className="who">
            <bdi className="name" id={name}>{row.name}</bdi>
            <span className="state">{stateWords(intl, retry ? { ...row, state: 'unread' } : row)}</span>
          </span>
          {retry ? (
            <button type="button" className="open" disabled={asking} aria-labelledby={`${name}-do ${name}`} onClick={() => {
              setAsking(true)
              void retryTrackerPermission(retry).finally(() => setAsking(false))
            }}>
              <span id={`${name}-do`}>{intl.formatMessage({ id: 'Retry', defaultMessage: 'Retry' })}</span>
            </button>
          ) : link && row.control && (
            <a className="open" href={`/settings?source=${row.id}#sources`} target="_blank" rel="noreferrer" aria-labelledby={`${name}-do ${name}`}>
              <span id={`${name}-do`}>{controlWords(intl, row.control)}</span>
              <ExternalLink aria-hidden="true"/>
            </a>
          )}
        </span>
      </div>
    </li>
  )
}

/**
 * The settings' second page: Settings to go back to them, the heading, and a row for each tracker My list reads for the
 * saved `categories` and Stub's own list (Tracker). It takes the focus on its back button as it opens.
 */
export const TrackersPage = ({ back, categories }: { back: () => void, categories: readonly string[] }) => {
  const intl = useIntl()
  const reach = useReach()
  const rows = useTrackerRows(categories, reach.backend)
  const button = useRef<HTMLButtonElement>(null)
  // in a frame too short for both, the whole panel scrolls, and it opens the page at its top, where the way back is
  useLayoutEffect(() => {
    button.current?.focus({ preventScroll: true })
    button.current?.scrollIntoView({ block: 'nearest' })
  }, [])
  return (
    <>
      <div className="page-head">
        <button type="button" className="back" ref={button} onClick={back}>
          <ChevronLeft aria-hidden="true"/>{intl.formatMessage({ id: 'Settings', defaultMessage: 'Settings' })}
        </button>
        <h2 id="trackers-title">{intl.formatMessage({ id: 'Trackers', defaultMessage: 'Trackers' })}</h2>
      </div>
      <div className="fields">
        <ul className="trackers" aria-labelledby="trackers-title">
          {rows.map(row => <Tracker key={row.id} row={row} link={reach.link}/>)}
        </ul>
      </div>
    </>
  )
}
