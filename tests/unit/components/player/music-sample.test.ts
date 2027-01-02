import { afterEach, expect, test, vi } from 'vite-plus/test'

import { recordAudio, tabAudio } from '../../../../src/components/player/music-sample'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

const player = (live = false) => {
  vi.useFakeTimers()
  const page = Object.assign(new EventTarget(), { setTimeout, clearTimeout })
  vi.stubGlobal('window', page)
  const sound = Object.assign(new EventTarget(), { id: 'sound', kind: 'audio', enabled: true, readyState: 'live', stop: vi.fn() })
  const picture = { id: 'picture', kind: 'video', stop: vi.fn() }
  const tracks = new Set<{ id: string, stop: () => void }>([sound, picture])
  const removeTrack = vi.fn((track: MediaStreamTrack) => tracks.delete(track))
  const stream = Object.assign(new EventTarget(), {
    removeTrack, getTracks: () => [...tracks], getAudioTracks: () => [sound], getVideoTracks: () => [picture],
  })
  const video = Object.assign(new EventTarget(), {
    volume: 1, paused: false, srcObject: live ? stream : null, captureStream: vi.fn(() => stream),
  })
  vi.stubGlobal('document', { querySelectorAll: () => [video] })
  vi.stubGlobal('MediaStream', class {
    constructor(tracks: MediaStreamTrack[]) { expect(tracks).toEqual([sound]) }
  })
  const stopped = vi.fn()
  let fail!: () => void
  vi.stubGlobal('MediaRecorder', class {
    state = 'inactive'
    ondataavailable!: (event: { data: Blob }) => void
    onstop!: () => void
    onerror!: () => void
    start() {
      this.state = 'recording'
      fail = () => this.onerror()
      this.ondataavailable({ data: new Blob(['test']) })
    }
    stop() {
      this.state = 'inactive'
      stopped()
      this.onstop()
    }
  })
  const added = (kind: string) => {
    const track = { id: kind, kind, stop: vi.fn() }
    tracks.add(track)
    stream.dispatchEvent(Object.assign(new Event('addtrack'), { track }))
    return track.stop
  }
  return { video, sound, picture, page, stopped, added, removeTrack, fail: () => fail() }
}

test.each(['pause', 'ended', 'audio ended', 'emptied', 'pagehide', 'failure'])('the recorder releases its capture on %s', async event => {
  const { video, sound, picture, page, stopped, fail } = player()
  const recording = recordAudio({ video: 'video', cancel: 'cancel' })
  expect(picture.stop).toHaveBeenCalledOnce()
  expect(sound.stop).not.toHaveBeenCalled()
  expect(stopped).not.toHaveBeenCalled()
  if (event === 'failure') fail()
  else if (event === 'audio ended') sound.dispatchEvent(new Event('ended'))
  else (event === 'pagehide' ? page : video).dispatchEvent(new Event(event))
  if (event === 'emptied' || event === 'pagehide') await expect(recording).rejects.toMatchObject({ name: 'AbortError' })
  else if (event === 'failure') await expect(recording).rejects.toThrow('unreadable')
  else expect((await recording).byteLength).toBe(4)
  expect(stopped).toHaveBeenCalledOnce()
  expect(sound.stop).toHaveBeenCalledOnce()
  expect(picture.stop).toHaveBeenCalledOnce()
  expect(vi.getTimerCount()).toBe(0)
}, 1500)

test.each(['cancelled', 'superseded'])('a %s tab picker cannot interfere with the next scan', async reason => {
  const { page, sound, picture } = player()
  Object.assign(page, { top: page })
  vi.stubGlobal('location', { origin: 'https://stub.test' })
  const first = Promise.withResolvers<MediaStream>()
  const second = Promise.withResolvers<MediaStream>()
  let handle: string | undefined
  vi.stubGlobal('navigator', { mediaDevices: {
    getDisplayMedia: vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise),
    setCaptureHandleConfig: (config: { handle?: string }) => { handle = config.handle },
  } })
  const controller = new AbortController()
  const earlier = tabAudio(controller.signal)
  const oldHandle = handle
  if (reason === 'cancelled') {
    controller.abort()
    expect(handle).toBeUndefined()
  }
  const started = vi.fn()
  const current = tabAudio(new AbortController().signal, started)
  const currentHandle = handle
  expect(currentHandle).toBeTruthy()
  expect(currentHandle).not.toBe(oldHandle)
  const release = vi.fn()
  const previousTab = { getSettings: () => ({ displaySurface: 'browser' }), getCaptureHandle: () => ({ handle: oldHandle }) }
  first.resolve({ getVideoTracks: () => [previousTab], getTracks: () => [{ stop: release }] } as unknown as MediaStream)
  await expect(earlier).rejects.toMatchObject({ name: 'AbortError' })
  expect(release).toHaveBeenCalledOnce()
  expect(handle).toBe(currentHandle)
  Object.assign(picture, { getSettings: () => ({ displaySurface: 'browser' }), getCaptureHandle: () => ({ handle }) })
  second.resolve({
    getAudioTracks: () => [sound], getVideoTracks: () => [picture], getTracks: () => [sound, picture],
  } as unknown as MediaStream)
  await vi.advanceTimersByTimeAsync(8000)
  expect((await current).byteLength).toBe(4)
  expect(started).toHaveBeenCalledOnce()
  expect(sound.stop).toHaveBeenCalledOnce()
  expect(handle).toBeUndefined()
}, 1500)

test('an eight-second capture releases tracks added by the next video too', async () => {
  const { stopped, added, removeTrack } = player()
  const recording = recordAudio({ video: 'video', cancel: 'cancel' })
  vi.advanceTimersByTime(7999)
  expect(stopped).not.toHaveBeenCalled()
  vi.advanceTimersByTime(1)
  await recording
  for (const kind of ['audio', 'video']) {
    expect(added(kind)).not.toHaveBeenCalled()
    expect(removeTrack).toHaveBeenCalledWith(expect.objectContaining({ id: kind }))
  }
})

test('cleanup owns the initial tracks only, even if the next source changes again before the event', async () => {
  const { video, sound, removeTrack, added } = player()
  const recording = recordAudio({ video: 'video', cancel: 'cancel' })
  // The live source has already been cleared by the time the old capture hears addtrack.
  const late = added('live-audio')
  video.dispatchEvent(new Event('emptied'))
  await expect(recording).rejects.toMatchObject({ name: 'AbortError' })
  expect(sound.stop).toHaveBeenCalledOnce()
  expect(late).not.toHaveBeenCalled()
  expect(removeTrack).toHaveBeenCalledWith(expect.objectContaining({ id: 'live-audio' }))
})

test.each(['finish', 'cancel', 'failure'])('a live source keeps all current and future tracks on %s', async end => {
  const { video, page, sound, picture, added, fail } = player(true)
  const recording = recordAudio({ video: 'video', cancel: 'cancel' })
  if (end === 'cancel') {
    page.dispatchEvent(new Event('cancel'))
    await expect(recording).rejects.toMatchObject({ name: 'AbortError' })
  } else if (end === 'failure') {
    fail()
    await expect(recording).rejects.toThrow('unreadable')
  } else {
    vi.advanceTimersByTime(8000)
    await recording
  }
  expect(video.captureStream).not.toHaveBeenCalled()
  expect(sound.stop).not.toHaveBeenCalled()
  expect(picture.stop).not.toHaveBeenCalled()
  for (const kind of ['audio', 'video']) expect(added(kind)).not.toHaveBeenCalled()
  expect(vi.getTimerCount()).toBe(0)
})
