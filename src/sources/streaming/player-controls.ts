import type { Frame, RemoteVideoElement } from '@fkn/lib'

// Runs inside the provider's document. Recheck after the permission prompt because the page can
// change while it is open. Only the standalone NFB embed has a known custom toolbar.
const handOff = (selector: string) => {
  const videos = document.querySelectorAll<HTMLVideoElement>(selector)
  const item = videos[0]
  if (videos.length !== 1 || !item || item.paused || item.readyState < 2 || !Number.isFinite(item.duration) || item.duration < 300) return false
  if (item.closest('.vjs-ad-playing, .vjs-ad-loading, [data-ad-playing="true"]')) return false
  if (Array.from(item.textTracks).some(track => ['captions', 'subtitles'].includes(track.kind))) return false
  const bar = !item.controls && item.parentElement?.querySelector<HTMLElement>(':scope > .vjs-control-bar')
  if (!item.controls && !bar) return false
  const before = bar ? bar.style.display : ''
  const reset = ['emptied', 'ended', 'error']
  const restore = () => {
    for (const name of reset) item.removeEventListener(name, restore)
    if (bar) bar.style.display = before
    else item.controls = true
  }
  for (const name of reset) item.addEventListener(name, restore)
  if (bar) bar.style.display = 'none'
  else item.controls = false
  return true
}

/** Offer Stub's controls only for one visible, playing, long-form video. A refusal or an unsupported
 * frame leaves the service interactive. Drop the mirror when its video or document goes away. */
export const watchProviderVideo = (frame: Frame, nfb: boolean, show: (video: RemoteVideoElement | null) => void) => {
  const native = 'video[controls]:not([loop])'
  const selector = nfb ? native + ', video-js#nfb-player.vjs-has-started > video#nfb-player_html5_api.vjs-tech:not([loop])' : native
  const reset = ['emptied', 'ended', 'error']
  let stopped = false
  let held: RemoteVideoElement | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  const stop = () => {
    stopped = true
    clearTimeout(timer)
    if (held) frame.off('document', release)
    for (const name of reset) held?.removeEventListener(name, release)
  }
  const release = () => {
    stop()
    if (held) show(null)
  }
  const find = async (left: number) => {
    const videos = frame.locator(selector)
    if (await videos.count() === 1 && !stopped && await videos.isVisible() && !stopped) {
      const video = await videos.videoElement()
      if (!stopped && !video.paused && Number.isFinite(video.duration) && video.duration >= 300 && video.readyState >= 2) {
        if (!await frame.evaluate(handOff, selector) || stopped) return
        held = video
        // The extension reports document on load, later than goto's commit. Subscribe only
        // once a video is held so the initial navigation cannot cancel the viewer's first Play.
        frame.on('document', release)
        for (const name of reset) video.addEventListener(name, release)
        show(video)
        return
      }
    }
    if (!stopped && left > 1) timer = setTimeout(() => check(left - 1), 1500)
  }
  const check = (left: number) => { void find(left).catch(stop) }
  check(20)
  return stop
}
