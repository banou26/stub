import type { AccountsProps } from './accounts'

import { useEffect, useRef, useState } from 'preact/hooks'
import { useIntl } from 'react-intl'

import { siteAsks } from '../../site'
import { readDisabledSources, watchDisabledSources } from '../../sources/disabled-sources'
import { onTrackerAccountChange } from '../../tracking/fkn-cloud-live'
import { ConfirmAction } from './confirm'

type Action = 'clear' | 'import'

const importAllowed = (sites: AccountsProps['sites']) =>
  siteAsks('anilist') && sites.isConnected('anilist') && !readDisabledSources().includes('anilist')

/** Personal tracker controls stay available when Social is offline or has no profile. */
export const ActivitySettings = ({ sites }: Pick<AccountsProps, 'sites'>) => {
  const intl = useIntl()
  const [canImport, setCanImport] = useState(() => importAllowed(sites))
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState<Action>()
  const [version, setVersion] = useState(0)
  const pending = useRef<{ action: Action, task: AbortController } | null>(null)
  const saved = intl.formatMessage({ id: 'Saved', defaultMessage: 'Saved' })
  const saving = intl.formatMessage({ id: 'Saving...', defaultMessage: 'Saving...' })
  const clear = intl.formatMessage({ id: 'Clear history', defaultMessage: 'Clear history' })

  useEffect(() => {
    const cancel = () => {
      pending.current?.task.abort()
      pending.current = null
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
      const worker = await import('../../worker')
      const device = await worker.trackingDevice()
      task.signal.throwIfAborted()
      if (action === 'clear') await worker.clearTrackingHistory(device)
      else {
        const { readAniListHistory } = await import('../../tracking/import-history')
        const { sessionResolvers } = await import('../../tracking/site-sessions')
        task.signal.throwIfAborted()
        if (!importAllowed(sites)) throw new Error()
        const rows = await readAniListHistory(sessionResolvers, task.signal)
        task.signal.throwIfAborted()
        if (!importAllowed(sites)) throw new Error()
        const count = await worker.importTrackingHistory(device, rows)
        if (!task.signal.aborted) setStatus(intl.formatMessage({ id: '{count, plural, one {# change imported} other {# changes imported}}', defaultMessage: '{count, plural, one {# change imported} other {# changes imported}}' }, { count }))
        return
      }
      if (!task.signal.aborted) setStatus(saved)
    } catch {
      if (!task.signal.aborted) setStatus(intl.formatMessage({ id: 'Not saved.', defaultMessage: 'Not saved.' }))
    } finally {
      if (pending.current?.task === task) {
        pending.current = null
        setBusy(undefined)
      }
    }
  }

  return (
    <div className="row" data-setting="tracking-activity">
      <div className="actions">
        {canImport && <button type="button" disabled={!!busy} className="secondary" onClick={() => void run('import')}>
          {intl.formatMessage({ id: 'Import AniList history', defaultMessage: 'Import AniList history' })}
        </button>}
        {busy === 'import' ? <button type="button" className="secondary" disabled>{clear}</button>
          : <ConfirmAction key={version} label={clear} confirmLabel={clear} busyLabel={saving}
            question={intl.formatMessage({ id: 'Clear Stub’s watch and reading history? Your lists stay unchanged.', defaultMessage: 'Clear Stub’s watch and reading history? Your lists stay unchanged.' })}
            onConfirm={() => run('clear')}/>}
      </div>
      {(status || busy) && <p className="note" role="status">{busy ? saving : status}</p>}
    </div>
  )
}
