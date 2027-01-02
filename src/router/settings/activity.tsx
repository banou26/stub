import type { AccountsProps } from './accounts'

import { css } from '@emotion/react'
import { Download, Upload, Trash2 } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { useIntl } from 'react-intl'

import { wordsOfError } from '../../i18n'
import { siteAsks } from '../../site'
import { readDisabledSources, watchDisabledSources } from '../../sources/disabled-sources'
import { onTrackerAccountChange } from '../../tracking/fkn-cloud-live'
import { pauseTrackers } from '../../tracking/auto-pause'
import { readAutoPause, setAutoPause, watchAutoPause } from '../../tracking/auto-pause-setting'
import { useSetting } from '../../utils/use-setting'
import { ConfirmAction } from './confirm'
import { ListExport } from './list-export'
import { PauseReview } from './pause-review'
import { Switch } from './playback'

const layout = css`
  .automatic {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto auto;
    align-items: center;
    gap: .7rem 1.6rem;
    padding: 1.1rem var(--settings-pad);
  }
  .automatic label.switch {
    grid-column: 1 / -1;
    grid-row: 1;
    display: grid;
    grid-template-columns: subgrid;
    padding: 0;
    min-height: 3.4rem;
  }
  .automatic input { grid-column: -2; }
  .automatic > button { grid-column: 2; grid-row: 1; }
  .automatic small { display: block; margin-top: .2rem; font-size: 1.2rem; font-weight: 400; color: var(--settings-muted); }
  [data-pause-review] { grid-column: 1 / -1; padding-top: .6rem; }
  .history-actions {
    gap: .2rem 1rem;
    padding: .6rem var(--settings-pad);
    border-block-start: 1px solid var(--settings-line);
  }
  .history-actions > button.secondary {
    background: none;
    border: none;
    padding-inline: .6rem;
    font-weight: 500;
  }
  .history-actions > button:first-of-type { margin-inline-start: -.6rem; }
  .history-actions > button:last-child { margin-inline: auto -.6rem; color: var(--stub-error, #ff9c91); }
  .history-actions > button.secondary:hover:not(:disabled) { background: var(--stub-control, #ffffff0e); }
  & > .note { padding: .5rem var(--settings-pad) 1rem; }
  @container settings (max-width: 50rem) {
    .automatic { grid-template-columns: minmax(0, 1fr) auto; }
    .automatic > button { grid-column: 1 / -1; grid-row: auto; justify-self: start; }
    .history-actions { gap: 0 .6rem; padding-inline: calc(var(--settings-pad) - .6rem); }
    .history-actions > button:first-of-type, .history-actions > button:last-child { margin-inline: 0; }
    .history-actions > .confirm { margin-inline: .6rem; flex-basis: calc(100% - 1.2rem); }
  }
`

type Action = 'clear' | 'import' | 'enable' | 'disable'

const importAllowed = (sites: AccountsProps['sites']) =>
  siteAsks('anilist') && sites.isConnected('anilist') && !readDisabledSources().includes('anilist')

/** Personal tracker controls stay available when Social is offline or has no profile. */
export const ActivitySettings = ({ sites }: Pick<AccountsProps, 'sites'>) => {
  const intl = useIntl()
  const automatic = useSetting(readAutoPause, watchAutoPause)
  const [canImport, setCanImport] = useState(() => importAllowed(sites))
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState<Action>()
  const [review, setReview] = useState<'preview' | 'pause'>()
  const [exporting, setExporting] = useState(false)
  const exportButton = useRef<HTMLButtonElement>(null)
  const exportLabel = intl.formatMessage({ id: 'Export My list', defaultMessage: 'Export My list' })
  const check = useRef<HTMLButtonElement>(null)
  const returnFocus = useRef<'check' | 'export' | undefined>(undefined)
  useLayoutEffect(() => {
    if (returnFocus.current === 'check') check.current?.focus()
    if (returnFocus.current === 'export') exportButton.current?.focus()
    returnFocus.current = undefined
  }, [review, exporting])
  const [version, setVersion] = useState(0)
  const pending = useRef<{ action: Action, task: AbortController } | null>(null)
  const saved = intl.formatMessage({ id: 'Saved', defaultMessage: 'Saved' })
  const saving = intl.formatMessage({ id: 'Saving...', defaultMessage: 'Saving...' })
  const clear = intl.formatMessage({ id: 'Clear history', defaultMessage: 'Clear history' })

  useEffect(() => {
    const cancel = () => {
      pending.current?.task.abort()
      pending.current = null
      setReview(undefined)
      setExporting(false)
      setBusy(undefined)
      setStatus('')
    }
    const checkSource = () => {
      const allowed = importAllowed(sites)
      if (!allowed && pending.current?.action === 'import') cancel()
      setCanImport(allowed)
    }
    const stop = sites.watch('anilist', () => {
      if (pending.current?.action === 'import') cancel()
      checkSource()
    })
    const unsubscribe = watchDisabledSources(checkSource)
    checkSource()
    const account = onTrackerAccountChange(change => {
      setExporting(false)
      if (change?.switched === false) return
      cancel()
      setVersion(n => n + 1)
      checkSource()
    }).catch(() => undefined)
    return () => {
      pending.current?.task.abort()
      pending.current = null
      stop()
      unsubscribe()
      void account.then(off => off?.())
    }
  }, [sites])

  const run = async (action: Action) => {
    if (pending.current) return
    const task = new AbortController()
    pending.current = { action, task }
    setBusy(action)
    setStatus('')
    try {
      if (action === 'enable' || action === 'disable') {
        await setAutoPause(action === 'enable')
        if (!task.signal.aborted) setStatus(saved)
        return
      }
      const worker = await import('../../worker')
      const device = await worker.trackingDevice()
      task.signal.throwIfAborted()
      if (action === 'clear') await worker.clearTrackingHistory(device)
      else {
        const { readAniListHistory } = await import('../../tracking/import-history')
        const { sessionResolvers } = await import('../../tracking/site-sessions')
        task.signal.throwIfAborted()
        if (!importAllowed(sites)) throw new Error()
        sites.requestLists?.(['anilist'])
        const rows = await readAniListHistory(sessionResolvers, task.signal)
        task.signal.throwIfAborted()
        if (!importAllowed(sites)) throw new Error()
        const count = await worker.importTrackingHistory(device, rows)
        if (!task.signal.aborted) setStatus(intl.formatMessage({ id: '{count, plural, one {# change imported} other {# changes imported}}', defaultMessage: '{count, plural, one {# change imported} other {# changes imported}}' }, { count }))
        return
      }
      if (!task.signal.aborted) setStatus(saved)
    } catch (error) {
      if (!task.signal.aborted) setStatus(wordsOfError(error, intl.formatMessage({ id: 'Not saved.', defaultMessage: 'Not saved.' })))
    } finally {
      if (pending.current?.task === task) {
        pending.current = null
        setBusy(undefined)
      }
    }
  }

  return (
    <div css={layout} data-setting="tracking-activity">
      <div className="automatic">
        <Switch on={automatic} set={on => {
          if (review === 'preview') setReview(undefined)
          void run(on ? 'enable' : 'disable')
        }} disabled={!!busy || exporting}>
          <span>{intl.formatMessage({ id: 'Pause inactive titles after one month', defaultMessage: 'Pause inactive titles after one month' })}
            <small>{['Stub', 'AniList', 'MyAnimeList'].join(' · ')}</small></span>
        </Switch>
        {review
          ? <PauseReview gradual={review === 'pause'} sites={sites} close={() => { returnFocus.current = 'check'; setReview(undefined) }}/>
          : <button type="button" className="secondary" disabled={!!busy || exporting} ref={check}
            onClick={() => { sites.requestLists?.([...pauseTrackers]); setStatus(''); setReview(automatic ? 'pause' : 'preview') }}>
            {automatic ? intl.formatMessage({ id: 'Check and pause', defaultMessage: 'Check and pause' })
              : intl.formatMessage({ id: 'Check now', defaultMessage: 'Check now' })}
          </button>}
      </div>
      {exporting ? <ListExport sites={sites} label={exportLabel} close={() => { returnFocus.current = 'export'; setExporting(false) }}/>
        : <div className="actions history-actions">
          <button type="button" className="secondary" ref={exportButton} disabled={!!busy || !!review}
            onClick={() => { setStatus(''); setExporting(true) }}><Download size={15} aria-hidden="true"/>{exportLabel}</button>
          {canImport && <button type="button" disabled={!!busy || review === 'pause'} className="secondary" onClick={() => void run('import')}>
            <Upload size={15} aria-hidden="true"/>
            {intl.formatMessage({ id: 'Import AniList history', defaultMessage: 'Import AniList history' })}
          </button>}
          {(review === 'pause' || (busy && busy !== 'clear')) ? <button type="button" className="secondary" disabled><Trash2 size={15} aria-hidden="true"/>{clear}</button>
            : <ConfirmAction key={version} icon={<Trash2 size={15} aria-hidden="true"/>} label={clear} confirmLabel={clear} busyLabel={saving}
              question={intl.formatMessage({ id: 'Clear Stub’s watch and reading history? Your lists stay unchanged.', defaultMessage: 'Clear Stub’s watch and reading history? Your lists stay unchanged.' })}
              onConfirm={() => run('clear')}/>}
        </div>}
      {(status || busy) && <p className="note" role="status">{busy ? saving : status}</p>}
    </div>
  )
}
