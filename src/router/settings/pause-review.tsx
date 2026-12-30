import type { AccountsProps } from './accounts'
import type { ReviewedTitle } from '../../tracking/pause-review'

import { css } from '@emotion/react'
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { useIntl } from 'react-intl'
import { useClient } from 'urql'

import { joinFacts } from '../../i18n'
import { watchDisabledSources } from '../../sources/disabled-sources'
import { PAUSE_LOCK } from '../../tracking/auto-pause'
import { watchCompactPrefs } from '../../tracking/compact-prefs'
import { applyPauses, reviewPauses } from '../../tracking/pause-review'
import { TERMS } from '../../tracking/terms'

const style = css`
  min-width: 0;
  font-size: 1.4rem;
  overflow-wrap: anywhere;
  [role=status] { display: flex; flex-wrap: wrap; align-items: center; gap: .8rem; color: #fff; }
  .count { font-variant-numeric: tabular-nums; color: #bbb; }
  .actions { margin-block-start: 1.2rem; }
  ul { list-style: none; max-height: min(40vh, 36rem); overflow-y: auto; padding: 0; margin: .6rem 0 0; }
  ul:focus-visible { outline: 2px solid currentColor; outline-offset: .2rem; }
  li { padding-block: 1rem; border-top: 1px solid rgba(255,255,255,.12); }
  li b { color: #fff; font-size: 1.5rem; }
  .change { display: flex; flex-wrap: wrap; justify-content: space-between; gap: .4rem 1rem; margin-block-start: .4rem; }
  .change span { min-width: 0; }
  .warning { margin-block-start: .6rem; color: #ffc488; }
`

type Phase = 'checking' | 'review' | 'saving' | 'done'

/** Mounted only after Check now. Nothing is written until the viewer confirms the displayed list. */
export const PauseReview = ({ sites, close }: Pick<AccountsProps, 'sites'> & { close: () => void }) => {
  const intl = useIntl()
  const client = useClient()
  const [phase, setPhase] = useState<Phase>('checking')
  const [count, setCount] = useState('')
  const [titles, setTitles] = useState<ReviewedTitle[]>([])
  const [incomplete, setIncomplete] = useState(false)
  const [task] = useState(() => new AbortController())
  const saving = useRef(false)
  const cancel = useRef<HTMLButtonElement>(null)
  const { signal } = task
  const progress = (index: number, total: number) => setCount(intl.formatNumber(index + 1) + ' / ' + intl.formatNumber(total))
  const dismiss = () => { task.abort(); close() }

  useLayoutEffect(() => {
    cancel.current?.focus()
    const off = [sites.watch('anilist', dismiss), sites.watch('mal', dismiss), watchDisabledSources(dismiss), watchCompactPrefs(dismiss)]
    return () => { task.abort(); for (const stop of off) stop() }
  }, [])
  useEffect(() => {
    // Hold the background writer's lock across the review, including the time the viewer
    // spends reading it. A different tab must not apply the entries under this list.
    const run = async () => {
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
      if (matches.length) await new Promise<void>(resolve => signal.addEventListener('abort', () => resolve(), { once: true }))
    }
    // Don't wait indefinitely for a preview left open in another tab.
    const check = navigator.locks
      ? navigator.locks.request(PAUSE_LOCK, { ifAvailable: true }, async lock => {
        if (!lock) { setIncomplete(true); setPhase('review'); return }
        if (!signal.aborted) await run()
      })
      : run()
    void check.catch(() => {
      if (signal.aborted) return
      setTitles([])
      setIncomplete(true)
      setPhase('review')
    })
  }, [])

  const apply = async () => {
    if (saving.current || signal.aborted || phase !== 'review') return
    saving.current = true
    setPhase('saving')
    try {
      const results = await applyPauses(client, titles, signal, progress)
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
  const busy = checking || phase === 'saving'
  const ready = phase === 'review' && titles.length > 0
  const arrow = document.documentElement.dir === 'rtl' ? '←' : '→'
  const partial = intl.formatMessage({ id: 'Check incomplete', defaultMessage: 'Check incomplete' })
  const heading = checking ? intl.formatMessage({ id: 'Checking…', defaultMessage: 'Checking…' })
    : phase === 'saving' ? intl.formatMessage({ id: 'Saving...', defaultMessage: 'Saving...' })
    : phase === 'done' ? titles.every(title => title.targets.every(target => target.saved))
      ? intl.formatMessage({ id: 'Saved', defaultMessage: 'Saved' })
      : intl.formatMessage({ id: 'Status', defaultMessage: 'Status' })
    : ready ? intl.formatMessage({ id: 'Titles to pause', defaultMessage: 'Titles to pause' })
    : incomplete ? partial : intl.formatMessage({ id: 'No titles to pause', defaultMessage: 'No titles to pause' })
  return (
    <div css={style} data-pause-review>
      <div role="status">
        <strong>{heading}</strong>
        {busy ? <span className="count">{count}</span> : ready && <span className="count">{intl.formatNumber(titles.length)}</span>}
      </div>
      {incomplete && titles.length > 0 && <div className="warning">{partial}</div>}
      {!!titles.length && <ul tabIndex={0} aria-label={heading}>
        {titles.map(({ row, medium, title, targets }) => (
          <li key={medium + row.uri}>
            <b dir="auto">{title}</b>
            <div className="change">
              {phase === 'done'
                ? targets.map(({ tracker, name, saved }) => <span key={tracker}>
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
      <div className="actions">
        <button type="button" className="secondary" ref={cancel} onClick={dismiss} disabled={phase === 'saving'}>
          {checking ? intl.formatMessage({ id: 'Cancel', defaultMessage: 'Cancel' }) : intl.formatMessage({ id: 'Close', defaultMessage: 'Close' })}
        </button>
        {ready && <button type="button" onClick={() => void apply()}>
          {intl.formatMessage({ id: 'Pause listed titles', defaultMessage: 'Pause listed titles' })}
        </button>}
      </div>
    </div>
  )
}
