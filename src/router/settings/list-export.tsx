import type { AccountsProps } from './accounts'
import type { ExportTracker } from '../../tracking/list-export'

import { css } from '@emotion/react'
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { useIntl } from 'react-intl'

import { siteAsks } from '../../site'
import { readDisabledSources, watchDisabledSources } from '../../sources/disabled-sources'
import { CALENDAR_TRACKERS, TRACKER_NAMES, type CalendarTracker } from '../../tracking/account-trackers'
import { downloadFile } from '../../utils/download-file'

const style = css`
  min-width: 0;
  margin: 0;
  padding: 1.2rem 1.6rem;
  border: 1px solid #ffffff30;
  border-radius: .8rem;
  legend { padding-inline: .4rem; font-size: 1.6rem; font-weight: 600; color: #fff; }
  label { display: flex; align-items: center; gap: .9rem; min-height: 4rem; font-size: 1.5rem; cursor: pointer; }
  input { width: 1.8rem; height: 1.8rem; accent-color: #f47521; }
  .history { margin-inline-start: 2.7rem; }
  .actions { margin-block-start: 1rem; }
  button { min-height: 4rem; overflow-wrap: anywhere; }
  .note { margin-block-start: .8rem; font-size: 1.4rem; }
`

/** Opening the choices reads only local connection flags. No list is requested until Download. */
export const ListExport = ({ sites, label, close }: Pick<AccountsProps, 'sites'> & { label: string, close: () => void }) => {
  const intl = useIntl()
  const available = () => {
    const disabled = readDisabledSources()
    return CALENDAR_TRACKERS.filter(id => siteAsks(id) && !disabled.includes(id) && sites.isConnected(id))
  }
  const [connected, setConnected] = useState(available)
  const [selected, setSelected] = useState<ExportTracker[]>(['stub'])
  const [history, setHistory] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const pending = useRef<AbortController | undefined>(undefined)
  const first = useRef<HTMLInputElement>(null)
  const failed = intl.formatMessage({ id: 'Could not download file.', defaultMessage: 'Could not download file.' })

  useLayoutEffect(() => {
    first.current?.focus()
    return () => pending.current?.abort()
  }, [])
  useEffect(() => {
    const update = (changed?: CalendarTracker) => {
      const next = available()
      setConnected(next)
      const keep = (id: ExportTracker) => id === 'stub' || (next.includes(id) && changed !== id)
      if (selected.every(keep)) return
      pending.current?.abort()
      pending.current = undefined
      setBusy(false)
      setSelected(selected.filter(keep))
      setError(failed)
    }
    const stops = CALENDAR_TRACKERS.map(id => sites.watch(id, () => update(id)))
    const stop = watchDisabledSources(() => update())
    const cancel = () => { pending.current?.abort(); close() }
    window.addEventListener('pagehide', cancel)
    return () => {
      window.removeEventListener('pagehide', cancel)
      stop()
      for (const off of stops) off()
    }
  }, [sites, selected])

  const save = async () => {
    if (pending.current || !selected.length) return
    const task = new AbortController()
    pending.current = task
    const { signal } = task
    setBusy(true)
    setError('')
    try {
      const { exportList } = await import('../../worker')
      signal.throwIfAborted()
      const usable = () => {
        const live = available()
        return selected.every(id => id === 'stub' || live.includes(id))
      }
      if (!usable()) return setError(failed)
      const result = await exportList({ trackers: selected, history: history && selected.includes('stub') }, signal)
      if (signal.aborted) return
      if (result.state === 'locked') return setError(intl.formatMessage({
        id: "The FKN account's storage is locked on this device", defaultMessage: "The FKN account's storage is locked on this device",
      }))
      if (result.state === 'missing') return setError(intl.formatMessage({
        id: 'Could not read the list on {name}', defaultMessage: 'Could not read the list on {name}',
      }, { name: TRACKER_NAMES[result.tracker] }))
      if (result.state !== 'ready' || !usable()) return setError(failed)
      downloadFile('stub-list.json', new Blob([result.json], { type: 'application/json' }))
      close()
    } catch {
      if (!signal.aborted) setError(failed)
    } finally {
      if (pending.current === task) {
        pending.current = undefined
        if (!signal.aborted) setBusy(false)
      }
    }
  }
  const tracker = (id: ExportTracker) => (
    <label key={id}>
      <input type="checkbox" ref={id === 'stub' ? first : undefined} checked={selected.includes(id)} disabled={busy}
        onChange={event => {
          setError('')
          setSelected(event.currentTarget.checked ? [...selected, id] : selected.filter(value => value !== id))
          if (id === 'stub') setHistory(false)
        }}/>
      {TRACKER_NAMES[id]}
    </label>
  )
  return (
    <fieldset css={style}>
      <legend>{label}</legend>
      {tracker('stub')}
      {selected.includes('stub') && <label className="history">
        <input type="checkbox" checked={history} disabled={busy} onChange={event => setHistory(event.currentTarget.checked)}/>
        {intl.formatMessage({ id: 'Include Stub history', defaultMessage: 'Include Stub history' })}
      </label>}
      {connected.map(tracker)}
      <div className="actions">
        <button type="button" disabled={busy || !selected.length} onClick={() => void save()}>
          {busy ? intl.formatMessage({ id: 'Loading...', defaultMessage: 'Loading...' })
            : intl.formatMessage({ id: 'Download JSON', defaultMessage: 'Download JSON' })}
        </button>
        <button type="button" className="secondary" onClick={() => { pending.current?.abort(); close() }}>
          {intl.formatMessage({ id: 'Cancel', defaultMessage: 'Cancel' })}
        </button>
      </div>
      {error && <p className="note error" role="alert">{error}</p>}
    </fieldset>
  )
}
