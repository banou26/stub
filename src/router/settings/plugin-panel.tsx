import { css } from '@emotion/react'
import { useEffect, useState } from 'preact/hooks'
import { useIntl } from 'react-intl'

import ModalBackdrop from '../../components/modal-backdrop'
import { layer } from '../../layers'
import { showPluginSettings } from '../../plugins'

const panel = css`
  z-index: ${layer.sourcePopup};
  display: flex;
  padding: 1.2rem;
  background: rgba(0, 0, 0, 0.65);

  .modal {
    display: flex;
    flex-direction: column;
    margin: auto;
    width: min(54rem, 100%);
    height: min(56rem, 100%);
    background: var(--stub-surface, #181818);
    color: var(--stub-text, #fff);
    border-radius: 1rem;
    overflow: hidden;
    outline: none;
  }

  /* The package is placed above Stub. Reserve space outside its view for Close. */
  .bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    padding: 1rem 1.4rem;
    font-size: 1.5rem;
  }
  .bar strong { white-space: nowrap; text-overflow: ellipsis; overflow: hidden; }
  button { color: inherit; font: inherit; cursor: pointer; padding: 0.6rem; }
  .slot { flex: 1; min-height: 0; }
  p { padding: 1.4rem; font-size: 1.5rem; }
`

/** Mounted only for a connected package. Losing the connection dismisses this opening. */
export const PluginPanel = ({ uri, name }: { uri: string, name: string }) => {
  const intl = useIntl()
  const [open, setOpen] = useState(false)
  const [failed, setFailed] = useState(false)
  const [slot, setSlot] = useState<HTMLDivElement | null>(null)
  const label = intl.formatMessage({ id: 'Settings', defaultMessage: 'Settings' })
  const title = `${label} · ${name}`
  useEffect(() => {
    if (!open || !slot) return
    return showPluginSettings(uri, slot, error => {
      if (error) setFailed(true)
      else setOpen(false)
    })
  }, [open, slot, uri])
  return (
    <>
      <button type="button" className="secondary small" aria-label={title} aria-haspopup="dialog" onClick={() => { setFailed(false); setOpen(true) }}>
        {label}
      </button>
      {open ? (
        <ModalBackdrop css={panel} label={title} onClose={() => setOpen(false)}>
          <div className="bar">
            <strong>{title}</strong>
            <button type="button" onClick={() => setOpen(false)}>{intl.formatMessage({ id: 'Close', defaultMessage: 'Close' })}</button>
          </div>
          {failed
            ? <p role="alert">{intl.formatMessage({ id: 'Could not connect to this source.', defaultMessage: 'Could not connect to this source.' })}</p>
            : <div className="slot" ref={setSlot}/>}
        </ModalBackdrop>
      ) : null}
    </>
  )
}
