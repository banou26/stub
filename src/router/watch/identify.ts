import type { Listen } from '../../components/player/music-sample'

export type Song = { title: string, artist: string, url?: string }
export type Result = { song: Song } | 'cancelled' | 'miss' | 'no-audio' | 'error'
export const MAGNI = 'https:magni.fkn.app'
const RATE = 16_000

/** Only the selected audio goes to Magni. Shazam receives the fingerprint Magni computes. */
export const sampleOf = async (bytes: ArrayBuffer) => {
  if (Object.prototype.toString.call(bytes) !== '[object ArrayBuffer]' || !bytes.byteLength || bytes.byteLength > 1_048_576) return
  const audio = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(bytes)
  const length = Math.min(audio.length, 8 * RATE)
  if (length < 3 * RATE) return
  const mono = new Float32Array(length)
  for (let channel = 0; channel < audio.numberOfChannels; channel++) {
    const data = audio.getChannelData(channel)
    for (let i = 0; i < length; i++) mono[i] = mono[i]! + data[i]! / audio.numberOfChannels
  }
  // Do not install or contact a recognizer for silence.
  let power = 0
  for (const value of mono) power += value * value
  if (Number.isFinite(power) && power / length >= 1e-8) return mono
}

export const resultOf = (answer: unknown): Result => {
  const { status, track } = (answer ?? {}) as { status?: string, track?: Record<string, unknown> }
  if (status === 'no-match') return 'miss'
  if (status === 'cancelled') return 'cancelled'
  if (status !== 'match' || track?.provider !== 'shazam') return 'error'
  const { title, artist, url } = track
  if (typeof title !== 'string' || !title.trim() || typeof artist !== 'string' || !artist.trim()) return 'error'
  const song: Song = { title: title.trim().slice(0, 512), artist: artist.trim().slice(0, 512) }
  if (typeof url === 'string' && url.length <= 2048 && URL.canParse(url)) {
    const link = new URL(url)
    if (link.protocol === 'https:' && !link.username && !link.password && !link.port && /(^|\.)shazam\.com$/.test(link.hostname)) song.url = link.href
  }
  return { song }
}

type Magni = { identify: (samples: Float32Array, provider: 'shazam') => Promise<unknown> }

/** As in the Magni client, install only on not-installed and disconnect after each manual request. */
export const identify = async (listen: Listen, caller: AbortSignal, searching: () => void): Promise<Result> => {
  const session = new AbortController()
  const signal = AbortSignal.any([caller, session.signal, AbortSignal.timeout(75_000)])
  let sampling = true
  const run = async (): Promise<Result> => {
    signal.throwIfAborted()
    const bytes = await listen(signal)
    signal.throwIfAborted()
    const samples = await sampleOf(bytes)
    if (!samples) return 'no-audio'
    signal.throwIfAborted()
    sampling = false
    searching()
    const packages = await import('@fkn/lib/packages')
    const options = { protocol: 'magni@1', signal }
    signal.throwIfAborted()
    const connection = await packages.connect<Magni>(MAGNI, options).catch(async (error: unknown) => {
      if ((error as { code?: string })?.code !== 'not-installed') throw error
      signal.throwIfAborted()
      const installed = await packages.install(MAGNI)
      signal.throwIfAborted()
      return installed && packages.connect<Magni>(installed.uri, options)
    })
    if (!connection) return 'cancelled'
    signal.throwIfAborted()
    return resultOf(await Promise.race([connection.remote.identify(samples, 'shazam'), connection.closed]))
  }
  try {
    const interrupted = new Promise<Result>(resolve => {
      const cancel = () => resolve(caller.aborted ? 'cancelled' : 'error')
      if (signal.aborted) cancel()
      else signal.addEventListener('abort', cancel, { once: true })
    })
    return await Promise.race([run(), interrupted])
  } catch (error) {
    if (caller.aborted || (error as Error)?.name === 'AbortError') return 'cancelled'
    return sampling ? 'no-audio' : 'error'
  } finally {
    session.abort()
  }
}
