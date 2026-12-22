import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'

import { identify, MAGNI, resultOf, sampleOf } from '../../../../src/router/watch/identify'
import { recordAudio, tabAudio } from '../../../../src/components/player/music-sample'

const broker = vi.hoisted(() => ({ connect: vi.fn(), install: vi.fn() }))
vi.mock('@fkn/lib/packages', () => broker)

const match = { status: 'match', track: { provider: 'shazam', title: 'Song', artist: 'Artist', url: 'https://www.shazam.com/track/1' } }
const bytes = new ArrayBuffer(512)
const listen = async () => bytes
const scan = vi.fn()
const connection = { remote: { identify: scan }, closed: new Promise<void>(() => {}) }
const decode = vi.fn()
const clip = (length: number, amplitude = 0.5) => ({
  numberOfChannels: 2, length,
  getChannelData: (channel: number) => new Float32Array(length).fill(channel ? amplitude : 0),
})

beforeEach(() => {
  vi.resetAllMocks()
  scan.mockResolvedValue(match)
  broker.connect.mockResolvedValue(connection)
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
  await expect(identify(sample, new AbortController().signal, vi.fn())).resolves.toBe('no-audio')
  expect(mozCaptureStream).not.toHaveBeenCalled()
  expect(broker.connect).not.toHaveBeenCalled()
})

test('the standard capture method is called on the playing video', async () => {
  const video = { volume: 1, paused: false, captureStream: vi.fn(() => { throw Error('standard capture') }) }
  vi.stubGlobal('document', { querySelectorAll: () => [video] })
  await expect(recordAudio({ video: 'video', cancel: 'cancel' })).rejects.toThrow('standard capture')
  expect(video.captureStream.mock.contexts).toEqual([video])
})

test('one scan sends only up to eight seconds of mono audio and disconnects', async () => {
  const searching = vi.fn()
  expect(await identify(listen, new AbortController().signal, searching)).toEqual({ song: {
    title: 'Song', artist: 'Artist', url: 'https://www.shazam.com/track/1',
  } })
  expect(searching).toHaveBeenCalledOnce()
  expect(broker.install).not.toHaveBeenCalled()
  expect(broker.connect).toHaveBeenCalledWith('https:magni.fkn.app', { protocol: 'magni@1', signal: expect.any(AbortSignal) })
  expect(broker.connect.mock.calls[0]![1].signal.aborted).toBe(true)
  expect(scan).toHaveBeenCalledOnce()
  const [samples, service] = scan.mock.calls[0]!
  expect(samples).toBeInstanceOf(Float32Array)
  expect(samples.length).toBe(128000)
  expect(samples[0]).toBe(.25)
  expect(service).toBe('shazam')
})

test('a missing package asks once and uses the installed URI, while a refusal sends nothing', async () => {
  broker.connect.mockRejectedValueOnce({ code: 'not-installed' })
  broker.install.mockResolvedValueOnce({ uri: 'installed' })
  scan.mockResolvedValueOnce({ status: 'no-match' })
  expect(await identify(listen, new AbortController().signal, vi.fn())).toBe('miss')
  expect(broker.install).toHaveBeenCalledWith(MAGNI)
  expect(broker.connect.mock.calls[1]![0]).toBe('installed')
  broker.connect.mockRejectedValueOnce({ code: 'not-installed' })
  broker.install.mockResolvedValueOnce(null)
  expect(await identify(listen, new AbortController().signal, vi.fn())).toBe('cancelled')
  broker.connect.mockRejectedValueOnce({ code: 'timeout' })
  expect(await identify(listen, new AbortController().signal, vi.fn())).toBe('error')
  expect(broker.install).toHaveBeenCalledTimes(2)
  expect(scan).toHaveBeenCalledOnce()
})

test('silence, short clips and invalid samples never contact Magni', async () => {
  for (const audio of [clip(16000), clip(128000, 0), clip(128000, NaN)]) {
    decode.mockResolvedValueOnce(audio)
    expect(await identify(listen, new AbortController().signal, vi.fn())).toBe('no-audio')
  }
  expect(await sampleOf(new ArrayBuffer(1_048_577))).toBeUndefined()
  expect(decode).toHaveBeenCalledTimes(3)
  expect(broker.connect).not.toHaveBeenCalled()
})

test('a cancelled sample or pending install cannot later start recognition', async () => {
  const request = Promise.withResolvers<ArrayBuffer>()
  const first = new AbortController()
  const pending = identify(() => request.promise, first.signal, vi.fn())
  first.abort()
  expect(await pending).toBe('cancelled')
  request.resolve(bytes)
  await Promise.resolve()
  expect(decode).not.toHaveBeenCalled()
  const second = new AbortController()
  const prompt = Promise.withResolvers<{ uri: string }>()
  broker.connect.mockRejectedValueOnce({ code: 'not-installed' })
  broker.install.mockReturnValueOnce(prompt.promise)
  const answer = identify(listen, second.signal, vi.fn())
  await vi.waitFor(() => expect(broker.install).toHaveBeenCalledOnce())
  second.abort()
  expect(await answer).toBe('cancelled')
  prompt.resolve({ uri: 'late' })
  await Promise.resolve()
  expect(broker.connect).toHaveBeenCalledOnce()
  expect(scan).not.toHaveBeenCalled()
})

test('a closed connection settles a pending search and unsafe match links never reach the player', async () => {
  broker.connect.mockResolvedValueOnce({ ...connection, closed: Promise.resolve() })
  scan.mockReturnValueOnce(new Promise(() => {}))
  expect(await identify(listen, new AbortController().signal, vi.fn())).toBe('error')
  for (const url of ['javascript:alert(0)', 'https://shazam.com.example', 'https://user@shazam.com/', 'http://shazam.com']) {
    expect(resultOf({ ...match, track: { ...match.track, url } })).toEqual({ song: { title: 'Song', artist: 'Artist' } })
  }
  expect(resultOf({ status: 'match', track: { provider: 'shazam', title: '', artist: 'Unknown' } })).toBe('error')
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
