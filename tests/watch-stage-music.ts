// Only the recognizer is a fixture. The player records, decodes and resamples a real audio track.
export const connect = async (uri: string, { signal, protocol }: { signal: AbortSignal, protocol: string }) => {
  if (uri !== 'https:magni.fkn.app' || protocol !== 'magni@1') throw Error('Wrong music source')
  const root = document.documentElement
  root.dataset.musicConnected = 'yes'
  delete root.dataset.musicClosed
  return {
    closed: new Promise<void>(resolve => signal.addEventListener('abort', () => {
      root.dataset.musicClosed = 'yes'
      resolve()
    })),
    remote: {
      identify: async (samples: Float32Array, provider: string) => {
        if (samples.length < 48_000 || samples.length > 128_000 || provider !== 'shazam' || !samples.some(v => v > .01)) throw Error('Wrong sample')
        root.dataset.musicSamples = String(samples.length)
        root.dataset.musicScans = String(Number(root.dataset.musicScans ?? 0) + 1)
        return { status: 'match', track: { provider, title: 'Test tune', artist: 'Test artist', url: 'https://www.shazam.com/track/123' } }
      },
    },
  }
}

export const install = async (uri: string, { signal, noConfirm }: { signal: AbortSignal, noConfirm: boolean }) => {
  if (uri !== 'https:magni.fkn.app' || !noConfirm || signal.aborted) throw Error('Wrong install')
  const root = document.documentElement
  if (root.dataset.musicRequests === '1') {
    root.dataset.musicInstall = 'pending'
    return new Promise<null>(resolve => signal.addEventListener('abort', () => {
      root.dataset.musicInstall = 'cancelled'
      resolve(null)
    }, { once: true }))
  }
  root.dataset.musicInstall = 'added'
  return { uri }
}
