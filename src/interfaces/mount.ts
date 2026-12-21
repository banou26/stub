import { packages } from '@fkn/lib'
import { STUB_UI_PROTOCOL, type UiHost, type UiSurface } from '../plugin-sdk'
import { PAPER, permitted, samePin, separateTenant, type Choice } from './choice'
import { bounded } from './host'

/** Re-read the installed record before and after mounting. A reinstallation needs another preview. */
export async function checkPin(pin: Choice, signal: AbortSignal) {
  if (pin === PAPER) return pin
  const held = (await bounded(packages.list(), signal, 6500)).find(item => samePin(pin, item))
  if (!held || !permitted(held)) throw new Error('Unavailable interface')
  return held
}

// Paper is a built-in view, imported from Stub's own bundle. Its frame is a
// second layout viewport with scripts disabled. No package gets this path.
async function paper(iframe: HTMLIFrameElement, api: UiHost, signal: AbortSignal) {
  const { start } = await import('../../examples/interface/paper')
  signal.throwIfAborted()
  const view = start(api, iframe.contentDocument!.body)
  signal.addEventListener('abort', () => view.dispose(), { once: true })
  return view.surface
}

/**
 * The SDK's first public description of the selected tenant is its assignment to
 * this frame's src. Restrict that assignment before the browser starts loading.
 * A check after mount alone would let a same-origin document run first.
 */
function guardFrame(frame: HTMLIFrameElement, signal: AbortSignal) {
  const native = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, 'src')!
  Object.defineProperty(frame, 'src', {
    get() { return native.get!.call(frame) },
    set(value: string) {
      if (value !== 'about:blank' && (signal.aborted || !separateTenant(value, location.origin))) {
        throw new Error('Invalid interface origin')
      }
      native.set!.call(frame, value)
    },
  })
}

/** The caller owns the element and aborts this signal even on failed or timed-out startup. */
export async function connectSurface(pin: Choice, iframe: HTMLIFrameElement, api: UiHost, signal: AbortSignal, lost: () => void) {
  if (pin === PAPER) return { remote: await paper(iframe, api, signal), pin }
  const installed = await checkPin(pin, signal)
  signal.throwIfAborted()
  guardFrame(iframe, signal)
  const link = await packages.mount<UiSurface>(installed.uri, { iframe, signal, protocol: STUB_UI_PROTOCOL, payload: api })
  if (signal.aborted) { link.unmount(); signal.throwIfAborted() }
  signal.addEventListener('abort', () => link.unmount(), { once: true })
  void link.closed.then(() => { if (!signal.aborted) lost() })
  // The SDK checks the sender against the selected origin during the handshake.
  // Reading a different origin's contentDocument itself reports an error in WebKit.
  if (!separateTenant(iframe.src, location.origin)) throw new Error('Interface isolation failed')
  return { remote: link.remote, pin: await checkPin(installed, signal) }
}
