/** The random local tracker device that opted in. Changing account moves to a different device. */
export const AUTO_PAUSE_KEY = 'stub.tracking.auto-pause'

const listeners = new Set<() => void>()
let active: string | undefined
let generation = 0

const saved = () => {
  try { return localStorage.getItem(AUTO_PAUSE_KEY) } catch { return null }
}

/** Disabled by default, including while verifying whose tracker is open. */
export const readAutoPause = () => !!active && active === saved()

const current = async () => (await import('../worker')).trackingDevice()
const notify = () => { for (const callback of listeners) callback() }

const refresh = async () => {
  const check = ++generation
  active = undefined
  notify()
  if (!saved()) return
  const device = await current().catch(() => undefined)
  if (check !== generation) return
  active = device
  notify()
}

/** A press enables the current profile on this device only. A failed read leaves automatic writes off. */
export const setAutoPause = async (on: boolean) => {
  const check = ++generation
  if (on) {
    const device = await current()
    if (check !== generation) return
    localStorage.setItem(AUTO_PAUSE_KEY, device)
    active = device
  } else {
    active = undefined
    localStorage.removeItem(AUTO_PAUSE_KEY)
  }
  notify()
}

const changed = (event: StorageEvent) => {
  if (event.key === null || event.key === AUTO_PAUSE_KEY) void refresh()
}

/** Follow preference edits and invalidate any in-flight enable on an account switch. */
export const watchAutoPause = (listener: () => void) => {
  listeners.add(listener)
  if (listeners.size === 1) {
    globalThis.addEventListener?.('storage', changed)
    void refresh()
  }
  return () => {
    listeners.delete(listener)
    if (!listeners.size) globalThis.removeEventListener?.('storage', changed)
  }
}

/** Called by the app's existing account listener before it switches lists. */
export const autoPauseAccountChanged = () => { void refresh() }
