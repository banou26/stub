import { css } from '@emotion/react'
import { useLayoutEffect, useRef, useState } from 'preact/hooks'
import { useIntl } from 'react-intl'
import { navigate } from 'wouter/use-browser-location'

import { watchDisabledSources } from '../sources/disabled-sources'
import { type Choice, canKeep, INTERFACE_KEY, PAPER, samePin, savedChoice, setChoice } from './choice'
import { bounded, createUiHost, type Selection } from './host'
import { checkPin, connectSurface } from './mount'
import { accountDevice, type Entry, handoffPath, leave, showScreen } from './navigation'

const style = css`
  display: grid; grid-template-rows: auto minmax(0,1fr); height: 100dvh; color: #fff;
  font-size: 1.45rem; background: #121212;
  .bar { display: flex; align-items: center; gap: .8rem 1.6rem; padding: .8rem 1.6rem;
    flex-wrap: wrap; border-bottom: 1px solid #ffffff30; }
  .bar bdi { min-width: 5rem; flex: 1; text-overflow: ellipsis; overflow: hidden; white-space: nowrap; }
  button { font: inherit; color: inherit; border: 1px solid #ffffff50; background: none; border-radius: .6rem;
    padding: .85rem 1.2rem; cursor: pointer; overflow-wrap: anywhere; }
  button:hover { background: #ffffff20; }
  button:focus-visible { outline: 2px solid white; outline-offset: 2px; }
  .primary { background: white; color: #111; font-weight: 600; }
  .primary:hover { background: #ddd; }
  .stage { position: relative; min-height: 0; }
  iframe { width: 100%; height: 100%; border: 0; display: block; }
  .status { position: absolute; inset: 0; display: flex; flex-wrap: wrap; align-items: center;
    justify-content: center; gap: 1.6rem; }
  dialog { margin: auto; border: 1px solid #ffffff30; background: #181818; color: white;
    padding: 2rem; border-radius: 1rem; width: min(42rem, 92vw); font-size: 1.6rem; overflow-wrap: anywhere; }
  dialog::backdrop { background: #000b; }
  dialog p { margin-top: .8rem; }
  dialog .buttons { display: flex; flex-wrap: wrap; gap: 1rem; justify-content: flex-end; margin-top: 2rem; }
`

type Prompt = { choice: Selection, answer: (accepted: boolean) => void }

function Confirm({ choice: { title, part }, answer }: Prompt) {
  const intl = useIntl()
  const ref = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return (
    <dialog ref={ref} aria-labelledby="interface-title" onCancel={() => answer(false)}>
      <strong id="interface-title" dir="auto">{title.title}</strong>
      {part?.season != null && <p>{intl.formatMessage({ id: 'Season {number}', defaultMessage: 'Season {number}' }, { number: part.season })}</p>}
      {part && <p>{part.kind === 'chapter'
        ? intl.formatMessage({ id: 'Chapter {number}', defaultMessage: 'Chapter {number}' }, { number: part.number })
        : intl.formatMessage({ id: 'Episode {number}', defaultMessage: 'Episode {number}' }, { number: part.number })}
        {part.title && <bdi> {part.title}</bdi>}
      </p>}
      <div className="buttons">
        <button onClick={() => answer(false)}>{intl.formatMessage({ id: 'Cancel', defaultMessage: 'Cancel' })}</button>
        <button className="primary" onClick={() => answer(true)}>{!part
          ? intl.formatMessage({ id: 'Open in Stub', defaultMessage: 'Open in Stub' })
          : part.kind === 'episode' ? intl.formatMessage({ id: 'Play', defaultMessage: 'Play' })
          : intl.formatMessage({ id: 'Read#start reading', defaultMessage: 'Read', description: 'start reading' })}</button>
      </div>
    </dialog>
  )
}

/** One frame per visit. A history step within that visit only changes what the frame displays. */
export function InterfaceBrowser({ entry }: { entry: Entry }) {
  const intl = useIntl()
  const { visit } = entry
  const frame = useRef<HTMLIFrameElement>(null)
  const back = useRef<HTMLButtonElement>(null)
  const latest = useRef(entry)
  latest.current = entry
  const [attempt, retry] = useState(0)
  const [failed, setFailed] = useState(false)
  const [reload, setReload] = useState(false)
  const [prompt, ask] = useState<Prompt>()
  const [device, identify] = useState(visit.device ?? '')
  const [preferred, prefer] = useState(!!visit.device)
  const [ready, setReady] = useState<{ pin: Choice, signal: AbortSignal, display: (entry: Entry) => void }>()
  const revoke = useRef<() => void>(() => {})
  const unavailable = intl.formatMessage({ id: 'Interface unavailable', defaultMessage: 'Interface unavailable' })

  useLayoutEffect(() => {
    const iframe = frame.current!
    const controller = new AbortController()
    const { signal } = controller
    let dismiss: (() => void) | undefined
    let installed = visit.pin
    const host = createUiHost({
      read: async (...args) => (await import('./catalogue')).readCatalogue(...args),
      navigate(screen, top) {
        latest.current.top = top
        showScreen(visit, screen)
      },
      open(choice, top) {
        const from = latest.current
        return new Promise(resolve => {
          const answer = (accepted: boolean) => {
            dismiss = undefined
            ask(undefined)
            if (!accepted || signal.aborted || from !== latest.current) return resolve(false)
            from.top = top
            resolve(true)
            navigate(handoffPath(choice))
          }
          dismiss = () => answer(false)
          ask({ choice, answer })
        })
      },
    })
    const stop = () => {
      if (signal.aborted) return
      visit.revoke = undefined
      host.close()
      dismiss?.()
      controller.abort()
      setReady(undefined)
    }
    visit.revoke = stop
    revoke.current = stop
    const fail = () => {
      if (signal.aborted) return
      stop()
      setFailed(true)
      back.current?.focus()
    }
    // A running FKN app's frame policy can predate the new installation.
    // Only a new document sees the updated policy. Offer a user-initiated reload.
    document.addEventListener('securitypolicyviolation', event => {
      if (event.effectiveDirective !== 'frame-src' || event.disposition !== 'enforce' || !iframe.src) return
      if (event.blockedURI.split('/')[2] !== new URL(iframe.src).host) return
      setReload(true)
      fail()
    }, { signal })
    const unwatch = watchDisabledSources(fail)
    signal.addEventListener('abort', unwatch, { once: true })
    const check = () => {
      if (!document.hidden && !signal.aborted) void checkPin(installed, signal).catch(fail)
    }
    window.addEventListener('focus', check, { signal })
    document.addEventListener('visibilitychange', check, { signal })
    window.addEventListener('storage', event => {
      if (event.key === INTERFACE_KEY || event.key === null) fail()
    }, { signal })
    const start = async () => {
      const { remote, pin } = await connectSurface(visit.pin, iframe, host.api, signal, fail)
      installed = pin
      if (!host.enable(await remote.describe())) throw new Error('Incompatible interface')
      signal.throwIfAborted()
      // A real load often ends after onConnect. Subsequent loads can also be
      // document.open() in the same realm, so probe the original port on load.
      const probe = () => {
        if (!document.hidden) void bounded(remote.describe(), signal, 5000).then(info => {
          if (!host.enable(info)) fail()
        }).catch(fail)
      }
      iframe.addEventListener('load', probe, { signal })
      const timer = setInterval(() => { check(); probe() }, 30_000)
      signal.addEventListener('abort', () => clearInterval(timer), { once: true })
      setReady({ pin, signal, display(next) {
        dismiss?.()
        void bounded(remote.display(host.restore(next.screen), next.top), signal, 8000).catch(fail)
      } })
    }
    back.current?.focus()
    void bounded(start(), signal, 25_000).catch(fail)
    void accountDevice().then(id => {
      if (signal.aborted) return
      identify(id)
      const saved = savedChoice(id)
      prefer(!!saved && samePin(saved, visit.pin))
    }).catch(() => {})
    return stop
  }, [visit, attempt])

  useLayoutEffect(() => { ready?.display(entry) }, [ready, entry])

  const exit = () => { revoke.current(); leave(visit) }
  const reset = () => {
    try { if (device) setChoice(device) } finally { exit() }
  }
  const save = async () => {
    try {
      if (!ready || await accountDevice() !== device || ready.signal.aborted) return
      const pin = await checkPin(ready.pin, ready.signal)
      if (ready.signal.aborted || latest.current !== entry) return
      setChoice(device, pin)
      prefer(true)
    } catch { if (!ready?.signal.aborted) { revoke.current(); setFailed(true) } }
  }

  return (
    <main css={style}>
      <div className="bar">
        <button ref={back} onClick={exit}>{intl.formatMessage({ id: 'Back to Stub', defaultMessage: 'Back to Stub' })}</button>
        <bdi>{visit.pin.name}</bdi>
        {preferred || failed && !visit.preview
          ? <button onClick={reset}>{intl.formatMessage({ id: 'Use Stub', defaultMessage: 'Use Stub' })}</button>
          : device && ready && canKeep(ready.pin) && <button className="primary" onClick={() => void save()}>
            {intl.formatMessage({ id: 'Make default', defaultMessage: 'Make default' })}
          </button>}
      </div>
      <div className="stage">
        {!failed && <iframe key={attempt} ref={frame} title={visit.pin.name} referrerPolicy="no-referrer"
          sandbox={visit.pin === PAPER ? 'allow-same-origin' : 'allow-scripts allow-same-origin'}
          allow={globalThis.crossOriginIsolated && visit.pin !== PAPER ? 'cross-origin-isolated' : undefined}
          style={{ visibility: ready ? 'visible' : 'hidden' }}/>}
        {failed ? <div className="status" role="alert">{unavailable}
          {reload ? <button onClick={() => {
            leave(visit)
            location.reload()
          }}>{intl.formatMessage({ id: 'Reload', defaultMessage: 'Reload' })}</button>
            : <button onClick={() => { setFailed(false); retry(n => n + 1) }}>{intl.formatMessage({ id: 'Retry', defaultMessage: 'Retry' })}</button>}
        </div> : !ready && <div className="status" role="status">{intl.formatMessage({ id: 'Loading...', defaultMessage: 'Loading...' })}</div>}
      </div>
      {prompt && <Confirm {...prompt}/>}
    </main>
  )
}
