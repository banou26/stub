import type { AccountsProps } from './accounts'
import type { ExportTracker } from '../../tracking/list-export'

import { css } from '@emotion/react'
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { useIntl } from 'react-intl'

import { wordsOfError } from '../../i18n'
import { siteAsks } from '../../site'
import { readDisabledSources, watchDisabledSources } from '../../sources/disabled-sources'
import { CALENDAR_TRACKERS, TRACKER_NAMES, type CalendarTracker } from '../../tracking/account-trackers'
import { downloadFile } from '../../utils/download-file'

const style = css`
  min-width: 0;
  margin: 0;
  padding: .6rem var(--settings-pad) 1.2rem;
  border: 0;
  legend { font-size: 1.4rem; font-weight: 600; color: var(--stub-text, #fff); }
  label { display: flex; align-items: center; gap: .9rem; min-height: 3.6rem; font-size: 1.35rem; cursor: pointer; }
  input { width: 1.8rem; height: 1.8rem; accent-color: var(--stub-accent, #f47521); }
  .history { margin-inline-start: 2.7rem; }
  .actions { margin-block-start: 1rem; }
  textarea {
    box-sizing: border-box;
    width: 100%;
    padding: 1rem;
    border: 1px solid var(--stub-edge, #ffffff40);
    border-radius: .5rem;
    background: var(--stub-background, #141414);
    color: var(--stub-text, #fff);
    font: 1.4rem/1.5 monospace;
    resize: vertical;
    user-select: text;
  }
  @media (pointer: coarse) { label { min-height: 4rem; } }
  .note { margin-block-start: .8rem; font-size: 1.4rem; }
`

const JsonView = ({ text, close }: { text: string, close: () => void }) => {
  const intl = useIntl()
  const output = useRef<HTMLTextAreaElement>(null)
  const [copied, setCopied] = useState<boolean>()
  const select = () => {
    output.current?.focus()
    output.current?.select?.()
  }
  useLayoutEffect(select, [])
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
    } catch {
      select()
      setCopied(false)
    }
  }
  return (
    <>
      <textarea aria-label={intl.formatMessage({ id: 'View JSON', defaultMessage: 'View JSON' })}
        dir="ltr" rows={9} readOnly autoComplete="off" spellcheck={false} ref={output} value={text}/>
      <div className="actions">
        <button type="button" onClick={() => void copy()}>{copied
          ? intl.formatMessage({ id: 'Copied', defaultMessage: 'Copied' })
          : intl.formatMessage({ id: 'Copy', defaultMessage: 'Copy' })}</button>
        <button type="button" className="secondary" onClick={close}>{intl.formatMessage({ id: 'Close', defaultMessage: 'Close' })}</button>
      </div>
      {copied === false && <p className="note error" role="alert">
        {intl.formatMessage({ id: 'Could not copy text.', defaultMessage: 'Could not copy text.' })}
      </p>}
    </>
  )
}

/** Opening the choices reads only local connection flags. Download and View request the same selected data. */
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
  const [busy, setBusy] = useState<'download' | 'view'>()
  const [json, setJson] = useState<string>()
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
      setBusy(undefined)
      setJson(undefined)
      setSelected(selected.filter(keep))
      setError(failed)
    }
    const stops = CALENDAR_TRACKERS.map(id => sites.watch(id, () => update(id)))
    const stop = watchDisabledSources(() => update())
    const cancel = () => { pending.current?.abort(); close() }
    const hide = () => { if (document.hidden && (json || busy === 'view')) cancel() }
    document.addEventListener('visibilitychange', hide)
    window.addEventListener('pagehide', cancel)
    return () => {
      document.removeEventListener('visibilitychange', hide)
      window.removeEventListener('pagehide', cancel)
      stop()
      for (const off of stops) off()
    }
  }, [sites, selected, json, busy])

  const save = async (action: 'download' | 'view') => {
    if (pending.current || !selected.length) return
    const task = new AbortController()
    pending.current = task
    const { signal } = task
    setBusy(action)
    setError('')
    try {
      const { exportList } = await import('../../worker')
      signal.throwIfAborted()
      const usable = () => {
        const live = available()
        return selected.every(id => id === 'stub' || live.includes(id))
      }
      if (!usable()) return setError(failed)
      sites.requestLists?.(selected)
      const result = await exportList({ trackers: selected, history: history && selected.includes('stub') }, signal)
      if (signal.aborted) return
      if (result.state === 'locked') return setError(intl.formatMessage({
        id: "The FKN account's storage is locked on this device", defaultMessage: "The FKN account's storage is locked on this device",
      }))
      if (result.state === 'missing') return setError(intl.formatMessage({
        id: 'Could not read the list on {name}', defaultMessage: 'Could not read the list on {name}',
      }, { name: TRACKER_NAMES[result.tracker] }))
      if (result.state !== 'ready' || !usable()) return setError(failed)
      if (action === 'view') return setJson(result.json)
      downloadFile('stub-list.json', new Blob([result.json], { type: 'application/json' }))
      close()
    } catch (error) {
      if (!signal.aborted) setError(wordsOfError(error, failed))
    } finally {
      if (pending.current === task) {
        pending.current = undefined
        if (!signal.aborted) setBusy(undefined)
      }
    }
  }
  const tracker = (id: ExportTracker) => (
    <label key={id}>
      <input type="checkbox" ref={id === 'stub' ? first : undefined} checked={selected.includes(id)} disabled={!!busy}
        onChange={event => {
          setError('')
          setSelected(event.currentTarget.checked ? [...selected, id] : selected.filter(value => value !== id))
          if (id === 'stub') setHistory(false)
        }}/>
      {TRACKER_NAMES[id]}
    </label>
  )
  if (json) return (
    <fieldset css={style}>
      <legend>{label}</legend>
      <JsonView text={json} close={close}/>
    </fieldset>
  )
  const loading = intl.formatMessage({ id: 'Loading...', defaultMessage: 'Loading...' })
  return (
    <fieldset css={style}>
      <legend>{label}</legend>
      {tracker('stub')}
      {selected.includes('stub') && <label className="history">
        <input type="checkbox" checked={history} disabled={!!busy} onChange={event => setHistory(event.currentTarget.checked)}/>
        {intl.formatMessage({ id: 'Include Stub history', defaultMessage: 'Include Stub history' })}
      </label>}
      {connected.map(tracker)}
      <div className="actions">
        <button type="button" disabled={!!busy || !selected.length} onClick={() => void save('download')}>
          {busy === 'download' ? loading
            : intl.formatMessage({ id: 'Download JSON', defaultMessage: 'Download JSON' })}
        </button>
        <button type="button" className="secondary" disabled={!!busy || !selected.length} onClick={() => void save('view')}>
          {busy === 'view' ? loading : intl.formatMessage({ id: 'View JSON', defaultMessage: 'View JSON' })}
        </button>
        <button type="button" className="secondary" onClick={() => { pending.current?.abort(); close() }}>
          {intl.formatMessage({ id: 'Cancel', defaultMessage: 'Cancel' })}
        </button>
      </div>
      {error && <p className="note error" role="alert">{error}</p>}
    </fieldset>
  )
}
