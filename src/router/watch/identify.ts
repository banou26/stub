import type { Result } from '@banou/magni'
import type { Listen } from '../../components/player/music-sample'

// FKN stores installs by address. Keep the one viewers already added.
const uri = 'https:magni.fkn.app'
const addMagni = async (signal: AbortSignal) => {
  const packages = await import('@fkn/lib/packages')
  signal.throwIfAborted()
  return !!await packages.install(uri, { noConfirm: true, signal })
}

/** Stub captures in the player's frame. Magni decodes and identifies up to eight seconds of that recording. */
export const identify = async (listen: Listen, caller: AbortSignal, searching: () => void): Promise<Result> => {
  const session = new AbortController()
  const signal = AbortSignal.any([caller, session.signal, AbortSignal.timeout(75_000)])
  let sampling = true
  const run = async (): Promise<Result> => {
    signal.throwIfAborted()
    let adding: Promise<boolean | undefined> | undefined
    // Start only after the frame or tab has agreed to share. Attach a rejection handler immediately.
    const bytes = await listen(signal, recording => {
      if (recording.aborted) return session.abort()
      // The embed can be replaced after capture, while the plugin is still working.
      if (recording !== signal) recording.addEventListener('abort', () => session.abort(), { once: true, signal })
      adding ??= addMagni(recording).catch(() => undefined)
    })
    signal.throwIfAborted()
    if (Object.prototype.toString.call(bytes) !== '[object ArrayBuffer]' || !bytes.byteLength || bytes.byteLength > 1_048_576) {
      return { status: 'error', reason: 'no-audio' }
    }
    sampling = false
    searching()
    const [{ identify: identifyClip }, added] = await Promise.all([import('@banou/magni'), adding])
    signal.throwIfAborted()
    if (added === undefined) return { status: 'error', reason: 'plugin' }
    if (!added) return { status: 'cancelled' }
    return identifyClip(new Blob([bytes]), { uri, provider: 'shazam', seconds: 8, installedOnly: true, signal })
  }
  try {
    const interrupted = new Promise<Result>(resolve => {
      const cancel = () => resolve(signal.reason?.name === 'TimeoutError'
        ? { status: 'error', reason: 'timeout' } : { status: 'cancelled' })
      if (signal.aborted) cancel()
      else signal.addEventListener('abort', cancel, { once: true })
    })
    return await Promise.race([run(), interrupted])
  } catch (error) {
    if (caller.aborted || (error as Error)?.name === 'AbortError') return { status: 'cancelled' }
    return { status: 'error', reason: sampling ? 'no-audio' : 'plugin' }
  } finally {
    session.abort()
  }
}
