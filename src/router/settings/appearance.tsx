import { css } from '@emotion/react'
import { packages } from '@fkn/lib'
import { Check, Package, PanelsTopLeft } from 'lucide-react'
import { useEffect, useState } from 'preact/hooks'
import { useIntl } from 'react-intl'

import { type Choice, CANDIDATE_KEY, permitted, samePin, savedChoice, setChoice } from '../../interfaces/choice'
import { accountDevice, accountGeneration, preview } from '../../interfaces/navigation'
import { STUB_UI_PROTOCOL } from '../../plugin-sdk'
import { onTrackerAccountChange } from '../../tracking/fkn-cloud-live'
import { showAdultTitles } from '../../utils/adult-titles'
import { gamepad, historyButtons } from '../../utils/navigation-preferences'
import { typedPluginUri } from '../../utils/plugin-links'
import { useSetting } from '../../utils/use-setting'
import { Switch } from './playback'
import DisplaySettings from './display'

const appName = 'Stub'
const packageName = (pin: Choice) => pin.version ? `${pin.name} ${pin.version}` : pin.name

const style = css`
  .part {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: .8rem;
    align-items: center;
    margin-block: 2rem .8rem;
  }
  li {
    display: flex;
    align-items: center;
    gap: 1.2rem;
    padding: 1.2rem var(--settings-pad);
  }
  li > bdi, li > strong { min-width: 0; margin-inline-end: auto; font-weight: 550; }
  .sample {
    flex: none;
    width: 6.6rem;
    height: 4.6rem;
    border-radius: .6rem;
    box-shadow: 0 0 0 1px #ffffff24;
  }
  .current { display: inline-flex; align-items: center; gap: .5rem; font-size: 1.3rem; color: var(--settings-accent); }
  li .actions { justify-content: flex-end; }
  form.actions { padding: 1.2rem var(--settings-pad); flex-direction: row; }
  form input { flex: 1 1 17rem; }
  form button { min-height: 3.5rem; }
  [role=alert] { margin-block-start: .8rem; }
  @container settings (max-width: 38rem) {
    li { gap: .9rem; flex-wrap: wrap; }
    li > bdi { flex: 1 1 8rem; }
    .sample { width: 5.2rem; height: 3.6rem; }
    li .actions { margin-inline-start: auto; }
  }
`

const Sample = () => (
  <svg viewBox="0 0 66 46" className="sample" aria-hidden="true">
    <rect width="66" height="46" fill="#101011"/>
    <rect x="5" y="5" width="11" height="3" rx="1" fill="#ff733d"/>
    <path d="M42 6.5h7m3 0h9" stroke="#85858b" strokeWidth="2" strokeLinecap="round"/>
    <rect x="5" y="12" width="56" height="14" rx="2" fill="#3d4049"/>
    <path d="M9 18h17m-17 4h9" stroke="#c2c5ca" strokeWidth="1.6" strokeLinecap="round"/>
    {[5, 20, 35, 50].map(x => (
      <rect key={x} x={x} y="30" width="11" height="12" rx="1.5" fill="#595964"/>
    ))}
  </svg>
)

export function Appearance() {
  const intl = useIntl()
  const buttons = useSetting(historyButtons.read, historyButtons.watch)
  const controller = useSetting(gamepad.read, gamepad.watch)
  const adult = useSetting(showAdultTitles.read, showAdultTitles.watch)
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

  const pins: Choice[] = []
  if (current && current.uri !== chosen?.uri) pins.push(current)
  if (chosen) pins.push(chosen)
  return (
    <div css={style}>
      <DisplaySettings/>
      <div className="rows">
        <Switch on={buttons} set={historyButtons.set}>
          {intl.formatMessage({ id: 'Back and Forward buttons', defaultMessage: 'Back and Forward buttons' })}
        </Switch>
        <Switch on={controller} set={gamepad.set}>
          {intl.formatMessage({ id: 'Gamepad navigation', defaultMessage: 'Gamepad navigation' })}
        </Switch>
        <Switch on={adult} set={showAdultTitles.set}>
          {intl.formatMessage({ id: 'Show adult titles', defaultMessage: 'Show adult titles' })}
        </Switch>
      </div>
      <div className="part">
        <h3>{intl.formatMessage({ id: 'Interface', defaultMessage: 'Interface' })}</h3>
        <button type="button" data-choose-interface className="secondary" disabled={busy} onClick={() => void pick()}>
          <PanelsTopLeft size={16} aria-hidden="true"/>{picker}
        </button>
      </div>
      <ul className="rows">
        <li>
          <Sample/>
          <strong>{appName}</strong>
          {current ? <button className="secondary" onClick={() => {
            try { setChoice(device); setDevice('') } catch { setFailed(true) }
          }}>{intl.formatMessage({ id: 'Use Stub', defaultMessage: 'Use Stub' })}</button>
            : <span className="current"><Check size={16} aria-hidden="true"/>{preferred}</span>}
        </li>
        {pins.map(pin => (
          <li key={pin.uri}>
            <Package size={24} aria-hidden="true"/>
            <bdi>{packageName(pin)}</bdi>
            <div className="actions">
              {current && samePin(current, pin) && <span className="current"><Check size={16} aria-hidden="true"/>{preferred}</span>}
              <button onClick={() => preview(pin)}>{view}</button>
            </div>
          </li>
        ))}
      </ul>
      <form className="actions rows" onSubmit={event => {
        event.preventDefault()
        if (address.trim() && !busy) void pick(address.trim())
      }}>
        <input type="text" aria-label={label} placeholder={label} dir="ltr" maxLength={1024} value={address} onInput={event => setAddress(event.currentTarget.value)}/>
        <button type="submit" disabled={busy || !address.trim()}>{intl.formatMessage({ id: 'Install', defaultMessage: 'Install' })}</button>
      </form>
      {failed && <p role="alert">{intl.formatMessage({ id: 'Interface unavailable', defaultMessage: 'Interface unavailable' })}</p>}
    </div>
  )
}
