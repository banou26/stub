import type { Frame } from '@fkn/lib'

import { afterEach, expect, test, vi } from 'vite-plus/test'

import { watchProviderVideo } from '../../../../src/sources/streaming/player-controls'
import { pageRealm } from '../crunchyroll/page-realm'

const provider = (custom = false, duration = 600) => {
  const html = custom
    ? '<video-js id="nfb-player" class="vjs-has-started"><video id="nfb-player_html5_api" class="vjs-tech"></video><div class="vjs-control-bar" style="display:flex"></div></video-js>'
    : '<video controls></video>'
  const realm = pageRealm(`<!doctype html><html><body>${html}</body></html>`)
  const item = realm.document.querySelector('video')!
  const toolbar = realm.document.querySelector<HTMLElement>('.vjs-control-bar')
  Object.defineProperties(item, {
    paused: { value: false, writable: true }, readyState: { value: 4 }, duration: { value: duration },
    controls: { value: !custom, writable: true }, textTracks: { value: [], configurable: true },
  })
  const listeners = new Set<() => void>()
  const evaluate = vi.fn(realm.evaluate)
  const videoElement = vi.fn(async () => item)
  const frame = {
    evaluate,
    on: (_: string, fn: () => void) => listeners.add(fn),
    off: (_: string, fn: () => void) => listeners.delete(fn),
    locator: (selector: string) => ({
      count: async () => realm.document.querySelectorAll(selector).length,
      isVisible: async () => true,
      videoElement,
    }),
  } as unknown as Frame
  const show = vi.fn()
  return { item, toolbar, evaluate, videoElement, show, listeners,
    start: (nfb = custom) => watchProviderVideo(frame, nfb, show) }
}

afterEach(() => { vi.useRealTimers() })

test.each(['ended', 'error', 'emptied'])('the NFB embed regains its toolbar on %s', async reason => {
  const { item, toolbar, show, start, listeners } = provider(true)
  const stop = start()
  await vi.waitFor(() => expect(show).toHaveBeenCalledWith(item))
  expect(toolbar!.style.display).toBe('none')
  item.dispatchEvent(new item.ownerDocument.defaultView!.Event(reason))
  expect(item.controls).toBe(false)
  expect(toolbar!.style.display).toBe('flex')
  expect(show).toHaveBeenLastCalledWith(null)
  expect(listeners.size).toBe(0)
  stop()
})

test('the provider starts playback and gets control back when the source changes', async () => {
  const { item, start, show, listeners } = provider()
  const stop = start()
  await vi.waitFor(() => expect(show).toHaveBeenCalledWith(item))
  expect(item.controls).toBe(false)
  item.dispatchEvent(new item.ownerDocument.defaultView!.Event('emptied'))
  expect(item.controls).toBe(true)
  expect(show).toHaveBeenLastCalledWith(null)
  expect(listeners.size).toBe(0)
  stop()
})

test('navigation drops an active mirror without a final video event', async () => {
  const { start, show, listeners } = provider()
  const stop = start()
  await vi.waitFor(() => expect(show).toHaveBeenCalledOnce())
  for (const listener of listeners) listener()
  expect(show).toHaveBeenLastCalledWith(null)
  expect(listeners.size).toBe(0)
  stop()
})

test.each([false, true])('refused access, ads and captioned video keep the provider controls (NFB %s)', async nfb => {
  vi.useFakeTimers()
  for (const reason of ['refusal', 'captions', 'subtitles', 'ad', 'preview']) {
    const { start, show, evaluate, item, toolbar } = provider(nfb, reason === 'preview' ? 15 : 600)
    if (reason === 'refusal') evaluate.mockRejectedValue(new Error('Declined'))
    if (reason === 'ad') item.parentElement!.classList.add('vjs-ad-playing')
    if (reason === 'captions' || reason === 'subtitles') Object.defineProperty(item, 'textTracks', { value: [{ kind: reason }] })
    const stop = start()
    await vi.advanceTimersByTimeAsync(31_000)
    expect(evaluate, reason).toHaveBeenCalledTimes(reason === 'preview' ? 0 : 1)
    expect(item.controls).toBe(!nfb)
    if (toolbar) expect(toolbar.style.display).toBe('flex')
    expect(show).not.toHaveBeenCalled()
    stop()
  }
})

test('the NFB toolbar is only recognised in the NFB player, and polling ends by itself', async () => {
  vi.useFakeTimers()
  const { start, show, evaluate, toolbar } = provider(true)
  const stop = start(false)
  await vi.advanceTimersByTimeAsync(31_000)
  expect(toolbar!.style.display).toBe('flex')
  expect(evaluate).not.toHaveBeenCalled()
  expect(show).not.toHaveBeenCalled()
  expect(vi.getTimerCount()).toBe(0)
  stop()
})

test('leaving a page while the video handle is pending never asks for control later', async () => {
  const { start, item, videoElement, evaluate, show, listeners } = provider()
  const late = Promise.withResolvers<HTMLVideoElement>()
  videoElement.mockReturnValue(late.promise)
  const stop = start()
  await vi.waitFor(() => expect(videoElement).toHaveBeenCalledOnce())
  stop()
  late.resolve(item)
  await late.promise
  expect(listeners.size).toBe(0)
  expect(evaluate).not.toHaveBeenCalled()
  expect(show).not.toHaveBeenCalled()
})

test('the initial provider load after goto commits still lets a viewer start the film', async () => {
  vi.useFakeTimers()
  const { start, item, show, listeners } = provider(true)
  Object.defineProperty(item, 'paused', { value: true })
  const stop = start()
  await vi.advanceTimersByTimeAsync(500)
  for (const listener of listeners) listener()
  Object.defineProperty(item, 'paused', { value: false })
  await vi.advanceTimersByTimeAsync(1600)
  expect(show).toHaveBeenCalledWith(item)
  stop()
})
