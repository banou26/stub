import { css } from '@emotion/react'
import { packages } from '@fkn/lib'
import { useEffect, useState } from 'preact/hooks'
import { useIntl } from 'react-intl'

import { type Choice, CANDIDATE_KEY, PAPER, permitted, samePin, savedChoice, setChoice } from '../../interfaces/choice'
import { accountDevice, accountGeneration, preview } from '../../interfaces/navigation'
import { STUB_UI_PROTOCOL } from '../../plugin-sdk'
import { onTrackerAccountChange } from '../../tracking/fkn-cloud-live'
import { typedPluginUri } from '../../utils/plugin-links'

const appName = 'Stub'
const packageName = (pin: Choice) => pin !== PAPER && pin.version ? `${pin.name} ${pin.version}` : pin.name

const style = css`
  li { display: flex; align-items: center; justify-content: space-between; gap: 1rem; flex-wrap: wrap;
    padding-block: 1.4rem; font-size: 1.6rem; border-bottom: 1px solid #ffffff20; }
  bdi { overflow-wrap: anywhere; }
  form { margin-block: 1.2rem; }
  input { padding: .8rem 1rem; min-width: 0; flex: 1 1 21rem; border-radius: .5rem;
    background: #0003; border: 1px solid #ffffff40; color: white; font: inherit; font-size: 1.5rem; }
  input:focus-visible, button:focus-visible { outline: 2px solid white; outline-offset: 3px; }
`

export function Appearance() {
  const intl = useIntl()
  const [address, setAddress] = useState('')
  const [chosen, choose] = useState<Choice>()
  const [device, setDevice] = useState('')
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const current = device && savedChoice(device)
  const picker = intl.formatMessage({ id: 'Choose interface', defaultMessage: 'Choose interface' })
  const label = intl.formatMessage({ id: 'Package address', defaultMessage: 'Package address' })
  const view = intl.formatMessage({ id: 'Preview', defaultMessage: 'Preview' })
  const preferred = intl.formatMessage({ id: 'Default', defaultMessage: 'Default' })

  useEffect(() => {
    let done = false
    const refresh = () => {
      const before = accountGeneration()
      void accountDevice().then(id => { if (!done && before === accountGeneration()) setDevice(id) }).catch(() => {})
    }
    refresh()
    // Re-list a selected package after Back or a reload for a new frame policy.
    // Restoring the row never starts it and never makes it the default.
    const before = accountGeneration()
    try {
      const uri = sessionStorage.getItem(CANDIDATE_KEY)
      if (uri) void packages.list().then(items => {
        const held = items.find(item => item.uri === uri && permitted(item))
        if (!done && before === accountGeneration() && sessionStorage.getItem(CANDIDATE_KEY) === uri) choose(held)
      }).catch(() => {})
    } catch { /* session storage disabled */ }
    const account = onTrackerAccountChange(change => {
      if (change?.switched === false || done) return
      setDevice('')
      choose(undefined)
      setAddress('')
      setBusy(false)
      refresh()
    }).catch(() => undefined)
    return () => { done = true; void account.then(stop => stop?.()) }
  }, [])

  async function pick(typed?: string) {
    const before = accountGeneration()
    setBusy(true)
    setFailed(false)
    try {
      const uri = typed ? (await packages.install(typedPluginUri(typed)))?.uri
        : (await packages.pick({ type: 'plugin', id: 'stub-ui', extra: [STUB_UI_PROTOCOL] }, { multiple: false, title: picker }))[0]?.uri
      if (!uri || before !== accountGeneration()) return
      const pin = (await packages.list()).find(item => item.uri === uri)
      if (!pin || !permitted(pin)) throw new Error('Unavailable interface')
      if (before === accountGeneration()) {
        choose(pin)
        try { sessionStorage.setItem(CANDIDATE_KEY, pin.uri) } catch { /* preview still works */ }
        setAddress('')
      }
    } catch { if (before === accountGeneration()) setFailed(true) }
    finally { if (before === accountGeneration()) setBusy(false) }
  }

  const pins: Choice[] = [PAPER]
  if (current && current !== PAPER && current.uri !== chosen?.uri) pins.push(current)
  if (chosen) pins.push(chosen)
  return (
    <div className="rows" css={style}>
      <h3>{intl.formatMessage({ id: 'Interface', defaultMessage: 'Interface' })}</h3>
      <ul>
        <li><strong>{appName}</strong>
          {current ? <button className="secondary" onClick={() => {
            try { setChoice(device); setDevice('') } catch { setFailed(true) }
          }}>{intl.formatMessage({ id: 'Use Stub', defaultMessage: 'Use Stub' })}</button> : <span>{preferred}</span>}
        </li>
        {pins.map(pin => (
          <li key={pin.uri}>
            <bdi>{packageName(pin)}</bdi>
            <div className="actions">
              {current && samePin(current, pin) && <span>{preferred}</span>}
              <button data-preview-paper={pin === PAPER || undefined} onClick={() => preview(pin)}>{view}</button>
            </div>
          </li>
        ))}
      </ul>
      <form className="actions" onSubmit={event => {
        event.preventDefault()
        if (address.trim() && !busy) void pick(address.trim())
      }}>
        <button type="button" className="secondary" disabled={busy} onClick={() => void pick()}>{picker}</button>
        <input type="text" aria-label={label} placeholder={label} dir="ltr" maxLength={1024} value={address} onInput={event => setAddress(event.currentTarget.value)}/>
        <button type="submit" disabled={busy || !address.trim()}>{intl.formatMessage({ id: 'Install', defaultMessage: 'Install' })}</button>
      </form>
      {failed && <p role="alert">{intl.formatMessage({ id: 'Interface unavailable', defaultMessage: 'Interface unavailable' })}</p>}
    </div>
  )
}
