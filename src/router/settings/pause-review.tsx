import type { AccountsProps } from './accounts'
import type { ReviewedTitle } from '../../tracking/pause-review'

import { css } from '@emotion/react'
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { useIntl } from 'react-intl'
import { useClient } from 'urql'

import { joinFacts } from '../../i18n'
import { watchDisabledSources } from '../../sources/disabled-sources'
import { PAUSE_LOCK } from '../../tracking/auto-pause'
import { readAutoPause, watchAutoPause } from '../../tracking/auto-pause-setting'
import { watchCompactPrefs } from '../../tracking/compact-prefs'
import { applyPauses, checkAndPause, reviewPauses } from '../../tracking/pause-review'
import { TERMS } from '../../tracking/terms'
import { namesSameWork } from '../home/modal-media'

const style = css`
  min-width: 0;
  font-size: 1.4rem;
  overflow-wrap: anywhere;
  .progress { display: flex; align-items: center; justify-content: space-between; gap: .6rem; }
  .progress button { flex-shrink: 0; }
  [role=status] { display: flex; flex-wrap: wrap; align-items: center; gap: .8rem; color: var(--stub-text, #fff); }
  .count { font-variant-numeric: tabular-nums; color: var(--stub-muted, #bbb); }
  .actions { margin-block-start: 1.2rem; }
  ul { list-style: none; max-height: min(40vh, 36rem); overflow-y: auto; padding: 0; margin: .6rem 0 0; }
  ul:focus-visible { outline: 2px solid currentColor; outline-offset: .2rem; }
  li { padding-block: 1rem; border-top: 1px solid var(--stub-edge, rgba(255,255,255,.12)); }
  li b { color: var(--stub-text, #fff); font-size: 1.5rem; }
  .change { display: flex; flex-wrap: wrap; justify-content: space-between; gap: .4rem 1rem; margin-block-start: .4rem; }
  .change span { min-width: 0; }
  .result {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: space-between;
    gap: .3rem 1rem;
    padding-block: .7rem;
  }
  .result b { font-size: 1.35rem; font-weight: 550; }
  .result .change { margin: 0; font-size: 1.25rem; gap: .3rem 1.2rem; color: var(--settings-muted); }
  .result [data-saved='false'] { color: var(--stub-error, #ffae99); }
  .success { color: var(--stub-ok, #84d9a1); }
  .warning { margin-block-start: .6rem; color: var(--stub-accent, #ffc488); }
`

type Phase = 'checking' | 'review' | 'saving' | 'done' | 'stopping' | 'stopped'

// The intent belongs to the button pressed. A later opt-in must not turn a preview into a writer.
export const PauseReview = ({ sites, close, gradual }: Pick<AccountsProps, 'sites'> & { close: () => void, gradual: boolean }) => {
  const intl = useIntl()
  const client = useClient()
  const [phase, setPhase] = useState<Phase>('checking')
  const [count, setCount] = useState('')
  const [titles, setTitles] = useState<ReviewedTitle[]>([])
  const [incomplete, setIncomplete] = useState(false)
  const [task] = useState(() => new AbortController())
  const saving = useRef<Promise<ReviewedTitle[]> | undefined>(undefined)
  const mounted = useRef(true)
  const cancel = useRef<HTMLButtonElement>(null)
  const { signal } = task
  const showCount = (value: number, total: number) => setCount(intl.formatNumber(value) + ' / ' + intl.formatNumber(total))
  const progress = (index: number, total: number) => showCount(index + 1, total)
  const stop = () => { setPhase('stopping'); task.abort() }
  const dismiss = () => { task.abort(); close() }

  useLayoutEffect(() => {
    cancel.current?.focus()
    const off = [sites.watch('anilist', dismiss), sites.watch('mal', dismiss), watchDisabledSources(dismiss), watchCompactPrefs(dismiss)]
    if (gradual) off.push(watchAutoPause(() => { if (!readAutoPause()) task.abort() }))
    return () => { mounted.current = false; task.abort(); for (const unsubscribe of off) unsubscribe() }
  }, [])
  useEffect(() => {
    // Hold the background writer's lock across the review, including the time the viewer
    // spends reading it. A different tab must not apply the entries under this list.
    const run = async () => {
      if (gradual) {
        const result = await checkAndPause(client, signal, showCount, title => {
          if (!mounted.current) return
          // A second tracker can arrive after the first one has already saved.
          setTitles(previous => {
            const prior = previous.find(entry => entry.medium === title.medium && namesSameWork(entry.row.uri, title.row.uri))
            if (!prior) return [title, ...previous]
            const targets = [...prior.targets, ...title.targets]
            return [{ ...title, targets }, ...previous.filter(entry => entry !== prior)]
          })
        })
        if (mounted.current) {
          setIncomplete(result.incomplete)
          setPhase(result.stopped ? 'stopped' : 'done')
        }
        return
      }
      const matches: ReviewedTitle[] = []
      // Publish a whole list in one render. Later matches keep their original order.
      let queued = false
      const result = await reviewPauses(client, signal, progress, (title, index) => {
        matches[index] = title
        if (queued) return
        queued = true
        queueMicrotask(() => {
          queued = false
          if (!signal.aborted) setTitles(matches.filter(Boolean))
        })
      })
      if (signal.aborted) return
      setIncomplete(result.incomplete)
      setPhase('review')
      if (matches.length) {
        await new Promise<void>(resolve => signal.addEventListener('abort', () => resolve(), { once: true }))
        // Closing the view can cancel further reads, but cannot recall a submitted edit.
        if (saving.current) await saving.current
      }
    }
    // Don't wait indefinitely for a preview left open in another tab.
    const check = navigator.locks
      ? navigator.locks.request(PAUSE_LOCK, { ifAvailable: true }, async lock => {
        if (!lock) { setIncomplete(true); setPhase('review'); return }
        if (mounted.current) await run()
      })
      : run()
    void check.catch(() => {
      if (!mounted.current) return
      if (!gradual) setTitles([])
      setIncomplete(true)
      setPhase(gradual ? 'done' : 'review')
    })
  }, [])

  const apply = async () => {
    if (saving.current || signal.aborted || phase !== 'review') return
    setPhase('saving')
    try {
      saving.current = applyPauses(client, titles, signal, progress)
      const results = await saving.current
      if (!signal.aborted) setTitles(results)
    } catch {
      if (!signal.aborted) setIncomplete(true)
    } finally {
      if (!signal.aborted) {
        setPhase('done')
        task.abort()
      }
    }
  }

  const checking = phase === 'checking'
  const busy = checking || phase === 'saving' || phase === 'stopping'
  const ready = !gradual && phase === 'review' && titles.length > 0
  const arrow = document.documentElement.dir === 'rtl' ? '←' : '→'
  const partial = intl.formatMessage({ id: 'Check incomplete', defaultMessage: 'Check incomplete' })
  const saved = titles.filter(title => title.targets.some(target => target.saved)).length
  const allSaved = phase === 'done' && titles.length > 0 && titles.every(title => title.targets.every(target => target.saved))
  const paused = intl.formatMessage(TERMS.VIDEO.statuses.PAUSED!)
  const heading = checking ? intl.formatMessage({ id: 'Checking…', defaultMessage: 'Checking…' })
    : busy ? intl.formatMessage({ id: 'Saving...', defaultMessage: 'Saving...' })
    : phase === 'stopped' ? intl.formatMessage({ id: 'Stopped', defaultMessage: 'Stopped' })
    : ready ? intl.formatMessage({ id: 'Titles to pause', defaultMessage: 'Titles to pause' })
    : !titles.length ? incomplete ? partial : intl.formatMessage({ id: 'No titles to pause', defaultMessage: 'No titles to pause' })
    : !allSaved ? intl.formatMessage({ id: 'Status', defaultMessage: 'Status' })
    : gradual ? paused : intl.formatMessage({ id: 'Saved', defaultMessage: 'Saved' })
  const closeButton = (
    <button type="button" className="secondary" ref={cancel} onClick={gradual && checking ? stop : dismiss}
      disabled={phase === 'saving' || phase === 'stopping'}>
      {gradual && busy ? intl.formatMessage({ id: 'Stop', defaultMessage: 'Stop' })
        : checking ? intl.formatMessage({ id: 'Cancel', defaultMessage: 'Cancel' })
        : intl.formatMessage({ id: 'Close', defaultMessage: 'Close' })}
    </button>
  )
  return (
    <div css={style} data-pause-review>
      <div className="progress">
        <div role="status">
          <strong>{heading}</strong>
          {busy || phase === 'stopped' ? <span className="count">{count}</span>
            : ready && <span className="count">{intl.formatNumber(titles.length)}</span>}
          {gradual && saved > 0 && <span className="success">{!allSaved && paused} {intl.formatNumber(saved)}</span>}
        </div>
        {gradual && closeButton}
      </div>
      {incomplete && titles.length > 0 && <div className="warning">{partial}</div>}
      {!!titles.length && <ul tabIndex={0} aria-label={heading}>
        {titles.map(({ row, medium, title, targets }) => (
          <li key={medium + row.uri} className={gradual ? 'result' : undefined}>
            <b dir="auto">{title}</b>
            <div className="change">
              {gradual || phase === 'done'
                ? targets.map(({ tracker, name, saved }) => <span key={tracker} data-saved={String(saved)}>
                  {joinFacts([name, saved ? intl.formatMessage(TERMS[medium].statuses.PAUSED!) : intl.formatMessage({ id: 'Not saved.', defaultMessage: 'Not saved.' })])}
                </span>)
                : <>
                  <span>{intl.formatMessage(TERMS[medium].statuses.WATCHING!)} {arrow} {intl.formatMessage(TERMS[medium].statuses.PAUSED!)}</span>
                  <span>{joinFacts(targets.map(({ name }) => name))}</span>
                </>}
            </div>
          </li>
        ))}
      </ul>}
      {!gradual && <div className="actions">
        {closeButton}
        {ready && <button type="button" onClick={() => void apply()}>
          {intl.formatMessage({ id: 'Pause listed titles', defaultMessage: 'Pause listed titles' })}
        </button>}
      </div>}
    </div>
  )
}
