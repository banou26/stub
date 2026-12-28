import { css } from '@emotion/react'
import { ChevronLeft } from 'lucide-react'
import { useLayoutEffect, useRef, useState } from 'preact/hooks'
import { useIntl } from 'react-intl'
import { useLocation } from 'wouter'

import { wordsOfError } from '../../i18n'
import { onTrackerAccountChange, unlockTracker } from '../../tracking/fkn-cloud-live'
import type { YearAnswer } from '../../tracking/rewind-session'
import { getRoutePath, Route } from '../path'
import { RewindCovers, takeCovers } from './cached-cover'
import { RewindView } from './view'

const style = css`
  padding: calc(var(--stub-header-height) + 2rem) clamp(1.2rem, 4vw, 4.8rem) 5rem;
  color: white;
  .heading, .state { max-width: 112rem; margin-inline: auto; }
  .heading { display: flex; align-items: center; gap: 1.6rem; margin-block-end: 1.6rem; }
  h1 { font-size: 2.4rem; letter-spacing: -.03em; overflow-wrap: anywhere; }
  .state { padding-block: 6rem; font-size: 1.6rem; text-align: center; }
  button { background: transparent; border: none; color: inherit; cursor: pointer; font: inherit; }
  .heading button { display: grid; place-items: center; width: 4.4rem; height: 4.4rem; flex-shrink: 0; border-radius: 50%; }
  .heading button:dir(rtl) svg { transform: scaleX(-1); }
  .heading button:hover { background: #ffffff1c; }
  button:focus-visible { outline: 2px solid currentColor; outline-offset: 2px; }
  .state button { margin-block-start: 2rem; padding: 1rem 2rem; background: white; color: #171717; border-radius: .5rem; }
`

type Page = YearAnswer | { state: 'loading' } | { state: 'unavailable', reason: string }
type Worker = typeof import('../../worker')
type Connection = Awaited<ReturnType<Worker['openRewind']>>
const zone = () => new Intl.DateTimeFormat().resolvedOptions().timeZone + ':' + new Date().getFullYear()

/** No filter, year or data is kept in the URL or browser storage. */
export default function RewindPage() {
  const intl = useIntl()
  const [, navigate] = useLocation()
  const [covers] = useState(() => takeCovers() ?? new Map<string, HTMLImageElement>())
  const [page, setPage] = useState<Page>({ state: 'loading' })
  const select = useRef<(year?: number) => void>(() => {})
  const [attempt, retry] = useState(0)
  const unloaded = intl.formatMessage({ id: 'Could not load history', defaultMessage: 'Could not load history' })

  useLayoutEffect(() => {
    let mounted = true
    let connection: Connection | undefined
    let generation = 0
    let selected: number | undefined
    let calendar = zone()
    const reset = () => {
      generation++
      setPage({ state: 'loading' })
    }
    const load = async (year?: number) => {
      if (!mounted || !connection || document.hidden) return
      const request = ++generation
      const active = () => mounted && generation === request && !document.hidden
      try {
        const answer = await connection.read(year)
        if (!active()) return
        if (answer.state === 'ready') {
          if (!await connection.current(answer.revision) || !active()) return
          selected = answer.data.year
          if (answer.data.firstAt == null) covers.clear()
        } else if (answer.state !== 'stale') covers.clear()
        if (answer.state !== 'stale') setPage(answer)
      } catch {
        if (active()) {
          covers.clear()
          setPage({ state: 'unavailable' })
        }
      }
    }
    select.current = year => { void load(year) }

    const refresh = () => {
      if (!mounted) return
      reset()
      void load(selected)
    }
    const account = onTrackerAccountChange(change => {
      if (!mounted) return
      // A refresh of the same journal may finish after navigating from My list.
      // Drop decoded artwork only on a switch, failed read, lock or clear.
      if (change?.switched !== false) {
        covers.clear()
        selected = undefined
      }
      refresh()
    }).catch(() => undefined)
    const start = async () => {
      const worker = await import('../../worker')
      if (!mounted) return
      const opened = await worker.openRewind(async () => refresh())
      if (!mounted) { await opened.close(); return }
      connection = opened
      await load()
    }
    void start().catch(error => { if (mounted) setPage({ state: 'unavailable', reason: wordsOfError(error, unloaded) }) })
    const check = () => {
      const next = zone()
      if (calendar !== next) { calendar = next; refresh() }
    }
    const timer = setInterval(check, 30_000)
    document.addEventListener('visibilitychange', refresh)
    window.addEventListener('focus', check)
    window.addEventListener('pagehide', reset)
    return () => {
      mounted = false
      generation++
      clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
      window.removeEventListener('focus', check)
      window.removeEventListener('pagehide', reset)
      void account.then(off => off?.())
      void connection?.close().catch(() => {})
    }
  }, [attempt, covers])

  const locked = page.state === 'locked'
  const failed = page.state === 'unavailable'
  const back = () => {
    if (history.state?.fromStubList === true) history.back()
    else navigate(getRoutePath(Route.LIST), { replace: true })
  }
  const again = async () => {
    if (locked && !await unlockTracker()) return
    setPage({ state: 'loading' })
    await import('../../worker').then(worker => worker.trackerCheck()).catch(() => {})
    retry(n => n + 1)
  }
  return (
    <div css={style}>
      <div className="heading">
        <button aria-label={intl.formatMessage({ id: 'Back', defaultMessage: 'Back' })} onClick={back}><ChevronLeft aria-hidden="true"/></button>
        <h1>{intl.formatMessage({ id: 'Rewind', defaultMessage: 'Rewind' })}</h1>
      </div>
      {page.state === 'ready' ? (
        <RewindCovers.Provider value={covers}>
          <RewindView data={page.data} onYear={year => select.current(year)}/>
        </RewindCovers.Provider>
      ) : (
        <div className="state" role="status">
          <p>{locked ? intl.formatMessage({ id: "The FKN account's storage is locked on this device", defaultMessage: "The FKN account's storage is locked on this device" })
            : failed ? 'reason' in page ? page.reason : unloaded
            : intl.formatMessage({ id: 'Loading...', defaultMessage: 'Loading...' })}</p>
          {(locked || failed) && <button onClick={() => void again()}>{locked
            ? intl.formatMessage({ id: 'Unlock', defaultMessage: 'Unlock' })
            : intl.formatMessage({ id: 'Retry', defaultMessage: 'Retry' })}</button>}
        </div>
      )}
    </div>
  )
}
