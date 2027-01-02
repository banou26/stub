import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'

import { identify } from '../../../../src/router/watch/identify'
import { recordAudio, tabAudio, type Listen } from '../../../../src/components/player/music-sample'

const broker = vi.hoisted(() => ({ connect: vi.fn(), install: vi.fn() }))
vi.mock('@fkn/lib/packages', () => broker)

const match = { status: 'match', track: { provider: 'shazam', title: 'Song', artist: 'Artist', url: 'https://www.shazam.com/track/1' } }
const bytes = new ArrayBuffer(512)
const listen: Listen = async (signal, started) => {
  started?.(signal)
  return bytes
}
const scan = vi.fn()
const connection = { remote: { identify: scan }, closed: new Promise<void>(() => {}) }
const decode = vi.fn()
const clip = (length: number, amplitude = 0.5) => ({
  numberOfChannels: 2, length, sampleRate: 16000, duration: length / 16000,
  getChannelData: (channel: number) => Float32Array.from({ length }, (_, i) => channel && i % 2 ? amplitude : 0),
})

beforeEach(() => {
  vi.resetAllMocks()
  scan.mockResolvedValue(match)
  broker.connect.mockResolvedValue(connection)
  broker.install.mockResolvedValue({ uri: 'https:magni.fkn.app' })
  decode.mockResolvedValue(clip(16000 * 9))
  vi.stubGlobal('OfflineAudioContext', class {
    constructor (_channels: number, _length: number, rate: number) { expect(rate).toBe(16000) }
    decodeAudioData = decode
  })
})
afterEach(() => { vi.unstubAllGlobals() })

test('a player with only legacy Firefox capture keeps its sound and sends nothing', async () => {
  const mozCaptureStream = vi.fn(() => { throw Error('player silenced') })
  const video = { volume: 1, paused: false, mozCaptureStream }
  vi.stubGlobal('document', { querySelectorAll: () => [video] })
  const sample = () => recordAudio({ video: 'video', cancel: 'cancel' })
  await expect(identify(sample, new AbortController().signal, vi.fn())).resolves.toMatchObject({ status: 'error', reason: 'no-audio' })
  expect(mozCaptureStream).not.toHaveBeenCalled()
  expect(broker.connect).not.toHaveBeenCalled()
})

test('the standard capture method is called on the playing video', async () => {
  const video = { volume: 1, paused: false, captureStream: vi.fn(() => { throw Error('standard capture') }) }
  vi.stubGlobal('document', { querySelectorAll: () => [video] })
  await expect(recordAudio({ video: 'video', cancel: 'cancel' })).rejects.toThrow('standard capture')
  expect(video.captureStream.mock.contexts).toEqual([video])
})

test('a tab selected after cancellation and a non-tab surface release every track', async () => {
  const prompt = Promise.withResolvers<MediaStream>()
  const getDisplayMedia = vi.fn(() => prompt.promise)
  vi.stubGlobal('navigator', { mediaDevices: { getDisplayMedia } })
  vi.stubGlobal('window', new EventTarget())
  const screen = { getSettings: () => ({ displaySurface: 'monitor' }), stop: vi.fn() }
  const sound = { stop: vi.fn() }
  const stream = { getVideoTracks: () => [screen], getTracks: () => [screen, sound] } as unknown as MediaStream
  const controller = new AbortController()
  const pending = tabAudio(controller.signal)
  controller.abort()
  prompt.resolve(stream)
  await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
  await expect(tabAudio(new AbortController().signal)).rejects.toThrow('no-audio')
  expect(screen.stop).toHaveBeenCalledTimes(2)
  expect(sound.stop).toHaveBeenCalledTimes(2)
})

test('a different tab cannot supply audio where the browser can identify the current tab', async () => {
  const tab = { getSettings: () => ({ displaySurface: 'browser' }), getCaptureHandle: () => ({ handle: 'another-tab' }), stop: vi.fn() }
  const sound = { stop: vi.fn() }
  const getAudioTracks = vi.fn()
  const stream = { getVideoTracks: () => [tab], getAudioTracks, getTracks: () => [tab, sound] }
  const setCaptureHandleConfig = vi.fn()
  vi.stubGlobal('navigator', { mediaDevices: { getDisplayMedia: async () => stream, setCaptureHandleConfig } })
  vi.stubGlobal('location', { origin: 'https://stub.test' })
  const top = new EventTarget()
  vi.stubGlobal('window', Object.assign(top, { top }))
  await expect(tabAudio(new AbortController().signal)).rejects.toThrow('no-audio')
  expect(getAudioTracks).not.toHaveBeenCalled()
  expect(setCaptureHandleConfig).toHaveBeenLastCalledWith({})
  expect(tab.stop).toHaveBeenCalledOnce()
  expect(sound.stop).toHaveBeenCalledOnce()
})

test('a fresh sample uses only Shazam and releases its connection after every search', async () => {
  const searching = vi.fn()
  for (const length of [3, 9]) {
    decode.mockResolvedValueOnce(clip(16000 * length))
    expect(await identify(listen, new AbortController().signal, searching)).toMatchObject(match)
    expect(broker.connect).toHaveBeenLastCalledWith('https:magni.fkn.app', { protocol: 'magni@1', signal: expect.any(AbortSignal) })
    expect(broker.connect.mock.lastCall![1].signal.aborted).toBe(true)
    const [samples, service] = scan.mock.lastCall!
    expect(samples).toBeInstanceOf(Float32Array)
    expect(samples.length).toBe(16000 * Math.min(length, 8))
    expect(samples[1]).toBe(.25)
    expect(service).toBe('shazam')
  }
  expect(searching).toHaveBeenCalledTimes(2)
  expect(scan).toHaveBeenCalledTimes(2)
})

test('empty, oversized and invalid clips cannot start recognition', async () => {
  for (const size of [0, 1_048_577]) {
    const empty: Listen = async (signal, started) => {
      started?.(signal)
      return new ArrayBuffer(size)
    }
    expect(await identify(empty, new AbortController().signal, vi.fn())).toMatchObject({ status: 'error', reason: 'no-audio' })
  }
  expect(decode).not.toHaveBeenCalled()
  decode.mockResolvedValueOnce(clip(128000, NaN))
  expect(await identify(listen, new AbortController().signal, vi.fn())).toMatchObject({ status: 'error' })
  expect(broker.connect).not.toHaveBeenCalled()
})

test('an installation disappearing mid-scan cannot trigger another add or an alternate provider', async () => {
  broker.connect.mockRejectedValueOnce({ code: 'not-installed' })
  expect(await identify(listen, new AbortController().signal, vi.fn())).toEqual({ status: 'cancelled' })
  expect(broker.install).toHaveBeenCalledOnce()
  expect(scan).not.toHaveBeenCalled()
})

test('a closed connection settles a pending search and untrusted links never reach the player', async () => {
  broker.connect.mockResolvedValueOnce({ ...connection, closed: Promise.resolve() })
  scan.mockReturnValueOnce(new Promise(() => {}))
  expect(await identify(listen, new AbortController().signal, vi.fn())).toMatchObject({ status: 'error' })
  for (const url of ['javascript:alert(0)', 'https://shazam.com.example', 'https://user@shazam.com/', 'http://shazam.com']) {
    scan.mockResolvedValueOnce({ ...match, track: { ...match.track, url } })
    const result = await identify(listen, new AbortController().signal, vi.fn())
    expect(result.status).toBe('match')
    if (result.status === 'match') expect(result.track.url).toBeUndefined()
  }
  scan.mockResolvedValueOnce({ status: 'match', track: { provider: 'shazam', title: '', artist: 'Unknown' } })
  expect(await identify(listen, new AbortController().signal, vi.fn())).toMatchObject({ status: 'error' })
})

test('cancelling during decoding prevents a late result from contacting the plugin', async () => {
  const decoding = Promise.withResolvers<ReturnType<typeof clip>>()
  decode.mockReturnValueOnce(decoding.promise)
  const caller = new AbortController()
  const answer = identify(listen, caller.signal, vi.fn())
  await vi.waitFor(() => expect(decode).toHaveBeenCalledOnce())
  caller.abort()
  expect(await answer).toEqual({ status: 'cancelled' })
  decoding.resolve(clip(128000))
  await vi.dynamicImportSettled()
  expect(broker.connect).not.toHaveBeenCalled()
})

test('replacing a player after it supplied the sample also retires a pending recognition', async () => {
  const player = new AbortController()
  const pending = Promise.withResolvers<typeof match>()
  scan.mockReturnValueOnce(pending.promise)
  const capture: Listen = async (signal, started) => {
    started?.(AbortSignal.any([signal, player.signal]))
    return bytes
  }
  const request = identify(capture, new AbortController().signal, vi.fn())
  await vi.waitFor(() => expect(scan).toHaveBeenCalledOnce())
  player.abort()
  pending.resolve(match)
  expect(await request).toEqual({ status: 'cancelled' })
  expect(broker.connect.mock.lastCall![1].signal.aborted).toBe(true)
})

test('a tab without a live audio track does not request installation', async () => {
  const picture = { getSettings: () => ({ displaySurface: 'browser' }), stop: vi.fn() }
  const stream = { getVideoTracks: () => [picture], getAudioTracks: () => [], getTracks: () => [picture] }
  vi.stubGlobal('navigator', { mediaDevices: { getDisplayMedia: async () => stream } })
  vi.stubGlobal('window', Object.assign(new EventTarget(), { clearTimeout }))
  const started = vi.fn()
  await expect(tabAudio(new AbortController().signal, started)).rejects.toThrow('no-audio')
  expect(started).not.toHaveBeenCalled()
  expect(picture.stop).toHaveBeenCalled()
})
