import type { Frame, RemoteVideoElement } from '@fkn/lib'
import type { PageVideo } from '../../sources/frame-step-page'

import { useLayoutEffect } from 'preact/hooks'

export type Listen = (signal: AbortSignal, started?: (recording: AbortSignal) => void) => Promise<ArrayBuffer>
const listen = Symbol.for('stub.player.listen')
type PlayerDocument = Document & { [listen]?: Listen }

/** Only Stub's same-origin embed can supply the active video. A source package owns its own frames. */
export const playerAudio = (iframe?: HTMLIFrameElement | null) =>
  (iframe?.contentDocument as PlayerDocument | null | undefined)?.[listen]

/** Also serialized by frame.evaluate, so keep this function self-contained. It never reroutes the player's sound. */
export const recordAudio = async ({ video, index = 0, stream, cancel, appOrigin, started }: {
  video?: string, index?: number, stream?: MediaStream, cancel: string
  appOrigin?: string, started?: () => void
}): Promise<ArrayBuffer> => {
  type Player = HTMLVideoElement & { captureStream?: () => MediaStream }
  const elements = !stream && video ? [...document.querySelectorAll<Player>(video)] : []
  // Reuse the exact video followed by the player's frame-step controls, even after a site inserts an ad.
  const element = elements.find(item => Symbol.for('stub.frames') in item) ?? elements[index]
  let owned: MediaStreamTrack[] = []
  if (!stream) {
    if (!element || element.paused || element.ended || element.mediaKeys || element.muted || !element.volume) throw Error('no-audio')
    const source = element.srcObject
    // A live player's own tracks must keep running after the sample.
    if (source && 'getAudioTracks' in source) stream = source
    else {
      // Legacy Firefox capture can permanently silence the playing video.
      if (!element.captureStream) throw Error('unsupported')
      const captured = element.captureStream()
      owned = captured.getTracks()
      // This capture can follow the element into another video. A later track
      // may belong to its live stream even if srcObject has already changed.
      captured.addEventListener('addtrack', ({ track }) => captured.removeTrack(track))
      stream = captured
    }
  }
  let recorder: MediaRecorder | undefined
  let timer: number | undefined
  let deadline: number | undefined
  let retired = false
  const listeners = new AbortController()
  const stop = () => { if (recorder?.state === 'recording') recorder.stop() }
  const retire = () => { retired = true; stop() }
  try {
    for (const track of owned) if (track.kind === 'video') track.stop()
    const track = stream.getAudioTracks().find(t => t.enabled && t.readyState === 'live')
    if (!track) throw Error('no-audio')
    recorder = new MediaRecorder(new MediaStream([track]), { mimeType: 'audio/webm;codecs=opus' })
    const chunks: Blob[] = []
    const audio = recorder
    const data = new Promise<Blob>((resolve, reject) => {
      audio.ondataavailable = event => { if (event.data.size) chunks.push(event.data) }
      audio.onstop = () => retired ? reject(new DOMException('Cancelled', 'AbortError')) : resolve(new Blob(chunks))
      audio.onerror = () => reject(Error('unreadable'))
      const { signal } = listeners
      window.addEventListener(cancel, retire, { signal })
      window.addEventListener('pagehide', retire, { signal })
      element?.addEventListener('emptied', retire, { signal })
      element?.addEventListener('pause', stop, { signal })
      element?.addEventListener('ended', stop, { signal })
      track.addEventListener('ended', stop, { signal })
      audio.start()
      if (appOrigin) window.parent.postMessage(cancel, appOrigin)
      else started?.()
      timer = window.setTimeout(stop, 8000)
      deadline = window.setTimeout(() => reject(Error('no-audio')), 12000)
    })
    return await (await data).arrayBuffer()
  } finally {
    window.clearTimeout(timer)
    window.clearTimeout(deadline)
    listeners.abort()
    stop()
    for (const track of owned) if (track.kind !== 'video') track.stop()
  }
}

/** The embed knows which video its controls operate. Do not scan the page for other playing elements. */
export const usePlayerAudio = (frame: Frame | null, remote: RemoteVideoElement | null, { video, index }: PageVideo) => {
  useLayoutEffect(() => {
    if (!remote) return
    const lifetime = new AbortController()
    const doc = document as PlayerDocument
    const sample: Listen = async (caller, started) => {
      const signal = AbortSignal.any([caller, lifetime.signal])
      signal.throwIfAborted()
      if (frame) {
        const [grant] = await frame.requestPermissions([{ category: 'evaluation', reason: 'Identify music from eight seconds of player audio.' }])
        signal.throwIfAborted()
        if (!grant?.allow) throw new DOMException('Cancelled', 'AbortError')
      }
      const cancel = 'stub-listen-' + crypto.randomUUID()
      // Evaluation arguments are cloned. The attached player signals the recorder's
      // actual start with this request's nonce, without sending any audio in the event.
      const begin = () => {
        if (!signal.aborted) started?.(signal)
        started = undefined
      }
      const ready = ({ data }: { data: unknown }) => { if (data === cancel) begin() }
      const stop = () => {
        if (frame) void frame.evaluate(name => { window.dispatchEvent(new Event(name)) }, cancel).catch(() => {})
        else window.dispatchEvent(new Event(cancel))
      }
      signal.addEventListener('abort', stop, { once: true })
      try {
        const options = { video, index, cancel }
        frame?.on('message', ready)
        const bytes = frame
          ? await frame.evaluate(recordAudio, { ...options, appOrigin: location.origin })
          : await recordAudio({ ...options, started: begin })
        signal.throwIfAborted()
        // A completed recording also proves capture started if the message was delayed.
        if (bytes.byteLength) begin()
        return bytes
      } finally {
        frame?.off('message', ready)
        signal.removeEventListener('abort', stop)
      }
    }
    doc[listen] = sample
    return () => {
      lifetime.abort()
      if (doc[listen] === sample) delete doc[listen]
    }
  }, [frame, remote, video, index])
}

// The document has one handle. A cancelled picker can settle after a new one has opened.
let tabHandle: string | undefined

/** For isolated players the viewer selects the tab. Do not record a screen, system audio or video frames. */
export const tabAudio: Listen = async (signal, started) => {
  signal.throwIfAborted()
  const options = {
    video: { displaySurface: 'browser' }, audio: true,
    preferCurrentTab: true, selfBrowserSurface: 'include', systemAudio: 'exclude', surfaceSwitching: 'exclude',
  }
  const devices = navigator.mediaDevices as MediaDevices & {
    setCaptureHandleConfig?: (config: { handle?: string, permittedOrigins?: string[] }) => void
  }
  const cancel = 'stub-listen-' + crypto.randomUUID()
  // Chromium can verify that the chosen tab is ours. A sandboxed player cannot configure its outer tab.
  const checkTab = window === window.top && !!devices.setCaptureHandleConfig
  const releaseHandle = () => {
    if (tabHandle !== cancel) return
    tabHandle = undefined
    devices.setCaptureHandleConfig!({})
  }
  if (checkTab) {
    devices.setCaptureHandleConfig!({ handle: cancel, permittedOrigins: [location.origin] })
    tabHandle = cancel
    signal.addEventListener('abort', releaseHandle, { once: true })
  }
  let stream: MediaStream | undefined
  const stop = () => window.dispatchEvent(new Event(cancel))
  try {
    stream = await devices.getDisplayMedia(options)
    signal.throwIfAborted()
    if (checkTab && tabHandle !== cancel) throw new DOMException('Cancelled', 'AbortError')
    const tab = stream.getVideoTracks()[0] as (MediaStreamTrack & { getCaptureHandle?: () => { handle: string } | null }) | undefined
    if (tab?.getSettings().displaySurface !== 'browser' || (checkTab && tab.getCaptureHandle?.()?.handle !== cancel)) throw Error('no-audio')
    releaseHandle()
    for (const picture of stream.getVideoTracks()) picture.stop()
    signal.addEventListener('abort', stop, { once: true })
    return await recordAudio({ stream, cancel, started: () => started?.(signal) })
  } finally {
    signal.removeEventListener('abort', stop)
    for (const track of stream?.getTracks() ?? []) track.stop()
    signal.removeEventListener('abort', releaseHandle)
    releaseHandle()
  }
}
